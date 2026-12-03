import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Cat,
  CheckCircle2,
  Clock,
  Database,
  FileJson,
  FileSpreadsheet,
  Globe,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Moon,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tags,
  Trash2,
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
  UiMode,
} from "./types";
import { getCopy, localizeLabel } from "./i18n";
import {
  fetchExternalModels,
  fetchHealth,
  fetchPresets,
  getStoredApiBase,
  runAnalyze,
  runDiscover,
  setStoredApiBase,
} from "./apiClient";
import { downloadCsv, downloadManifest } from "./utils/export";
import { rescoreDemoSnapshot } from "./utils/clientCustomScore";
import { parseClientUploadFile } from "./utils/danmakuLexicon";
import {
  analyzeSemanticInBrowser,
  discoverSemanticInBrowser,
  disposeSemanticWorker,
  type WorkerProgressEvent,
} from "./utils/semanticClient";
import { EmotionChart } from "./components/EmotionChart";
import { PeakCards } from "./components/PeakCards";
import { CommentInspector } from "./components/CommentInspector";
import { BackendModal } from "./components/BackendModal";
import { EmotionDonutCard } from "./components/EmotionDonutCard";
import { DiscoveryReviewCard } from "./components/DiscoveryReviewCard";
import { useAnimatedNumber } from "./hooks/useAnimatedNumber";
import { DEFAULT_PRESETS } from "./defaultPresets";

const DEFAULT_CUSTOM_ROWS: CustomTaxonomyRow[] = [
  { label: "开心", description: "笑声、玩梗、赞美", examples: "哈哈,笑死,太强了", color: "#7c3aed" },
  { label: "惊讶", description: "震惊、不可思议", examples: "卧槽,离谱,惊呆", color: "#0891b2" },
  { label: "感动", description: "温暖、致敬、泪目", examples: "泪目,好暖,破防", color: "#db2777" },
  { label: "无感", description: "中性或无明显情绪", examples: "打卡,路过", color: "#94a3b8" },
];

const TAXONOMY_DISPLAY: Record<
  string,
  { zh: string; en: string; descZh: string; descEn: string }
> = {
  zh_danmaku_5: {
    zh: "中文视频弹幕（默认）",
    en: "Chinese Video & Danmaku",
    descZh: "适合 B 站等中文弹幕与视频评论，识别开心、惊讶、感动、愤怒与无感。",
    descEn: "Built for Bilibili & Chinese video comments across 5 core reactions.",
  },
  en_stream_emotions: {
    zh: "英文直播与聊天",
    en: "English Livestream Chat",
    descZh: "适合 YouTube Live 与 Twitch 英文弹幕，捕捉观众实时情绪起伏。",
    descEn: "Built for YouTube Live & Twitch chat to track audience hype and reactions.",
  },
  classroom_feedback: {
    zh: "课堂与讲座互动",
    en: "Classroom & Lecture Feedback",
    descZh: "适合网课弹幕与教学反馈，定位学生困惑、顿悟、提问与参与高点。",
    descEn: "Spot when students feel confused, have an aha moment, or ask questions.",
  },
};

