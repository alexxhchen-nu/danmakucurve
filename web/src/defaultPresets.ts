import type { PresetsResponse } from "./types";

/**
 * Static fallback metadata so the decoupled frontend (e.g. Cloudflare Pages)
 * renders all sample cards, emotion templates, and colored label chips immediately,
 * even before a FastAPI / Colab GPU backend is connected.
 */
export const DEFAULT_PRESETS: PresetsResponse = {
  samples: [
    {
      id: "sample_hajimi",
      bvid: "BV1JjZsYHEHE",
      title_zh: "鬼畜 · 哈基米：我无怨无悔",
      title_en: "Remix · Hajimi: No Regrets",
      category_zh: "鬼畜娱乐",
      category_en: "Remix / Humor",
    },
    {
      id: "sample_cat_house",
      bvid: "BV1614y197xJ",
      title_zh: "萌宠手工 · 给猫做房子",
      title_en: "Pets & DIY · Building a Cat House",
      category_zh: "萌宠手工",
      category_en: "Pets & Crafts",
    },
    {
      id: "sample_mountain_water",
      bvid: "BV1YNZvYzELw",
      title_zh: "自然动物 · 在山上放一盆水",
      title_en: "Wildlife · A Bowl of Water on the Mountain",
      category_zh: "自然动物",
      category_en: "Nature & Wildlife",
    },
  ],
  taxonomies: [
    {
      id: "zh_danmaku_5",
      name: "zh_danmaku_5",
      description: "中文视频弹幕五情绪分类",
      labels: ["开心", "惊讶", "感动", "愤怒", "无感"],
      default_label: "无感",
      colors: {
        开心: "#7c3aed",
        惊讶: "#0891b2",
        感动: "#db2777",
        愤怒: "#d97706",
        无感: "#a1a1aa",
      },
      descriptions: {
        开心: "笑声、玩梗、赞美、轻松愉快",
        惊讶: "震惊、反转、不可思议、感叹",
        感动: "温暖、共鸣、泪目、致敬",
        愤怒: "吐槽、不满、气愤、质疑",
        无感: "中性描述、打卡或无明显情绪",
      },
      examples: {
        开心: ["哈哈哈哈", "笑死我了", "太可爱了"],
        惊讶: ["卧槽", "这也行？", "惊呆了"],
        感动: ["泪目", "破防了", "好温暖"],
        愤怒: ["气死了", "离谱", "无语"],
        无感: ["打卡", "前排", "路过"],
      },
    },
    {
      id: "en_stream_emotions",
      name: "en_stream_emotions",
      description: "English livestream chat 5-emotion taxonomy",
      labels: ["Joy", "Surprise", "Moved", "Anger", "Neutral"],
      default_label: "Neutral",
      colors: {
        Joy: "#7c3aed",
        Surprise: "#0891b2",
        Moved: "#db2777",
        Anger: "#d97706",
        Neutral: "#a1a1aa",
      },
      descriptions: {
        Joy: "Laughter, hype, cheers, praise",
        Surprise: "Shock, plot twist, disbelief",
        Moved: "Wholesome, heartwarming, touching",
        Anger: "Frustration, salt, complaint",
        Neutral: "General chat or factual remark",
      },
      examples: {
        Joy: ["LMAO", "GG", "let's go!!"],
        Surprise: ["NO WAY", "WHAT?!", "plot twist"],
        Moved: ["wholesome", "crying rn", "respect"],
        Anger: ["rigged", "unfair", "ugh"],
        Neutral: ["hello", "first", "what game is this"],
      },
    },
    {
      id: "classroom_feedback",
      name: "classroom_feedback",
      description: "Classroom & lecture interaction feedback taxonomy",
      labels: ["Confused", "Insight", "Question", "Engagement", "Neutral"],
      default_label: "Neutral",
      colors: {
        Confused: "#d97706",
        Insight: "#7c3aed",
        Question: "#0891b2",
        Engagement: "#db2777",
        Neutral: "#a1a1aa",
      },
      descriptions: {
        Confused: "Lost, unclear step, needs slower pace",
        Insight: "Aha moment, suddenly makes sense",
        Question: "Asking for clarification or example",
        Engagement: "Answering prompts, cheering, active participation",
        Neutral: "Attendance check or plain note",
      },
      examples: {
        Confused: ["没听懂", "太快了", "confused here"],
        Insight: ["懂了！", "原来如此", "makes sense now"],
        Question: ["请问这里为什么？", "can we see an example?"],
        Engagement: ["选 B！", "同意", "great point"],
        Neutral: ["签到", "present", "noted"],
      },
    },
  ],
  models: [
    "Qwen/Qwen2.5-1.5B-Instruct",
    "Qwen/Qwen2.5-7B-Instruct",
    "Qwen/Qwen2.5-14B-Instruct",
    "Qwen/Qwen2.5-0.5B-Instruct",
  ],
};
