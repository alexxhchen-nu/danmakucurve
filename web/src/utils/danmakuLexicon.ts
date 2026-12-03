/**
 * Shared single-source-of-truth lexicon, spam regex, model whitelist,
 * and client-side corpus parser synced with Python discover.py (Spec 0001).
 */

export const SHARED_SPAM_PATTERN =
  "藩茄|富豪股神|全款购|^(?:正在看|正在刷弹幕|弹幕飞过|学到了|打卡|前排|路过|来了|第一|沙发|入站必刷|first|here|watching|[0-9\\s\\W_]+)$";

export const SHARED_SPAM_RE = new RegExp(SHARED_SPAM_PATTERN, "i");

export const ZH_STOPWORDS = new Set([
  "这个", "那个", "什么", "怎么", "为什么", "不是", "没有", "可以", "就是", "还是",
  "一个", "一下", "一样", "一直", "已经", "自己", "我们", "你们", "他们", "它们",
  "这么", "那么", "觉得", "感觉", "知道", "看到", "出来", "起来", "进去",
  "真的", "真是", "其实", "而且", "因为", "所以", "如果", "但是", "然后", "或者",
  "视频", "弹幕", "里面", "后面", "前面", "上面", "下面", "今天", "现在", "时候",
  "这里", "那里", "这种", "那种", "有点", "一些", "一点", "完全", "居然", "竟然",
  "哈哈哈", "哈哈", "正在", "应该", "可能", "不会", "不能", "不要", "只是", "还有",
  "半夜", "刷到", "一碗", "请问", "看到", "大师级", "顶级", "天气",
]);

export const EN_STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "you", "are", "was", "were",
  "have", "has", "had", "not", "but", "what", "when", "where", "who", "why",
  "how", "from", "they", "them", "their", "there", "here", "just", "like",
  "about", "into", "out", "can", "will", "would", "could", "should", "been",
  "very", "much", "more", "some", "any", "all", "one", "two", "watching", "first",
]);

export type SemanticLangKey = "zh" | "multilingual";

export const SEMANTIC_MODEL_SPECS: Record<
  SemanticLangKey,
  {
    model_id: string;
    onnx_id: string;
    dim: number;
    pooling: "cls" | "mean";
    query_prefix: string;
    passage_prefix: string;
    theta: number;
    tau: number;
  }
> = {
  zh: {
    model_id: "BAAI/bge-small-zh-v1.5",
    onnx_id: "Xenova/bge-small-zh-v1.5",
    dim: 512,
    pooling: "cls",
    query_prefix: "",
    passage_prefix: "",
    theta: 0.38,
    tau: 0.06,
  },
  multilingual: {
    model_id: "intfloat/multilingual-e5-small",
    onnx_id: "Xenova/multilingual-e5-small",
    dim: 384,
    pooling: "mean",
    query_prefix: "query: ",
    passage_prefix: "passage: ",
    theta: 0.79,
    tau: 0.03,
  },
};

export function detectSemanticLang(texts: string[], lang = "auto"): SemanticLangKey {
  if (lang === "zh") return "zh";
  if (lang === "en" || lang === "multilingual") return "multilingual";
  const nonSpam = texts
    .slice(0, 300)
    .map((t) => t.normalize("NFKC"))
    .filter((t) => !SHARED_SPAM_RE.test(t));
  const sample = (nonSpam.length > 0 ? nonSpam : texts.slice(0, 300)).join(" ");
  const compact = sample.replace(/\s+/g, "");
  if (!compact) return "zh";
  const kanaMatches = compact.match(/[\u3040-\u30ff]/g);
  if (kanaMatches && kanaMatches.length / compact.length >= 0.05) {
    return "multilingual";
  }
  const cjkMatches = compact.match(/[\u4e00-\u9fff]/g) || [];
  const alnumCjkMatches = compact.match(/[A-Za-z0-9\u4e00-\u9fff\u3040-\u30ff]/g) || [];
  if (alnumCjkMatches.length === 0 || cjkMatches.length / alnumCjkMatches.length < 0.15) {
    return "multilingual";
  }
  return "zh";
}

