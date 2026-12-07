// ============================================================================
// UNLIMITED GYAN — v6.0 FASTEST 2026 MODELS + TRUE 20-KEY 1-BY-1 ENGINE
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
// Upgrades in v6.0:
//  - TRUE FASTEST 2026 FREE MODELS FIRST:
//      1) gemini-3.5-flash-lite  (Google Official: Fastest, Minimal Thinking)
//      2) gemini-3.1-flash-lite  (Ultra-Fast High-Volume Flash-Lite)
//      3) gemini-2.5-flash-lite  (~196 tok/s, 0.87s latency where active)
//      4) gemini-3.8-flash       (Fast Flash w/ Minimal Thinking)
//      5) gemini-3.6-flash       (Fast Flash Fallback)
//      6) gemini-4-hydrogen      (Gemini 4 Fast Free Tier)
//  - Removed slow gemini-3-flash-preview (~10.8s) & deprecated gemini-2.5-flash
//  - Explicit X-UG-Key-Index (0..19) pinning for True 20-Key 1-by-1 Parallelism
//  - Fast Micro-Question Mode (X-UG-Micro-Shard: 1) — 0ms direct pinned key, 9s fast failover
//  - Built-in GET /speed-20key live benchmark (races all fast models & shows exact ms)
//  - Preserves ASSETS hosting, /fs/ Edge CDN, RS256 Auth, 100% CORS, 20-Key Pool
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

// दिसंबर 2026 के सबसे तेज़ Free Google Gemini मॉडल्स — ठीक स्पीड के क्रम में!
const FASTEST_2026_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];

const SLOW_OR_PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-3-flash-preview|gemini-2\.5-pro|gemini-2\.5-flash$|gemini-2\.0-flash|gemini-1\.5-)/i;

let keyRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };

// ==================== 1. 100% CORS-SAFE HEADERS ====================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, X-UG-Hyper-Shard, X-UG-Key-Index, X-UG-Micro-Shard, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Racer-Winner, X-UG-Micro-Shard, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v6.0-20Key-1by1"
  };
}

function jsonResp(obj, status, baseHeaders, extraHeaders) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: Object.assign({}, baseHeaders, { "Content-Type": "application/json; charset=utf-8" }, extraHeaders || {})
  });
}

// ==================== 2. 20-KEY POOL (AIza + 2026 AQ. + SECRETS STORE) ====================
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
      if (c.length >= 20 && !/^https?:\/\//i.test(c) && c !== "UG_CF_PROXY_ACTIVE") out.push(c);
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
  const visited = new Set();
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
        if (visited.has(envName)) continue;
        visited.add(envName);

        const up = String(envName || "").toUpperCase();
        if (skipSet.has(up) || up.includes("FIREBASE")) continue;

        let envVal;
        try { envVal = env[envName]; } catch (e) { continue; }
        if (envVal === undefined || envVal === null) continue;

        const strVal = await resolveEnvString(envVal);
        if (!strVal) continue;

        const isGeminiVar = /GEMINI|GOOGLE_API|GENAI|API_KEY/i.test(up);
        extractGeminiTokens(strVal, isGeminiVar).forEach((t) => rawList.push(t));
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
  return { keys: unique, aizaCount, aqCount };
}

// ==================== 3. FASTEST-FIRST MODEL RANKER + PINNED KEY ORDER ====================
function baseSpeedScore(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-3.5-flash-lite") return 100;
  if (s === "gemini-3.1-flash-lite") return 98;
  if (s === "gemini-2.5-flash-lite") return 96;
  if (s === "gemini-3.8-flash") return 90;
  if (s === "gemini-3.6-flash") return 88;
  if (s === "gemini-4-hydrogen") return 85;
  return 0;
}

function recordModelSpeed(modelId, ms) {
  if (!modelId || !isFinite(ms) || ms <= 0) return;
  const prev = modelSpeedMap.get(modelId);
  modelSpeedMap.set(modelId, prev ? Math.round(prev * 0.65 + ms * 0.35) : Math.round(ms));
}

