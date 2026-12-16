import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AnimatePresence, MotionConfig } from "motion/react";
import {
  AlertCircle,
  ArrowLeft,
  Download,
  History,
  Home,
  Layers,
  Loader2,
  PlayCircle,
  Share2,
} from "lucide-react";
import type {
  AnalyzeResponse,
  BackendType,
  BatchAnalyzeResponse,
  BatchProgressEvent,
  BatchVideoItem,
  CompareInputDraft,
  CompareVideoSlot,
  CustomTaxonomyRow,
  DiscoverResponse,
  HealthResponse,
  Lang,
  PresetsResponse,
  SourceType,
} from "./types";
import { getCopy } from "./i18n";
import {
  autoConnectBackend,
  getSessionYoutubeApiKey,
  getStoredApiBase,
  runAnalyze,
  runBatchAnalyze,
  runBatchAnalyzeStream,
  runDiscover,
  runDiscoverCorpus,
  setStoredApiBase,
} from "./apiClient";
import { buildOfflineBatchFromSnapshots, mergeBatchResults } from "./lib/batchUtils";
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
import { BackendModal, type ConfigTab } from "./components/BackendModal";
import { DemoModal } from "./components/DemoModal";
import { DiscoveryReviewCard } from "./components/DiscoveryReviewCard";
import { RecentWorkspacesModal } from "./components/RecentWorkspacesModal";
import { ShareSnapshotModal } from "./components/ShareSnapshotModal";
import { StartHomeStage } from "./components/StartHomeStage";
import { BrandIdentIntro } from "./components/BrandIdentIntro";
import { StudioHeader } from "./components/StudioHeader";
import { LeftConfigSidebar } from "./components/LeftConfigSidebar";
import { DeskHeader } from "./components/DeskHeader";
import { RightInspectorRail, type InspectorTab } from "./components/RightInspectorRail";
import { AnalysisProgressStage } from "./components/AnalysisProgressStage";
import { runWithViewTransition } from "./lib/motion";
import {
  DEFAULT_CUSTOM_ROWS,
  buildConfigKey,
  buildSourceKey,
  cleanSampleTitle,
  evaluatePreflight,
  isYoutubeUrl,
  providerShortName,
} from "./lib/studioHelpers";
import {
  COMPARE_SLOT_COLORS,
  MAX_COMPARE_SLOTS,
  parseMultiVideoUrls,
  pickNextSlotColor,
} from "./lib/compareUtils";
import {
  buildDeterministicWorkspaceId,
  clearAllWorkspaces,
  deleteWorkspaceSnapshot,
  exportWorkspaceSnapshotFile,
  getWorkspaceSnapshotById,
  listRecentWorkspaces,
  loadActiveWorkspace,
  parseWorkspaceSnapshotFile,
  saveWorkspaceSnapshot,
  setActiveWorkspaceId as persistActiveWorkspaceId,
  subscribeWorkspaceStoreChanges,
  type WorkspaceSnapshot,
  type WorkspaceViewKind,
} from "./lib/workspaceStore";
import { loadEncryptedShareSnapshot, parseShareHash } from "./lib/shareLink";
import { useAnimatedNumber } from "./hooks/useAnimatedNumber";
import { DEFAULT_PRESETS } from "./defaultPresets";

const EmotionChart = lazy(() => import("./components/EmotionChart"));
const CompareWorkspace = lazy(() => import("./components/CompareWorkspace"));
const BatchCorpusWorkspace = lazy(() => import("./components/BatchCorpusWorkspace"));

