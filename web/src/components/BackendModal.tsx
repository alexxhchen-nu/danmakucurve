import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  RefreshCw,
  Server,
  Sparkles,
  X,
} from "lucide-react";
import type { BackendType, HealthResponse, Lang } from "../types";
import { fetchExternalModels, fetchHealth } from "../apiClient";
import { fetchModelsDirectFromBrowser } from "../utils/browserDirectAi";

export type ConfigTab = "apikey" | "gpu" | "service";

interface BackendModalProps {
  open: boolean;
  initialTab?: ConfigTab;
  lang: Lang;
  currentBase: string;
  currentHealth: HealthResponse | null;
  backend: BackendType;
  modelName: string;
  availableServerModels: string[];
  extApiBaseUrl: string;
  extApiKey: string;
  extModelName: string;
  onClose: () => void;
  onApplyService: (
    newBase: string,
    health: HealthResponse | null,
    nextBackend?: BackendType,
    nextServerModel?: string
  ) => void;
  onApplyOpenAi: (cfg: {
    baseUrl: string;
    apiKey: string;
    model: string;
    modeLabel: "apikey" | "gpu";
  }) => void;
  onResetToBuiltIn: () => void;
}

interface ApiProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  keyPortalUrl?: string;
}

const API_KEY_PROVIDERS: ApiProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    keyPortalUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    keyPortalUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    keyPortalUrl: "https://cloud.siliconflow.cn/account/ak",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "qwen/qwen-2.5-7b-instruct",
    keyPortalUrl: "https://openrouter.ai/keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    keyPortalUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "custom",
    name: "自定义接口",
    baseUrl: "",
    defaultModel: "",
  },
];

interface GpuProviderPreset {
  id: string;
  name: string;
  placeholderUrl: string;
  defaultUrl: string;
  defaultModel: string;
  isNativeServer?: boolean;
  portalUrl?: string;
  hintZh: string;
  hintEn: string;
}

const GPU_PROVIDERS: GpuProviderPreset[] = [
  {
    id: "modal",
    name: "Modal 云端显卡",
    placeholderUrl: "https://你的工作区--danmakucurve-api-danmakuapiservice-serve.modal.run",
    defaultUrl: "",
    defaultModel: "Qwen/Qwen2.5-1.5B-Instruct",
    isNativeServer: true,
    portalUrl: "https://modal.com/apps",
    hintZh: "粘贴你的 modal.run 地址，按秒挂载显卡，闲置自动归零不扣费",
    hintEn: "Paste your modal.run URL. Attaches GPU per request and scales to $0 when idle.",
  },
  {
    id: "runpod",
    name: "RunPod Serverless",
    placeholderUrl: "https://api.runpod.ai/v2/你的端点ID/openai/v1",
    defaultUrl: "",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://www.runpod.io/console/serverless",
    hintZh: "粘贴 RunPod vLLM 无服务器端点的 /openai/v1 地址与访问密钥",
    hintEn: "Paste your RunPod vLLM Serverless /openai/v1 URL and API key.",
  },
  {
    id: "together",
    name: "Together GPU",
    placeholderUrl: "https://api.together.xyz/v1",
    defaultUrl: "https://api.together.xyz/v1",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct-Turbo",
    portalUrl: "https://api.together.ai/settings/api-keys",
    hintZh: "免自建运维，填入 Together 密钥即可按量调用高速开源显卡模型",
    hintEn: "Paste your Together API key to run open-weight GPU models on demand.",
  },
  {
    id: "groq",
    name: "Groq 极速卡",
    placeholderUrl: "https://api.groq.com/openai/v1",
    defaultUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    portalUrl: "https://console.groq.com/keys",
    hintZh: "超低延迟推理卡，填入 Groq 密钥即可秒级完成数百条弹幕归类",
    hintEn: "Ultra-low latency inference; paste your Groq API key.",
  },
];

const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/alexxhchen-nu/danmakucurve/blob/main/DanmakuCurve.ipynb";
const MODAL_CPU_CMD = "pip install modal && modal setup && modal deploy modal_app.py";
const MODAL_GPU_CMD = "MODAL_GPU=T4 modal deploy modal_app.py";