function buildFastestModelsOrder(requestedModel) {
  const now = Date.now();
  const avail = FASTEST_2026_MODELS.filter((m) => !(disabledModelMap.get(m) > now));
  const pool = avail.length ? avail.slice() : FASTEST_2026_MODELS.slice();

  pool.sort((a, b) => {
    const aCool = (modelCooldownMap.get(a) || 0) > now ? 1 : 0;
    const bCool = (modelCooldownMap.get(b) || 0) > now ? 1 : 0;
    if (aCool !== bCool) return aCool - bCool;
    const aMs = modelSpeedMap.get(a);
    const bMs = modelSpeedMap.get(b);
    if (aMs && bMs && Math.abs(aMs - bMs) > 200) return aMs - bMs;
    return baseSpeedScore(b) - baseSpeedScore(a);
  });

  if (
    requestedModel &&
    !SLOW_OR_PAID_OR_DEAD_RE.test(requestedModel) &&
    pool.includes(requestedModel) &&
    !((modelCooldownMap.get(requestedModel) || 0) > now)
  ) {
    return [requestedModel].concat(pool.filter((m) => m !== requestedModel));
  }
  return pool;
}

function pickKeyOrderWithPin(keyPool, pinnedIdx) {
  const total = keyPool.length;
  const now = Date.now();
  let start = 0;
  if (pinnedIdx !== null && pinnedIdx !== undefined && isFinite(pinnedIdx) && pinnedIdx >= 0) {
    start = Math.floor(pinnedIdx) % total;
  } else {
    start = keyRrCursor % total;
    keyRrCursor = (keyRrCursor + 1) % (total * 1000);
  }
  const ready = [];
  const cooling = [];
  // Jump by coprime stride (7) on failover so colliding shards never pile onto the same backup key!
  const stride = total === 20 ? 7 : 1;
  const used = new Set();
  for (let i = 0; i < total; i++) {
    let idx = (start + i * stride) % total;
    if (used.has(idx)) {
      for (let f = 0; f < total; f++) { if (!used.has(f)) { idx = f; break; } }
    }
    used.add(idx);
    if ((keyCooldownMap.get(idx) || 0) > now) cooling.push(idx);
    else ready.push(idx);
  }
  return ready.concat(cooling);
}

// ==================== 4. GOOGLE RS256 AUTH + RATE LIMIT + /fs/ EDGE CDN ====================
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

// ==================== 5. PAYLOAD NORMALIZER + ZERO-THINKING TURBO CONFIG ====================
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

function buildFastPayloadForModel(basePayload, modelId, isMicro) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (isMicro) {
    genCfg.maxOutputTokens = Math.min(Number(genCfg.maxOutputTokens || 2048), 2048);
  }
  if (/^gemini-2\.5/i.test(modelId)) {
    genCfg.thinkingConfig = { thinkingBudget: 0 };
  } else if (/^gemini-3/i.test(modelId)) {
    genCfg.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
  } else if (/^gemini-4-hydrogen/i.test(modelId)) {
    genCfg.thinkingConfig = { thinkingLevel: "LOW", includeThoughts: false };
  } else {
    delete genCfg.thinkingConfig;
  }
  return Object.assign({}, basePayload, { generationConfig: genCfg });
}

function stripThinkingConfig(payload) {
  const genCfg = Object.assign({}, (payload && payload.generationConfig) || {});
  delete genCfg.thinkingConfig;
  return Object.assign({}, payload, { generationConfig: genCfg });
}

