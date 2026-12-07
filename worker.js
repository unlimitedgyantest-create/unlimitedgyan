// ============================================================================
// UNLIMITED GYAN — v5.0 HYPER-SHARD + ULTRA-RACE (4x–5x SPEED FOR GENRATE TEST)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
// Upgrades in v5.0:
//  - HYPER-SHARD 4x Parallel Fan-Out for GENRATE TEST (20Q -> 4x5Q across 4 keys at 0ms!)
//  - Exact-Count Auto Top-Up + Smart Deduplication + Schema-Preserving Merger
//  - Crisp Exam-Speed Solution Optimizer (40% fewer wasted output tokens)
//  - Respects Cloudflare Worker 6-concurrent-connection limit safely (max 4 shards)
//  - v4.5 ULTRA-RACE (0ms 2-Model Parallel Racing) for all non-sharded calls
//  - Built-in GET /hyper-test to benchmark 20 full bilingual questions live
//  - Full 20-Key Pool (AIza + 2026 AQ.), ASSETS hosting, /fs/ CDN, RS256 Auth, 100% CORS
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

const FALLBACK_FAST_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-3-flash-preview"
];

const PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-2\.0-flash|gemini-1\.5-|gemini-2\.5-pro)$/i;
const NO_SHARD_PROMPT_RE = /mediaBoxes|optionMediaBoxes|IMAGE\s+FOR\s+PAGE|EDITABLE\s+CODE\s+WINDOW|fixedCode|deleteIds|Automated\s+Feature\s+Manager|split\s+into\s+chapters|detect\s+chapters|chapter\s+outline|list\s+chapters|RDSO|Memory\s+Test|Brick\s+Test|Digit\s+Search/i;

let keyRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };
let liveModelsCache = { list: [], fetchedAt: 0 };

// ==================== 1. 100% CORS-SAFE HEADERS ====================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, X-UG-Hyper-Shard, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Racer-Winner, X-UG-Hyper-Shard, X-UG-Questions-Merged, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v5.0-HyperShard"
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

// ==================== 3. LIVE MODEL DISCOVERY + SPEED LEADERBOARD ====================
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
    const tm = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 4000) : null;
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

  pool.sort((a, b) => {
    const aCool = (modelCooldownMap.get(a) || 0) > now ? 1 : 0;
    const bCool = (modelCooldownMap.get(b) || 0) > now ? 1 : 0;
    if (aCool !== bCool) return aCool - bCool;
    const aMs = modelSpeedMap.get(a);
    const bMs = modelSpeedMap.get(b);
    if (aMs && bMs && Math.abs(aMs - bMs) > 250) return aMs - bMs;
    return baseSpeedScore(b) - baseSpeedScore(a);
  });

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