export function BackendModal({
  open,
  initialTab = "apikey",
  lang,
  currentBase,
  currentHealth,
  backend,
  modelName,
  availableServerModels,
  extApiBaseUrl,
  extApiKey,
  extModelName,
  onClose,
  onApplyService,
  onApplyOpenAi,
  onResetToBuiltIn,
}: BackendModalProps) {
  const isZh = lang === "zh";
  const [activeTab, setActiveTab] = useState<ConfigTab>(initialTab);

  // Tab 1: API Key state
  const matchedProvider =
    API_KEY_PROVIDERS.find((p) => p.baseUrl && p.baseUrl === extApiBaseUrl) ||
    API_KEY_PROVIDERS[0];
  const [selectedProviderId, setSelectedProviderId] = useState<string>(matchedProvider.id);
  const [keyBaseUrl, setKeyBaseUrl] = useState<string>(
    extApiBaseUrl || API_KEY_PROVIDERS[0].baseUrl
  );
  const [keySecret, setKeySecret] = useState<string>(extApiKey);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [keyModel, setKeyModel] = useState<string>(
    extModelName || API_KEY_PROVIDERS[0].defaultModel
  );
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState<boolean>(false);

  // Tab 2: Serverless GPU state
  const [gpuPresetId, setGpuPresetId] = useState<string>("modal");
  const [gpuUrl, setGpuUrl] = useState<string>(
    currentBase.includes("modal.run") ? currentBase : ""
  );
  const [gpuKey, setGpuKey] = useState<string>(extApiKey);
  const [gpuModel, setGpuModel] = useState<string>("Qwen/Qwen2.5-7B-Instruct");
  const [showGpuDeployHelp, setShowGpuDeployHelp] = useState<boolean>(false);

  // Tab 3: Service backend state
  const [serviceUrl, setServiceUrl] = useState<string>(currentBase);
  const [serviceBackendChoice, setServiceBackendChoice] = useState<BackendType>(
    backend === "openai" ? "semantic" : backend
  );
  const [serviceServerModel, setServiceServerModel] = useState<string>(modelName);
  const [showServiceDeployHelp, setShowServiceDeployHelp] = useState<boolean>(false);

  // Shared feedback
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setServiceUrl(currentBase);
      setKeySecret(extApiKey);
      setKeyBaseUrl(extApiBaseUrl || API_KEY_PROVIDERS[0].baseUrl);
      setKeyModel(extModelName || API_KEY_PROVIDERS[0].defaultModel);
      const found = API_KEY_PROVIDERS.find((p) => p.baseUrl && p.baseUrl === extApiBaseUrl);
      setSelectedProviderId(found ? found.id : extApiBaseUrl ? "custom" : "deepseek");
      if (currentBase.includes("modal.run") || currentBase.includes("trycloudflare.com")) {
        setGpuUrl(currentBase);
      }
      setStatusMsg(null);
      setErrorMsg(null);
      setRendered(true);
      setPhase("opening");
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => setPhase("open"));
      });
      return () => cancelAnimationFrame(id);
    } else if (rendered) {
      setPhase("closing");
      const timer = window.setTimeout(() => setRendered(false), 170);
      return () => window.clearTimeout(timer);
    }
  }, [open, initialTab, currentBase, extApiBaseUrl, extApiKey, extModelName, rendered]);

  if (!rendered) return null;

  const copyCmd = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const activeApiProvider =
    API_KEY_PROVIDERS.find((p) => p.id === selectedProviderId) || API_KEY_PROVIDERS[0];
  const activeGpuPreset =
    GPU_PROVIDERS.find((p) => p.id === gpuPresetId) || GPU_PROVIDERS[0];

  const handleFetchModelsForKeyTab = async () => {
    const cleanUrl = keyBaseUrl.trim();
    if (!cleanUrl) {
      setErrorMsg(isZh ? "请先填写接口地址" : "Enter an API URL first");
      return;
    }
    if (!keySecret.trim() && !currentHealth?.server_api_key) {
      setErrorMsg(isZh ? "请先粘贴密钥再拉取模型列表" : "Paste your API key first");
      return;
    }
    setLoadingModels(true);
    setErrorMsg(null);
    try {
      const list = currentHealth
        ? await fetchExternalModels(currentBase, cleanUrl, keySecret)
        : await fetchModelsDirectFromBrowser(cleanUrl, keySecret);
      setFetchedModels(list);
      if (list.length > 0 && !list.includes(keyModel)) {
        setKeyModel(list[0]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveApiKey = async () => {
    const cleanUrl = keyBaseUrl.trim().replace(/\/+$/, "");
    const cleanKey = keySecret.trim();
    const cleanModel = keyModel.trim();
    if (!cleanUrl) {
      setErrorMsg(isZh ? "请选择服务商或填写接口地址" : "Select a provider or enter URL");
      return;
    }
    if (!cleanKey && !currentHealth?.server_api_key) {
      setErrorMsg(isZh ? "请粘贴你的 API 密钥" : "Please paste your API key");
      return;
    }
    if (!cleanModel) {
      setErrorMsg(isZh ? "请填写模型名称" : "Please enter a model name");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      // Lightweight non-blocking verification via /models if supported
      try {
        if (currentHealth) {
          await fetchExternalModels(currentBase, cleanUrl, cleanKey);
        } else {
          await fetchModelsDirectFromBrowser(cleanUrl, cleanKey);
        }
      } catch (probeErr) {
        const msg = probeErr instanceof Error ? probeErr.message : String(probeErr);
        if (msg.includes("401") || msg.includes("403")) {
          throw new Error(isZh ? "密钥验证未通过（401/403），请检查是否复制完整" : "Invalid API key (401/403)");
        }
        // Some providers omit GET /models; allow saving if not an auth failure
      }
      setStatusMsg(
        isZh
          ? `已启用 ${activeApiProvider.name} · ${cleanModel}`
          : `Enabled ${activeApiProvider.name} · ${cleanModel}`
      );
      window.setTimeout(() => {
        onApplyOpenAi({
          baseUrl: cleanUrl,
          apiKey: cleanKey,
          model: cleanModel,
          modeLabel: "apikey",
        });
      }, 280);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnectServerlessGpu = async () => {
    const target = gpuUrl.trim().replace(/\/+$/, "");
    if (!target) {
      setErrorMsg(isZh ? "请填写云端显卡服务网址" : "Please enter the Serverless GPU URL");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      // 1. First probe whether this is a DanmakuCurve Modal / Colab FastAPI GPU server
      if (!target.endsWith("/v1")) {
        try {
          const { data, latencyMs } = await fetchHealth(target);
          const preferred: BackendType = data.backends.includes("vllm")
            ? "vllm"
            : data.backends.includes("hf")
            ? "hf"
            : data.backends.includes("semantic")
            ? "semantic"
            : "rule";
          setStatusMsg(
            isZh
              ? `已连上云端服务（${latencyMs} ms${data.gpu_available ? " · GPU 已就绪" : ""}）`
              : `Connected (${latencyMs} ms${data.gpu_available ? " · GPU active" : ""})`
          );
          window.setTimeout(() => {
            onApplyService(target, data, preferred, serviceServerModel);
          }, 300);
          return;
        } catch {
          // Not a DanmakuCurve FastAPI root; treat as OpenAI-compatible GPU /v1 endpoint
        }
      }

      // 2. Connect as OpenAI-compatible Serverless GPU endpoint (RunPod / Together / Groq / Modal vLLM)
      const normalizedV1 = target.endsWith("/v1") ? target : `${target}/v1`;
      if (
        (gpuPresetId === "together" || gpuPresetId === "groq" || gpuPresetId === "runpod") &&
        !gpuKey.trim()
      ) {
        throw new Error(
          isZh ? "请粘贴该显卡平台的访问密钥（API Key）" : "Please paste your GPU endpoint API key"
        );
      }
      setStatusMsg(
        isZh
          ? `已启用无服务器显卡 · ${gpuModel.trim() || activeGpuPreset.defaultModel}`
          : `Enabled Serverless GPU · ${gpuModel.trim() || activeGpuPreset.defaultModel}`
      );
      window.setTimeout(() => {
        onApplyOpenAi({
          baseUrl: normalizedV1,
          apiKey: gpuKey.trim(),
          model: gpuModel.trim() || activeGpuPreset.defaultModel,
          modeLabel: "gpu",
        });
      }, 280);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnectService = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? serviceUrl).trim().replace(/\/+$/, "");
    if (overrideUrl !== undefined) setServiceUrl(target);
    if (!target) {
      onApplyService("", null, "rule");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data, latencyMs } = await fetchHealth(target);
      const nextBackend: BackendType = data.backends.includes(serviceBackendChoice)
        ? serviceBackendChoice
        : data.backends.includes("semantic")
        ? "semantic"
        : "rule";
      setStatusMsg(
        isZh
          ? `已连接 · ${latencyMs} ms · 支持 ${data.backends.join(", ")}`
          : `Connected · ${latencyMs} ms · ${data.backends.join(", ")}`
      );
      window.setTimeout(() => {
        onApplyService(target, data, nextBackend, serviceServerModel);
      }, 300);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
            {isZh ? "配置 AI 密钥与云端算力" : "Configure AI Key & Cloud Compute"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Visual Segmented Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setActiveTab("apikey");
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className={`pressable flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg cursor-pointer ${
              activeTab === "apikey"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>{isZh ? "AI 密钥" : "API Key"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("gpu");
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className={`pressable flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg cursor-pointer ${
              activeTab === "gpu"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>{isZh ? "无服务器显卡" : "Serverless GPU"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("service");
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className={`pressable flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg cursor-pointer ${
              activeTab === "service"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Server className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>{isZh ? "B 站与后端" : "Service URL"}</span>
          </button>
        </div>

        {/* Status / Error Banner */}
        {statusMsg && (
          <div className="animate-chip-pop rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="animate-chip-pop rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* ================= TAB 1: API KEY ================= */}
        {activeTab === "apikey" && (
          <div className="space-y-3.5">
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isZh
                ? "选一家平台并粘贴密钥即可直接做动态话题归纳与情绪识别。无需搭建服务器，密钥只留在当前网页内存里，关闭即清空。"
                : "Pick a provider and paste your API key for instant topic discovery and scoring. Keys stay in browser memory only."}
            </p>

            {/* 1-Click Provider Pills */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  {isZh ? "选择模型平台" : "Provider"}
                </label>
                {activeApiProvider.keyPortalUrl && (
                  <a
                    href={activeApiProvider.keyPortalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline"
                  >
                    <span>
                      {isZh ? `去 ${activeApiProvider.name} 获取密钥` : `Get ${activeApiProvider.name} key`}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {API_KEY_PROVIDERS.map((p) => {
                  const active = selectedProviderId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProviderId(p.id);
                        if (p.baseUrl) setKeyBaseUrl(p.baseUrl);
                        if (p.defaultModel) setKeyModel(p.defaultModel);
                        setFetchedModels([]);
                      }}
                      className={`pressable text-xs px-3 py-1.5 rounded-lg border cursor-pointer ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {p.id === "custom" && !isZh ? "Custom" : p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Only show raw URL when "Custom" is selected */}
            {selectedProviderId === "custom" && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-primary)]">
                  {isZh ? "接口地址（兼容 OpenAI /v1）" : "API Base URL (/v1)"}
                </label>
                <input
                  type="text"
                  value={keyBaseUrl}
                  onChange={(e) => setKeyBaseUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            )}

            {/* Key Input with Eye Toggle */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                {isZh ? "API 密钥" : "API Key"}
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  value={keySecret}
                  onChange={(e) => setKeySecret(e.target.value)}
                  placeholder={
                    currentHealth?.server_api_key
                      ? isZh
                        ? "云端已预置默认密钥，留空即可直接启用"
                        : "Server default key active (leave blank or override)"
                      : isZh
                      ? "粘贴 sk-... 或平台密钥"
                      : "Paste sk-... key"
                  }
                  className="w-full pl-3 pr-9 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Toggle visibility"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Model Picker */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  {isZh ? "使用模型" : "Model"}
                </label>
                <button
                  type="button"
                  disabled={loadingModels}
                  onClick={() => void handleFetchModelsForKeyTab()}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingModels ? "animate-spin" : ""}`} />
                  <span>
                    {isZh
                      ? fetchedModels.length > 0
                        ? `已拉取 ${fetchedModels.length} 个模型`
                        : "拉取可用模型列表"
                      : "Fetch available models"}
                  </span>
                </button>
              </div>
              {fetchedModels.length > 0 ? (
                <select
                  value={keyModel}
                  onChange={(e) => setKeyModel(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                >
                  {!fetchedModels.includes(keyModel) && keyModel && (
                    <option value={keyModel}>{keyModel}</option>
                  )}
                  {fetchedModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={keyModel}
                  onChange={(e) => setKeyModel(e.target.value)}
                  placeholder="deepseek-chat"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                />
              )}
            </div>

            {/* Save CTA */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveApiKey()}
                className="pressable flex-1 py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? "..."
                  : isZh
                  ? "验证并启用 AI 密钥"
                  : "Verify & Enable API Key"}
              </button>
              {backend === "openai" && (
                <button
                  type="button"
                  onClick={onResetToBuiltIn}
                  className="pressable py-2.5 px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {isZh ? "停用密钥" : "Disable"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: SERVERLESS GPU ================= */}
        {activeTab === "gpu" && (
          <div className="space-y-3.5">
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isZh
                ? "连接按秒计费的无服务器显卡，处理数千条弹幕更快且闲置零费用。选好平台后粘贴地址或密钥即可。"
                : "Connect on-demand Serverless GPU endpoints that bill per second and cost $0 when idle."}
            </p>

            {/* GPU Platform Chips */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  {isZh ? "选择无服务器显卡平台" : "Serverless GPU Platform"}
                </label>
                {activeGpuPreset.portalUrl && (
                  <a
                    href={activeGpuPreset.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline"
                  >
                    <span>{isZh ? "打开控制台" : "Open Console"}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {GPU_PROVIDERS.map((g) => {
                  const active = gpuPresetId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setGpuPresetId(g.id);
                        if (g.defaultUrl) setGpuUrl(g.defaultUrl);
                        else if (
                          gpuUrl === "https://api.together.xyz/v1" ||
                          gpuUrl === "https://api.groq.com/openai/v1"
                        ) {
                          setGpuUrl("");
                        }
                        setGpuModel(g.defaultModel);
                      }}
                      className={`pressable text-left px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {g.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isZh ? activeGpuPreset.hintZh : activeGpuPreset.hintEn}
              </p>
            </div>

            {/* Endpoint URL */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                {isZh ? "显卡服务网址" : "GPU Endpoint URL"}
              </label>
              <input
                type="text"
                value={gpuUrl}
                onChange={(e) => setGpuUrl(e.target.value)}
                placeholder={activeGpuPreset.placeholderUrl}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>

            {/* GPU API Key / Token (only required for commercial GPU endpoints) */}
            {!activeGpuPreset.isNativeServer && (
              <>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">
                    {isZh ? "平台访问密钥" : "Endpoint API Key"}
                  </label>
                  <input
                    type="password"
                    autoComplete="off"
                    value={gpuKey}
                    onChange={(e) => setGpuKey(e.target.value)}
                    placeholder={isZh ? "粘贴平台 API Key" : "Paste GPU API key"}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-primary)]">
                    {isZh ? "显卡模型名称" : "GPU Model Name"}
                  </label>
                  <input
                    type="text"
                    value={gpuModel}
                    onChange={(e) => setGpuModel(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  />
                </div>
              </>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnectServerlessGpu()}
              className="pressable w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? "..." : isZh ? "连接并启用无服务器显卡" : "Connect & Enable Serverless GPU"}
            </button>

            {/* Non-intimidating collapsible helper for free Colab GPU or 1-line Modal GPU deploy */}
            <div className="pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setShowGpuDeployHelp((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer py-1"
              >
                <span>
                  {isZh
                    ? "还没有显卡地址？点此免费启动 Colab T4 显卡或一键部署 Modal"
                    : "Need a free GPU URL? Launch Colab T4 or 1-line Modal GPU"}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showGpuDeployHelp ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showGpuDeployHelp && (
                <div className="space-y-2 pt-2">
                  <a
                    href={COLAB_NOTEBOOK_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="pressable w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs text-[var(--text-primary)]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      <span>
                        {isZh
                          ? "免安装打开 Google Colab 免费显卡（点第 5 格复制地址）"
                          : "Open Free Google Colab T4 GPU (run Cell 5)"}
                      </span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  </a>
                  <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px]">
                    <code className="flex-1 truncate font-mono-num text-[var(--text-secondary)]">
                      {MODAL_GPU_CMD}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyCmd("modal-gpu", MODAL_GPU_CMD)}
                      className="pressable shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] cursor-pointer"
                    >
                      {copiedId === "modal-gpu" ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{isZh ? "复制" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 3: SERVICE BACKEND ================= */}
        {activeTab === "service" && (
          <div className="space-y-3.5">
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isZh
                ? "用于直接粘贴 B 站视频链接抓取弹幕，并免费运行内置中英双语句向量引擎（无需大模型密钥）。"
                : "Connect a DanmakuCurve backend to fetch live Bilibili URLs and run built-in bilingual semantic clustering for free."}
            </p>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                {isZh ? "后端服务网址" : "Service URL"}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={serviceUrl}
                  onChange={(e) => setServiceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !busy) {
                      e.preventDefault();
                      void handleConnectService();
                    }
                  }}
                  placeholder="https://xxx.modal.run  /  http://127.0.0.1:8765"
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConnectService()}
                  className="pressable shrink-0 px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busy ? "..." : isZh ? "测试并连接" : "Connect"}
                </button>
              </div>

              {/* 1-Click Quick Shortcuts */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleConnectService("http://127.0.0.1:8765")}
                  className="pressable inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <Laptop className="w-3 h-3" />
                  <span>{isZh ? "一键连本机 (8765)" : "Local :8765"}</span>
                </button>
                <a
                  href={COLAB_NOTEBOOK_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="pressable inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{isZh ? "启动免费 Colab 服务" : "Free Colab"}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
                {currentHealth && (
                  <button
                    type="button"
                    onClick={() => onApplyService("", null, "rule")}
                    className="pressable inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                  >
                    <span>{isZh ? "断开服务" : "Disconnect"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* When connected, let user pick server's built-in engine cleanly */}
            {currentHealth && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3 space-y-2">
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  {isZh ? "服务端默认识别方式" : "Server Scoring Engine"}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {currentHealth.backends.includes("semantic") && (
                    <button
                      type="button"
                      onClick={() => {
                        setServiceBackendChoice("semantic");
                        onApplyService(currentBase, currentHealth, "semantic", serviceServerModel);
                      }}
                      className={`pressable text-left px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                        backend === "semantic"
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                          : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {isZh ? "双语句向量（推荐）" : "Semantic Embeddings"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setServiceBackendChoice("rule");
                      onApplyService(currentBase, currentHealth, "rule", serviceServerModel);
                    }}
                    className={`pressable text-left px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                      backend === "rule"
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {isZh ? "极速词表匹配" : "Fast Lexicon"}
                  </button>
                  {(currentHealth.backends.includes("hf") ||
                    currentHealth.backends.includes("vllm")) && (
                    <button
                      type="button"
                      onClick={() => {
                        const gpuB: BackendType = currentHealth.backends.includes("vllm")
                          ? "vllm"
                          : "hf";
                        setServiceBackendChoice(gpuB);
                        onApplyService(currentBase, currentHealth, gpuB, serviceServerModel);
                      }}
                      className={`pressable col-span-2 text-left px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                        backend === "hf" || backend === "vllm"
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                          : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {isZh ? "云端显卡开源大模型（Qwen2.5）" : "Server GPU Model (Qwen2.5)"}
                    </button>
                  )}
                </div>
                {(backend === "hf" || backend === "vllm") && availableServerModels.length > 0 && (
                  <select
                    value={serviceServerModel}
                    onChange={(e) => {
                      setServiceServerModel(e.target.value);
                      onApplyService(currentBase, currentHealth, backend, e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                  >
                    {availableServerModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Collapsible self-hosting Modal helper */}
            <div className="pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setShowServiceDeployHelp((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer py-1"
              >
                <span>
                  {isZh
                    ? "站长自建长期在线的 Modal 后端（一键命令）"
                    : "Self-host permanent Modal backend (1-line command)"}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showServiceDeployHelp ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showServiceDeployHelp && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px]">
                    <code className="flex-1 truncate font-mono-num text-[var(--text-secondary)]">
                      {MODAL_CPU_CMD}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyCmd("modal-cpu", MODAL_CPU_CMD)}
                      className="pressable shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] cursor-pointer"
                    >
                      {copiedId === "modal-cpu" ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{isZh ? "复制" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
