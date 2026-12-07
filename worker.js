// ============================================================================
// UNLIMITED GYAN — FORTRESS + ASSETS + 20-KEY AUTO-2026 GEMINI WORKER (v4.0)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
//
// Features:
//  1. Website Hosting Safe: GET / व सभी स्टैटिक फ़ाइलें env.ASSETS.fetch() से चलती रहेंगी
//  2. Case-Insensitive 20-Key Pool: Gemini_API_Key_1..20, GEMINI_API_KEY_1..20, GEMINI_API_KEYS सबको ऑटो-पढ़ेगा
//  3. Automatic 2026 Free Gemini Model Rotation: हर 404/429/500/502/503/504/Timeout पर
//     0ms में नई Key + नया 2026 Free Model बदल देगा (चाहे GENRATE TEST हो, Simulator हो या RDSO!)
//  4. Zero-Lag Edge CDN (/fs/...): दोनों फॉर्मेट (/fs/manifest व /fs/artifacts/...) समर्थित
//  5. Google RS256 Auth Ready + Anti-DDoS Rate Limiter + 100% CORS-Safe + /health + /test-live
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
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v4.0-Auto2026"
  };
}

function jsonResp(obj, status, baseHeaders, extraHeaders) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: Object.assign({}, baseHeaders, { "Content-Type": "application/json; charset=utf-8" }, extraHeaders || {})
  });
}

// ==================== 2. CASE-INSENSITIVE 20-KEY POOL (Gemini_API_Key_1..20 + ALL VARIANTS) ====================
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

function extractGeminiTokens(rawStr, allowNonAiza) {
  const s = String(rawStr || "").trim();
  if (!s) return [];
  const out = [];
  const aiza = s.match(/AIza[0-9A-Za-z_-]{30,50}/g);
  if (aiza && aiza.length) {
    aiza.forEach((k) => out.push(k.trim()));
  }
  if (allowNonAiza && !out.length) {
    s.split(/[\r\n,;|\s]+/).forEach((part) => {
      const c = part.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
      if (c.length >= 24 && !/^https?:\/\//i.test(c) && c !== "UG_CF_PROXY_ACTIVE" && !c.startsWith("AQ.Ab8RN6")) {
        out.push(c);
      }
    });
  }
  return out;
}

