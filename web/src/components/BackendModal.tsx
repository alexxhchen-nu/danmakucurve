import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Laptop,
  Server,
  Sparkles,
  X,
} from "lucide-react";
import type { HealthResponse, Lang } from "../types";
import { getCopy } from "../i18n";
import { fetchHealth } from "../apiClient";

interface BackendModalProps {
  open: boolean;
  lang: Lang;
  currentBase: string;
  onClose: () => void;
  onSave: (newBase: string, health: HealthResponse | null) => void;
}

const LOCAL_CMD = 'uvx --from "danmakucurve[api,discover]" danmakucurve-api --port 8000';
const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/alexxhchen-nu/danmakucurve/blob/main/DanmakuCurve.ipynb";

const COLAB_SNIPPET = `# 在 Google Colab (Runtime -> T4 GPU) 运行此单元格：同时开启 CUDA 句向量语义发现 + Qwen 大模型
!pip -q install "git+https://github.com/alexxhchen-nu/danmakucurve.git#egg=danmakucurve[api,discover,llm]" onnxruntime-gpu
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
!chmod +x /usr/local/bin/cloudflared

import os, re, subprocess, time
os.environ["DANMAKUCURVE_CORS_ORIGINS"] = "*"
subprocess.Popen(["python", "-m", "uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000"])
time.sleep(3)
p = subprocess.Popen(["cloudflared", "tunnel", "--url", "http://127.0.0.1:8000", "--no-autoupdate"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
for line in p.stdout:
    m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
    if m:
        print("复制下方链接粘贴到网页后端设置：", m.group(0))
        break`;

export function BackendModal({
  open,
  lang,
  currentBase,
  onClose,
  onSave,
}: BackendModalProps) {
  const t = getCopy(lang);
  const [urlInput, setUrlInput] = useState(currentBase);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testedHealth, setTestedHealth] = useState<HealthResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"local" | "colab" | null>(null);

  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "closing");

  useEffect(() => {
    if (open) {
      setUrlInput(currentBase);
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
  }, [open, currentBase, rendered]);

  if (!rendered) return null;

  const isZh = lang === "zh";

  const copyText = async (key: "local" | "colab", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleTest = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? urlInput).trim();
    setTesting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { data, latencyMs } = await fetchHealth(target);
      setTestedHealth(data);
      setStatusMsg(
        `v${data.version} · ${latencyMs} ms · ${data.backends.join(", ")} · ${
          data.gpu_available ? t.gpuReady : t.cpuOnly
        }`
      );
    } catch (err) {
      setTestedHealth(null);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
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
        className="modal-panel w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="font-display text-base text-[var(--text-primary)]">
              {isZh ? "连接分析引擎（后端）" : "Connect Analysis Engine"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pressable p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Plain-language explanation of what the backend does */}
        <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] p-3.5 mb-4 text-xs text-[var(--text-secondary)] leading-relaxed">
          <div className="font-semibold text-[var(--text-primary)] mb-1">
            {isZh ? "为什么需要连接后端？" : "What does the backend do?"}
          </div>
          {isZh
            ? "当前网页只负责交互与画图，真正的弹幕解析、抓取和情绪打分在你自己的电脑或免费 Colab GPU 上运行。数据不经第三方托管，完全免费且保护隐私。"
            : "This web app handles charts and UI in your browser. Actual comment parsing, Bilibili fetching, and emotion scoring run on your own computer or free Google Colab GPU—keeping your data private and compute free."}
        </div>

        {/* Two easy ways to get a backend URL */}
        <div className="space-y-2.5 mb-4">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            {isZh ? "两分钟获取后端地址（二选一）" : "Get an engine URL in 2 minutes (pick one)"}
          </div>

          {/* Option 1: Local computer */}
          <div className="rounded-xl border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                <Laptop className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>{isZh ? "方式 1：在本机运行（最快，离线可用）" : "Option 1: Run locally (fastest, offline)"}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const localUrl = "http://127.0.0.1:8000";
                  setUrlInput(localUrl);
                  handleTest(localUrl);
                }}
                className="pressable text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-primary)] cursor-pointer"
              >
                {isZh ? "填入本机 8000" : "Use localhost:8000"}
              </button>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
              <code className="flex-1 truncate font-mono-num">{LOCAL_CMD}</code>
              <button
                type="button"
                onClick={() => copyText("local", LOCAL_CMD)}
                className="pressable shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] cursor-pointer"
              >
                {copiedKey === "local" ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === "local" ? (isZh ? "已复制" : "Copied") : (isZh ? "复制" : "Copy")}</span>
              </button>
            </div>
          </div>

          {/* Option 2: Free Google Colab GPU */}
          <div className="rounded-xl border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>{isZh ? "方式 2：免费 Google Colab GPU（支持 Qwen 大模型）" : "Option 2: Free Google Colab GPU (Qwen LLM)"}</span>
              </div>
              <a
                href={COLAB_NOTEBOOK_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                <span>{isZh ? "一键打开官方 Colab 笔记本" : "Open Official Colab Notebook"}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              {isZh
                ? "在 Colab 选择 T4 GPU，粘贴并运行一键启动代码，把输出的 trycloudflare.com 链接填到下面即可。"
                : "Switch Colab runtime to T4 GPU, paste and run the launcher cell, then paste the printed trycloudflare.com URL below."}
            </p>
            <button
              type="button"
              onClick={() => copyText("colab", COLAB_SNIPPET)}
              className="pressable inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer"
            >
              {copiedKey === "colab" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedKey === "colab"
                  ? isZh
                    ? "已复制 Colab 启动代码"
                    : "Copied Colab Launcher Code"
                  : isZh
                  ? "复制 Colab 一键启动代码"
                  : "Copy Colab GPU Launcher Cell"}
              </span>
            </button>
          </div>
        </div>

        {/* URL input */}
        <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
          {t.backendUrlLabel}
        </label>
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder={t.backendUrlPlaceholder}
          className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] mb-3"
        />

        {statusMsg && (
          <div className="animate-chip-pop mb-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="tabular-nums">{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="animate-chip-pop mb-3 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={() => handleTest()}
            disabled={testing}
            className="pressable inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
          >
            <Cpu className="w-3.5 h-3.5" />
            {testing ? "..." : t.testConnection}
          </button>

          <button
            type="button"
            onClick={() => onSave(urlInput.trim().replace(/\/+$/, ""), testedHealth)}
            className="pressable text-xs font-medium px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
          >
            {t.saveAndClose}
          </button>
        </div>
      </div>
    </div>
  );
}
