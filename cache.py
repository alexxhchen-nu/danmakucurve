"""本地 SQLite 持久化缓存：原始抓取缓存 + 跨视频文本级软概率标注缓存。

基于 Python 标准库 sqlite3，开启 WAL 模式与写入锁，支持并发抓取与跨运行复用。
"""
from datetime import datetime, timezone
import json
import os
import sqlite3
import threading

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
            self._conn.execute(
                """
                INSERT OR REPLACE INTO fetch_cache (bvid, page, fetched_date, title, xml_text, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (str(bvid), int(page), str(day), str(title), str(xml_text), _now_utc()),
            )
            self._conn.commit()

    def get_labels_bulk(self, backend_id, taxonomy_hash, texts):
        """批量查询文本级标注缓存，返回 {text: (label, probs_dict)}。"""
        unique_texts = list(dict.fromkeys(texts))
        if not unique_texts:
            return {}
        found = {}
        chunk_size = 500
        with self._lock:
            for i in range(0, len(unique_texts), chunk_size):
                chunk = unique_texts[i:i + chunk_size]
                placeholders = ",".join("?" for _ in chunk)
                sql = (
                    f"SELECT text, label, probs_json FROM label_cache "
                    f"WHERE backend_id = ? AND taxonomy_hash = ? AND text IN ({placeholders})"
                )
                params = [str(backend_id), str(taxonomy_hash), *chunk]
                for txt, lab, p_json in self._conn.execute(sql, params):
                    found[txt] = (lab, json.loads(p_json))
        return found

    def put_labels_bulk(self, backend_id, taxonomy_hash, items):
        """事务批量写入文本级标注缓存，items 为 [(text, label, probs_dict), ...]。"""
        rows = [
            (
                str(backend_id),
                str(taxonomy_hash),
                str(txt),
                str(lab),
                json.dumps(probs or {}, ensure_ascii=False),
                _now_utc(),
            )
            for txt, lab, probs in items
        ]
        if not rows:
            return
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO label_cache (backend_id, taxonomy_hash, text, label, probs_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            self._conn.commit()
