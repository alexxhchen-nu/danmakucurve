import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig } from "motion/react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Cat,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Flame,
  Globe,
  Link2,
  Loader2,
  MessageSquare,
  Moon,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  PieChart,
  Play,
  PlugZap,
  Server,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trees,
  Upload,
  Wand2,
} from "lucide-react";
import type {
  AnalyzeResponse,
  BackendType,
  CustomTaxonomyRow,
  DiscoverResponse,
  HealthResponse,
  Lang,
  PresetsResponse,
  SourceType,
} from "./types";
import { getCopy, localizeLabel } from "./i18n";
import {
  autoConnectBackend,
  getStoredApiBase,
  runAnalyze,
  runDiscover,
  setStoredApiBase,
} from "./apiClient";
import { downloadCsv, downloadManifest } from "./utils/export";
import { rescoreDemoSnapshot } from "./utils/clientCustomScore";
import {
  buildBaseAnalyzeShell,
  discoverTopicsDirect,
  parseUploadedDanmakuFile,
  presetToCustomRows,
  scoreCommentsDirectAi,
  type ApiProtocol,
  type AuthHeaderStyle,
} from "./utils/browserDirectAi";
import { PeakCards } from "./components/PeakCards";
import { CommentInspector } from "./components/CommentInspector";
import { BackendModal, type ConfigTab } from "./components/BackendModal";
import { EmotionDonutCard } from "./components/EmotionDonutCard";
import { DiscoveryReviewCard } from "./components/DiscoveryReviewCard";
import { StartHomeStage } from "./components/StartHomeStage";
import { BrandIdentIntro } from "./components/BrandIdentIntro";
import { runWithViewTransition } from "./lib/motion";
import { resolveSeriesColor } from "./lib/palette";
import { useAnimatedNumber } from "./hooks/useAnimatedNumber";
import { DEFAULT_PRESETS } from "./defaultPresets";

const EmotionChart = lazy(() => import("./components/EmotionChart"));

const DEFAULT_CUSTOM_ROWS: CustomTaxonomyRow[] = [
  { label: "开心", description: "笑声、玩梗、赞美", examples: "哈哈,笑死,太强了", color: "#8e6a00" },
  { label: "惊讶", description: "震惊、不可思议", examples: "卧槽,离谱,惊呆", color: "#1d7870" },
  { label: "感动", description: "温暖、致敬、泪目", examples: "泪目,好暖,破防", color: "#205ea6" },
  { label: "无感", description: "中性或日常打卡", examples: "打卡,路过", color: "#878580" },
];

const TAXONOMY_DISPLAY: Record<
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

function providerShortName(baseUrl: string): string {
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

function cleanSampleTitle(raw: string): string {
  const parts = raw.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : raw;
}

function buildSourceKey(
  sourceType: SourceType,
  sampleId: string,
  bilibiliUrl: string,
  uploadedFile: File | null
): string {
  if (sourceType === "sample") return `sample:${sampleId}`;
  if (sourceType === "bilibili") return `bilibili:${bilibiliUrl.trim()}`;
  return `upload:${uploadedFile ? `${uploadedFile.name}:${uploadedFile.size}` : ""}`;
}

function buildConfigKey(params: {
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
    customPart,
  ]);
}