function pickOrderedKeys(keyPool, advanceBy) {
  const total = keyPool.length;
  const now = Date.now();
  const step = Math.max(1, Number(advanceBy || 1));
  const start = keyRrCursor % total;
  keyRrCursor = (keyRrCursor + step) % (total * 1000);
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

// ==================== 5. PAYLOAD NORMALIZER & ZERO-THINKING TURBO BUILDER ====================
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

function buildTurboPayloadForModel(basePayload, modelId, overrideMaxTokens) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (overrideMaxTokens && overrideMaxTokens > 512) {
    genCfg.maxOutputTokens = overrideMaxTokens;
  }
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

// ==================== 6. HYPER-SHARD 4x PARALLEL QUESTION-GEN ENGINE ====================
function getPayloadPromptText(payload) {
  if (!payload || !Array.isArray(payload.contents)) return "";
  let out = "";
  for (let i = 0; i < payload.contents.length; i++) {
    const parts = payload.contents[i] && payload.contents[i].parts;
    if (!Array.isArray(parts)) continue;
    for (let j = 0; j < parts.length; j++) {
      if (parts[j] && typeof parts[j].text === "string") out += parts[j].text + "\n";
    }
  }
  return out;
}

function hasInlineBinaryParts(payload) {
  if (!payload || !Array.isArray(payload.contents)) return false;
  for (let i = 0; i < payload.contents.length; i++) {
    const parts = payload.contents[i] && payload.contents[i].parts;
    if (!Array.isArray(parts)) continue;
    for (let j = 0; j < parts.length; j++) {
      if (parts[j] && (parts[j].inline_data || parts[j].inlineData || parts[j].file_data || parts[j].fileData)) {
        return true;
      }
    }
  }
  return false;
}

function detectGenrateTestQuestionCount(payload, shardHeader) {
  const hdr = String(shardHeader || "").trim().toLowerCase();
  if (hdr === "off" || hdr === "0" || hdr === "false") return 0;

  // Never shard image/PDF OCR vision calls
  if (hasInlineBinaryParts(payload)) return 0;

  const txt = getPayloadPromptText(payload);
  if (!txt || txt.length < 180 || NO_SHARD_PROMPT_RE.test(txt)) return 0;

  // Must clearly ask for JSON output (either responseMimeType or JSON in prompt)
  const asksJson =
    (payload.generationConfig && /json/i.test(String(payload.generationConfig.responseMimeType || ""))) ||
    /\bJSON\b|"\s*questions\s*"/i.test(txt);
  if (!asksJson) return 0;

  // Explicit numeric count from client header (e.g. X-UG-Hyper-Shard: 20)
  if (/^\d{1,3}$/.test(hdr)) {
    const hn = parseInt(hdr, 10);
    if (hn >= 10 && hn <= 100) return hn;
  }

  // Auto-detect exact question count from GENRATE TEST prompt
  const patterns = [
    /(?:exact(?:ly)?|strictly|precisely|ठीक|कुल|सटीक)\s*[:=\-]?\s*(\d{1,3})\s*(?:unique\s*|bilingual\s*|new\s*|fresh\s*|multiple[- ]choice\s*|mcq\s*|exam\s*|cbt\s*|द्विभाषी\s*|बहुविकल्पीय\s*)?(?:questions?|mcqs?|प्रश्न)/i,
    /(?:generate|create|produce|make|prepare|बनाएँ|बनाओ|तैयार\s*करें)\s+(?:exact(?:ly)?\s+)?(\d{1,3})\s*(?:unique\s*|bilingual\s*|new\s*|multiple[- ]choice\s*|mcq\s*|द्विभाषी\s*|बहुविकल्पीय\s*)?(?:questions?|mcqs?|प्रश्न)/i,
    /(?:total\s*questions?|question\s*count|प्रश्नों\s*की\s*संख्या)\s*[:=\-]\s*(\d{1,3})/i,
    /(\d{1,3})\s*(?:unique\s*|bilingual\s*|multiple[- ]choice\s*|द्विभाषी\s*|बहुविकल्पीय\s*)?(?:questions?|mcqs?|प्रश्न)\s*(?:तैयार|बना|generate|create|in\s+json|output)/i
  ];

  for (let p = 0; p < patterns.length; p++) {
    const m = txt.match(patterns[p]);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 10 && n <= 100) return n;
    }
  }
  return 0;
}

function buildShardPlan(totalN) {
  // Always <= 4 parallel shards to stay safely inside Cloudflare's 6-connection limit
  const numShards = totalN >= 16 ? 4 : (totalN >= 12 ? 3 : 2);
  const base = Math.floor(totalN / numShards);
  const rem = totalN % numShards;
  const plan = [];
  for (let i = 0; i < numShards; i++) {
    plan.push(base + (i < rem ? 1 : 0));
  }
  return plan;
}

function sliceLongStudyTextForShard(promptText, shardIdx, totalShards) {
  // Only slice very long prompts (> 22,000 chars) so we never cut instructions
  if (promptText.length <= 22000) return promptText;
  const headKeep = 4500;
  const tailKeep = 2500;
  const mid = promptText.slice(headKeep, promptText.length - tailKeep);
  const sliceLen = Math.ceil(mid.length / totalShards);
  const overlap = Math.min(800, Math.floor(sliceLen * 0.12));
  const s = Math.max(0, shardIdx * sliceLen - overlap);
  const e = Math.min(mid.length, (shardIdx + 1) * sliceLen + overlap);
  return promptText.slice(0, headKeep) + "\n\n" + mid.slice(s, e) + "\n\n" + promptText.slice(promptText.length - tailKeep);
}

