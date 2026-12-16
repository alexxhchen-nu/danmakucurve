interface R2PutOptions {
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

interface R2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
  customMetadata?: Record<string, string>;
}

interface R2BucketLike {
  put(key: string, value: ArrayBuffer, options?: R2PutOptions): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
}

interface KVNamespaceLike {
  put(key: string, value: ArrayBuffer, options?: { expirationTtl?: number }): Promise<void>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
}

interface ShareEnv {
  SHARES_R2?: R2BucketLike;
  SHARES_KV?: KVNamespaceLike;
}

interface PagesContext {
  request: Request;
  env: ShareEnv;
  params: { id?: string | string[] };
}

const MAX_BYTES = 5 * 1024 * 1024;
const TTL_SECONDS = 30 * 24 * 60 * 60;
const ID_REGEX = /^[A-Za-z0-9_-]{8,64}$/;
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-";

function generateShareId(length = 21): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] & 63];
  }
  return out;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json;charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function resolveIdParam(raw: string | string[] | undefined): string {
  if (!raw) return "";
  if (Array.isArray(raw)) return raw[0] || "";
  return raw;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }

  if (!env.SHARES_R2 && !env.SHARES_KV) {
    return jsonResponse({ error: "share_storage_not_configured" }, 503);
  }

  const paramId = resolveIdParam(params?.id);

  if (method === "POST" && !paramId) {
    const buf = await request.arrayBuffer();
    if (buf.byteLength === 0) {
      return jsonResponse({ error: "empty_payload" }, 400);
    }
    if (buf.byteLength > MAX_BYTES) {
      return jsonResponse({ error: "payload_too_large" }, 413);
    }

    const id = generateShareId(21);
    const expiresAt = Date.now() + TTL_SECONDS * 1000;

    if (env.SHARES_R2) {
      await env.SHARES_R2.put(id, buf, {
        httpMetadata: { contentType: "application/octet-stream" },
        customMetadata: { expiresAt: String(expiresAt) },
      });
    } else if (env.SHARES_KV) {
      await env.SHARES_KV.put(id, buf, { expirationTtl: TTL_SECONDS });
    }

    return jsonResponse(
      {
        id,
        expiresAt,
        ttlDays: 30,
        sizeBytes: buf.byteLength,
      },
      201
    );
  }

  if (method === "GET" && paramId) {
    if (!ID_REGEX.test(paramId)) {
      return jsonResponse({ error: "invalid_share_id" }, 400);
    }

    if (env.SHARES_R2) {
      const obj = await env.SHARES_R2.get(paramId);
      if (!obj) {
        return jsonResponse({ error: "not_found" }, 404);
      }
      const expStr = obj.customMetadata?.expiresAt;
      if (expStr && Number(expStr) > 0 && Date.now() > Number(expStr)) {
        return jsonResponse({ error: "expired" }, 404);
      }
      const ab = await obj.arrayBuffer();
      return new Response(ab, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "public, max-age=3600, immutable",
        },
      });
    }

    if (env.SHARES_KV) {
      const ab = await env.SHARES_KV.get(paramId, "arrayBuffer");
      if (!ab) {
        return jsonResponse({ error: "not_found" }, 404);
      }
      return new Response(ab, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "public, max-age=3600, immutable",
        },
      });
    }
  }

  return jsonResponse({ error: "method_not_allowed" }, 405);
}
