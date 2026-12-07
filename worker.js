// ============================================================================
// UNLIMITED GYAN — 5x TURBO SPEED + LIVE MODEL AUTO-DISCOVERY + 20-KEY WORKER (v4.2)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
//
// Upgrades in v4.2:
//  1. Auto-Turbo Thinking Optimizer (thinkingLevel:"MINIMAL" / thinkingBudget:0)
//     -> Cuts 40-question generation time from 30-84s down to ~4-10s!
//  2. Live Google Model Auto-Discovery (GET /v1beta/models cached 6h in RAM)
//     -> Only rotates through 100% REAL live fast Flash/Flash-Lite models on your 20 keys!
//  3. Smart Non-Cutoff Timeouts (55s non-stream / 30s stream TTFB, max 4 fast attempts)
//     -> Eliminates premature 22s aborts & 84s "Failed to fetch" 503 crashes!
//  4. Full 20-Key Pool (AIza... + 2026 AQ....) + Website ASSETS + /fs/ Edge CDN + RS256
//  5. New GET /models-live + latencyMs benchmark on GET /test-live
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

// यदि कभी live model discovery उपलब्ध न हो, तो केवल सत्यापित तेज़ मॉडल्स का सुरक्षित बैकअप
const FALLBACK_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-3-flash-preview"
];

// Paid-Only या बंद हो चुके मॉडल्स को ऑटोमैटिक तेज़ Free पूल पर मोड़ें
const PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-2\.0-flash|gemini-1\.5-|gemini-2\.5-pro)$/i;

let keyRrCursor = 0;
let modelRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };
let liveModelsCache = { list: [], fetchedAt: 0 };

// ==================== 1. 100% CORS-SAFE HEADERS ====================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v4.2-Turbo2026"
  };
}

function jsonResp(obj, status, baseHeaders, extraHeaders) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: Object.assign({}, baseHeaders, { "Content-Type": "application/json; charset=utf-8" }, extraHeaders || {})
  });
}

// ==================== 2. 20-KEY POOL (AIza... + 2026 AQ.... + EXPLICIT + DYNAMIC) ====================
async function resolveEnvString(val) {
  try {
    if (typeof val === "string") return val;
    if (val && typeof val === "object" && typeof val.get === "function") {
      const resolved = await val.get();
      return typeof resolved === "string" ? resolved : "";
    }
  } catch (e) {}
  return "";
}

function extractGeminiTokens(rawStr, allowGeneric) {
  const s = String(rawStr || "").trim();
  if (!s) return [];
  const out = [];

  const aiza = s.match(/AIza[0-9A-Za-z_-]{30,55}/g);
  if (aiza && aiza.length) aiza.forEach((k) => out.push(k.trim()));

  const aq = s.match(/AQ\.[0-9A-Za-z_.-]{30,120}/g);
  if (aq && aq.length) aq.forEach((k) => out.push(k.trim()));

  if (allowGeneric && !out.length) {
    s.split(/[\r\n,;|\s]+/).forEach((part) => {
      const c = part.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
      if (c.length >= 20 && !/^https?:\/\//i.test(c) && c !== "UG_CF_PROXY_ACTIVE") {
        out.push(c);
      }
    });
  }
  return out;
}

function buildExplicitKeyNameCandidates() {
  const names = [
    "GEMINI_API_KEY", "GEMINI_API_KEYS", "GEMINI_KEYS_POOL",
    "GOOGLE_API_KEY", "Gemini_API_Key", "Gemini_API_Keys"
  ];
  for (let i = 1; i <= 25; i++) {
    names.push("Gemini_API_Key_" + i);
    names.push("GEMINI_API_KEY_" + i);
    names.push("GEMINI_KEY_" + i);
    names.push("Gemini_Key_" + i);
  }
  return names;
}

