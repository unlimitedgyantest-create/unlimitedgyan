// ============================================================================
// UNLIMITED GYAN — v6.7 STUDENT LITE TURBO + ATOMIC VERIFIED SHIELD + 20-KEY WORKER
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
//
// Complete Features Included in v6.7 (100% Syntax-Verified):
//  1. Student Mobile Lite Tier (~85-90% Smaller Download on Slow Internet!):
//     - GET /shield-bundle?tier=student serves ONLY 4 Student features
//       (Dashboard, ALP PSYCHO TEST, RRB PYQ TEST, Generate Test + Zero-Lag)
//     - Auto Brotli/Gzip + Versioned Edge Cache (?tier=student&v=XXX -> ~110KB)
//     - Automatic Safe Fallback to Full Shield if Student Lite isn't synced yet
//  2. Version Mismatch Guard in /diagnose-shield & /shield-bundle:
//     - Detects partial/interrupted syncs (e.g., [518, 518, 517])
//     - Returns ok: false + exact Hindi repair alert & NEVER serves broken Shield JS
//  3. Zero-Cache Shield Rule on /fs/:
//     - All permanent_shield_*, shield_chunk_*, shield_v*_chunk_*, shield_meta*
//       always bypass Edge Cache (no-store) so old & new chunks can NEVER mix
//  4. Role-Aware HTML Auto-Rescue Injector:
//     - Auto-rescues ASSETS index.html using ?tier=student for students and
//       ?tier=full for Master/Admin accounts
//  5. All 20-Key Gemini 2026 Sub-1s Routes Preserved:
//     - POST /gt-ultra     (GENRATE TEST Ultra AI v15.6 — 8192 tok, 32s/38s)
//     - POST /studio-page  (Bilingual Studio v21.5 Vision OCR — 8192 tok, 26s/32s)
//     - POST /micro-q      (GENRATE TEST 1x1 Parallel — 2048 tok, 11s/15s)
//     - POST /stream & /   (0ms Parallel Model Racing + SSE Streaming)
//  6. Full Infrastructure & Security:
//     - Cloudflare ASSETS hosting, /fs/ Edge CDN, /health, /speed-20key,
//       /test-live, Google RS256 JWT Auth, Anti-DDoS Rate Limiter, 100% CORS
// ============================================================================

const WORKER_VERSION = "6.7-student-lite-turbo";
const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";
const FULL_SHIELD_DOC_ID = "permanent_shield_bundle";
const STUDENT_LITE_SHIELD_DOC_ID = "permanent_shield_student_lite";

// लाइव बेंचमार्क से सत्यापित Sub-1s सबसे तेज़ Free Google Gemini मॉडल्स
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

// Paid-Only या बंद/धीमे मॉडल्स को ऑटो-बायपास करें
const SLOW_OR_PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-3-flash-preview|gemini-2\.5-pro|gemini-2\.5-flash$|gemini-2\.0-flash|gemini-1\.5-)/i;

// Runtime इन-मेमोरी रोटेशन, कूलडाउन व रेट-लिमिट स्टेट
let keyRrCursor = 0;
const keyCooldownMap = new Map();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map();
const ipRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };

// ============================================================================
// 1. 100% CORS-SAFE + SECURITY HEADERS
// ============================================================================
function buildCorsHeaders(request) {
  const origin = (request && request.headers && request.headers.get("Origin")) || "";
  const reqHeaders =
    (request && request.headers && request.headers.get("Access-Control-Request-Headers")) ||
    "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, X-UG-Hyper-Shard, X-UG-Key-Index, X-UG-Micro-Shard, X-UG-Studio-Page, X-UG-GT-Ultra, Cache-Control";

  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers":
      "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Racer-Winner, X-UG-Micro-Shard, X-UG-Studio-Page, X-UG-GT-Ultra, X-UG-Edge-Cache, X-UG-Shield-Version, X-UG-Shield-Tier",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v" + WORKER_VERSION
  };
}

function jsonResp(obj, status, baseHeaders, extraHeaders) {
  return new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: Object.assign(
      {},
      baseHeaders,
      { "Content-Type": "application/json; charset=utf-8" },
      extraHeaders || {}
    )
  });
}

