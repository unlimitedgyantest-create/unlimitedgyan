{
  "name": "unlimitedgyan",
  "main": "worker.js",
  "compatibility_date": "2025-11-01",
  "assets": {
    "directory": ".",
    "binding": "ASSETS",
    "run_worker_first": ["/fs/*", "/stream", "/health"]
  }
}
/* =========================================================================
   Unlimited Gyan — Unified Website + Firestore Edge Cache (/fs/*) +
   Multi-Key Gemini AI Proxy (/stream & /) Worker v4 (ZERO 404!)
   ========================================================================= */
const PROJECT_ID = "unlimited-gyan1";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";
const GITHUB_SITE_ORIGIN = "https://unlimitedgyantest-create.github.io/unlimitedgyan";

const RAM_CACHE = new Map();
const MAX_RAM_ENTRIES = 160;
const RATE_MAP = new Map();
let keyRoundRobin = 0;

function isAllowedOrigin(origin) {
  if (!origin) return true; // Same-origin requests
  try {
    const h = new URL(origin).hostname.toLowerCase();
    return (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h.endsWith(".github.io") ||
      h.endsWith(".pages.dev") ||
      h.endsWith(".workers.dev")
    );
  } catch (e) {
    return false;
  }
}

function corsHeaders(origin, extra) {
  const allow = (origin && isAllowedOrigin(origin)) ? origin : "*";
  return Object.assign({
    "Access-Control-Allow-Origin": allow,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-UG-Client, x-goog-api-key"
  }, extra || {});
}

function getAllGeminiKeys(env) {
  const keys = [];
  const add = (raw) => {
    if (!raw) return;
    String(raw).split(/[\s,;]+/).forEach((k) => {
      const c = k.trim();
      if (c.length > 12 && keys.indexOf(c) === -1) keys.push(c);
    });
  };
  if (env) {
    add(env.GEMINI_API_KEY);
    add(env.GEMINI_API_KEY_2);
    add(env.GEMINI_API_KEY_3);
    add(env.GEMINI_API_KEY_4);
    add(env.GEMINI_API_KEY_5);
    add(env.GEMINI_API_KEYS);
  }
  return keys;
}

function getFirestoreTtlSeconds(docPath) {
  const p = String(docPath || "").toLowerCase();
  if (p.endsWith("/manifest") || p.endsWith("/updates_registry") || p.endsWith("/permanent_shield_bundle")) return 30;
  if (p.indexOf("/chunk_") !== -1 || p.indexOf("_chunk_") !== -1) return 300;
  return 60;
}

function ramGet(k) {
  const h = RAM_CACHE.get(k);
  if (!h) return null;
  if (Date.now() > h.exp) { RAM_CACHE.delete(k); return null; }
  return h;
}

function ramSet(k, body, status, ttlSec) {
  if (body.length > 900 * 1024) return;
  if (RAM_CACHE.size >= MAX_RAM_ENTRIES) {
    const first = RAM_CACHE.keys().next().value;
    if (first) RAM_CACHE.delete(first);
  }
  RAM_CACHE.set(k, { body, status, exp: Date.now() + ttlSec * 1000 });
}