export function fmtMmss(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function resolveAutoBinSec(durationSec: number): number {
  if (durationSec <= 180) return 5;
  if (durationSec <= 900) return 15;
  if (durationSec <= 2700) return 30;
  return 60;
}

/**
 * Safely parse local .xml, .csv, .jsonl, or .json files right inside the browser
 * (enforcing 20MB cap and blocking XML <!DOCTYPE / <!ENTITY XXE payloads).
 */
export async function parseClientUploadFile(
  file: File
): Promise<{ items: Array<[number, string]>; format: string; title: string }> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("Uploaded file exceeds 20 MB limit.");
  }
  const raw = await file.text();
  const name = file.name || "uploaded.csv";
  const ext = (name.split(".").pop() || "csv").toLowerCase();
  const stem = name.replace(/\.[^.]+$/, "") || "uploaded";

  if (ext === "xml") {
    if (/<!DOCTYPE|<!ENTITY/i.test(raw)) {
      throw new Error("Rejected unsafe XML containing DOCTYPE or ENTITY declarations.");
    }
    const doc = new DOMParser().parseFromString(raw, "text/xml");
    const items: Array<[number, string]> = [];
    // Bilibili <d p="sec,...">text</d>
    const dNodes = Array.from(doc.getElementsByTagName("d"));
    for (const node of dNodes) {
      const p = node.getAttribute("p") || "";
      const sec = Number(p.split(",")[0]);
      const txt = (node.textContent || "").normalize("NFKC").trim();
      if (Number.isFinite(sec) && sec >= 0 && txt) {
        items.push([sec, txt]);
      }
    }
    // Niconico <chat vpos="centisec">text</chat>
    if (items.length === 0) {
      const chatNodes = Array.from(doc.getElementsByTagName("chat"));
      for (const node of chatNodes) {
        const vpos = Number(node.getAttribute("vpos"));
        const txt = (node.textContent || "").normalize("NFKC").trim();
        if (Number.isFinite(vpos) && vpos >= 0 && txt) {
          items.push([vpos / 100.0, txt]);
        }
      }
    }
    items.sort((a, b) => a[0] - b[0]);
    return { items, format: "xml", title: stem };
  }

  if (ext === "jsonl" || ext === "ndjson") {
    const items: Array<[number, string]> = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const sec = Number(
        obj.video_sec ?? obj.sec ?? obj.time ?? obj.timestamp ?? obj.offset_seconds ?? 0
      );
      const txt = String(obj.text ?? obj.content ?? obj.message ?? obj.body ?? "")
        .normalize("NFKC")
        .trim();
      if (Number.isFinite(sec) && sec >= 0 && txt) {
        items.push([sec, txt]);
      }
    }
    items.sort((a, b) => a[0] - b[0]);
    return { items, format: "jsonl", title: stem };
  }

  if (ext === "json") {
    const parsed = JSON.parse(raw);
    const arr: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.comments)
      ? parsed.comments
      : [];
    const items: Array<[number, string]> = [];
    for (const obj of arr) {
      const sec = Number(
        obj.video_sec ?? obj.sec ?? obj.content_offset_seconds ?? obj.time ?? 0
      );
      const msgObj = obj.message as Record<string, unknown> | string | undefined;
      const txt = String(
        obj.text ?? obj.content ?? (typeof msgObj === "object" ? msgObj?.body : msgObj) ?? ""
      )
        .normalize("NFKC")
        .trim();
      if (Number.isFinite(sec) && sec >= 0 && txt) {
        items.push([sec, txt]);
      }
    }
    items.sort((a, b) => a[0] - b[0]);
    return { items, format: "json", title: stem };
  }

  // CSV fallback
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { items: [], format: "csv", title: stem };
  const splitCsvRow = (row: string): string[] => {
    const cols: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cols.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    return cols;
  };
  const header = splitCsvRow(lines[0]).map((h) => h.trim().toLowerCase());
  const secIdx = Math.max(
    0,
    header.findIndex((h) => ["video_sec", "sec", "秒", "time", "timestamp"].includes(h))
  );
  const txtIdx = Math.max(
    secIdx === 0 ? 1 : 0,
    header.findIndex((h) => ["text", "弹幕", "content", "comment", "message"].includes(h))
  );
  const items: Array<[number, string]> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i]);
    const sec = Number(cols[secIdx]);
    const txt = String(cols[txtIdx] ?? "").normalize("NFKC").trim();
    if (Number.isFinite(sec) && sec >= 0 && txt) {
      items.push([sec, txt]);
    }
  }
  items.sort((a, b) => a[0] - b[0]);
  return { items, format: "csv", title: stem };
}