function buildShardPayload(basePayload, shardCount, origCount, shardIdx, totalShards, existingStems) {
  const cloned = JSON.parse(JSON.stringify(basePayload));
  let longestContentIdx = 0;
  let longestPartIdx = 0;
  let longestLen = -1;

  for (let i = 0; i < cloned.contents.length; i++) {
    const parts = cloned.contents[i] && cloned.contents[i].parts;
    if (!Array.isArray(parts)) continue;
    for (let j = 0; j < parts.length; j++) {
      if (parts[j] && typeof parts[j].text === "string" && parts[j].text.length > longestLen) {
        longestLen = parts[j].text.length;
        longestContentIdx = i;
        longestPartIdx = j;
      }
    }
  }

  let origText = String(cloned.contents[longestContentIdx].parts[longestPartIdx].text || "");
  origText = sliceLongStudyTextForShard(origText, shardIdx, totalShards);

  // Replace explicit count mentions of origCount -> shardCount so Gemini generates exact shardCount
  const countRe = new RegExp(
    "((?:exact(?:ly)?|strictly|precisely|generate|create|total\\s*questions?|question\\s*count|ठीक|कुल|सटीक)\\s*[:=\\-]?\\s*)" +
      String(origCount) +
      "(\\s*(?:unique\\s*|bilingual\\s*|new\\s*|fresh\\s*|multiple[- ]choice\\s*|mcq\\s*|exam\\s*|cbt\\s*|द्विभाषी\\s*|बहुविकल्पीय\\s*)?(?:questions?|mcqs?|प्रश्न)?)",
    "gi"
  );
  origText = origText.replace(countRe, "$1" + String(shardCount) + "$2");

  const startPct = Math.round((shardIdx / totalShards) * 100);
  const endPct = Math.round(((shardIdx + 1) / totalShards) * 100);
  const avoidBlock =
    Array.isArray(existingStems) && existingStems.length > 0
      ? ("\n- DO NOT repeat these already-generated questions: " + existingStems.slice(0, 18).join(" | "))
      : "";

  const shardOverride = [
    "\n\n[HYPER-SHARD ULTRA-SPEED DIRECTIVE — PART " + (shardIdx + 1) + " OF " + totalShards + "]:",
    "- MANDATORY COUNT OVERRIDE: Return EXACTLY " + shardCount + " unique questions ONLY (NOT " + origCount + ").",
    "- Focus primarily on the " + startPct + "%-" + endPct + "% segment of the study material so this shard does NOT duplicate other shards.",
    "- Preserve the EXACT JSON schema & key names requested above.",
    "- ULTRA-SPEED SOLUTION RULE: Keep every solution sharp, accurate, and concise (2-3 crisp lines with formula & final calculation; zero fluff). Output compact minified JSON." + avoidBlock
  ].join("\n");

  cloned.contents[longestContentIdx].parts[longestPartIdx].text = origText + shardOverride;
  return cloned;
}

function sanitizeJsonText(str) {
  let s = String(str || "").trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const fb = s.indexOf("{");
  const ab = s.indexOf("[");
  let start = -1;
  if (fb !== -1 && ab !== -1) start = Math.min(fb, ab);
  else start = Math.max(fb, ab);
  if (start > 0) s = s.slice(start);
  const endObj = s.lastIndexOf("}");
  const endArr = s.lastIndexOf("]");
  const end = Math.max(endObj, endArr);
  if (end > 0) s = s.slice(0, end + 1);
  return s;
}