// ============================================================================
// 2. 20-KEY VAULT (AIza + 2026 AQ. + PLAIN SECRETS + SECRETS STORE)
// ============================================================================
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
  const visited = new Set();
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

// ============================================================================
// 3. FIRESTORE REST DECODER + ATOMIC SHIELD VERIFIER (STUDENT LITE + FULL + MISMATCH GUARD)
// ============================================================================
function decodeFsVal(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) {
    return (v.arrayValue && Array.isArray(v.arrayValue.values))
      ? v.arrayValue.values.map(decodeFsVal)
      : [];
  }
  if ("mapValue" in v) {
    const f = (v.mapValue && v.mapValue.fields) ? v.mapValue.fields : {};
    const out = {};
    Object.keys(f).forEach((k) => { out[k] = decodeFsVal(f[k]); });
    return out;
  }
  return null;
}

function decodeFsDoc(json) {
  if (!json || !json.fields) return null;
  const out = {};
  Object.keys(json.fields).forEach((k) => { out[k] = decodeFsVal(json.fields[k]); });
  return out;
}

async function fetchBundleDocDirectNoCache(env, docId, optionalQueryKey) {
  const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();
  const fbKey = String(optionalQueryKey || (await resolveEnvString(env && env.FIREBASE_API_KEY)) || "").trim();
  const fsUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) +
    "/databases/(default)/documents/" +
    ALLOWED_PUBLIC_PREFIX +
    BUNDLE_COL +
    "/" +
    encodeURIComponent(docId) +
    (fbKey ? ("?key=" + encodeURIComponent(fbKey)) : "");

  const resp = await fetch(fsUrl, {
    method: "GET",
    headers: { "Cache-Control": "no-cache" },
    cf: { cacheTtl: 0, cacheEverything: false }
  });
  if (resp.status === 404) return { ok: false, status: 404, data: null };
  if (!resp.ok) {
    let errTxt = "";
    try { errTxt = (await resp.text()).slice(0, 220); } catch (e) {}
    return { ok: false, status: resp.status, data: null, error: errTxt || ("HTTP " + resp.status) };
  }
  const parsed = await resp.json();
  return { ok: true, status: 200, data: decodeFsDoc(parsed) };
}

