import {
  validateWorkspaceSnapshotObject,
  type WorkspaceSnapshot,
} from "./workspaceStore";

const PAYLOAD_VERSION = 1;
const FLAG_GZIP = 1;
const IV_BYTES = 12;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SHARE_HASH_RE = /^#share=([A-Za-z0-9_-]{8,64}),([A-Za-z0-9_-]{20,64})$/;

export class ShareLinkError extends Error {
  code: "not_configured" | "too_large" | "not_found" | "crypto" | "network";

  constructor(
    message: string,
    code: "not_configured" | "too_large" | "not_found" | "crypto" | "network"
  ) {
    super(message);
    this.name = "ShareLinkError";
    this.code = code;
  }
}

export interface CreateShareResult {
  url: string;
  id: string;
  expiresAt: number;
  sizeBytes: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function gzipBytes(raw: Uint8Array<ArrayBuffer>): Promise<{ data: Uint8Array<ArrayBuffer>; gzipped: boolean }> {
  if (typeof CompressionStream === "undefined") {
    return { data: raw, gzipped: false };
  }
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"));
    const ab = await new Response(stream).arrayBuffer();
    return { data: new Uint8Array(ab), gzipped: true };
  } catch {
    return { data: raw, gzipped: false };
  }
}

async function gunzipBytes(compressed: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === "undefined") {
    throw new ShareLinkError("DecompressionStream unavailable in this browser", "crypto");
  }
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export function parseShareHash(hash: string): { id: string; key: string } | null {
  const m = (hash || "").trim().match(SHARE_HASH_RE);
  if (!m) return null;
  return { id: m[1], key: m[2] };
}

export async function createEncryptedShareLink(
  snap: WorkspaceSnapshot
): Promise<CreateShareResult> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new ShareLinkError("Web Crypto API unavailable in this context", "crypto");
  }

  const json = JSON.stringify(snap);
  const utf8 = new TextEncoder().encode(json);
  const rawBuf = new ArrayBuffer(utf8.byteLength);
  new Uint8Array(rawBuf).set(utf8);

  const { data: compressed, gzipped } = await gzipBytes(new Uint8Array(rawBuf));
  const aesKey = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTES));
  crypto.getRandomValues(iv);

  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    compressed
  );
  const cipherBytes = new Uint8Array(cipherBuf);

  const packet = new Uint8Array(new ArrayBuffer(2 + IV_BYTES + cipherBytes.byteLength));
  packet[0] = PAYLOAD_VERSION;
  packet[1] = gzipped ? FLAG_GZIP : 0;
  packet.set(iv, 2);
  packet.set(cipherBytes, 2 + IV_BYTES);

  if (packet.byteLength > MAX_UPLOAD_BYTES) {
    throw new ShareLinkError(
      "Snapshot exceeds 5 MB encrypted share limit; export .dcurve.json instead",
      "too_large"
    );
  }

  let res: Response;
  try {
    res = await fetch("/api/shares", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: packet,
    });
  } catch (err) {
    throw new ShareLinkError(
      err instanceof Error ? err.message : "Network error reaching /api/shares",
      "network"
    );
  }

  if (res.status === 503 || res.status === 404 || res.status === 405) {
    throw new ShareLinkError("Cloud share storage is not configured on this host", "not_configured");
  }
  if (res.status === 413) {
    throw new ShareLinkError("Snapshot exceeds server size limit", "too_large");
  }
  if (!res.ok) {
    const msg = await res.text().catch(() => `HTTP ${res.status}`);
    throw new ShareLinkError(msg || `HTTP ${res.status}`, "network");
  }

  const meta = (await res.json()) as {
    id?: string;
    expiresAt?: number;
    sizeBytes?: number;
  };
  if (!meta?.id) {
    throw new ShareLinkError("Invalid response from /api/shares", "network");
  }

  const rawKey = new Uint8Array(await crypto.subtle.exportKey("raw", aesKey));
  const keyB64Url = bytesToBase64Url(rawKey);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return {
    url: `${origin}/#share=${meta.id},${keyB64Url}`,
    id: meta.id,
    expiresAt: typeof meta.expiresAt === "number" ? meta.expiresAt : Date.now() + 30 * 86400 * 1000,
    sizeBytes: typeof meta.sizeBytes === "number" ? meta.sizeBytes : packet.byteLength,
  };
}

export async function loadEncryptedShareSnapshot(
  id: string,
  keyB64Url: string
): Promise<WorkspaceSnapshot> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new ShareLinkError("Web Crypto API unavailable in this context", "crypto");
  }

  const res = await fetch(`/api/shares/${encodeURIComponent(id)}`);
  if (res.status === 404) {
    throw new ShareLinkError("Share link not found or expired", "not_found");
  }
  if (res.status === 503) {
    throw new ShareLinkError("Cloud share storage is not configured on this host", "not_configured");
  }
  if (!res.ok) {
    throw new ShareLinkError(`Failed to fetch shared snapshot (HTTP ${res.status})`, "network");
  }

  const ab = await res.arrayBuffer();
  const packet = new Uint8Array(ab);
  if (packet.byteLength <= 2 + IV_BYTES || packet[0] !== PAYLOAD_VERSION) {
    throw new ShareLinkError("Corrupted or unsupported share payload", "crypto");
  }

  const flags = packet[1];
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTES));
  iv.set(packet.subarray(2, 2 + IV_BYTES));

  const cipherLen = packet.byteLength - (2 + IV_BYTES);
  const ciphertext = new Uint8Array(new ArrayBuffer(cipherLen));
  ciphertext.set(packet.subarray(2 + IV_BYTES));

  const keyBytes = base64UrlToBytes(keyB64Url);
  const aesKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      aesKey,
      ciphertext
    );
  } catch {
    throw new ShareLinkError("Decryption failed (invalid or truncated link key)", "crypto");
  }

  const plainBytes = new Uint8Array(plainBuf);
  const utf8Bytes = (flags & FLAG_GZIP) !== 0 ? await gunzipBytes(plainBytes) : plainBytes;
  const jsonText = new TextDecoder().decode(utf8Bytes);
  const parsed = JSON.parse(jsonText) as unknown;
  return validateWorkspaceSnapshotObject(parsed, "Shared Workspace");
}
