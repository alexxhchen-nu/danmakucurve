import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Laptop,
  PlugZap,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type { BackendType, HealthResponse, Lang } from "../types";
import {
  fetchExternalModels,
  fetchHealth,
  getSessionServiceAuthKey,
  normalizeModalBearerKey,
  setSessionServiceAuthKey,
} from "../apiClient";
import {
  fetchModelsDirectFromBrowser,
  inferFromApiKey,
  type ApiProtocol,
  type AuthHeaderStyle,
} from "../utils/browserDirectAi";

export type ConfigTab = "universal" | "apikey" | "gpu" | "service";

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
  labelZh: string;
  labelEn: string;
  url: string;
  model: string;
  protocol?: ApiProtocol;
  authHeader?: AuthHeaderStyle;
  isNativeBackend?: boolean;
  keyOptional?: boolean;
  portalUrl?: string;
}

const UNIVERSAL_PRESETS: QuickPreset[] = [
  {
    id: "deepseek",
    labelZh: "DeepSeek",
    labelEn: "DeepSeek",
    url: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    portalUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "gemini",
    labelZh: "Gemini",
    labelEn: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    portalUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "claude",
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
    labelZh: "OpenAI",
    labelEn: "OpenAI",
    url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    portalUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    labelZh: "OpenRouter",
    labelEn: "OpenRouter",
    url: "https://openrouter.ai/api/v1",
    model: "qwen/qwen-2.5-7b-instruct",
    portalUrl: "https://openrouter.ai/keys",
  },
  {
    id: "siliconflow",
    labelZh: "硅基流动",
    labelEn: "SiliconFlow",
    url: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://cloud.siliconflow.cn/account/ak",
  },
  {
    id: "dashscope",
    labelZh: "阿里百炼",
    labelEn: "DashScope",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    portalUrl: "https://bailian.console.aliyun.com/?apiKey=1",
  },
  {
    id: "volcengine",
    labelZh: "火山豆包",
    labelEn: "Volcengine",
    url: "https://ark.cn-beijing.volces.com/api/v3",
    model: "doubao-1-5-lite-32k-250115",
    portalUrl: "https://console.volcengine.com/ark",
  },
  {
    id: "zhipu",
    labelZh: "智谱 GLM",
    labelEn: "Zhipu GLM",
    url: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    portalUrl: "https://open.bigmodel.cn/usercenter/apikeys",
  },
  {
    id: "kimi",
    labelZh: "Kimi",
    labelEn: "Moonshot",
    url: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    portalUrl: "https://platform.moonshot.cn/console/api-keys",
  },
  {
    id: "hf",
    labelZh: "Hugging Face",
    labelEn: "Hugging Face",
    url: "https://router.huggingface.co/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://huggingface.co/settings/tokens",
  },
  {
    id: "groq",
    labelZh: "Groq",
    labelEn: "Groq",
    url: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    portalUrl: "https://console.groq.com/keys",
  },
  {
    id: "together",
    labelZh: "Together",
    labelEn: "Together",
    url: "https://api.together.xyz/v1",
    model: "Qwen/Qwen2.5-7B-Instruct-Turbo",
    portalUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "modal",
    labelZh: "Modal",
    labelEn: "Modal",
    url: "",
    model: "Qwen/Qwen2.5-7B-Instruct",
    keyOptional: true,
    portalUrl: "https://modal.com/settings/proxy-auth-tokens",
  },
  {
    id: "runpod",
    labelZh: "RunPod",
    labelEn: "RunPod",
    url: "",
    model: "Qwen/Qwen2.5-7B-Instruct",
    portalUrl: "https://www.runpod.io/console/serverless",
  },
  {
    id: "ollama",
    labelZh: "本机 Ollama",
    labelEn: "Local Ollama",
    url: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
    keyOptional: true,
  },
  {
    id: "lmstudio",
    labelZh: "LM Studio",
    labelEn: "LM Studio",
    url: "http://127.0.0.1:1234/v1",
    model: "local-model",
    keyOptional: true,
  },
  {
    id: "local_backend",
    labelZh: "本机后端 (8765)",
    labelEn: "Local Server",
    url: "http://127.0.0.1:8765",
    model: "",
    isNativeBackend: true,
    keyOptional: true,
  },
  {
    id: "custom",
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

export function BackendModal({
  open,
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

  // Separate optional Bilibili / Native Server connection drawer
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [biliServerOpen, setBiliServerOpen] = useState<boolean>(false);
  const [serviceUrl, setServiceUrl] = useState<string>(currentBase);
  const [serviceKey, setServiceKey] = useState<string>(() => getSessionServiceAuthKey());

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

  useEffect(() => {
    if (open) {
      setEndpointUrl(backend === "openai" ? extApiBaseUrl : currentBase || extApiBaseUrl);
      setApiKey(extApiKey);
      setModelInput(extModelName);
      setProtocol(extProtocol);
      setAuthHeader(extAuthHeader);
      setCustomHeaders(extCustomHeaders);
      setServiceUrl(currentBase);
      const matched = UNIVERSAL_PRESETS.find(
        (p) => p.url && p.url === (backend === "openai" ? extApiBaseUrl : currentBase)
      );
      setPresetId(matched ? matched.id : "custom");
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

  if (!rendered) return null;

  const activePreset = UNIVERSAL_PRESETS.find((p) => p.id === presetId) || UNIVERSAL_PRESETS[0];
  const inferredKeyInfo = inferFromApiKey(apiKey);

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

  const handleProbeModels = async () => {
    const cleanUrl = endpointUrl.trim().replace(/\/+$/, "");
    const cleanKey = normalizeModalBearerKey(apiKey);
    if (!cleanUrl && !inferredKeyInfo) {
      setErrorMsg(isZh ? "请先填写服务网址，或粘贴可识别的模型密钥" : "Enter a URL or recognizable API key first");
      return;
    }
    setProbingModels(true);
    setErrorMsg(null);
    try {
      // First check if URL is a DanmakuCurve backend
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
      // Case A: Auto-probe whether this URL is a DanmakuCurve FastAPI server (Modal / Colab / Docker / Local)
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

      // Case B: Universal Model / Serverless GPU / Local Ollama / Custom Gateway Endpoint
      const resolvedUrl = cleanUrl || inferredKeyInfo?.baseUrl || "";
      const normalizedKey = normalizeModalBearerKey(rawKey);
      const isLocal =
        resolvedUrl.includes("127.0.0.1") || resolvedUrl.includes("localhost");

      if (!normalizedKey && !isLocal && !customHeaders.trim() && !currentHealth?.server_api_key) {
        throw new Error(
          isZh
            ? "远程接口请填写访问密钥（或展开高级选项填写自定义请求头；本机 Ollama / LM Studio 可留空）"
            : "API key or custom header required for remote endpoints (optional for localhost)"
        );
      }

      let finalModel = modelInput.trim() || inferredKeyInfo?.defaultModel || "";
      // Try lightweight model list check to validate auth & auto-pick first model if blank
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
        // Many gateways disable GET /models while allowing POST /chat/completions; allow proceeding!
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
        className="modal-panel w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <PlugZap className="w-4 h-4 text-[var(--accent-primary)]" />
              <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {isZh ? "通用模型与算力接入" : "Universal AI, GPU & Server Setup"}
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {isZh
                ? "支持任意云端大模型、无服务器显卡、本机 Ollama / LM Studio、自建转发网关或计算后端。点下方快捷填充或直接粘贴你的地址与密钥即可。"
                : "Bring any cloud API, Serverless GPU, local Ollama / LM Studio, custom gateway, or DanmakuCurve server."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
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

        {/* Quick-Fill Chips (Pure convenience, never restrictive) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {isZh ? "一键填入常见平台（也可直接跳过手填任意地址）" : "Quick-fill presets (or paste any URL below)"}
            </span>
            {activePreset.portalUrl && (
              <a
                href={activePreset.portalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline"
              >
                <span>
                  {isZh ? `打开 ${activePreset.labelZh} 获取密钥` : `Get ${activePreset.labelEn} key`}
                </span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {UNIVERSAL_PRESETS.map((p) => {
              const active = presetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p)}
                  className={`pressable text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold"
                      : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {isZh ? p.labelZh : p.labelEn}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3 Universal Inputs */}
        <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3.5">
          {/* 1. Universal Endpoint URL */}
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-primary)]">
              {isZh ? "1. 接口或服务网址（支持任意地址）" : "1. Endpoint or Server URL (any URL)"}
            </label>
            <input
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
              className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            {!endpointUrl.trim() && inferredKeyInfo && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {isZh
                  ? `已根据密钥前缀自动匹配 ${inferredKeyInfo.providerLabel}（${inferredKeyInfo.baseUrl}）`
                  : `Auto-detected ${inferredKeyInfo.providerLabel} from key prefix`}
              </p>
            )}
          </div>

          {/* 2. Universal Key / Token */}
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-primary)]">
              {isZh
                ? "2. 访问密钥 / Token（本机 Ollama、LM Studio 或免密后端可留空）"
                : "2. API Key / Token (leave blank for Ollama, LM Studio, or public servers)"}
            </label>
            <div className="relative flex items-center">
              <input
                type={showKey ? "text" : "password"}
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  currentHealth?.server_api_key
                    ? isZh
                      ? "服务端已配置默认密钥，可留空或填入你自己的密钥覆盖"
                      : "Server default key ready (leave blank or override)"
                    : activePreset.keyOptional
                    ? isZh
                      ? "免密服务可留空；Modal 支持粘贴 wk-... 与 ws-..."
                      : "Optional; for Modal paste wk-... and ws-..."
                    : isZh
                    ? "粘贴任意平台密钥（仅保存在当前页面内存，关闭即清空）"
                    : "Paste key (kept in browser memory only)"
                }
                className="w-full pl-3 pr-9 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Toggle key visibility"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* 3. Model Name + Live Probe */}
          {!activePreset.isNativeBackend && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-primary)]">
                  {isZh
                    ? "3. 模型名称（连自建后端可留空，或点右侧自动探测）"
                    : "3. Model Name (or click Auto-Detect)"}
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
                  type="text"
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder={isZh ? "如 deepseek-chat / qwen2.5:7b / claude-3-5-haiku-latest" : "e.g. gpt-4o-mini / qwen2.5:7b"}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                />
              )}
            </div>
          )}

          {/* Collapsible Protocol & Custom Headers (so 100% of custom gateways work!) */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>
                {isZh
                  ? "高级协议格式与自定义请求头（企业网关 / Azure / Cloudflare Access 等）"
                  : "Advanced protocol & custom HTTP headers"}
              </span>
              <ChevronDown
                className={`w-3 h-3 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
              />
            </button>

            {advancedOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-secondary)]">
                    {isZh ? "接口协议" : "API Protocol"}
                  </label>
                  <select
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as ApiProtocol)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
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
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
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
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Primary Universal Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAutoConnectAndSave()}
            className="pressable flex-1 py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? "..." : isZh ? "自动识别并启用" : "Auto-Detect & Enable"}
          </button>
          {(backend === "openai" || currentHealth) && (
            <button
              type="button"
              onClick={onResetToBuiltIn}
              className="pressable py-2.5 px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isZh ? "切回内置词表" : "Use Built-in"}
            </button>
          )}
        </div>

        {/* When connected to a DanmakuCurve backend, let user toggle server engines cleanly */}
        {currentHealth && availableServerModels.length >= 0 && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--text-secondary)]">
              {isZh
                ? `当前已连后端（支持直接抓 B 站链接 · ${currentHealth.backends.join(", ")}）`
                : `Backend connected (${currentHealth.backends.join(", ")})`}
            </span>
            <div className="flex items-center gap-1">
              {currentHealth.backends.includes("semantic") && (
                <button
                  type="button"
                  onClick={() => onApplyService(currentBase, currentHealth, "semantic", modelName)}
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

        {/* Optional Footer: Connect Bilibili Fetcher / Free Colab GPU / Modal Deploy */}
        <div className="pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setBiliServerOpen((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer py-1"
          >
            <span>
              {isZh
                ? "需要抓取实时 B 站链接或使用免费 Colab 显卡？点此同时挂载抓取后端"
                : "Need live Bilibili URL fetching or free Colab T4 GPU?"}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${biliServerOpen ? "rotate-180" : ""}`}
            />
          </button>

          {biliServerOpen && (
            <div className="space-y-2 pt-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={serviceUrl}
                  onChange={(e) => setServiceUrl(e.target.value)}
                  placeholder="https://xxx.modal.run  /  http://127.0.0.1:8765"
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConnectBiliServerOnly()}
                  className="pressable px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-xs font-medium cursor-pointer"
                >
                  {isZh ? "挂载后端" : "Attach"}
                </button>
              </div>
              {serviceUrl.includes("modal.run") && (
                <input
                  type="password"
                  autoComplete="off"
                  value={serviceKey}
                  onChange={(e) => setServiceKey(e.target.value)}
                  placeholder={isZh ? "可选：Modal 代理密钥 wk-... ws-..." : "Optional: Modal Proxy key"}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                />
              )}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => void handleConnectBiliServerOnly("http://127.0.0.1:8765")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <Laptop className="w-3 h-3" />
                  <span>{isZh ? "一键连本机 8765" : "Local :8765"}</span>
                </button>
                <a
                  href={COLAB_NOTEBOOK_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                >
                  <Sparkles className="w-3 h-3 text-[var(--accent-primary)]" />
                  <span>{isZh ? "打开免费 Colab T4 显卡" : "Free Colab T4 GPU"}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? (isZh ? "已复制 Modal 命令" : "Copied") : (isZh ? "复制 Modal 显卡部署命令" : "Copy Modal GPU cmd")}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