/* ==================== 1. FIRESTORE EDGE CACHE (/fs/*) — ZERO 404 ==================== */
async function handleFirestoreEdgeProxy(request, url, ctx, origin) {
  const docPath = url.pathname.replace(/^\/fs\//, "").replace(/^\/+/, "");
  if (!docPath || docPath.indexOf(ALLOWED_PUBLIC_PREFIX) !== 0 || docPath.indexOf("..") !== -1) {
    return new Response(JSON.stringify({ error: "Public path only" }), {
      status: 403,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }

  const bypass = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const ttlSec = getFirestoreTtlSeconds(docPath);
  const cleanSearch = new URLSearchParams(url.searchParams);
  const clientApiKey = cleanSearch.get("key") || "";
  cleanSearch.delete("fresh");
  cleanSearch.delete("nocache");
  const cacheKeyStr = docPath + "?" + cleanSearch.toString();

  if (!bypass) {
    const hit = ramGet(cacheKeyStr);
    if (hit) {
      return new Response(hit.body, {
        status: hit.status,
        headers: corsHeaders(origin, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${ttlSec}, stale-while-revalidate=300`,
          "X-UG-Edge-Cache": "HIT-RAM"
        })
      });
    }
  }

  const edgeCache = caches.default;
  const edgeReq = new Request("https://ug-edge-cache.internal/" + encodeURIComponent(cacheKeyStr), { method: "GET" });
  if (!bypass && edgeCache) {
    try {
      const m = await edgeCache.match(edgeReq);
      if (m) {
        const t = await m.text();
        ramSet(cacheKeyStr, t, m.status, ttlSec);
        return new Response(t, {
          status: m.status,
          headers: corsHeaders(origin, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, max-age=${ttlSec}, stale-while-revalidate=300`,
            "X-UG-Edge-Cache": "HIT-EDGE"
          })
        });
      }
    } catch (e) {}
  }

  const upUrl = new URL(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${docPath}`);
  cleanSearch.forEach((v, k) => upUrl.searchParams.set(k, v));
  if (clientApiKey) upUrl.searchParams.set("key", clientApiKey);

  const up = await fetch(upUrl.toString(), {
    method: "GET",
    cf: bypass ? undefined : { cacheTtl: ttlSec, cacheEverything: true }
  });
  const bodyText = await up.text();

  if (up.ok || up.status === 404) {
    const storeTtl = up.status === 404 ? 15 : ttlSec;
    ramSet(cacheKeyStr, bodyText, up.status, storeTtl);
    if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(
        edgeCache.put(edgeReq, new Response(bodyText, {
          status: up.status,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, s-maxage=${storeTtl}, max-age=${storeTtl}`
          }
        })).catch(() => {})
      );
    }
  }

  return new Response(bodyText, {
    status: up.status,
    headers: corsHeaders(origin, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": up.ok ? `public, max-age=${ttlSec}, stale-while-revalidate=300` : "no-store",
      "X-UG-Edge-Cache": "MISS-LIVE"
    })
  });
}

/* ==================== 2. MULTI-KEY GEMINI AI PROXY (/stream व /) ==================== */
async function handleGeminiProxy(request, env, url, origin) {
  if (origin && !isAllowedOrigin(origin)) {
    return new Response(JSON.stringify({ error: "Forbidden Origin" }), {
      status: 403,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }

  // हल्का Anti-Abuse IP Rate Limit (60 req/min प्रति IP)
  const ip = request.headers.get("CF-Connecting-IP") || "anon";
  const now = Date.now();
  let rec = RATE_MAP.get(ip);
  if (!rec || now > rec.resetAt) {
    rec = { count: 1, resetAt: now + 60000 };
    if (RATE_MAP.size > 3000) RATE_MAP.clear();
    RATE_MAP.set(ip, rec);
  } else {
    rec.count++;
    if (rec.count > 60) {
      return new Response(JSON.stringify({ error: "Too Many Requests" }), {
        status: 429,
        headers: corsHeaders(origin, { "Content-Type": "application/json", "Retry-After": "30" })
      });
    }
  }

  const keys = getAllGeminiKeys(env);
  if (!keys.length) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY secret missing in Worker" }), {
      status: 500,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }

  const isStream = url.pathname.endsWith("/stream") || url.searchParams.get("stream") === "1";
  const body = await request.json();
  const model = encodeURIComponent((body && body.model) || "gemini-3.5-flash-lite");
  const payload = (body && body.payload) ? body.payload : body;
  const payloadStr = JSON.stringify(payload);

  const googleUrl = isStream
    ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const startIdx = (keyRoundRobin++) % keys.length;
  let lastResp = null;

  for (let attempt = 0; attempt < keys.length; attempt++) {
    const activeKey = keys[(startIdx + attempt) % keys.length];
    const up = await fetch(googleUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": activeKey },
      body: payloadStr
    });
    if ((up.status === 429 || up.status === 503) && attempt < keys.length - 1) {
      lastResp = up;
      continue;
    }
    if (isStream) {
      return new Response(up.body, {
        status: up.status,
        headers: corsHeaders(origin, {
          "Content-Type": up.headers.get("Content-Type") || "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache"
        })
      });
    }
    return new Response(await up.text(), {
      status: up.status,
      headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
    });
  }

  return new Response(lastResp ? await lastResp.text() : JSON.stringify({ error: "All Gemini keys busy" }), {
    status: lastResp ? lastResp.status : 429,
    headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
  });
}

