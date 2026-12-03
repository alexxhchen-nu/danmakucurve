"""本地 SQLite 持久化缓存：原始抓取缓存 + 跨视频文本级软概率标注缓存。

基于 Python 标准库 sqlite3，开启 WAL 模式与写入锁，支持并发抓取与跨运行复用。
"""
from datetime import datetime, timezone
import hashlib
import json
import os
import sqlite3
import threading
import unicodedata

import numpy as np

DEFAULT_CACHE_DB = ".danmakucurve_cache.sqlite"


def _today_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _now_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class DanmakuCache:
    def __init__(self, db_path=DEFAULT_CACHE_DB):
        self.db_path = str(db_path)
        parent = os.path.dirname(os.path.abspath(self.db_path))
        if parent:
            os.makedirs(parent, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(
            self.db_path,
            timeout=30.0,
            check_same_thread=False,
        )
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA synchronous=NORMAL;")
        self._init_tables()

    def _init_tables(self):
        with self._lock:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS fetch_cache (
                    bvid TEXT NOT NULL,
                    page INTEGER NOT NULL,
                    fetched_date TEXT NOT NULL,
                    title TEXT NOT NULL,
                    xml_text TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (bvid, page, fetched_date)
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS label_cache (
                    backend_id TEXT NOT NULL,
                    taxonomy_hash TEXT NOT NULL,
                    text TEXT NOT NULL,
                    label TEXT NOT NULL,
                    probs_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (backend_id, taxonomy_hash, text)
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS label_cache_v2 (
                    backend_id TEXT NOT NULL,
                    taxonomy_hash TEXT NOT NULL,
                    context_hash TEXT NOT NULL,
                    text TEXT NOT NULL,
                    label TEXT NOT NULL,
                    probs_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (backend_id, taxonomy_hash, context_hash, text)
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS embedding_cache (
                    model_id TEXT NOT NULL,
                    text_sha256 TEXT NOT NULL,
                    dim INTEGER NOT NULL,
                    vec_f16 BLOB NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (model_id, text_sha256)
                )
                """
            )
            self._conn.commit()

    def close(self):
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()
        return False

    def get_fetch(self, bvid, page=1, fetched_date=None):
        """查询原始抓取缓存，命中返回 (title, xml_text)，未命中返回 None。"""
        day = fetched_date or _today_utc()
        with self._lock:
            cur = self._conn.execute(
                "SELECT title, xml_text FROM fetch_cache WHERE bvid = ? AND page = ? AND fetched_date = ?",
                (str(bvid), int(page), str(day)),
            )
            row = cur.fetchone()
        return (row[0], row[1]) if row else None

    def put_fetch(self, bvid, title, xml_text, page=1, fetched_date=None):
        """写入原始抓取缓存。"""
        day = fetched_date or _today_utc()
        with self._lock:
            with self._conn:
                self._conn.execute(
                    """
                    INSERT OR REPLACE INTO fetch_cache (bvid, page, fetched_date, title, xml_text, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (str(bvid), int(page), str(day), str(title), str(xml_text), _now_utc()),
                )

    def get_labels_bulk(self, backend_id, taxonomy_hash, texts, context_hash=""):
        """批量查询文本级标注缓存，返回 {text: (label, probs_dict)}。

        优先查 label_cache_v2；仅当 context_hash == "" 且未命中时只读回退旧 label_cache。
        """
        ctx = "" if context_hash is None else str(context_hash)
        unique_texts = list(dict.fromkeys(texts))
        if not unique_texts:
            return {}
        found = {}
        chunk_size = 500
        with self._lock:
            for i in range(0, len(unique_texts), chunk_size):
                chunk = unique_texts[i:i + chunk_size]
                placeholders = ",".join("?" for _ in chunk)
                sql_v2 = (
                    f"SELECT text, label, probs_json FROM label_cache_v2 "
                    f"WHERE backend_id = ? AND taxonomy_hash = ? AND context_hash = ? AND text IN ({placeholders})"
                )
                params_v2 = [str(backend_id), str(taxonomy_hash), ctx, *chunk]
                for txt, lab, p_json in self._conn.execute(sql_v2, params_v2):
                    found[txt] = (lab, json.loads(p_json))

            # 无语境模式下，对 v2 未命中项只读回退 v1.0.0 旧 label_cache
            if ctx == "":
                missed = [t for t in unique_texts if t not in found]
                for i in range(0, len(missed), chunk_size):
                    chunk = missed[i:i + chunk_size]
                    placeholders = ",".join("?" for _ in chunk)
                    sql_v1 = (
                        f"SELECT text, label, probs_json FROM label_cache "
                        f"WHERE backend_id = ? AND taxonomy_hash = ? AND text IN ({placeholders})"
                    )
                    params_v1 = [str(backend_id), str(taxonomy_hash), *chunk]
                    for txt, lab, p_json in self._conn.execute(sql_v1, params_v1):
                        found[txt] = (lab, json.loads(p_json))
        return found

    def get_labels_bulk_ctx(self, backend_id, taxonomy_hash, ctx_text_pairs):
        """按 (context_hash, text) 联合键批量查询，返回 {(context_hash, text): (label, probs_dict)}。"""
        norm_pairs = list(dict.fromkeys(
            ("" if ctx is None else str(ctx), str(txt))
            for ctx, txt in ctx_text_pairs
        ))
        if not norm_pairs:
            return {}
        out = {}
        pair_chunk_size = 400
        text_chunk_size = 500
        b_id = str(backend_id)
        t_hash = str(taxonomy_hash)
        with self._lock:
            for i in range(0, len(norm_pairs), pair_chunk_size):
                chunk = norm_pairs[i:i + pair_chunk_size]
                values_sql = ",".join("(?, ?)" for _ in chunk)
                sql_v2 = (
                    f"SELECT context_hash, text, label, probs_json FROM label_cache_v2 "
                    f"WHERE backend_id = ? AND taxonomy_hash = ? "
                    f"AND (context_hash, text) IN (VALUES {values_sql})"
                )
                params_v2 = [b_id, t_hash]
                for c, t in chunk:
                    params_v2.append(c)
                    params_v2.append(t)
                for c, txt, lab, p_json in self._conn.execute(sql_v2, params_v2):
                    out[(c, txt)] = (lab, json.loads(p_json))

            # 无语境模式下，对 v2 未命中项只读回退 v1.0.0 旧 label_cache
            missed_no_ctx = [t for c, t in norm_pairs if c == "" and (c, t) not in out]
            for i in range(0, len(missed_no_ctx), text_chunk_size):
                chunk = missed_no_ctx[i:i + text_chunk_size]
                placeholders = ",".join("?" for _ in chunk)
                sql_v1 = (
                    f"SELECT text, label, probs_json FROM label_cache "
                    f"WHERE backend_id = ? AND taxonomy_hash = ? AND text IN ({placeholders})"
                )
                params_v1 = [b_id, t_hash, *chunk]
                for txt, lab, p_json in self._conn.execute(sql_v1, params_v1):
                    out[("", txt)] = (lab, json.loads(p_json))
        return out

    def put_labels_bulk(self, backend_id, taxonomy_hash, items, context_hash=""):
        """事务批量写入 label_cache_v2（仅存未校准原始模型概率）。

        items 支持 3 元组 (text, label, probs_dict) 或 4 元组 (context_hash, text, label, probs_dict)。
        """
        default_ctx = "" if context_hash is None else str(context_hash)
        now = _now_utc()
        rows = []
        for item in items:
            if len(item) == 4:
                ctx, txt, lab, probs = item
                ctx_str = "" if ctx is None else str(ctx)
            else:
                txt, lab, probs = item
                ctx_str = default_ctx
            rows.append((
                str(backend_id),
                str(taxonomy_hash),
                ctx_str,
                str(txt),
                str(lab),
                json.dumps(probs or {}, ensure_ascii=False),
                now,
            ))
        if not rows:
            return
        with self._lock:
            with self._conn:
                self._conn.executemany(
                    """
                    INSERT OR REPLACE INTO label_cache_v2 (backend_id, taxonomy_hash, context_hash, text, label, probs_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )

    @staticmethod
    def _embedding_key(text, prefix=""):
        norm = unicodedata.normalize("NFKC", str(text)).strip()
        payload = f"{prefix or ''}{norm}".encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    def get_embeddings_bulk(self, model_id, texts, prefix=""):
        """按 (model_id, sha256(prefix + NFKC(text))) 批量读取缓存向量并重做 L2 归一化，返回 {raw_text: np.ndarray(float32)}。"""
        unique_texts = list(dict.fromkeys(str(t) for t in (texts or [])))
        if not unique_texts:
            return {}
        hash_to_texts = {}
        for t in unique_texts:
            h = self._embedding_key(t, prefix=prefix)
            hash_to_texts.setdefault(h, []).append(t)

        all_hashes = list(hash_to_texts.keys())
        chunk_size = 450
        found = {}
        m_id = str(model_id)
        with self._lock:
            for start in range(0, len(all_hashes), chunk_size):
                chunk = all_hashes[start : start + chunk_size]
                placeholders = ",".join("?" for _ in chunk)
                sql = (
                    f"SELECT text_sha256, dim, vec_f16 FROM embedding_cache "
                    f"WHERE model_id = ? AND text_sha256 IN ({placeholders})"
                )
                for h_val, dim, blob in self._conn.execute(sql, [m_id, *chunk]):
                    arr = np.frombuffer(blob, dtype=np.float16).astype(np.float32).copy()
                    if arr.shape[0] != int(dim):
                        continue
                    norm = float(np.linalg.norm(arr))
                    if norm > 0:
                        arr /= norm
                    for orig_t in hash_to_texts.get(h_val, ()):
                        found[orig_t] = arr
        return found

    def put_embeddings_bulk(self, model_id, items, prefix="", max_rows=200000):
        """批量写入 L2 归一化后的半精度向量块，并在超过 max_rows 时淘汰最旧 10% 记录。"""
        if not items:
            return
        now = _now_utc()
        m_id = str(model_id)
        rows = []
        for txt, vec in items:
            arr = np.asarray(vec, dtype=np.float32).reshape(-1)
            if arr.size == 0:
                continue
            norm = float(np.linalg.norm(arr))
            if norm > 0:
                arr = arr / norm
            h_val = self._embedding_key(txt, prefix=prefix)
            rows.append((m_id, h_val, int(arr.size), arr.astype(np.float16).tobytes(), now))
        if not rows:
            return
        with self._lock:
            with self._conn:
                self._conn.executemany(
                    """
                    INSERT OR REPLACE INTO embedding_cache (model_id, text_sha256, dim, vec_f16, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                if max_rows and max_rows > 0:
                    total = self._conn.execute("SELECT COUNT(*) FROM embedding_cache").fetchone()[0]
                    if total > max_rows:
                        evict_n = max(total - max_rows, max(1, max_rows // 10))
                        self._conn.execute(
                            """
                            DELETE FROM embedding_cache
                            WHERE rowid IN (
                                SELECT rowid FROM embedding_cache
                                ORDER BY created_at ASC
                                LIMIT ?
                            )
                            """,
                            (int(evict_n),),
                        )
