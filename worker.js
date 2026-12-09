// ============================================================================
// UNLIMITED GYAN — v6.5 ATOMIC SHIELD AUTO-RESCUE + ZERO-CACHE + 20-KEY ENGINE
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
// Permanent Fixes in v6.5:
//  - ZERO Edge Cache for permanent_shield_bundle, shield_chunk_*, manifest, registry
//  - NEW GET /shield-bundle  (Atomic server-side assembled + verified Shield JSON)
//  - NEW GET /diagnose-shield (Instant X-Ray health report for Firestore Shield chunks)
//  - Automatic HTML Shield Auto-Rescue + Anti-Quarantine Guard on GET / (ASSETS)
//  - Preserves ALL routes: /gt-ultra, /studio-page, /micro-q, /stream, /fs/, /health, /speed-20key
// ============================================================================

const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";

const SUB_1S_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-4-hydrogen"
];

const ALL_2026_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash"
];

const SLOW_OR_PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-3-flash-preview|gemini-2\.5-pro|gemini-2\.5-flash$|gemini-2\.0-flash|gemini-1\.5-)/i;

let keyRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };

// ==================== 1. CORS HEADERS ====================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, X-UG-Hyper-Shard, X-UG-Key-Index, X-UG-Micro-Shard, X-UG-Studio-Page, X-UG-GT-Ultra, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Studio-Page, X-UG-GT-Ultra, X-UG-Micro-Shard, X-UG-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v6.5-Atomic-Rescue"
  };
}

function jsonResp(obj, status, baseHeaders, extraHeaders) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: Object.assign({}, baseHeaders, { "Content-Type": "application/json; charset=utf-8" }, extraHeaders || {})
  });
}

// ==================== 2. 20-KEY POOL ====================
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
  const skipSet = new Set(["ASSETS", "ALLOWED_ORIGINS", "STRICT_ORIGIN", "REQUIRE_AUTH", "RATE_LIMIT_PER_MIN", "ALLOW_CLIENT_KEY"]);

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
  for (let j = 0; j < rawList.length; j++) {
    const k = rawList[j];
    if (!k || k.length < 20 || k === "UG_CF_PROXY_ACTIVE") continue;
    if (!seen.has(k)) { seen.add(k); unique.push(k); }
    if (unique.length >= 30) break;
  }
  return { keys: unique };
}

// ==================== 3. FIRESTORE DIRECT READER & ATOMIC SHIELD ASSEMBLER ====================
function decodeFsVal(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue && Array.isArray(v.arrayValue.values)) ? v.arrayValue.values.map(decodeFsVal) : [];
  if ("mapValue" in v) {
    const f = (v.mapValue && v.mapValue.fields) ? v.mapValue.fields : {};
    const o = {};
    Object.keys(f).forEach((k) => { o[k] = decodeFsVal(f[k]); });
    return o;
  }
  return null;
}

function decodeFsDoc(json) {
  if (!json || !json.fields) return null;
  const out = {};
  Object.keys(json.fields).forEach((k) => { out[k] = decodeFsVal(json.fields[k]); });
  return out;
}

async function fetchFirestoreBundleDocDirect(env, docId) {
  const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();
  const fbKey = await resolveEnvString(env && env.FIREBASE_API_KEY);
  const fsUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) +
    "/databases/(default)/documents/" +
    ALLOWED_PUBLIC_PREFIX + BUNDLE_COL + "/" +
    encodeURIComponent(docId) +
    (fbKey ? ("?key=" + encodeURIComponent(fbKey.trim())) : "");

  const resp = await fetch(fsUrl, {
    method: "GET",
    headers: { "Cache-Control": "no-cache" },
    cf: { cacheTtl: 0, cacheEverything: false }
  });
  if (!resp.ok) return { ok: false, status: resp.status, data: null };
  const json = await resp.json();
  return { ok: true, status: 200, data: decodeFsDoc(json) };
}