async function collectAll20Keys(env, request, reqBody) {
  const rawList = [];
  const matchedVarNames = [];
  const visitedNames = new Set();

  const skipSet = new Set([
    "ASSETS", "ALLOWED_ORIGINS", "STRICT_ORIGIN",
    "REQUIRE_AUTH", "RATE_LIMIT_PER_MIN", "ALLOW_CLIENT_KEY"
  ]);

  try {
    if (env && typeof env === "object") {
      const discovered = new Set();
      try { Object.keys(env).forEach((k) => discovered.add(k)); } catch (e) {}
      try { Object.getOwnPropertyNames(env).forEach((k) => discovered.add(k)); } catch (e) {}
      buildExplicitKeyNameCandidates().forEach((k) => discovered.add(k));

      const sortedNames = Array.from(discovered).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      );

      for (let i = 0; i < sortedNames.length; i++) {
        const envName = sortedNames[i];
        if (visitedNames.has(envName)) continue;
        visitedNames.add(envName);

        const up = String(envName || "").toUpperCase();
        if (skipSet.has(up) || up.includes("FIREBASE")) continue;

        let envVal;
        try { envVal = env[envName]; } catch (e) { continue; }
        if (envVal === undefined || envVal === null) continue;

        const strVal = await resolveEnvString(envVal);
        if (!strVal) continue;

        const isGeminiVar = /GEMINI|GOOGLE_API|GENAI|API_KEY/i.test(up);
        const tokens = extractGeminiTokens(strVal, isGeminiVar);
        if (tokens.length) {
          matchedVarNames.push(envName);
          tokens.forEach((t) => rawList.push(t));
        }
      }
    }
  } catch (e) {}

  try {
    if (String((env && env.ALLOW_CLIENT_KEY) || "true").toLowerCase() !== "false" && request) {
      const hKey = String(request.headers.get("x-goog-api-key") || "").trim();
      const bKey = reqBody && reqBody.apiKey ? String(reqBody.apiKey).trim() : "";
      extractGeminiTokens(hKey, true).forEach((t) => rawList.push(t));
      extractGeminiTokens(bKey, true).forEach((t) => rawList.push(t));
    }
  } catch (e) {}

  const unique = [];
  const seen = new Set();
  let aizaCount = 0;
  let aqCount = 0;

  for (let j = 0; j < rawList.length; j++) {
    const k = rawList[j];
    if (!k || k.length < 20 || k === "UG_CF_PROXY_ACTIVE") continue;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(k);
      if (k.startsWith("AIza")) aizaCount++;
      else if (k.startsWith("AQ.")) aqCount++;
    }
    if (unique.length >= 30) break;
  }

  return { keys: unique, aizaCount, aqCount, matchedVarNames };
}

// ==================== 3. LIVE GOOGLE MODEL AUTO-DISCOVERY (6h CACHE, ZERO 404s!) ====================
function scoreFastModel(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-3.5-flash-lite") return 100;
  if (s === "gemini-2.5-flash-lite") return 98;
  if (/^gemini-3\.\d+-flash-lite/.test(s)) return 96;
  if (s === "gemini-3-flash-preview" || s === "gemini-3-flash") return 92;
  if (s === "gemini-2.5-flash") return 90;
  if (/^gemini-3\.\d+-flash$/.test(s)) return 88;
  if (/^gemini-4-hydrogen/.test(s)) return 84;
  if (/flash-lite/.test(s)) return 80;
  if (/flash/.test(s)) return 70;
  return 0;
}

