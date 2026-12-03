import type {
  AnalyzeResponse,
  CustomTaxonomyRow,
  DiscoverResponse,
  SourceType,
} from "../types";

export interface WorkerProgressEvent {
  pct: number;
  stage: "download" | "encode";
  modelId: string;
}

let sharedWorker: Worker | null = null;
let reqCounter = 0;

function getWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(
      new URL("../workers/semanticWorker.ts", import.meta.url),
      { type: "module" }
    );
  }
  return sharedWorker;
}

function callWorker<T>(
  payload: Record<string, unknown>,
  onProgress?: (ev: WorkerProgressEvent) => void
): Promise<T> {
  const worker = getWorker();
  const requestId = `sem_${++reqCounter}_${Date.now()}`;

  return new Promise<T>((resolve, reject) => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as Record<string, unknown>;
      if (msg?.requestId !== requestId) return;
      if (msg.type === "progress" && onProgress) {
        onProgress({
          pct: Number(msg.pct || 0),
          stage: (msg.stage as "download" | "encode") || "encode",
          modelId: String(msg.modelId || ""),
        });
        return;
      }
      if (msg.type === "result") {
        worker.removeEventListener("message", handler);
        resolve(msg.data as T);
      } else if (msg.type === "error") {
        worker.removeEventListener("message", handler);
        reject(new Error(String(msg.error || "Browser semantic worker failed")));
      }
    };
    worker.addEventListener("message", handler);
    worker.postMessage({ ...payload, requestId });
  });
}

export function discoverSemanticInBrowser(
  params: {
    items: Array<[number, string]>;
    title: string;
    maxCategories: number;
    lang: string;
  },
  onProgress?: (ev: WorkerProgressEvent) => void
): Promise<DiscoverResponse> {
  return callWorker<DiscoverResponse>({ type: "discover", ...params }, onProgress);
}

export function analyzeSemanticInBrowser(
  params: {
    items: Array<[number, string]>;
    rows: CustomTaxonomyRow[];
    title: string;
    sourceType: SourceType;
    sourceRef: string;
    sourceFormat: string;
    binSec: string;
    relativeProgress: boolean;
    lang: string;
  },
  onProgress?: (ev: WorkerProgressEvent) => void
): Promise<AnalyzeResponse> {
  return callWorker<AnalyzeResponse>({ type: "analyze", ...params }, onProgress);
}

export async function disposeSemanticWorker(): Promise<void> {
  if (!sharedWorker) return;
  try {
    await callWorker({ type: "dispose" });
  } catch {
    // ignore
  }
  sharedWorker.terminate();
  sharedWorker = null;
}
