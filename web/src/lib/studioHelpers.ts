import type { BackendType, CustomTaxonomyRow, SourceType } from "../types";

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

export function cleanSampleTitle(raw: string): string {
  const parts = raw.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : raw;
}

export function isYoutubeUrl(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  return /(?:^https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/|youtu\.be\/)/.test(s);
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