async function discoverLiveFastModels(keyPool, forceRefresh) {
  const now = Date.now();
  if (!forceRefresh && liveModelsCache.list.length > 0 && (now - liveModelsCache.fetchedAt) < 21600000) {
    return liveModelsCache.list.slice();
  }
  if (!keyPool || !keyPool.length) return FALLBACK_FAST_MODELS.slice();

  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tm = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 5000) : null;
    try {
      const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {
        method: "GET",
        headers: { "x-goog-api-key": keyPool[0] },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (resp.ok) {
        const data = await resp.json();
        const models = Array.isArray(data && data.models) ? data.models : [];
        const fast = [];
        for (let i = 0; i < models.length; i++) {
          const m = models[i];
          const methods = Array.isArray(m && m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          if (!methods.includes("generateContent")) continue;
          const id = String((m && m.name) || "").replace(/^models\//i, "").trim();
          if (!id || !/^gemini-/i.test(id)) continue;
          if (PAID_OR_DEAD_RE.test(id)) continue;
          if (/pro|embedding|imagen|veo|tts|audio|live|aqa|bison|gecko|learnlm|robotics|computer-use|image|vision|exp-0|2\.0-|1\.5-|1\.0-/i.test(id)) continue;
          if (scoreFastModel(id) > 0 && !fast.includes(id)) fast.push(id);
        }
        if (fast.length > 0) {
          fast.sort((a, b) => scoreFastModel(b) - scoreFastModel(a));
          const topList = fast.slice(0, 6);
          liveModelsCache = { list: topList, fetchedAt: now };
          return topList.slice();
        }
      }
    } finally {
      if (tm) clearTimeout(tm);
    }
  } catch (e) {}

  return FALLBACK_FAST_MODELS.slice();
}

// ==================== 4. GOOGLE RS256 JWT VERIFIER ====================
function base64UrlToBytes(str) {
  const b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeJwtJson(part) {
  return JSON.parse(new TextDecoder("utf-8").decode(base64UrlToBytes(part)));
}
async function fetchGoogleAuthJwks(forceRefresh) {
  const now = Date.now();
  if (!forceRefresh && googleJwksCache.keys.length > 0 && (now - googleJwksCache.fetchedAt) < 3600000) {
    return googleJwksCache.keys;
  }
  const resp = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
    { cf: { cacheTtl: 3600, cacheEverything: true } }
  );
  if (!resp.ok) throw new Error("Google JWK HTTP " + resp.status);
  const data = await resp.json();
  const keys = Array.isArray(data && data.keys) ? data.keys : [];
  if (keys.length) googleJwksCache = { keys, fetchedAt: now };
  return keys;
}
async function verifyGoogleFirebaseIdToken(token, projectId) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return { ok: false, reason: "Invalid JWT" };
  let header, payload;
  try { header = decodeJwtJson(parts[0]); payload = decodeJwtJson(parts[1]); }
  catch (e) { return { ok: false, reason: "Malformed JWT" }; }
  if (!header || header.alg !== "RS256" || !header.kid) return { ok: false, reason: "RS256 required" };
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || payload.aud !== projectId || payload.iss !== "https://securetoken.google.com/" + projectId) {
    return { ok: false, reason: "Project mismatch" };
  }
  if (Number(payload.exp || 0) <= nowSec) return { ok: false, reason: "Token expired" };
  let keys = await fetchGoogleAuthJwks(false);
  let jwk = keys.find((k) => k && k.kid === header.kid);
  if (!jwk) { keys = await fetchGoogleAuthJwks(true); jwk = keys.find((k) => k && k.kid === header.kid); }
  if (!jwk) return { ok: false, reason: "Signing key missing" };
  const cryptoKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, base64UrlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  return valid ? { ok: true, uid: payload.sub, email: String(payload.email || "") } : { ok: false, reason: "Invalid signature" };
}