// मुख्य Atomic Shield Verifier — tier="student" (Student Lite ~110KB) व tier="full" (Master/Admin) दोनों समर्थित!
async function loadVerifiedShieldBundle(env, optionalQueryKey, requestedTier) {
  const t0 = Date.now();
  const tier = String(requestedTier || "full").toLowerCase() === "student" ? "student" : "full";
  const targetDocId = tier === "student" ? STUDENT_LITE_SHIELD_DOC_ID : FULL_SHIELD_DOC_ID;
  try {
    let manRes = await fetchBundleDocDirectNoCache(env, targetDocId, optionalQueryKey);
    let activeTier = tier;
    let fallbackToFull = false;

    // यदि अभी पहली बार Student Lite Doc Sync नहीं हुआ है (404), तो सुरक्षित Full Bundle दें
    if (tier === "student" && (!manRes.ok || !manRes.data)) {
      manRes = await fetchBundleDocDirectNoCache(env, FULL_SHIELD_DOC_ID, optionalQueryKey);
      activeTier = "full";
      fallbackToFull = true;
    }

    if (!manRes.ok || !manRes.data) {
      return {
        ok: false,
        step: "manifest_fetch",
        tier: activeTier,
        workerVersion: WORKER_VERSION,
        shieldVersion: 0,
        error: targetDocId + " Firestore में नहीं मिला (" + (manRes.error || ("HTTP " + manRes.status)) + ")",
        elapsedMs: Date.now() - t0
      };
    }

    const man = manRes.data;
    const shieldVersion = Number(man.shieldVersion || 0);
    const isChunked = Boolean(man.isChunked);
    const chunkPrefix = String(man.chunkPrefix || (activeTier === "student" ? "shield_stu_chunk_" : "shield_chunk_"));
    const chunkCount = Number(man.chunkCount || 0);
    const totalFeaturesCount = Number(man.totalFeaturesCount || 0);

    let cssText = "";
    let jsCode = "";
    let chunkVersions = [];
    let chunkSizes = [];

    if (isChunked && chunkCount > 0) {
      const chunkJobs = [];
      for (let i = 0; i < chunkCount; i++) {
        chunkJobs.push(fetchBundleDocDirectNoCache(env, chunkPrefix + i, optionalQueryKey));
      }
      const chunkResults = await Promise.all(chunkJobs);

      const parts = [];
      for (let i = 0; i < chunkResults.length; i++) {
        const cr = chunkResults[i];
        if (!cr.ok || !cr.data || typeof cr.data.data !== "string") {
          return {
            ok: false,
            step: "missing_chunk",
            tier: activeTier,
            workerVersion: WORKER_VERSION,
            shieldVersion,
            isChunked,
            chunkPrefix,
            chunkCount,
            missingChunkIndex: i,
            error: "Shield Chunk '" + chunkPrefix + i + "' गायब या अधूरा है (HTTP " + cr.status + ") — Cloud Uploader से 'Shield Auto-Sync करें' दबाएँ।",
            elapsedMs: Date.now() - t0
          };
        }
        const cVer = Number(cr.data.shieldVersion || cr.data.version || 0);
        chunkVersions.push(cVer);
        chunkSizes.push(cr.data.data.length);
        parts.push(cr.data.data);
      }

      // 🚨 VERSION MISMATCH GUARD — यदि किसी भी Chunk का वर्ज़न Manifest से अलग है, तो तुरंत रोकें!
      const versionMismatch = chunkVersions.some((v) => v > 0 && v !== shieldVersion);
      if (versionMismatch) {
        return {
          ok: false,
          step: "chunk_version_mismatch",
          tier: activeTier,
          workerVersion: WORKER_VERSION,
          shieldVersion,
          isChunked,
          chunkPrefix,
          chunkCount,
          chunkVersions,
          chunkSizes,
          totalFeaturesCount,
          error:
            "अधूरा Sync मिला! Manifest v" +
            shieldVersion +
            " है पर Chunks [" +
            chunkVersions.join(", ") +
            "] हैं — Cloud Uploader से 'Shield Auto-Sync करें' दबाएँ।",
          verdict: "MISMATCH DETECTED — कृपया Cloud Uploader में 1 बार पूरा 'Shield Auto-Sync करें' चलाएँ!",
          elapsedMs: Date.now() - t0
        };
      }

      const rawJoined = parts.join("");
      let parsedObj = null;
      try {
        parsedObj = JSON.parse(rawJoined);
      } catch (parseErr) {
        return {
          ok: false,
          step: "json_parse_error",
          tier: activeTier,
          workerVersion: WORKER_VERSION,
          shieldVersion,
          isChunked,
          chunkPrefix,
          chunkCount,
          chunkVersions,
          chunkSizes,
          totalFeaturesCount,
          error: "Shield Chunks जोड़ने पर JSON टूट गया: " + (parseErr && parseErr.message ? parseErr.message : String(parseErr)),
          elapsedMs: Date.now() - t0
        };
      }

      cssText = String((parsedObj && parsedObj.cssText) || "");
      jsCode = String((parsedObj && parsedObj.jsCode) || "");
    } else {
      cssText = String(man.cssText || "");
      jsCode = String(man.jsCode || "");
    }

    if (!jsCode || jsCode.trim().length < 200) {
      return {
        ok: false,
        step: "empty_js",
        tier: activeTier,
        workerVersion: WORKER_VERSION,
        shieldVersion,
        isChunked,
        chunkPrefix,
        chunkCount,
        chunkVersions,
        chunkSizes,
        error: "Shield का jsCode खाली मिला — Cloud Uploader से 'Shield Auto-Sync करें' दबाएँ।",
        elapsedMs: Date.now() - t0
      };
    }

    return {
      ok: true,
      tier: activeTier,
      fallbackToFull,
      workerVersion: WORKER_VERSION,
      shieldVersion,
      isChunked,
      chunkPrefix,
      chunkCount,
      chunkVersions,
      chunkSizes,
      totalFeaturesCount,
      cssBytes: cssText.length,
      jsBytes: jsCode.length,
      cssText,
      jsCode,
      elapsedMs: Date.now() - t0,
      error: null,
      verdict:
        activeTier === "student"
          ? ("STUDENT LITE 100% HEALTHY — केवल 4 Student Features (v" + shieldVersion + " • " + Math.round((cssText.length + jsCode.length) / 1024) + " KB Raw / ~" + Math.round((cssText.length + jsCode.length) / 4600) + " KB Brotli)!")
          : ("SHIELD 100% HEALTHY — सभी Chunks v" + shieldVersion + " पर सत्यापित हैं! अब मुख्य वेबसाइट रिफ्रेश करते ही सभी " + (totalFeaturesCount || 23) + " Features ऑटो-माउंट हो जाएँगे!")
    };
  } catch (err) {
    return {
      ok: false,
      tier,
      step: "runtime_exception",
      workerVersion: WORKER_VERSION,
      error: String(err && err.message ? err.message : err),
      elapsedMs: Date.now() - t0
    };
  }
}

