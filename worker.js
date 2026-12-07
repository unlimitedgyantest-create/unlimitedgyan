// ============================================================================
// UNLIMITED GYAN — FORTRESS + ASSETS + 20-KEY AUTO-2026 GEMINI WORKER (v4.1)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
//
// Upgrades in v4.1:
//  1. Supports BOTH Traditional `AIza...` AND 2026 Google `AQ....` (AQ.Ab8RN6...) Keys!
//  2. Explicit + Dynamic 25-Key Reader (Gemini_API_Key_1..25, GEMINI_API_KEY_1..25,
//     GEMINI_KEY_1..25, GEMINI_API_KEYS, GEMINI_KEYS_POOL + Secrets Store `.get()`)
//  3. Dual Google Endpoint Auto-Fallback for `AQ.` Keys:
//     generativelanguage.googleapis.com (x-goog-api-key) -> aiplatform.googleapis.com Express
//  4. Website Hosting Safe (`env.ASSETS.fetch(request)`), /fs/ Zero-Lag Edge CDN,
//     Automatic 2026 Free Model Rotation, Google RS256 Auth & 100% CORS-Safe
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

// 2026 के सत्यापित Free-Tier Google Gemini मॉडल्स (Auto-Rotation Pool)
const FREE_2026_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen",
  "gemini-3-flash-preview",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash"
];

// Paid-Only या बंद हो चुके मॉडल्स को ऑटोमैटिक 2026 Free Pool पर मोड़ें
const PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-2\.0-flash|gemini-1\.5-|gemini-2\.5-pro)$/i;

let keyRrCursor = 0;
let modelRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };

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
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v4.1-Auto2026-AQ"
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

  // 1) पारंपरिक Google AI Studio Keys (AIza...)
  const aiza = s.match(/AIza[0-9A-Za-z_-]{30,55}/g);
  if (aiza && aiza.length) aiza.forEach((k) => out.push(k.trim()));

  // 2) नए 2026 Google Gemini / Vertex Express Keys (AQ.Ab8RN6... या AQ....)
  const aq = s.match(/AQ\.[0-9A-Za-z_.-]{30,120}/g);
  if (aq && aq.length) aq.forEach((k) => out.push(k.trim()));

  // 3) यदि स्पष्ट Gemini Secret वेरिएबल है और कोई अन्य टोकन फ़ॉर्मेट है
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
    "GEMINI_API_KEY",
    "GEMINI_API_KEYS",
    "GEMINI_KEYS_POOL",
    "GOOGLE_API_KEY",
    "Gemini_API_Key",
    "Gemini_API_Keys"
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
  const envSafeDiag = [];
  const visitedNames = new Set();

  const skipSet = new Set([
    "ASSETS",
    "ALLOWED_ORIGINS",
    "STRICT_ORIGIN",
    "REQUIRE_AUTH",
    "RATE_LIMIT_PER_MIN",
    "ALLOW_CLIENT_KEY"
  ]);

  try {
    if (env && typeof env === "object") {
      // A) पहले सभी Dynamic Properties (Object.keys + getOwnPropertyNames + for..in) इकट्ठा करें
      const discovered = new Set();
      try { Object.keys(env).forEach((k) => discovered.add(k)); } catch (e) {}
      try { Object.getOwnPropertyNames(env).forEach((k) => discovered.add(k)); } catch (e) {}
      try { for (const k in env) discovered.add(k); } catch (e) {}
      // B) Explicit नाम भी हमेशा जोड़ें (जैसे Gemini_API_Key_1 .. 25)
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
        if (envSafeDiag.length < 25) {
          envSafeDiag.push(
            envName + ":" + (strVal ? ("len=" + strVal.length + ",pre=" + strVal.slice(0, 4)) : typeof envVal)
          );
        }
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

  return { keys: unique, aizaCount, aqCount, matchedVarNames, envSafeDiag };
}

// ==================== 3. GOOGLE RS256 JWT VERIFIER (OPTIONAL / STRICT) ====================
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

// ==================== 4. RATE LIMITER & DUAL-FORMAT /fs/ EDGE CDN CACHE ====================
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
  if (!rawSubPath || rawSubPath.includes("..")) {
    return jsonResp({ error: "Invalid path" }, 400, corsHeaders);
  }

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
  if (!upstream.ok) {
    return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);
  }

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

// ==================== 5. UNIVERSAL AUTO-2026 MODEL ROTATION & DUAL-ENDPOINT RUNNER ====================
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

  // Vertex Express व Gemini दोनों के लिए contents में role: "user" सुनिश्चित करें
  if (payload && Array.isArray(payload.contents)) {
    payload = Object.assign({}, payload, {
      contents: payload.contents.map((c) => (c && !c.role ? Object.assign({ role: "user" }, c) : c))
    });
  }

  return { isStream, requestedModel, payload };
}