/* ==================== 3. MAIN ROUTER (WEBSITE + /fs/* + /stream + /health) ==================== */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    // 1. Firestore Edge Cache Route (सभी 404 एरर 100% खत्म!)
    if (request.method === "GET" && url.pathname.startsWith("/fs/")) {
      return handleFirestoreEdgeProxy(request, url, ctx, origin);
    }

    // 2. हेल्थ चेक (/health)
    if (request.method === "GET" && (url.pathname === "/health" || url.pathname === "/api/health")) {
      const keys = getAllGeminiKeys(env);
      return new Response(JSON.stringify({
        ok: true,
        service: "Unlimited Gyan Unified Website + Edge Cache + Gemini Proxy v4",
        edgeFsRoute: "ACTIVE (/fs/*)",
        hasStaticAssetsBinding: Boolean(env && env.ASSETS),
        geminiKeysPoolCount: keys.length,
        apiKeySet: keys.length > 0 ? "YES (Ready)" : "NO",
        ramCachedDocs: RAM_CACHE.size
      }, null, 2), {
        status: 200,
        headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
      });
    }

    // 3. Gemini AI Proxy (POST /stream व POST /)
    if (request.method === "POST") {
      try {
        return await handleGeminiProxy(request, env, url, origin);
      } catch (err) {
        return new Response(JSON.stringify({ error: String(err && err.message ? err.message : err) }), {
          status: 500,
          headers: corsHeaders(origin, { "Content-Type": "application/json" })
        });
      }
    }

    // 4. मुख्य वेबसाइट (index.html व Static Assets) — पहले ASSETS से, अन्यथा GitHub Pages से ऑटो-सिंक!
    if (request.method === "GET") {
      if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
        const assetResp = await env.ASSETS.fetch(request);
        if (assetResp && assetResp.status !== 404) return assetResp;
      }

      // यदि Dashboard Editor से सीधे Deploy किया है (बिना ASSETS के), तो GitHub Pages की ताज़ा index.html दिखाएँ
      const targetPath = (url.pathname === "/" || url.pathname === "") ? "/index.html" : url.pathname;
      const ghResp = await fetch(GITHUB_SITE_ORIGIN + targetPath, {
        method: "GET",
        cf: { cacheTtl: 30, cacheEverything: true }
      });
      if (ghResp.ok) {
        const ct = ghResp.headers.get("Content-Type") || "text/html; charset=utf-8";
        return new Response(ghResp.body, {
          status: 200,
          headers: {
            "Content-Type": ct,
            "Cache-Control": "public, max-age=30, must-revalidate"
          }
        });
      }
      return new Response("Not Found", { status: 404 });
    }

    return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
      status: 405,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }
};
const PROJECT_ID = "unlimited-gyan1";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";
const GITHUB_SITE_ORIGIN = "https://unlimitedgyantest-create.github.io/unlimitedgyan";

const RAM_CACHE = new Map();
let keyRoundRobin = 0;

function corsHeaders(origin, extra) {
  return Object.assign({
    "Access-Control-Allow-Origin": origin || "*",
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-UG-Client, x-goog-api-key"
  }, extra || {});
}

