/* =========================================================================
   Unlimited Gyan — Unified Cloudflare Worker + Static Assets (2026 v5)
   - Serves index.html via env.ASSETS (Zero 404)
   - GET  /health -> Live Server & Gemini API Key Status
   - POST /stream & POST / -> Multi-Key Google Gemini AI Proxy (CORS Safe)
   - GET  /fs/*   -> Firestore Global Edge Cache (High-Scale Fast Boot)
   ========================================================================= */
const PROJECT_ID = "unlimited-gyan1";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

const RAM_CACHE = new Map();
const MAX_RAM_ENTRIES = 160;
let keyRoundRobin = 0;

function corsHeaders(extra) {
  return Object.assign({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-UG-Client, x-goog-api-key",
    "Access-Control-Max-Age": "86400"
  }, extra || {});
}

function getAllGeminiKeys(env) {
  const keys = [];
  const add = (raw) => {
    if (!raw) return;
    String(raw).split(/[\s,;]+/).forEach((k) => {
      const clean = k.trim();
      if (clean.length > 12 && keys.indexOf(clean) === -1) keys.push(clean);
    });
  };
  if (env) {
    add(env.GEMINI_API_KEY);
    add(env.GEMINI_API_KEY_2);
    add(env.GEMINI_API_KEY_3);
    add(env.GEMINI_API_KEYS);
  }
  return keys;
}

function getTtlSec(docPath) {
  const p = String(docPath || "").toLowerCase();
  if (p.endsWith("/manifest") || p.endsWith("/updates_registry") || p.endsWith("/permanent_shield_bundle")) return 30;
  if (p.indexOf("/chunk_") !== -1 || p.indexOf("_chunk_") !== -1) return 300;
  return 60;
}

async function handleFirestoreEdge(url, ctx) {
  const docPath = url.pathname.replace(/^\/fs\//, "").replace(/^\/+/, "");
  if (!docPath || docPath.indexOf(ALLOWED_PUBLIC_PREFIX) !== 0 || docPath.indexOf("..") !== -1) {
    return new Response(JSON.stringify({ error: "Public path only" }), {
      status: 403,
      headers: corsHeaders({ "Content-Type": "application/json" })
    });
  }

  const bypass = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const ttlSec = getTtlSec(docPath);
  const cleanSearch = new URLSearchParams(url.searchParams);
  const clientApiKey = cleanSearch.get("key") || "";
  cleanSearch.delete("fresh");
  cleanSearch.delete("nocache");
  const cacheKey = docPath + "?" + cleanSearch.toString();

  if (!bypass) {
    const hit = RAM_CACHE.get(cacheKey);
    if (hit && Date.now() < hit.exp) {
      return new Response(hit.body, {
        status: hit.status,
        headers: corsHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${ttlSec}`,
          "X-UG-Cache": "HIT-RAM"
        })
      });
    }
  }

  const upUrl = new URL(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${docPath}`);
  cleanSearch.forEach((v, k) => upUrl.searchParams.set(k, v));
  if (clientApiKey) upUrl.searchParams.set("key", clientApiKey);

  const up = await fetch(upUrl.toString(), { method: "GET" });
  const bodyText = await up.text();

  if (up.ok && bodyText.length < 900 * 1024) {
    if (RAM_CACHE.size >= MAX_RAM_ENTRIES) {
      const firstKey = RAM_CACHE.keys().next().value;
      if (firstKey) RAM_CACHE.delete(firstKey);
    }
    RAM_CACHE.set(cacheKey, { body: bodyText, status: up.status, exp: Date.now() + ttlSec * 1000 });
  }

  return new Response(bodyText, {
    status: up.status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": up.ok ? `public, max-age=${ttlSec}` : "no-store",
      "X-UG-Cache": "LIVE"
    })
  });
}

async function handleGeminiProxy(request, env, url) {
  const keys = getAllGeminiKeys(env);
  if (!keys.length) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY secret missing in Cloudflare Worker Settings" }), {
      status: 500,
      headers: corsHeaders({ "Content-Type": "application/json" })
    });
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: corsHeaders({ "Content-Type": "application/json" })
    });
  }

  const isStream = url.pathname.endsWith("/stream") || url.searchParams.get("stream") === "1";
  const model = encodeURIComponent((body && body.model) || "gemini-2.5-flash-lite");
  const payload = (body && body.payload) ? body.payload : body;
  const payloadStr = JSON.stringify(payload);

  const googleUrl = isStream
    ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const startIdx = (keyRoundRobin++) % keys.length;
  let lastResp = null;

  for (let i = 0; i < keys.length; i++) {
    const activeKey = keys[(startIdx + i) % keys.length];
    const up = await fetch(googleUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": activeKey
      },
      body: payloadStr
    });

    if ((up.status === 429 || up.status === 503) && i < keys.length - 1) {
      lastResp = up;
      continue;
    }

    if (isStream) {
      return new Response(up.body, {
        status: up.status,
        headers: corsHeaders({
          "Content-Type": up.headers.get("Content-Type") || "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache"
        })
      });
    }

    return new Response(await up.text(), {
      status: up.status,
      headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" })
    });
  }

  return new Response(lastResp ? await lastResp.text() : JSON.stringify({ error: "All Gemini keys busy" }), {
    status: lastResp ? lastResp.status : 429,
    headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" })
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. CORS Preflight (हमेशा 204 OK)
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    // 2. हेल्थ चेक (/health)
    if (request.method === "GET" && (url.pathname === "/health" || url.pathname === "/api/health")) {
      const keys = getAllGeminiKeys(env);
      return new Response(JSON.stringify({
        ok: true,
        service: "Unlimited Gyan Unified Worker + Static Assets v5",
        hasAssets: Boolean(env && env.ASSETS),
        apiKeySet: keys.length > 0 ? "YES (Ready)" : "NO (कृपया चरण 3 में GEMINI_API_KEY Secret जोड़ें)",
        geminiKeysCount: keys.length,
        endpoints: {
          website: url.origin + "/",
          health: url.origin + "/health",
          geminiStream: url.origin + "/stream",
          firestoreEdge: url.origin + "/fs/"
        }
      }, null, 2), {
        status: 200,
        headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" })
      });
    }

    // 3. Firestore Edge Cache (/fs/*)
    if (request.method === "GET" && url.pathname.startsWith("/fs/")) {
      return handleFirestoreEdge(url, ctx);
    }

    // 4. Google Gemini AI Proxy (POST /stream या POST /)
    if (request.method === "POST") {
      try {
        return await handleGeminiProxy(request, env, url);
      } catch (err) {
        return new Response(JSON.stringify({ error: String(err && err.message ? err.message : err) }), {
          status: 500,
          headers: corsHeaders({ "Content-Type": "application/json" })
        });
      }
    }

    // 5. मुख्य वेबसाइट (index.html व Static Assets)
    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      const assetResp = await env.ASSETS.fetch(request);
      if (assetResp && assetResp.status !== 404) return assetResp;
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders() });
  }
};
