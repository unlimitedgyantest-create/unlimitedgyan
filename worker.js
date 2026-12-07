// ============================================================================
// UNLIMITED GYAN — v4.5 ULTRA-RACE (0ms PARALLEL MODEL RACING + 20-KEY FORTRESS)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
// Features:
//  - 0ms Parallel Wave-1 Racing (2 distinct fast models on 2 distinct keys at t=0ms)
//  - Auto Hedged Wave-2 (2.8s) & Wave-3 (6.0s) — 0-second background model shift!
//  - First-Real-Bytes Winner (reads first SSE chunk before declaring winner; aborts losers)
//  - Force-Override Thinking-Off (thinkingBudget:0 / MINIMAL) for 5x faster output
//  - Live Adaptive Speed Leaderboard (promotes fastest model automatically)
//  - Full 20-Key Pool (AIza + 2026 AQ.), ASSETS hosting, /fs/ CDN, RS256 Auth, 100% CORS
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

// 2026 Ultra-Fast Free Models (Zero-Thinking Flash-Lite prioritized for maximum tok/s)
const FALLBACK_FAST_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-3-flash-preview"
];

const PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-2\.0-flash|gemini-1\.5-|gemini-2\.5-pro)$/i;

let keyRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map(); // modelId -> rolling avg TTFB ms
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };
let liveModelsCache = { list: [], fetchedAt: 0 };

// ==================== 1. 100% CORS-SAFE HEADERS ====================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Racer-Winner, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v4.5-UltraRace"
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

// ==================== 3. LIVE MODEL DISCOVERY + ADAPTIVE SPEED LEADERBOARD ====================
function baseSpeedScore(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-2.5-flash-lite") return 100;
  if (s === "gemini-3.5-flash-lite") return 98;
  if (/^gemini-3\.\d+-flash-lite/.test(s)) return 96;
  if (s === "gemini-2.5-flash") return 93;
  if (s === "gemini-3-flash-preview" || s === "gemini-3-flash") return 91;
  if (/^gemini-3\.\d+-flash$/.test(s)) return 88;
  if (/^gemini-4-hydrogen/.test(s)) return 84;
  if (/flash-lite/.test(s)) return 80;
  if (/flash/.test(s)) return 70;
  return 0;
}

function recordModelSpeed(modelId, ms) {
  if (!modelId || !isFinite(ms) || ms <= 0) return;
  const prev = modelSpeedMap.get(modelId);
  const next = prev ? Math.round(prev * 0.65 + ms * 0.35) : Math.round(ms);
  modelSpeedMap.set(modelId, next);
}