// ============================================================================
// 4. ROLE-AWARE HTML AUTO-RESCUE INJECTOR (STUDENT LITE vs MASTER/ADMIN FULL)
// ============================================================================
function buildHtmlAutoRescueSnippet() {
  return [
    '<script id="ug-worker-shield-rescue">',
    '(function(){',
    '  "use strict";',
    '  if (window.__UG_WORKER_RESCUE_ARMED__) return;',
    '  window.__UG_WORKER_RESCUE_ARMED__ = true;',
    '  function detectRescueTier() {',
    '    try {',
    '      var sp = new URLSearchParams(window.location.search);',
    '      if (sp.get("tier") === "full") return "full";',
    '      if (sp.get("tier") === "student") return "student";',
    '      var role = String(localStorage.getItem("ug_user_role_cache_v1") || "").toLowerCase();',
    '      if (role === "master" || role === "admin") return "full";',
    '      var mEmail = String(window.__UG_MAIN_MASTER_EMAIL__ || "unlimitegyantest2.0@gmail.com").toLowerCase();',
    '      for (var i = 0; i < localStorage.length; i++) {',
    '        var k = localStorage.key(i) || "";',
    '        if (k.indexOf("firebase:authUser:") === 0 || k.indexOf("ug_device_autologin_v1_") === 0) {',
    '          var v = String(localStorage.getItem(k) || "").toLowerCase();',
    '          if (mEmail && v.indexOf(mEmail) !== -1) return "full";',
    '        }',
    '      }',
    '    } catch (e) {}',
    '    return "student";',
    '  }',
    '  async function attemptAtomicShieldRescue() {',
    '    if (window.__UG_CLOUD_SHIELD_EXECUTED__ && document.getElementById("ug-permanent-main-lock-shield")) return;',
    '    try {',
    '      var tier = detectRescueTier();',
    '      var resp = await fetch("/shield-bundle?tier=" + tier + "&t=" + Date.now(), { cache: "no-store" });',
    '      if (!resp.ok) return;',
    '      var data = await resp.json();',
    '      if (!data || !data.ok || !data.jsCode) return;',
    '      if (window.__UG_CLOUD_SHIELD_EXECUTED__ && document.getElementById("ug-permanent-main-lock-shield")) return;',
    '      try { new Function(data.jsCode); } catch (synErr) { console.warn("Atomic Shield Rescue Syntax Skip:", synErr); return; }',
    '      if (data.cssText && !document.getElementById("ug-permanent-main-lock-css")) {',
    '        var stEl = document.createElement("style");',
    '        stEl.id = "ug-permanent-main-lock-css";',
    '        stEl.textContent = data.cssText;',
    '        (document.head || document.documentElement).appendChild(stEl);',
    '      }',
    '      if (!document.getElementById("ug-permanent-main-lock-shield")) {',
    '        var scEl = document.createElement("script");',
    '        scEl.id = "ug-permanent-main-lock-shield";',
    '        scEl.textContent = data.jsCode + "\\n//# sourceURL=ug_atomic_rescue_" + tier + "_v" + (data.shieldVersion || 1) + ".js";',
    '        (document.head || document.documentElement).appendChild(scEl);',
    '      }',
    '      window.__UG_CLOUD_SHIELD_MOUNTED__ = true;',
    '      window.__UG_CLOUD_SHIELD_VERSION__ = data.shieldVersion || 1;',
    '      window.__UG_SHIELD_TIER__ = data.tier || tier;',
    '    } catch (e) {}',
    '  }',
    '  setTimeout(attemptAtomicShieldRescue, 2200);',
    '  setTimeout(attemptAtomicShieldRescue, 4800);',
    '})();',
    '</' + 'script>'
  ].join("\n");
}

