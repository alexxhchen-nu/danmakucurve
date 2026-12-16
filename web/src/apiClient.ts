import type {
  AnalyzeResponse,
  BatchAnalyzeResponse,
  BatchProgressEvent,
  DiscoverResponse,
  HealthResponse,
  PresetsResponse,
} from "./types";

const STORAGE_KEY = "danmakucurve_api_base";
export const DEFAULT_PUBLIC_API_BASE =
  "https://alexxhchen-nu--danmakucurve-api-danmakuapiservice-serve.us-east.modal.run";

// In-memory only (never persisted to disk/localStorage) for Modal Proxy Auth & YouTube Data API v3 Key
let _sessionServiceAuthKey = "";
let _sessionYoutubeApiKey = "";

export function setSessionYoutubeApiKey(raw: string): void {
  _sessionYoutubeApiKey = raw.trim();
}

export function getSessionYoutubeApiKey(): string {
  return _sessionYoutubeApiKey;
}

export function parseModalProxyPair(raw: string): { keyId: string; keySecret: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const m = trimmed.match(/^(wk-[A-Za-z0-9_-]+)[\s.:,/]+(ws-[A-Za-z0-9_-]+)$/);
  if (m) return { keyId: m[1], keySecret: m[2] };
  return null;
}

export function normalizeModalBearerKey(raw: string): string {
  const pair = parseModalProxyPair(raw);
  return pair ? `${pair.keyId}.${pair.keySecret}` : raw.trim();
}

export function setSessionServiceAuthKey(raw: string): void {
  _sessionServiceAuthKey = raw.trim();
}

export function getSessionServiceAuthKey(): string {
  return _sessionServiceAuthKey;
}

function buildServiceAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (_sessionServiceAuthKey) {
    const pair = parseModalProxyPair(_sessionServiceAuthKey);
    if (pair) {
      headers["Modal-Key"] = pair.keyId;
      headers["Modal-Secret"] = pair.keySecret;
    } else {
      headers.Authorization = `Bearer ${_sessionServiceAuthKey}`;
    }
  }
  return headers;
}

export function getStoredApiBase(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved;
  } catch {
    // ignore storage errors
  }
  return (import.meta.env.VITE_API_BASE as string | undefined) || DEFAULT_PUBLIC_API_BASE;
}

export function setStoredApiBase(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, "");
  try {
    localStorage.setItem(STORAGE_KEY, cleaned);
  } catch {
    // ignore
  }
}

function buildUrl(base: string, path: string): string {
  const cleanBase = base.trim().replace(/\/+$/, "");
  return cleanBase ? `${cleanBase}${path}` : path;
}

export async function autoConnectBackend(
  preferredBase: string
): Promise<{
  activeBase: string;
  health: HealthResponse;
  latencyMs: number;
  presets: PresetsResponse;
} | null> {
  const envBase = (
    (import.meta.env.VITE_API_BASE as string | undefined) || DEFAULT_PUBLIC_API_BASE
  ).trim();
  const candidates = Array.from(
    new Set(
      [
        preferredBase.trim(),
        envBase,
        "",
        "http://127.0.0.1:8765",
        "http://127.0.0.1:8000",
      ].map((u) => u.replace(/\/+$/, ""))
    )
  );

  for (const candidate of candidates) {
    try {
      const [{ data: health, latencyMs }, presets] = await Promise.all([
        fetchHealth(candidate),
        fetchPresets(candidate),
      ]);
      return { activeBase: candidate, health, latencyMs, presets };
    } catch {
      // try next candidate silently
    }
  }
  return null;
}

function timeoutSignal(base: string): AbortSignal | undefined {
  if (typeof AbortSignal === "undefined" || !("timeout" in AbortSignal)) {
    return undefined;
  }
  const isLocal = !base || base.includes("127.0.0.1") || base.includes("localhost");
  return AbortSignal.timeout(isLocal ? 1800 : 20000);
}