async function discoverLiveFastModels(keyPool, forceRefresh) {
  const now = Date.now();
  if (!forceRefresh && liveModelsCache.list.length > 0 && (now - liveModelsCache.fetchedAt) < 21600000) {
    return liveModelsCache.list.slice();
  }
  if (!keyPool || !keyPool.length) return FALLBACK_FAST_MODELS.slice();

  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tm = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 4500) : null;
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
          if (baseSpeedScore(id) > 0 && !fast.includes(id)) fast.push(id);
        }
        if (fast.length > 0) {
          fast.sort((a, b) => baseSpeedScore(b) - baseSpeedScore(a));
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

function buildSpeedRankedModels(liveModels, requestedModel) {
  const now = Date.now();
  const raw = (liveModels && liveModels.length ? liveModels : FALLBACK_FAST_MODELS)
    .filter((m) => !(disabledModelMap.get(m) > now));
  const pool = raw.length ? raw.slice() : FALLBACK_FAST_MODELS.slice();

  // Sort by real measured latency first (fastest proven model = Pole Position!), then static speed score
  pool.sort((a, b) => {
    const aCool = (modelCooldownMap.get(a) || 0) > now ? 1 : 0;
    const bCool = (modelCooldownMap.get(b) || 0) > now ? 1 : 0;
    if (aCool !== bCool) return aCool - bCool;

    const aMs = modelSpeedMap.get(a);
    const bMs = modelSpeedMap.get(b);
    if (aMs && bMs && Math.abs(aMs - bMs) > 250) return aMs - bMs;
    return baseSpeedScore(b) - baseSpeedScore(a);
  });

  // Ensure requestedModel (if valid & not cooling) runs in Wave 1 alongside the fastest OTHER model
  if (
    requestedModel &&
    !PAID_OR_DEAD_RE.test(requestedModel) &&
    !(disabledModelMap.get(requestedModel) > now) &&
    !((modelCooldownMap.get(requestedModel) || 0) > now) &&
    pool.includes(requestedModel) &&
    pool.indexOf(requestedModel) > 1
  ) {
    const withoutReq = pool.filter((m) => m !== requestedModel);
    return [withoutReq[0], requestedModel].concat(withoutReq.slice(1));
  }

  return pool;
}

function pickOrderedKeys(keyPool) {
  const total = keyPool.length;
  const now = Date.now();
  const start = (keyRrCursor++) % total;
  const ready = [];
  const cooling = [];
  for (let i = 0; i < total; i++) {
    const idx = (start + i) % total;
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

// ==================== 5. FORCE-TURBO PAYLOAD & 0ms PARALLEL HEDGED RACER ====================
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

// ALWAYS force zero/minimal thinking for 5x speed (overrides slow client thinkingConfig!)
function buildTurboPayloadForModel(basePayload, modelId) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (!basePayload || !basePayload._allowDeepThinking) {
    if (/^gemini-2\.5/i.test(modelId)) {
      genCfg.thinkingConfig = { thinkingBudget: 0 };
    } else if (/^gemini-(?:3|4)/i.test(modelId)) {
      genCfg.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
    } else {
      delete genCfg.thinkingConfig;
    }
  }
  const cleanPayload = Object.assign({}, basePayload, { generationConfig: genCfg });
  delete cleanPayload._allowDeepThinking;
  return cleanPayload;
}

function stripThinkingConfig(payload) {
  const genCfg = Object.assign({}, (payload && payload.generationConfig) || {});
  delete genCfg.thinkingConfig;
  return Object.assign({}, payload, { generationConfig: genCfg });
}

async function callGemini20KeyUltraRace(keyPool, requestedModel, basePayload, isStream) {
  const tStart = Date.now();
  const liveModels = await discoverLiveFastModels(keyPool, false);
  const rankedModels = buildSpeedRankedModels(liveModels, requestedModel);
  const orderedKeys = pickOrderedKeys(keyPool);

  const totalRacers = Math.min(4, Math.max(2, rankedModels.length));
  const racerSpecs = [];
  for (let i = 0; i < totalRacers; i++) {
    const keySlot = orderedKeys[i % orderedKeys.length];
    racerSpecs.push({
      racerIdx: i,
      modelId: rankedModels[i % rankedModels.length],
      keySlot,
      apiKey: keyPool[keySlot],
      // Wave 1 (Racers 0 & 1): 0ms PARALLEL START!
      // Wave 2 (Racer 2): 2.8s hedged backup if Wave 1 hasn't sent first bytes!
      // Wave 3 (Racer 3): 6.0s final backup!
      delayMs: i < 2 ? 0 : (i === 2 ? 2800 : 6000),
      started: false
    });
  }

  return await new Promise((resolve) => {
    let settled = false;
    let finishedCount = 0;
    let lastStatus = 503;
    let lastErrText = "";
    let lastModelTried = racerSpecs[0].modelId;
    let lastEndpointTag = "ai-studio";
    const controllers = [];
    const timers = [];

    function cleanupOthers(winnerIdx) {
      timers.forEach((tm) => clearTimeout(tm));
      controllers.forEach((c, idx) => {
        if (idx !== winnerIdx && c) {
          try { c.abort(); } catch (e) {}
        }
      });
    }

    function markRacerFailed(spec, status, errText, epTag) {
      if (settled) return;
      finishedCount++;
      if (status) lastStatus = status;
      if (errText) lastErrText = errText;
      lastModelTried = spec.modelId;
      if (epTag) lastEndpointTag = epTag;

      // If Wave 1 racers fail quickly (429/404/503), trigger Wave 2/3 immediately at 0ms!
      if (finishedCount >= 2 && finishedCount < racerSpecs.length) {
        racerSpecs.forEach((sp) => { if (!sp.started) startRacer(sp); });
      }

      if (finishedCount >= racerSpecs.length) {
        settled = true;
        cleanupOthers(-1);
        resolve({
          ok: false,
          lastStatus,
          lastErrText,
          lastModelTried,
          lastEndpointTag,
          attempts: finishedCount,
          latencyMs: Date.now() - tStart
        });
      }
    }

    async function executeRacer(spec) {
      const rStart = Date.now();
      const ctrl = new AbortController();
      controllers[spec.racerIdx] = ctrl;
      const reqTimeoutMs = isStream ? 35000 : 50000;
      const killTm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, reqTimeoutMs);
      timers.push(killTm);

      const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
      const primaryUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.modelId)}${action}`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": spec.apiKey };
      let sendPayload = buildTurboPayloadForModel(basePayload, spec.modelId);
      let epTag = spec.apiKey.startsWith("AQ.") ? "ai-studio-aq" : "ai-studio-aiza";

      try {
        let gResp = await fetch(primaryUrl, {
          method: "POST",
          headers: hdrs,
          body: JSON.stringify(sendPayload),
          signal: ctrl.signal
        });

        if (!settled && gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
          try { await gResp.text(); } catch (e) {}
          sendPayload = stripThinkingConfig(sendPayload);
          gResp = await fetch(primaryUrl, {
            method: "POST",
            headers: hdrs,
            body: JSON.stringify(sendPayload),
            signal: ctrl.signal
          });
        }

        if (!settled && (gResp.status === 401 || gResp.status === 403) && spec.apiKey.startsWith("AQ.")) {
          try { await gResp.text(); } catch (e) {}
          epTag = "vertex-express-aq";
          const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(spec.modelId)}${action}`;
          gResp = await fetch(vxUrl, {
            method: "POST",
            headers: hdrs,
            body: JSON.stringify(sendPayload),
            signal: ctrl.signal
          });
        }

        if (settled) {
          try { if (gResp.body) gResp.body.cancel(); } catch (e) {}
          clearTimeout(killTm);
          return;
        }

        if (!gResp.ok) {
          const st = gResp.status;
          let txt = "";
          try { txt = await gResp.text(); } catch (e) {}
          if (st === 404) {
            disabledModelMap.set(spec.modelId, Date.now() + 1800000);
          } else if (st === 429 || st >= 500) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            const cdMs = (ra > 0 ? Math.min(40, ra) : 15) * 1000;
            keyCooldownMap.set(spec.keySlot, Date.now() + cdMs);
            modelCooldownMap.set(spec.modelId, Date.now() + cdMs);
          } else if (st === 401 || st === 403 || (st === 400 && /API_KEY_INVALID|API key not valid/i.test(txt))) {
            keyCooldownMap.set(spec.keySlot, Date.now() + 600000);
          }
          clearTimeout(killTm);
          markRacerFailed(spec, st, txt, epTag);
          return;
        }

        // HTTP 200 OK — for streaming, wait for the VERY FIRST real data chunk before winning!
        if (isStream && gResp.body && typeof gResp.body.getReader === "function") {
          const reader = gResp.body.getReader();
          const first = await reader.read();
          clearTimeout(killTm);

          if (settled) {
            try { reader.cancel(); } catch (e) {}
            return;
          }
          if (first.done || !first.value || first.value.byteLength === 0) {
            try { reader.cancel(); } catch (e) {}
            markRacerFailed(spec, 503, JSON.stringify({ error: "Empty SSE stream" }), epTag);
            return;
          }

          settled = true;
          cleanupOthers(spec.racerIdx);
          const ttfbMs = Date.now() - rStart;
          recordModelSpeed(spec.modelId, ttfbMs);
          keyCooldownMap.delete(spec.keySlot);
          modelCooldownMap.delete(spec.modelId);

          const winnerStream = new ReadableStream({
            start(controller) {
              controller.enqueue(first.value);
            },
            async pull(controller) {
              try {
                const step = await reader.read();
                if (step.done) controller.close();
                else controller.enqueue(step.value);
              } catch (e) {
                try { controller.close(); } catch (e2) {}
              }
            },
            cancel() {
              try { reader.cancel(); } catch (e) {}
              try { ctrl.abort(); } catch (e) {}
            }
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

        // Non-streaming: read complete response before winning
        const fullBody = await gResp.text();
        clearTimeout(killTm);
        if (settled) return;
        if (!fullBody || !fullBody.trim()) {
          markRacerFailed(spec, 503, JSON.stringify({ error: "Empty response" }), epTag);
          return;
        }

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
        markRacerFailed(spec, 503, JSON.stringify({ error: String(err && err.message ? err.message : err) }), epTag);
      }
    }

    function startRacer(spec) {
      if (settled || spec.started) return;
      spec.started = true;
      executeRacer(spec);
    }

    racerSpecs.forEach((spec) => {
      if (spec.delayMs === 0) {
        startRacer(spec);
      } else {
        const tm = setTimeout(() => startRacer(spec), spec.delayMs);
        timers.push(tm);
      }
    });
  });
}