async function assembleAtomicShieldBundle(env) {
  const t0 = Date.now();
  const manRes = await fetchFirestoreBundleDocDirect(env, "permanent_shield_bundle");
  if (!manRes.ok || !manRes.data) {
    return {
      ok: false,
      step: "manifest",
      status: manRes.status,
      error: "Firestore से permanent_shield_bundle लोड नहीं हुआ (HTTP " + manRes.status + ")",
      elapsedMs: Date.now() - t0
    };
  }

  const d = manRes.data;
  const shieldVersion = Number(d.shieldVersion || 1);
  const isChunked = Boolean(d.isChunked);
  const chunkCount = Number(d.chunkCount || 0);
  const chunkPrefix = String(d.chunkPrefix || "shield_chunk_");

  if (!isChunked && typeof d.jsCode === "string" && d.jsCode.trim().length > 100) {
    return {
      ok: true,
      shieldVersion,
      isChunked: false,
      chunkCount: 0,
      chunkPrefix,
      totalFeaturesCount: Number(d.totalFeaturesCount || 0),
      cssText: String(d.cssText || ""),
      jsCode: String(d.jsCode || ""),
      cssBytes: String(d.cssText || "").length,
      jsBytes: String(d.jsCode || "").length,
      elapsedMs: Date.now() - t0
    };
  }

  if (!isChunked || chunkCount <= 0) {
    return {
      ok: false,
      step: "empty_shield",
      shieldVersion,
      isChunked,
      chunkCount,
      error: "permanent_shield_bundle में jsCode खाली है और chunkCount = 0 है — Cloud Uploader से 'Shield Auto-Sync करें' दबाएँ।",
      elapsedMs: Date.now() - t0
    };
  }

  const parts = new Array(chunkCount);
  const chunkVersions = new Array(chunkCount);
  const chunkSizes = new Array(chunkCount);
  const missing = [];

  for (let start = 0; start < chunkCount; start += 4) {
    const batch = [];
    for (let i = start; i < Math.min(chunkCount, start + 4); i++) {
      batch.push((async (idx) => {
        const cRes = await fetchFirestoreBundleDocDirect(env, chunkPrefix + idx);
        if (!cRes.ok || !cRes.data || typeof cRes.data.data !== "string") {
          missing.push(chunkPrefix + idx + " (HTTP " + cRes.status + ")");
          parts[idx] = null;
          chunkVersions[idx] = -1;
          chunkSizes[idx] = 0;
        } else {
          parts[idx] = cRes.data.data;
          chunkVersions[idx] = Number(cRes.data.shieldVersion || 0);
          chunkSizes[idx] = cRes.data.data.length;
        }
      })(i));
    }
    await Promise.all(batch);
  }

  if (missing.length > 0) {
    return {
      ok: false,
      step: "missing_chunks",
      shieldVersion,
      chunkPrefix,
      chunkCount,
      missing,
      chunkVersions,
      error: "कुछ Shield चंक्स Firestore में नहीं मिले: " + missing.join(", "),
      elapsedMs: Date.now() - t0
    };
  }

  const rawJoined = parts.join("");
  let parsed = null;
  try {
    parsed = JSON.parse(rawJoined);
  } catch (parseErr) {
    return {
      ok: false,
      step: "json_parse",
      shieldVersion,
      chunkPrefix,
      chunkCount,
      chunkVersions,
      chunkSizes,
      joinedLength: rawJoined.length,
      error: "Shield Chunks का JSON टूट गया (" + String(parseErr && parseErr.message || parseErr) + ") — Cloud Uploader में 1 बार 'Shield Auto-Sync करें' दबाएँ।",
      elapsedMs: Date.now() - t0
    };
  }

  const cssText = String((parsed && parsed.cssText) || "");
  const jsCode = String((parsed && parsed.jsCode) || "");
  if (!jsCode.trim()) {
    return {
      ok: false,
      step: "empty_js",
      shieldVersion,
      chunkCount,
      chunkVersions,
      error: "असेंबल किए गए Shield में jsCode खाली मिला।",
      elapsedMs: Date.now() - t0
    };
  }

  return {
    ok: true,
    shieldVersion,
    isChunked: true,
    chunkCount,
    chunkPrefix,
    chunkVersions,
    chunkSizes,
    totalFeaturesCount: Number(d.totalFeaturesCount || 0),
    cssText,
    jsCode,
    cssBytes: cssText.length,
    jsBytes: jsCode.length,
    elapsedMs: Date.now() - t0
  };
}

