import { DEFAULT_PUBLIC_API_BASE } from "../apiClient";
import type {
  AnalyzeResponse,
  BackendType,
  CustomTaxonomyRow,
  HealthResponse,
  Lang,
  PreflightReport,
  SourceType,
} from "../types";

export const CHART_FONT_FAMILY =
  'Inter, "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const DEFAULT_CUSTOM_ROWS: CustomTaxonomyRow[] = [
  { label: "开心", description: "笑声、玩梗、赞美", examples: "哈哈,笑死,太强了", color: "#f17b1e" },
  { label: "惊讶", description: "震惊、不可思议", examples: "卧槽,离谱,惊呆", color: "#07a4f6" },
  { label: "感动", description: "温暖、致敬、泪目", examples: "泪目,好暖,破防", color: "#32b39b" },
  { label: "无感", description: "中性或日常打卡", examples: "打卡,路过", color: "#71717a" },
];

export const TAXONOMY_DISPLAY: Record<
  string,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  zh_danmaku_5: {
    zh: "中文视频弹幕（默认五情绪）",
    en: "Chinese Video & Danmaku (5 Emotions)",
    descZh: "适合 B 站等中文弹幕与视频评论，识别开心、惊讶、感动、愤怒与无感。",
    descEn: "Built for Bilibili & Chinese video comments across 5 core reactions.",
  },
  en_stream_emotions: {
    zh: "英文直播与聊天",
    en: "English Livestream Chat",
    descZh: "适合 YouTube Live 与 Twitch 英文聊天，追踪观众实时情绪起伏。",
    descEn: "Built for YouTube Live & Twitch chat to track audience reactions.",
  },
  classroom_feedback: {
    zh: "课堂与讲座互动",
    en: "Classroom & Lecture Feedback",
    descZh: "适合网课弹幕与教学回放，定位学生困惑、顿悟、提问与参与高点。",
    descEn: "Spot when students feel confused, have an aha moment, or ask questions.",
  },
};

export function providerShortName(baseUrl: string): string {
  const u = baseUrl.toLowerCase();
  if (u.includes("deepseek")) return "DeepSeek";
  if (u.includes("generativelanguage.googleapis.com")) return "Gemini";
  if (u.includes("anthropic.com")) return "Claude";
  if (u.includes("siliconflow")) return "硅基流动";
  if (u.includes("dashscope.aliyuncs.com")) return "阿里百炼";
  if (u.includes("volces.com")) return "火山豆包";
  if (u.includes("bigmodel.cn")) return "智谱 GLM";
  if (u.includes("moonshot.cn")) return "Kimi";
  if (u.includes("huggingface.co")) return "Hugging Face";
  if (u.includes("openrouter")) return "OpenRouter";
  if (u.includes("openai.com")) return "OpenAI";
  if (u.includes("together")) return "Together";
  if (u.includes("groq")) return "Groq";
  if (u.includes("runpod")) return "RunPod";
  if (u.includes("modal.run") || u.includes("modal.direct")) return "Modal";
  if (u.includes(":11434")) return "Ollama";
  if (u.includes(":1234")) return "LM Studio";
  try {
    return new URL(baseUrl).hostname.replace(/^api\./, "");
  } catch {
    return "Custom AI";
  }
}

export function backendHostShortName(apiBase: string, lang: Lang): string {
  const clean = apiBase.trim().replace(/\/+$/, "");
  if (!clean || clean === DEFAULT_PUBLIC_API_BASE) {
    return lang === "zh" ? "默认引擎" : "Default Engine";
  }
  const u = clean.toLowerCase();
  if (u.includes("127.0.0.1") || u.includes("localhost")) {
    return lang === "zh" ? "本机后端" : "Local";
  }
  if (u.includes("modal.run") || u.includes("modal.direct")) {
    return "Modal";
  }
  if (
    u.includes("trycloudflare.com") ||
    u.includes("ngrok") ||
    u.includes("gradio.live") ||
    u.includes("colab")
  ) {
    return lang === "zh" ? "Colab 隧道" : "Tunnel";
  }
  if (u.includes("onrender.com")) return "Render";
  if (u.includes("railway.app")) return "Railway";
  if (u.includes("fly.dev")) return "Fly.io";
  if (u.includes("run.app")) return "Cloud Run";
  if (u.includes("hf.space")) return "HF Spaces";
  if (u.includes("zeabur.app")) return "Zeabur";
  try {
    return new URL(clean).hostname.replace(/^www\./, "");
  } catch {
    return lang === "zh" ? "自有后端" : "Custom Server";
  }
}