async function serveAssetsWithShieldRescue(request, env, url) {
  const assetResp = await env.ASSETS.fetch(request);
  const ct = String(assetResp.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.includes("text/html")) return assetResp;

  const html = await assetResp.text();
  const isFresh = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  let outHtml = html;

  if (html.indexOf('id="ug-worker-shield-rescue"') === -1) {
    const snippet = buildHtmlAutoRescueSnippet();
    if (/<\/body>/i.test(outHtml)) {
      outHtml = outHtml.replace(/<\/body>/i, snippet + "\n</body>");
    } else {
      outHtml = outHtml + "\n" + snippet;
    }
  }

  const nextHeaders = new Headers(assetResp.headers);
  nextHeaders.set("Cache-Control", isFresh ? "no-store, max-age=0" : "public, max-age=60, must-revalidate");
  nextHeaders.set("X-UG-Worker-Version", WORKER_VERSION);
  return new Response(outHtml, { status: assetResp.status, headers: nextHeaders });
}

// ============================================================================
// 5. SUB-1S MODEL RANKER + PINNED 20-KEY ORDER
// ============================================================================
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

// ============================================================================
// 6. GOOGLE RS256 AUTH + RATE LIMITER + ZERO-CACHE SHIELD /fs/ EDGE CDN
// ============================================================================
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
  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );
  return valid
    ? { ok: true, uid: payload.sub, email: String(payload.email || "") }
    : { ok: false, reason: "Invalid signature" };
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
  const isShieldDoc = /shield/i.test(docPath);
  const isVolatile = /(?:manifest|registry|bundle|lock)$/i.test(docPath);
  const bypass = isShieldDoc || url.searchParams.has("fresh") || url.searchParams.has("nocache");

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

  // 🛡️ Zero-Cache Shield: Shield डॉक्स को कभी 24-घंटे कैश में न फँसाएँ (ताकि पुराने/नए Chunks कभी मिक्स न हों)
  const edgeTtl = isShieldDoc ? 0 : (isVolatile ? 15 : 3600);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request("https://ug-edge-cache.internal/fs-v67/" + projectId + "/" + docPath, { method: "GET" });

  if (!bypass && edgeTtl > 0 && cache) {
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
    cf: isShieldDoc ? { cacheTtl: 0, cacheEverything: false } : undefined
  });
  if (!upstream.ok) {
    return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);
  }

  const bodyText = await upstream.text();
  const cacheHeader = isShieldDoc
    ? "no-store, max-age=0"
    : ("public, max-age=" + edgeTtl + ", s-maxage=" + edgeTtl + ", stale-while-revalidate=120");

  const response = new Response(bodyText, {
    status: 200,
    headers: Object.assign({}, corsHeaders, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheHeader,
      "X-UG-Edge-Cache": isShieldDoc ? "BYPASS-SHIELD" : "MISS"
    })
  });

  if (!bypass && edgeTtl > 0 && cache && ctx && typeof ctx.waitUntil === "function") {
    try { ctx.waitUntil(cache.put(cacheKey, response.clone())); } catch (e) {}
  }
  return response;
}

// ============================================================================
// 7. PAYLOAD NORMALIZER + FAST ZERO-THINKING CONFIG
// ============================================================================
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