function buildRotated2026ModelQueue(requestedModel) {
  const now = Date.now();
  const activeFree = FREE_2026_MODELS.filter((m) => !(disabledModelMap.get(m) > now));
  const pool = activeFree.length ? activeFree : FREE_2026_MODELS.slice();
  const rrStart = (modelRrCursor++) % pool.length;
  const rotated = pool.slice(rrStart).concat(pool.slice(0, rrStart));

  const list = [];
  const isRequestedFresh2026 =
    requestedModel &&
    !PAID_OR_DEAD_RE.test(requestedModel) &&
    /^gemini-(?:3|4)/i.test(requestedModel) &&
    !(disabledModelMap.get(requestedModel) > now);

  if (isRequestedFresh2026) list.push(requestedModel);
  rotated.forEach((m) => { if (!list.includes(m)) list.push(m); });
  if (requestedModel && !PAID_OR_DEAD_RE.test(requestedModel) && !list.includes(requestedModel)) {
    list.push(requestedModel);
  }

  const ready = list.filter((m) => !((modelCooldownMap.get(m) || 0) > now));
  const cooling = list
    .filter((m) => (modelCooldownMap.get(m) || 0) > now)
    .sort((a, b) => (modelCooldownMap.get(a) || 0) - (modelCooldownMap.get(b) || 0));

  return ready.concat(cooling);
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 22000) : null;
  try {
    return await fetch(url, Object.assign({}, options, ctrl ? { signal: ctrl.signal } : {}));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildGoogleEndpointsForKey(apiKey, modelId, isStream) {
  const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
  const isAq = String(apiKey || "").startsWith("AQ.");

  const genAiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}${action}`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}${action}`;

  if (isAq) {
    // 2026 AQ. Keys: पहले AI Studio Generative Language (x-goog-api-key), 401/403 आने पर Vertex Express ऑटो-फ़ॉलबैक!
    return [
      { tag: "ai-studio-aq", url: genAiUrl, headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey } },
      { tag: "vertex-express-aq", url: vertexExpressUrl, headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey } }
    ];
  }

  // पारंपरिक AIzaSy... Keys
  return [
    { tag: "ai-studio-aiza", url: genAiUrl, headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey } }
  ];
}

async function callGemini20KeyAuto2026Pool(keyPool, requestedModel, payload, isStream) {
  const now = Date.now();
  const modelQueue = buildRotated2026ModelQueue(requestedModel);
  const totalKeys = keyPool.length;

  const startKeyIdx = (keyRrCursor++) % totalKeys;
  const readyKeys = [];
  const coolingKeys = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startKeyIdx + i) % totalKeys;
    if ((keyCooldownMap.get(idx) || 0) > now) coolingKeys.push(idx);
    else readyKeys.push(idx);
  }
  const orderedKeys = readyKeys.concat(coolingKeys);

  const MAX_ATTEMPTS = Math.min(10, Math.max(6, modelQueue.length));
  let attempts = 0;
  let lastStatus = 503;
  let lastErrText = "";
  let lastModelTried = modelQueue[0];
  let lastEndpointTag = "";

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const modelId = modelQueue[i % modelQueue.length];
    const keySlot = orderedKeys[i % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModelTried = modelId;

    const endpoints = buildGoogleEndpointsForKey(apiKey, modelId, isStream);

    for (let ei = 0; ei < endpoints.length; ei++) {
      const ep = endpoints[ei];
      lastEndpointTag = ep.tag;
      attempts++;

      try {
        let sendPayload = payload;
        let gResp = await fetchWithTimeout(
          ep.url,
          { method: "POST", headers: ep.headers, body: JSON.stringify(sendPayload) },
          22000
        );

        // 400 आने पर thinkingConfig हटाकर तुरंत retry करें
        if (gResp.status === 400 && sendPayload && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
          const cleanCfg = Object.assign({}, sendPayload.generationConfig);
          delete cleanCfg.thinkingConfig;
          sendPayload = Object.assign({}, sendPayload, { generationConfig: cleanCfg });
          gResp = await fetchWithTimeout(
            ep.url,
            { method: "POST", headers: ep.headers, body: JSON.stringify(sendPayload) },
            22000
          );
        }

        if (gResp.ok) {
          keyCooldownMap.delete(keySlot);
          modelCooldownMap.delete(modelId);
          return { ok: true, response: gResp, modelId, keySlot, totalKeys, attempts, endpointTag: ep.tag };
        }

        lastStatus = gResp.status;
        try { lastErrText = await gResp.text(); } catch (e) { lastErrText = ""; }

        // यदि AQ Key ने AI Studio पर 401/403 (ACCESS_TOKEN_TYPE_UNSUPPORTED) दिया -> तुरंत Vertex Express एंडपॉइंट आज़माएँ!
        if ((gResp.status === 401 || gResp.status === 403) && ei < endpoints.length - 1) {
          continue;
        }

        if (gResp.status === 404) {
          if (ei < endpoints.length - 1) continue;
          disabledModelMap.set(modelId, Date.now() + 1800000);
          break;
        }
        if (gResp.status === 400 && /API_KEY_INVALID|API key not valid/i.test(lastErrText)) {
          keyCooldownMap.set(keySlot, Date.now() + 600000);
          break;
        }
        if (gResp.status === 429 || gResp.status >= 500) {
          const ra = Number(gResp.headers.get("Retry-After") || 0);
          const cdMs = (ra > 0 ? Math.min(40, ra) : 15) * 1000;
          keyCooldownMap.set(keySlot, Date.now() + cdMs);
          modelCooldownMap.set(modelId, Date.now() + cdMs);
          break;
        }
        if (gResp.status === 401 || gResp.status === 403) {
          keyCooldownMap.set(keySlot, Date.now() + 600000);
          break;
        }
        break;
      } catch (netErr) {
        lastStatus = 503;
        lastErrText = JSON.stringify({ error: "Upstream timeout/network: " + String(netErr && netErr.message ? netErr.message : netErr) });
        modelCooldownMap.set(modelId, Date.now() + 15000);
        break;
      }
    }
  }

  return { ok: false, lastStatus, lastErrText, lastModelTried, lastEndpointTag, attempts };
}