export function cleanSampleTitle(raw: string): string {
  const parts = raw.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : raw;
}

export function isYoutubeUrl(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  return /(?:^https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/|youtu\.be\/)/.test(s);
}

export function evaluatePreflight(params: {
  lang: Lang;
  sourceType: SourceType;
  sampleId: string;
  urlInput: string;
  uploadedFile: File | null;
  extraFiles: File[];
  taxonomyId: string;
  discoverMaxCategories: number;
  customRows: CustomTaxonomyRow[];
  health: HealthResponse | null;
  connectionState: "checking" | "connected" | "demo";
  youtubeApiKey: string;
  backend: BackendType;
  isUniversalAiActive: boolean;
}): PreflightReport {
  const isZh = params.lang === "zh";
  const hasUrl = Boolean(params.urlInput.trim());
  const effSource: SourceType =
    params.sourceType === "sample"
      ? "sample"
      : params.sourceType === "upload" || (params.uploadedFile && !hasUrl)
      ? "upload"
      : isYoutubeUrl(params.urlInput)
      ? "youtube"
      : params.sourceType === "youtube"
      ? "youtube"
      : "bilibili";

  // 1. Source check
  let sourceOk = true;
  let sourceLabel = "";
  let blocker: string | null = null;
  let actionLabel: string | null = null;
  let actionTab: "universal" | "service" | "custom" | null = null;

  if (effSource === "sample") {
    sourceLabel = isZh ? "内置样例" : "Sample";
  } else if (effSource === "upload") {
    if (!params.uploadedFile) {
      sourceOk = false;
      sourceLabel = isZh ? "未选文件" : "No file";
      blocker = isZh ? "请先选择或拖入本地文件" : "Select or drop a local file first";
    } else {
      const nFiles = 1 + params.extraFiles.length;
      sourceLabel =
        nFiles > 1
          ? isZh
            ? `多轨文件 (${nFiles})`
            : `Multi-track (${nFiles})`
          : params.uploadedFile.name;
    }
  } else if (effSource === "youtube") {
    if (!hasUrl) {
      sourceOk = false;
      sourceLabel = isZh ? "未填 YouTube 链接" : "No YouTube URL";
      blocker = isZh ? "请填写公开 YouTube 视频链接" : "Enter a public YouTube URL";
    } else {
      sourceLabel = isZh ? "YouTube 链接" : "YouTube URL";
    }
  } else {
    if (!hasUrl) {
      sourceOk = false;
      sourceLabel = isZh ? "未填 B 站链接" : "No Bilibili URL";
      blocker = isZh ? "请填写 B 站视频链接或 BV 号" : "Enter a Bilibili link or BV ID";
    } else {
      sourceLabel = isZh ? "B 站链接" : "Bilibili URL";
    }
  }

  // 2. Service & capability check
  let serviceOk = true;
  let serviceChecking = false;
  let serviceLabel = "";
  const needsLiveServer = effSource === "bilibili" || effSource === "youtube";
  const isMultitrackUpload =
    effSource === "upload" &&
    (params.extraFiles.length > 0 ||
      Boolean(params.uploadedFile?.name.toLowerCase().endsWith(".info.json")) ||
      Boolean(params.uploadedFile?.name.toLowerCase().endsWith(".srt")) ||
      Boolean(params.uploadedFile?.name.toLowerCase().endsWith(".vtt")));

  if (needsLiveServer || isMultitrackUpload) {
    if (params.connectionState === "checking" && !params.health) {
      serviceOk = false;
      serviceChecking = true;
      serviceLabel = isZh ? "正在检测后端..." : "Checking server...";
      blocker = blocker || (isZh ? "正在探测后端服务能力，请稍候 1 秒" : "Checking backend capabilities...");
    } else if (!params.health) {
      serviceOk = false;
      serviceLabel = isZh ? "未连后端" : "No server";
      if (!blocker) {
        blocker =
          effSource === "youtube"
            ? isZh
              ? "未连接计算后端，无法直接解析 YouTube 链接（可点右侧配置服务，或直接拖入本地 .srt / .info.json）。"
              : "Connect a backend server to analyze YouTube URLs, or drop local .srt / .info.json files."
            : effSource === "bilibili"
            ? isZh
              ? "读取 B 站链接需连接后端服务（点击右上角「接入模型与算力」）。"
              : "Live Bilibili links require a connected backend server."
            : isZh
            ? "多轨与 .srt/.vtt/.info.json 解析需连接后端服务。"
            : "Multi-track & subtitle uploads require a connected backend.";
        actionLabel = isZh ? "配置服务" : "Server Setup";
        actionTab = "service";
      }
    } else if (effSource === "youtube") {
      const caps = params.health.capabilities;
      if (!caps || !caps.multitrack) {
        serviceOk = false;
        serviceLabel = isZh ? "后端需升级" : "Update server";
        if (!blocker) {
          blocker = isZh
            ? `当前后端（v${params.health.version}）尚未同步 YouTube 多轨接口，请更新 Modal / 本机服务或先拖入本地文件。`
            : `Connected backend (v${params.health.version}) lacks YouTube multi-track support yet.`;
          actionLabel = isZh ? "切换或查看后端" : "Check Server";
          actionTab = "service";
        }
      } else if (params.youtubeApiKey.trim()) {
        serviceLabel = isZh ? "YouTube API Key 就绪" : "YouTube API Key";
      } else if (caps.youtube_keyless) {
        serviceLabel = isZh ? "免 Key 开源抓取 (yt-dlp)" : "Keyless (yt-dlp)";
      } else if (caps.youtube_server_key) {
        serviceLabel = isZh ? "云端密钥就绪" : "Server Key Ready";
      } else {
        serviceOk = false;
        serviceLabel = isZh ? "缺少抓取能力" : "Need Key / yt-dlp";
        if (!blocker) {
          blocker = isZh
            ? "当前服务端未安装 yt-dlp 且未配密钥，请填入临时 YouTube API Key 或改传本地文件。"
            : "Server lacks yt-dlp & YouTube key. Enter a session API key or upload local files.";
          actionLabel = isZh ? "填写 Key" : "Add Key";
          actionTab = "service";
        }
      }
    } else {
      serviceLabel = isZh ? `后端已连 (v${params.health.version})` : `Server v${params.health.version}`;
    }
  } else {
    serviceLabel = isZh ? "本地即算就绪" : "Local Ready";
  }

  // 3. Taxonomy & AI mode check
  let modeOk = true;
  let modeLabel = "";
  const validCustom = params.customRows.filter((r) => r.label.trim().length > 0).length;
  if (params.taxonomyId === "__auto__") {
    modeLabel = isZh
      ? `自动识别 (${params.discoverMaxCategories}类)`
      : `Auto (${params.discoverMaxCategories})`;
  } else if (params.taxonomyId === "__custom__") {
    if (validCustom < 2) {
      modeOk = false;
      modeLabel = isZh ? "词表至少 2 类" : "Need 2+ classes";
      if (!blocker) {
        blocker = isZh ? "手动自定义情绪词表至少需要 2 个非空分类。" : "Custom taxonomy needs at least 2 labels.";
        actionLabel = isZh ? "编辑词表" : "Edit Categories";
        actionTab = "custom";
      }
    } else {
      modeLabel = isZh ? `手动词表 (${validCustom}类)` : `Manual (${validCustom})`;
    }
  } else {
    modeLabel = isZh ? "默认五情绪" : "Default (5)";
  }

  if (modeOk && params.backend === "openai" && !params.isUniversalAiActive) {
    modeOk = false;
    modeLabel = isZh ? "待填大模型 Key" : "Need AI Key";
    if (!blocker) {
      blocker = isZh ? "当前选择了在线大模型方式，请先填写 API Key 或切回基础词典。" : "Enter your LLM API key or switch scoring method.";
      actionLabel = isZh ? "填写模型密钥" : "Configure AI";
      actionTab = "universal";
    }
  }

  return {
    ready: sourceOk && serviceOk && modeOk,
    steps: [
      { id: "source", ok: sourceOk, label: sourceLabel },
      { id: "service", ok: serviceOk, checking: serviceChecking, label: serviceLabel },
      { id: "mode", ok: modeOk, label: modeLabel },
    ],
    blockerMessage: blocker,
    actionLabel,
    actionTab,
  };
}