async function collectAll20Keys(env, request, reqBody) {
  const rawList = [];
  const matchedVarNames = [];

  try {
    if (env && typeof env === "object") {
      // सभी Keys को नाम के क्रम (1..20) में क्रमबद्ध करके पढ़ें
      const envNames = Object.keys(env).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
      for (let i = 0; i < envNames.length; i++) {
        const envName = envNames[i];
        const up = String(envName || "").toUpperCase();

        // ASSETS, Firebase या Config वेरिएबल कभी Gemini Key न मानें
        if (
          up === "ASSETS" ||
          up.includes("FIREBASE") ||
          up === "ALLOWED_ORIGINS" ||
          up === "STRICT_ORIGIN" ||
          up === "REQUIRE_AUTH" ||
          up === "RATE_LIMIT_PER_MIN" ||
          up === "ALLOW_CLIENT_KEY"
        ) {
          continue;
        }

        let envVal;
        try { envVal = env[envName]; } catch (e) { continue; }
        const strVal = await resolveEnvString(envVal);
        if (!strVal) continue;

        // Case-Insensitive मिलान: Gemini_API_Key_1..20, GEMINI_API_KEY, GEMINI_API_KEYS, GOOGLE_API_KEY आदि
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
  for (let j = 0; j < rawList.length; j++) {
    const k = rawList[j];
    if (!k || k.length < 22 || k === "UG_CF_PROXY_ACTIVE" || k.startsWith("AQ.Ab8RN6")) continue;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(k);
    }
    if (unique.length >= 30) break;
  }
  return { keys: unique, matchedVarNames };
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

// ==================== 5. UNIVERSAL AUTO-2026 MODEL ROTATION & 20-KEY FAILOVER ====================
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

  return { isStream, requestedModel, payload };
}

function buildRotated2026ModelQueue(requestedModel) {
  const now = Date.now();
  // Round-Robin रोटेशन ताकि हर कॉल पर अलग 2026 Free Model का कोटा इस्तेमाल हो
  const activeFree = FREE_2026_MODELS.filter((m) => !(disabledModelMap.get(m) > now));
  const pool = activeFree.length ? activeFree : FREE_2026_MODELS.slice();
  const rrStart = (modelRrCursor++) % pool.length;
  const rotated = pool.slice(rrStart).concat(pool.slice(0, rrStart));

  // यदि पुराना 2.5 या Paid/Dead मॉडल माँगा गया हो -> पहले 2026 Free Models आज़माएँ, फिर 2.5 को बैकअप रखें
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

  // जो मॉडल Cooldown में नहीं हैं उन्हें पहले रखें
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

  // हर प्रयास पर अगली Key + अगला 2026 Model इस्तेमाल करें ताकि 503/429 पर कभी न रुके!
  const MAX_ATTEMPTS = Math.min(10, Math.max(6, modelQueue.length));
  let attempts = 0;
  let lastStatus = 503;
  let lastErrText = "";
  let lastModelTried = modelQueue[0];

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const modelId = modelQueue[i % modelQueue.length];
    const keySlot = orderedKeys[i % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModelTried = modelId;
    attempts++;

    const endpoint = isStream
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      let sendPayload = payload;
      let gResp = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sendPayload)
        },
        22000
      );

      // 400 आने पर thinkingConfig हटाकर तुरंत उसी मॉडल पर retry करें
      if (gResp.status === 400 && sendPayload && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        const cleanCfg = Object.assign({}, sendPayload.generationConfig);
        delete cleanCfg.thinkingConfig;
        sendPayload = Object.assign({}, sendPayload, { generationConfig: cleanCfg });
        gResp = await fetchWithTimeout(
          endpoint,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sendPayload)
          },
          22000
        );
      }

      if (gResp.ok) {
        keyCooldownMap.delete(keySlot);
        modelCooldownMap.delete(modelId);
        return { ok: true, response: gResp, modelId, keySlot, totalKeys, attempts };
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
      lastErrText = JSON.stringify({ error: "Upstream timeout/network: " + String(netErr && netErr.message ? netErr.message : netErr) });
      modelCooldownMap.set(modelId, Date.now() + 15000);
      continue;
    }
  }

  return { ok: false, lastStatus, lastErrText, lastModelTried, attempts };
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
          return jsonResp(
            {
              ok: true,
              healthy: true,
              status: "ok",
              version: "4.0",
              workerHost: url.host,
              cors: "ENABLED",
              assetsBound: !!(env && env.ASSETS),
              keys: keyInfo.keys.length,
              keysCount: keyInfo.keys.length,
              configuredServerKeys: keyInfo.keys.length,
              matchedSecretNamesCount: keyInfo.matchedVarNames.length,
              models: FREE_2026_MODELS
            },
            200,
            corsHeaders
          );
        }

        // 3) Live 20-Key + 2026 Model Diagnostic (/test-live या /api/test-live)
        if (pathname === "/test-live" || pathname === "/api/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp({ ok: false, liveTest: "FAILED", configuredServerKeys: 0, error: "No Gemini API Keys detected in Worker Secrets" }, 500, corsHeaders);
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
                version: "4.0",
                configuredServerKeys: keyInfo.keys.length,
                modelUsed: testRes.modelId,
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
              configuredServerKeys: keyInfo.keys.length,
              lastModelTried: testRes.lastModelTried,
              googleHttpStatus: testRes.lastStatus,
              googleErrorDetail: testRes.lastErrText.slice(0, 500)
            },
            testRes.lastStatus,
            corsHeaders
          );
        }

        // 4) Website Static Assets (आपकी वेबसाइट https://unlimitedgyan.unlimitedgyantest.workers.dev/ सुरक्षित खुलेगी!)
        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await env.ASSETS.fetch(request);
        }

        const keyInfoFallback = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "4.0", keys: keyInfoFallback.keys.length, models: FREE_2026_MODELS }, 200, corsHeaders);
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
        return jsonResp({ error: "Cloudflare Worker Secrets में कोई Gemini API Key नहीं मिली!" }, 500, corsHeaders);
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
      return jsonResp({ error: "Fortress Worker v4.0 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