// ==================== 6. MAIN ENTRYPOINT (ASSETS + HEALTH + /fs/ + AUTO-2026 GEMINI PROXY) ====================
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

      // ---------- GET ROUTES ----------
      if (request.method === "GET") {
        // 1) Zero-Lag Edge Firestore CDN
        if (pathname.startsWith("/fs/")) {
          return await handleEdgeFirestore(request, env, ctx, url, corsHeaders);
        }

        // 2) Health Check (/health या /api/health)
        if (pathname === "/health" || pathname === "/api/health") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const healthObj = {
            ok: true,
            healthy: true,
            status: "ok",
            version: "4.1",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            keysCount: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            aizaKeysCount: keyInfo.aizaCount,
            aq2026KeysCount: keyInfo.aqCount,
            matchedSecretNamesCount: keyInfo.matchedVarNames.length,
            models: FREE_2026_MODELS
          };
          if (keyInfo.keys.length === 0) {
            healthObj.safeEnvDiagnostics = keyInfo.envSafeDiag;
          }
          return jsonResp(healthObj, 200, corsHeaders);
        }

        // 3) Live 20-Key + 2026 Model Diagnostic (/test-live या /api/test-live)
        if (pathname === "/test-live" || pathname === "/api/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp(
              {
                ok: false,
                liveTest: "FAILED",
                version: "4.1",
                configuredServerKeys: 0,
                safeEnvDiagnostics: keyInfo.envSafeDiag,
                error: "No Gemini API Keys detected in Worker Secrets"
              },
              500,
              corsHeaders
            );
          }
          const testRes = await callGemini20KeyAuto2026Pool(
            keyInfo.keys,
            "",
            { contents: [{ role: "user", parts: [{ text: "Reply with only: OK" }] }], generationConfig: { maxOutputTokens: 16, temperature: 0 } },
            false
          );
          if (testRes.ok) {
            const rawReply = await testRes.response.text();
            return jsonResp(
              {
                ok: true,
                liveTest: "PASSED",
                version: "4.1",
                configuredServerKeys: keyInfo.keys.length,
                aizaKeysCount: keyInfo.aizaCount,
                aq2026KeysCount: keyInfo.aqCount,
                modelUsed: testRes.modelId,
                endpointUsed: testRes.endpointTag,
                keySlotUsed: (testRes.keySlot + 1) + "/" + testRes.totalKeys,
                attempts: testRes.attempts,
                replyPreview: rawReply.slice(0, 220)
              },
              200,
              corsHeaders
            );
          }
          return jsonResp(
            {
              ok: false,
              liveTest: "FAILED",
              version: "4.1",
              configuredServerKeys: keyInfo.keys.length,
              aizaKeysCount: keyInfo.aizaCount,
              aq2026KeysCount: keyInfo.aqCount,
              lastModelTried: testRes.lastModelTried,
              lastEndpointTried: testRes.lastEndpointTag,
              googleHttpStatus: testRes.lastStatus,
              googleErrorDetail: testRes.lastErrText.slice(0, 500)
            },
            testRes.lastStatus,
            corsHeaders
          );
        }

        // 4) Website Static Assets
        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await env.ASSETS.fetch(request);
        }

        const keyInfoFallback = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "4.1", keys: keyInfoFallback.keys.length, models: FREE_2026_MODELS }, 200, corsHeaders);
      }

      // ---------- POST GEMINI PROXY ROUTES ----------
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
        return jsonResp(
          { error: "Cloudflare Worker Secrets में कोई Gemini API Key नहीं मिली!", safeEnvDiagnostics: keyInfo.envSafeDiag },
          500,
          corsHeaders
        );
      }

      const norm = normalizeGeminiRequest(url, reqBody);
      const res = await callGemini20KeyAuto2026Pool(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream);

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
        if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
        return new Response(res.response.body, { status: 200, headers: respHeaders });
      }

      return new Response(
        res.lastErrText || JSON.stringify({ error: "All 20 keys & 2026 models busy", lastModelTried: res.lastModelTried, attempts: res.attempts }),
        {
          status: res.lastStatus,
          headers: Object.assign({}, corsHeaders, {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": "12",
            "X-UG-Attempts": String(res.attempts),
            "X-UG-Last-Model": res.lastModelTried
          })
        }
      );
    } catch (err) {
      return jsonResp({ error: "Fortress Worker v4.1 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