export function buildSourceKey(
  sourceType: SourceType,
  sampleId: string,
  bilibiliUrl: string,
  uploadedFile: File | null,
  extraFiles: File[] = []
): string {
  if (sourceType === "sample") return `sample:${sampleId}`;
  if (sourceType === "bilibili" || sourceType === "youtube") return `${sourceType}:${bilibiliUrl.trim()}`;
  const filesSig = [uploadedFile, ...extraFiles]
    .filter((f): f is File => Boolean(f))
    .map((f) => `${f.name}:${f.size}`)
    .join("|");
  return `upload:${filesSig}`;
}

export function buildConfigKey(params: {
  sourceKey: string;
  taxonomyId: string;
  discoverMaxCategories: number;
  binMode: "auto" | "custom";
  binSecInput: string;
  relativeProgress: boolean;
  backend: BackendType;
  modelName: string;
  extApiBaseUrl: string;
  extModelName: string;
  titleOverride: string;
  customRows: CustomTaxonomyRow[];
  alignComments?: boolean;
}): string {
  const customPart =
    params.taxonomyId === "__custom__"
      ? JSON.stringify(
          params.customRows.map((r) => [r.label, r.description, r.examples, r.color])
        )
      : "";
  return JSON.stringify([
    params.sourceKey,
    params.taxonomyId,
    params.taxonomyId === "__auto__" ? params.discoverMaxCategories : 0,
    params.binMode,
    params.binMode === "custom" ? params.binSecInput : "auto",
    params.relativeProgress,
    params.backend,
    params.modelName,
    params.extApiBaseUrl.trim(),
    params.extModelName.trim(),
    params.titleOverride.trim(),
    Boolean(params.alignComments),
    customPart,
  ]);
}