const EXTERNAL_API_PRESETS = [
  {
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  {
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
  },
  {
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "google/gemini-2.5-flash",
  },
];

function formatApiHost(base: string): string {
  const clean = base.trim();
  if (!clean) return "";
  try {
    return new URL(clean).host;
  } catch {
    return clean.replace(/^https?:\/\//, "").slice(0, 28);
  }
}

function cleanSampleTitle(raw: string): string {
  const parts = raw.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : raw;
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
  const [mode, setMode] = useState<UiMode>("simple");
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

  // Backend connection state
  const [apiBase, setApiBase] = useState<string>(() => getStoredApiBase());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connectionState, setConnectionState] = useState<"checking" | "connected" | "demo">("checking");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [presets, setPresets] = useState<PresetsResponse>(DEFAULT_PRESETS);
  const [backendModalOpen, setBackendModalOpen] = useState(false);

  // Input form state
  const [sourceType, setSourceType] = useState<SourceType>("sample");
  const [sampleId, setSampleId] = useState<string>("sample_cat_house");
  const [bilibiliUrl, setBilibiliUrl] = useState<string>("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [taxonomyId, setTaxonomyId] = useState<string>("zh_danmaku_5");
  const [customRows, setCustomRows] = useState<CustomTaxonomyRow[]>(DEFAULT_CUSTOM_ROWS);

  // Researcher params
  const [binMode, setBinMode] = useState<"auto" | "custom">("auto");
  const [binSecInput, setBinSecInput] = useState<string>("10");
  const [relativeProgress, setRelativeProgress] = useState<boolean>(false);
  const [backend, setBackend] = useState<BackendType>("rule");
  const [modelName, setModelName] = useState<string>("Qwen/Qwen2.5-1.5B-Instruct");
  const [extApiBaseUrl, setExtApiBaseUrl] = useState<string>("https://api.deepseek.com/v1");
  const [extApiKey, setExtApiKey] = useState<string>("");
  const [extModelName, setExtModelName] = useState<string>("deepseek-chat");
  const [extModelsList, setExtModelsList] = useState<string[]>([]);
  const [extModelsLoading, setExtModelsLoading] = useState<boolean>(false);
  const [extModelsError, setExtModelsError] = useState<string | null>(null);
  const [titleOverride, setTitleOverride] = useState<string>("");

  // Visualization & Result state
  const [loading, setLoading] = useState<boolean>(false);
  const [discoverLoading, setDiscoverLoading] = useState<boolean>(false);
  const [workerProgress, setWorkerProgress] = useState<WorkerProgressEvent | null>(null);
  const [discoveryResult, setDiscoveryResult] = useState<DiscoverResponse | null>(null);
  const [discoveryReviewOpen, setDiscoveryReviewOpen] = useState<boolean>(false);
  const [discoverMaxCategories, setDiscoverMaxCategories] = useState<number>(5);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [proportion, setProportion] = useState<boolean>(false);
  const [showNeutral, setShowNeutral] = useState<boolean>(false);
  const [selectedBin, setSelectedBin] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = getCopy(lang);

  useEffect(() => {
    return () => {
      void disposeSemanticWorker();
    };
  }, []);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      setSidebarCollapsed((prev) => !prev);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadBackendInfo = useCallback(async (base: string) => {
    setConnectionState("checking");
    try {
      const [{ data: h, latencyMs: ms }, p] = await Promise.all([
        fetchHealth(base),
        fetchPresets(base),
      ]);
      setHealth(h);
      setLatencyMs(ms);
      setConnectionState("connected");
      setPresets(p);
      if (p.samples.length > 0) {
        setSampleId((prev) => (p.samples.some((s) => s.id === prev) ? prev : p.samples[0].id));
      }
      if (p.models.length > 0) {
        setModelName(p.models[0]);
      }
    } catch {
      setHealth(null);
      setLatencyMs(null);
      setConnectionState("demo");
    }
  }, []);

  const handleRefreshExtModels = async () => {
    if (!health) {
      setBackendModalOpen(true);
      return;
    }
    if (!extApiKey.trim()) {
      setExtModelsError(lang === "zh" ? "请先填写 API Key 再刷新模型列表" : "Enter API Key first to fetch models");
      return;
    }
    setExtModelsLoading(true);
    setExtModelsError(null);
    try {
      const list = await fetchExternalModels(apiBase, extApiBaseUrl, extApiKey);
      setExtModelsList(list);
      if (list.length > 0 && !list.includes(extModelName)) {
        setExtModelName(list[0]);
      }
    } catch (err) {
      setExtModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setExtModelsLoading(false);
    }
  };

  useEffect(() => {
    loadBackendInfo(apiBase);
  }, [apiBase, loadBackendInfo]);

  const resolveClientTaxonomyRows = useCallback(
    (activeTaxonomy: string, activeCustomRows: CustomTaxonomyRow[]): CustomTaxonomyRow[] => {
      if (activeTaxonomy === "__custom__") return activeCustomRows;
      const found = presets.taxonomies.find((tx) => tx.id === activeTaxonomy);
      if (!found) return activeCustomRows;
      return found.labels.map((lab) => ({
        label: lab,
        description: found.descriptions[lab] || "",
        examples: (found.examples[lab] || []).join(", "),
        color: found.colors[lab] || "#94a3b8",
        is_default: lab === found.default_label,
      }));
    },
    [presets.taxonomies]
  );

  const loadClientCorpusItems = useCallback(
    async (
      activeSource: SourceType,
      activeSample: string
    ): Promise<{
      items: Array<[number, string]>;
      title: string;
      format: string;
      ref: string;
    }> => {
      if (activeSource === "sample") {
        const res = await fetch(`/demo/${activeSample}.json`);
        if (!res.ok) throw new Error(`Demo snapshot unavailable (HTTP ${res.status})`);
        const data = (await res.json()) as AnalyzeResponse;
        return {
          items: data.comments.map((c) => [c.sec, c.text]),
          title: titleOverride.trim() || data.meta.title,
          format: data.meta.source_format || "xml",
          ref: data.meta.source_ref || activeSample,
        };
      }
      if (activeSource === "upload") {
        if (!uploadedFile) {
          throw new Error(
            lang === "zh" ? "请先选择要上传的弹幕文件" : "Please select a danmaku file to upload first."
          );
        }
        const parsed = await parseClientUploadFile(uploadedFile);
        if (parsed.items.length === 0) {
          throw new Error(
            lang === "zh"
              ? "未在上传文件中解析出有效弹幕记录，请检查文件格式"
              : "No valid timestamped comments were found in the uploaded file."
          );
        }
        return {
          items: parsed.items,
          title: titleOverride.trim() || parsed.title,
          format: parsed.format,
          ref: uploadedFile.name,
        };
      }
      throw new Error("Bilibili URL requires a connected backend or Google Colab tunnel.");
    },
    [lang, titleOverride, uploadedFile]
  );

  const executeAnalyze = useCallback(
    async (override?: {
      sourceType?: SourceType;
      sampleId?: string;
      taxonomyId?: string;
      customRows?: CustomTaxonomyRow[];
    }) => {
      const activeSource = override?.sourceType ?? sourceType;
      const activeSample = override?.sampleId ?? sampleId;
      const activeTaxonomy = override?.taxonomyId ?? taxonomyId;
      const activeCustomRows = override?.customRows ?? customRows;

      const requestedBackend: BackendType =
        mode === "researcher"
          ? backend
          : activeTaxonomy === "__custom__" && discoveryResult?.engine === "semantic"
          ? "semantic"
          : !health && activeSource === "upload"
          ? "semantic"
          : "rule";

      const runInBrowserWorker =
        (!health && activeSource !== "bilibili" && (activeSource === "upload" || requestedBackend === "semantic")) ||
        (Boolean(health) &&
          requestedBackend === "semantic" &&
          !health?.backends.includes("semantic") &&
          activeSource !== "bilibili");

      if (runInBrowserWorker) {
        setLoading(true);
        setError(null);
        setSelectedBin(null);
        setWorkerProgress(null);
        try {
          const corpus = await loadClientCorpusItems(activeSource, activeSample);
          const rowsToScore = resolveClientTaxonomyRows(activeTaxonomy, activeCustomRows);
          const browserRes = await analyzeSemanticInBrowser(
            {
              items: corpus.items,
              rows: rowsToScore,
              title: corpus.title,
              sourceType: activeSource,
              sourceRef: corpus.ref,
              sourceFormat: corpus.format,
              binSec: mode === "researcher" && binMode === "custom" ? binSecInput : "auto",
              relativeProgress: mode === "researcher" ? relativeProgress : false,
              lang: "auto",
            },
            (ev) => setWorkerProgress(ev)
          );
          setResult(browserRes);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setWorkerProgress(null);
          setLoading(false);
        }
        return;
      }

      // Zero-config static demo mode when no backend is connected yet
      if (!health) {
        if (activeSource === "sample") {
          setLoading(true);
          setError(null);
          setSelectedBin(null);
          try {
            const res = await fetch(`/demo/${activeSample}.json`);
            if (!res.ok) throw new Error(`Demo snapshot unavailable (HTTP ${res.status})`);
            const data = (await res.json()) as AnalyzeResponse;
            const finalData =
              activeTaxonomy === "__custom__"
                ? rescoreDemoSnapshot(data, activeCustomRows)
                : data;
            setResult(finalData);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setLoading(false);
          }
          return;
        }
        setBackendModalOpen(true);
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
      } else if (activeSource === "upload" && uploadedFile) {
        fd.append("file", uploadedFile);
      }

      fd.append("taxonomy_id", activeTaxonomy);
      if (activeTaxonomy === "__custom__") {
        fd.append("custom_taxonomy_json", JSON.stringify(activeCustomRows));
      }
      fd.append("bin_sec", mode === "researcher" && binMode === "custom" ? binSecInput : "auto");
      fd.append("relative_progress", String(mode === "researcher" ? relativeProgress : false));
      const activeBackend =
        requestedBackend === "semantic" && !health.backends.includes("semantic")
          ? "rule"
          : requestedBackend;
      fd.append("backend", activeBackend);
      if (activeBackend === "openai") {
        fd.append("api_base_url", extApiBaseUrl.trim());
        fd.append("api_key", extApiKey.trim());
        fd.append("model_name", extModelName.trim());
      } else if (activeBackend === "hf" || activeBackend === "vllm") {
        fd.append("model_name", modelName);
      }
      if (mode === "researcher" && titleOverride.trim()) {
        fd.append("title", titleOverride.trim());
      }

      try {
        const res = await runAnalyze(apiBase, fd);
        setResult(res);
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
      discoveryResult,
      mode,
      binMode,
      binSecInput,
      relativeProgress,
      backend,
      modelName,
      extApiBaseUrl,
      extApiKey,
      extModelName,
      titleOverride,
      loadClientCorpusItems,
      resolveClientTaxonomyRows,
    ]
  );

  const applyDiscoveryResponse = useCallback((disc: DiscoverResponse) => {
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
    setDiscoveryReviewOpen(true);
  }, []);

  const executeDiscover = useCallback(
    async (forceSemantic = false) => {
      setError(null);
      const wantBrowserSemantic =
        (!health &&
          sourceType !== "bilibili" &&
          (sourceType === "upload" ||
            forceSemantic ||
            (mode === "researcher" && backend === "semantic"))) ||
        (Boolean(health) &&
          !health?.backends.includes("semantic") &&
          sourceType !== "bilibili" &&
          (forceSemantic || (mode === "researcher" && backend === "semantic")));

      if (wantBrowserSemantic) {
        setDiscoverLoading(true);
        setWorkerProgress(null);
        try {
          const corpus = await loadClientCorpusItems(sourceType, sampleId);
          const disc = await discoverSemanticInBrowser(
            {
              items: corpus.items,
              title: corpus.title,
              maxCategories: mode === "researcher" ? discoverMaxCategories : 5,
              lang: "auto",
            },
            (ev) => setWorkerProgress(ev)
          );
          applyDiscoveryResponse(disc);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setWorkerProgress(null);
          setDiscoverLoading(false);
        }
        return;
      }

      if (!health) {
        if (sourceType === "sample") {
          setDiscoverLoading(true);
          try {
            const res = await fetch(`/demo/discover_${sampleId}.json`);
            if (!res.ok) throw new Error(`Discovery snapshot unavailable (HTTP ${res.status})`);
            const disc = (await res.json()) as DiscoverResponse;
            applyDiscoveryResponse(disc);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setDiscoverLoading(false);
          }
          return;
        }
        setBackendModalOpen(true);
        return;
      }

      setDiscoverLoading(true);
      const fd = new FormData();
      fd.append("source_type", sourceType);
      if (sourceType === "sample") {
        fd.append("sample_id", sampleId);
      } else if (sourceType === "bilibili") {
        fd.append("url", bilibiliUrl.trim());
      } else if (sourceType === "upload" && uploadedFile) {
        fd.append("file", uploadedFile);
      }
      fd.append("max_categories", String(mode === "researcher" ? discoverMaxCategories : 5));
      const discBackend = forceSemantic
        ? health.backends.includes("semantic")
          ? "semantic"
          : "auto"
        : mode === "researcher" && backend === "openai"
        ? "openai"
        : mode === "researcher" && backend === "rule"
        ? "rule"
        : "auto";
      fd.append("backend", discBackend);
      if (discBackend === "openai") {
        fd.append("api_base_url", extApiBaseUrl.trim());
        fd.append("api_key", extApiKey.trim());
        fd.append("model_name", extModelName.trim());
      }
      if (mode === "researcher" && titleOverride.trim()) {
        fd.append("title", titleOverride.trim());
      }

      try {
        const disc = await runDiscover(apiBase, fd);
        applyDiscoveryResponse(disc);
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
      mode,
      discoverMaxCategories,
      backend,
      extApiBaseUrl,
      extApiKey,
      extModelName,
      titleOverride,
      applyDiscoveryResponse,
      loadClientCorpusItems,
    ]
  );

  const handleConfirmDiscovered = () => {
    setTaxonomyId("__custom__");
    setDiscoveryReviewOpen(false);
    executeAnalyze({ taxonomyId: "__custom__", customRows });
  };

  const handleResetDefaultTaxonomy = () => {
    setTaxonomyId("zh_danmaku_5");
    setDiscoveryReviewOpen(false);
    setDiscoveryResult(null);
    if (result) {
      executeAnalyze({ taxonomyId: "zh_danmaku_5" });
    }
  };

  const handleQuickSample = (id: string) => {
    setSourceType("sample");
    setSampleId(id);
    setDiscoveryReviewOpen(false);
    setDiscoveryResult(null);
    setTaxonomyId("zh_danmaku_5");
    executeAnalyze({ sourceType: "sample", sampleId: id, taxonomyId: "zh_danmaku_5" });
  };

  const dominantNonNeutral = result
    ? result.distribution
        .filter((d) => !d.is_default)
        .sort((a, b) => b.count - a.count)[0] || result.distribution[0]
    : null;

  const animatedTotal = useAnimatedNumber(result?.meta.total ?? 0, 380);
  const animatedDominantPct = useAnimatedNumber(
    dominantNonNeutral ? dominantNonNeutral.ratio * 100 : 0,
    380
  );

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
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
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-base text-[var(--text-primary)]">
                  DanmakuCurve
                </span>
                <span className="hidden sm:inline text-xs text-[var(--text-muted)]">
                  {t.brandSub}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Backend status pill */}
            <button
              type="button"
              onClick={() => setBackendModalOpen(true)}
              title={
                connectionState === "connected" && health
                  ? `${formatApiHost(apiBase) || window.location.host} · v${health.version}${latencyMs !== null ? ` · ${latencyMs}ms` : ""}`
                  : t.backendConfigTitle
              }
              className="pressable inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] cursor-pointer whitespace-nowrap shrink-0"
            >
              {connectionState === "checking" ? (
                <Loader2 className="w-3 h-3 animate-spin text-[var(--accent-primary)] shrink-0" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    connectionState === "connected" ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
              )}
              <Server className="w-3.5 h-3.5 text-[var(--text-secondary)] hidden sm:inline shrink-0" />
              <span className="text-[var(--text-primary)] font-medium hidden sm:inline">
                {connectionState === "checking"
                  ? lang === "zh"
                    ? "正在连接引擎..."
                    : "Connecting..."
                  : connectionState === "connected"
                  ? `${t.backendConnected}${formatApiHost(apiBase) ? ` · ${formatApiHost(apiBase)}` : ""}`
                  : t.backendOffline}
              </span>
              <span className="text-[var(--text-primary)] font-medium sm:hidden">
                {connectionState === "connected" ? "ON" : "API"}
              </span>
              {health?.gpu_available && (
                <span className="hidden md:inline text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  GPU
                </span>
              )}
            </button>

            {/* Simple vs Researcher Mode toggle */}
            <div className="hidden sm:inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode("simple")}
                className={`pressable px-2.5 py-1 rounded-md cursor-pointer ${
                  mode === "simple"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {t.simpleMode}
              </button>
              <button
                type="button"
                onClick={() => setMode("researcher")}
                className={`pressable px-2.5 py-1 rounded-md cursor-pointer ${
                  mode === "researcher"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {t.researcherMode}
              </button>
            </div>

            {/* Language toggle */}
            <button
              type="button"
              onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
              className="pressable inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title="Switch Language"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === "zh" ? "EN" : "中文"}</span>
            </button>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="pressable p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              title="Toggle Theme"
            >
              <span className="theme-icon-wrap" data-dark={dark ? "true" : "false"}>
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Body */}
      <div
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className="studio-grid flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 gap-6 items-start"
      >
        {/* Left Controls Column (Controls Rail + Optional Emotion Donut Overview below) */}
        <div
          className={`space-y-4 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)] overflow-x-hidden ${
            sidebarCollapsed
              ? "lg:overflow-y-hidden"
              : "lg:overflow-y-auto lg:overscroll-contain"
          }`}
        >
        <aside
          className={`rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden ${
            sidebarCollapsed ? "p-4 lg:p-2" : "p-4"
          }`}
        >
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
                disabled={loading || (!health && sourceType === "bilibili")}
                onClick={() => executeAnalyze()}
                title={t.runBtn}
                aria-label={t.runBtn}
                className="pressable w-9 h-9 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
              </button>
            </div>
          )}

          {/* Full Controls Content (always visible on mobile, visible on desktop when expanded) */}
          <div className={`space-y-5 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
          {/* Mobile mode switcher */}
          <div className="flex sm:hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("simple")}
              className={`pressable flex-1 py-1.5 rounded-md cursor-pointer ${
                mode === "simple"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {t.simpleMode}
            </button>
            <button
              type="button"
              onClick={() => setMode("researcher")}
              className={`pressable flex-1 py-1.5 rounded-md cursor-pointer ${
                mode === "researcher"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {t.researcherMode}
            </button>
          </div>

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
                className="pressable hidden lg:inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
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
                    const displayTitle = cleanSampleTitle(lang === "zh" ? s.title_zh : s.title_en);
                    const category = lang === "zh" ? s.category_zh : s.category_en;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          if (s.id !== sampleId) {
                            setSampleId(s.id);
                            if (discoveryResult) {
                              setDiscoveryResult(null);
                              setDiscoveryReviewOpen(false);
                              setTaxonomyId("zh_danmaku_5");
                            }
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
                            isActive
                              ? "bg-[var(--bg-surface)]"
                              : "bg-[var(--bg-subtle)]"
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
              <div className="space-y-2">
                <input
                  type="text"
                  value={bilibiliUrl}
                  onChange={(e) => setBilibiliUrl(e.target.value)}
                  placeholder={t.bilibiliPlaceholder}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  {t.bilibiliHint}
                </p>
                {!health && (
                  <div className="rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] p-2.5 space-y-2 text-[11px]">
                    <p className="text-[var(--text-secondary)] leading-relaxed">
                      {lang === "zh"
                        ? "静态网页受浏览器跨域限制无法直接拉取 B 站接口。推荐一键打开 Google Colab 免费 T4 GPU 运行，或连接云端隧道："
                        : "Static pages cannot fetch Bilibili directly due to browser CORS. Run on free Google Colab T4 GPU or connect a backend tunnel:"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href="https://colab.research.google.com/github/alexxhchen-nu/danmakucurve/blob/main/DanmakuCurve.ipynb"
                        target="_blank"
                        rel="noreferrer"
                        className="pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-primary)] text-white font-medium hover:bg-[var(--accent-hover)]"
                      >
                        <span>{lang === "zh" ? "打开 Colab T4 笔记本" : "Open Colab T4"}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setBackendModalOpen(true)}
                        className="pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
                      >
                        <Server className="w-3 h-3 text-[var(--accent-primary)]" />
                        <span>{lang === "zh" ? "连接 Colab 隧道" : "Connect Tunnel"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {sourceType === "upload" && (
              <div className="space-y-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xml,.csv,.jsonl,.ndjson,.json"
                  onChange={(e) => setUploadedFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) setUploadedFile(f);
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
                {!health && (
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    {lang === "zh"
                      ? "零后端直跑：文件仅在当前浏览器本地通过 WebGPU / WASM 句向量计算，不会上传服务器。"
                      : "Zero-backend mode: parsed and scored locally in your browser via WebGPU / WASM."}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 2. Taxonomy Template (Researcher Mode only — Simple Mode stays clean & zero-clutter) */}
          {mode === "researcher" && (
          <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Tags className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.8} />
                <span>{t.taxonomyHeading}</span>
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

            <button
              type="button"
              disabled={discoverLoading || loading}
              onClick={() => executeDiscover(false)}
              className="pressable w-full py-2 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] hover:border-[var(--accent-primary)] text-[var(--accent-primary)] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {discoverLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t.discoveringBtn}</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{t.discoverBtn}</span>
                </>
              )}
            </button>

            <select
              value={taxonomyId}
              onChange={(e) => setTaxonomyId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            >
              {(presets?.taxonomies || []).map((tax) => (
                <option key={tax.id} value={tax.id}>
                  {TAXONOMY_DISPLAY[tax.id]?.[lang] || tax.name}
                </option>
              ))}
              {mode === "researcher" && (
                <option value="__custom__">{t.customTaxonomyOption}</option>
              )}
            </select>

            {taxonomyId !== "__custom__" && (() => {
              const activeTax = presets?.taxonomies.find((tx) => tx.id === taxonomyId);
              const meta = TAXONOMY_DISPLAY[taxonomyId];
              if (!activeTax) return null;
              return (
                <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-hairline)] px-3 py-2.5 space-y-2">
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {meta ? (lang === "zh" ? meta.descZh : meta.descEn) : activeTax.description}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeTax.labels.map((lab) => {
                      const color = activeTax.colors[lab] || "#94a3b8";
                      const desc = activeTax.descriptions[lab] || "";
                      const exs = activeTax.examples[lab]?.slice(0, 3).join(", ") || "";
                      const tip = [desc, exs ? (lang === "zh" ? `例如：${exs}` : `e.g. ${exs}`) : ""]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <span
                          key={lab}
                          title={tip || lab}
                          className="card-lift inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-help"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span>{localizeLabel(lab, lang)}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {mode === "researcher" && taxonomyId === "__custom__" && (
              <div className="space-y-2 pt-2">
                {customRows.map((row, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[1fr_1fr_28px_24px] gap-1 items-center"
                  >
                    <input
                      type="text"
                      value={row.label}
                      onChange={(e) => {
                        const next = [...customRows];
                        next[i] = { ...next[i], label: e.target.value };
                        setCustomRows(next);
                      }}
                      placeholder={t.colLabel}
                      className="px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                    />
                    <input
                      type="text"
                      value={row.examples}
                      onChange={(e) => {
                        const next = [...customRows];
                        next[i] = { ...next[i], examples: e.target.value };
                        setCustomRows(next);
                      }}
                      placeholder={t.colExamples}
                      className="px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                    />
                    <input
                      type="color"
                      value={row.color || "#7c3aed"}
                      onChange={(e) => {
                        const next = [...customRows];
                        next[i] = { ...next[i], color: e.target.value };
                        setCustomRows(next);
                      }}
                      className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                    />
                    <button
                      type="button"
                      disabled={customRows.length <= 2}
                      onClick={() => setCustomRows((rows) => rows.filter((_, idx) => idx !== i))}
                      className="p-1 text-[var(--text-muted)] hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setCustomRows((rows) => [
                      ...rows,
                      { label: "", description: "", examples: "", color: "#2563eb" },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  {t.addRow}
                </button>
              </div>
            )}
          </div>
          )}

          {/* 3. Researcher Mode Parameters */}
          {mode === "researcher" && (
            <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.8} />
                <span>{t.advancedHeading}</span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-[var(--text-secondary)]">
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
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relativeProgress}
                    onChange={(e) => setRelativeProgress(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{t.relativeProgress}</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-[var(--text-secondary)]">
                  {t.backendLabel}
                </label>
                <select
                  value={backend}
                  onChange={(e) => setBackend(e.target.value as BackendType)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                >
                  <option value="rule">{t.backendRule}</option>
                  <option value="semantic">{t.backendSemantic}</option>
                  <option value="openai">{t.backendOpenai}</option>
                  <option value="hf" disabled={!health?.backends.includes("hf")}>
                    {t.backendHf}
                  </option>
                  <option value="vllm" disabled={!health?.backends.includes("vllm")}>
                    {t.backendVllm}
                  </option>
                </select>
              </div>

              {backend === "openai" && (
                <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <div className="flex flex-wrap gap-1.5">
                    {EXTERNAL_API_PRESETS.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => {
                          setExtApiBaseUrl(p.baseUrl);
                          setExtModelName(p.model);
                        }}
                        className={`pressable text-[11px] px-2 py-0.5 rounded-md border cursor-pointer ${
                          extApiBaseUrl === p.baseUrl
                            ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                            : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-secondary)]">
                      {t.extApiUrlLabel}
                    </label>
                    <input
                      type="text"
                      value={extApiBaseUrl}
                      onChange={(e) => setExtApiBaseUrl(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--text-secondary)]">
                      {t.extApiKeyLabel}
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={extApiKey}
                      onChange={(e) => setExtApiKey(e.target.value)}
                      placeholder={t.extApiKeyPlaceholder}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[11px] text-[var(--text-secondary)]">
                        {t.modelLabel}
                      </label>
                      <button
                        type="button"
                        disabled={extModelsLoading}
                        onClick={handleRefreshExtModels}
                        className="pressable inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${extModelsLoading ? "animate-spin" : ""}`}
                        />
                        <span>
                          {lang === "zh"
                            ? extModelsList.length > 0
                              ? `刷新模型 (${extModelsList.length})`
                              : "拉取可用模型"
                            : extModelsList.length > 0
                            ? `Refresh (${extModelsList.length})`
                            : "Fetch models"}
                        </span>
                      </button>
                    </div>
                    {extModelsList.length > 0 ? (
                      <select
                        value={extModelName}
                        onChange={(e) => setExtModelName(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      >
                        {!extModelsList.includes(extModelName) && extModelName && (
                          <option value={extModelName}>{extModelName}</option>
                        )}
                        {extModelsList.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={extModelName}
                        onChange={(e) => setExtModelName(e.target.value)}
                        placeholder={t.extModelPlaceholder}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                      />
                    )}
                    {extModelsError && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                        {extModelsError}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {(backend === "hf" || backend === "vllm") && (
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-secondary)]">
                    {t.modelLabel}
                  </label>
                  <select
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                  >
                    {(presets?.models || []).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">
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
            </div>
          )}

          {/* Simple Mode 1-Click Dynamic Category Auto-Discovery Trigger */}
          {mode === "simple" && (
            <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={discoverLoading || loading}
                onClick={() => executeDiscover(false)}
                className="pressable w-full py-2 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/75 hover:border-[var(--accent-primary)] hover:bg-[var(--accent-soft)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {discoverLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                    <span>{t.discoveringBtn}</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>{t.discoverBtn}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Primary CTA */}
          <button
            type="button"
            disabled={loading}
            onClick={() => executeAnalyze()}
            className="pressable w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.runningBtn}</span>
              </>
            ) : !health && sourceType === "bilibili" ? (
              <span>{lang === "zh" ? "连接 Colab / 引擎以抓取 B 站" : "Connect Colab / Engine"}</span>
            ) : (
              <span>{t.runBtn}</span>
            )}
          </button>

          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            {t.nonPoliticalNote}
          </p>
          </div>
        </aside>

        {/* Compact Emotion Breakdown Card (Donut / Stacked Bar interchangeable) */}
        {result && !sidebarCollapsed && (
          <EmotionDonutCard
            result={result}
            lang={lang}
            presets={presets}
            customRows={customRows}
          />
        )}
        </div>

        {/* Main Analytical Stage */}
        <main className="space-y-5 min-w-0">
          {/* Inline Loading Status Bar when running analysis or browser semantic Worker */}
          {(loading || discoverLoading) && (
            <div className="animate-stage-enter rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                  <span>{discoverLoading ? t.discoveringBtn : t.runningBtn}</span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {workerProgress
                    ? workerProgress.stage === "download"
                      ? lang === "zh"
                        ? `正在下载本地句向量模型 (${workerProgress.modelId.split("/").pop()}) · ${workerProgress.pct}%`
                        : `Downloading model (${workerProgress.modelId.split("/").pop()}) · ${workerProgress.pct}%`
                      : lang === "zh"
                      ? `正在编码弹幕句向量 · ${workerProgress.pct}%`
                      : `Encoding comment vectors · ${workerProgress.pct}%`
                    : sourceType === "bilibili"
                    ? lang === "zh"
                      ? "正在抓取并分类 B 站弹幕..."
                      : "Fetching & scoring Bilibili comments..."
                    : lang === "zh"
                    ? "正在计算情绪曲线与峰值..."
                    : "Computing emotion timeline & peaks..."}
                </span>
              </div>
              <div className="loading-bar-track h-1.5 w-full rounded-full overflow-hidden">
                {workerProgress ? (
                  <div
                    className="h-full bg-[var(--accent-primary)] transition-all duration-200 rounded-full"
                    style={{ width: `${Math.max(4, Math.min(100, workerProgress.pct))}%` }}
                  />
                ) : (
                  <div className="loading-bar-fill rounded-full" />
                )}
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

          {/* Stage 1: Dynamic Category Auto-Discovery Review & Confirmation Workbench */}
          {discoveryResult && discoveryReviewOpen && (
            <DiscoveryReviewCard
              discovery={discoveryResult}
              rows={customRows}
              lang={lang}
              loading={loading}
              discoverLoading={discoverLoading}
              onChangeRows={setCustomRows}
              onConfirm={handleConfirmDiscovered}
              onResetDefault={handleResetDefaultTaxonomy}
              onRediscoverSemantic={() => executeDiscover(true)}
            />
          )}

          {/* Compact Active Dynamic Taxonomy Strip after Stage 2 Confirmation */}
          {discoveryResult && !discoveryReviewOpen && taxonomyId === "__custom__" && (
            <div className="animate-chip-pop rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--bg-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.discoverActiveTag(customRows.filter((r) => r.label.trim()).length)}</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {customRows
                    .filter((r) => r.label.trim())
                    .map((r, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: r.color || "#94a3b8" }}
                        />
                        <span>{r.label}</span>
                      </span>
                    ))}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDiscoveryReviewOpen(true)}
                  className="pressable px-2.5 py-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] font-medium cursor-pointer"
                >
                  {t.discoverEditAgain}
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaultTaxonomy}
                  className="pressable px-2 py-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {t.discoverResetBtn}
                </button>
              </div>
            </div>
          )}

          {/* Welcome Empty State */}
          {!result && !loading && !discoveryReviewOpen && (
            <section className="animate-stage-enter rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="bg-[var(--hero-bg)] text-[var(--hero-ink)] px-6 py-8 sm:px-10 sm:py-11">
                <div className="max-w-3xl">
                  <h1 className="font-display text-3xl sm:text-4xl leading-[1.15]">
                    {t.welcomeTitle}
                  </h1>
                  <p className="text-sm text-[var(--hero-muted)] leading-relaxed mt-3.5">
                    {t.welcomeDesc}
                  </p>
                </div>
              </div>

              {presets && presets.samples.length > 0 && (
                <div className="animate-stage-delay-1 p-6 sm:p-8">
                  <div className="text-xs font-semibold text-[var(--text-muted)] mb-3">
                    {t.quickStartLabel}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {presets.samples.map((s) => {
                      const displayTitle = cleanSampleTitle(lang === "zh" ? s.title_zh : s.title_en);
                      const category = lang === "zh" ? s.category_zh : s.category_en;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleQuickSample(s.id)}
                          className="card-lift text-left rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-soft)] p-4 cursor-pointer group flex flex-col justify-between gap-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center">
                              <SampleIcon id={s.id} active />
                            </span>
                            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-colors" />
                          </div>
                          <div>
                            <div className="font-display text-base text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors leading-snug">
                              {displayTitle}
                            </div>
                            <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] mt-2 tabular-nums">
                              <span>{category}</span>
                              <span className="text-[11px] opacity-80">{s.bvid}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Loading Skeleton */}
          {loading && !result && (
            <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-primary)]" />
              <div className="text-sm text-[var(--text-secondary)]">{t.runningBtn}</div>
            </section>
          )}

          {/* Results Analytical Workspace */}
          {result && (
            <>
              {/* KPI Strip + Export Actions */}
              <section
                key={`${result.meta.source_ref}-${result.meta.elapsed_sec}`}
                className="animate-stage-enter space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {mode === "simple" ? (
                    <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{t.runSummarySimple(result.meta.elapsed_sec)}</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span className="px-2.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                        {t.metaFormatLabel}: {result.meta.source_format.toUpperCase()}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                        {t.metaEngineLabel}:{" "}
                        {result.meta.backend === "rule"
                          ? t.engineShortRule
                          : result.meta.backend === "semantic"
                          ? t.engineShortSemantic
                          : result.meta.backend === "openai"
                          ? t.engineShortOpenai
                          : result.meta.backend === "vllm"
                          ? t.engineShortVllm
                          : t.engineShortHf}
                        {result.meta.model_name
                          ? ` (${result.meta.model_name.split("/").pop()})`
                          : ""}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {result.meta.elapsed_sec}s
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadCsv(result)}
                      className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      {t.exportCsv}
                    </button>
                    {mode === "researcher" && (
                      <button
                        type="button"
                        onClick={() => downloadManifest(result)}
                        className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] cursor-pointer"
                      >
                        <FileJson className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        {t.exportManifest}
                      </button>
                    )}
                  </div>
                </div>

                {/* 4 KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>{t.kpiTotal}</span>
                      <MessageSquare className="w-3.5 h-3.5 opacity-70" strokeWidth={1.8} />
                    </div>
                    <div className="font-display text-2xl tabular-nums text-[var(--text-primary)] mt-1.5">
                      {Math.round(animatedTotal).toLocaleString()}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>{t.kpiDuration}</span>
                      <Clock className="w-3.5 h-3.5 opacity-70" strokeWidth={1.8} />
                    </div>
                    <div className="font-display text-2xl tabular-nums text-[var(--text-primary)] mt-1.5">
                      {result.meta.duration_str}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>{t.kpiDominant}</span>
                      <Sparkles className="w-3.5 h-3.5 opacity-70" strokeWidth={1.8} />
                    </div>
                    {dominantNonNeutral && (
                      <div className="flex items-baseline gap-2 mt-1.5">
                        <span
                          className="font-display text-xl"
                          style={{ color: dominantNonNeutral.color }}
                        >
                          {localizeLabel(dominantNonNeutral.label, lang)}
                        </span>
                        <span className="text-xs tabular-nums text-[var(--text-muted)]">
                          {animatedDominantPct.toFixed(1)}%
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>{t.kpiBin}</span>
                      <Layers className="w-3.5 h-3.5 opacity-70" strokeWidth={1.8} />
                    </div>
                    <div className="flex items-baseline gap-1.5 mt-1.5">
                      <span className="font-display text-2xl tabular-nums text-[var(--text-primary)]">
                        {result.meta.relative_progress ? "5%" : `${result.meta.bin_sec}s`}
                      </span>
                      {result.meta.auto_bin && !result.meta.relative_progress && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                          {t.autoTag}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* Interactive ECharts Timeline */}
              <EmotionChart
                result={result}
                lang={lang}
                dark={dark}
                proportion={proportion}
                showNeutral={showNeutral}
                selectedBin={selectedBin}
                onSelectBin={setSelectedBin}
                onToggleProportion={setProportion}
                onToggleShowNeutral={setShowNeutral}
              />

              {/* Peak Moment Guided Interpretation Cards */}
              {result.peaks.length > 0 && (
                <PeakCards
                  result={result}
                  lang={lang}
                  selectedBin={selectedBin}
                  onSelectBin={(idx) => setSelectedBin(idx === selectedBin ? null : idx)}
                />
              )}

              {/* Interactive Danmaku Comment Explorer */}
              <CommentInspector
                result={result}
                lang={lang}
                selectedBin={selectedBin}
                onClearBin={() => setSelectedBin(null)}
              />
            </>
          )}
        </main>
      </div>

      {/* Decoupled Backend Config Modal */}
      <BackendModal
        open={backendModalOpen}
        lang={lang}
        currentBase={apiBase}
        onClose={() => setBackendModalOpen(false)}
        onSave={(newBase, testedHealth) => {
          setStoredApiBase(newBase);
          setApiBase(newBase);
          if (testedHealth) setHealth(testedHealth);
          setBackendModalOpen(false);
        }}
      />
    </div>
  );
}