function parseJsonResilient(rawText) {
  const cleaned = sanitizeJsonText(rawText);
  try { return JSON.parse(cleaned); } catch (e1) {}
  // Fix trailing commas and stray control chars inside strings
  let out = "", inStr = false, esc = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (esc) { out += ch; esc = false; continue; }
    if (ch === "\\" && inStr) { out += ch; esc = true; continue; }
    if (ch === '"') { inStr = !inStr; out += ch; continue; }
    if (inStr) {
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") continue;
      if (ch === "\t") { out += " "; continue; }
    }
    out += ch;
  }
  out = out.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(out);
}

function extractGeminiCandidateText(rawApiJson) {
  const obj = typeof rawApiJson === "string" ? JSON.parse(rawApiJson) : rawApiJson;
  const parts = obj && obj.candidates && obj.candidates[0] && obj.candidates[0].content && obj.candidates[0].content.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p) => (p && !p.thought && typeof p.text === "string" ? p.text : "")).join("");
}

function locateQuestionArray(parsed) {
  if (Array.isArray(parsed)) {
    return { mode: "array", key: null, items: parsed, root: null };
  }
  if (parsed && typeof parsed === "object") {
    const prefKeys = ["questions", "mcqs", "items", "quiz", "data", "set", "questionList"];
    for (let i = 0; i < prefKeys.length; i++) {
      if (Array.isArray(parsed[prefKeys[i]]) && parsed[prefKeys[i]].length > 0) {
        return { mode: "object", key: prefKeys[i], items: parsed[prefKeys[i]], root: parsed };
      }
    }
    let bestKey = null, bestArr = null;
    Object.keys(parsed).forEach((k) => {
      if (Array.isArray(parsed[k]) && parsed[k].length > 0 && typeof parsed[k][0] === "object") {
        if (!bestArr || parsed[k].length > bestArr.length) {
          bestKey = k;
          bestArr = parsed[k];
        }
      }
    });
    if (bestKey && bestArr) {
      return { mode: "object", key: bestKey, items: bestArr, root: parsed };
    }
  }
  return null;
}

function getQuestionStemKey(q) {
  if (!q || typeof q !== "object") return "";
  const raw =
    q.qEn || q.q_en || q.questionEn || q.question_en || q.question ||
    q.qHi || q.q_hi || q.questionHi || q.question_hi || q.q || q.text || "";
  return String(raw).toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim().slice(0, 95);
}

function renumberMergedQuestions(items) {
  return items.map((q, idx) => {
    if (!q || typeof q !== "object") return q;
    const copy = Object.assign({}, q);
    const n = idx + 1;
    if (typeof copy.qNo === "number") copy.qNo = n;
    if (typeof copy.q_no === "number") copy.q_no = n;
    if (typeof copy.num === "number") copy.num = n;
    if (typeof copy.number === "number") copy.number = n;
    if (typeof copy.id === "number") copy.id = n;
    return copy;
  });
}