// ==================== 4. HTML AUTO-RESCUE INJECTOR (PERMANENT OLD-SITE KILLER) ====================
function injectPermanentShieldAutoRescue(htmlText) {
  const html = String(htmlText || "");
  if (!html || html.indexOf("ug-worker-shield-rescue-v65") !== -1) return html;
  if (html.indexOf("DecompressionStream") !== -1) return html;

  const CLOSE_SC = "</" + "script>";

  const headAntiQuarantine = [
    '<script id="ug-worker-antiquarantine-v65">',
    '(function(){',
    '  try{',
    '    var bp=JSON.parse(localStorage.getItem("ug_ai_boot_profile_v1")||"null");',
    '    if(bp&&Array.isArray(bp.quarantinedKeys)&&bp.quarantinedKeys.length){',
    '      bp.quarantinedKeys=[];',
    '      localStorage.setItem("ug_ai_boot_profile_v1",JSON.stringify(bp));',
    '    }',
    '  }catch(e){}',
    '})();',
    CLOSE_SC
  ].join("\n");

  const bodyAutoRescue = [
    '<script id="ug-worker-shield-rescue-v65">',
    '(function(){',
    '  "use strict";',
    '  var qs=new URLSearchParams(window.location.search);',
    '  if(qs.has("safe")||qs.has("nopatch")||qs.has("page"))return;',
    '  var rescuing=false,done=false;',
    '  function saveIdbShield(obj){',
    '    try{',
    '      if(!window.indexedDB)return;',
    '      var r=indexedDB.open("UGT_AutoSync_DB_unlimited-gyan1",1);',
    '      r.onupgradeneeded=function(e){try{if(!e.target.result.objectStoreNames.contains("bundles"))e.target.result.createObjectStore("bundles");}catch(e2){}};',
    '      r.onsuccess=function(e){try{var db=e.target.result;if(db.objectStoreNames.contains("bundles")){db.transaction("bundles","readwrite").objectStore("bundles").put(obj,"cloud_permanent_shield_v1");}}catch(e3){}};',
    '    }catch(e){}',
    '  }',
    '  async function runShieldRescue(tag){',
    '    if(done||rescuing||window.__UG_CLOUD_SHIELD_EXECUTED__)return;',
    '    rescuing=true;',
    '    try{',
    '      var resp=await fetch("/shield-bundle?t="+Date.now(),{cache:"no-store"});',
    '      if(!resp.ok)throw new Error("HTTP "+resp.status);',
    '      var d=await resp.json();',
    '      if(!d||!d.ok||!d.jsCode)throw new Error((d&&d.error)||"Empty shield bundle");',
    '      new Function(d.jsCode);',
    '      if(d.cssText&&!document.getElementById("ug-permanent-main-lock-css")){',
    '        var stEl=document.createElement("style");',
    '        stEl.id="ug-permanent-main-lock-css";',
    '        stEl.textContent=d.cssText;',
    '        (document.head||document.documentElement).appendChild(stEl);',
    '      }',
    '      if(!document.getElementById("ug-permanent-main-lock-shield")){',
    '        var scEl=document.createElement("script");',
    '        scEl.id="ug-permanent-main-lock-shield";',
    '        scEl.textContent=d.jsCode+"\\n//# sourceURL=ug_rescued_shield_v"+(d.shieldVersion||1)+".js";',
    '        (document.head||document.documentElement).appendChild(scEl);',
    '      }',
    '      window.__UG_CLOUD_SHIELD_MOUNTED__=true;',
    '      window.__UG_CLOUD_SHIELD_VERSION__=d.shieldVersion||1;',
    '      window.__UG_SHIELD_RESCUED_BY__="worker-v6.5-"+tag;',
    '      saveIdbShield({shieldVersion:d.shieldVersion||1,cssText:d.cssText||"",jsCode:d.jsCode||""});',
    '      if(typeof window.__UG_KICK_STAGE2_SHIELD__==="function"){try{window.__UG_KICK_STAGE2_SHIELD__();}catch(e){}}',
    '      done=true;',
    '    }catch(err){',
    '      window.__UG_SHIELD_RESCUE_ERROR__=String(err&&err.message||err);',
    '      console.error("[UG Shield Auto-Rescue v6.5]",err);',
    '    }finally{rescuing=false;}',
    '  }',
    '  setTimeout(function(){if(!window.__UG_CLOUD_SHIELD_EXECUTED__)void runShieldRescue("t1");},2100);',
    '  setTimeout(function(){if(!window.__UG_CLOUD_SHIELD_EXECUTED__)void runShieldRescue("t2");},4600);',
    '})();',
    CLOSE_SC
  ].join("\n");

  let out = html;
  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => m + "\n" + headAntiQuarantine);
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, bodyAutoRescue + "\n</body>");
  } else {
    out = out + "\n" + bodyAutoRescue;
  }
  return out;
}

// ==================== 5. ZERO-CACHE FIRESTORE PROXY (/fs/*) ====================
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
  const verParam = String(url.searchParams.get("v") || "").replace(/[^a-zA-Z0-9_.-]/g, "");
  const qs = new URLSearchParams(url.searchParams);
  qs.delete("fresh");
  qs.delete("nocache");
  qs.delete("v");
  const fbKey = await resolveEnvString(env && env.FIREBASE_API_KEY);
  if (!qs.get("key") && fbKey) qs.set("key", fbKey.trim());

  const fsUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) +
    "/databases/(default)/documents/" +
    docPath +
    (qs.toString() ? ("?" + qs.toString()) : "");

  // 🚨 NEVER CACHE Shield docs, Shield chunks, Manifest or Registry on Cloudflare Edge!
  const neverEdgeCache =
    url.searchParams.has("fresh") ||
    url.searchParams.has("nocache") ||
    /(?:shield|manifest|registry|bundle|meta)/i.test(docPath);

  const cache = !neverEdgeCache && typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = cache
    ? new Request("https://ug-edge-v65.internal/fs/" + projectId + "/" + docPath + (verParam ? ("?v=" + verParam) : ""), { method: "GET" })
    : null;

  if (cache && cacheKey) {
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

  const upstream = await fetch(fsUrl, {
    method: "GET",
    cf: neverEdgeCache ? { cacheTtl: 0, cacheEverything: false } : undefined
  });
  if (!upstream.ok) return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);

  const bodyText = await upstream.text();
  const edgeTtl = neverEdgeCache ? 0 : 120;
  const response = new Response(bodyText, {
    status: 200,
    headers: Object.assign({}, corsHeaders, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": neverEdgeCache ? "no-store, no-cache, must-revalidate" : ("public, max-age=" + edgeTtl + ", s-maxage=" + edgeTtl),
      "X-UG-Edge-Cache": neverEdgeCache ? "BYPASS-LIVE" : "MISS"
    })
  });
  if (cache && cacheKey && ctx && typeof ctx.waitUntil === "function") {
    try { ctx.waitUntil(cache.put(cacheKey, response.clone())); } catch (e) {}
  }
  return response;
}