function resolveUrlSource(src: SourceType, url: string): SourceType {
  if (src === "bilibili" || src === "youtube") {
    return isYoutubeUrl(url) ? "youtube" : "bilibili";
  }
  return src;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("zh");
  const dark = false;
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
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem("danmakucurve_inspector_width"));
      if (Number.isFinite(raw) && raw >= 260 && raw <= 520) return Math.round(raw);
    } catch {
      // ignore
    }
    return 360;
  });
  const [isResizingInspector, setIsResizingInspector] = useState<boolean>(false);

  // Backend connection state
  const [apiBase, setApiBase] = useState<string>(() => getStoredApiBase());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connectionState, setConnectionState] = useState<"checking" | "connected" | "demo">("checking");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [presets, setPresets] = useState<PresetsResponse>(DEFAULT_PRESETS);
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [backendModalTab, setBackendModalTab] = useState<ConfigTab>("universal");
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [recentModalOpen, setRecentModalOpen] = useState(false);
  const [shareModalSnapshot, setShareModalSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [recentWorkspaces, setRecentWorkspaces] = useState<WorkspaceSnapshot[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const activeWorkspaceIdRef = useRef<string | null>(null);
  const suppressHistoryPushRef = useRef(false);
  const lastPushedHashRef = useRef<string>("");
  const restoredInitialRef = useRef(false);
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
  const [sourceType, setSourceType] = useState<SourceType>("bilibili");
  const [sampleId, setSampleId] = useState<string>("sample_cat_house");
  const [bilibiliUrl, setBilibiliUrl] = useState<string>("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const [alignComments, setAlignComments] = useState<boolean>(false);
  const [ytKeyRevision, setYtKeyRevision] = useState<number>(0);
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
  const [batchResult, setBatchResult] = useState<BatchAnalyzeResponse | null>(null);
  const [batchLoading, setBatchLoading] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgressEvent | null>(null);
  const [retryingFailed, setRetryingFailed] = useState<boolean>(false);
  const [batchDrilldownActive, setBatchDrilldownActive] = useState<boolean>(false);
  const batchUploadedFilesRef = useRef<File[]>([]);
  const [compareSlots, setCompareSlots] = useState<CompareVideoSlot[]>([]);
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [extraCompareDrafts, setExtraCompareDrafts] = useState<CompareInputDraft[]>([]);
  const [lastAnalyzedKey, setLastAnalyzedKey] = useState<string | null>(null);
  const [lastAnalyzedSourceKey, setLastAnalyzedSourceKey] = useState<string | null>(null);
  const [proportion, setProportion] = useState<boolean>(false);
  const [showNeutral, setShowNeutral] = useState<boolean>(false);
  const [selectedBin, setSelectedBin] = useState<number | null>(null);
  const [focusedTaxLabel, setFocusedTaxLabel] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("comments");
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);

  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const chartExportRef = useRef<(() => void) | null>(null);
  const compareSlotsRef = useRef<CompareVideoSlot[]>([]);
  compareSlotsRef.current = compareSlots;
  const t = getCopy(lang);

  const commitAnalysisResult = useCallback((nextRes: AnalyzeResponse) => {
    setResult(nextRes);
    const prev = compareSlotsRef.current;
    if (prev.length === 0) return;

    const dedupeKey = `${nextRes.meta.source_type}::${nextRes.meta.source_ref}::${nextRes.meta.title}`;
    const existingIdx = prev.findIndex(
      (s) =>
        `${s.result.meta.source_type}::${s.result.meta.source_ref}::${s.result.meta.title}` ===
        dedupeKey
    );
    if (existingIdx >= 0) {
      setCompareSlots(prev.map((s, i) => (i === existingIdx ? { ...s, result: nextRes } : s)));
      return;
    }
    if (prev.length >= MAX_COMPARE_SLOTS) return;

    const nextSlot: CompareVideoSlot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      color: pickNextSlotColor(prev),
      result: nextRes,
    };
    const nextList = [...prev, nextSlot];
    setCompareSlots(nextList);
    if (nextList.length >= 2) {
      setCompareMode(true);
    }
  }, []);

  const handleAddCompareDraft = useCallback(() => {
    setExtraCompareDrafts((prev) => {
      if (1 + prev.length >= MAX_COMPARE_SLOTS) return prev;
      const fallbackSample =
        presets.samples.find((s) => s.id !== sampleId)?.id || presets.samples[0]?.id || "sample_cat_house";
      const nextDraft: CompareInputDraft = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sourceType: "url",
        url: "",
        sampleId: fallbackSample,
        file: null,
      };
      return [...prev, nextDraft];
    });
  }, [presets.samples, sampleId]);

  const handleUpdateCompareDraft = useCallback(
    (id: string, patch: Partial<CompareInputDraft>) => {
      setExtraCompareDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    },
    []
  );

  const handleRemoveCompareDraft = useCallback((id: string) => {
    setExtraCompareDrafts((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const handleFocusCompareSlot = useCallback((slotId: string) => {
    const found = compareSlotsRef.current.find((s) => s.id === slotId);
    if (!found) return;
    setResult(found.result);
    setSelectedBin(null);
    setCompareMode(false);
  }, []);

  const handleRemoveCompareSlot = useCallback((slotId: string) => {
    const next = compareSlotsRef.current.filter((s) => s.id !== slotId);
    setCompareSlots(next);
    if (next.length < 2) {
      setCompareMode(false);
    }
  }, []);

  const handleClearCompareSlots = useCallback(() => {
    setCompareSlots([]);
    setCompareMode(false);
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

  const analyzeSingleDraft = useCallback(
    async (
      draft: {
        sourceType: SourceType;
        sampleId: string;
        url: string;
        file: File | null;
        extraFiles?: File[];
      },
      forcedTaxonomyId?: string,
      customRowsOverride?: CustomTaxonomyRow[],
      discoveryEngineOverride?: string
    ): Promise<AnalyzeResponse> => {
      const resolvedSource = resolveUrlSource(draft.sourceType, draft.url);
      const chosenTaxRaw = forcedTaxonomyId ?? taxonomyId;
      const activeCustomRows = customRowsOverride ?? customRows;
      const effTax =
        chosenTaxRaw === "__auto__"
          ? discoveryResult || activeCustomRows.length >= 2
            ? "__custom__"
            : presets.taxonomies[0]?.id || "zh_danmaku_5"
          : chosenTaxRaw;

      if (!health) {
        if (resolvedSource === "bilibili" || resolvedSource === "youtube") {
          throw new Error(
            lang === "zh"
              ? "分析网页视频链接需要连接后端服务"
              : "Web URL analysis requires a connected backend."
          );
        }
        let baseData: AnalyzeResponse;
        if (resolvedSource === "sample") {
          const res = await fetch(`/demo/${draft.sampleId}.json`);
          if (!res.ok) throw new Error(`Demo snapshot unavailable (HTTP ${res.status})`);
          baseData = (await res.json()) as AnalyzeResponse;
        } else {
          if (!draft.file) {
            throw new Error(lang === "zh" ? "请先选择弹幕文件" : "Select a file first");
          }
          const rawItems = await parseUploadedDanmakuFile(draft.file);
          baseData = buildBaseAnalyzeShell(
            rawItems,
            draft.file.name.replace(/\.[^.]+$/, ""),
            binMode,
            Number(binSecInput) || 10,
            relativeProgress
          );
        }
        const targetRows: CustomTaxonomyRow[] =
          effTax === "__custom__"
            ? activeCustomRows
            : presetToCustomRows(
                presets.taxonomies.find((tx) => tx.id === effTax) || presets.taxonomies[0]
              );
        if (isUniversalAiActive) {
          return await scoreCommentsDirectAi(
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
        }
        if (resolvedSource === "sample" && effTax === "zh_danmaku_5") {
          return baseData;
        }
        return rescoreDemoSnapshot(baseData, targetRows);
      }

      const fd = new FormData();
      fd.append("source_type", resolvedSource);
      if (resolvedSource === "sample") {
        fd.append("sample_id", draft.sampleId);
      } else if (resolvedSource === "bilibili" || resolvedSource === "youtube") {
        fd.append("url", draft.url.trim());
        if (resolvedSource === "youtube") {
          const ytKey = getSessionYoutubeApiKey();
          if (ytKey) fd.append("youtube_api_key", ytKey);
        }
      } else if (resolvedSource === "upload" && draft.file) {
        fd.append("file", draft.file);
        for (const ef of draft.extraFiles || []) {
          fd.append("extra_files", ef);
        }
      }
      fd.append("align_comments", String(alignComments));
      fd.append("taxonomy_id", effTax);
      if (effTax === "__custom__") {
        fd.append("custom_taxonomy_json", JSON.stringify(activeCustomRows));
      }
      fd.append("bin_sec", binMode === "custom" ? binSecInput : "auto");
      fd.append("relative_progress", String(relativeProgress));

      const activeDiscEngine = discoveryEngineOverride ?? discoveryResult?.engine;
      const effectiveBackend: BackendType =
        backend === "rule" &&
        effTax === "__custom__" &&
        activeDiscEngine === "semantic" &&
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
      return await runAnalyze(apiBase, fd);
    },
    [
      taxonomyId,
      discoveryResult,
      customRows,
      presets.taxonomies,
      health,
      lang,
      binMode,
      binSecInput,
      relativeProgress,
      isUniversalAiActive,
      extApiBaseUrl,
      extApiKey,
      extModelName,
      extProtocol,
      extAuthHeader,
      extCustomHeaders,
      alignComments,
      backend,
      modelName,
      apiBase,
    ]
  );

  const discoverSharedTaxonomyForDrafts = useCallback(
    async (
      jobs: Array<{
        sourceType: SourceType;
        sampleId: string;
        url: string;
        file: File | null;
      }>
    ): Promise<{ rows: CustomTaxonomyRow[]; engine: string } | null> => {
      if (!health?.capabilities?.corpus_discover) return null;
      const urls: string[] = [];
      const sampleIds: string[] = [];
      const files: File[] = [];
      for (const job of jobs) {
        const resolved = resolveUrlSource(job.sourceType, job.url);
        if ((resolved === "bilibili" || resolved === "youtube") && job.url.trim()) {
          urls.push(job.url.trim());
        } else if (resolved === "sample" && job.sampleId) {
          sampleIds.push(job.sampleId);
        } else if (resolved === "upload" && job.file) {
          files.push(job.file);
        }
      }
      if (!urls.length && !sampleIds.length && !files.length) return null;

      const fd = new FormData();
      if (urls.length) fd.append("urls_text", urls.join("\n"));
      if (sampleIds.length) fd.append("sample_ids", sampleIds.join(","));
      for (const f of files) {
        fd.append("files", f);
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
      const ytKey = getSessionYoutubeApiKey();
      if (ytKey) {
        fd.append("youtube_api_key", ytKey);
      }

      const disc = await runDiscoverCorpus(apiBase, fd);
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
      return { rows: mappedRows, engine: disc.engine };
    },
    [
      apiBase,
      backend,
      discoverMaxCategories,
      extApiBaseUrl,
      extApiKey,
      extAuthHeader,
      extCustomHeaders,
      extModelName,
      extProtocol,
      health,
    ]
  );

  const handleQuickAddCompare = useCallback(
    async (payload: { sourceType: "url" | "sample"; url?: string; sampleId?: string }) => {
      if (!result) return;
      const urlVal = (payload.url || "").trim();
      const sampleVal =
        payload.sampleId ||
        presets.samples.find((s) => s.id !== sampleId)?.id ||
        presets.samples[0]?.id ||
        "sample_cat_house";
      if (payload.sourceType === "url" && !urlVal) return;

      const draftB: CompareInputDraft = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sourceType: payload.sourceType,
        url: urlVal,
        sampleId: sampleVal,
        file: null,
      };
      setExtraCompareDrafts((prev) =>
        1 + prev.length >= MAX_COMPARE_SLOTS ? prev : [...prev, draftB]
      );
      setLoading(true);
      setError(null);
      try {
        const resTaxId =
          result.meta.taxonomy.id === "custom_web_taxonomy"
            ? "__custom__"
            : result.meta.taxonomy.id;
        const resB = await analyzeSingleDraft(
          {
            sourceType: payload.sourceType === "url" ? "bilibili" : "sample",
            sampleId: sampleVal,
            url: urlVal,
            file: null,
          },
          resTaxId
        );
        const existingA: CompareVideoSlot = compareSlotsRef.current[0] || {
          id: `slot-a-${Date.now()}`,
          color: COMPARE_SLOT_COLORS[0],
          result,
        };
        const slotB: CompareVideoSlot = {
          id: `slot-b-${Date.now()}`,
          color: COMPARE_SLOT_COLORS[1],
          result: resB,
        };
        const baseList =
          compareSlotsRef.current.length > 0 ? compareSlotsRef.current : [existingA];
        const nextList = [...baseList, slotB].slice(0, MAX_COMPARE_SLOTS);
        setCompareSlots(nextList);
        setCompareMode(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [analyzeSingleDraft, presets.samples, result, sampleId]
  );

  useEffect(() => {
    document.documentElement.classList.remove("dark");
    try {
      localStorage.removeItem("danmakucurve_theme");
    } catch {
      // ignore
    }
  }, []);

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
    try {
      localStorage.setItem("danmakucurve_inspector_width", String(inspectorWidth));
    } catch {
      // ignore
    }
  }, [inspectorWidth]);

  const handleInspectorResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || inspectorCollapsed) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    setIsResizingInspector(true);
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(260, Math.min(520, Math.round(startW + (startX - ev.clientX))));
      setInspectorWidth(nextW);
    };

    const onUp = () => {
      setIsResizingInspector(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleInspectorResizeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowLeft" ? 24 : -24;
    setInspectorWidth((prev) => Math.max(260, Math.min(520, prev + delta)));
  };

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

  useEffect(() => {
    loadBackendInfo(apiBase);
  }, [apiBase, loadBackendInfo]);

  const executeAnalyze = useCallback(
    async (override?: {
      sourceType?: SourceType;
      sampleId?: string;
      url?: string;
      file?: File | null;
      taxonomyId?: string;
      customRows?: CustomTaxonomyRow[];
    }) => {
      const activeUrl = override?.url ?? bilibiliUrl;
      const activeSource = resolveUrlSource(override?.sourceType ?? sourceType, activeUrl);
      const activeSample = override?.sampleId ?? sampleId;
      const activeFile = override?.file !== undefined ? override.file : uploadedFile;
      const activeExtraFiles = override?.file !== undefined ? extraFiles : extraFiles;
      const activeTaxonomy = override?.taxonomyId ?? taxonomyId;
      const activeCustomRows = override?.customRows ?? customRows;

      // Multi-Video Concurrent Compare Execution when B..E drafts are filled in top sidebar slots
      const readyExtraDrafts = !override
        ? extraCompareDrafts.filter(
            (d) =>
              (d.sourceType === "url" && d.url.trim().length > 0) ||
              d.sourceType === "sample" ||
              (d.sourceType === "upload" && Boolean(d.file))
          )
        : [];
      if (readyExtraDrafts.length > 0) {
        setLoading(true);
        setError(null);
        setSelectedBin(null);
        try {
          const allJobs = [
            {
              label: lang === "zh" ? "视频 A" : "Video A",
              sourceType: activeSource,
              sampleId: activeSample,
              url: activeUrl,
              file: activeFile,
              extraFiles: activeExtraFiles,
            },
            ...readyExtraDrafts.map((d, i) => ({
              label: `${lang === "zh" ? "视频" : "Video"} ${String.fromCharCode(66 + i)}`,
              sourceType: (d.sourceType === "url" ? "bilibili" : d.sourceType) as SourceType,
              sampleId: d.sampleId,
              url: d.url,
              file: d.file,
              extraFiles: [] as File[],
            })),
          ];
          let compareTaxOverride: string | undefined;
          let compareCustomRows: CustomTaxonomyRow[] | undefined;
          let compareDiscEngine: string | undefined;
          if (activeTaxonomy === "__auto__") {
            const shared = await discoverSharedTaxonomyForDrafts(allJobs);
            if (shared) {
              compareTaxOverride = "__custom__";
              compareCustomRows = shared.rows;
              compareDiscEngine = shared.engine;
            } else {
              compareTaxOverride = presets.taxonomies[0]?.id || "zh_danmaku_5";
            }
          }
          const settled = await Promise.allSettled(
            allJobs.map((job) =>
              analyzeSingleDraft(
                job,
                compareTaxOverride,
                compareCustomRows,
                compareDiscEngine
              )
            )
          );
          const succeeded: CompareVideoSlot[] = [];
          const failures: string[] = [];
          settled.forEach((outcome, i) => {
            if (outcome.status === "fulfilled") {
              succeeded.push({
                id: `slot-${Date.now()}-${i}`,
                color: COMPARE_SLOT_COLORS[succeeded.length % COMPARE_SLOT_COLORS.length],
                result: outcome.value,
              });
            } else {
              const reason =
                outcome.reason instanceof Error
                  ? outcome.reason.message
                  : String(outcome.reason);
              failures.push(`${allJobs[i].label}: ${reason}`);
            }
          });
          if (succeeded.length > 0) {
            setResult(succeeded[0].result);
            setCompareSlots(succeeded);
            setCompareMode(succeeded.length >= 2);
          }
          if (failures.length > 0) {
            setError(failures.join(" | "));
          }
        } finally {
          setDiscoverLoading(false);
          setLoading(false);
        }
        return;
      }
      const activeSourceKey = buildSourceKey(
        activeSource,
        activeSample,
        activeUrl,
        activeFile,
        activeExtraFiles
      );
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
            alignComments,
          })
        );
      };

      // Preflight validation BEFORE setting loading/entering workspace so broken configs never spin or hang
      const sessionYtKey = getSessionYoutubeApiKey();
      const stepCheck = evaluatePreflight({
        lang,
        sourceType: activeSource,
        sampleId: activeSample,
        urlInput: activeUrl,
        uploadedFile: activeFile,
        extraFiles: activeExtraFiles,
        taxonomyId: activeTaxonomy,
        discoverMaxCategories,
        customRows: activeCustomRows,
        health,
        connectionState,
        youtubeApiKey: sessionYtKey,
        backend,
        isUniversalAiActive,
      });
      if (!stepCheck.ready) {
        setLoading(false);
        setDiscoverLoading(false);
        if (stepCheck.blockerMessage) {
          setError(stepCheck.blockerMessage);
        }
        if (stepCheck.actionTab === "custom") {
          setDiscoveryReviewOpen(true);
        } else if (stepCheck.actionTab) {
          openConfigModal(stepCheck.actionTab);
        }
        return;
      }

      // When user picked "__auto__" (Dynamic Topic Detection), automatically run discover + score in one step!
      if (activeTaxonomy === "__auto__") {
        setError(null);
        if (!health) {
          if (activeSource === "bilibili" || activeSource === "youtube") {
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
              commitAnalysisResult(rescoreDemoSnapshot(baseData, mappedRows));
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
                commitAnalysisResult(scored);
                recordAnalyzedSnapshot(activeTaxonomy, mappedRows);
              } else {
                const fallbackPreset = presets.taxonomies[0];
                const fallbackRows = fallbackPreset ? presetToCustomRows(fallbackPreset) : DEFAULT_CUSTOM_ROWS;
                setCustomRows(fallbackRows);
                commitAnalysisResult(rescoreDemoSnapshot(baseShell, fallbackRows));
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
          else if (activeSource === "bilibili" || activeSource === "youtube") {
            discFd.append("url", activeUrl.trim());
            if (activeSource === "youtube") {
              const ytKey = getSessionYoutubeApiKey();
              if (ytKey) discFd.append("youtube_api_key", ytKey);
            }
          } else if (activeSource === "upload" && activeFile) {
            discFd.append("file", activeFile);
          }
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
          else if (activeSource === "bilibili" || activeSource === "youtube") {
            anaFd.append("url", activeUrl.trim());
            if (activeSource === "youtube") {
              const ytKey = getSessionYoutubeApiKey();
              if (ytKey) anaFd.append("youtube_api_key", ytKey);
            }
          } else if (activeSource === "upload" && activeFile) {
            anaFd.append("file", activeFile);
            for (const ef of activeExtraFiles) {
              anaFd.append("extra_files", ef);
            }
          }
          anaFd.append("align_comments", String(alignComments));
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
          commitAnalysisResult(res);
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
        if (activeSource === "bilibili" || activeSource === "youtube") {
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
            commitAnalysisResult(aiRes);
          } else if (activeSource === "sample" && activeTaxonomy === "zh_danmaku_5") {
            commitAnalysisResult(baseData);
          } else {
            commitAnalysisResult(rescoreDemoSnapshot(baseData, targetRows));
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
      } else if (activeSource === "bilibili" || activeSource === "youtube") {
        fd.append("url", activeUrl.trim());
        if (activeSource === "youtube") {
          const ytKey = getSessionYoutubeApiKey();
          if (ytKey) {
            fd.append("youtube_api_key", ytKey);
          }
        }
      } else if (activeSource === "upload" && activeFile) {
        fd.append("file", activeFile);
        for (const ef of activeExtraFiles) {
          fd.append("extra_files", ef);
        }
      }
      fd.append("align_comments", String(alignComments));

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
        commitAnalysisResult(res);
        recordAnalyzedSnapshot(activeTaxonomy, activeCustomRows);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setDiscoverLoading(false);
        setLoading(false);
      }
    },
    [
      apiBase,
      health,
      connectionState,
      sourceType,
      sampleId,
      bilibiliUrl,
      uploadedFile,
      extraFiles,
      alignComments,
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
      commitAnalysisResult,
      extraCompareDrafts,
      analyzeSingleDraft,
      discoverSharedTaxonomyForDrafts,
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
      const activeSource = resolveUrlSource(opts?.sourceType ?? sourceType, bilibiliUrl);
      const activeSample = opts?.sampleId ?? sampleId;
      const activeFile = opts?.file !== undefined ? opts.file : uploadedFile;
      const activeExtraFiles = opts?.file !== undefined ? [] : extraFiles;

      setError(null);
      if (!health) {
        if (activeSource === "bilibili" || activeSource === "youtube") {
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
      } else if (activeSource === "bilibili" || activeSource === "youtube") {
        fd.append("url", bilibiliUrl.trim());
        if (activeSource === "youtube") {
          const ytKey = getSessionYoutubeApiKey();
          if (ytKey) {
            fd.append("youtube_api_key", ytKey);
          }
        }
      } else if (activeSource === "upload" && activeFile) {
        fd.append("file", activeFile);
        for (const ef of activeExtraFiles) {
          fd.append("extra_files", ef);
        }
      }
      fd.append("align_comments", String(alignComments));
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
      extraFiles,
      alignComments,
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

  const handleSelectFiles = useCallback((files: File[]) => {
    if (!files || files.length === 0) {
      setUploadedFile(null);
      setExtraFiles([]);
      return;
    }
    setUploadedFile(files[0]);
    setExtraFiles(files.slice(1));
    setSourceType("upload");
  }, []);

  const handleRemoveExtraFile = useCallback((idx: number) => {
    setExtraFiles((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const resolvedSidebarSource = resolveUrlSource(sourceType, bilibiliUrl);
  const currentSourceKey = buildSourceKey(resolvedSidebarSource, sampleId, bilibiliUrl, uploadedFile, extraFiles);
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
    alignComments,
  });
  const canAnalyze =
    sourceType === "sample" ||
    ((sourceType === "bilibili" || sourceType === "youtube") && Boolean(bilibiliUrl.trim())) ||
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

  const handleRunMultiUrlFromStart = async (urls: string[]) => {
    const cleanUrls = urls.slice(0, MAX_COMPARE_SLOTS);
    if (cleanUrls.length === 0) return;
    const firstUrl = cleanUrls[0];
    const firstSrc: SourceType = isYoutubeUrl(firstUrl) ? "youtube" : "bilibili";
    setSourceType(firstSrc);
    setBilibiliUrl(firstUrl);
    const extraDrafts: CompareInputDraft[] = cleanUrls.slice(1).map((u, idx) => ({
      id: `draft-start-${Date.now()}-${idx}`,
      sourceType: "url",
      url: u,
      sampleId: sampleId,
      file: null,
    }));
    setExtraCompareDrafts(extraDrafts);
    setLoading(true);
    setError(null);
    setSelectedBin(null);
    try {
      const jobs = cleanUrls.map((u) => ({
        sourceType: (isYoutubeUrl(u) ? "youtube" : "bilibili") as SourceType,
        sampleId,
        url: u,
        file: null,
      }));
      let compareTaxOverride: string | undefined;
      let compareCustomRows: CustomTaxonomyRow[] | undefined;
      let compareDiscEngine: string | undefined;
      if (taxonomyId === "__auto__") {
        const shared = await discoverSharedTaxonomyForDrafts(jobs);
        if (shared) {
          compareTaxOverride = "__custom__";
          compareCustomRows = shared.rows;
          compareDiscEngine = shared.engine;
        } else {
          compareTaxOverride = presets.taxonomies[0]?.id || "zh_danmaku_5";
        }
      }
      const settled = await Promise.allSettled(
        jobs.map((job) =>
          analyzeSingleDraft(
            job,
            compareTaxOverride,
            compareCustomRows,
            compareDiscEngine
          )
        )
      );
      const succeeded: CompareVideoSlot[] = [];
      const failures: string[] = [];
      settled.forEach((outcome, i) => {
        if (outcome.status === "fulfilled") {
          succeeded.push({
            id: `slot-${Date.now()}-${i}`,
            color: COMPARE_SLOT_COLORS[succeeded.length % COMPARE_SLOT_COLORS.length],
            result: outcome.value,
          });
        } else {
          const reason =
            outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
          failures.push(`${lang === "zh" ? "视频" : "Video"} ${String.fromCharCode(65 + i)}: ${reason}`);
        }
      });
      if (succeeded.length > 0) {
        setResult(succeeded[0].result);
        setCompareSlots(succeeded);
        setCompareMode(succeeded.length >= 2);
      }
      if (failures.length > 0) {
        setError(failures.join(" | "));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLaunchSampleCompare = async () => {
    const list = presets.samples || [];
    if (list.length < 2) return;
    const preferredOrder = ["sample_cat_house", "sample_mountain_water", "sample_hajimi"];
    const picked = [
      ...preferredOrder
        .map((id) => list.find((s) => s.id === id))
        .filter((s): s is (typeof list)[number] => Boolean(s)),
      ...list.filter((s) => !preferredOrder.includes(s.id)),
    ].slice(0, 2);
    if (picked.length < 2) return;

    const firstSample = picked[0];
    setSourceType("sample");
    setSampleId(firstSample.id);
    setTaxonomyId("zh_danmaku_5");
    setDiscoveryReviewOpen(false);
    setDiscoveryResult(null);
    setExtraCompareDrafts(
      picked.slice(1).map((s, idx) => ({
        id: `draft-sample-${Date.now()}-${idx}`,
        sourceType: "sample" as const,
        url: "",
        sampleId: s.id,
        file: null,
      }))
    );
    setLoading(true);
    setError(null);
    setSelectedBin(null);
    try {
      const results = await Promise.all(
        picked.map((s) =>
          analyzeSingleDraft(
            { sourceType: "sample", sampleId: s.id, url: "", file: null },
            "zh_danmaku_5"
          )
        )
      );
      setResult(results[0]);
      setCompareSlots(
        results.map((res, idx) => ({
          id: `slot-sample-${Date.now()}-${idx}`,
          color: COMPARE_SLOT_COLORS[idx % COMPARE_SLOT_COLORS.length],
          result: res,
        }))
      );
      setCompareMode(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const executeBatchAnalyze = useCallback(
    async (payload: { urlsText: string; files: File[]; sampleIds: string[] }) => {
      batchUploadedFilesRef.current = payload.files || [];
      setBatchDrilldownActive(false);
      setBatchLoading(true);
      setBatchProgress(null);
      setError(null);
      setResult(null);
      setCompareSlots([]);
      setCompareMode(false);
      setSelectedBin(null);

      const canCorpusDiscover = Boolean(health?.capabilities?.corpus_discover);
      const effTax =
        taxonomyId === "__auto__"
          ? canCorpusDiscover
            ? "__auto__"
            : presets.taxonomies[0]?.id || "zh_danmaku_5"
          : taxonomyId;
      const effBackend: BackendType = isUniversalAiActive
        ? "openai"
        : backend === "semantic" && health?.backends.includes("semantic")
        ? "semantic"
        : health?.backends.includes(backend)
        ? backend
        : "rule";

      const isSampleOnlyBatch =
        !payload.urlsText.trim() &&
        (payload.files?.length || 0) === 0 &&
        (payload.sampleIds?.length || 0) > 0;

      const runOfflineSampleBatch = async (): Promise<BatchAnalyzeResponse> => {
        const snapshots = await Promise.all(
          (payload.sampleIds || []).map(async (sid) => {
            const snapRes = await fetch(`/demo/${sid}.json`);
            if (!snapRes.ok) {
              throw new Error(`Demo snapshot unavailable (HTTP ${snapRes.status})`);
            }
            const data = (await snapRes.json()) as AnalyzeResponse;
            return { sampleId: sid, data };
          })
        );
        return buildOfflineBatchFromSnapshots(snapshots);
      };

      if (isSampleOnlyBatch && connectionState !== "connected") {
        try {
          const res = await runOfflineSampleBatch();
          setBatchResult(res);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setBatchLoading(false);
          setBatchProgress(null);
        }
        return;
      }

      const fd = new FormData();
      fd.append("urls_text", payload.urlsText || "");
      fd.append("sample_ids", (payload.sampleIds || []).join(","));
      for (const f of payload.files || []) {
        fd.append("files", f);
      }
      fd.append("taxonomy_id", effTax);
      if (effTax === "__auto__") {
        fd.append("max_categories", String(discoverMaxCategories));
      } else if (effTax === "__custom__") {
        fd.append(
          "custom_taxonomy_json",
          JSON.stringify(
            customRows
              .filter((r) => r.label.trim().length > 0)
              .map((r) => ({
                label: r.label.trim(),
                description: r.description.trim(),
                examples: r.examples
                  .split(/[,，、;；]+/)
                  .map((s) => s.trim())
                  .filter(Boolean),
                color: r.color,
                is_default: Boolean(r.is_default),
              }))
          )
        );
      }
      fd.append("backend", effBackend);
      if (effBackend === "hf" || effBackend === "vllm") {
        fd.append("model_name", modelName);
      } else if (effBackend === "openai") {
        fd.append("api_base_url", extApiBaseUrl.trim());
        fd.append("api_key", extApiKey.trim());
        fd.append("model_name", extModelName.trim());
        fd.append("api_protocol", extProtocol);
        fd.append("auth_header", extAuthHeader);
        if (extCustomHeaders.trim()) {
          fd.append("custom_headers_json", extCustomHeaders.trim());
        }
      }
      const ytKey = getSessionYoutubeApiKey();
      if (ytKey) {
        fd.append("youtube_api_key", ytKey);
      }

      try {
        let res: BatchAnalyzeResponse;
        if (health?.capabilities?.batch_stream !== false) {
          try {
            res = await runBatchAnalyzeStream(apiBase, fd, setBatchProgress);
          } catch (streamErr) {
            const status = (streamErr as Error & { status?: number })?.status;
            if (status === 404 || status === 405) {
              res = await runBatchAnalyze(apiBase, fd);
            } else {
              throw streamErr;
            }
          }
        } else {
          res = await runBatchAnalyze(apiBase, fd);
        }
        setBatchResult(res);
        if (res.discovered_taxonomy) {
          setDiscoveryResult(res.discovered_taxonomy);
        }
      } catch (err) {
        if (isSampleOnlyBatch) {
          try {
            const res = await runOfflineSampleBatch();
            setBatchResult(res);
            return;
          } catch (fallbackErr) {
            setError(fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr));
            return;
          }
        }
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBatchLoading(false);
        setBatchProgress(null);
      }
    },
    [
      apiBase,
      backend,
      connectionState,
      customRows,
      discoverMaxCategories,
      extApiBaseUrl,
      extApiKey,
      extAuthHeader,
      extCustomHeaders,
      extModelName,
      extProtocol,
      health,
      isUniversalAiActive,
      modelName,
      presets.taxonomies,
      taxonomyId,
    ]
  );

  const handleRetryFailedBatch = useCallback(async () => {
    if (!batchResult || retryingFailed) return;
    const retryable = batchResult.videos.filter(
      (v) =>
        v.status !== "ok" &&
        (v.platform === "bilibili" || v.platform === "youtube" || v.platform === "sample")
    );
    if (retryable.length === 0) return;

    setRetryingFailed(true);
    setError(null);

    const urlsList = retryable
      .filter((v) => v.platform === "bilibili" || v.platform === "youtube")
      .map((v) => v.source_ref)
      .filter(Boolean);
    const sampleIdsList = retryable
      .filter((v) => v.platform === "sample")
      .map((v) => v.source_ref)
      .filter(Boolean);

    const fd = new FormData();
    fd.append("urls_text", urlsList.join("\n"));
    fd.append("sample_ids", sampleIdsList.join(","));
    fd.append("n_progress_bins", String(batchResult.corpus_aggregate.n_bins || 20));

    const curTax = batchResult.meta.taxonomy;
    const discTax = batchResult.discovered_taxonomy || discoveryResult;
    if (curTax.id === "auto_discovered_corpus" && discTax && Array.isArray(discTax.categories)) {
      fd.append("taxonomy_id", "__custom__");
      fd.append(
        "custom_taxonomy_json",
        JSON.stringify(
          discTax.categories.map((c) => ({
            label: c.label,
            description: c.description,
            examples: c.examples || [],
            color: c.color,
            is_default: Boolean(c.is_default),
          }))
        )
      );
    } else if (curTax.id === "__custom__" || curTax.id === "custom_web_taxonomy" || curTax.id === "auto_discovered_corpus") {
      fd.append("taxonomy_id", "__custom__");
      fd.append(
        "custom_taxonomy_json",
        JSON.stringify(
          customRows
            .filter((r) => r.label.trim().length > 0)
            .map((r) => ({
              label: r.label.trim(),
              description: r.description.trim(),
              examples: r.examples
                .split(/[,，、;；]+/)
                .map((s) => s.trim())
                .filter(Boolean),
              color: r.color,
              is_default: Boolean(r.is_default),
            }))
        )
      );
    } else {
      fd.append("taxonomy_id", curTax.id);
    }

    const effBackend = batchResult.meta.backend || "rule";
    fd.append("backend", effBackend);
    if (effBackend === "hf" || effBackend === "vllm") {
      fd.append("model_name", modelName);
    } else if (effBackend === "openai") {
      fd.append("api_base_url", extApiBaseUrl.trim());
      fd.append("api_key", extApiKey.trim());
      fd.append("model_name", extModelName.trim());
      fd.append("api_protocol", extProtocol);
      fd.append("auth_header", extAuthHeader);
      if (extCustomHeaders.trim()) {
        fd.append("custom_headers_json", extCustomHeaders.trim());
      }
    }
    const ytKey = getSessionYoutubeApiKey();
    if (ytKey) {
      fd.append("youtube_api_key", ytKey);
    }

    try {
      let retried: BatchAnalyzeResponse;
      if (health?.capabilities?.batch_stream !== false) {
        try {
          retried = await runBatchAnalyzeStream(apiBase, fd);
        } catch (streamErr) {
          const status = (streamErr as Error & { status?: number })?.status;
          if (status === 404 || status === 405) {
            retried = await runBatchAnalyze(apiBase, fd);
          } else {
            throw streamErr;
          }
        }
      } else {
        retried = await runBatchAnalyze(apiBase, fd);
      }
      setBatchResult((prev) => (prev ? mergeBatchResults(prev, retried) : retried));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryingFailed(false);
    }
  }, [
    apiBase,
    batchResult,
    customRows,
    discoveryResult,
    extApiBaseUrl,
    extApiKey,
    extAuthHeader,
    extCustomHeaders,
    extModelName,
    extProtocol,
    health,
    modelName,
    retryingFailed,
  ]);

  const handleBackToBatch = useCallback(() => {
    runWithViewTransition(() => {
      setBatchDrilldownActive(false);
      setResult(null);
      setError(null);
      setSelectedBin(null);
    });
  }, []);

  const handleInspectBatchVideo = useCallback(
    (video: BatchVideoItem) => {
      if (video.status !== "ok") return;

      let taxOverride: string = batchResult?.meta.taxonomy.id || taxonomyId;
      let rowsOverride: CustomTaxonomyRow[] | undefined;
      const discTax = batchResult?.discovered_taxonomy || discoveryResult;
      if (
        batchResult?.meta.taxonomy.id === "auto_discovered_corpus" &&
        discTax &&
        Array.isArray(discTax.categories)
      ) {
        const mappedRows: CustomTaxonomyRow[] = discTax.categories.map((c) => ({
          label: c.label,
          description: c.description,
          examples: (c.examples || []).join(", "),
          color: c.color,
          is_default: Boolean(c.is_default),
          estimated_hits: c.estimated_hits,
          estimated_ratio: c.estimated_ratio,
          sample_quotes: c.sample_quotes,
        }));
        setCustomRows(mappedRows);
        setTaxonomyId("__custom__");
        taxOverride = "__custom__";
        rowsOverride = mappedRows;
      } else if (taxOverride === "custom_web_taxonomy" || taxOverride === "auto_discovered_corpus") {
        taxOverride = "__custom__";
        setTaxonomyId("__custom__");
        rowsOverride = customRows;
      } else {
        setTaxonomyId(taxOverride);
      }

      if (video.platform === "sample") {
        const matchedSample = presets.samples.find(
          (s) => s.id === video.source_ref || s.bvid === video.source_ref
        );
        const sid = matchedSample?.id || video.source_ref;
        setSourceType("sample");
        setSampleId(sid);
        setUploadedFile(null);
        setBatchDrilldownActive(true);
        setResult(null);
        setError(null);
        setCompareSlots([]);
        setCompareMode(false);
        setSelectedBin(null);
        void executeAnalyze({
          sourceType: "sample",
          sampleId: sid,
          file: null,
          taxonomyId: taxOverride,
          customRows: rowsOverride,
        });
        return;
      }

      if (video.platform === "bilibili" || video.platform === "youtube") {
        const fullUrl = video.source_ref.startsWith("http")
          ? video.source_ref
          : video.platform === "youtube"
          ? `https://www.youtube.com/watch?v=${video.source_ref}`
          : `https://www.bilibili.com/video/${video.source_ref}`;
        setSourceType(video.platform);
        setBilibiliUrl(fullUrl);
        setUploadedFile(null);
        setBatchDrilldownActive(true);
        setResult(null);
        setError(null);
        setCompareSlots([]);
        setCompareMode(false);
        setSelectedBin(null);
        void executeAnalyze({
          sourceType: video.platform,
          url: fullUrl,
          file: null,
          taxonomyId: taxOverride,
          customRows: rowsOverride,
        });
        return;
      }

      if (video.platform === "upload") {
        const matchedFile = batchUploadedFilesRef.current.find(
          (f) => f.name === video.source_ref
        );
        if (!matchedFile) {
          setError(
            lang === "zh"
              ? `未在当前会话缓存中找到文件 ${video.source_ref}，请通过左侧上传重新打开。`
              : `File ${video.source_ref} is no longer in memory; upload it from the left sidebar to inspect.`
          );
          return;
        }
        setSourceType("upload");
        setUploadedFile(matchedFile);
        setBatchDrilldownActive(true);
        setResult(null);
        setError(null);
        setCompareSlots([]);
        setCompareMode(false);
        setSelectedBin(null);
        void executeAnalyze({
          sourceType: "upload",
          file: matchedFile,
          taxonomyId: taxOverride,
          customRows: rowsOverride,
        });
      }
    },
    [batchResult, customRows, discoveryResult, executeAnalyze, lang, presets.samples, taxonomyId]
  );

  const isStartHome = !result && !batchResult && !loading && !batchLoading && !error;
  const showBatchWorkspace = (batchLoading || Boolean(batchResult)) && !batchDrilldownActive;
  const firstStartUrl = uploadedFile ? "" : parseMultiVideoUrls(bilibiliUrl)[0] || bilibiliUrl;
  const effectiveStartSource: SourceType = uploadedFile
    ? "upload"
    : isYoutubeUrl(firstStartUrl)
    ? "youtube"
    : "bilibili";
  void ytKeyRevision;
  const preflight = evaluatePreflight({
    lang,
    sourceType: isStartHome ? effectiveStartSource : resolvedSidebarSource,
    sampleId,
    urlInput: isStartHome ? firstStartUrl : bilibiliUrl,
    uploadedFile,
    extraFiles,
    taxonomyId,
    discoverMaxCategories,
    customRows,
    health,
    connectionState,
    youtubeApiKey: getSessionYoutubeApiKey(),
    backend,
    isUniversalAiActive,
  });

  const handleIdentComplete = useCallback(() => {
    try {
      sessionStorage.setItem("dc_brand_ident_seen_v1", "1");
    } catch {
      // Ignore sessionStorage failures in restricted contexts
    }
    setShowBrandIdent(false);
  }, []);

  const resetWorkspaceState = useCallback(() => {
    setResult(null);
    setBatchResult(null);
    setBatchLoading(false);
    setBatchProgress(null);
    setBatchDrilldownActive(false);
    batchUploadedFilesRef.current = [];
    setCompareSlots([]);
    setCompareMode(false);
    setExtraCompareDrafts([]);
    setLastAnalyzedKey(null);
    setLastAnalyzedSourceKey(null);
    setDiscoveryReviewOpen(false);
    setError(null);
    setSelectedBin(null);
    setActiveWorkspaceId(null);
    activeWorkspaceIdRef.current = null;
    void persistActiveWorkspaceId(null);
  }, []);

  const syncBrowserHistory = useCallback(
    (
      view: "home" | WorkspaceViewKind,
      workspaceId: string | null,
      mode: "push" | "replace" | "none" = "push"
    ) => {
      if (mode === "none" || typeof window === "undefined") return;
      const targetHash = view === "home" || !workspaceId ? "#home" : `#${view}/${workspaceId}`;
      if (mode === "push" && lastPushedHashRef.current === targetHash) return;
      lastPushedHashRef.current = targetHash;
      try {
        window.history[mode === "replace" ? "replaceState" : "pushState"](
          { dcView: view, workspaceId },
          "",
          targetHash
        );
      } catch {
        // Ignore History API errors in restricted environments
      }
    },
    []
  );

  const handleReturnStartHome = () => {
    if (isStartHome) {
      setIdentRunKey((k) => k + 1);
      setShowBrandIdent(true);
      return;
    }
    syncBrowserHistory("home", null, "push");
    runWithViewTransition(() => {
      resetWorkspaceState();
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

  const animatedTotal = useAnimatedNumber(result?.meta.total ?? 0, 380);
  const animatedDominantPct = useAnimatedNumber(
    dominantNonNeutral ? dominantNonNeutral.ratio * 100 : 0,
    380
  );

  const activeCompareSlotId =
    !compareMode && result
      ? compareSlots.find(
          (s) =>
            s.result === result ||
            (s.result.meta.source_ref === result.meta.source_ref &&
              s.result.meta.title === result.meta.title)
        )?.id ?? null
      : null;

  const buildCurrentSnapshot = useCallback(
    (overrideId?: string): WorkspaceSnapshot | null => {
      if (loading || batchLoading) return null;

      let kind: WorkspaceViewKind | null = null;
      let title = "";
      let subtitle = "";
      let sig = "";

      if (batchResult && !batchDrilldownActive) {
        kind = "batch";
        const agg = batchResult.corpus_aggregate;
        title =
          lang === "zh"
            ? `批量语料 (${agg.n_succeeded}/${agg.n_total} 条)`
            : `Batch Corpus (${agg.n_succeeded}/${agg.n_total})`;
        subtitle = `${agg.total_comments.toLocaleString()} · ${batchResult.meta.taxonomy.id}`;
        sig = `batch:${agg.n_total}:${agg.total_comments}:${batchResult.videos
          .slice(0, 8)
          .map((v) => v.source_ref)
          .join(",")}`;
      } else if (compareSlots.length >= 2 && compareMode) {
        kind = "compare";
        const headTitles = compareSlots
          .slice(0, 2)
          .map((s) => s.result.meta.title)
          .join(" vs ");
        title =
          compareSlots.length > 2
            ? `${headTitles} (+${compareSlots.length - 2})`
            : headTitles;
        subtitle =
          lang === "zh"
            ? `${compareSlots.length} 条对比 · ${taxonomyId}`
            : `${compareSlots.length} videos · ${taxonomyId}`;
        sig = `compare:${compareSlots
          .map((s) => `${s.result.meta.source_ref}:${s.result.meta.title}`)
          .join(",")}`;
      } else if (result) {
        kind = "single";
        title = result.meta.title || "DanmakuCurve";
        subtitle = `${result.meta.total.toLocaleString()} · ${result.meta.duration_str}`;
        sig = `single:${batchDrilldownActive ? "drill:" : ""}${result.meta.source_type}:${result.meta.source_ref}:${result.meta.title}`;
      } else {
        return null;
      }

      const resolvedId = overrideId || buildDeterministicWorkspaceId(kind, sig);

      return {
        schema: "danmakucurve.workspace.v1",
        id: resolvedId,
        kind,
        title,
        subtitle,
        updatedAt: Date.now(),
        sourceType,
        sampleId,
        bilibiliUrl,
        taxonomyId,
        customRows,
        result,
        compareSlots,
        compareMode,
        activeCompareSlotId,
        batchResult,
        batchDrilldownActive,
        discoveryResult,
      };
    },
    [
      activeCompareSlotId,
      batchDrilldownActive,
      batchLoading,
      batchResult,
      bilibiliUrl,
      compareMode,
      compareSlots,
      customRows,
      discoveryResult,
      lang,
      loading,
      result,
      sampleId,
      sourceType,
      taxonomyId,
    ]
  );

  const restoreWorkspaceSnapshot = useCallback(
    (
      snap: WorkspaceSnapshot,
      options?: { historyMode?: "push" | "replace" | "none" }
    ) => {
      const historyMode = options?.historyMode ?? "push";
      if (historyMode === "none" || historyMode === "replace") {
        suppressHistoryPushRef.current = true;
      }
      setShowBrandIdent(false);
      setError(null);
      setLoading(false);
      setBatchLoading(false);
      setBatchProgress(null);
      setSelectedBin(null);
      setDiscoveryReviewOpen(false);

      setSourceType(snap.sourceType || "bilibili");
      setSampleId(snap.sampleId || "sample_cat_house");
      setBilibiliUrl(snap.bilibiliUrl || "");
      setUploadedFile(null);
      setExtraFiles([]);
      setTaxonomyId(snap.taxonomyId || "zh_danmaku_5");
      if (Array.isArray(snap.customRows) && snap.customRows.length > 0) {
        setCustomRows(snap.customRows);
      }
      setDiscoveryResult(snap.discoveryResult || null);

      const slots = Array.isArray(snap.compareSlots) ? snap.compareSlots : [];
      setCompareSlots(slots);
      setCompareMode(Boolean(snap.compareMode && slots.length >= 2));
      if (slots.length >= 2) {
        setExtraCompareDrafts(
          slots.slice(1).map((s, idx) => ({
            id: `draft-restored-${Date.now()}-${idx}`,
            sourceType:
              s.result.meta.source_type === "sample"
                ? "sample"
                : s.result.meta.source_type === "upload"
                ? "upload"
                : "url",
            url:
              s.result.meta.source_type === "bilibili" ||
              s.result.meta.source_type === "youtube"
                ? s.result.meta.source_ref
                : "",
            sampleId: s.result.meta.source_ref || "sample_cat_house",
            file: null,
          }))
        );
      } else {
        setExtraCompareDrafts([]);
      }

      setBatchResult(snap.batchResult || null);
      setBatchDrilldownActive(Boolean(snap.batchDrilldownActive && snap.batchResult));
      setResult(snap.result || (slots.length > 0 ? slots[0].result : null));

      setActiveWorkspaceId(snap.id);
      activeWorkspaceIdRef.current = snap.id;
      void persistActiveWorkspaceId(snap.id);
      syncBrowserHistory(snap.kind, snap.id, historyMode);

      if (historyMode === "none" || historyMode === "replace") {
        window.setTimeout(() => {
          suppressHistoryPushRef.current = false;
        }, 80);
      }
    },
    [syncBrowserHistory]
  );

  // Initial mount: load recent list + restore hash target or last active workspace from IndexedDB
  useEffect(() => {
    if (restoredInitialRef.current) return;
    restoredInitialRef.current = true;
    let cancelled = false;

    const init = async () => {
      const hash = window.location.hash || "";
      const shareParams = parseShareHash(hash);
      if (shareParams) {
        setShowBrandIdent(false);
        setLoading(true);
        setError(null);
        try {
          const sharedSnap = await loadEncryptedShareSnapshot(
            shareParams.id,
            shareParams.key
          );
          if (cancelled) return;
          await saveWorkspaceSnapshot(sharedSnap);
          const updatedList = await listRecentWorkspaces();
          if (!cancelled) setRecentWorkspaces(updatedList);
          restoreWorkspaceSnapshot(sharedSnap, { historyMode: "replace" });
        } catch (err) {
          if (!cancelled) {
            setLoading(false);
            setError(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      const list = await listRecentWorkspaces();
      if (cancelled) return;
      setRecentWorkspaces(list);

      if (hash === "#home") {
        syncBrowserHistory("home", null, "replace");
        return;
      }

      const match = hash.match(/^#(single|compare|batch)\/([^/?#]+)$/);
      let targetSnap: WorkspaceSnapshot | null = null;
      if (match && match[2]) {
        targetSnap = await getWorkspaceSnapshotById(decodeURIComponent(match[2]));
      }
      if (!targetSnap) {
        targetSnap = await loadActiveWorkspace();
      }
      if (!cancelled && targetSnap) {
        restoreWorkspaceSnapshot(targetSnap, { historyMode: "replace" });
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [restoreWorkspaceSnapshot, syncBrowserHistory]);

  // Browser Back / Forward history listener
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      suppressHistoryPushRef.current = true;
      const state = e.state as { dcView?: "home" | WorkspaceViewKind; workspaceId?: string | null } | null;
      const hash = window.location.hash || "";
      const hashMatch = hash.match(/^#(single|compare|batch)\/([^/?#]+)$/);

      if ((!state || state.dcView === "home") && !hashMatch) {
        lastPushedHashRef.current = "#home";
        resetWorkspaceState();
        window.setTimeout(() => {
          suppressHistoryPushRef.current = false;
        }, 80);
        return;
      }

      const targetView = state?.dcView || (hashMatch?.[1] as WorkspaceViewKind | undefined);
      const targetId = state?.workspaceId || (hashMatch ? decodeURIComponent(hashMatch[2]) : null);

      if (targetView === "batch" && batchResult) {
        lastPushedHashRef.current = targetId ? `#batch/${targetId}` : hash;
        setBatchDrilldownActive(false);
        setResult(null);
        setError(null);
        setSelectedBin(null);
        if (targetId) {
          setActiveWorkspaceId(targetId);
          activeWorkspaceIdRef.current = targetId;
          void persistActiveWorkspaceId(targetId);
        }
        window.setTimeout(() => {
          suppressHistoryPushRef.current = false;
        }, 80);
        return;
      }

      if (targetId) {
        void getWorkspaceSnapshotById(targetId).then((snap) => {
          if (snap) {
            restoreWorkspaceSnapshot(snap, { historyMode: "none" });
          } else {
            resetWorkspaceState();
            window.setTimeout(() => {
              suppressHistoryPushRef.current = false;
            }, 80);
          }
        });
        return;
      }

      window.setTimeout(() => {
        suppressHistoryPushRef.current = false;
      }, 80);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [batchResult, resetWorkspaceState, restoreWorkspaceSnapshot]);

  // Cross-tab BroadcastChannel sync for recent workspaces list
  useEffect(() => {
    return subscribeWorkspaceStoreChanges(() => {
      void listRecentWorkspaces().then(setRecentWorkspaces);
    });
  }, []);

  // Auto-save active workspace snapshot into IndexedDB (300ms debounced) and sync browser history
  useEffect(() => {
    if (loading || batchLoading) return;
    const snap = buildCurrentSnapshot();
    if (!snap) return;

    let cancelled = false;
    setActiveWorkspaceId(snap.id);
    activeWorkspaceIdRef.current = snap.id;
    if (!suppressHistoryPushRef.current) {
      syncBrowserHistory(snap.kind, snap.id, "push");
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        await saveWorkspaceSnapshot(snap);
        const list = await listRecentWorkspaces();
        if (!cancelled) {
          setRecentWorkspaces(list);
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [batchLoading, buildCurrentSnapshot, loading, syncBrowserHistory]);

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
      {/* Top Studio Header (Start Home & Batch Corpus Workspace) */}
      {(isStartHome || showBatchWorkspace) && (
        <StudioHeader
          lang={lang}
          loading={loading || batchLoading}
          discoverLoading={discoverLoading}
          hasResult={Boolean(result || batchResult)}
          connectionState={connectionState}
          latencyMs={latencyMs}
          apiBase={apiBase}
          extApiBaseUrl={extApiBaseUrl}
          isUniversalAiActive={isUniversalAiActive}
          onReturnStartHome={handleReturnStartHome}
          onOpenRecentModal={() => setRecentModalOpen(true)}
          recentCount={recentWorkspaces.length}
          onOpenDemoModal={() => setDemoModalOpen(true)}
          onOpenBackendModal={() => openConfigModal("universal")}
          onToggleLang={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
        />
      )}

      {/* Start-Only Launchpad (Intercom x Midjourney) vs Full Studio Workspace */}
      {isStartHome ? (
        <main className="flex-1 w-full flex flex-col">
          <StartHomeStage
            lang={lang}
            dark={dark}
            bilibiliUrl={bilibiliUrl}
            uploadedFile={uploadedFile}
            extraFiles={extraFiles}
            alignComments={alignComments}
            taxonomyId={taxonomyId}
            discoverMaxCategories={discoverMaxCategories}
            binMode={binMode}
            binSecInput={binSecInput}
            relativeProgress={relativeProgress}
            customRows={customRows}
            engineSummaryLabel={engineSummaryLabel}
            isEngineConnected={isUniversalAiActive || connectionState === "connected"}
            preflight={preflight}
            onChangeBilibiliUrl={setBilibiliUrl}
            onSelectFile={(f) => {
              setUploadedFile(f);
              setExtraFiles([]);
              if (f) {
                setSourceType("upload");
              }
            }}
            onSelectFiles={handleSelectFiles}
            onRemoveExtraFile={handleRemoveExtraFile}
            onChangeAlignComments={setAlignComments}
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
            onOpenServiceModal={(tab) => openConfigModal(tab || "service")}
            onSubmitStart={() => {
              if (uploadedFile) {
                setSourceType("upload");
                void executeAnalyze({ sourceType: "upload", file: uploadedFile });
              } else {
                const multiUrls = parseMultiVideoUrls(bilibiliUrl);
                if (multiUrls.length >= 2) {
                  void handleRunMultiUrlFromStart(multiUrls);
                } else if (bilibiliUrl.trim()) {
                  const nextSrc: SourceType = isYoutubeUrl(bilibiliUrl) ? "youtube" : "bilibili";
                  setSourceType(nextSrc);
                  void executeAnalyze({ sourceType: nextSrc });
                }
              }
            }}
            onSubmitBatch={(payload) => {
              void executeBatchAnalyze(payload);
            }}
          />
        </main>
      ) : showBatchWorkspace ? (
        <main className="flex-1 w-full flex flex-col">
          {batchLoading && (
            <div className="w-full max-w-[960px] mx-auto px-4 sm:px-6 py-8">
              <AnalysisProgressStage
                lang={lang}
                isDiscovering={false}
                sourceType="bilibili"
                isYoutube={false}
                backend={backend}
                discoverMaxCategories={discoverMaxCategories}
                batchProgress={batchProgress}
              />
            </div>
          )}
          {error && (
            <div className="w-full max-w-[960px] mx-auto px-4 sm:px-6 pt-4">
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-rose-900">{t.errorTitle}</div>
                  <div className="text-rose-800 font-mono-num">{error}</div>
                </div>
              </div>
            </div>
          )}
          {batchResult && !batchLoading && (
            <Suspense
              fallback={
                <section className="p-8 flex-1 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                </section>
              }
            >
              <BatchCorpusWorkspace
                batch={batchResult}
                lang={lang}
                onBackHome={handleReturnStartHome}
                onRetryFailed={handleRetryFailedBatch}
                retryingFailed={retryingFailed}
                onInspectVideo={handleInspectBatchVideo}
                onShareSnapshot={() => {
                  const snap = buildCurrentSnapshot();
                  if (snap) setShareModalSnapshot(snap);
                }}
              />
            </Suspense>
          )}
        </main>
      ) : (
      <div
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className="studio-grid flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-3.5 grid grid-cols-1 gap-5 items-start"
      >
        {/* Left Controls Column */}
        <LeftConfigSidebar
          lang={lang}
          dark={dark}
          sidebarCollapsed={sidebarCollapsed}
          sourceType={sourceType}
          sampleId={sampleId}
          bilibiliUrl={bilibiliUrl}
          uploadedFile={uploadedFile}
          extraFiles={extraFiles}
          alignComments={alignComments}
          presets={presets}
          taxonomyId={taxonomyId}
          customRows={customRows}
          discoverMaxCategories={discoverMaxCategories}
          focusedTaxLabel={focusedTaxLabel}
          settingsOpen={settingsOpen}
          binMode={binMode}
          binSecInput={binSecInput}
          relativeProgress={relativeProgress}
          titleOverride={titleOverride}
          backend={backend}
          modelName={modelName}
          extApiBaseUrl={extApiBaseUrl}
          extModelName={extModelName}
          health={health}
          connectionState={connectionState}
          isUniversalAiActive={isUniversalAiActive}
          loading={loading}
          discoverLoading={discoverLoading}
          discoveryResult={discoveryResult}
          result={result}
          canAnalyze={canAnalyze}
          preflight={preflight}
          hasPendingChanges={hasPendingChanges}
          stagedSourceDiffersFromResult={stagedSourceDiffersFromResult}
          apiBase={apiBase}
          latencyMs={latencyMs}
          onReturnStartHome={handleReturnStartHome}
          onToggleLang={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
          onSetSidebarCollapsed={setSidebarCollapsed}
          onSetSourceType={setSourceType}
          onOpenDemoModal={() => setDemoModalOpen(true)}
          onChangeBilibiliUrl={setBilibiliUrl}
          onSelectFile={(f) => {
            setUploadedFile(f);
            setExtraFiles([]);
          }}
          onSelectFiles={handleSelectFiles}
          onRemoveExtraFile={handleRemoveExtraFile}
          onSetAlignComments={setAlignComments}
          onSetTaxonomyId={setTaxonomyId}
          onSetDiscoverMaxCategories={setDiscoverMaxCategories}
          onSetFocusedTaxLabel={setFocusedTaxLabel}
          onSetDiscoveryReviewOpen={setDiscoveryReviewOpen}
          onToggleSettingsOpen={() => setSettingsOpen((prev) => !prev)}
          onSetBinMode={setBinMode}
          onSetBinSecInput={setBinSecInput}
          onSetRelativeProgress={setRelativeProgress}
          onSetTitleOverride={setTitleOverride}
          onOpenBackendModal={() => openConfigModal("universal")}
          onExecuteAnalyze={executeAnalyze}
          exportMenuOpen={exportMenuOpen}
          exportMenuRef={exportMenuRef}
          onToggleExportMenu={() => setExportMenuOpen((prev) => !prev)}
          onCloseExportMenu={() => setExportMenuOpen(false)}
          onExportPng={() => chartExportRef.current?.()}
          compareSlots={compareSlots}
          compareMode={compareMode}
          activeCompareSlotId={activeCompareSlotId}
          extraCompareDrafts={extraCompareDrafts}
          onAddCompareDraft={handleAddCompareDraft}
          onUpdateCompareDraft={handleUpdateCompareDraft}
          onRemoveCompareDraft={handleRemoveCompareDraft}
          onToggleCompareMode={setCompareMode}
          onFocusCompareSlot={handleFocusCompareSlot}
          onRemoveCompareSlot={handleRemoveCompareSlot}
          onClearCompareSlots={handleClearCompareSlots}
        />

        {/* Main Analytical Stage */}
        <main className={`flex flex-col gap-3 min-w-0 ${result ? "lg:h-[calc(100vh-28px)]" : ""}`}>
          {(result || compareSlots.length >= 2) && (
            <nav
              aria-label={lang === "zh" ? "工作区导航" : "Workspace navigation"}
              className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {batchDrilldownActive && batchResult ? (
                  <>
                    <button
                      type="button"
                      onClick={handleBackToBatch}
                      className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {lang === "zh"
                          ? `返回批量语料（${batchResult.corpus_aggregate.n_succeeded} / ${batchResult.corpus_aggregate.n_total} 条）`
                          : `Back to Batch (${batchResult.corpus_aggregate.n_succeeded} / ${batchResult.corpus_aggregate.n_total})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleReturnStartHome}
                      className="pressable inline-flex items-center gap-1 text-xs font-medium px-2 py-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <Home className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === "zh" ? "首页" : "Home"}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleReturnStartHome}
                      className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === "zh" ? "返回首页" : "Home"}</span>
                    </button>
                    <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
                      <span>/</span>
                      <span>
                        {compareSlots.length >= 2 && compareMode
                          ? lang === "zh"
                            ? `多视频对比 (${compareSlots.length} 条)`
                            : `Compare (${compareSlots.length})`
                          : lang === "zh"
                          ? "单视频精看"
                          : "Single Video"}
                      </span>
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setRecentModalOpen(true)}
                  className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                  <span>{lang === "zh" ? "最近记录" : "Recent"}</span>
                  {recentWorkspaces.length > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[10px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {recentWorkspaces.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const snap = buildCurrentSnapshot();
                    if (snap) setShareModalSnapshot(snap);
                  }}
                  title={lang === "zh" ? "生成免登录加密分享链接" : "Create encrypted share link"}
                  className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                  <span className="hidden sm:inline">{lang === "zh" ? "分享" : "Share"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const snap = buildCurrentSnapshot();
                    if (snap) exportWorkspaceSnapshotFile(snap);
                  }}
                  title={lang === "zh" ? "导出 .dcurve.json 快照" : "Export .dcurve.json snapshot"}
                  className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{lang === "zh" ? "保存快照" : "Save"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDemoModalOpen(true)}
                  className="pressable inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <PlayCircle className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                  <span className="hidden sm:inline">{lang === "zh" ? "演示" : "Demo"}</span>
                </button>
              </div>
            </nav>
          )}

          {/* Inline Loading Status Bar (when updating an active chart) */}
          {(loading || discoverLoading) && result && (
            <div className="animate-stage-enter rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                  <span>{discoverLoading ? t.discoveringBtn : t.runningBtn}</span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {sourceType === "bilibili"
                    ? isYoutubeUrl(bilibiliUrl)
                      ? lang === "zh"
                        ? "正在拉取并分析 YouTube 评论..."
                        : "Fetching & scoring YouTube comments..."
                      : lang === "zh"
                      ? "正在拉取并归类 B 站弹幕..."
                      : "Fetching & scoring Bilibili danmaku..."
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

          {/* Rich 4-Step Monochrome Pipeline Card (initial load when no chart is rendered yet) */}
          {(loading || discoverLoading) && !result && (
            <AnalysisProgressStage
              lang={lang}
              isDiscovering={discoverLoading}
              sourceType={sourceType}
              isYoutube={
                sourceType === "youtube" || (sourceType === "bilibili" && isYoutubeUrl(bilibiliUrl))
              }
              backend={backend}
              discoverMaxCategories={discoverMaxCategories}
            />
          )}

          {/* Top Scope Switcher Bar (All Compare vs Individual A / B / C Videos) */}
          {compareSlots.length >= 2 && (
            <div
              role="tablist"
              aria-label={lang === "zh" ? "切换对比视图或单条视频" : "Switch between All Compare or single video"}
              className="shrink-0 flex items-center gap-1.5 p-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={compareMode}
                onClick={() => setCompareMode(true)}
                className={`pressable shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  compareMode
                    ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold shadow-2xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {lang === "zh"
                    ? `全部对比 (${compareSlots.length})`
                    : `All Compare (${compareSlots.length})`}
                </span>
              </button>

              {compareSlots.map((slot, idx) => {
                const isSlotActive = !compareMode && slot.id === activeCompareSlotId;
                const letter = String.fromCharCode(65 + idx);
                const rawTitle = slot.result.meta.title || `${lang === "zh" ? "视频" : "Video"} ${letter}`;
                const shortName = rawTitle.length > 18 ? `${rawTitle.slice(0, 18)}…` : rawTitle;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    role="tab"
                    aria-selected={isSlotActive}
                    title={rawTitle}
                    onClick={() => handleFocusCompareSlot(slot.id)}
                    className={`pressable shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      isSlotActive
                        ? "bg-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold shadow-2xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/10"
                      style={{ backgroundColor: slot.color }}
                    />
                    <span>{letter} · {shortName}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Multi-Video Compare Workspace vs Single-Video Editing Desk */}
          {compareMode && compareSlots.length >= 2 ? (
            <Suspense
              fallback={
                <section className="p-5 flex-1 min-h-0 flex items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                </section>
              }
            >
              <CompareWorkspace
                slots={compareSlots}
                lang={lang}
                onExitCompare={() => setCompareMode(false)}
                onFocusSlot={handleFocusCompareSlot}
                onRemoveSlot={handleRemoveCompareSlot}
              />
            </Suspense>
          ) : result && (
            <div
              key={`${result.meta.source_ref}-${result.meta.elapsed_sec}`}
              data-inspector-collapsed={inspectorCollapsed ? "true" : "false"}
              data-resizing={isResizingInspector ? "true" : "false"}
              style={{ "--inspector-width": `${inspectorWidth}px` } as CSSProperties}
              className="desk-grid animate-stage-enter grid grid-cols-1 gap-4 lg:gap-0 items-start lg:flex-1 lg:min-h-0 lg:items-stretch"
            >
              {/* Center Unified Flush Full-Height Analytical Card */}
              <div className="min-w-0 flex flex-col lg:h-full lg:min-h-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                {/* Compact Video Overview Header Band */}
                <DeskHeader
                  result={result}
                  lang={lang}
                  onOpenOverview={() => {
                    setInspectorTab("overview");
                    setInspectorCollapsed(false);
                  }}
                />

                {/* Interactive ECharts Timeline (Async Lazy Chunk, Embedded Flush in Center Card) */}
                <Suspense
                  fallback={
                    <section className="p-5 flex-1 min-h-0 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                    </section>
                  }
                >
                  <EmotionChart
                    compactHeader
                    fillHeight
                    embedded
                    exportTriggerRef={chartExportRef}
                    onQuickAddCompare={handleQuickAddCompare}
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

              {/* Desktop Horizontal Width Divider Between Center Chart & Right Inspector */}
              {!inspectorCollapsed ? (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-valuenow={inspectorWidth}
                  aria-valuemin={260}
                  aria-valuemax={520}
                  aria-label={
                    lang === "zh"
                      ? "左右拖拽调整图表与侧栏宽度"
                      : "Drag horizontally to resize panel width"
                  }
                  tabIndex={0}
                  onPointerDown={handleInspectorResizePointerDown}
                  onDoubleClick={() => setInspectorWidth(360)}
                  onKeyDown={handleInspectorResizeKeyDown}
                  title={
                    lang === "zh"
                      ? "左右拖拽调整侧栏宽度，双击还原默认"
                      : "Drag left or right to resize inspector width; double-click to reset"
                  }
                  className="hidden lg:flex items-center justify-center cursor-col-resize select-none group"
                >
                  <div
                    className={`w-1 rounded-full transition-all ${
                      isResizingInspector
                        ? "h-14 bg-[var(--accent-primary)]"
                        : "h-10 bg-[var(--border-hairline)] group-hover:h-14 group-hover:bg-[var(--text-primary)]/45"
                    }`}
                  />
                </div>
              ) : (
                <div className="hidden lg:block" aria-hidden="true" />
              )}

              {/* Right Docked Sticky Four-Tab Inspector Rail */}
              <RightInspectorRail
                result={result}
                lang={lang}
                dark={dark}
                presets={presets}
                customRows={customRows}
                inspectorCollapsed={inspectorCollapsed}
                inspectorTab={inspectorTab}
                selectedBin={selectedBin}
                animatedTotal={animatedTotal}
                animatedDominantPct={animatedDominantPct}
                dominantNonNeutral={dominantNonNeutral}
                onSetInspectorCollapsed={setInspectorCollapsed}
                onSetInspectorTab={setInspectorTab}
                onSelectBin={setSelectedBin}
              />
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

      {/* Interactive Demo Center Modal */}
      <DemoModal
        open={demoModalOpen}
        lang={lang}
        presets={presets}
        taxonomyId={taxonomyId}
        onClose={() => setDemoModalOpen(false)}
        onLaunchSample={handleLaunchSampleFromStart}
        onLaunchSampleCompare={() => {
          void handleLaunchSampleCompare();
        }}
        onLaunchSampleBatch={(sampleIds) => {
          void executeBatchAnalyze({ urlsText: "", files: [], sampleIds });
        }}
      />

      {/* Recent Saved Workspaces & Snapshot Import Modal */}
      <RecentWorkspacesModal
        open={recentModalOpen}
        lang={lang}
        items={recentWorkspaces}
        activeId={activeWorkspaceId}
        onClose={() => setRecentModalOpen(false)}
        onRestore={(snap) => restoreWorkspaceSnapshot(snap, { historyMode: "push" })}
        onDelete={(id) => {
          void (async () => {
            await deleteWorkspaceSnapshot(id);
            const list = await listRecentWorkspaces();
            setRecentWorkspaces(list);
            if (activeWorkspaceIdRef.current === id) {
              setActiveWorkspaceId(null);
              activeWorkspaceIdRef.current = null;
            }
          })();
        }}
        onClearAll={() => {
          void (async () => {
            await clearAllWorkspaces();
            setRecentWorkspaces([]);
            setActiveWorkspaceId(null);
            activeWorkspaceIdRef.current = null;
          })();
        }}
        onShare={(snap) => {
          setRecentModalOpen(false);
          setShareModalSnapshot(snap);
        }}
        onExport={(snap) => exportWorkspaceSnapshotFile(snap)}
        onImportFile={async (file) => {
          const imported = await parseWorkspaceSnapshotFile(file);
          await saveWorkspaceSnapshot(imported);
          const list = await listRecentWorkspaces();
          setRecentWorkspaces(list);
          setRecentModalOpen(false);
          restoreWorkspaceSnapshot(imported, { historyMode: "push" });
        }}
      />

      {/* Accountless Zero-Knowledge Encrypted Share Modal */}
      <ShareSnapshotModal
        open={Boolean(shareModalSnapshot)}
        lang={lang}
        snapshot={shareModalSnapshot}
        onClose={() => setShareModalSnapshot(null)}
        onFallbackExportFile={(snap) => exportWorkspaceSnapshotFile(snap)}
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
        onClose={() => {
          setBackendModalOpen(false);
          setYtKeyRevision((v) => v + 1);
        }}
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
