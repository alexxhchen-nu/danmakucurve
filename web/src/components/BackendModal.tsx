import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Laptop,
  PlugZap,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import type { BackendType, HealthResponse, Lang } from "../types";
import {
  DEFAULT_PUBLIC_API_BASE,
  fetchExternalModels,
  fetchHealth,
  getSessionServiceAuthKey,
  getSessionYoutubeApiKey,
  normalizeModalBearerKey,
  setSessionServiceAuthKey,
  setSessionYoutubeApiKey,
} from "../apiClient";
import {
  fetchModelsDirectFromBrowser,
  inferFromApiKey,
  type ApiProtocol,
  type AuthHeaderStyle,
} from "../utils/browserDirectAi";

export type ConfigTab = "universal" | "apikey" | "gpu" | "service";

type ModalSection = "cloud" | "gpu" | "local" | "server";

export interface UniversalAiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  protocol: ApiProtocol;
  authHeader: AuthHeaderStyle;
  customHeaders: string;
}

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
  extProtocol: ApiProtocol;
  extAuthHeader: AuthHeaderStyle;
  extCustomHeaders: string;
  onClose: () => void;
  onApplyService: (
    newBase: string,
    health: HealthResponse | null,
    nextBackend?: BackendType,
    nextServerModel?: string
  ) => void;
  onApplyUniversalAi: (cfg: UniversalAiSettings) => void;
  onResetToBuiltIn: () => void;
}

interface QuickPreset {
  id: string;
  group: "cloud" | "gpu" | "local";
  labelZh: string;
  labelEn: string;
  url: string;
  model: string;
  protocol?: ApiProtocol;
  authHeader?: AuthHeaderStyle;
  keyOptional?: boolean;
  portalUrl?: string;
}

const UNIVERSAL_PRESETS: QuickPreset[] = [
  {
    id: "deepseek",
    group: "cloud",
    labelZh: "DeepSeek",
    labelEn: "DeepSeek",
    url: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    portalUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "gemini",
    group: "cloud",
    labelZh: "Gemini",
    labelEn: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    portalUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "claude",
    group: "cloud",
    labelZh: "Claude",
    labelEn: "Claude",
    url: "https://api.anthropic.com/v1",
    model: "claude-3-5-haiku-latest",
    protocol: "anthropic",
    authHeader: "x-api-key",
    portalUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "openai",
    group: "cloud",
    labelZh: "OpenAI",
    labelEn: "OpenAI",
    url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    portalUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    group: "cloud",
    labelZh: "OpenRouter",
    labelEn: "OpenRouter",
    url: "https://openrouter.ai/api/v1",
    model: "qwen/qwen-2.5-7b-instruct",
    portalUrl: "https://openrouter.ai/keys",
  },
  {
    id: "siliconflow",
    group: "cloud",
    labelZh: "硅基流动",
    labelEn: "SiliconFlow",
    url: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://cloud.siliconflow.cn/account/ak",
  },
  {
    id: "dashscope",
    group: "cloud",
    labelZh: "阿里百炼",
    labelEn: "DashScope",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    portalUrl: "https://bailian.console.aliyun.com/?apiKey=1",
  },
  {
    id: "volcengine",
    group: "cloud",
    labelZh: "火山豆包",
    labelEn: "Volcengine",
    url: "https://ark.cn-beijing.volces.com/api/v3",
    model: "doubao-1-5-lite-32k-250115",
    portalUrl: "https://console.volcengine.com/ark",
  },
  {
    id: "zhipu",
    group: "cloud",
    labelZh: "智谱 GLM",
    labelEn: "Zhipu GLM",
    url: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    portalUrl: "https://open.bigmodel.cn/usercenter/apikeys",
  },
  {
    id: "kimi",
    group: "cloud",
    labelZh: "Kimi",
    labelEn: "Moonshot",
    url: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    portalUrl: "https://platform.moonshot.cn/console/api-keys",
  },
  {
    id: "hf",
    group: "cloud",
    labelZh: "Hugging Face",
    labelEn: "Hugging Face",
    url: "https://router.huggingface.co/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://huggingface.co/settings/tokens",
  },
  {
    id: "groq",
    group: "cloud",
    labelZh: "Groq",
    labelEn: "Groq",
    url: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    portalUrl: "https://console.groq.com/keys",
  },
  {
    id: "together",
    group: "cloud",
    labelZh: "Together",
    labelEn: "Together",
    url: "https://api.together.xyz/v1",
    model: "Qwen/Qwen2.5-7B-Instruct-Turbo",
    portalUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "modal",
    group: "gpu",
    labelZh: "Modal",
    labelEn: "Modal",
    url: "",
    model: "Qwen/Qwen2.5-7B-Instruct",
    keyOptional: true,
    portalUrl: "https://modal.com/settings/proxy-auth-tokens",
  },
  {
    id: "runpod",
    group: "gpu",
    labelZh: "RunPod",
    labelEn: "RunPod",
    url: "",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://www.runpod.io/console/serverless",
  },
  {
    id: "ollama",
    group: "local",
    labelZh: "本机 Ollama",
    labelEn: "Local Ollama",
    url: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
    keyOptional: true,
  },
  {
    id: "lmstudio",
    group: "local",
    labelZh: "LM Studio",
    labelEn: "LM Studio",
    url: "http://127.0.0.1:1234/v1",
    model: "local-model",
    keyOptional: true,
  },
  {
    id: "custom",
    group: "local",
    labelZh: "任意自定义",
    labelEn: "Any Custom",
    url: "",
    model: "",
    keyOptional: true,
  },
];