// ==================== 6. MAIN ENTRYPOINT ====================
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
          const leaderboard = {};
          modelSpeedMap.forEach((v, k) => { leaderboard[k] = v + "ms"; });
          return jsonResp({
            ok: true,
            healthy: true,
            status: "ok",
            version: "4.5-ultra-race",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            keysCount: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            aizaKeysCount: keyInfo.aizaCount,
            aq2026KeysCount: keyInfo.aqCount,
            parallelRaceMode: "WAVE1(0ms:2-models) + WAVE2(2.8s) + WAVE3(6s)",
            forceThinkingOff: true,
            speedLeaderboard: leaderboard,
            models: liveModels
          }, 200, corsHeaders);
        }

        if (pathname === "/models-live" || pathname === "/api/models-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const liveModels = await discoverLiveFastModels(keyInfo.keys, true);
          return jsonResp({
            ok: true,
            version: "4.5-ultra-race",
            configuredServerKeys: keyInfo.keys.length,
            liveFastModels: liveModels
          }, 200, corsHeaders);
        }

        if (pathname === "/test-live" || pathname === "/api/test-live" || pathname === "/race-test") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp({ ok: false, liveTest: "FAILED", version: "4.5-ultra-race", error: "No Gemini API Keys found" }, 500, corsHeaders);
          }
          const testRes = await callGemini20KeyUltraRace(
            keyInfo.keys,
            "",
            {
              contents: [{ role: "user", parts: [{ text: "Return JSON: {\"status\":\"OK\",\"q\":\"2+2=?\",\"a\":\"4\"}" }] }],
              generationConfig: { responseMimeType: "application/json", maxOutputTokens: 64, temperature: 0 }
            },
            false
          );
          if (testRes.ok) {
            const rawReply = await testRes.response.text();
            return jsonResp({
              ok: true,
              liveTest: "PASSED",
              version: "4.5-ultra-race",
              configuredServerKeys: keyInfo.keys.length,
              winningModel: testRes.modelId,
              winningRacerSlot: "Racer #" + testRes.racerWinner,
              keySlotUsed: (testRes.keySlot + 1) + "/" + testRes.totalKeys,
              endpointUsed: testRes.endpointTag,
              latencyMs: testRes.latencyMs,
              ttfbMs: testRes.ttfbMs,
              replyPreview: rawReply.slice(0, 260)
            }, 200, corsHeaders);
          }
          return jsonResp({
            ok: false,
            liveTest: "FAILED",
            version: "4.5-ultra-race",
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
        return jsonResp({ ok: true, version: "4.5-ultra-race", keys: keyInfoFallback.keys.length }, 200, corsHeaders);
      }

      if (request.method !== "POST") {
        return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const maxRpm = Math.max(20, Number((env && env.RATE_LIMIT_PER_MIN) || 200));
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
      const res = await callGemini20KeyUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream);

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
        respHeaders.set("X-UG-TTFB-Ms", String(res.ttfbMs || res.latencyMs));
        respHeaders.set("X-UG-Racer-Winner", String(res.racerWinner || 1));
        if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
        return new Response(res.response.body, { status: 200, headers: respHeaders });
      }

      return new Response(
        res.lastErrText || JSON.stringify({ error: "All parallel racers busy", lastModelTried: res.lastModelTried, attempts: res.attempts }),
        {
          status: res.lastStatus,
          headers: Object.assign({}, corsHeaders, {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": "8",
            "X-UG-Attempts": String(res.attempts),
            "X-UG-Last-Model": res.lastModelTried,
            "X-UG-Latency-Ms": String(res.latencyMs)
          })
        }
      );
    } catch (err) {
      return jsonResp({ error: "Fortress Worker v4.5 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