export async function fetchHealth(base: string): Promise<{ data: HealthResponse; latencyMs: number }> {
  const t0 = performance.now();
  const res = await fetch(buildUrl(base, "/api/health"), {
    method: "GET",
    headers: buildServiceAuthHeaders({ Accept: "application/json" }),
    signal: timeoutSignal(base),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error("Backend API not reachable at this URL");
  }
  const data = (await res.json()) as HealthResponse;
  if (!data || !Array.isArray(data.backends)) {
    throw new Error("Endpoint is not a DanmakuCurve backend");
  }
  return { data, latencyMs: Math.round(performance.now() - t0) };
}

export async function fetchPresets(base: string): Promise<PresetsResponse> {
  const res = await fetch(buildUrl(base, "/api/presets"), {
    method: "GET",
    headers: buildServiceAuthHeaders({ Accept: "application/json" }),
    signal: timeoutSignal(base),
  });
  if (!res.ok) {
    throw new Error(`Failed to load presets (HTTP ${res.status})`);
  }
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error("Presets endpoint did not return JSON");
  }
  return (await res.json()) as PresetsResponse;
}

export async function runAnalyze(base: string, formData: FormData): Promise<AnalyzeResponse> {
  const res = await fetch(buildUrl(base, "/api/analyze"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: formData,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as AnalyzeResponse;
}

export async function runDiscover(base: string, formData: FormData): Promise<DiscoverResponse> {
  const res = await fetch(buildUrl(base, "/api/discover"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: formData,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as DiscoverResponse;
}

export async function runDiscoverCorpus(
  base: string,
  formData: FormData
): Promise<DiscoverResponse> {
  const signal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(120000)
      : undefined;
  const res = await fetch(buildUrl(base, "/api/discover/corpus"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: formData,
    signal,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as DiscoverResponse;
}

export async function runBatchAnalyze(
  base: string,
  formData: FormData
): Promise<BatchAnalyzeResponse> {
  const signal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(270000)
      : undefined;
  const res = await fetch(buildUrl(base, "/api/batch"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: formData,
    signal,
  });
  if (!res.ok) {
    let detail =
      res.status === 500
        ? "HTTP 500（云端处理超时或负载过高，建议减少单批条数或稍后重试）"
        : `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as BatchAnalyzeResponse;
}

export async function runBatchAnalyzeStream(
  base: string,
  formData: FormData,
  onProgress?: (ev: BatchProgressEvent) => void
): Promise<BatchAnalyzeResponse> {
  const signal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(270000)
      : undefined;
  const res = await fetch(buildUrl(base, "/api/batch/stream"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: formData,
    signal,
  });
  if (!res.ok) {
    let detail =
      res.status === 500
        ? "HTTP 500（云端处理超时或负载过高，建议减少单批条数或稍后重试）"
        : `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore json parse failure
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const ctype = res.headers.get("content-type") || "";
  if (!ctype.includes("text/event-stream") || !res.body) {
    return (await res.json()) as BatchAnalyzeResponse;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult: BatchAnalyzeResponse | null = null;
  let streamError: string | null = null;

  const processBlock = (rawBlock: string) => {
    const normalized = rawBlock.replace(/\r\n/g, "\n").trim();
    if (!normalized) return;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of normalized.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trim());
      }
    }
    if (dataLines.length === 0) return;
    const payload = JSON.parse(dataLines.join("\n"));
    if (eventName === "progress" && onProgress) {
      onProgress(payload as BatchProgressEvent);
    } else if (eventName === "complete") {
      finalResult = payload as BatchAnalyzeResponse;
    } else if (eventName === "error") {
      streamError = String(payload?.detail || "Batch stream error");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: !done });
    } else if (done) {
      buffer += decoder.decode();
    }
    const normalizedBuf = buffer.replace(/\r\n/g, "\n");
    const parts = normalizedBuf.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      processBlock(part);
    }
    if (done) {
      if (buffer.trim()) {
        processBlock(buffer);
      }
      break;
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }
  if (!finalResult) {
    throw new Error("Batch stream ended without complete payload");
  }
  return finalResult;
}

export async function fetchExternalModels(
  base: string,
  apiBaseUrl: string,
  apiKey: string,
  apiProtocol = "auto",
  authHeader = "auto",
  customHeaders = ""
): Promise<string[]> {
  const fd = new FormData();
  fd.append("api_base_url", apiBaseUrl.trim());
  fd.append("api_key", apiKey.trim());
  fd.append("api_protocol", apiProtocol);
  fd.append("auth_header", authHeader);
  if (customHeaders.trim()) {
    fd.append("custom_headers_json", customHeaders.trim());
  }
  const res = await fetch(buildUrl(base, "/api/external/models"), {
    method: "POST",
    headers: buildServiceAuthHeaders(),
    body: fd,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.detail) detail = String(errJson.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  const data = (await res.json()) as { models?: string[] };
  return Array.isArray(data.models) ? data.models : [];
}