const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/alexxhchen-nu/danmakucurve/blob/main/DanmakuCurve.ipynb";
const MODAL_DEPLOY_CMD = "MODAL_GPU=T4 modal deploy modal_app.py";
const LOCAL_API_CMD = 'uvx --from "danmakucurve[api,discover]" danmakucurve-api';
const DOCKER_RUN_CMD = "docker build -t danmakucurve . && docker run -p 8000:8000 danmakucurve";

function formatServerError(err: unknown, target: string, isZh: boolean): string {
  const raw = err instanceof Error ? err.message : String(err);
  const isNetworkErr =
    /failed to fetch|load failed|networkerror|aborterror|timed out/i.test(raw);
  if (!isNetworkErr) return raw;
  const isLocal =
    target.includes("127.0.0.1") || target.includes("localhost") || !target;
  if (isLocal) {
    return isZh
      ? "未检测到正在运行的本机后端（已探测 8000 / 8765 端口）。请先在终端运行下方启动命令；若已启动，请在浏览器地址栏允许访问本地网络。"
      : "No running local backend detected on ports 8000 / 8765. Start it with the command below, or allow local network access in your browser.";
  }
  return isZh
    ? "无法连接到该后端地址（服务未启动、地址错误或跨域被拦截），请确认链接可访问。"
    : "Could not reach this backend URL (server offline, invalid address, or blocked by CORS).";
}