// ==================== 6. MODEL RANKER, AUTH, RATE LIMIT & 20-KEY GEMINI RUNNERS ====================
function baseSpeedScore(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-3.5-flash-lite") return 100;
  if (s === "gemini-3.1-flash-lite") return 98;
  if (s === "gemini-2.5-flash-lite") return 96;
  if (s === "gemini-4-hydrogen") return 88;
  if (s === "gemini-3.8-flash") return 72;
  if (s === "gemini-3.6-flash") return 70;
  return 0;
}

function recordModelSpeed(modelId, ms) {
  if (!modelId || !isFinite(ms) || ms <= 0) return;
  const prev = modelSpeedMap.get(modelId);
  modelSpeedMap.set(modelId, prev ? Math.round(prev * 0.65 + ms * 0.35) : Math.round(ms));
}

function buildFastestModelsOrder(requestedModel, preferSub1sOnly) {
  const now = Date.now();
  const sourceList = preferSub1sOnly ? SUB_1S_FAST_MODELS : ALL_2026_FAST_MODELS;
  const avail = sourceList.filter((m) => !(disabledModelMap.get(m) > now));
  const pool = avail.length ? avail.slice() : sourceList.slice();
  pool.sort((a, b) => {
    const aCool = (modelCooldownMap.get(a) || 0) > now ? 1 : 0;
    const bCool = (modelCooldownMap.get(b) || 0) > now ? 1 : 0;
    if (aCool !== bCool) return aCool - bCool;
    const aMs = modelSpeedMap.get(a);
    const bMs = modelSpeedMap.get(b);
    if (aMs && bMs && Math.abs(aMs - bMs) > 250) return aMs - bMs;
    return baseSpeedScore(b) - baseSpeedScore(a);
  });
  if (requestedModel && !SLOW_OR_PAID_OR_DEAD_RE.test(requestedModel) && pool.includes(requestedModel) && !((modelCooldownMap.get(requestedModel) || 0) > now)) {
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
  const ready = [], cooling = [], stride = total === 20 ? 7 : 1, used = new Set();
  for (let i = 0; i < total; i++) {
    let idx = (start + i * stride) % total;
    if (used.has(idx)) { for (let f = 0; f < total; f++) { if (!used.has(f)) { idx = f; break; } } }
    used.add(idx);
    if ((keyCooldownMap.get(idx) || 0) > now) cooling.push(idx);
    else ready.push(idx);
  }
  return ready.concat(cooling);
}

function base64UrlToBytes(str) {
  const b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeJwtJson(part) { return JSON.parse(new TextDecoder("utf-8").decode(base64UrlToBytes(part))); }
async function fetchGoogleAuthJwks(forceRefresh) {
  const now = Date.now();
  if (!forceRefresh && googleJwksCache.keys.length > 0 && (now - googleJwksCache.fetchedAt) < 3600000) return googleJwksCache.keys;
  const resp = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", { cf: { cacheTtl: 3600, cacheEverything: true } });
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
  try { header = decodeJwtJson(parts[0]); payload = decodeJwtJson(parts[1]); } catch (e) { return { ok: false, reason: "Malformed JWT" }; }
  if (!header || header.alg !== "RS256" || !header.kid) return { ok: false, reason: "RS256 required" };
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || payload.aud !== projectId || payload.iss !== "https://securetoken.google.com/" + projectId) return { ok: false, reason: "Project mismatch" };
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
  if (ipRateMap.size > 5000) { for (const [k, v] of ipRateMap.entries()) if (v.resetAt <= now) ipRateMap.delete(k); }
  const cur = ipRateMap.get(ip);
  if (!cur || cur.resetAt <= now) { ipRateMap.set(ip, { count: 1, resetAt: now + 60000 }); return { allowed: true }; }
  cur.count++;
  if (cur.count > limitPerMin) return { allowed: false, retryAfterSec: Math.max(5, Math.ceil((cur.resetAt - now) / 1000)) };
  return { allowed: true };
}

function normalizeGeminiRequest(url, reqBody) {
  const pathname = url.pathname || "/";
  const isStream = pathname.endsWith("/stream") || url.searchParams.get("stream") === "1" || /streamGenerateContent/i.test(pathname);
  let requestedModel = "";
  const pathMatch = pathname.match(/\/models\/([^/:]+)/i);
  if (pathMatch && pathMatch[1]) requestedModel = decodeURIComponent(pathMatch[1]);
  if (!requestedModel && reqBody && reqBody.model) requestedModel = String(reqBody.model);
  requestedModel = requestedModel.trim().replace(/^models\//i, "");

  let payload = null;
  if (reqBody && typeof reqBody.payload === "object" && reqBody.payload) payload = reqBody.payload;
  else if (reqBody && typeof reqBody.body === "object" && reqBody.body) payload = reqBody.body;
  else if (reqBody && typeof reqBody.request === "object" && reqBody.request) payload = reqBody.request;
  else if (reqBody && Array.isArray(reqBody.contents)) { payload = Object.assign({}, reqBody); delete payload.model; delete payload.apiKey; }
  else if (reqBody && typeof reqBody.prompt === "string") payload = { contents: [{ role: "user", parts: [{ text: reqBody.prompt }] }] };
  else { payload = Object.assign({}, reqBody || {}); delete payload.model; delete payload.apiKey; }

  if (payload && Array.isArray(payload.contents)) {
    payload = Object.assign({}, payload, { contents: payload.contents.map((c) => (c && !c.role ? Object.assign({ role: "user" }, c) : c)) });
  }
  return { isStream, requestedModel, payload };
}

function buildFastPayloadForModel(basePayload, modelId, tokenCap) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (tokenCap > 0) genCfg.maxOutputTokens = Math.min(Number(genCfg.maxOutputTokens || tokenCap), tokenCap);
  if (/^gemini-2\.5/i.test(modelId)) genCfg.thinkingConfig = { thinkingBudget: 0 };
  else if (/^gemini-3/i.test(modelId)) genCfg.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
  else if (/^gemini-4-hydrogen/i.test(modelId)) genCfg.thinkingConfig = { thinkingLevel: "LOW", includeThoughts: false };
  else delete genCfg.thinkingConfig;
  return Object.assign({}, basePayload, { generationConfig: genCfg });
}

function stripThinkingConfig(payload) {
  const genCfg = Object.assign({}, (payload && payload.generationConfig) || {});
  delete genCfg.thinkingConfig;
  return Object.assign({}, payload, { generationConfig: genCfg });
}

async function callGeminiPinned20Key(keyPool, requestedModel, basePayload, pinnedKeyIdx, opts) {
  opts = opts || {};
  const tStart = Date.now();
  const tokenCap = opts.tokenCap || 2048;
  const firstTimeoutMs = opts.firstTimeoutMs || 14000;
  const retryTimeoutMs = opts.retryTimeoutMs || 22000;
  const maxAttempts = opts.maxAttempts || 4;
  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  let lastStatus = 503, lastErrText = "", lastModel = rankedModels[0];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const modelId = rankedModels[attempt % rankedModels.length];
    const keySlot = orderedKeys[attempt % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModel = modelId;
    const ctrl = new AbortController();
    const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, attempt === 0 ? firstTimeoutMs : retryTimeoutMs);
    const rStart = Date.now();

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
      let sendPayload = buildFastPayloadForModel(basePayload, modelId, tokenCap);
      let gResp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        try { await gResp.text(); } catch (e) {}
        sendPayload = stripThinkingConfig(sendPayload);
        gResp = await fetch(url, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }
      if ((gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
        try { await gResp.text(); } catch (e) {}
        gResp = await fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}:generateContent`, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
      }
      if (gResp.ok) {
        const bodyTxt = await gResp.text();
        clearTimeout(tm);
        const dt = Date.now() - rStart;
        recordModelSpeed(modelId, dt);
        keyCooldownMap.delete(keySlot);
        modelCooldownMap.delete(modelId);
        return { ok: true, response: new Response(bodyTxt, { status: 200, headers: gResp.headers }), modelId, keySlot, totalKeys: keyPool.length, attempts: attempt + 1, latencyMs: Date.now() - tStart, ttfbMs: dt };
      }
      lastStatus = gResp.status;
      try { lastErrText = await gResp.text(); } catch (e) { lastErrText = ""; }
      clearTimeout(tm);
      if (lastStatus === 404) { disabledModelMap.set(modelId, Date.now() + 1800000); continue; }
      if (lastStatus === 429 || lastStatus >= 500) {
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        keyCooldownMap.set(keySlot, Date.now() + (ra > 0 ? Math.min(30, ra) : 12) * 1000);
        modelCooldownMap.set(modelId, Date.now() + 8000);
        continue;
      }
      if (lastStatus === 401 || lastStatus === 403) { keyCooldownMap.set(keySlot, Date.now() + 600000); continue; }
      break;
    } catch (err) {
      clearTimeout(tm);
      lastStatus = 503;
      lastErrText = JSON.stringify({ error: String(err && err.message ? err.message : err) });
      modelCooldownMap.set(modelId, Date.now() + 8000);
    }
  }
  return { ok: false, lastStatus, lastErrText, lastModelTried: lastModel, attempts: maxAttempts, latencyMs: Date.now() - tStart };
}

async function callGeminiUltraRace(keyPool, requestedModel, basePayload, isStream, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);
  const totalRacers = Math.min(4, Math.max(2, rankedModels.length));
  const racerSpecs = [];
  for (let i = 0; i < totalRacers; i++) {
    const keySlot = orderedKeys[i % orderedKeys.length];
    racerSpecs.push({ racerIdx: i, modelId: rankedModels[i % rankedModels.length], keySlot, apiKey: keyPool[keySlot], delayMs: i < 2 ? 0 : (i === 2 ? 2200 : 5000), started: false });
  }

  return await new Promise((resolve) => {
    let settled = false, finishedCount = 0, lastStatus = 503, lastErrText = "", lastModelTried = racerSpecs[0].modelId;
    const controllers = [], timers = [];

    function cleanupOthers(winIdx) {
      timers.forEach((tm) => clearTimeout(tm));
      controllers.forEach((c, idx) => { if (idx !== winIdx && c) { try { c.abort(); } catch (e) {} } });
    }
    function markFailed(spec, status, errText) {
      if (settled) return;
      finishedCount++;
      if (status) lastStatus = status;
      if (errText) lastErrText = errText;
      lastModelTried = spec.modelId;
      if (finishedCount >= 2 && finishedCount < racerSpecs.length) racerSpecs.forEach((sp) => { if (!sp.started) startRacer(sp); });
      if (finishedCount >= racerSpecs.length) { settled = true; cleanupOthers(-1); resolve({ ok: false, lastStatus, lastErrText, lastModelTried, attempts: finishedCount, latencyMs: Date.now() - tStart }); }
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
      let sendPayload = buildFastPayloadForModel(basePayload, spec.modelId, 0);

      try {
        let gResp = await fetch(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        if (!settled && gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
          try { await gResp.text(); } catch (e) {}
          sendPayload = stripThinkingConfig(sendPayload);
          gResp = await fetch(primaryUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        }
        if (!settled && (gResp.status === 401 || gResp.status === 403) && spec.apiKey.startsWith("AQ.")) {
          try { await gResp.text(); } catch (e) {}
          gResp = await fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(spec.modelId)}${action}`, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal: ctrl.signal });
        }
        if (settled) { try { if (gResp.body) gResp.body.cancel(); } catch (e) {} clearTimeout(killTm); return; }
        if (!gResp.ok) {
          const st = gResp.status; let txt = ""; try { txt = await gResp.text(); } catch (e) {}
          if (st === 404) disabledModelMap.set(spec.modelId, Date.now() + 1800000);
          else if (st === 429 || st >= 500) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            keyCooldownMap.set(spec.keySlot, Date.now() + (ra > 0 ? Math.min(35, ra) : 14) * 1000);
            modelCooldownMap.set(spec.modelId, Date.now() + 10000);
          } else if (st === 401 || st === 403) keyCooldownMap.set(spec.keySlot, Date.now() + 600000);
          clearTimeout(killTm); markFailed(spec, st, txt); return;
        }
        if (isStream && gResp.body && typeof gResp.body.getReader === "function") {
          const reader = gResp.body.getReader();
          const first = await reader.read();
          clearTimeout(killTm);
          if (settled) { try { reader.cancel(); } catch (e) {} return; }
          if (first.done || !first.value || first.value.byteLength === 0) { try { reader.cancel(); } catch (e) {} markFailed(spec, 503, '{"error":"Empty SSE stream"}'); return; }
          settled = true; cleanupOthers(spec.racerIdx);
          const ttfbMs = Date.now() - rStart;
          recordModelSpeed(spec.modelId, ttfbMs); keyCooldownMap.delete(spec.keySlot); modelCooldownMap.delete(spec.modelId);
          const winnerStream = new ReadableStream({
            start(c) { c.enqueue(first.value); },
            async pull(c) { try { const step = await reader.read(); if (step.done) c.close(); else c.enqueue(step.value); } catch (e) { try { c.close(); } catch (e2) {} } },
            cancel() { try { reader.cancel(); } catch (e) {} try { ctrl.abort(); } catch (e) {} }
          });
          resolve({ ok: true, response: new Response(winnerStream, { status: 200, headers: gResp.headers }), modelId: spec.modelId, keySlot: spec.keySlot, totalKeys: keyPool.length, attempts: finishedCount + 1, latencyMs: Date.now() - tStart, ttfbMs });
          return;
        }
        const fullBody = await gResp.text();
        clearTimeout(killTm);
        if (settled) return;
        settled = true; cleanupOthers(spec.racerIdx);
        const totalMs = Date.now() - rStart;
        recordModelSpeed(spec.modelId, totalMs); keyCooldownMap.delete(spec.keySlot); modelCooldownMap.delete(spec.modelId);
        resolve({ ok: true, response: new Response(fullBody, { status: 200, headers: gResp.headers }), modelId: spec.modelId, keySlot: spec.keySlot, totalKeys: keyPool.length, attempts: finishedCount + 1, latencyMs: Date.now() - tStart, ttfbMs: totalMs });
      } catch (err) {
        clearTimeout(killTm);
        if (!settled) markFailed(spec, 503, JSON.stringify({ error: String(err && err.message ? err.message : err) }));
      }
    }
    function startRacer(spec) { if (!settled && !spec.started) { spec.started = true; executeRacer(spec); } }
    racerSpecs.forEach((spec) => { if (spec.delayMs === 0) startRacer(spec); else timers.push(setTimeout(() => startRacer(spec), spec.delayMs)); });
  });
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

        // 1. Atomic Single-Call Shield Endpoint (Zero Stale Chunks, Auto-Gzipped)
        if (pathname === "/shield-bundle") {
          const assembled = await assembleAtomicShieldBundle(env);
          return jsonResp(assembled, assembled.ok ? 200 : 500, corsHeaders, {
            "Cache-Control": "no-store, no-cache, must-revalidate"
          });
        }

        // 2. 1-Click X-Ray Diagnostic Endpoint
        if (pathname === "/diagnose-shield") {
          const assembled = await assembleAtomicShieldBundle(env);
          const diag = {
            ok: assembled.ok,
            workerVersion: "6.5-atomic-rescue",
            shieldVersion: assembled.shieldVersion || 0,
            isChunked: !!assembled.isChunked,
            chunkPrefix: assembled.chunkPrefix || "",
            chunkCount: assembled.chunkCount || 0,
            chunkVersions: assembled.chunkVersions || [],
            chunkSizes: assembled.chunkSizes || [],
            totalFeaturesCount: assembled.totalFeaturesCount || 0,
            cssBytes: assembled.cssBytes || 0,
            jsBytes: assembled.jsBytes || 0,
            elapsedMs: assembled.elapsedMs || 0,
            error: assembled.error || null,
            verdict: assembled.ok
              ? "SHIELD 100% HEALTHY — अब मुख्य वेबसाइट रिफ्रेश करते ही सभी 23 Features ऑटो-माउंट हो जाएँगे!"
              : "SHIELD BROKEN IN FIRESTORE — कृपया Cloud Uploader खोलकर 1 बार 'Shield Auto-Sync करें' दबाएँ!"
          };
          return jsonResp(diag, assembled.ok ? 200 : 500, corsHeaders, {
            "Cache-Control": "no-store, no-cache, must-revalidate"
          });
        }

        if (pathname === "/health" || pathname === "/api/health") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const lb = {};
          modelSpeedMap.forEach((v, k) => { lb[k] = v + "ms"; });
          return jsonResp({
            ok: true,
            healthy: true,
            status: "ok",
            version: "6.5-atomic-rescue",
            workerHost: url.host,
            cors: "ENABLED",
            assetsBound: !!(env && env.ASSETS),
            keys: keyInfo.keys.length,
            configuredServerKeys: keyInfo.keys.length,
            sub1sFastModels: SUB_1S_FAST_MODELS,
            routes: ["/shield-bundle", "/diagnose-shield", "/gt-ultra", "/studio-page", "/micro-q", "/stream", "/fs/", "/health", "/speed-20key"],
            speedLeaderboard: lb
          }, 200, corsHeaders, { "Cache-Control": "no-store" });
        }

        if (pathname === "/speed-20key" || pathname === "/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          const sample1Q = {
            contents: [{ role: "user", parts: [{ text: "Return ONLY JSON: {\"ok\":true}" }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32, temperature: 0 }
          };
          const bench = await Promise.all(SUB_1S_FAST_MODELS.map(async (m, idx) => {
            const t0 = Date.now();
            const r = await callGeminiPinned20Key([keyInfo.keys[idx % keyInfo.keys.length]], m, sample1Q, 0, { tokenCap: 64, firstTimeoutMs: 10000, maxAttempts: 1 });
            return { model: m, ok: r.ok, latencyMs: Date.now() - t0, status: r.ok ? 200 : r.lastStatus };
          }));
          return jsonResp({ ok: bench.some((b) => b.ok), version: "6.5-atomic-rescue", configuredServerKeys: keyInfo.keys.length, bench }, 200, corsHeaders);
        }

        // 3. Static Website (index.html) via ASSETS + Automatic Shield Auto-Rescue Injection
        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          const assetResp = await env.ASSETS.fetch(request);
          const cType = String(assetResp.headers.get("Content-Type") || "").toLowerCase();
          if (assetResp.ok && cType.indexOf("text/html") !== -1) {
            const origHtml = await assetResp.text();
            const rescuedHtml = injectPermanentShieldAutoRescue(origHtml);
            const h = new Headers(assetResp.headers);
            h.set("Cache-Control", "no-store, no-cache, must-revalidate");
            h.set("X-UG-Shield-Rescue", "v6.5-armed");
            return new Response(rescuedHtml, { status: assetResp.status, headers: h });
          }
          return assetResp;
        }

        const ki = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: "6.5-atomic-rescue", keys: ki.keys.length, sub1sFastModels: SUB_1S_FAST_MODELS }, 200, corsHeaders);
      }

      if (request.method !== "POST") return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const maxRpm = Math.max(80, Number((env && env.RATE_LIMIT_PER_MIN) || 800));
      const rl = checkEdgeRateLimit(clientIp, maxRpm);
      if (!rl.allowed) return jsonResp({ error: "Too Many Requests" }, 429, corsHeaders, { "Retry-After": String(rl.retryAfterSec) });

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
      if (rawText.length > 14 * 1024 * 1024) return jsonResp({ error: "Payload too large" }, 413, corsHeaders);

      let reqBody;
      try { reqBody = JSON.parse(rawText); }
      catch (e) { return jsonResp({ error: "Invalid JSON body" }, 400, corsHeaders); }

      const keyInfo = await collectAll20Keys(env, request, reqBody);
      if (!keyInfo.keys.length) return jsonResp({ error: "Cloudflare Worker Secrets में कोई Gemini API Key नहीं मिली!" }, 500, corsHeaders);

      const norm = normalizeGeminiRequest(url, reqBody);
      const pinHdr = request.headers.get("X-UG-Key-Index");
      const pinnedKeyIdx = (pinHdr !== null && /^\d+$/.test(pinHdr.trim())) ? parseInt(pinHdr.trim(), 10) : null;
      const isGtUltra = request.headers.get("X-UG-GT-Ultra") === "1" || pathname === "/gt-ultra";
      const isStudioPage = request.headers.get("X-UG-Studio-Page") === "1" || pathname === "/studio-page";
      const isMicroShard = request.headers.get("X-UG-Micro-Shard") === "1" || pathname === "/micro-q";

      let res;
      if (isGtUltra) {
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 6144, firstTimeoutMs: 30000, retryTimeoutMs: 36000, maxAttempts: 4
        });
      } else if (isStudioPage) {
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 8192, firstTimeoutMs: 26000, retryTimeoutMs: 32000, maxAttempts: 4
        });
      } else if (isMicroShard) {
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 2048, firstTimeoutMs: 11000, retryTimeoutMs: 15000, maxAttempts: 4
        });
      } else {
        res = await callGeminiUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream, pinnedKeyIdx);
      }

      if (res.ok) {
        const respHeaders = new Headers(corsHeaders);
        respHeaders.set("Content-Type", res.response.headers.get("Content-Type") || (norm.isStream && !isStudioPage && !isMicroShard && !isGtUltra ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8"));
        respHeaders.set("Cache-Control", "no-store");
        respHeaders.set("X-UG-Model-Used", res.modelId);
        respHeaders.set("X-UG-Key-Slot", String(res.keySlot + 1) + "/" + String(res.totalKeys));
        respHeaders.set("X-UG-Keys-Total", String(res.totalKeys));
        respHeaders.set("X-UG-Latency-Ms", String(res.latencyMs));
        if (isGtUltra) respHeaders.set("X-UG-GT-Ultra", "1");
        if (isStudioPage) respHeaders.set("X-UG-Studio-Page", "1");
        if (isMicroShard) respHeaders.set("X-UG-Micro-Shard", "1");
        if (verifiedUser) respHeaders.set("X-UG-Auth", "Google-RS256-OK");
        return new Response(res.response.body, { status: 200, headers: respHeaders });
      }

      return new Response(res.lastErrText || JSON.stringify({ error: "All 20 keys busy", lastModelTried: res.lastModelTried }), {
        status: res.lastStatus,
        headers: Object.assign({}, corsHeaders, { "Content-Type": "application/json; charset=utf-8", "Retry-After": "6", "X-UG-Last-Model": res.lastModelTried })
      });
    } catch (err) {
      return jsonResp({ error: "Fortress Worker v6.5 Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