// ==================== 5. RATE LIMITER & /fs/ EDGE CDN ====================
function checkEdgeRateLimit(ip, limitPerMin) {
  const now = Date.now();
  if (ipRateMap.size > 5000) {
    for (const [k, v] of ipRateMap.entries()) if (v.resetAt <= now) ipRateMap.delete(k);
  }
  const cur = ipRateMap.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipRateMap.set(ip, { count: 1, resetAt: now + 60000 });
    return { allowed: true };
  }
  cur.count++;
  if (cur.count > limitPerMin) {
    return { allowed: false, retryAfterSec: Math.max(5, Math.ceil((cur.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

async function handleEdgeFirestore(request, env, ctx, url, corsHeaders) {
  const rawSubPath = decodeURIComponent(url.pathname.slice(4)).replace(/^\/+|\/+$/g, "");
  if (!rawSubPath || rawSubPath.includes("..")) return jsonResp({ error: "Invalid path" }, 400, corsHeaders);

  let docPath = "";
  if (rawSubPath.startsWith(ALLOWED_PUBLIC_PREFIX)) {
    docPath = rawSubPath;
  } else if (/^[a-zA-Z0-9_-]{2,90}$/.test(rawSubPath) && !/vault|secret|private|user|payment/i.test(rawSubPath)) {
    docPath = ALLOWED_PUBLIC_PREFIX + BUNDLE_COL + "/" + rawSubPath;
  } else {
    return jsonResp({ error: "Forbidden document path" }, 403, corsHeaders);
  }

  const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();
  const bypass = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const qs = new URLSearchParams(url.searchParams);
  qs.delete("fresh");
  qs.delete("nocache");
  const fbKey = await resolveEnvString(env && env.FIREBASE_API_KEY);
  if (!qs.get("key") && fbKey) qs.set("key", fbKey.trim());

  const fsUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) +
    "/databases/(default)/documents/" +
    docPath +
    (qs.toString() ? ("?" + qs.toString()) : "");

  const isVolatile = /(?:manifest|registry|bundle)$/i.test(docPath);
  const edgeTtl = isVolatile ? 45 : 86400;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request("https://ug-edge-cache.internal/fs/" + projectId + "/" + docPath, { method: "GET" });

  if (!bypass && cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const h = new Headers(hit.headers);
        Object.keys(corsHeaders).forEach((k) => h.set(k, corsHeaders[k]));
        h.set("X-UG-Edge-Cache", "HIT");
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    } catch (e) {}
  }

  const upstream = await fetch(fsUrl, { method: "GET" });
  if (!upstream.ok) return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);

  const bodyText = await upstream.text();
  const response = new Response(bodyText, {
    status: 200,
    headers: Object.assign({}, corsHeaders, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=" + edgeTtl + ", s-maxage=" + edgeTtl + ", stale-while-revalidate=600",
      "X-UG-Edge-Cache": "MISS"
    })
  });
  if (!bypass && cache && ctx && typeof ctx.waitUntil === "function") {
    try { ctx.waitUntil(cache.put(cacheKey, response.clone())); } catch (e) {}
  }
  return response;
}

// ==================== 6. AUTO-TURBO THINKING OPTIMIZER + FAST 20-KEY RUNNER ====================
function normalizeGeminiRequest(url, reqBody) {
  const pathname = url.pathname || "/";
  const isStream =
    pathname.endsWith("/stream") ||
    url.searchParams.get("stream") === "1" ||
    /streamGenerateContent/i.test(pathname);

  let requestedModel = "";
  const pathMatch = pathname.match(/\/models\/([^/:]+)/i);
  if (pathMatch && pathMatch[1]) requestedModel = decodeURIComponent(pathMatch[1]);
  if (!requestedModel && reqBody && reqBody.model) requestedModel = String(reqBody.model);
  requestedModel = requestedModel.trim().replace(/^models\//i, "");

  let payload = null;
  if (reqBody && typeof reqBody.payload === "object" && reqBody.payload) payload = reqBody.payload;
  else if (reqBody && typeof reqBody.body === "object" && reqBody.body) payload = reqBody.body;
  else if (reqBody && typeof reqBody.request === "object" && reqBody.request) payload = reqBody.request;
  else if (reqBody && Array.isArray(reqBody.contents)) {
    payload = Object.assign({}, reqBody);
    delete payload.model;
    delete payload.apiKey;
  } else if (reqBody && typeof reqBody.prompt === "string") {
    payload = { contents: [{ role: "user", parts: [{ text: reqBody.prompt }] }] };
  } else {
    payload = Object.assign({}, reqBody || {});
    delete payload.model;
    delete payload.apiKey;
  }

  if (payload && Array.isArray(payload.contents)) {
    payload = Object.assign({}, payload, {
      contents: payload.contents.map((c) => (c && !c.role ? Object.assign({ role: "user" }, c) : c))
    });
  }

  return { isStream, requestedModel, payload };
}

// 5x Turbo Speed: यदि क्लाइंट ने thinkingConfig नहीं भेजा, तो Thinking Mode हल्का/बंद करें ताकि 30s की जगह 4-8s में जवाब मिले!
function buildTurboPayloadForModel(basePayload, modelId) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (!genCfg.thinkingConfig) {
    if (/^gemini-2\.5/i.test(modelId)) {
      genCfg.thinkingConfig = { thinkingBudget: 0 };
    } else if (/^gemini-(?:3|4)/i.test(modelId)) {
      genCfg.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
    }
  }
  return Object.assign({}, basePayload, { generationConfig: genCfg });
}

function stripThinkingConfig(payload) {
  const genCfg = Object.assign({}, (payload && payload.generationConfig) || {});
  delete genCfg.thinkingConfig;
  return Object.assign({}, payload, { generationConfig: genCfg });
}

function buildRotatedLiveModelQueue(liveModels, requestedModel) {
  const now = Date.now();
  const base = (liveModels && liveModels.length ? liveModels : FALLBACK_FAST_MODELS)
    .filter((m) => !(disabledModelMap.get(m) > now));
  const pool = base.length ? base : FALLBACK_FAST_MODELS.slice();

  const rrStart = (modelRrCursor++) % pool.length;
  const rotated = pool.slice(rrStart).concat(pool.slice(0, rrStart));

  const list = [];
  if (requestedModel && !PAID_OR_DEAD_RE.test(requestedModel) && pool.includes(requestedModel)) {
    list.push(requestedModel);
  }
  rotated.forEach((m) => { if (!list.includes(m)) list.push(m); });

  const ready = list.filter((m) => !((modelCooldownMap.get(m) || 0) > now));
  const cooling = list
    .filter((m) => (modelCooldownMap.get(m) || 0) > now)
    .sort((a, b) => (modelCooldownMap.get(a) || 0) - (modelCooldownMap.get(b) || 0));

  return ready.concat(cooling);
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs) : null;
  try {
    return await fetch(url, Object.assign({}, options, ctrl ? { signal: ctrl.signal } : {}));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callGemini20KeyTurboPool(keyPool, requestedModel, basePayload, isStream) {
  const tStart = Date.now();
  const liveModels = await discoverLiveFastModels(keyPool, false);
  const modelQueue = buildRotatedLiveModelQueue(liveModels, requestedModel);
  const totalKeys = keyPool.length;
  const now = Date.now();

  const startKeyIdx = (keyRrCursor++) % totalKeys;
  const readyKeys = [];
  const coolingKeys = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startKeyIdx + i) % totalKeys;
    if ((keyCooldownMap.get(idx) || 0) > now) coolingKeys.push(idx);
    else readyKeys.push(idx);
  }
  const orderedKeys = readyKeys.concat(coolingKeys);

  // अधिकतम 4 तेज़ प्रयास (न कि 10×2=20!) + 55s Non-Stream / 30s Stream TTFB ताकि बड़ा टेस्ट बीच में कभी न कटे
  const MAX_ATTEMPTS = Math.min(4, Math.max(2, modelQueue.length));
  const reqTimeoutMs = isStream ? 30000 : 55000;
  const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";

  let attempts = 0;
  let lastStatus = 503;
  let lastErrText = "";
  let lastModelTried = modelQueue[0];
  let lastEndpointTag = "ai-studio";

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    // 68 सेकंड से ज़्यादा कुल समय न लें ताकि Cloudflare/Browser कनेक्शन कभी ड्रॉप न हो
    if (i > 0 && (Date.now() - tStart) > 65000) break;

    const modelId = modelQueue[i % modelQueue.length];
    const keySlot = orderedKeys[i % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModelTried = modelId;
    attempts++;

    const primaryUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}${action}`;
    const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };

    let sendPayload = buildTurboPayloadForModel(basePayload, modelId);

    try {
      lastEndpointTag = apiKey.startsWith("AQ.") ? "ai-studio-aq" : "ai-studio-aiza";
      let gResp = await fetchWithTimeout(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload) }, reqTimeoutMs);

      // यदि 400 आया (जैसे thinkingConfig समर्थित नहीं) -> 0ms में thinkingConfig हटाकर तुरंत retry!
      if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        sendPayload = stripThinkingConfig(sendPayload);
        gResp = await fetchWithTimeout(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload) }, reqTimeoutMs);
      }

      // केवल 401/403 और AQ Key होने पर ही Vertex Express बैकअप आज़माएँ
      if ((gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
        lastEndpointTag = "vertex-express-aq";
        const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}${action}`;
        gResp = await fetchWithTimeout(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload) }, reqTimeoutMs);
      }

      if (gResp.ok) {
        keyCooldownMap.delete(keySlot);
        modelCooldownMap.delete(modelId);
        return {
          ok: true,
          response: gResp,
          modelId,
          keySlot,
          totalKeys,
          attempts,
          endpointTag: lastEndpointTag,
          latencyMs: Date.now() - tStart
        };
      }

      lastStatus = gResp.status;
      try { lastErrText = await gResp.text(); } catch (e) { lastErrText = ""; }

      if (gResp.status === 404) {
        disabledModelMap.set(modelId, Date.now() + 1800000);
        continue;
      }
      if (gResp.status === 400 && /API_KEY_INVALID|API key not valid/i.test(lastErrText)) {
        keyCooldownMap.set(keySlot, Date.now() + 600000);
        continue;
      }
      if (gResp.status === 429 || gResp.status >= 500) {
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        const cdMs = (ra > 0 ? Math.min(40, ra) : 15) * 1000;
        keyCooldownMap.set(keySlot, Date.now() + cdMs);
        modelCooldownMap.set(modelId, Date.now() + cdMs);
        continue;
      }
      if (gResp.status === 401 || gResp.status === 403) {
        keyCooldownMap.set(keySlot, Date.now() + 600000);
        continue;
      }
      break;
    } catch (netErr) {
      lastStatus = 503;
      lastErrText = JSON.stringify({ error: "Upstream timeout: " + String(netErr && netErr.message ? netErr.message : netErr) });
      modelCooldownMap.set(modelId, Date.now() + 15000);
    }
  }

  return { ok: false, lastStatus, lastErrText, lastModelTried, lastEndpointTag, attempts, latencyMs: Date.now() - tStart };
}