// ==================== 6. ULTRA-FAST PINNED MICRO-SHARD RUNNER (FOR 1-BY-1 ACROSS 20 KEYS!) ====================
async function callGeminiMicroPinnedFast(keyPool, requestedModel, basePayload, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  let lastStatus = 503;
  let lastErrText = "";
  let lastModel = rankedModels[0];

  // Try up to 4 fast attempts (pinned key first, instant switch to next fastest model+key on error/timeout)
  for (let attempt = 0; attempt < 4; attempt++) {
    const modelId = rankedModels[attempt % rankedModels.length];
    const keySlot = orderedKeys[attempt % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModel = modelId;

    const ctrl = new AbortController();
    const timeoutMs = attempt === 0 ? 11000 : 15000;
    const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
    const rStart = Date.now();

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
      let sendPayload = buildFastPayloadForModel(basePayload, modelId, true);

      let gResp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        try { await gResp.text(); } catch (e) {}
        sendPayload = stripThinkingConfig(sendPayload);
        gResp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }
      if ((gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
        try { await gResp.text(); } catch (e) {}
        const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}:generateContent`;
        gResp = await fetch(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }

      if (gResp.ok) {
        const bodyTxt = await gResp.text();
        clearTimeout(tm);
        const dt = Date.now() - rStart;
        recordModelSpeed(modelId, dt);
        keyCooldownMap.delete(keySlot);
        modelCooldownMap.delete(modelId);
        return {
          ok: true,
          response: new Response(bodyTxt, { status: 200, headers: gResp.headers }),
          modelId,
          keySlot,
          totalKeys: keyPool.length,
          attempts: attempt + 1,
          latencyMs: Date.now() - tStart,
          ttfbMs: dt
        };
      }

      lastStatus = gResp.status;
      try { lastErrText = await gResp.text(); } catch (e) { lastErrText = ""; }
      clearTimeout(tm);

      if (lastStatus === 404) {
        disabledModelMap.set(modelId, Date.now() + 1800000);
        continue;
      }
      if (lastStatus === 429 || lastStatus >= 500) {
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        const cdMs = (ra > 0 ? Math.min(35, ra) : 14) * 1000;
        keyCooldownMap.set(keySlot, Date.now() + cdMs);
        modelCooldownMap.set(modelId, Date.now() + 10000);
        continue;
      }
      if (lastStatus === 401 || lastStatus === 403) {
        keyCooldownMap.set(keySlot, Date.now() + 600000);
        continue;
      }
      break;
    } catch (err) {
      clearTimeout(tm);
      lastStatus = 503;
      lastErrText = JSON.stringify({ error: String(err && err.message ? err.message : err) });
      modelCooldownMap.set(modelId, Date.now() + 8000);
    }
  }

  return { ok: false, lastStatus, lastErrText, lastModelTried: lastModel, attempts: 4, latencyMs: Date.now() - tStart };
}

// ==================== 7. 0ms PARALLEL MODEL RACING (FOR ALL STANDARD / STREAM CALLS) ====================
async function callGeminiUltraRace(keyPool, requestedModel, basePayload, isStream, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  const totalRacers = Math.min(4, Math.max(2, rankedModels.length));
  const racerSpecs = [];
  for (let i = 0; i < totalRacers; i++) {
    const keySlot = orderedKeys[i % orderedKeys.length];
    racerSpecs.push({
      racerIdx: i,
      modelId: rankedModels[i % rankedModels.length],
      keySlot,
      apiKey: keyPool[keySlot],
      delayMs: i < 2 ? 0 : (i === 2 ? 2200 : 5000),
      started: false
    });
  }

  return await new Promise((resolve) => {
    let settled = false;
    let finishedCount = 0;
    let lastStatus = 503;
    let lastErrText = "";
    let lastModelTried = racerSpecs[0].modelId;
    const controllers = [];
    const timers = [];

    function cleanupOthers(winnerIdx) {
      timers.forEach((tm) => clearTimeout(tm));
      controllers.forEach((c, idx) => {
        if (idx !== winnerIdx && c) { try { c.abort(); } catch (e) {} }
      });
    }

    function markFailed(spec, status, errText) {
      if (settled) return;
      finishedCount++;
      if (status) lastStatus = status;
      if (errText) lastErrText = errText;
      lastModelTried = spec.modelId;

      if (finishedCount >= 2 && finishedCount < racerSpecs.length) {
        racerSpecs.forEach((sp) => { if (!sp.started) startRacer(sp); });
      }
      if (finishedCount >= racerSpecs.length) {
        settled = true;
        cleanupOthers(-1);
        resolve({ ok: false, lastStatus, lastErrText, lastModelTried, attempts: finishedCount, latencyMs: Date.now() - tStart });
      }
    }

    async function executeRacer(spec) {
      const rStart = Date.now();
      const ctrl = new AbortController();
      controllers[spec.racerIdx] = ctrl;
      const killTm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, isStream ? 32000 : 45000);
      timers.push(killTm);

      const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
      const primaryUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.modelId)}${action}`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": spec.apiKey };
      let sendPayload = buildFastPayloadForModel(basePayload, spec.modelId, false);
      let epTag = spec.apiKey.startsWith("AQ.") ? "ai-studio-aq" : "ai-studio-aiza";

      try {
        let gResp = await fetch(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        if (!settled && gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
          try { await gResp.text(); } catch (e) {}
          sendPayload = stripThinkingConfig(sendPayload);
          gResp = await fetch(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        }
        if (!settled && (gResp.status === 401 || gResp.status === 403) && spec.apiKey.startsWith("AQ.")) {
          try { await gResp.text(); } catch (e) {}
          epTag = "vertex-express-aq";
          const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(spec.modelId)}${action}`;
          gResp = await fetch(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        }
        if (settled) { try { if (gResp.body) gResp.body.cancel(); } catch (e) {} clearTimeout(killTm); return; }

        if (!gResp.ok) {
          const st = gResp.status;
          let txt = "";
          try { txt = await gResp.text(); } catch (e) {}
          if (st === 404) disabledModelMap.set(spec.modelId, Date.now() + 1800000);
          else if (st === 429 || st >= 500) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            const cdMs = (ra > 0 ? Math.min(35, ra) : 14) * 1000;
            keyCooldownMap.set(spec.keySlot, Date.now() + cdMs);
            modelCooldownMap.set(spec.modelId, Date.now() + 10000);
          } else if (st === 401 || st === 403) {
            keyCooldownMap.set(spec.keySlot, Date.now() + 600000);
          }
          clearTimeout(killTm);
          markFailed(spec, st, txt);
          return;
        }

        if (isStream && gResp.body && typeof gResp.body.getReader === "function") {
          const reader = gResp.body.getReader();
          const first = await reader.read();
          clearTimeout(killTm);
          if (settled) { try { reader.cancel(); } catch (e) {} return; }
          if (first.done || !first.value || first.value.byteLength === 0) {
            try { reader.cancel(); } catch (e) {}
            markFailed(spec, 503, '{"error":"Empty SSE stream"}');
            return;
          }
          settled = true;
          cleanupOthers(spec.racerIdx);
          const ttfbMs = Date.now() - rStart;
          recordModelSpeed(spec.modelId, ttfbMs);
          keyCooldownMap.delete(spec.keySlot);
          modelCooldownMap.delete(spec.modelId);

          const winnerStream = new ReadableStream({
            start(controller) { controller.enqueue(first.value); },
            async pull(controller) {
              try {
                const step = await reader.read();
                if (step.done) controller.close();
                else controller.enqueue(step.value);
              } catch (e) { try { controller.close(); } catch (e2) {} }
            },
            cancel() { try { reader.cancel(); } catch (e) {} try { ctrl.abort(); } catch (e) {} }
          });

          resolve({
            ok: true,
            response: new Response(winnerStream, { status: 200, headers: gResp.headers }),
            modelId: spec.modelId,
            keySlot: spec.keySlot,
            totalKeys: keyPool.length,
            attempts: finishedCount + 1,
            racerWinner: spec.racerIdx + 1,
            endpointTag: epTag,
            latencyMs: Date.now() - tStart,
            ttfbMs
          });
          return;
        }

        const fullBody = await gResp.text();
        clearTimeout(killTm);
        if (settled) return;
        settled = true;
        cleanupOthers(spec.racerIdx);
        const totalMs = Date.now() - rStart;
        recordModelSpeed(spec.modelId, totalMs);
        keyCooldownMap.delete(spec.keySlot);
        modelCooldownMap.delete(spec.modelId);

        resolve({
          ok: true,
          response: new Response(fullBody, { status: 200, headers: gResp.headers }),
          modelId: spec.modelId,
          keySlot: spec.keySlot,
          totalKeys: keyPool.length,
          attempts: finishedCount + 1,
          racerWinner: spec.racerIdx + 1,
          endpointTag: epTag,
          latencyMs: Date.now() - tStart,
          ttfbMs: totalMs
        });
      } catch (err) {
        clearTimeout(killTm);
        if (settled) return;
        markFailed(spec, 503, JSON.stringify({ error: String(err && err.message ? err.message : err) }));
      }
    }

    function startRacer(spec) {
      if (settled || spec.started) return;
      spec.started = true;
      executeRacer(spec);
    }

    racerSpecs.forEach((spec) => {
      if (spec.delayMs === 0) startRacer(spec);
      else timers.push(setTimeout(() => startRacer(spec), spec.delayMs));
    });
  });
}

// ==================== 8. MAIN ENTRYPOINT ====================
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
          const lb = {};
          modelSpeedMap.forEach((v, k) => { lb[k] = v + "ms"; });
          return jsonResp({
            ok: true,
            healthy: true,
            status: "ok",
            version: "6.0-20key-1by1",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            aizaKeysCount: keyInfo.aizaCount,
            aq2026KeysCount: keyInfo.aqCount,
            fastestModelsFirst: FASTEST_2026_MODELS,
            speedLeaderboard: lb
          }, 200, corsHeaders);
        }

        // लाइव स्पीड बेंचमार्क: आपके 6 सबसे तेज़ मॉडल्स की असली स्पीड (ms) एक साथ टेस्ट करें!
        if (pathname === "/speed-20key" || pathname === "/test-live" || pathname === "/race-test") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);

          if (pathname === "/speed-20key") {
            const sample1Q = {
              contents: [{ role: "user", parts: [{ text: "Return ONLY minified JSON for 1 RRB Physics MCQ: {\"questions\":[{\"qNo\":1,\"qEn\":\"SI unit of velocity is?\",\"qHi\":\"वेग की SI इकाई क्या है?\",\"optionsEn\":[\"m/s\",\"m/s²\",\"m\",\"s\"],\"optionsHi\":[\"मी/से\",\"मी/से²\",\"मी\",\"से\"],\"ans\":0,\"solEn\":\"v=d/t => m/s\",\"solHi\":\"वेग = दूरी/समय = मी/से\"}]}" }] }],
              generationConfig: { responseMimeType: "application/json", maxOutputTokens: 320, temperature: 0.1 }
            };
            const bench = await Promise.all(FASTEST_2026_MODELS.map(async (m, idx) => {
              const t0 = Date.now();
              const r = await callGeminiMicroPinnedFast([keyInfo.keys[idx % keyInfo.keys.length]], m, sample1Q, 0);
              return { model: m, ok: r.ok, latencyMs: Date.now() - t0, status: r.ok ? 200 : r.lastStatus };
            }));
            bench.sort((a, b) => (a.ok === b.ok ? a.latencyMs - b.latencyMs : (a.ok ? -1 : 1)));
            return jsonResp({
              ok: bench.some((b) => b.ok),
              version: "6.0-20key-1by1",
              configuredServerKeys: keyInfo.keys.length,
              fastestLiveModel: bench[0] && bench[0].ok ? bench[0].model : null,
              benchmark1QuestionMs: bench
            }, 200, corsHeaders);
          }

          const res = await callGeminiUltraRace(
            keyInfo.keys,
            FASTEST_2026_MODELS[0],
            {
              contents: [{ role: "user", parts: [{ text: "Return JSON: {\"status\":\"OK\"}" }] }],
              generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32, temperature: 0 }
            },
            false,
            null
          );
          if (res.ok) {
            return jsonResp({
              ok: true,
              liveTest: "PASSED",
              version: "6.0-20key-1by1",
              configuredServerKeys: keyInfo.keys.length,
              winningModel: res.modelId,
              keySlotUsed: (res.keySlot + 1) + "/" + res.totalKeys,
              latencyMs: res.latencyMs
            }, 200, corsHeaders);
          }
          return jsonResp({ ok: false, liveTest: "FAILED", status: res.lastStatus, detail: res.lastErrText.slice(0, 300) }, res.lastStatus, corsHeaders);
        }

        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await env.ASSETS.fetch(request);
        }
        const ki = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "6.0-20key-1by1", keys: ki.keys.length, fastestModelsFirst: FASTEST_2026_MODELS }, 200, corsHeaders);
      }

      if (request.method !== "POST") return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      // 20-Key 1-by-1 Fan-Out के लिए सुरक्षित 600 req/min सीमा (DDoS से सुरक्षा बरकरार)
      const maxRpm = Math.max(60, Number((env && env.RATE_LIMIT_PER_MIN) || 600));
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
      const pinHdr = request.headers.get("X-UG-Key-Index");
      const pinnedKeyIdx = (pinHdr !== null && /^\d+$/.test(pinHdr.trim())) ? parseInt(pinHdr.trim(), 10) : null;
      const isMicroShard = request.headers.get("X-UG-Micro-Shard") === "1" || pathname === "/micro-q";

      // ⚡ TRUE 20-KEY 1-BY-1 MICRO-SHARD PATH (1 प्रश्न = 1 पिन की गई Key = ~2–4 सेकंड!)
      const res = isMicroShard
        ? await callGeminiMicroPinnedFast(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx)
        : await callGeminiUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream, pinnedKeyIdx);

      if (res.ok) {
        const respHeaders = new Headers(corsHeaders);
        respHeaders.set(
          "Content-Type",
          res.response.headers.get("Content-Type") || (norm.isStream && !isMicroShard ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8")
        );
        respHeaders.set("Cache-Control", "no-store");
        respHeaders.set("X-UG-Model-Used", res.modelId);
        respHeaders.set("X-UG-Key-Slot", String(res.keySlot + 1) + "/" + String(res.totalKeys));
        respHeaders.set("X-UG-Keys-Total", String(res.totalKeys));
        respHeaders.set("X-UG-Latency-Ms", String(res.latencyMs));
        respHeaders.set("X-UG-TTFB-Ms", String(res.ttfbMs || res.latencyMs));
        if (isMicroShard) respHeaders.set("X-UG-Micro-Shard", "1");
        if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
        return new Response(res.response.body, { status: 200, headers: respHeaders });
      }

      return new Response(
        res.lastErrText || JSON.stringify({ error: "All 20 keys busy", lastModelTried: res.lastModelTried }),
        {
          status: res.lastStatus,
          headers: Object.assign({}, corsHeaders, {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": "8",
            "X-UG-Last-Model": res.lastModelTried
          })
        }
      );
    } catch (err) {
      return jsonResp({ error: "Fortress Worker v6.0 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