export function BackendModal({
  open,
  initialTab,
  lang,
  currentBase,
  currentHealth,
  backend,
  modelName,
  availableServerModels,
  extApiBaseUrl,
  extApiKey,
  extModelName,
  extProtocol,
  extAuthHeader,
  extCustomHeaders,
  onClose,
  onApplyService,
  onApplyUniversalAi,
  onResetToBuiltIn,
}: BackendModalProps) {
  const isZh = lang === "zh";

  const [activeSection, setActiveSection] = useState<ModalSection>("cloud");
  const [presetId, setPresetId] = useState<string>("deepseek");
  const [endpointUrl, setEndpointUrl] = useState<string>(extApiBaseUrl);
  const [apiKey, setApiKey] = useState<string>(extApiKey);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [modelInput, setModelInput] = useState<string>(extModelName);
  const [protocol, setProtocol] = useState<ApiProtocol>(extProtocol);
  const [authHeader, setAuthHeader] = useState<AuthHeaderStyle>(extAuthHeader);
  const [customHeaders, setCustomHeaders] = useState<string>(extCustomHeaders);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [probingModels, setProbingModels] = useState<boolean>(false);

  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [serviceUrl, setServiceUrl] = useState<string>(currentBase);
  const [serviceKey, setServiceKey] = useState<string>(() => getSessionServiceAuthKey());
  const [ytApiKey, setYtApiKey] = useState<string>(() => getSessionYoutubeApiKey());
  const [showYtKey, setShowYtKey] = useState<boolean>(false);

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedLocal, setCopiedLocal] = useState<boolean>(false);
  const [copiedDocker, setCopiedDocker] = useState<boolean>(false);

  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

  useEffect(() => {
    if (open) {
      const activeUrl = backend === "openai" ? extApiBaseUrl : currentBase || extApiBaseUrl;
      const matched = UNIVERSAL_PRESETS.find((p) => p.url && p.url === activeUrl);
      const nextPresetId = matched ? matched.id : "custom";

      let nextSection: ModalSection = matched ? matched.group : "cloud";
      if (initialTab === "gpu") {
        nextSection = "gpu";
      } else if (initialTab === "service") {
        nextSection = "server";
      }

      setActiveSection(nextSection);
      setPresetId(nextPresetId);
      setEndpointUrl(activeUrl);
      setApiKey(extApiKey);
      setModelInput(extModelName);
      setProtocol(extProtocol);
      setAuthHeader(extAuthHeader);
      setCustomHeaders(extCustomHeaders);
      setAdvancedOpen(
        Boolean(extCustomHeaders.trim()) || extProtocol !== "auto" || extAuthHeader !== "auto"
      );
      setServiceUrl(currentBase);
      setYtApiKey(getSessionYoutubeApiKey());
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
  }, [
    open,
    initialTab,
    backend,
    currentBase,
    extApiBaseUrl,
    extApiKey,
    extModelName,
    extProtocol,
    extAuthHeader,
    extCustomHeaders,
    rendered,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!rendered) return null;

  const activePreset = UNIVERSAL_PRESETS.find((p) => p.id === presetId) || UNIVERSAL_PRESETS[0];
  const inferredKeyInfo = inferFromApiKey(apiKey);
  const groupPresets = UNIVERSAL_PRESETS.filter((p) => p.group === activeSection);
  const selectOptions =
    activeSection !== "server" && !groupPresets.some((p) => p.id === presetId)
      ? [...groupPresets, UNIVERSAL_PRESETS.find((p) => p.id === "custom")!]
      : groupPresets;

  const handleSelectPreset = (p: QuickPreset) => {
    setPresetId(p.id);
    setEndpointUrl(p.url);
    if (p.model) setModelInput(p.model);
    setProtocol(p.protocol || "auto");
    setAuthHeader(p.authHeader || "auto");
    setFetchedModels([]);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleSelectSection = (sec: ModalSection) => {
    setActiveSection(sec);
    setErrorMsg(null);
    setStatusMsg(null);
    if (sec !== "server") {
      const currentInGroup = UNIVERSAL_PRESETS.some(
        (p) => p.id === presetId && p.group === sec
      );
      if (!currentInGroup) {
        const first = UNIVERSAL_PRESETS.find((p) => p.group === sec);
        if (first) handleSelectPreset(first);
      }
    }
  };

  const handleProbeModels = async () => {
    const cleanUrl = endpointUrl.trim().replace(/\/+$/, "");
    const cleanKey = normalizeModalBearerKey(apiKey);
    if (!cleanUrl && !inferredKeyInfo) {
      setErrorMsg(
        isZh
          ? "请先填写服务网址，或粘贴可识别的模型密钥"
          : "Enter a URL or recognizable API key first"
      );
      return;
    }
    setProbingModels(true);
    setErrorMsg(null);
    try {
      if (cleanUrl && !cleanUrl.endsWith("/v1") && !cleanUrl.includes(".modal.direct")) {
        try {
          setSessionServiceAuthKey(apiKey);
          const { data } = await fetchHealth(cleanUrl);
          setStatusMsg(
            isZh
              ? `已识别为 DanmakuCurve 后端（支持 ${data.backends.join(", ")}），无需填模型名可直接连接`
              : `Detected DanmakuCurve server (${data.backends.join(", ")})`
          );
          return;
        } catch {
          // Proceed as model API
        }
      }
      const list = currentHealth
        ? await fetchExternalModels(
            currentBase,
            cleanUrl,
            cleanKey,
            protocol,
            authHeader,
            customHeaders
          )
        : await fetchModelsDirectFromBrowser(cleanUrl, cleanKey, {
            protocol,
            authHeader,
            customHeaders,
          });
      setFetchedModels(list);
      if (list.length > 0 && (!modelInput.trim() || !list.includes(modelInput))) {
        setModelInput(list[0]);
      }
      setStatusMsg(
        isZh ? `探测成功，共发现 ${list.length} 个可用模型` : `Found ${list.length} models`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingModels(false);
    }
  };

  const handleAutoConnectAndSave = async () => {
    const cleanUrl = endpointUrl.trim().replace(/\/+$/, "");
    const rawKey = apiKey.trim();

    if (/^ak-[A-Za-z0-9_-]+/.test(rawKey)) {
      setErrorMsg(
        isZh
          ? "检测到 ak- 开头的 Modal 部署令牌。网页调用请在 Modal Proxy Auth Tokens 创建 wk- 与 ws- 密钥；ak- 仅用于命令行部署。"
          : "Detected an ak- CLI deploy token. Create a wk- + ws- Proxy Auth Token for endpoint calls."
      );
      return;
    }

    if (!cleanUrl && !inferredKeyInfo) {
      setErrorMsg(
        isZh
          ? "请粘贴任意服务网址，或粘贴可自动识别的 API 密钥"
          : "Paste any endpoint URL or an identifiable API key"
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (
        cleanUrl &&
        !cleanUrl.endsWith("/v1") &&
        !cleanUrl.endsWith("/chat/completions") &&
        !cleanUrl.endsWith("/messages") &&
        !cleanUrl.includes(".modal.direct") &&
        !cleanUrl.includes(":11434") &&
        !cleanUrl.includes(":1234")
      ) {
        try {
          setSessionServiceAuthKey(rawKey);
          const { data, latencyMs } = await fetchHealth(cleanUrl);
          const preferred: BackendType = data.backends.includes("vllm")
            ? "vllm"
            : data.backends.includes("hf")
            ? "hf"
            : data.backends.includes("semantic")
            ? "semantic"
            : "rule";
          setStatusMsg(
            isZh
              ? `已连上计算后端（${latencyMs} ms · 支持 ${data.backends.join(", ")}）`
              : `Connected server (${latencyMs} ms · ${data.backends.join(", ")})`
          );
          window.setTimeout(() => {
            onApplyService(cleanUrl, data, preferred, modelName);
          }, 260);
          return;
        } catch {
          // Not a DanmakuCurve backend; continue as Universal Model / GPU API!
        }
      }

      const resolvedUrl = cleanUrl || inferredKeyInfo?.baseUrl || "";
      const normalizedKey = normalizeModalBearerKey(rawKey);
      const isLocal =
        resolvedUrl.includes("127.0.0.1") || resolvedUrl.includes("localhost");

      if (!normalizedKey && !isLocal && !customHeaders.trim() && !currentHealth?.server_api_key) {
        throw new Error(
          isZh
            ? "远程接口请填写访问密钥（或开启自定义请求头；本机 Ollama / LM Studio 可留空）"
            : "API key or custom header required for remote endpoints (optional for localhost)"
        );
      }

      let finalModel = modelInput.trim() || inferredKeyInfo?.defaultModel || "";
      try {
        const models = currentHealth
          ? await fetchExternalModels(
              currentBase,
              resolvedUrl,
              normalizedKey,
              protocol,
              authHeader,
              customHeaders
            )
          : await fetchModelsDirectFromBrowser(resolvedUrl, normalizedKey, {
              protocol,
              authHeader,
              customHeaders,
            });
        if (!finalModel && models.length > 0) {
          finalModel = models[0];
          setModelInput(finalModel);
        }
      } catch (probeErr) {
        const msg = probeErr instanceof Error ? probeErr.message : String(probeErr);
        if (msg.includes("401") || msg.includes("403")) {
          throw new Error(
            isZh ? "鉴权失败（401/403），请检查密钥或高级请求头设置" : "Authentication failed (401/403)"
          );
        }
      }

      if (!finalModel) {
        finalModel = protocol === "anthropic" ? "claude-3-5-haiku-latest" : "gpt-4o-mini";
      }

      setStatusMsg(isZh ? `已启用 · ${finalModel}` : `Enabled · ${finalModel}`);
      window.setTimeout(() => {
        onApplyUniversalAi({
          baseUrl: resolvedUrl,
          apiKey: normalizedKey,
          model: finalModel,
          protocol,
          authHeader,
          customHeaders,
        });
      }, 250);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConnectBiliServerOnly = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? serviceUrl).trim().replace(/\/+$/, "");
    if (overrideUrl !== undefined) setServiceUrl(target);
    if (!target) {
      setSessionServiceAuthKey("");
      onApplyService("", null, backend === "openai" ? "openai" : "rule");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      setSessionServiceAuthKey(serviceKey);
      const { data, latencyMs } = await fetchHealth(target);
      setStatusMsg(
        isZh ? `B 站抓取后端已连接（${latencyMs} ms）` : `Backend connected (${latencyMs} ms)`
      );
      onApplyService(
        target,
        data,
        backend === "openai"
          ? "openai"
          : data.backends.includes("semantic")
          ? "semantic"
          : "rule",
        modelName
      );
    } catch (err) {
      setErrorMsg(formatServerError(err, target, isZh));
    } finally {
      setBusy(false);
    }
  };

  const handleAutoDetectLocalServer = async () => {
    const candidates = [
      "http://127.0.0.1:8000",
      "http://127.0.0.1:8765",
      "http://127.0.0.1:8766",
    ];
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setSessionServiceAuthKey(serviceKey);
    let lastErr: unknown = null;
    for (const candidate of candidates) {
      try {
        const { data, latencyMs } = await fetchHealth(candidate);
        setServiceUrl(candidate);
        setStatusMsg(
          isZh
            ? `已连上本机后端 ${candidate}（${latencyMs} ms）`
            : `Connected ${candidate} (${latencyMs} ms)`
        );
        onApplyService(
          candidate,
          data,
          backend === "openai"
            ? "openai"
            : data.backends.includes("semantic")
            ? "semantic"
            : "rule",
          modelName
        );
        setBusy(false);
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    setServiceUrl("http://127.0.0.1:8000");
    setErrorMsg(formatServerError(lastErr, "http://127.0.0.1:8000", isZh));
    setBusy(false);
  };

  const navItems: Array<{
    id: ModalSection;
    labelZh: string;
    labelEn: string;
    count: number;
    icon: typeof Globe;
  }> = [
    { id: "cloud", labelZh: "云端模型 API", labelEn: "Cloud APIs", count: 13, icon: Globe },
    { id: "gpu", labelZh: "无服务器显卡", labelEn: "Serverless GPU", count: 2, icon: Cpu },
    { id: "local", labelZh: "本机与自定义", labelEn: "Local & Custom", count: 3, icon: Terminal },
    { id: "server", labelZh: "数据与计算后端", labelEn: "Video & Server", count: 2, icon: Server },
  ];

  const activeNav = navItems.find((item) => item.id === activeSection) || navItems[0];

  return (
    <div
      data-state={phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backend-modal-title"
    >
      <div
        data-state={phase}
        className="modal-panel w-full max-w-[760px] max-h-[90vh] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col sm:grid sm:grid-cols-[204px_minmax(0,1fr)]"
      >
        {/* Left Category Navigation Rail */}
        <aside
          data-testid="modal-nav-rail"
          className="bg-[var(--bg-subtle)] border-b sm:border-b-0 sm:border-r border-[var(--border-hairline)] p-3 sm:p-4 flex flex-col justify-between gap-2.5 shrink-0"
        >
          <div className="space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <PlugZap className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                <span
                  id="backend-modal-title"
                  className="font-display text-sm font-semibold text-[var(--text-primary)] truncate"
                >
                  {isZh ? "模型与算力接入" : "AI & Server Setup"}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={isZh ? "关闭" : "Close"}
                className="sm:hidden pressable p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav
              aria-label={isZh ? "接入方式分类" : "Connection categories"}
              className="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-visible pb-0.5 sm:pb-0"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`pressable min-h-[38px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 whitespace-nowrap shrink-0 cursor-pointer border ${
                      active
                        ? "bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--accent-primary)] font-semibold shadow-2xs"
                        : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{isZh ? item.labelZh : item.labelEn}</span>
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          {(backend === "openai" || currentHealth) && (
            <button
              type="button"
              onClick={onResetToBuiltIn}
              className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/70 cursor-pointer text-left"
            >
              {isZh ? "切回内置词表" : "Use Built-in"}
            </button>
          )}
        </aside>

        {/* Right Detail Pane */}
        <section
          data-testid="modal-detail-pane"
          className="flex flex-col min-h-0 overflow-hidden bg-[var(--bg-surface)]"
        >
          {/* Sticky Header with Primary Action */}
          <div
            data-testid="modal-header-actions"
            className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0"
          >
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-semibold text-[var(--text-primary)] truncate">
                {isZh ? activeNav.labelZh : activeNav.labelEn}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {activeSection === "server"
                  ? isZh
                    ? "用于抓取实时 B 站视频弹幕或挂载免费 Colab 显卡"
                    : "Connect a DanmakuCurve backend for live Bilibili fetching"
                  : isZh
                  ? "密钥仅保存在当前页面内存，关闭即清空"
                  : "API keys stay in browser memory only"}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void (activeSection === "server"
                    ? handleConnectBiliServerOnly()
                    : handleAutoConnectAndSave())
                }
                className="pressable px-3.5 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {busy
                  ? "..."
                  : activeSection === "server"
                  ? isZh
                    ? "挂载后端"
                    : "Attach Server"
                  : isZh
                  ? "保存并启用"
                  : "Save & Enable"}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={isZh ? "关闭" : "Close"}
                className="hidden sm:grid place-items-center pressable w-8 h-8 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 flex-1">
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

            {activeSection !== "server" ? (
              <div className="space-y-3.5">
                {/* 1. Provider Dropdown */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-provider-select"
                      className="text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isZh ? "服务商" : "Provider"}
                    </label>
                    {activePreset.portalUrl && (
                      <a
                        href={activePreset.portalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline"
                      >
                        <span>
                          {isZh
                            ? `打开 ${activePreset.labelZh} 获取密钥`
                            : `Get ${activePreset.labelEn} key`}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <select
                    id="modal-provider-select"
                    value={presetId}
                    onChange={(e) => {
                      const chosen = UNIVERSAL_PRESETS.find((p) => p.id === e.target.value);
                      if (chosen) handleSelectPreset(chosen);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    {selectOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {isZh ? p.labelZh : p.labelEn}
                        {p.url ? ` (${p.url.replace(/^https?:\/\//, "").split("/")[0]})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Endpoint URL */}
                <div className="space-y-1">
                  <label
                    htmlFor="modal-endpoint-input"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {isZh ? "接口网址" : "Endpoint URL"}
                  </label>
                  <input
                    id="modal-endpoint-input"
                    type="text"
                    value={endpointUrl}
                    onChange={(e) => {
                      setEndpointUrl(e.target.value);
                      setPresetId("custom");
                    }}
                    placeholder={
                      presetId === "modal"
                        ? "https://xxx.modal.run  或  https://xxx.modal.direct/v1"
                        : presetId === "runpod"
                        ? "https://api.runpod.ai/v2/你的端点ID/openai/v1"
                        : "https://api.example.com/v1  或  http://127.0.0.1:11434"
                    }
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  {!endpointUrl.trim() && inferredKeyInfo && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {isZh
                        ? `已根据密钥前缀自动匹配 ${inferredKeyInfo.providerLabel}（${inferredKeyInfo.baseUrl}）`
                        : `Auto-detected ${inferredKeyInfo.providerLabel} from key prefix`}
                    </p>
                  )}
                </div>

                {/* 3. API Key / Token */}
                <div className="space-y-1">
                  <label
                    htmlFor="modal-apikey-input"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {isZh ? "访问密钥 / Token" : "API Key / Token"}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="modal-apikey-input"
                      type={showKey ? "text" : "password"}
                      autoComplete="off"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        currentHealth?.server_api_key
                          ? isZh
                            ? "服务端已配置默认密钥，可留空或填入覆盖"
                            : "Server default key ready (optional override)"
                          : activePreset.keyOptional
                          ? isZh
                            ? "本机服务可留空；Modal 支持粘贴 wk-... 与 ws-..."
                            : "Optional for local; for Modal paste wk-... and ws-..."
                          : isZh
                          ? "粘贴 API 密钥..."
                          : "Paste API key..."
                      }
                      className="w-full pl-3 pr-9 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      aria-label={isZh ? "显示或隐藏密钥" : "Toggle key visibility"}
                    >
                      {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* 4. Model Name + Probe */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-model-input"
                      className="text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isZh ? "模型名称" : "Model Name"}
                    </label>
                    <button
                      type="button"
                      disabled={probingModels}
                      onClick={() => void handleProbeModels()}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${probingModels ? "animate-spin" : ""}`} />
                      <span>
                        {isZh
                          ? fetchedModels.length > 0
                            ? `已探测 ${fetchedModels.length} 个模型`
                            : "自动探测模型"
                          : "Probe models"}
                      </span>
                    </button>
                  </div>
                  {fetchedModels.length > 0 ? (
                    <select
                      id="modal-model-input"
                      value={modelInput}
                      onChange={(e) => setModelInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      {!fetchedModels.includes(modelInput) && modelInput && (
                        <option value={modelInput}>{modelInput}</option>
                      )}
                      {fetchedModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="modal-model-input"
                      type="text"
                      value={modelInput}
                      onChange={(e) => setModelInput(e.target.value)}
                      placeholder={
                        isZh
                          ? "如 deepseek-chat / qwen2.5:7b / claude-3-5-haiku-latest"
                          : "e.g. gpt-4o-mini / qwen2.5:7b"
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  )}
                </div>

                {/* 5. Custom Headers & Protocol Switch Row */}
                <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
                  <div
                    data-testid="modal-headers-toggle"
                    className="flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        {isZh ? "附加自定义请求头与协议" : "Custom headers & protocol"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {isZh
                          ? "用于 Anthropic、Azure 或企业转发网关"
                          : "For Anthropic, Azure, or Cloudflare Access gateways"}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={advancedOpen}
                      aria-label={isZh ? "附加自定义请求头与协议" : "Custom headers & protocol"}
                      onClick={() => setAdvancedOpen((v) => !v)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        advancedOpen ? "bg-[var(--accent-primary)]" : "bg-[var(--border-strong)]"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                          advancedOpen
                            ? "translate-x-[18px] bg-[var(--accent-ink)]"
                            : "translate-x-[2px] bg-white"
                        }`}
                      />
                    </button>
                  </div>

                  {advancedOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div className="space-y-1">
                        <label className="block text-[11px] text-[var(--text-secondary)]">
                          {isZh ? "接口协议" : "API Protocol"}
                        </label>
                        <select
                          value={protocol}
                          onChange={(e) => setProtocol(e.target.value as ApiProtocol)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        >
                          <option value="auto">{isZh ? "自动识别（推荐）" : "Auto-detect"}</option>
                          <option value="openai">OpenAI /chat/completions</option>
                          <option value="anthropic">Anthropic /v1/messages</option>
                          <option value="ollama">Ollama /api/chat</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] text-[var(--text-secondary)]">
                          {isZh ? "鉴权请求头" : "Auth Header"}
                        </label>
                        <select
                          value={authHeader}
                          onChange={(e) => setAuthHeader(e.target.value as AuthHeaderStyle)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        >
                          <option value="auto">{isZh ? "自动识别（推荐）" : "Auto-detect"}</option>
                          <option value="bearer">Authorization: Bearer</option>
                          <option value="x-api-key">x-api-key (Anthropic)</option>
                          <option value="api-key">api-key (Azure)</option>
                          <option value="modal">Modal-Key + Modal-Secret</option>
                          <option value="none">{isZh ? "不带鉴权头" : "None"}</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-[11px] text-[var(--text-secondary)]">
                          {isZh
                            ? "附加自定义请求头（每行写 Header: Value，或填 JSON）"
                            : "Extra HTTP Headers (Header: Value per line, or JSON)"}
                        </label>
                        <textarea
                          rows={2}
                          value={customHeaders}
                          onChange={(e) => setCustomHeaders(e.target.value)}
                          placeholder={"CF-Access-Client-Id: xxx\nX-Custom-Gateway: yyy"}
                          className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {(backend === "openai" || currentHealth) && (
                  <button
                    type="button"
                    onClick={onResetToBuiltIn}
                    className="sm:hidden w-full py-2 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] cursor-pointer"
                  >
                    {isZh ? "切回内置词表" : "Use Built-in"}
                  </button>
                )}
              </div>
            ) : (
              /* Dedicated Section: Provider-Agnostic Computing Backend */
              <div className="space-y-3.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {isZh
                    ? "抓取 B 站 / YouTube 与跑句向量支持任何自托管或云端后端（本机、Colab、Docker、Render、Railway、Cloud Run、Fly.io、Modal 等），填入公网或本地地址即可切换。"
                    : "Fetching Bilibili/YouTube & running embeddings works with any self-hosted or cloud server (Local, Colab, Docker, Render, Railway, Cloud Run, Fly.io, Modal)."}
                </p>

                {currentHealth && availableServerModels.length >= 0 && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--text-secondary)]">
                      {isZh
                        ? `当前已连后端（${currentHealth.backends.join(", ")}）`
                        : `Backend connected (${currentHealth.backends.join(", ")})`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {currentHealth.backends.includes("semantic") && (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyService(currentBase, currentHealth, "semantic", modelName)
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                            backend === "semantic"
                              ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                              : "border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                          }`}
                        >
                          {isZh ? "双语句向量" : "Semantic"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSessionServiceAuthKey("");
                          onApplyService("", null, backend === "openai" ? "openai" : "rule");
                        }}
                        className="px-2 py-0.5 rounded text-[11px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                      >
                        {isZh ? "断开后端" : "Disconnect"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    {isZh ? "快速切换或部署位置" : "Quick Target / Deploy"}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setServiceUrl(DEFAULT_PUBLIC_API_BASE);
                        setServiceKey("");
                        setStatusMsg(null);
                        setErrorMsg(null);
                      }}
                      className={`pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                        serviceUrl.trim().replace(/\/+$/, "") === DEFAULT_PUBLIC_API_BASE
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      <span>{isZh ? "免费公共云端" : "Public Cloud"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAutoDetectLocalServer()}
                      className="pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer disabled:opacity-50"
                    >
                      <Laptop className="w-3 h-3" />
                      <span>{isZh ? "探测本机 (8000/8765)" : "Local (8000/8765)"}</span>
                    </button>
                    <a
                      href={COLAB_NOTEBOOK_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                    >
                      <Sparkles className="w-3 h-3 text-[var(--accent-primary)]" />
                      <span>{isZh ? "Colab 免费显卡" : "Colab GPU"}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(DOCKER_RUN_CMD);
                          setCopiedDocker(true);
                          window.setTimeout(() => setCopiedDocker(false), 1800);
                        } catch {
                          // ignore
                        }
                      }}
                      className="pressable inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedDocker ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copiedDocker
                          ? isZh
                            ? "已复制 Docker"
                            : "Copied Docker"
                          : isZh
                          ? "复制 Docker 命令"
                          : "Copy Docker Cmd"}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="modal-server-url"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {isZh ? "DanmakuCurve 后端地址" : "DanmakuCurve Server URL"}
                  </label>
                  <input
                    id="modal-server-url"
                    type="text"
                    value={serviceUrl}
                    onChange={(e) => setServiceUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8000  /  https://your-api.onrender.com  /  https://xxx.modal.run"
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>

                {serviceUrl.trim().startsWith("https://") &&
                  serviceUrl.trim().replace(/\/+$/, "") !== DEFAULT_PUBLIC_API_BASE && (
                    <div className="space-y-1">
                      <label
                        htmlFor="modal-server-key"
                        className="block text-xs font-medium text-[var(--text-primary)]"
                      >
                        {isZh ? "后端访问密钥（可选）" : "Server Auth Token (Optional)"}
                      </label>
                      <input
                        id="modal-server-key"
                        type="password"
                        autoComplete="off"
                        value={serviceKey}
                        onChange={(e) => setServiceKey(e.target.value)}
                        placeholder={
                          serviceUrl.includes("modal.run")
                            ? "wk-... ws-..."
                            : isZh
                            ? "Bearer Token（如服务开启鉴权）"
                            : "Bearer token (if protected)"
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      />
                      <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                        {isZh
                          ? "仅存当前页面内存，自动识别 Modal-Key/Secret 密钥对或标准 Authorization: Bearer 令牌。"
                          : "Session memory only. Auto-detects Modal-Key/Secret pairs or standard Authorization: Bearer tokens."}
                      </p>
                    </div>
                  )}

                <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-youtube-api-key"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isZh ? "YouTube Data API v3 密钥（可选）" : "YouTube Data API v3 Key (Optional)"}
                    </label>
                    {ytApiKey && (
                      <button
                        type="button"
                        onClick={() => {
                          setYtApiKey("");
                          setSessionYoutubeApiKey("");
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                      >
                        {isZh ? "清除" : "Clear"}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="modal-youtube-api-key"
                      type={showYtKey ? "text" : "password"}
                      autoComplete="off"
                      value={ytApiKey}
                      onChange={(e) => {
                        setYtApiKey(e.target.value);
                        setSessionYoutubeApiKey(e.target.value);
                      }}
                      placeholder="AIza..."
                      className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowYtKey((v) => !v)}
                      aria-label={showYtKey ? "Hide key" : "Show key"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showYtKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    {isZh
                      ? "仅存于当前标签页内存（刷新即清），只用于直连 www.googleapis.com 拉取公开 YouTube 评论。"
                      : "Session memory only (cleared on refresh). Exclusively sent to www.googleapis.com to fetch public YouTube comments."}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--text-muted)]">
                      {isZh ? "本机一键命令行启动" : "Run Locally via CLI"}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(MODAL_DEPLOY_CMD);
                          setCopied(true);
                          window.setTimeout(() => setCopied(false), 1800);
                        } catch {
                          // ignore
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copied ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>
                        {copied
                          ? isZh
                            ? "已复制 Modal 命令"
                            : "Copied Modal cmd"
                          : isZh
                          ? "Modal GPU 部署命令"
                          : "Copy Modal GPU cmd"}
                      </span>
                    </button>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-2 flex items-center justify-between gap-2">
                    <code className="text-[11px] font-mono-num text-[var(--text-secondary)] truncate select-all">
                      {LOCAL_API_CMD}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(LOCAL_API_CMD);
                          setCopiedLocal(true);
                          window.setTimeout(() => setCopiedLocal(false), 1800);
                        } catch {
                          // ignore
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] shrink-0 cursor-pointer"
                    >
                      {copiedLocal ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedLocal ? (isZh ? "已复制" : "Copied") : isZh ? "复制启动命令" : "Copy cmd"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