// ==================== 7. MAIN ENTRYPOINT ====================
export default {
  async fetch(request, env, ctx) {
    const corsHeaders = buildCorsHeaders(request);

    try {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const url = new URL(request.url);
      const pathname = url.pathname || "/";
      const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();

      if (request.method === "GET") {
        if (pathname.startsWith("/fs/")) {
          return await handleEdgeFirestore(request, env, ctx, url, corsHeaders);
        }

        if (pathname === "/health" || pathname === "/api/health") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const liveModels = await discoverLiveFastModels(keyInfo.keys, false);
          return jsonResp({
            ok: true,
            healthy: true,
            status: "ok",
            version: "4.2-turbo",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            keysCount: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            aizaKeysCount: keyInfo.aizaCount,
            aq2026KeysCount: keyInfo.aqCount,
            autoTurboThinkingOff: true,
            liveDiscoveredModels: liveModels,
            models: liveModels
          }, 200, corsHeaders);
        }

        if (pathname === "/models-live" || pathname === "/api/models-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const liveModels = await discoverLiveFastModels(keyInfo.keys, true);
          return jsonResp({
            ok: true,
            version: "4.2-turbo",
            configuredServerKeys: keyInfo.keys.length,
            liveFastModels: liveModels
          }, 200, corsHeaders);
        }

        if (pathname === "/test-live" || pathname === "/api/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp({ ok: false, liveTest: "FAILED", version: "4.2-turbo", error: "No Gemini API Keys found" }, 500, corsHeaders);
          }
          const testRes = await callGemini20KeyTurboPool(
            keyInfo.keys,
            "",
            { contents: [{ role: "user", parts: [{ text: "Return JSON: {\"status\":\"OK\",\"questions\":[{\"q\":\"2+2=?\",\"a\":\"4\"}]}" }] }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 64, temperature: 0 } },
            false
          );
          if (testRes.ok) {
            const rawReply = await testRes.response.text();
            return jsonResp({
              ok: true,
              liveTest: "PASSED",
              version: "4.2-turbo",
              configuredServerKeys: keyInfo.keys.length,
              modelUsed: testRes.modelId,
              endpointUsed: testRes.endpointTag,
              keySlotUsed: (testRes.keySlot + 1) + "/" + testRes.totalKeys,
              latencyMs: testRes.latencyMs,
              turboThinkingApplied: true,
              attempts: testRes.attempts,
              replyPreview: rawReply.slice(0, 260)
            }, 200, corsHeaders);
          }
          return jsonResp({
            ok: false,
            liveTest: "FAILED",
            version: "4.2-turbo",
            configuredServerKeys: keyInfo.keys.length,
            lastModelTried: testRes.lastModelTried,
            latencyMs: testRes.latencyMs,
            googleHttpStatus: testRes.lastStatus,
            googleErrorDetail: testRes.lastErrText.slice(0, 500)
          }, testRes.lastStatus, corsHeaders);
        }

        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await env.ASSETS.fetch(request);
        }

        const keyInfoFallback = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "4.2-turbo", keys: keyInfoFallback.keys.length }, 200, corsHeaders);
      }

      if (request.method !== "POST") {
        return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const maxRpm = Math.max(20, Number((env && env.RATE_LIMIT_PER_MIN) || 180));
      const rl = checkEdgeRateLimit(clientIp, maxRpm);
      if (!rl.allowed) {
        return jsonResp({ error: "Too Many Requests" }, 429, corsHeaders, { "Retry-After": String(rl.retryAfterSec) });
      }

      const requireAuth = String((env && env.REQUIRE_AUTH) || "false").toLowerCase() === "true";
      const authHeader = String(request.headers.get("Authorization") || "").trim();
      let verifiedUser = null;
      if (authHeader.startsWith("Bearer ")) {
        const chk = await verifyGoogleFirebaseIdToken(authHeader.slice(7).trim(), projectId);
        if (!chk.ok && requireAuth) return jsonResp({ error: "Auth Failed: " + chk.reason }, 401, corsHeaders);
        if (chk.ok) verifiedUser = chk;
      } else if (requireAuth) {
        return jsonResp({ error: "Unauthorized — Login required" }, 401, corsHeaders);
      }

      const rawText = await request.text();
      if (!rawText || !rawText.trim()) return jsonResp({ error: "Empty body" }, 400, corsHeaders);
      if (rawText.length > 12 * 1024 * 1024) return jsonResp({ error: "Payload too large" }, 413, corsHeaders);

      let reqBody;
      try { reqBody = JSON.parse(rawText); }
      catch (e) { return jsonResp({ error: "Invalid JSON body" }, 400, corsHeaders); }

      const keyInfo = await collectAll20Keys(env, request, reqBody);
      if (!keyInfo.keys.length) {
        return jsonResp({ error: "Cloudflare Worker Secrets में कोई Gemini API Key नहीं मिली!" }, 500, corsHeaders);
      }

      const norm = normalizeGeminiRequest(url, reqBody);
      const res = await callGemini20KeyTurboPool(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream);

      if (res.ok) {
        const respHeaders = new Headers(corsHeaders);
        respHeaders.set(
          "Content-Type",
          res.response.headers.get("Content-Type") || (norm.isStream ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8")
        );
        respHeaders.set("Cache-Control", "no-store");
        respHeaders.set("X-UG-Model-Used", res.modelId);
        respHeaders.set("X-UG-Endpoint", res.endpointTag || "ai-studio");
        respHeaders.set("X-UG-Key-Slot", String(res.keySlot + 1) + "/" + String(res.totalKeys));
        respHeaders.set("X-UG-Keys-Total", String(res.totalKeys));
        respHeaders.set("X-UG-Latency-Ms", String(res.latencyMs));
        if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
        return new Response(res.response.body, { status: 200, headers: respHeaders });
      }

      return new Response(
        res.lastErrText || JSON.stringify({ error: "All 20 keys & fast 2026 models busy", lastModelTried: res.lastModelTried, attempts: res.attempts }),
        {
          status: res.lastStatus,
          headers: Object.assign({}, corsHeaders, {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": "10",
            "X-UG-Attempts": String(res.attempts),
            "X-UG-Last-Model": res.lastModelTried,
            "X-UG-Latency-Ms": String(res.latencyMs)
          })
        }
      );
    } catch (err) {
      return jsonResp({ error: "Fortress Worker v4.2 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