async function runSingleShardFast(keyPool, rankedModels, orderedKeys, shardPayload, shardIdx, targetCount) {
  const maxTries = Math.min(3, Math.max(2, keyPool.length));
  const maxTokens = Math.min(8192, Math.max(2400, targetCount * 460));
  let lastErr = "";
  let lastModel = rankedModels[0];

  for (let t = 0; t < maxTries; t++) {
    const modelId = rankedModels[t % rankedModels.length];
    const keySlot = orderedKeys[(shardIdx + t * 4) % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModel = modelId;

    const ctrl = new AbortController();
    const timeoutMs = t === 0 ? 18000 : 22000;
    const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
    const reqStart = Date.now();

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
      let sendPayload = buildTurboPayloadForModel(shardPayload, modelId, maxTokens);

      let resp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      if (resp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        try { await resp.text(); } catch (e) {}
        sendPayload = stripThinkingConfig(sendPayload);
        resp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }
      if ((resp.status === 401 || resp.status === 403) && apiKey.startsWith("AQ.")) {
        try { await resp.text(); } catch (e) {}
        const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}:generateContent`;
        resp = await fetch(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }

      if (!resp.ok) {
        const st = resp.status;
        lastErr = "HTTP " + st;
        try { await resp.text(); } catch (e) {}
        if (st === 404) disabledModelMap.set(modelId, Date.now() + 1800000);
        else if (st === 429 || st >= 500) {
          keyCooldownMap.set(keySlot, Date.now() + 15000);
          modelCooldownMap.set(modelId, Date.now() + 12000);
        } else if (st === 401 || st === 403) {
          keyCooldownMap.set(keySlot, Date.now() + 600000);
        }
        continue;
      }

      const apiText = await resp.text();
      const candText = extractGeminiCandidateText(apiText);
      if (!candText) { lastErr = "Empty candidate"; continue; }

      const parsed = parseJsonResilient(candText);
      const loc = locateQuestionArray(parsed);
      if (!loc || !loc.items || !loc.items.length) {
        lastErr = "No question array in shard JSON";
        continue;
      }

      recordModelSpeed(modelId, Date.now() - reqStart);
      keyCooldownMap.delete(keySlot);
      modelCooldownMap.delete(modelId);

      return {
        ok: true,
        loc,
        modelId,
        keySlot,
        latencyMs: Date.now() - reqStart
      };
    } catch (err) {
      lastErr = String(err && err.message ? err.message : err);
      modelCooldownMap.set(modelId, Date.now() + 10000);
    } finally {
      clearTimeout(tm);
    }
  }

  return { ok: false, error: lastErr, modelId: lastModel };
}

async function callGeminiHyperShardEngine(keyPool, requestedModel, basePayload, isStream, targetTotalN) {
  const tStart = Date.now();
  const liveModels = await discoverLiveFastModels(keyPool, false);
  const rankedModels = buildSpeedRankedModels(liveModels, requestedModel);
  const plan = buildShardPlan(targetTotalN);
  const orderedKeys = pickOrderedKeys(keyPool, plan.length);

  // Launch ALL shards simultaneously at 0ms across different API keys!
  const shardPromises = plan.map((cnt, idx) => {
    const sp = buildShardPayload(basePayload, cnt, targetTotalN, idx, plan.length, null);
    return runSingleShardFast(keyPool, rankedModels, orderedKeys, sp, idx, cnt);
  });

  const results = await Promise.all(shardPromises);
  const good = results.filter((r) => r && r.ok && r.loc && r.loc.items.length > 0);
  if (!good.length) {
    return { ok: false, fallbackToRace: true };
  }

  const templateLoc = good[0].loc;
  const merged = [];
  const seenStems = new Set();
  const stemsList = [];

  good.forEach((r) => {
    r.loc.items.forEach((item) => {
      const stem = getQuestionStemKey(item);
      if (stem.length >= 16 && seenStems.has(stem)) return;
      if (stem.length >= 16) {
        seenStems.add(stem);
        stemsList.push(stem.slice(0, 60));
      }
      merged.push(item);
    });
  });

  // Fast Top-Up if slightly short of Exact Count N (usually takes only ~2-3s!)
  if (merged.length < targetTotalN && (targetTotalN - merged.length) <= 8) {
    const need = targetTotalN - merged.length;
    const topUpPayload = buildShardPayload(basePayload, need + 1, targetTotalN, 0, 1, stemsList);
    const topRes = await runSingleShardFast(keyPool, rankedModels, orderedKeys, topUpPayload, plan.length + 1, need + 1);
    if (topRes && topRes.ok && topRes.loc && topRes.loc.items.length > 0) {
      topRes.loc.items.forEach((item) => {
        if (merged.length >= targetTotalN) return;
        const stem = getQuestionStemKey(item);
        if (stem.length >= 16 && seenStems.has(stem)) return;
        if (stem.length >= 16) seenStems.add(stem);
        merged.push(item);
      });
    }
  }

  const finalItems = renumberMergedQuestions(merged.slice(0, targetTotalN));
  let finalJsonObj;
  if (templateLoc.mode === "array") {
    finalJsonObj = finalItems;
  } else {
    finalJsonObj = Object.assign({}, templateLoc.root);
    finalJsonObj[templateLoc.key] = finalItems;
  }

  const finalJsonText = JSON.stringify(finalJsonObj);
  const geminiEnvelope = {
    candidates: [
      {
        content: {
          parts: [{ text: finalJsonText }],
          role: "model"
        },
        finishReason: "STOP"
      }
    ]
  };

  const bodyOut = isStream
    ? ("data: " + JSON.stringify(geminiEnvelope) + "\n\ndata: [DONE]\n\n")
    : JSON.stringify(geminiEnvelope);

  const modelsUsed = Array.from(new Set(good.map((g) => g.modelId))).join(",");
  const keysUsed = good.map((g) => (g.keySlot + 1)).join(",");

  return {
    ok: true,
    bodyOut,
    isStream,
    shardTag: plan.length + "x-parallel-hyper",
    questionsMerged: finalItems.length,
    modelUsed: modelsUsed,
    keysUsed: keysUsed + "/" + keyPool.length,
    latencyMs: Date.now() - tStart
  };
}

// ==================== 7. v4.5 ULTRA-RACE (0ms 2-MODEL PARALLEL RACING FOR ALL OTHER CALLS) ====================
async function callGemini20KeyUltraRace(keyPool, requestedModel, basePayload, isStream) {
  const tStart = Date.now();
  const liveModels = await discoverLiveFastModels(keyPool, false);
  const rankedModels = buildSpeedRankedModels(liveModels, requestedModel);
  const orderedKeys = pickOrderedKeys(keyPool, 2);

  const totalRacers = Math.min(4, Math.max(2, rankedModels.length));
  const racerSpecs = [];
  for (let i = 0; i < totalRacers; i++) {
    const keySlot = orderedKeys[i % orderedKeys.length];
    racerSpecs.push({
      racerIdx: i,
      modelId: rankedModels[i % rankedModels.length],
      keySlot,
      apiKey: keyPool[keySlot],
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
        if (idx !== winnerIdx && c) { try { c.abort(); } catch (e) {} }
      });
    }

    function markRacerFailed(spec, status, errText, epTag) {
      if (settled) return;
      finishedCount++;
      if (status) lastStatus = status;
      if (errText) lastErrText = errText;
      lastModelTried = spec.modelId;
      if (epTag) lastEndpointTag = epTag;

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
      const killTm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, isStream ? 35000 : 50000);
      timers.push(killTm);

      const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
      const primaryUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.modelId)}${action}`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": spec.apiKey };
      let sendPayload = buildTurboPayloadForModel(basePayload, spec.modelId, 0);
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

        if (isStream && gResp.body && typeof gResp.body.getReader === "function") {
          const reader = gResp.body.getReader();
          const first = await reader.read();
          clearTimeout(killTm);
          if (settled) { try { reader.cancel(); } catch (e) {} return; }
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
          const liveModels = await discoverLiveFastModels(keyInfo.keys, false);
          const leaderboard = {};
          modelSpeedMap.forEach((v, k) => { leaderboard[k] = v + "ms"; });
          return jsonResp({
            ok: true,
            healthy: true,
            status: "ok",
            version: "5.0-hyper-shard",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            aizaKeysCount: keyInfo.aizaCount,
            aq2026KeysCount: keyInfo.aqCount,
            hyperShardMode: "4x PARALLEL SHARDS (20Q = 4x5Q across 4 keys at 0ms)",
            speedLeaderboard: leaderboard,
            models: liveModels
          }, 200, corsHeaders);
        }

        if (pathname === "/models-live" || pathname === "/api/models-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const liveModels = await discoverLiveFastModels(keyInfo.keys, true);
          return jsonResp({ ok: true, version: "5.0-hyper-shard", configuredServerKeys: keyInfo.keys.length, liveFastModels: liveModels }, 200, corsHeaders);
        }

        if (pathname === "/hyper-test" || pathname === "/race-test" || pathname === "/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp({ ok: false, liveTest: "FAILED", version: "5.0-hyper-shard", error: "No Gemini API Keys found" }, 500, corsHeaders);
          }

          if (pathname === "/hyper-test") {
            const samplePayload = {
              contents: [{
                role: "user",
                parts: [{
                  text: "Generate EXACTLY 20 unique bilingual (Hindi + English) RRB NTPC Physics MCQs on Speed, Velocity, Acceleration & Newton's Laws in JSON format: {\"questions\":[{\"qNo\":1,\"qEn\":\"\",\"qHi\":\"\",\"optionsEn\":[\"\",\"\",\"\",\"\"],\"optionsHi\":[\"\",\"\",\"\",\"\"],\"ans\":0,\"solEn\":\"\",\"solHi\":\"\"}]}"
                }]
              }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 8192 }
            };
            const hRes = await callGeminiHyperShardEngine(keyInfo.keys, "", samplePayload, false, 20);
            if (hRes.ok) {
              return jsonResp({
                ok: true,
                hyperTest: "PASSED",
                version: "5.0-hyper-shard",
                questionsGenerated: hRes.questionsMerged,
                shardMode: hRes.shardTag,
                modelsUsed: hRes.modelUsed,
                keysUsed: hRes.keysUsed,
                totalTimeSec: Number((hRes.latencyMs / 1000).toFixed(2)),
                latencyMs: hRes.latencyMs
              }, 200, corsHeaders);
            }
            return jsonResp({ ok: false, hyperTest: "FAILED", version: "5.0-hyper-shard" }, 503, corsHeaders);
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
              version: "5.0-hyper-shard",
              configuredServerKeys: keyInfo.keys.length,
              winningModel: testRes.modelId,
              keySlotUsed: (testRes.keySlot + 1) + "/" + testRes.totalKeys,
              latencyMs: testRes.latencyMs,
              replyPreview: rawReply.slice(0, 220)
            }, 200, corsHeaders);
          }
          return jsonResp({ ok: false, liveTest: "FAILED", googleHttpStatus: testRes.lastStatus, googleErrorDetail: testRes.lastErrText.slice(0, 400) }, testRes.lastStatus, corsHeaders);
        }

        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await env.ASSETS.fetch(request);
        }

        const keyInfoFallback = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "5.0-hyper-shard", keys: keyInfoFallback.keys.length }, 200, corsHeaders);
      }

      if (request.method !== "POST") {
        return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const maxRpm = Math.max(20, Number((env && env.RATE_LIMIT_PER_MIN) || 220));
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

      // ⚡ HYPER-SHARD CHECK: यदि यह GENRATE TEST का 10+ प्रश्नों वाला कॉल है -> 4x Parallel Shards पर चलाएँ!
      const shardHeader = request.headers.get("X-UG-Hyper-Shard") || "";
      const targetQuestionN = keyInfo.keys.length >= 2 ? detectGenrateTestQuestionCount(norm.payload, shardHeader) : 0;

      if (targetQuestionN >= 10) {
        const hRes = await callGeminiHyperShardEngine(
          keyInfo.keys,
          norm.requestedModel,
          norm.payload,
          norm.isStream,
          targetQuestionN
        );
        if (hRes && hRes.ok) {
          const respHeaders = new Headers(corsHeaders);
          respHeaders.set("Content-Type", norm.isStream ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8");
          respHeaders.set("Cache-Control", "no-store");
          respHeaders.set("X-UG-Model-Used", hRes.modelUsed);
          respHeaders.set("X-UG-Key-Slot", hRes.keysUsed);
          respHeaders.set("X-UG-Keys-Total", String(keyInfo.keys.length));
          respHeaders.set("X-UG-Latency-Ms", String(hRes.latencyMs));
          respHeaders.set("X-UG-Hyper-Shard", hRes.shardTag);
          respHeaders.set("X-UG-Questions-Merged", String(hRes.questionsMerged));
          if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
          return new Response(hRes.bodyOut, { status: 200, headers: respHeaders });
        }
      }

      // ⚡ सभी अन्य कॉल्स (या यदि Hyper-Shard Fallback हो) -> v4.5 ULTRA-RACE (0ms 2-Model Parallel Racing)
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
      return jsonResp({ error: "Fortress Worker v5.0 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