export interface ContentUnitLabels {
  tabName: string;
  countUnit: string;
  totalBarName: string;
  chartHint: string;
  showNeutral: string;
  searchPlaceholder: string;
  sparsityTitle: string;
  primaryTrack: string | null;
}

export function getContentUnitLabels(
  result: AnalyzeResponse,
  lang: Lang
): ContentUnitLabels {
  const multitrack =
    result.manifest &&
    typeof result.manifest === "object" &&
    "multitrack" in result.manifest &&
    result.manifest.multitrack &&
    typeof result.manifest.multitrack === "object"
      ? (result.manifest.multitrack as Record<string, unknown>)
      : null;
  const primaryTrack =
    multitrack && typeof multitrack.primary_track === "string"
      ? multitrack.primary_track
      : null;

  const sourceType = result.meta.source_type;
  const sourceFormat = (result.meta.source_format || "").toLowerCase();

  if (primaryTrack === "transcript" || sourceFormat === "srt" || sourceFormat === "vtt") {
    return lang === "zh"
      ? {
          tabName: "字幕",
          countUnit: "条字幕",
          totalBarName: "总字幕数",
          chartHint: "点曲线筛选右侧字幕，滚轮缩放",
          showNeutral: "显示平淡与中性字幕",
          searchPlaceholder: "搜字幕里的词...",
          sparsityTitle: "字幕数量偏少",
          primaryTrack,
        }
      : {
          tabName: "Subtitles",
          countUnit: "subtitles",
          totalBarName: "Total Subtitles",
          chartHint: "Click curve to filter subtitles, scroll to zoom",
          showNeutral: "Show neutral subtitles",
          searchPlaceholder: "Search subtitles...",
          sparsityTitle: "Sparse subtitles",
          primaryTrack,
        };
  }

  if (sourceType === "youtube" || sourceFormat.startsWith("youtube")) {
    return lang === "zh"
      ? {
          tabName: "评论",
          countUnit: "条评论",
          totalBarName: "总评论数",
          chartHint: "点曲线筛选右侧评论，滚轮缩放",
          showNeutral: "显示平淡与中性评论",
          searchPlaceholder: "搜评论里的词...",
          sparsityTitle: "评论数量偏少",
          primaryTrack,
        }
      : {
          tabName: "Comments",
          countUnit: "comments",
          totalBarName: "Total Comments",
          chartHint: "Click curve to filter comments, scroll to zoom",
          showNeutral: "Show neutral comments",
          searchPlaceholder: "Search comments...",
          sparsityTitle: "Sparse comments",
          primaryTrack,
        };
  }

  return lang === "zh"
    ? {
        tabName: "弹幕",
        countUnit: "条弹幕",
        totalBarName: "总弹幕数",
        chartHint: "点曲线筛选右侧弹幕，滚轮缩放",
        showNeutral: "显示平淡与打卡弹幕",
        searchPlaceholder: "搜弹幕里的词...",
        sparsityTitle: "弹幕数量偏少",
        primaryTrack,
      }
    : {
        tabName: "Comments",
        countUnit: "comments",
        totalBarName: "Total Comments",
        chartHint: "Click curve to filter comments, scroll to zoom",
        showNeutral: "Show neutral & routine",
        searchPlaceholder: "Search comments...",
        sparsityTitle: "Sparse data",
        primaryTrack,
      };
}

export function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