function SampleIcon({ id, active }: { id: string; active?: boolean }) {
  const cls = `w-4 h-4 ${active ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"}`;
  if (id === "sample_hajimi") return <Music2 className={cls} strokeWidth={1.8} />;
  if (id === "sample_cat_house") return <Cat className={cls} strokeWidth={1.8} />;
  if (id === "sample_mountain_water") return <Trees className={cls} strokeWidth={1.8} />;
  return <Sparkles className={cls} strokeWidth={1.8} />;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("zh");
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem("danmakucurve_theme") === "dark";
    } catch {
      return false;
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("danmakucurve_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("danmakucurve_inspector_collapsed") === "true";
    } catch {
      return false;
    }
  });

  // Backend connection state
  const [apiBase, setApiBase] = useState<string>(() => getStoredApiBase());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connectionState, setConnectionState] = useState<"checking" | "connected" | "demo">("checking");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [presets, setPresets] = useState<PresetsResponse>(DEFAULT_PRESETS);
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [backendModalTab, setBackendModalTab] = useState<ConfigTab>("universal");
  const [identRunKey, setIdentRunKey] = useState<number>(0);
  const [showBrandIdent, setShowBrandIdent] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    try {
      return sessionStorage.getItem("dc_brand_ident_seen_v1") !== "1";
    } catch {
      return true;
    }
  });

  // Input form state
  const [sourceType, setSourceType] = useState<SourceType>("sample");
  const [sampleId, setSampleId] = useState<string>("sample_cat_house");
  const [bilibiliUrl, setBilibiliUrl] = useState<string>("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [taxonomyId, setTaxonomyId] = useState<string>("zh_danmaku_5");
  const [customRows, setCustomRows] = useState<CustomTaxonomyRow[]>(DEFAULT_CUSTOM_ROWS);

  // Analysis options (naturally phrased, collapsed by default)
  const [binMode, setBinMode] = useState<"auto" | "custom">("auto");
  const [binSecInput, setBinSecInput] = useState<string>("10");
  const [relativeProgress, setRelativeProgress] = useState<boolean>(false);
  const [backend, setBackend] = useState<BackendType>("rule");
  const [modelName, setModelName] = useState<string>("Qwen/Qwen2.5-1.5B-Instruct");
  const [extApiBaseUrl, setExtApiBaseUrl] = useState<string>("https://api.deepseek.com/v1");
  const [extApiKey, setExtApiKey] = useState<string>("");
  const [extModelName, setExtModelName] = useState<string>("deepseek-chat");
  const [extProtocol, setExtProtocol] = useState<ApiProtocol>("auto");
  const [extAuthHeader, setExtAuthHeader] = useState<AuthHeaderStyle>("auto");
  const [extCustomHeaders, setExtCustomHeaders] = useState<string>("");
  const [titleOverride, setTitleOverride] = useState<string>("");

  // Visualization & Result state
  const [loading, setLoading] = useState<boolean>(false);
  const [discoverLoading, setDiscoverLoading] = useState<boolean>(false);
  const [discoveryResult, setDiscoveryResult] = useState<DiscoverResponse | null>(null);
  const [discoveryReviewOpen, setDiscoveryReviewOpen] = useState<boolean>(false);
  const [discoverMaxCategories, setDiscoverMaxCategories] = useState<number>(5);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [lastAnalyzedKey, setLastAnalyzedKey] = useState<string | null>(null);
  const [lastAnalyzedSourceKey, setLastAnalyzedSourceKey] = useState<string | null>(null);
  const [proportion, setProportion] = useState<boolean>(false);
  const [showNeutral, setShowNeutral] = useState<boolean>(false);
  const [selectedBin, setSelectedBin] = useState<number | null>(null);
  const [focusedTaxLabel, setFocusedTaxLabel] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"comments" | "peaks" | "breakdown">("comments");
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const chartExportRef = useRef<(() => void) | null>(null);
  const t = getCopy(lang);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem("danmakucurve_theme", dark ? "dark" : "light");
    } catch {
      // ignore
    }
  }, [dark]);

  useEffect(() => {
    try {
      localStorage.setItem("danmakucurve_sidebar_collapsed", String(sidebarCollapsed));
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem("danmakucurve_inspector_collapsed", String(inspectorCollapsed));
    } catch {
      // ignore
    }
  }, [inspectorCollapsed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && exportMenuOpen) {
        setExportMenuOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "[" && e.key !== "]") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      if (e.key === "[") {
        setSidebarCollapsed((prev) => !prev);
      } else {
        setInspectorCollapsed((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [exportMenuOpen]);

  const loadBackendInfo = useCallback(async (base: string) => {
    setConnectionState("checking");
    const found = await autoConnectBackend(base);
    if (found) {
      if (found.activeBase !== base) {
        setApiBase(found.activeBase);
      }
      setHealth(found.health);
      setLatencyMs(found.latencyMs);
      setConnectionState("connected");
      setPresets(found.presets);
      if (found.presets.samples.length > 0) {
        setSampleId((prev) =>
          found.presets.samples.some((s) => s.id === prev)
            ? prev
            : found.presets.samples[0].id
        );
      }
      if (found.presets.models.length > 0) {
        setModelName(found.presets.models[0]);
      }
    } else {
      setHealth(null);
      setLatencyMs(null);
      setConnectionState("demo");
    }
  }, []);

  const openConfigModal = useCallback((tab: ConfigTab = "universal") => {
    setBackendModalTab(tab);
    setBackendModalOpen(true);
  }, []);

  const isUniversalAiActive =
    backend === "openai" &&
    Boolean(
      extApiKey.trim() ||
        extCustomHeaders.trim() ||
        health?.server_api_key ||
        extApiBaseUrl.includes("127.0.0.1") ||
        extApiBaseUrl.includes("localhost")
    );

  useEffect(() => {
    loadBackendInfo(apiBase);
  }, [apiBase, loadBackendInfo]);

  const executeAnalyze = useCallback(
    async (override?: {
      sourceType?: SourceType;
      sampleId?: string;
      file?: File | null;
      taxonomyId?: string;
      customRows?: CustomTaxonomyRow[];
    }) => {
      const activeSource = override?.sourceType ?? sourceType;
      const activeSample = override?.sampleId ?? sampleId;
      const activeFile = override?.file !== undefined ? override.file : uploadedFile;
      const activeTaxonomy = override?.taxonomyId ?? taxonomyId;
      const activeCustomRows = override?.customRows ?? customRows;
      const activeSourceKey = buildSourceKey(activeSource, activeSample, bilibiliUrl, activeFile);
      const recordAnalyzedSnapshot = (effTaxonomy: string, effRows: CustomTaxonomyRow[]) => {
        setLastAnalyzedSourceKey(activeSourceKey);
        setLastAnalyzedKey(
          buildConfigKey({
            sourceKey: activeSourceKey,
            taxonomyId: effTaxonomy,
            discoverMaxCategories,
            binMode,
            binSecInput,
            relativeProgress,
            backend,
            modelName,
            extApiBaseUrl,
            extModelName,
            titleOverride,
            customRows: effRows,
          })
        );
      };

      // When user picked "__auto__" (Dynamic Topic Detection), automatically run discover + score in one step!
      if (activeTaxonomy === "__auto__") {
        setError(null);
        if (!health) {
          if (activeSource === "bilibili") {
            openConfigModal("service");
            return;
          }
          setDiscoverLoading(true);
          setLoading(true);
          setSelectedBin(null);
          try {
            if (activeSource === "sample" && !isUniversalAiActive) {
              const [discRes, sampleRes] = await Promise.all([
                fetch(`/demo/discover_${activeSample}.json`),
                fetch(`/demo/${activeSample}.json`),
              ]);
              if (!discRes.ok || !sampleRes.ok) {
                throw new Error("Demo snapshot unavailable");
              }
              const disc = (await discRes.json()) as DiscoverResponse;
              const baseData = (await sampleRes.json()) as AnalyzeResponse;
              const mappedRows: CustomTaxonomyRow[] = disc.categories.map((c) => ({
                label: c.label,
                description: c.description,
                examples: c.examples.join(", "),
                color: c.color,
                is_default: c.is_default,
                estimated_hits: c.estimated_hits,
                estimated_ratio: c.estimated_ratio,
                sample_quotes: c.sample_quotes,
              }));
              setCustomRows(mappedRows);
              setDiscoveryResult(disc);
              setDiscoveryReviewOpen(false);
              setResult(rescoreDemoSnapshot(baseData, mappedRows));
              recordAnalyzedSnapshot(activeTaxonomy, mappedRows);
            } else {
              let rawItems;
              let baseShell: AnalyzeResponse;
              if (activeSource === "sample") {
                const sampleRes = await fetch(`/demo/${activeSample}.json`);
                if (!sampleRes.ok) throw new Error("Sample unavailable");
                baseShell = (await sampleRes.json()) as AnalyzeResponse;
                rawItems = baseShell.comments.map((c) => ({ video_sec: c.sec, text: c.text }));
              } else {
                if (!activeFile) throw new Error(lang === "zh" ? "请先选择弹幕文件" : "Select a file first");
                rawItems = await parseUploadedDanmakuFile(activeFile);
                baseShell = buildBaseAnalyzeShell(
                  rawItems,
                  titleOverride.trim() || activeFile.name.replace(/\.[^.]+$/, ""),
                  binMode,
                  Number(binSecInput) || 10,
                  relativeProgress
                );
              }
              if (isUniversalAiActive) {
                const uniOpts = {
                  protocol: extProtocol,
                  authHeader: extAuthHeader,
                  customHeaders: extCustomHeaders,
                };
                const disc = await discoverTopicsDirect(
                  rawItems,
                  discoverMaxCategories,
                  extApiBaseUrl,
                  extApiKey,
                  extModelName,
                  baseShell.meta.title,
                  uniOpts
                );
                const mappedRows: CustomTaxonomyRow[] = disc.categories.map((c) => ({
                  label: c.label,
                  description: c.description,
                  examples: c.examples.join(", "),
                  color: c.color,
                  is_default: c.is_default,
                  estimated_hits: c.estimated_hits,
                  estimated_ratio: c.estimated_ratio,
                  sample_quotes: c.sample_quotes,
                }));
                setCustomRows(mappedRows);
                setDiscoveryResult(disc);
                setDiscoveryReviewOpen(false);
                const scored = await scoreCommentsDirectAi(
                  baseShell,
                  mappedRows,
                  extApiBaseUrl,
                  extApiKey,
                  extModelName,
                  uniOpts
                );
                setResult(scored);
                recordAnalyzedSnapshot(activeTaxonomy, mappedRows);
              } else {
                const fallbackPreset = presets.taxonomies[0];
                const fallbackRows = fallbackPreset ? presetToCustomRows(fallbackPreset) : DEFAULT_CUSTOM_ROWS;
                setCustomRows(fallbackRows);
                setResult(rescoreDemoSnapshot(baseShell, fallbackRows));
                recordAnalyzedSnapshot(activeTaxonomy, fallbackRows);
              }
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setDiscoverLoading(false);
            setLoading(false);
          }
          return;
        }

        setDiscoverLoading(true);
        setLoading(true);
        setSelectedBin(null);
        try {
          const discFd = new FormData();
          discFd.append("source_type", activeSource);
          if (activeSource === "sample") discFd.append("sample_id", activeSample);
          else if (activeSource === "bilibili") discFd.append("url", bilibiliUrl.trim());
          else if (activeSource === "upload" && activeFile) discFd.append("file", activeFile);
          discFd.append("max_categories", String(discoverMaxCategories));
          const discBackend = backend === "openai" ? "openai" : "auto";
          discFd.append("backend", discBackend);
          if (discBackend === "openai") {
            discFd.append("api_base_url", extApiBaseUrl.trim());
            discFd.append("api_key", extApiKey.trim());
            discFd.append("model_name", extModelName.trim());
            discFd.append("api_protocol", extProtocol);
            discFd.append("auth_header", extAuthHeader);
            if (extCustomHeaders.trim()) discFd.append("custom_headers_json", extCustomHeaders.trim());
          }
          if (titleOverride.trim()) discFd.append("title", titleOverride.trim());

          const disc = await runDiscover(apiBase, discFd);
          const mappedRows: CustomTaxonomyRow[] = disc.categories.map((c) => ({
            label: c.label,
            description: c.description,
            examples: c.examples.join(", "),
            color: c.color,
            is_default: c.is_default,
            estimated_hits: c.estimated_hits,
            estimated_ratio: c.estimated_ratio,
            sample_quotes: c.sample_quotes,
          }));
          setCustomRows(mappedRows);
          setDiscoveryResult(disc);
          setDiscoveryReviewOpen(false);

          const anaFd = new FormData();
          anaFd.append("source_type", activeSource);
          if (activeSource === "sample") anaFd.append("sample_id", activeSample);
          else if (activeSource === "bilibili") anaFd.append("url", bilibiliUrl.trim());
          else if (activeSource === "upload" && activeFile) anaFd.append("file", activeFile);
          anaFd.append("taxonomy_id", "__custom__");
          anaFd.append("custom_taxonomy_json", JSON.stringify(mappedRows));
          anaFd.append("bin_sec", binMode === "custom" ? binSecInput : "auto");
          anaFd.append("relative_progress", String(relativeProgress));
          const effBackend: BackendType =
            backend === "rule" && disc.engine === "semantic" && health.backends.includes("semantic")
              ? "semantic"
              : backend === "semantic" && !health.backends.includes("semantic")
              ? "rule"
              : backend;
          anaFd.append("backend", effBackend);
          if (effBackend === "openai") {
            anaFd.append("api_base_url", extApiBaseUrl.trim());
            anaFd.append("api_key", extApiKey.trim());
            anaFd.append("model_name", extModelName.trim());
            anaFd.append("api_protocol", extProtocol);
            anaFd.append("auth_header", extAuthHeader);
            if (extCustomHeaders.trim()) anaFd.append("custom_headers_json", extCustomHeaders.trim());
          } else if (effBackend === "hf" || effBackend === "vllm") {
            anaFd.append("model_name", modelName);
          }
          if (titleOverride.trim()) anaFd.append("title", titleOverride.trim());

          const res = await runAnalyze(apiBase, anaFd);
          setResult(res);
          recordAnalyzedSnapshot(activeTaxonomy, mappedRows);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setDiscoverLoading(false);
          setLoading(false);
        }
        return;
      }

      // Browser-direct mode when no Python backend is connected yet
      if (!health) {
        if (activeSource === "bilibili") {
          openConfigModal("service");
          return;
        }
        setLoading(true);
        setError(null);
        setSelectedBin(null);
        try {
          let baseData: AnalyzeResponse;
          if (activeSource === "sample") {
            const res = await fetch(`/demo/${activeSample}.json`);
            if (!res.ok) throw new Error(`Demo snapshot unavailable (HTTP ${res.status})`);
            baseData = (await res.json()) as AnalyzeResponse;
          } else {
            if (!activeFile) throw new Error(lang === "zh" ? "请先选择弹幕文件" : "Select a file first");
            const rawItems = await parseUploadedDanmakuFile(activeFile);
            baseData = buildBaseAnalyzeShell(
              rawItems,
              titleOverride.trim() || activeFile.name.replace(/\.[^.]+$/, ""),
              binMode,
              Number(binSecInput) || 10,
              relativeProgress
            );
          }

          const targetRows: CustomTaxonomyRow[] =
            activeTaxonomy === "__custom__"
              ? activeCustomRows
              : presetToCustomRows(
                  presets.taxonomies.find((tx) => tx.id === activeTaxonomy) || presets.taxonomies[0]
                );

          if (isUniversalAiActive) {
            const aiRes = await scoreCommentsDirectAi(
              baseData,
              targetRows,
              extApiBaseUrl,
              extApiKey,
              extModelName,
              {
                protocol: extProtocol,
                authHeader: extAuthHeader,
                customHeaders: extCustomHeaders,
              }
            );
            setResult(aiRes);
          } else if (activeSource === "sample" && activeTaxonomy === "zh_danmaku_5") {
            setResult(baseData);
          } else {
            setResult(rescoreDemoSnapshot(baseData, targetRows));
          }
          recordAnalyzedSnapshot(activeTaxonomy, activeCustomRows);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setError(null);
      setSelectedBin(null);

      const fd = new FormData();
      fd.append("source_type", activeSource);
      if (activeSource === "sample") {
        fd.append("sample_id", activeSample);
      } else if (activeSource === "bilibili") {
        fd.append("url", bilibiliUrl.trim());
      } else if (activeSource === "upload" && activeFile) {
        fd.append("file", activeFile);
      }

      fd.append("taxonomy_id", activeTaxonomy);
      if (activeTaxonomy === "__custom__") {
        fd.append("custom_taxonomy_json", JSON.stringify(activeCustomRows));
      }
      fd.append("bin_sec", binMode === "custom" ? binSecInput : "auto");
      fd.append("relative_progress", String(relativeProgress));

      const effectiveBackend: BackendType =
        backend === "rule" &&
        activeTaxonomy === "__custom__" &&
        discoveryResult?.engine === "semantic" &&
        health.backends.includes("semantic")
          ? "semantic"
          : backend === "semantic" && !health.backends.includes("semantic")
          ? "rule"
          : backend;

      fd.append("backend", effectiveBackend);
      if (effectiveBackend === "openai") {
        fd.append("api_base_url", extApiBaseUrl.trim());
        fd.append("api_key", extApiKey.trim());
        fd.append("model_name", extModelName.trim());
        fd.append("api_protocol", extProtocol);
        fd.append("auth_header", extAuthHeader);
        if (extCustomHeaders.trim()) fd.append("custom_headers_json", extCustomHeaders.trim());
      } else if (effectiveBackend === "hf" || effectiveBackend === "vllm") {
        fd.append("model_name", modelName);
      }
      if (titleOverride.trim()) {
        fd.append("title", titleOverride.trim());
      }

      try {
        const res = await runAnalyze(apiBase, fd);
        setResult(res);
        recordAnalyzedSnapshot(activeTaxonomy, activeCustomRows);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [
      apiBase,
      health,
      sourceType,
      sampleId,
      bilibiliUrl,
      uploadedFile,
      taxonomyId,
      customRows,
      discoverMaxCategories,
      discoveryResult,
      binMode,
      binSecInput,
      relativeProgress,
      backend,
      modelName,
      extApiBaseUrl,
      extApiKey,
      extModelName,
      extProtocol,
      extAuthHeader,
      extCustomHeaders,
      isUniversalAiActive,
      titleOverride,
      lang,
      openConfigModal,
      presets.taxonomies,
    ]
  );

  const executeDiscover = useCallback(
    async (opts?: {
      autoApply?: boolean;
      sourceType?: SourceType;
      sampleId?: string;
      file?: File | null;
    }) => {
      const autoApply = opts?.autoApply ?? true;
      const activeSource = opts?.sourceType ?? sourceType;
      const activeSample = opts?.sampleId ?? sampleId;
      const activeFile = opts?.file !== undefined ? opts.file : uploadedFile;

      setError(null);
      if (!health) {
        if (activeSource === "bilibili") {
          openConfigModal("service");
          return;
        }
        setDiscoverLoading(true);
        try {
          let disc: DiscoverResponse;
          if (activeSource === "sample" && !isUniversalAiActive) {
            const res = await fetch(`/demo/discover_${activeSample}.json`);
            if (!res.ok) throw new Error(`Discovery snapshot unavailable (HTTP ${res.status})`);
            disc = (await res.json()) as DiscoverResponse;
          } else {
            let rawItems;
            let title = titleOverride.trim() || "Video";
            if (activeSource === "sample") {
              const sRes = await fetch(`/demo/${activeSample}.json`);
              const sData = (await sRes.json()) as AnalyzeResponse;
              rawItems = sData.comments.map((c) => ({ video_sec: c.sec, text: c.text }));
              title = sData.meta.title;
            } else {
              if (!activeFile) throw new Error(lang === "zh" ? "请先选择弹幕文件" : "Select a file first");
              rawItems = await parseUploadedDanmakuFile(activeFile);
              title = titleOverride.trim() || activeFile.name.replace(/\.[^.]+$/, "");
            }
            if (!isUniversalAiActive) {
              openConfigModal("universal");
              return;
            }
            disc = await discoverTopicsDirect(
              rawItems,
              discoverMaxCategories,
              extApiBaseUrl,
              extApiKey,
              extModelName,
              title,
              {
                protocol: extProtocol,
                authHeader: extAuthHeader,
                customHeaders: extCustomHeaders,
              }
            );
          }
          const mappedRows: CustomTaxonomyRow[] = disc.categories.map((c) => ({
            label: c.label,
            description: c.description,
            examples: c.examples.join(", "),
            color: c.color,
            is_default: c.is_default,
            estimated_hits: c.estimated_hits,
            estimated_ratio: c.estimated_ratio,
            sample_quotes: c.sample_quotes,
          }));
          setCustomRows(mappedRows);
          setDiscoveryResult(disc);
          if (autoApply) {
            setTaxonomyId("__custom__");
            setDiscoveryReviewOpen(false);
            await executeAnalyze({
              sourceType: activeSource,
              sampleId: activeSample,
              file: activeFile,
              taxonomyId: "__custom__",
              customRows: mappedRows,
            });
          } else {
            setDiscoveryReviewOpen(true);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setDiscoverLoading(false);
        }
        return;
      }

      setDiscoverLoading(true);
      const fd = new FormData();
      fd.append("source_type", activeSource);
      if (activeSource === "sample") {
        fd.append("sample_id", activeSample);
      } else if (activeSource === "bilibili") {
        fd.append("url", bilibiliUrl.trim());
      } else if (activeSource === "upload" && activeFile) {
        fd.append("file", activeFile);
      }
      fd.append("max_categories", String(discoverMaxCategories));
      const discBackend = backend === "openai" ? "openai" : "auto";
      fd.append("backend", discBackend);
      if (discBackend === "openai") {
        fd.append("api_base_url", extApiBaseUrl.trim());
        fd.append("api_key", extApiKey.trim());
        fd.append("model_name", extModelName.trim());
        fd.append("api_protocol", extProtocol);
        fd.append("auth_header", extAuthHeader);
        if (extCustomHeaders.trim()) fd.append("custom_headers_json", extCustomHeaders.trim());
      }
      if (titleOverride.trim()) {
        fd.append("title", titleOverride.trim());
      }

      try {
        const disc = await runDiscover(apiBase, fd);
        const mappedRows: CustomTaxonomyRow[] = disc.categories.map((c) => ({
          label: c.label,
          description: c.description,
          examples: c.examples.join(", "),
          color: c.color,
          is_default: c.is_default,
          estimated_hits: c.estimated_hits,
          estimated_ratio: c.estimated_ratio,
          sample_quotes: c.sample_quotes,
        }));
        setCustomRows(mappedRows);
        setDiscoveryResult(disc);
        if (autoApply) {
          setTaxonomyId("__custom__");
          setDiscoveryReviewOpen(false);
          await executeAnalyze({
            sourceType: activeSource,
            sampleId: activeSample,
            file: activeFile,
            taxonomyId: "__custom__",
            customRows: mappedRows,
          });
        } else {
          setDiscoveryReviewOpen(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setDiscoverLoading(false);
      }
    },
    [
      apiBase,
      health,
      sourceType,
      sampleId,
      bilibiliUrl,
      uploadedFile,
      discoverMaxCategories,
      backend,
      extApiBaseUrl,
      extApiKey,
      extModelName,
      extProtocol,
      extAuthHeader,
      extCustomHeaders,
      isUniversalAiActive,
      titleOverride,
      lang,
      openConfigModal,
      executeAnalyze,
    ]
  );

  const currentSourceKey = buildSourceKey(sourceType, sampleId, bilibiliUrl, uploadedFile);
  const currentConfigKey = buildConfigKey({
    sourceKey: currentSourceKey,
    taxonomyId,
    discoverMaxCategories,
    binMode,
    binSecInput,
    relativeProgress,
    backend,
    modelName,
    extApiBaseUrl,
    extModelName,
    titleOverride,
    customRows,
  });
  const canAnalyze =
    sourceType === "sample" ||
    (sourceType === "bilibili" && Boolean(bilibiliUrl.trim())) ||
    (sourceType === "upload" && Boolean(uploadedFile));
  const stagedSourceDiffersFromResult =
    Boolean(result) && currentSourceKey !== lastAnalyzedSourceKey;
  const hasPendingChanges = !result || currentConfigKey !== lastAnalyzedKey;
  const modalWillReanalyze = Boolean(result) && !stagedSourceDiffersFromResult;

  const handleConfirmDiscovered = () => {
    setTaxonomyId("__custom__");
    setDiscoveryReviewOpen(false);
    if (modalWillReanalyze) {
      void executeAnalyze({ taxonomyId: "__custom__", customRows });
    }
  };

  const handleResetDefaultTaxonomy = () => {
    setTaxonomyId("zh_danmaku_5");
    setDiscoveryReviewOpen(false);
    setDiscoveryResult(null);
    if (modalWillReanalyze) {
      void executeAnalyze({ taxonomyId: "zh_danmaku_5" });
    }
  };

  const handleLaunchSampleFromStart = (id: string, mode: "emotion" | "topic") => {
    setSourceType("sample");
    setSampleId(id);
    setDiscoveryReviewOpen(false);
    setDiscoveryResult(null);
    const nextTax = mode === "topic" ? "__auto__" : "zh_danmaku_5";
    setTaxonomyId(nextTax);
    void executeAnalyze({ sourceType: "sample", sampleId: id, taxonomyId: nextTax });
  };

  const isStartHome = !result && !loading && !error;

  const handleIdentComplete = useCallback(() => {
    try {
      sessionStorage.setItem("dc_brand_ident_seen_v1", "1");
    } catch {
      // Ignore sessionStorage failures in restricted contexts
    }
    setShowBrandIdent(false);
  }, []);

  const handleReturnStartHome = () => {
    if (isStartHome) {
      setIdentRunKey((k) => k + 1);
      setShowBrandIdent(true);
      return;
    }
    runWithViewTransition(() => {
      setResult(null);
      setLastAnalyzedKey(null);
      setLastAnalyzedSourceKey(null);
      setDiscoveryReviewOpen(false);
      setError(null);
      setSelectedBin(null);
    });
  };

  const engineSummaryLabel = isUniversalAiActive
    ? `${providerShortName(extApiBaseUrl)} · ${extModelName}`
    : backend === "hf" || backend === "vllm"
    ? `GPU · ${modelName.split("/").pop()}`
    : backend === "semantic" && health?.backends.includes("semantic")
    ? lang === "zh"
      ? "双语句向量"
      : "Semantic"
    : connectionState === "connected"
    ? lang === "zh"
      ? "已连后端"
      : "Connected"
    : lang === "zh"
    ? "内置快速词表"
    : "Built-in Fast";

  const dominantNonNeutral = result
    ? result.distribution
        .filter((d) => !d.is_default)
        .sort((a, b) => b.count - a.count)[0] || result.distribution[0]
    : null;

  const emotionalTotal = result
    ? (() => {
        const nonDefault = result.distribution
          .filter((d) => !d.is_default && d.count > 0)
          .reduce((sum, d) => sum + d.count, 0);
        return nonDefault > 0 ? nonDefault : result.meta.total;
      })()
    : 0;

  const animatedTotal = useAnimatedNumber(result?.meta.total ?? 0, 380);
  const animatedDominantPct = useAnimatedNumber(
    dominantNonNeutral ? dominantNonNeutral.ratio * 100 : 0,
    380
  );

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AnimatePresence>
        {showBrandIdent && (
          <BrandIdentIntro
            key={identRunKey}
            lang={lang}
            onComplete={handleIdentComplete}
          />
        )}
      </AnimatePresence>
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
        {(loading || discoverLoading) && (
          <div
            className="loading-bar-track absolute inset-x-0 bottom-0 h-[2.5px]"
            role="progressbar"
            aria-label={t.runningBtn}
          >
            <div className="loading-bar-fill" />
          </div>
        )}
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-14 py-1.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleReturnStartHome}
            className="pressable min-h-[48px] sm:min-h-[36px] flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg px-1"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-ink)] flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-base text-[var(--text-primary)]">
                  DanmakuCurve
                </span>
                <span className="hidden sm:inline text-[13px] text-[var(--text-muted)]">
                  {t.brandSub}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {/* Universal AI / GPU / Server Connection Pill */}
            <button
              type="button"
              onClick={() => openConfigModal("universal")}
              title={latencyMs ? `${t.backendConfigTitle} (${latencyMs} ms)` : t.backendConfigTitle}
              className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1.5 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              {connectionState === "checking" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isUniversalAiActive || connectionState === "connected"
                      ? "bg-emerald-500"
                      : "bg-amber-400"
                  }`}
                />
              )}
              <PlugZap className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="sr-only sm:not-sr-only font-medium">
                {isUniversalAiActive
                  ? providerShortName(extApiBaseUrl)
                  : connectionState === "connected"
                  ? apiBase.includes("modal.run")
                    ? "Modal"
                    : lang === "zh"
                    ? "已连服务"
                    : "Connected"
                  : lang === "zh"
                  ? "接入模型与算力"
                  : "Connect AI / GPU"}
              </span>
            </button>

            {/* Language toggle */}
            <button
              type="button"
              onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
              className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center gap-1 text-[13px] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title={lang === "zh" ? "Switch language to English" : "切换为中文"}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === "zh" ? "EN" : "中文"}</span>
            </button>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              className="pressable min-h-[48px] min-w-[48px] sm:min-h-[36px] sm:min-w-0 inline-flex items-center justify-center p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title="Toggle Theme"
            >
              <span className="theme-icon-wrap" data-dark={dark ? "true" : "false"}>
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Start-Only Launchpad (Intercom x Midjourney) vs Full Studio Workspace */}
      {isStartHome ? (
        <main className="flex-1 w-full">
          <StartHomeStage
            lang={lang}
            dark={dark}
            presets={presets}
            bilibiliUrl={bilibiliUrl}
            uploadedFile={uploadedFile}
            taxonomyId={taxonomyId}
            discoverMaxCategories={discoverMaxCategories}
            binMode={binMode}
            binSecInput={binSecInput}
            relativeProgress={relativeProgress}
            customRows={customRows}
            engineSummaryLabel={engineSummaryLabel}
            isEngineConnected={isUniversalAiActive || connectionState === "connected"}
            onChangeBilibiliUrl={setBilibiliUrl}
            onSelectFile={(f) => {
              setUploadedFile(f);
              if (f) {
                setSourceType("upload");
              }
            }}
            onChangeTaxonomyId={setTaxonomyId}
            onChangeDiscoverMax={setDiscoverMaxCategories}
            onChangeBinMode={setBinMode}
            onChangeBinSecInput={setBinSecInput}
            onChangeRelativeProgress={setRelativeProgress}
            onOpenCustomModal={() => {
              setTaxonomyId("__custom__");
              setDiscoveryReviewOpen(true);
            }}
            onOpenEngineModal={() => openConfigModal("universal")}
            onSubmitStart={() => {
              if (uploadedFile) {
                setSourceType("upload");
                void executeAnalyze({ sourceType: "upload", file: uploadedFile });
              } else if (bilibiliUrl.trim()) {
                setSourceType("bilibili");
                void executeAnalyze({ sourceType: "bilibili" });
              }
            }}
            onLaunchSample={handleLaunchSampleFromStart}
          />
        </main>
      ) : (
      <div
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className="studio-grid flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 xl:py-3.5 grid grid-cols-1 gap-5 items-start"
      >
        {/* Left Controls Column */}
        <div
          className={`space-y-4 lg:sticky lg:top-[70px] lg:max-h-[calc(100vh-88px)] overflow-x-hidden ${
            sidebarCollapsed
              ? "lg:overflow-y-hidden"
              : "lg:overflow-y-auto lg:overscroll-contain"
          }`}
        >
          <aside
            className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden ${
              sidebarCollapsed ? "px-3.5 py-2.5 lg:p-2" : "p-4"
            }`}
          >
            {/* Mobile Compact Collapsed Bar */}
            {sidebarCollapsed && (
              <div className="flex lg:hidden items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] truncate">
                  <Database className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
                  <span className="truncate">
                    {sourceType === "sample"
                      ? cleanSampleTitle(
                          (presets?.samples.find((s) => s.id === sampleId)?.[
                            lang === "zh" ? "title_zh" : "title_en"
                          ] || t.tabSample)
                        )
                      : sourceType === "bilibili"
                      ? bilibiliUrl.trim() || t.tabBilibili
                      : uploadedFile?.name || t.tabUpload}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  title={t.expandPanel}
                  aria-label={t.expandPanel}
                  className="pressable min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                >
                  <PanelLeftOpen className="w-4 h-4" strokeWidth={1.8} />
                  <span>{t.sourceHeading}</span>
                </button>
              </div>
            )}

            {/* Desktop Collapsed 56px Icon Rail */}
            {sidebarCollapsed && (
              <div className="hidden lg:flex flex-col items-center gap-2 py-1">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  title={t.expandPanel}
                  aria-label={t.expandPanel}
                  className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" strokeWidth={1.8} />
                </button>

                <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

                {(
                  [
                    { id: "sample", label: t.tabSample, icon: Sparkles },
                    { id: "bilibili", label: t.tabBilibili, icon: Link2 },
                    { id: "upload", label: t.tabUpload, icon: Upload },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSourceType(id);
                      setSidebarCollapsed(false);
                    }}
                    title={label}
                    aria-label={label}
                    className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                      sourceType === id
                        ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.8} />
                  </button>
                ))}

                <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

                <button
                  type="button"
                  disabled={loading || !canAnalyze}
                  onClick={() => executeAnalyze()}
                  title={
                    !result || stagedSourceDiffersFromResult
                      ? t.runBtn
                      : hasPendingChanges
                      ? t.reanalyzeChangedBtn
                      : t.reanalyzeBtn
                  }
                  aria-label={t.runBtn}
                  className="relative pressable w-9 h-9 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-ink)] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  {hasPendingChanges && canAnalyze && !loading && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[var(--bg-surface)]" />
                  )}
                </button>
              </div>
            )}

            {/* Full Controls Content */}
            <div className={`space-y-4 ${sidebarCollapsed ? "hidden" : ""}`}>
              {/* 1. Data Source */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Database className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.8} />
                    <span>{t.sourceHeading}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(true)}
                    title={t.collapsePanel}
                    aria-label={t.collapsePanel}
                    className="pressable inline-flex items-center justify-center w-8 h-8 lg:w-7 lg:h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  >
                    <PanelLeftClose className="w-4 h-4" strokeWidth={1.8} />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 text-xs">
                  {(
                    [
                      { id: "sample", label: t.tabSample, icon: Sparkles },
                      { id: "bilibili", label: t.tabBilibili, icon: Link2 },
                      { id: "upload", label: t.tabUpload, icon: Upload },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSourceType(id)}
                      className={`pressable flex items-center justify-center gap-1 py-1.5 rounded-md cursor-pointer ${
                        sourceType === id
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {sourceType === "sample" && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-[var(--text-muted)]">{t.sampleHint}</p>
                    <div className="space-y-1.5">
                      {(presets?.samples || []).map((s) => {
                        const isActive = sampleId === s.id;
                        const displayTitle = cleanSampleTitle(
                          lang === "zh" ? s.title_zh : s.title_en
                        );
                        const category = lang === "zh" ? s.category_zh : s.category_en;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setSampleId(s.id);
                              setDiscoveryReviewOpen(false);
                              if (taxonomyId === "__auto__") {
                                void executeAnalyze({
                                  sourceType: "sample",
                                  sampleId: s.id,
                                  taxonomyId: "__auto__",
                                });
                              } else if (taxonomyId === "__custom__" && discoveryResult) {
                                void executeDiscover({
                                  autoApply: true,
                                  sourceType: "sample",
                                  sampleId: s.id,
                                });
                              } else {
                                void executeAnalyze({
                                  sourceType: "sample",
                                  sampleId: s.id,
                                });
                              }
                            }}
                            className={`card-lift w-full text-left px-3 py-2.5 rounded-xl border text-xs cursor-pointer flex items-center gap-3 ${
                              isActive
                                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                : "border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                            }`}
                          >
                            <span
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                isActive ? "bg-[var(--bg-surface)]" : "bg-[var(--bg-subtle)]"
                              }`}
                            >
                              <SampleIcon id={s.id} active={isActive} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium text-[var(--text-primary)] truncate">
                                {displayTitle}
                              </span>
                              <span className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                                <span>{category}</span>
                                <span className="opacity-50">/</span>
                                <span>{s.bvid}</span>
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sourceType === "bilibili" && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={bilibiliUrl}
                      onChange={(e) => setBilibiliUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if ((e.ctrlKey || e.metaKey) && bilibiliUrl.trim() && !loading) {
                            void executeAnalyze({ sourceType: "bilibili" });
                          } else {
                            e.currentTarget.blur();
                          }
                        }
                      }}
                      placeholder={t.bilibiliPlaceholder}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                      {t.bilibiliHint}
                    </p>
                  </div>
                )}

                {sourceType === "upload" && (
                  <div className="space-y-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xml,.csv,.jsonl,.ndjson,.json"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setUploadedFile(f);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) {
                          setUploadedFile(f);
                        }
                      }}
                      className="pressable w-full rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] px-3 py-5 text-center cursor-pointer"
                    >
                      <Upload className="w-5 h-5 mx-auto text-[var(--accent-primary)] mb-1.5" />
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {uploadedFile ? uploadedFile.name : t.uploadDrop}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        {uploadedFile
                          ? `${(uploadedFile.size / 1024).toFixed(1)} KB`
                          : t.uploadHint}
                      </div>
                    </button>
                  </div>
                )}
              </div>

              {/* Strictly 3 Emotion Modes right on the sidebar: Default / Auto-Detect / Manual */}
              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {t.taxonomyHeading}
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 text-xs">
                  <button
                    type="button"
                    disabled={loading || discoverLoading}
                    onClick={() => {
                      setTaxonomyId("zh_danmaku_5");
                      setDiscoveryReviewOpen(false);
                    }}
                    className={`pressable py-1.5 px-1.5 rounded-md cursor-pointer ${
                      taxonomyId !== "__auto__" && taxonomyId !== "__custom__"
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {lang === "zh" ? "默认情绪" : "Default"}
                  </button>
                  <button
                    type="button"
                    disabled={loading || discoverLoading}
                    onClick={() => {
                      setTaxonomyId("__auto__");
                      setDiscoveryReviewOpen(false);
                    }}
                    className={`pressable inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md cursor-pointer ${
                      taxonomyId === "__auto__"
                        ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Wand2 className="w-3 h-3 shrink-0" />
                    <span>{lang === "zh" ? "自动识别" : "Auto"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading || discoverLoading}
                    onClick={() => {
                      setTaxonomyId("__custom__");
                      setDiscoveryReviewOpen(true);
                    }}
                    className={`pressable inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md cursor-pointer ${
                      taxonomyId === "__custom__"
                        ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] font-medium shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Pencil className="w-3 h-3 shrink-0" />
                    <span>{lang === "zh" ? "手动" : "Manual"}</span>
                  </button>
                </div>
              </div>

              {/* Single Universal Model / GPU / Server Connection Card right on sidebar */}
              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {lang === "zh" ? "算力与模型" : "Model & Compute"}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[165px]">
                    {isUniversalAiActive
                      ? `${providerShortName(extApiBaseUrl)} · ${extModelName}`
                      : backend === "hf" || backend === "vllm"
                      ? `GPU · ${modelName.split("/").pop()}`
                      : backend === "semantic" && health?.backends.includes("semantic")
                      ? lang === "zh"
                        ? "双语句向量"
                        : "Semantic"
                      : connectionState === "connected"
                      ? lang === "zh"
                        ? "已连后端"
                        : "Connected"
                      : lang === "zh"
                      ? "内置快速词表"
                      : "Built-in Fast"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openConfigModal("universal")}
                  className={`pressable w-full flex items-center justify-between gap-2 py-2 px-3 rounded-lg border text-xs cursor-pointer ${
                    isUniversalAiActive || connectionState === "connected"
                      ? "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)]/60 text-[var(--text-primary)] font-medium"
                      : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <PlugZap className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                    <span className="truncate">
                      {lang === "zh"
                        ? "接入任意模型 / 显卡 / 服务"
                        : "Connect Any Model / GPU / Server"}
                    </span>
                  </span>
                  <Server className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                </button>
              </div>

              {/* 2. Collapsible More Options */}
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className="pressable w-full flex items-center justify-between gap-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal
                      className="w-3.5 h-3.5 text-[var(--text-muted)]"
                      strokeWidth={1.8}
                    />
                    <span>{t.settingsToggle}</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      settingsOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {settingsOpen && (
                  <div className="animate-stage-enter space-y-3.5 pt-3">
                    {/* Category Template & Auto-Discovery */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {lang === "zh" ? "情绪分类模式" : "Emotion Mode"}
                        </label>
                        <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <span>{t.discoverMaxCountLabel}</span>
                          <select
                            value={discoverMaxCategories}
                            onChange={(e) => setDiscoverMaxCategories(Number(e.target.value))}
                            className="px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] tabular-nums"
                          >
                            {[4, 5, 6, 7].map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <select
                        value={
                          taxonomyId === "__auto__" || taxonomyId === "__custom__"
                            ? taxonomyId
                            : "zh_danmaku_5"
                        }
                        onChange={(e) => {
                          setTaxonomyId(e.target.value);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      >
                        <option value="zh_danmaku_5">
                          {lang === "zh"
                            ? "默认五情绪（开心 / 惊讶 / 感动 / 愤怒 / 无感）"
                            : "Default (5 Basic Emotions)"}
                        </option>
                        <option value="__auto__">
                          {lang === "zh"
                            ? "自动识别细分情绪（GoEmotions × 大连理工本体）"
                            : "Auto-Detect Fine Emotions"}
                        </option>
                        <option value="__custom__">
                          {lang === "zh" ? "手动自定义情绪词表" : "Manual Custom Emotions"}
                        </option>
                      </select>

                      {taxonomyId === "__auto__" && (
                        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                          {lang === "zh"
                            ? "将基于标准心理学情感本体库自动识别本视频观众的细分情绪；出图后可随时微调名称与代表词。"
                            : "Automatically identifies fine-grained viewer emotions from this video's comments."}
                        </p>
                      )}

                      {taxonomyId !== "__custom__" &&
                        (() => {
                          const activeTax = presets?.taxonomies.find(
                            (tx) => tx.id === taxonomyId
                          );
                          const meta = TAXONOMY_DISPLAY[taxonomyId];
                          if (!activeTax) return null;
                          return (
                            <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2 space-y-1.5">
                              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                                {meta
                                  ? lang === "zh"
                                    ? meta.descZh
                                    : meta.descEn
                                  : activeTax.description}
                              </p>
                                <div className="flex flex-wrap gap-1.5">
                                {activeTax.labels.map((lab) => {
                                  const color = resolveSeriesColor(
                                    activeTax.colors[lab],
                                    dark,
                                    lab === activeTax.default_label
                                  );
                                  const isFocused = focusedTaxLabel === lab;
                                  return (
                                    <button
                                      key={lab}
                                      type="button"
                                      onMouseEnter={() => setFocusedTaxLabel(lab)}
                                      onFocus={() => setFocusedTaxLabel(lab)}
                                      onClick={() =>
                                        setFocusedTaxLabel((prev) => (prev === lab ? null : lab))
                                      }
                                      className={`pressable inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border cursor-pointer ${
                                        isFocused
                                          ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-medium"
                                          : "bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)]"
                                      }`}
                                    >
                                      <span
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{ backgroundColor: color }}
                                      />
                                      <span>{localizeLabel(lab, lang)}</span>
                                    </button>
                                  );
                                })}
                              </div>
                              {(() => {
                                const targetLab =
                                  focusedTaxLabel && activeTax.labels.includes(focusedTaxLabel)
                                    ? focusedTaxLabel
                                    : activeTax.labels[0];
                                if (!targetLab) return null;
                                const desc = activeTax.descriptions[targetLab] || "";
                                const exs = activeTax.examples[targetLab]?.slice(0, 5) || [];
                                if (!desc && exs.length === 0) return null;
                                return (
                                  <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] space-y-1">
                                    <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: resolveSeriesColor(
                                            activeTax.colors[targetLab],
                                            dark,
                                            targetLab === activeTax.default_label
                                          ),
                                        }}
                                      />
                                      <span>{localizeLabel(targetLab, lang)}</span>
                                      {desc && (
                                        <span className="font-normal text-[var(--text-secondary)]">
                                          · {desc}
                                        </span>
                                      )}
                                    </div>
                                    {exs.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                                        <span>{lang === "zh" ? "代表弹幕：" : "Examples:"}</span>
                                        {exs.map((ex) => (
                                          <span
                                            key={ex}
                                            className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                                          >
                                            {ex}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })()}

                      {taxonomyId === "__custom__" && (
                        <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2 space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {customRows.map((row, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: resolveSeriesColor(
                                      row.color,
                                      dark,
                                      Boolean(row.is_default)
                                    ),
                                  }}
                                />
                                <span>{row.label || t.colLabel}</span>
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => setDiscoveryReviewOpen(true)}
                            className="pressable w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{t.editCustomRowsBtn}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Time Interval */}
                    <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        {t.binSecLabel}
                      </label>
                      <div className="flex items-center gap-2">
                        <select
                          value={binMode}
                          onChange={(e) => setBinMode(e.target.value as "auto" | "custom")}
                          className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        >
                          <option value="auto">{t.binAuto}</option>
                          <option value="custom">{t.binCustom}</option>
                        </select>
                        {binMode === "custom" && (
                          <input
                            type="number"
                            min={1}
                            max={600}
                            value={binSecInput}
                            onChange={(e) => setBinSecInput(e.target.value)}
                            className="w-20 px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                          />
                        )}
                      </div>
                      <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] pt-1 cursor-pointer leading-snug">
                        <input
                          type="checkbox"
                          checked={relativeProgress}
                          onChange={(e) => setRelativeProgress(e.target.checked)}
                          className="accent-[var(--accent-primary)] mt-0.5"
                        />
                        <span>{t.relativeProgress}</span>
                      </label>
                    </div>

                    <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        {t.titleOverrideLabel}
                      </label>
                      <input
                        type="text"
                        value={titleOverride}
                        onChange={(e) => setTitleOverride(e.target.value)}
                        placeholder={t.titleOverridePlaceholder}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                      />
                    </div>

                    {result && (
                      <button
                        type="button"
                        onClick={() => downloadManifest(result)}
                        className="pressable w-full inline-flex items-center justify-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        <FileJson className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>{t.exportManifest}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Explicit Staged Config Status & Primary CTA (always visible) */}
              <div className="space-y-2 pt-1">
                {hasPendingChanges && canAnalyze && !loading && (
                  <div
                    data-testid="sidebar-pending-banner"
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)]/70 border border-[var(--accent-primary)]/25 text-[11px] text-[var(--text-primary)] leading-snug"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0" />
                    <span>
                      {!result || stagedSourceDiffersFromResult
                        ? t.readyToAnalyzeHint
                        : t.pendingChangesHint}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  data-testid="sidebar-analyze-btn"
                  disabled={loading || !canAnalyze}
                  onClick={() => executeAnalyze()}
                  className={`pressable w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-[var(--accent-ink)] text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed ${
                    hasPendingChanges && canAnalyze && !loading
                      ? "ring-2 ring-[var(--accent-primary)]/30 shadow-sm"
                      : ""
                  }`}
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.runningBtn}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span>
                        {!result || stagedSourceDiffersFromResult
                          ? t.runBtn
                          : hasPendingChanges
                          ? t.reanalyzeChangedBtn
                          : t.reanalyzeBtn}
                      </span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {t.nonPoliticalNote}
              </p>
            </div>
          </aside>
        </div>

        {/* Main Analytical Stage */}
        <main className={`flex flex-col gap-3 min-w-0 ${result ? "xl:h-[calc(100vh-88px)]" : ""}`}>
          {/* Inline Loading Status Bar */}
          {(loading || discoverLoading) && (
            <div className="animate-stage-enter rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                  <span>{discoverLoading ? t.discoveringBtn : t.runningBtn}</span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {sourceType === "bilibili"
                    ? lang === "zh"
                      ? "正在拉取并归类 B 站弹幕..."
                      : "Fetching & scoring Bilibili comments..."
                    : lang === "zh"
                    ? "正在计算情绪曲线与高点..."
                    : "Computing emotion timeline & peaks..."}
                </span>
              </div>
              <div className="loading-bar-track h-1.5 w-full rounded-full">
                <div className="loading-bar-fill rounded-full" />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <div className="font-semibold text-rose-900 dark:text-rose-200">
                  {t.errorTitle}
                </div>
                <div className="text-rose-800 dark:text-rose-300 font-mono-num">{error}</div>
                <div className="text-rose-700/80 dark:text-rose-300/80">{t.retryHint}</div>
              </div>
            </div>
          )}

          {/* Loading Skeleton */}
          {loading && !result && (
            <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-primary)]" />
              <div className="text-sm text-[var(--text-secondary)]">{t.runningBtn}</div>
            </section>
          )}

          {/* Results Editing Desk: Fixed-Height Middle Curve + Compact Peak Strip, Right 3-Tab Inspector */}
          {result && (
            <div
              key={`${result.meta.source_ref}-${result.meta.elapsed_sec}`}
              data-inspector-collapsed={inspectorCollapsed ? "true" : "false"}
              className="desk-grid animate-stage-enter grid grid-cols-1 gap-4 items-start xl:flex-1 xl:min-h-0 xl:items-stretch"
            >
              {/* Left Primary Analytical Column */}
              <div className="min-w-0 flex flex-col gap-2.5 xl:h-full xl:min-h-0">
                {/* Compact Desk Header: Title + Inline Metrics + Unified Export Dropdown */}
                <div className="shrink-0 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h1 className="font-display text-xl text-[var(--text-primary)] leading-tight truncate">
                      {result.meta.title || t.chartTitle}
                    </h1>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span>
                        <strong className="font-semibold text-[var(--text-primary)]">
                          {Math.round(animatedTotal).toLocaleString()}
                        </strong>{" "}
                        {lang === "zh" ? "条弹幕" : "comments"}
                      </span>
                      <span className="text-[var(--border-strong)]">·</span>
                      <span>
                        {t.kpiDuration}{" "}
                        <strong className="font-semibold text-[var(--text-primary)]">
                          {result.meta.duration_str}
                        </strong>
                      </span>
                      {dominantNonNeutral && (
                        <>
                          <span className="text-[var(--border-strong)]">·</span>
                          <span>
                            {t.kpiDominant}{" "}
                            <strong
                              className="font-semibold"
                              style={{ color: dominantNonNeutral.color }}
                            >
                              {localizeLabel(dominantNonNeutral.label, lang)}{" "}
                              {animatedDominantPct.toFixed(1)}%
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(taxonomyId === "__auto__" ||
                      taxonomyId === "__custom__" ||
                      Boolean(discoveryResult)) && (
                      <button
                        type="button"
                        onClick={() => setDiscoveryReviewOpen(true)}
                        className="pressable min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t.discoverEditAgain}</span>
                      </button>
                    )}

                    <div ref={exportMenuRef} className="relative">
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={exportMenuOpen}
                        onClick={() => setExportMenuOpen((prev) => !prev)}
                        className="pressable min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>{t.exportMenu}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                            exportMenuOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {exportMenuOpen && (
                        <div
                          role="menu"
                          className="animate-stage-enter absolute right-0 mt-1.5 w-52 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg py-1 z-20"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportMenuOpen(false);
                              chartExportRef.current?.();
                            }}
                            className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                            <span>{t.exportPng} (PNG)</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportMenuOpen(false);
                              downloadCsv(result);
                            }}
                            className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>{t.exportCsv} (CSV)</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportMenuOpen(false);
                              downloadManifest(result);
                            }}
                            className="w-full min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <FileJson className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                            <span>{t.exportManifest}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Compact Sparsity Warning Strip when needed */}
                {result.sparsity.is_sparse && result.sparsity.warnings.length > 0 && (
                  <div className="shrink-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="font-semibold shrink-0">{t.sparsityTitle}:</span>
                    <span className="truncate">{result.sparsity.warnings.join(" ")}</span>
                  </div>
                )}

                {/* 1-Line Top 3 Highlights Quick-Jump Strip */}
                {result.peaks.length > 0 && (
                  <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                    <div
                      data-testid="peak-strip-scroll"
                      className="flex items-center gap-1.5 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                      <span
                        title={t.peaksQuickLabel}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] shrink-0"
                      >
                        <Flame className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span className="hidden 2xl:inline">{t.peaksQuickLabel}</span>
                      </span>
                      {result.peaks.slice(0, 3).map((peak, idx) => {
                        const isSelected = selectedBin === peak.bin_index;
                        const dotColor = resolveSeriesColor(
                          result.meta.taxonomy.colors[peak.dominant_label],
                          dark,
                          peak.dominant_label === result.meta.taxonomy.default_label
                        );
                        const startTime = peak.time_label.split(/[–-]/)[0].trim();
                        const localized = localizeLabel(peak.dominant_label, lang);
                        return (
                          <button
                            key={`${peak.bin_index}-${idx}`}
                            type="button"
                            title={`${peak.time_label} · ${localized} (${peak.total_count})`}
                            onClick={() => {
                              const next = selectedBin === peak.bin_index ? null : peak.bin_index;
                              setSelectedBin(next);
                              if (next !== null) {
                                setInspectorTab("comments");
                                setInspectorCollapsed(false);
                              }
                            }}
                            className={`pressable shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] tabular-nums cursor-pointer ${
                              isSelected
                                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                                : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 hover:border-[var(--border-strong)] text-[var(--text-primary)]"
                            }`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                            <span className="font-mono-num font-semibold">#{idx + 1}</span>
                            <span className="font-mono-num">{startTime}</span>
                            <span className="hidden sm:inline text-[var(--text-secondary)]">
                              {localized}
                            </span>
                            <span className="text-[var(--text-muted)]">({peak.total_count})</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setInspectorTab("peaks");
                        setInspectorCollapsed(false);
                      }}
                      className={`pressable shrink-0 inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg cursor-pointer whitespace-nowrap ${
                        !inspectorCollapsed && inspectorTab === "peaks"
                          ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <span>{t.peaksOpenTab}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Interactive ECharts Timeline (Async Lazy Chunk, Viewport-Locked on xl+) */}
                <Suspense
                  fallback={
                    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 h-[420px] xl:flex-1 xl:min-h-0 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                    </section>
                  }
                >
                  <EmotionChart
                    compactHeader
                    fillHeight
                    exportTriggerRef={chartExportRef}
                    result={result}
                    lang={lang}
                    dark={dark}
                    proportion={proportion}
                    showNeutral={showNeutral}
                    selectedBin={selectedBin}
                    onSelectBin={(idx) => {
                      setSelectedBin(idx);
                      if (idx !== null) {
                        setInspectorTab("comments");
                        setInspectorCollapsed(false);
                      }
                    }}
                    onToggleProportion={setProportion}
                    onToggleShowNeutral={setShowNeutral}
                  />
                </Suspense>
              </div>

              {/* Right Docked Sticky Three-Tab Inspector Rail (Collapsible to 56px on xl+) */}
              <aside
                className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden xl:sticky xl:top-[70px] flex flex-col ${
                  inspectorCollapsed
                    ? "xl:overflow-y-hidden xl:h-auto xl:self-start"
                    : "xl:h-full xl:min-h-0"
                }`}
              >
                {inspectorCollapsed ? (
                  <>
                    {/* Desktop Collapsed 56px Right Icon Rail */}
                    <div className="hidden xl:flex flex-col items-center gap-2 py-2.5 px-1">
                      <button
                        type="button"
                        onClick={() => setInspectorCollapsed(false)}
                        title={t.expandInspector}
                        aria-label={t.expandInspector}
                        className="pressable w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <PanelRightOpen className="w-4 h-4" strokeWidth={1.8} />
                      </button>

                      <div className="w-5 h-px bg-[var(--border-hairline)] my-0.5" />

                      <button
                        type="button"
                        onClick={() => {
                          setInspectorTab("comments");
                          setInspectorCollapsed(false);
                        }}
                        title={`${t.tabComments} (${result.meta.total.toLocaleString()})`}
                        aria-label={t.tabComments}
                        className={`relative pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                          inspectorTab === "comments"
                            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <MessageSquare className="w-4 h-4" strokeWidth={1.8} />
                        {selectedBin !== null && (
                          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setInspectorTab("peaks");
                          setInspectorCollapsed(false);
                        }}
                        title={`${t.tabPeaks} · ${result.peaks.length}`}
                        aria-label={t.tabPeaks}
                        className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                          inspectorTab === "peaks"
                            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <Flame className="w-4 h-4" strokeWidth={1.8} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setInspectorTab("breakdown");
                          setInspectorCollapsed(false);
                        }}
                        title={`${t.tabBreakdown} · ${emotionalTotal.toLocaleString()}`}
                        aria-label={t.tabBreakdown}
                        className={`pressable w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                          inspectorTab === "breakdown"
                            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <PieChart className="w-4 h-4" strokeWidth={1.8} />
                      </button>
                    </div>

                    {/* Mobile / Tablet Compact Collapsed Bar */}
                    <div className="flex xl:hidden items-center justify-between gap-2 px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] truncate">
                        <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" strokeWidth={1.8} />
                        <span className="truncate">
                          {t.tabComments} ({result.meta.total.toLocaleString()}) · {t.tabPeaks} · {t.tabBreakdown}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setInspectorCollapsed(false)}
                        title={t.expandInspector}
                        aria-label={t.expandInspector}
                        className="pressable min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                      >
                        <PanelRightOpen className="w-4 h-4" strokeWidth={1.8} />
                        <span>{t.inspectorTitle}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-stretch border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0">
                      <div
                        role="tablist"
                        aria-label={t.inspectorTitle}
                        className="flex-1 grid grid-cols-3 min-w-0"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={inspectorTab === "comments"}
                          onClick={() => setInspectorTab("comments")}
                          className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                            inspectorTab === "comments"
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t.tabComments} {result.meta.total.toLocaleString()}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={inspectorTab === "peaks"}
                          onClick={() => setInspectorTab("peaks")}
                          className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                            inspectorTab === "peaks"
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t.tabPeaks}
                          {result.peaks.length > 0 ? ` ${result.peaks.length}` : ""}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={inspectorTab === "breakdown"}
                          onClick={() => setInspectorTab("breakdown")}
                          className={`pressable min-h-[44px] sm:min-h-[40px] px-2 py-2 text-xs truncate cursor-pointer ${
                            inspectorTab === "breakdown"
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-[inset_0_-2px_0_var(--accent-primary)]"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t.tabBreakdown}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectorCollapsed(true)}
                        title={t.collapseInspector}
                        aria-label={t.collapseInspector}
                        className="pressable inline-flex items-center justify-center w-11 sm:w-9 shrink-0 border-l border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <PanelRightClose className="w-4 h-4" strokeWidth={1.8} />
                      </button>
                    </div>

                    {inspectorTab === "comments" ? (
                      <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
                        <CommentInspector
                          docked
                          result={result}
                          lang={lang}
                          dark={dark}
                          selectedBin={selectedBin}
                          onClearBin={() => setSelectedBin(null)}
                        />
                      </div>
                    ) : inspectorTab === "peaks" ? (
                      <div className="min-h-0 flex-1 overflow-y-auto">
                        <PeakCards
                          embedded
                          hideSparsity
                          result={result}
                          lang={lang}
                          dark={dark}
                          selectedBin={selectedBin}
                          onSelectBin={(idx) => {
                            const next = idx === selectedBin ? null : idx;
                            setSelectedBin(next);
                            if (next !== null) {
                              setInspectorTab("comments");
                              setInspectorCollapsed(false);
                            }
                          }}
                        />
                      </div>
                    ) : (
                      <div className="min-h-0 flex-1 overflow-y-auto">
                        <EmotionDonutCard
                          embedded
                          result={result}
                          lang={lang}
                          dark={dark}
                          presets={presets}
                          customRows={customRows}
                        />
                      </div>
                    )}
                  </>
                )}
              </aside>
            </div>
          )}
        </main>
      </div>
      )}

      {/* Category Configuration Popup Modal (Auto-Discovered & Manual Custom) */}
      <DiscoveryReviewCard
        open={discoveryReviewOpen}
        onClose={() => setDiscoveryReviewOpen(false)}
        discovery={discoveryResult}
        rows={customRows}
        lang={lang}
        loading={loading}
        willReanalyze={modalWillReanalyze}
        onChangeRows={setCustomRows}
        onConfirm={handleConfirmDiscovered}
        onResetDefault={handleResetDefaultTaxonomy}
      />

      {/* Universal Model / GPU / Server Config Modal */}
      <BackendModal
        open={backendModalOpen}
        initialTab={backendModalTab}
        lang={lang}
        currentBase={apiBase}
        currentHealth={health}
        backend={backend}
        modelName={modelName}
        availableServerModels={presets?.models || []}
        extApiBaseUrl={extApiBaseUrl}
        extApiKey={extApiKey}
        extModelName={extModelName}
        extProtocol={extProtocol}
        extAuthHeader={extAuthHeader}
        extCustomHeaders={extCustomHeaders}
        onClose={() => setBackendModalOpen(false)}
        onApplyService={(newBase, testedHealth, nextBackend, nextServerModel) => {
          setStoredApiBase(newBase);
          setApiBase(newBase);
          setHealth(testedHealth);
          setConnectionState(testedHealth ? "connected" : "demo");
          if (nextBackend) setBackend(nextBackend);
          if (nextServerModel) setModelName(nextServerModel);
          setBackendModalOpen(false);
        }}
        onApplyUniversalAi={(cfg) => {
          setExtApiBaseUrl(cfg.baseUrl);
          setExtApiKey(cfg.apiKey);
          setExtModelName(cfg.model);
          setExtProtocol(cfg.protocol);
          setExtAuthHeader(cfg.authHeader);
          setExtCustomHeaders(cfg.customHeaders);
          setBackend("openai");
          setBackendModalOpen(false);
        }}
        onResetToBuiltIn={() => {
          setExtApiKey("");
          setExtCustomHeaders("");
          setBackend(health?.backends.includes("semantic") ? "semantic" : "rule");
          setBackendModalOpen(false);
        }}
      />
    </div>
    </MotionConfig>
  );
}