function getAllGeminiKeys(env) {
  const keys = [];
  const add = (raw) => {
    if (!raw) return;
    String(raw).split(/[\s,;]+/).forEach((k) => {
      const c = k.trim();
      if (c.length > 12 && keys.indexOf(c) === -1) keys.push(c);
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

async function handleFirestoreEdgeProxy(url, origin) {
  const docPath = url.pathname.replace(/^\/fs\//, "").replace(/^\/+/, "");
  if (!docPath || docPath.indexOf(ALLOWED_PUBLIC_PREFIX) !== 0 || docPath.indexOf("..") !== -1) {
    return new Response(JSON.stringify({ error: "Public path only" }), {
      status: 403,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }

  const bypass = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const ttlSec = docPath.indexOf("chunk_") !== -1 ? 300 : 30;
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
        headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
      });
    }
  }

  const upUrl = new URL(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${docPath}`);
  cleanSearch.forEach((v, k) => upUrl.searchParams.set(k, v));
  if (clientApiKey) upUrl.searchParams.set("key", clientApiKey);

  const up = await fetch(upUrl.toString(), { method: "GET" });
  const bodyText = await up.text();
  if ((up.ok || up.status === 404) && bodyText.length < 900 * 1024) {
    if (RAM_CACHE.size > 150) RAM_CACHE.clear();
    RAM_CACHE.set(cacheKey, { body: bodyText, status: up.status, exp: Date.now() + ttlSec * 1000 });
  }

  return new Response(bodyText, {
    status: up.status,
    headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
  });
}

async function handleGeminiProxy(request, env, url, origin) {
  const keys = getAllGeminiKeys(env);
  if (!keys.length) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY secret missing in Cloudflare Worker" }), {
      status: 500,
      headers: corsHeaders(origin, { "Content-Type": "application/json" })
    });
  }

  const isStream = url.pathname.endsWith("/stream") || url.searchParams.get("stream") === "1";
  const rawBody = await request.text();
  const body = JSON.parse(rawBody);
  const model = encodeURIComponent((body && body.model) || "gemini-3.5-flash-lite");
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
      headers: { "Content-Type": "application/json", "x-goog-api-key": activeKey },
      body: payloadStr
    });
    if ((up.status === 429 || up.status === 503) && i < keys.length - 1) {
      lastResp = up;
      continue;
    }
    if (isStream) {
      return new Response(up.body, {
        status: up.status,
        headers: corsHeaders(origin, {
          "Content-Type": up.headers.get("Content-Type") || "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache"
        })
      });
    }
    return new Response(await up.text(), {
      status: up.status,
      headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
    });
  }

  return new Response(lastResp ? await lastResp.text() : JSON.stringify({ error: "All Gemini keys busy" }), {
    status: lastResp ? lastResp.status : 429,
    headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method === "GET" && url.pathname.startsWith("/fs/")) {
      return handleFirestoreEdgeProxy(url, origin);
    }
    if (request.method === "GET" && (url.pathname === "/health" || url.pathname === "/api/health")) {
      const keys = getAllGeminiKeys(env);
      return new Response(JSON.stringify({
        ok: true,
        apiKeySet: keys.length > 0 ? "YES (Ready)" : "NO (Cloudflare में GEMINI_API_KEY जोड़ें)"
      }, null, 2), {
        status: 200,
        headers: corsHeaders(origin, { "Content-Type": "application/json; charset=utf-8" })
      });
    }
    if (request.method === "POST") {
      try {
        return await handleGeminiProxy(request, env, url, origin);
      } catch (err) {
        return new Response(JSON.stringify({ error: String(err && err.message ? err.message : err) }), {
          status: 500,
          headers: corsHeaders(origin, { "Content-Type": "application/json" })
        });
      }
    }
    if (request.method === "GET") {
      if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
        const assetResp = await env.ASSETS.fetch(request);
        if (assetResp && assetResp.status !== 404) return assetResp;
      }
      const targetPath = (url.pathname === "/" || url.pathname === "") ? "/index.html" : url.pathname;
      const ghResp = await fetch(GITHUB_SITE_ORIGIN + targetPath);
      if (ghResp.ok) {
        return new Response(ghResp.body, {
          status: 200,
          headers: { "Content-Type": ghResp.headers.get("Content-Type") || "text/html; charset=utf-8" }
        });
      }
    }
    return new Response("Not Found", { status: 404 });
  }
};