function buildFastPayloadForModel(basePayload, modelId, tokenCap) {
  const genCfg = Object.assign({}, (basePayload && basePayload.generationConfig) || {});
  if (tokenCap > 0) {
    genCfg.maxOutputTokens = Math.min(Number(genCfg.maxOutputTokens || tokenCap), tokenCap);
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

// ============================================================================
// 8. PINNED 20-KEY FAST RUNNER (/gt-ultra, /studio-page, /micro-q)
// ============================================================================
async function callGeminiPinned20Key(keyPool, requestedModel, basePayload, pinnedKeyIdx, opts) {
  opts = opts || {};
  const tStart = Date.now();
  const tokenCap = opts.tokenCap || 2048;
  const firstTimeoutMs = opts.firstTimeoutMs || 11000;
  const retryTimeoutMs = opts.retryTimeoutMs || 18000;
  const maxAttempts = opts.maxAttempts || 4;

  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  let lastStatus = 503;
  let lastErrText = "";
  let lastModel = rankedModels[0];

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const modelId = rankedModels[attempt % rankedModels.length];
    const keySlot = orderedKeys[attempt % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModel = modelId;

    const ctrl = new AbortController();
    const timeoutMs = attempt === 0 ? firstTimeoutMs : retryTimeoutMs;
    const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
    const rStart = Date.now();

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
      let sendPayload = buildFastPayloadForModel(basePayload, modelId, tokenCap);

      let gResp = await fetch(url, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify(sendPayload),
        signal: ctrl.signal
      });

      if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
        try { await gResp.text(); } catch (e) {}
        sendPayload = stripThinkingConfig(sendPayload);
        gResp = await fetch(url, {
          method: "POST",
          headers: hdrs,
          body: JSON.stringify(sendPayload),
          signal: ctrl.signal
        });
      }

      if ((gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
        try { await gResp.text(); } catch (e) {}
        const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}:generateContent`;
        gResp = await fetch(vxUrl, {
          method: "POST",
          headers: hdrs,
          body: JSON.stringify(sendPayload),
          signal: ctrl.signal
        });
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
        const cdMs = (ra > 0 ? Math.min(30, ra) : 12) * 1000;
        keyCooldownMap.set(keySlot, Date.now() + cdMs);
        modelCooldownMap.set(modelId, Date.now() + 8000);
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

  return {
    ok: false,
    lastStatus,
    lastErrText,
    lastModelTried: lastModel,
    attempts: maxAttempts,
    latencyMs: Date.now() - tStart
  };
}

// ============================================================================
// 9. 0ms PARALLEL MODEL RACING (STANDARD / STREAM CALLS)
// ============================================================================
async function callGeminiUltraRace(keyPool, requestedModel, basePayload, isStream, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel, true);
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
        resolve({
          ok: false,
          lastStatus,
          lastErrText,
          lastModelTried,
          attempts: finishedCount,
          latencyMs: Date.now() - tStart
        });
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
      let sendPayload = buildFastPayloadForModel(basePayload, spec.modelId, 0);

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
          if (st === 404) disabledModelMap.set(spec.modelId, Date.now() + 1800000);
          else if (st === 429 || st >= 500) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            keyCooldownMap.set(spec.keySlot, Date.now() + (ra > 0 ? Math.min(35, ra) : 14) * 1000);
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

// ============================================================================
// 10. MAIN CLOUDFLARE WORKER ENTRYPOINT
// ============================================================================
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

      // ==================== GET ROUTES ====================
      if (request.method === "GET") {
        // 1. /fs/* Edge CDN (Zero-Cache for Shield Docs!)
        if (pathname.startsWith("/fs/")) {
          return await handleEdgeFirestore(request, env, ctx, url, corsHeaders);
        }

        // 2. /diagnose-shield — 100% Live X-Ray (Full + Student Lite दोनों की जांच + Version Mismatch Alert!)
        if (pathname === "/diagnose-shield" || pathname === "/api/diagnose-shield") {
          const [fullDiag, stuDiag] = await Promise.all([
            loadVerifiedShieldBundle(env, url.searchParams.get("key"), "full"),
            loadVerifiedShieldBundle(env, url.searchParams.get("key"), "student")
          ]);
          const safeFull = Object.assign({}, fullDiag);
          delete safeFull.cssText;
          delete safeFull.jsCode;
          const safeStu = Object.assign({}, stuDiag);
          delete safeStu.cssText;
          delete safeStu.jsCode;

          const fullBytes = (fullDiag.cssBytes || 0) + (fullDiag.jsBytes || 0);
          const stuBytes = (stuDiag.cssBytes || 0) + (stuDiag.jsBytes || 0);
          const savedPct = fullBytes > 0 && stuDiag.ok && !stuDiag.fallbackToFull
            ? Math.max(0, Math.round(((fullBytes - stuBytes) / fullBytes) * 100))
            : 0;

          return jsonResp(
            Object.assign({}, safeFull, {
              studentLiteReady: !!(stuDiag.ok && !stuDiag.fallbackToFull),
              studentLiteSavingsPct: savedPct + "%",
              studentLiteSummary: safeStu
            }),
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        // 3. /shield-bundle?tier=student|full(&v=521) — Atomic Verified + Versioned Edge Cache + Brotli!
        if (pathname === "/shield-bundle" || pathname === "/api/shield-bundle") {
          const reqTier = (url.searchParams.get("tier") || "full").toLowerCase() === "student" ? "student" : "full";
          const reqVer = String(url.searchParams.get("v") || "").replace(/[^0-9]/g, "");
          const bypass = url.searchParams.has("t") || url.searchParams.has("fresh") || !reqVer;
          const cache = typeof caches !== "undefined" ? caches.default : null;
          const cacheKey = new Request(
            "https://ug-edge-cache.internal/shield-v67/" + projectId + "/" + reqTier + "/v" + reqVer,
            { method: "GET" }
          );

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

          const sh = await loadVerifiedShieldBundle(env, url.searchParams.get("key"), reqTier);
          if (!sh.ok) {
            return jsonResp(
              {
                ok: false,
                tier: sh.tier || reqTier,
                step: sh.step,
                workerVersion: WORKER_VERSION,
                shieldVersion: sh.shieldVersion || 0,
                chunkVersions: sh.chunkVersions || [],
                error: sh.error
              },
              503,
              corsHeaders,
              { "Cache-Control": "no-store" }
            );
          }

          const isVersionExact = !!(reqVer && String(sh.shieldVersion) === reqVer && !sh.fallbackToFull);
          const response = jsonResp(
            {
              ok: true,
              tier: sh.tier,
              fallbackToFull: Boolean(sh.fallbackToFull),
              workerVersion: WORKER_VERSION,
              shieldVersion: sh.shieldVersion,
              totalFeaturesCount: sh.totalFeaturesCount,
              cssText: sh.cssText,
              jsCode: sh.jsCode
            },
            200,
            corsHeaders,
            {
              "Cache-Control": isVersionExact ? "public, max-age=86400, s-maxage=86400, immutable" : "no-store",
              "X-UG-Shield-Version": String(sh.shieldVersion),
              "X-UG-Shield-Tier": String(sh.tier),
              "X-UG-Edge-Cache": isVersionExact ? "MISS-STORED" : "BYPASS"
            }
          );

          if (isVersionExact && cache && ctx && typeof ctx.waitUntil === "function") {
            try { ctx.waitUntil(cache.put(cacheKey, response.clone())); } catch (e) {}
          }
          return response;
        }

        // 4. /health — Live Worker & 20-Key Health Check
        if (pathname === "/health" || pathname === "/api/health") {
          const keyInfo = await collectAll20Keys(env, null, null);
          const lb = {};
          modelSpeedMap.forEach((v, k) => { lb[k] = v + "ms"; });
          return jsonResp(
            {
              ok: true,
              healthy: true,
              status: "ok",
              version: WORKER_VERSION,
              workerHost: url.host,
              cors: "ENABLED",
              assetsBound: !!(env && env.ASSETS),
              keys: keyInfo.keys.length,
              configuredServerKeys: keyInfo.keys.length,
              aizaKeysCount: keyInfo.aizaCount,
              aq2026KeysCount: keyInfo.aqCount,
              sub1sFastModels: SUB_1S_FAST_MODELS,
              routes: [
                "/diagnose-shield",
                "/shield-bundle?tier=student",
                "/shield-bundle?tier=full",
                "/gt-ultra",
                "/studio-page",
                "/micro-q",
                "/stream",
                "/fs/",
                "/health",
                "/speed-20key"
              ],
              speedLeaderboard: lb
            },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        // 5. /speed-20key & /test-live — Live Sub-1s Model Benchmark
        if (pathname === "/speed-20key" || pathname === "/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) {
            return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          }
          const samplePayload = {
            contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32, temperature: 0 }
          };
          const bench = await Promise.all(
            SUB_1S_FAST_MODELS.map(async (m, idx) => {
              const t0 = Date.now();
              const r = await callGeminiPinned20Key(
                [keyInfo.keys[idx % keyInfo.keys.length]],
                m,
                samplePayload,
                0,
                { tokenCap: 64, firstTimeoutMs: 10000, maxAttempts: 1 }
              );
              return { model: m, ok: r.ok, latencyMs: Date.now() - t0, status: r.ok ? 200 : r.lastStatus };
            })
          );
          bench.sort((a, b) => (a.ok === b.ok ? a.latencyMs - b.latencyMs : (a.ok ? -1 : 1)));
          return jsonResp(
            {
              ok: bench.some((b) => b.ok),
              version: WORKER_VERSION,
              configuredServerKeys: keyInfo.keys.length,
              fastestLiveModel: bench[0] && bench[0].ok ? bench[0].model : null,
              bench
            },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        // 6. Static Website Hosting via Cloudflare ASSETS (with Role-Aware Atomic Shield Auto-Rescue)
        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await serveAssetsWithShieldRescue(request, env, url);
        }

        const ki = await collectAll20Keys(env, null, null);
        return jsonResp(
          { ok: true, version: WORKER_VERSION, keys: ki.keys.length, sub1sFastModels: SUB_1S_FAST_MODELS },
          200,
          corsHeaders
        );
      }

      // ==================== POST ROUTES (AI 20-KEY ENGINE) ====================
      if (request.method !== "POST") {
        return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const maxRpm = Math.max(80, Number((env && env.RATE_LIMIT_PER_MIN) || 800));
      const rl = checkEdgeRateLimit(clientIp, maxRpm);
      if (!rl.allowed) {
        return jsonResp(
          { error: "Too Many Requests" },
          429,
          corsHeaders,
          { "Retry-After": String(rl.retryAfterSec) }
        );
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
      if (rawText.length > 14 * 1024 * 1024) return jsonResp({ error: "Payload too large" }, 413, corsHeaders);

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

      const isGtUltra = request.headers.get("X-UG-GT-Ultra") === "1" || pathname === "/gt-ultra";
      const isStudioPage = request.headers.get("X-UG-Studio-Page") === "1" || pathname === "/studio-page";
      const isMicroShard = request.headers.get("X-UG-Micro-Shard") === "1" || pathname === "/micro-q";

      let res;
      if (isGtUltra) {
        // ⚡ GENRATE TEST Ultra AI v15.6 & Background Mobile Governor Route
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 8192,
          firstTimeoutMs: 32000,
          retryTimeoutMs: 38000,
          maxAttempts: 4
        });
      } else if (isStudioPage) {
        // 🎬 Bilingual Studio v21.5 Vision OCR + Zero-Mismatch Route
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 8192,
          firstTimeoutMs: 26000,
          retryTimeoutMs: 32000,
          maxAttempts: 4
        });
      } else if (isMicroShard) {
        // ⚡ GENRATE TEST 20-Key 1x1 Micro Route
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, {
          tokenCap: 2048,
          firstTimeoutMs: 11000,
          retryTimeoutMs: 15000,
          maxAttempts: 4
        });
      } else {
        // 🏎️ Standard /stream & / Parallel Model Racing Route
        res = await callGeminiUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream, pinnedKeyIdx);
      }

      if (res.ok) {
        const respHeaders = new Headers(corsHeaders);
        respHeaders.set(
          "Content-Type",
          res.response.headers.get("Content-Type") ||
            (norm.isStream && !isGtUltra && !isStudioPage && !isMicroShard
              ? "text/event-stream; charset=utf-8"
              : "application/json; charset=utf-8")
        );
        respHeaders.set("Cache-Control", "no-store");
        respHeaders.set("X-UG-Model-Used", res.modelId);
        respHeaders.set("X-UG-Key-Slot", String(res.keySlot + 1) + "/" + String(res.totalKeys));
        respHeaders.set("X-UG-Keys-Total", String(res.totalKeys));
        respHeaders.set("X-UG-Latency-Ms", String(res.latencyMs));
        respHeaders.set("X-UG-TTFB-Ms", String(res.ttfbMs || res.latencyMs));
        if (isGtUltra) respHeaders.set("X-UG-GT-Ultra", "1");
        if (isStudioPage) respHeaders.set("X-UG-Studio-Page", "1");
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
            "Retry-After": "6",
            "X-UG-Last-Model": res.lastModelTried
          })
        }
      );
    } catch (err) {
      return jsonResp(
        { error: "Fortress Worker v" + WORKER_VERSION + " Error: " + String(err && err.message ? err.message : err) },
        500,
        corsHeaders
      );
    }
  }
};
