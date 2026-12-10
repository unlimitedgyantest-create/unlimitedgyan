// ============================================================================
// UNLIMITED GYAN — v7.1 ALL-IN-ONE FORTRESS WORKER (0 SYNTAX ERRORS)
// URL: https://unlimitedgyan.unlimitedgyantest.workers.dev/
//
// New Upgrades in v7.1 (ALL v7.0 Features 100% Preserved):
//  1. 403 PERMISSION_DENIED Permanent Auto-Bypass:
//     - Automatically quarantines any 401/403 dead key for 6 hours.
//     - Keeps trying healthy keys on the #1 LIVE model (`gemini-3.5-flash-lite`)
//       instead of switching to 404/503 models when a single key fails!
//     - Up to 10-key failover per request + direct Vertex AI cache for AQ. keys.
//  2. Dead `gemini-2.5-flash-lite` (404) Removed & Auto-Remapped to `gemini-3.5-flash-lite`.
//  3. NEW `/check-20keys` Live Scanner Route:
//     - Tests ALL 20 configured keys in parallel (~1s) against `gemini-3.5-flash-lite`
//       and reports exact working vs 403-blocked slots + auto-quarantines bad keys.
//  4. All Previous v7.0 Updates Preserved 100%:
//     - Same-Origin Google Auth Proxy (`/__/auth/*` & `/__/firebase/*`)
//     - Dual-Delivery Mobile + Email OTP + Server Password Reset (`/auth/*`)
//     - Student Mobile Lite + Full Shield (`/shield-bundle`, `/diagnose-shield`)
//     - /gt-ultra, /studio-page, /micro-q, /stream, /fs/, /health, /speed-20key
// ============================================================================

const WORKER_VERSION = "7.1-403-auto-bypass-20key-scanner";
const DEFAULT_PROJECT_ID = "unlimited-gyan1";
const APP_ID = "unlimited-gyan-secure-app";
const BUNDLE_COL = "cloud_code_bundle";
const PHONE_DIR_COL = "phone_directory";
const EMAIL_DIR_COL = "email_directory";
const ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";
const FULL_SHIELD_DOC_ID = "permanent_shield_bundle";
const STUDENT_LITE_SHIELD_DOC_ID = "permanent_shield_student_lite";

// केवल सक्रिय व सत्यापित 2026 मॉडल्स (`gemini-2.5-flash-lite` 404 होने के कारण हटाया गया)
const SUB_1S_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];

const ALL_2026_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];

const SLOW_OR_PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-3-flash-preview|gemini-2\.5-pro|gemini-2\.5-flash(?:-lite)?$|gemini-2\.0-flash|gemini-1\.5-)/i;

// इन-मेमोरी हेल्थ, 403-ब्लैकलिस्ट व रेट-लिमिट स्टेट
let keyRrCursor = 0;
const keyCooldownMap = new Map();
const keyDead403Map = new Map();
const keyPreferVertexSet = new Set();
const modelCooldownMap = new Map();
const disabledModelMap = new Map();
const modelSpeedMap = new Map();
const ipRateMap = new Map();
const otpRateMap = new Map();
let googleJwksCache = { keys: [], fetchedAt: 0 };
let adminAccessTokenCache = { token: "", expiresAt: 0 };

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
// 2. 20-KEY GEMINI VAULT (AIza + 2026 AQ. + CLOUDFLARE SECRETS STORE)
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
    "ASSETS", "ALLOWED_ORIGINS", "STRICT_ORIGIN", "REQUIRE_AUTH",
    "RATE_LIMIT_PER_MIN", "ALLOW_CLIENT_KEY", "SAME_ORIGIN_GOOGLE_AUTH",
    "FIREBASE_SERVICE_ACCOUNT_JSON", "SMS_2FACTOR_API_KEY", "SMS_2FACTOR_TEMPLATE",
    "FAST2SMS_API_KEY", "MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID",
    "RESEND_API_KEY", "BREVO_API_KEY", "EMAIL_FROM", "OTP_HMAC_SECRET"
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
        if (
          skipSet.has(up) || up.includes("FIREBASE") || up.includes("SMS") ||
          up.includes("MSG91") || up.includes("OTP") || up.includes("RESEND") ||
          up.includes("BREVO") || up.includes("EMAIL_") || up.includes("GOOGLE_AUTH")
        ) continue;

        let envVal;
        try { envVal = env[envName]; } catch (e) { continue; }
        if (envVal === undefined || envVal === null) continue;

        const strVal = await resolveEnvString(envVal);
        if (!strVal) continue;

        const isGeminiVar = /GEMINI|GOOGLE_API|GENAI|API_KEY/i.test(up);
        extractGeminiTokens(strVal, isGeminiVar).forEach((t) => rawList.push({ token: t, envName }));
      }
    }
  } catch (e) {}

  try {
    if (String((env && env.ALLOW_CLIENT_KEY) || "true").toLowerCase() !== "false" && request) {
      const hKey = String(request.headers.get("x-goog-api-key") || "").trim();
      const bKey = reqBody && reqBody.apiKey ? String(reqBody.apiKey).trim() : "";
      extractGeminiTokens(hKey, true).forEach((t) => rawList.push({ token: t, envName: "client_header" }));
      extractGeminiTokens(bKey, true).forEach((t) => rawList.push({ token: t, envName: "client_body" }));
    }
  } catch (e) {}

  const unique = [];
  const meta = [];
  const seen = new Set();
  let aizaCount = 0;
  let aqCount = 0;
  for (let j = 0; j < rawList.length; j++) {
    const k = rawList[j].token;
    if (!k || k.length < 20 || k === "UG_CF_PROXY_ACTIVE") continue;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(k);
      meta.push({ slot: unique.length, envName: rawList[j].envName, mask: k.slice(0, 7) + "..." + k.slice(-4) });
      if (k.startsWith("AIza")) aizaCount++;
      else if (k.startsWith("AQ.")) aqCount++;
    }
    if (unique.length >= 30) break;
  }
  return { keys: unique, meta, aizaCount, aqCount };
}

// ============================================================================
// 2.3 SAME-ORIGIN FIREBASE AUTH REVERSE PROXY (/__/auth/* & /__/firebase/*)
// ============================================================================
async function handleFirebaseAuthReverseProxy(request, env, url) {
  const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();
  const targetOrigin = "https://" + projectId + ".firebaseapp.com";
  const targetUrl = targetOrigin + url.pathname + (url.search || "");

  const fwdHeaders = new Headers(request.headers);
  fwdHeaders.delete("host");
  fwdHeaders.set("x-forwarded-host", url.host);
  fwdHeaders.set("x-forwarded-proto", "https");

  const init = {
    method: request.method,
    headers: fwdHeaders,
    redirect: "manual"
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  const upstream = await fetch(targetUrl, init);
  const respHeaders = new Headers(upstream.headers);

  try {
    const setCookies = typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : (upstream.headers.has("set-cookie") ? [upstream.headers.get("set-cookie")] : []);
    if (setCookies && setCookies.length) {
      respHeaders.delete("set-cookie");
      const fbDomainRe = new RegExp(";\\s*Domain=[^;]*firebaseapp\\.com", "gi");
      setCookies.forEach((ck) => {
        if (ck) respHeaders.append("set-cookie", String(ck).replace(fbDomainRe, ""));
      });
    }
  } catch (e) {}

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders
  });
}

// ============================================================================
// 2.5 DUAL-DELIVERY MOBILE + EMAIL OTP & SERVER PASSWORD UPDATE ENGINE
// ============================================================================
function bytesToBase64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(String(str || "")));
}

function pemToArrayBuffer(pem) {
  const b64 = String(pem || "")
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function emailToDocKey(email) {
  return String(email || "").trim().toLowerCase()
    .replace(/_/g, "__")
    .replace(/@/g, "_at_")
    .replace(/\./g, "_d_")
    .replace(/[^a-z0-9_]/g, "_x_")
    .slice(0, 120);
}

function maskEmailSimple(email) {
  const s = String(email || "").trim().toLowerCase();
  const idx = s.indexOf("@");
  if (idx <= 1) return s;
  return s.slice(0, Math.min(3, idx)) + "***" + s.slice(idx);
}

async function computeHmacSha256B64Url(secretStr, messageStr) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secretStr)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(messageStr)));
  return bytesToBase64Url(sig);
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || ""), sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function generateSecure6DigitOtp() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

function checkOtpSendRateLimit(ip, targetKey) {
  const now = Date.now();
  if (otpRateMap.size > 3000) {
    for (const [k, v] of otpRateMap.entries()) if (v.resetAt <= now) otpRateMap.delete(k);
  }
  const keys = ["ip:" + ip, "tgt:" + targetKey];
  for (let i = 0; i < keys.length; i++) {
    const cur = otpRateMap.get(keys[i]);
    if (cur && cur.resetAt > now && cur.count >= 6) {
      return { allowed: false, retryAfterSec: Math.max(15, Math.ceil((cur.resetAt - now) / 1000)) };
    }
  }
  for (let j = 0; j < keys.length; j++) {
    const cur = otpRateMap.get(keys[j]);
    if (!cur || cur.resetAt <= now) otpRateMap.set(keys[j], { count: 1, resetAt: now + 600000 });
    else cur.count++;
  }
  return { allowed: true };
}

async function loadFirebaseServiceAccount(env) {
  const raw = await resolveEnvString(env && env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!raw || !raw.trim()) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj && obj.client_email && obj.private_key) return obj;
  } catch (e) {}
  return null;
}

async function getOtpHmacSecret(env, sa) {
  const explicit = await resolveEnvString(env && env.OTP_HMAC_SECRET);
  if (explicit && explicit.length >= 16) return explicit;
  if (sa && sa.private_key) return "ug_otp_" + String(sa.private_key).slice(20, 96);
  const k1 = await resolveEnvString(env && (env.SMS_2FACTOR_API_KEY || env.RESEND_API_KEY || env.BREVO_API_KEY));
  return "ug_otp_fallback_" + (k1 || "default_secret_key_v71");
}

async function signRs256Jwt(privateKeyPem, payloadObj) {
  const header = { alg: "RS256", typ: "JWT" };
  const signingInput = strToBase64Url(JSON.stringify(header)) + "." + strToBase64Url(JSON.stringify(payloadObj));
  const pk = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pk, new TextEncoder().encode(signingInput));
  return signingInput + "." + bytesToBase64Url(sigBuf);
}

async function createFirebaseCustomToken(sa, uid, extraClaims) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: sa.client_email,
    sub: sa.client_email,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid: String(uid)
  };
  if (extraClaims && Object.keys(extraClaims).length) payload.claims = extraClaims;
  return await signRs256Jwt(sa.private_key, payload);
}

async function getGoogleAdminAccessToken(sa) {
  const now = Date.now();
  if (adminAccessTokenCache.token && adminAccessTokenCache.expiresAt > now + 60000) {
    return adminAccessTokenCache.token;
  }
  const nowSec = Math.floor(now / 1000);
  const assertion = await signRs256Jwt(sa.private_key, {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/identitytoolkit",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600
  });
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + encodeURIComponent(assertion)
  });
  if (!resp.ok) return "";
  const data = await resp.json().catch(() => ({}));
  if (data && data.access_token) {
    adminAccessTokenCache = {
      token: data.access_token,
      expiresAt: now + (Number(data.expires_in || 3500) * 1000)
    };
    return data.access_token;
  }
  return "";
}

async function lookupFirebaseUserByEmailAdmin(env, sa, email) {
  try {
    const projectId = String((env && env.FIREBASE_PROJECT_ID) || sa.project_id || DEFAULT_PROJECT_ID).trim();
    const accessTk = await getGoogleAdminAccessToken(sa);
    if (!accessTk) return null;
    const url = "https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/accounts:lookup";
    const resp = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + accessTk, "Content-Type": "application/json" },
      body: JSON.stringify({ email: [String(email).trim().toLowerCase()] })
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => ({}));
    const u = Array.isArray(data && data.users) && data.users[0] ? data.users[0] : null;
    return (u && u.localId) ? { uid: String(u.localId), email: String(u.email || email).toLowerCase() } : null;
  } catch (e) {
    return null;
  }
}

async function updateFirebaseUserPasswordAdmin(env, sa, uid, newPassword) {
  const pw = String(newPassword || "").trim();
  if (!uid || pw.length < 6) return false;
  try {
    const projectId = String((env && env.FIREBASE_PROJECT_ID) || sa.project_id || DEFAULT_PROJECT_ID).trim();
    const accessTk = await getGoogleAdminAccessToken(sa);
    if (!accessTk) return false;
    const url = "https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/accounts:update";
    const resp = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + accessTk, "Content-Type": "application/json" },
      body: JSON.stringify({ localId: String(uid), password: pw })
    });
    return resp.ok;
  } catch (e) {
    return false;
  }
}

async function fetchPublicDirectoryDoc(env, colName, docId) {
  const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();
  const fbKey = await resolveEnvString(env && env.FIREBASE_API_KEY);
  const fsUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(projectId) +
    "/databases/(default)/documents/" +
    ALLOWED_PUBLIC_PREFIX +
    encodeURIComponent(colName) +
    "/" +
    encodeURIComponent(docId) +
    (fbKey ? ("?key=" + encodeURIComponent(fbKey.trim())) : "");
  const resp = await fetch(fsUrl, { method: "GET", cf: { cacheTtl: 0, cacheEverything: false } });
  if (!resp.ok) return null;
  return decodeFsDoc(await resp.json());
}

async function sendIndianSmsOtp(env, phone10, otp) {
  const twoFactorKey = await resolveEnvString(env && env.SMS_2FACTOR_API_KEY);
  if (twoFactorKey) {
    const tpl = await resolveEnvString(env && env.SMS_2FACTOR_TEMPLATE);
    const hasTemplate = !!(tpl && tpl.trim());
    const url = hasTemplate
      ? ("https://2factor.in/API/V1/" + encodeURIComponent(twoFactorKey.trim()) + "/SMS/+91" + phone10 + "/" + otp + "/" + encodeURIComponent(tpl.trim()))
      : ("https://2factor.in/API/V1/" + encodeURIComponent(twoFactorKey.trim()) + "/SMS/+91" + phone10 + "/" + otp);
    const r = await fetch(url, { method: "GET" });
    const j = await r.json().catch(() => ({}));
    if (r.ok && String(j.Status || "").toLowerCase() === "success") {
      return { ok: true, provider: "2Factor.in", viaVoiceFallback: !hasTemplate };
    }
    return { ok: false, viaVoiceFallback: !hasTemplate, error: "2Factor त्रुटि: " + String(j.Details || ("HTTP " + r.status)) };
  }

  const fast2smsKey = await resolveEnvString(env && env.FAST2SMS_API_KEY);
  if (fast2smsKey) {
    const r = await fetch("https://www.fast2sms.com/dev/bulkV2", {
      method: "POST",
      headers: { authorization: fast2smsKey.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ route: "otp", variables_values: otp, numbers: phone10 })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.return === true) return { ok: true, provider: "Fast2SMS", viaVoiceFallback: false };
    return { ok: false, error: "Fast2SMS त्रुटि: " + String(j.message || ("HTTP " + r.status)) };
  }

  const msg91Key = await resolveEnvString(env && env.MSG91_AUTH_KEY);
  const msg91Tpl = await resolveEnvString(env && env.MSG91_TEMPLATE_ID);
  if (msg91Key && msg91Tpl) {
    const url = "https://control.msg91.com/api/v5/otp?template_id=" + encodeURIComponent(msg91Tpl.trim()) + "&mobile=91" + phone10 + "&otp=" + otp;
    const r = await fetch(url, { method: "POST", headers: { authkey: msg91Key.trim(), "Content-Type": "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (r.ok && String(j.type || "").toLowerCase() === "success") return { ok: true, provider: "MSG91", viaVoiceFallback: false };
    return { ok: false, error: "MSG91 त्रुटि: " + String(j.message || ("HTTP " + r.status)) };
  }

  return { ok: false, smsNotConfigured: true, error: "कोई SMS API Key सेट नहीं है।" };
}

async function sendEmailOtpMessage(env, toEmail, otp) {
  const fromEmail = (await resolveEnvString(env && env.EMAIL_FROM)) || "Unlimited Gyan <onboarding@resend.dev>";
  const subject = otp + " — Unlimited Gyan Login OTP";
  const htmlBody =
    '<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:16px;border:1px solid #38bdf8;">' +
      '<h2 style="margin:0 0 8px 0;color:#38bdf8;">Unlimited Gyan — Login OTP</h2>' +
      '<p style="margin:0 0 16px 0;color:#cbd5e1;font-size:14px;">आपके अकाउंट में सुरक्षित लॉगिन के लिए 6-अंक का OTP नीचे दिया गया है (5 मिनट तक मान्य):</p>' +
      '<div style="font-size:32px;font-weight:900;letter-spacing:8px;text-align:center;padding:16px;background:#020617;border:1px solid #fbbf24;border-radius:12px;color:#fde68a;">' + otp + '</div>' +
      '<p style="margin:16px 0 0 0;color:#94a3b8;font-size:12px;">कृपया यह OTP किसी के साथ साझा न करें।</p>' +
    '</div>';

  const resendKey = await resolveEnvString(env && env.RESEND_API_KEY);
  if (resendKey) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromEmail.trim(), to: [toEmail], subject, html: htmlBody })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && j.id) return { ok: true, provider: "Resend" };
    return { ok: false, error: "Resend Email त्रुटि: " + String((j && (j.message || j.name)) || ("HTTP " + r.status)) };
  }

  const brevoKey = await resolveEnvString(env && env.BREVO_API_KEY);
  if (brevoKey) {
    const senderAddr = fromEmail.indexOf("<") !== -1
      ? fromEmail.slice(fromEmail.indexOf("<") + 1, fromEmail.indexOf(">")).trim()
      : fromEmail.trim();
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { name: "Unlimited Gyan", email: senderAddr },
        to: [{ email: toEmail }],
        subject,
        htmlContent: htmlBody
      })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, provider: "Brevo" };
    return { ok: false, error: "Brevo Email त्रुटि: " + String((j && j.message) || ("HTTP " + r.status)) };
  }

  return { ok: false, emailOtpNotConfigured: true, error: "RESEND_API_KEY या BREVO_API_KEY Secret सेट नहीं है।" };
}

async function handleAuthSendOtp(env, reqBody, clientIp, corsHeaders) {
  const rawPhone = String((reqBody && reqBody.phone) || "").replace(/\D+/g, "");
  const phone10 = rawPhone.length === 12 && rawPhone.startsWith("91") ? rawPhone.slice(2) : rawPhone;
  if (!/^[6-9]\d{9}$/.test(phone10)) {
    return jsonResp({ ok: false, error: "कृपया सही 10-अंक का भारतीय Mobile Number दर्ज करें।" }, 400, corsHeaders);
  }
  const rl = checkOtpSendRateLimit(clientIp, "ph_" + phone10);
  if (!rl.allowed) {
    return jsonResp({ ok: false, error: "बहुत अधिक OTP अनुरोध — कृपया " + rl.retryAfterSec + " सेकंड बाद प्रयास करें।" }, 429, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  if (!sa) {
    return jsonResp({ ok: false, smsNotConfigured: true, error: "FIREBASE_SERVICE_ACCOUNT_JSON Secret सेट नहीं है।" }, 503, corsHeaders);
  }
  const dirDoc = await fetchPublicDirectoryDoc(env, PHONE_DIR_COL, phone10).catch(() => null);
  if (!dirDoc || !dirDoc.uid) {
    return jsonResp({ ok: false, error: "यह Mobile Number (" + phone10 + ") किसी प्रोफ़ाइल से लिंक नहीं है — कृपया पहले 'Create & Link Profile' से प्रोफ़ाइल बनाएँ।" }, 404, corsHeaders);
  }

  const otp = generateSecure6DigitOtp();
  const linkedEmail = String(dirDoc.email || "").trim().toLowerCase();

  const [smsRes, mailRes] = await Promise.all([
    sendIndianSmsOtp(env, phone10, otp).catch((e) => ({ ok: false, error: String(e) })),
    linkedEmail && linkedEmail.includes("@")
      ? sendEmailOtpMessage(env, linkedEmail, otp).catch((e) => ({ ok: false, error: String(e) }))
      : Promise.resolve({ ok: false })
  ]);

  if (!smsRes.ok && !mailRes.ok) {
    return jsonResp(
      { ok: false, smsNotConfigured: !!smsRes.smsNotConfigured, error: smsRes.error || mailRes.error || "OTP नहीं भेजा जा सका।" },
      smsRes.smsNotConfigured ? 503 : 502,
      corsHeaders
    );
  }

  const exp = Date.now() + 5 * 60 * 1000;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToBase64Url(nonceBytes);
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const metaB64 = strToBase64Url(JSON.stringify({ k: "mob", t: phone10, exp, n: nonce }));
  const sig = await computeHmacSha256B64Url(hmacSecret, "mob|" + phone10 + "|" + otp + "|" + exp + "|" + nonce);

  return jsonResp(
    {
      ok: true,
      provider: smsRes.ok ? smsRes.provider : mailRes.provider,
      mobileSent: !!smsRes.ok,
      mobileViaVoiceFallback: !!smsRes.viaVoiceFallback,
      emailBackupSent: !!mailRes.ok,
      maskedEmail: mailRes.ok ? maskEmailSimple(linkedEmail) : "",
      expiresInSec: 300,
      challengeToken: metaB64 + "." + sig
    },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}

async function handleAuthVerifyOtp(env, reqBody, corsHeaders) {
  const rawPhone = String((reqBody && reqBody.phone) || "").replace(/\D+/g, "");
  const phone10 = rawPhone.length === 12 && rawPhone.startsWith("91") ? rawPhone.slice(2) : rawPhone;
  const otp = String((reqBody && reqBody.otp) || "").replace(/\D+/g, "");
  const challengeToken = String((reqBody && reqBody.challengeToken) || "").trim();
  const newPassword = String((reqBody && reqBody.newPassword) || "").trim();

  if (!/^[6-9]\d{9}$/.test(phone10) || otp.length !== 6 || challengeToken.indexOf(".") === -1) {
    return jsonResp({ ok: false, error: "अमान्य Mobile Number या 6-Digit OTP।" }, 400, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  if (!sa) return jsonResp({ ok: false, error: "Firebase Service Account कॉन्फ़िगर नहीं है।" }, 503, corsHeaders);

  const parts = challengeToken.split(".");
  let meta;
  try { meta = decodeJwtJson(parts[0]); }
  catch (e) { return jsonResp({ ok: false, error: "अमान्य OTP टोकन — नया OTP मँगवाएँ।" }, 400, corsHeaders); }

  if (!meta || meta.k !== "mob" || meta.t !== phone10 || Date.now() > Number(meta.exp || 0)) {
    return jsonResp({ ok: false, error: "OTP की समय-सीमा (5 मिनट) समाप्त हो गई — नया OTP मँगवाएँ।" }, 400, corsHeaders);
  }
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const expectedSig = await computeHmacSha256B64Url(hmacSecret, "mob|" + phone10 + "|" + otp + "|" + meta.exp + "|" + meta.n);
  if (!timingSafeEqualStr(expectedSig, parts[1])) {
    return jsonResp({ ok: false, error: "गलत 6-Digit OTP — कृपया OTP दोबारा जाँचें।" }, 401, corsHeaders);
  }

  const dirDoc = await fetchPublicDirectoryDoc(env, PHONE_DIR_COL, phone10).catch(() => null);
  if (!dirDoc || !dirDoc.uid) {
    return jsonResp({ ok: false, error: "यह Mobile Number किसी प्रोफ़ाइल से लिंक नहीं मिला।" }, 404, corsHeaders);
  }

  let passwordUpdated = false;
  if (newPassword.length >= 6) {
    passwordUpdated = await updateFirebaseUserPasswordAdmin(env, sa, String(dirDoc.uid), newPassword);
  }

  const claims = { phone: phone10 };
  if (dirDoc.email) claims.email = String(dirDoc.email).toLowerCase();
  const customToken = await createFirebaseCustomToken(sa, String(dirDoc.uid), claims);

  return jsonResp(
    { ok: true, uid: String(dirDoc.uid), email: String(dirDoc.email || ""), passwordUpdated, customToken },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}

async function handleAuthSendEmailOtp(env, reqBody, clientIp, corsHeaders) {
  const email = String((reqBody && reqBody.email) || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return jsonResp({ ok: false, error: "कृपया सही Email ID दर्ज करें।" }, 400, corsHeaders);
  }
  const rl = checkOtpSendRateLimit(clientIp, "em_" + email);
  if (!rl.allowed) {
    return jsonResp({ ok: false, error: "बहुत अधिक OTP अनुरोध — कृपया " + rl.retryAfterSec + " सेकंड बाद प्रयास करें।" }, 429, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  if (!sa) {
    return jsonResp({ ok: false, emailOtpNotConfigured: true, error: "FIREBASE_SERVICE_ACCOUNT_JSON Secret सेट नहीं है।" }, 503, corsHeaders);
  }

  const otp = generateSecure6DigitOtp();
  const mailRes = await sendEmailOtpMessage(env, email, otp);
  if (!mailRes.ok) {
    return jsonResp(
      { ok: false, emailOtpNotConfigured: !!mailRes.emailOtpNotConfigured, error: mailRes.error },
      mailRes.emailOtpNotConfigured ? 503 : 502,
      corsHeaders
    );
  }

  const exp = Date.now() + 5 * 60 * 1000;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToBase64Url(nonceBytes);
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const metaB64 = strToBase64Url(JSON.stringify({ k: "em", t: email, exp, n: nonce }));
  const sig = await computeHmacSha256B64Url(hmacSecret, "em|" + email + "|" + otp + "|" + exp + "|" + nonce);

  return jsonResp(
    { ok: true, provider: mailRes.provider, expiresInSec: 300, challengeToken: metaB64 + "." + sig },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}

async function handleAuthVerifyEmailOtp(env, reqBody, corsHeaders) {
  const email = String((reqBody && reqBody.email) || "").trim().toLowerCase();
  const otp = String((reqBody && reqBody.otp) || "").replace(/\D+/g, "");
  const challengeToken = String((reqBody && reqBody.challengeToken) || "").trim();
  const newPassword = String((reqBody && reqBody.newPassword) || "").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || otp.length !== 6 || challengeToken.indexOf(".") === -1) {
    return jsonResp({ ok: false, error: "अमान्य Email ID या 6-Digit OTP।" }, 400, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  if (!sa) return jsonResp({ ok: false, error: "Firebase Service Account कॉन्फ़िगर नहीं है।" }, 503, corsHeaders);

  const parts = challengeToken.split(".");
  let meta;
  try { meta = decodeJwtJson(parts[0]); }
  catch (e) { return jsonResp({ ok: false, error: "अमान्य OTP टोकन — नया OTP मँगवाएँ।" }, 400, corsHeaders); }

  if (!meta || meta.k !== "em" || meta.t !== email || Date.now() > Number(meta.exp || 0)) {
    return jsonResp({ ok: false, error: "OTP की समय-सीमा (5 मिनट) समाप्त हो गई — नया OTP मँगवाएँ।" }, 400, corsHeaders);
  }
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const expectedSig = await computeHmacSha256B64Url(hmacSecret, "em|" + email + "|" + otp + "|" + meta.exp + "|" + meta.n);
  if (!timingSafeEqualStr(expectedSig, parts[1])) {
    return jsonResp({ ok: false, error: "गलत 6-Digit OTP — कृपया अपना ईमेल दोबारा जाँचें।" }, 401, corsHeaders);
  }

  let uid = "";
  const dirDoc = await fetchPublicDirectoryDoc(env, EMAIL_DIR_COL, emailToDocKey(email)).catch(() => null);
  if (dirDoc && dirDoc.uid) {
    uid = String(dirDoc.uid);
  } else {
    const adminUser = await lookupFirebaseUserByEmailAdmin(env, sa, email);
    if (adminUser && adminUser.uid) uid = adminUser.uid;
  }

  if (!uid) {
    return jsonResp({ ok: false, error: "इस Email ID (" + email + ") से कोई Student Profile नहीं मिली — कृपया पहले 'Create & Link Profile' बनाएँ।" }, 404, corsHeaders);
  }

  let passwordUpdated = false;
  if (newPassword.length >= 6) {
    passwordUpdated = await updateFirebaseUserPasswordAdmin(env, sa, uid, newPassword);
  }

  const customToken = await createFirebaseCustomToken(sa, uid, { email });
  return jsonResp(
    { ok: true, uid, email, passwordUpdated, customToken },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}

// ============================================================================
// 3. FIRESTORE REST DECODER + ATOMIC SHIELD VERIFIER (STUDENT LITE + FULL)
// ============================================================================
function decodeFsVal(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue && Array.isArray(v.arrayValue.values)) ? v.arrayValue.values.map(decodeFsVal) : [];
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
  return { ok: true, status: 200, data: decodeFsDoc(await resp.json()) };
}

async function loadVerifiedShieldBundle(env, optionalQueryKey, requestedTier) {
  const t0 = Date.now();
  const tier = String(requestedTier || "full").toLowerCase() === "student" ? "student" : "full";
  const targetDocId = tier === "student" ? STUDENT_LITE_SHIELD_DOC_ID : FULL_SHIELD_DOC_ID;
  try {
    let manRes = await fetchBundleDocDirectNoCache(env, targetDocId, optionalQueryKey);
    let activeTier = tier;
    let fallbackToFull = false;

    if (tier === "student" && (!manRes.ok || !manRes.data)) {
      manRes = await fetchBundleDocDirectNoCache(env, FULL_SHIELD_DOC_ID, optionalQueryKey);
      activeTier = "full";
      fallbackToFull = true;
    }

    if (!manRes.ok || !manRes.data) {
      return {
        ok: false, step: "manifest_fetch", tier: activeTier, workerVersion: WORKER_VERSION,
        shieldVersion: 0, error: targetDocId + " Firestore में नहीं मिला", elapsedMs: Date.now() - t0
      };
    }

    const man = manRes.data;
    const shieldVersion = Number(man.shieldVersion || 0);
    const isChunked = Boolean(man.isChunked);
    const chunkPrefix = String(man.chunkPrefix || (activeTier === "student" ? "shield_stu_chunk_" : "shield_chunk_"));
    const chunkCount = Number(man.chunkCount || 0);
    const totalFeaturesCount = Number(man.totalFeaturesCount || 0);

    let cssText = "", jsCode = "", chunkVersions = [], chunkSizes = [];

    if (isChunked && chunkCount > 0) {
      const chunkJobs = [];
      for (let i = 0; i < chunkCount; i++) chunkJobs.push(fetchBundleDocDirectNoCache(env, chunkPrefix + i, optionalQueryKey));
      const chunkResults = await Promise.all(chunkJobs);

      const parts = [];
      for (let i = 0; i < chunkResults.length; i++) {
        const cr = chunkResults[i];
        if (!cr.ok || !cr.data || typeof cr.data.data !== "string") {
          return {
            ok: false, step: "missing_chunk", tier: activeTier, workerVersion: WORKER_VERSION,
            shieldVersion, isChunked, chunkPrefix, chunkCount, missingChunkIndex: i,
            error: "Shield Chunk '" + chunkPrefix + i + "' गायब है", elapsedMs: Date.now() - t0
          };
        }
        chunkVersions.push(Number(cr.data.shieldVersion || cr.data.version || 0));
        chunkSizes.push(cr.data.data.length);
        parts.push(cr.data.data);
      }

      if (chunkVersions.some((v) => v > 0 && v !== shieldVersion)) {
        return {
          ok: false, step: "chunk_version_mismatch", tier: activeTier, workerVersion: WORKER_VERSION,
          shieldVersion, isChunked, chunkPrefix, chunkCount, chunkVersions, chunkSizes, totalFeaturesCount,
          error: "अधूरा Sync मिला! Manifest v" + shieldVersion + " vs Chunks [" + chunkVersions.join(", ") + "] — Cloud Uploader से 'Shield Auto-Sync करें' दबाएँ।",
          elapsedMs: Date.now() - t0
        };
      }

      let parsedObj = null;
      try { parsedObj = JSON.parse(parts.join("")); }
      catch (parseErr) {
        return {
          ok: false, step: "json_parse_error", tier: activeTier, workerVersion: WORKER_VERSION,
          shieldVersion, isChunked, chunkPrefix, chunkCount, chunkVersions, chunkSizes, totalFeaturesCount,
          error: "Shield JSON Parse त्रुटि", elapsedMs: Date.now() - t0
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
        ok: false, step: "empty_js", tier: activeTier, workerVersion: WORKER_VERSION,
        shieldVersion, error: "Shield jsCode खाली मिला।", elapsedMs: Date.now() - t0
      };
    }

    return {
      ok: true, tier: activeTier, fallbackToFull, workerVersion: WORKER_VERSION,
      shieldVersion, isChunked, chunkPrefix, chunkCount, chunkVersions, chunkSizes,
      totalFeaturesCount, cssBytes: cssText.length, jsBytes: jsCode.length,
      cssText, jsCode, elapsedMs: Date.now() - t0, error: null,
      verdict: activeTier === "student"
        ? ("STUDENT LITE 100% HEALTHY (v" + shieldVersion + ")")
        : ("SHIELD 100% HEALTHY (v" + shieldVersion + ")")
    };
  } catch (err) {
    return {
      ok: false, tier, step: "runtime_exception", workerVersion: WORKER_VERSION,
      error: String(err && err.message ? err.message : err), elapsedMs: Date.now() - t0
    };
  }
}

// ============================================================================
// 4. ROLE-AWARE HTML AUTO-RESCUE + EDGE ASSET CACHE + 0ms PRECONNECT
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
    '      try { new Function(data.jsCode); } catch (synErr) { return; }',
    '      if (data.cssText && !document.getElementById("ug-permanent-main-lock-css")) {',
    '        var stEl = document.createElement("style"); stEl.id = "ug-permanent-main-lock-css"; stEl.textContent = data.cssText;',
    '        (document.head || document.documentElement).appendChild(stEl);',
    '      }',
    '      if (!document.getElementById("ug-permanent-main-lock-shield")) {',
    '        var scEl = document.createElement("script"); scEl.id = "ug-permanent-main-lock-shield";',
    '        scEl.textContent = data.jsCode + "\\n//# sourceURL=ug_atomic_rescue_" + tier + "_v" + (data.shieldVersion || 1) + ".js";',
    '        (document.head || document.documentElement).appendChild(scEl);',
    '      }',
    '      window.__UG_CLOUD_SHIELD_MOUNTED__ = true; window.__UG_CLOUD_SHIELD_VERSION__ = data.shieldVersion || 1; window.__UG_SHIELD_TIER__ = data.tier || tier;',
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

  if (!ct.includes("text/html")) {
    if (assetResp.ok && /(?:javascript|css|image\/|font\/|woff2|svg)/i.test(ct)) {
      const staticHdrs = new Headers(assetResp.headers);
      if (!staticHdrs.get("Cache-Control")) {
        staticHdrs.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      }
      return new Response(assetResp.body, { status: assetResp.status, headers: staticHdrs });
    }
    return assetResp;
  }

  const html = await assetResp.text();
  const isFresh = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  let outHtml = html;

  if (outHtml.indexOf('rel="preconnect" href="https://firestore.googleapis.com"') === -1 && /<head[^>]*>/i.test(outHtml)) {
    const preconnectHtml =
      '\n<link rel="preconnect" href="https://firestore.googleapis.com" crossorigin>' +
      '\n<link rel="preconnect" href="https://identitytoolkit.googleapis.com" crossorigin>' +
      '\n<link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin>';
    outHtml = outHtml.replace(/<head([^>]*)>/i, "<head$1>" + preconnectHtml);
  }

  if (html.indexOf('id="ug-worker-shield-rescue"') === -1) {
    const snippet = buildHtmlAutoRescueSnippet();
    if (/<\/body>/i.test(outHtml)) outHtml = outHtml.replace(/<\/body>/i, snippet + "\n</body>");
    else outHtml = outHtml + "\n" + snippet;
  }

  const nextHeaders = new Headers(assetResp.headers);
  nextHeaders.set(
    "Cache-Control",
    isFresh ? "no-store, max-age=0" : "public, max-age=60, s-maxage=120, stale-while-revalidate=300"
  );
  nextHeaders.set(
    "Link",
    "<https://firestore.googleapis.com>; rel=preconnect; crossorigin, <https://identitytoolkit.googleapis.com>; rel=preconnect; crossorigin"
  );
  nextHeaders.set("X-UG-Worker-Version", WORKER_VERSION);
  return new Response(outHtml, { status: assetResp.status, headers: nextHeaders });
}

// ============================================================================
// 5. SUB-1S MODEL RANKER + 403-QUARANTINE SMART 20-KEY ORDER
// ============================================================================
function baseSpeedScore(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-3.5-flash-lite") return 100;
  if (s === "gemini-3.1-flash-lite") return 92;
  if (s === "gemini-3.8-flash") return 84;
  if (s === "gemini-3.6-flash") return 80;
  if (s === "gemini-4-hydrogen") return 76;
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
  const ready = [], cooling = [], dead403 = [], stride = total === 20 ? 7 : 1, used = new Set();
  for (let i = 0; i < total; i++) {
    let idx = (start + i * stride) % total;
    if (used.has(idx)) {
      for (let f = 0; f < total; f++) { if (!used.has(f)) { idx = f; break; } }
    }
    used.add(idx);
    if ((keyDead403Map.get(idx) || 0) > now) dead403.push(idx);
    else if ((keyCooldownMap.get(idx) || 0) > now) cooling.push(idx);
    else ready.push(idx);
  }
  return ready.concat(cooling).concat(dead403);
}

// ============================================================================
// 6. GOOGLE RS256 AUTH + RATE LIMITER + /fs/ EDGE CDN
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
  const cryptoKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );
  return valid ? { ok: true, uid: payload.sub, email: String(payload.email || "") } : { ok: false, reason: "Invalid signature" };
}

function checkEdgeRateLimit(ip, limitPerMin) {
  const now = Date.now();
  if (ipRateMap.size > 5000) {
    for (const [k, v] of ipRateMap.entries()) if (v.resetAt <= now) ipRateMap.delete(k);
  }
  const cur = ipRateMap.get(ip);
  if (!cur || cur.resetAt <= now) { ipRateMap.set(ip, { count: 1, resetAt: now + 60000 }); return { allowed: true }; }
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

  const edgeTtl = isShieldDoc ? 0 : (isVolatile ? 15 : 3600);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request("https://ug-edge-cache.internal/fs-v71/" + projectId + "/" + docPath, { method: "GET" });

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

  const upstream = await fetch(fsUrl, { method: "GET", cf: isShieldDoc ? { cacheTtl: 0, cacheEverything: false } : undefined });
  if (!upstream.ok) return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);

  const bodyText = await upstream.text();
  const response = new Response(bodyText, {
    status: 200,
    headers: Object.assign({}, corsHeaders, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": isShieldDoc
        ? "no-store, max-age=0"
        : ("public, max-age=" + edgeTtl + ", s-maxage=" + edgeTtl + ", stale-while-revalidate=120"),
      "X-UG-Edge-Cache": isShieldDoc ? "BYPASS-SHIELD" : "MISS"
    })
  });
  if (!bypass && edgeTtl > 0 && cache && ctx && typeof ctx.waitUntil === "function") {
    try { ctx.waitUntil(cache.put(cacheKey, response.clone())); } catch (e) {}
  }
  return response;
}

// ============================================================================
// 7. GEMINI PAYLOAD NORMALIZER + SMART 403-BYPASS 20-KEY & PARALLEL RACE RUNNERS
// ============================================================================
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
    payload = Object.assign({}, payload, {
      contents: payload.contents.map((c) => (c && !c.role ? Object.assign({ role: "user" }, c) : c))
    });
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

async function fetchGeminiWithVertexSmart(apiKey, keySlot, modelId, sendPayload, actionSuffix, signal) {
  const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
  const glUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}${actionSuffix}`;
  const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}${actionSuffix}`;

  const tryVertexFirst = apiKey.startsWith("AQ.") && keyPreferVertexSet.has(keySlot);
  let urlA = tryVertexFirst ? vxUrl : glUrl;
  let gResp = await fetch(urlA, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });

  if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
    try { await gResp.text(); } catch (e) {}
    sendPayload = stripThinkingConfig(sendPayload);
    gResp = await fetch(urlA, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });
  }

  if (!tryVertexFirst && (gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
    try { await gResp.text(); } catch (e) {}
    gResp = await fetch(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });
    if (gResp.ok) keyPreferVertexSet.add(keySlot);
  }
  return gResp;
}

async function callGeminiPinned20Key(keyPool, requestedModel, basePayload, pinnedKeyIdx, opts) {
  opts = opts || {};
  const tStart = Date.now();
  const tokenCap = opts.tokenCap || 2048;
  const firstTimeoutMs = opts.firstTimeoutMs || 14000;
  const retryTimeoutMs = opts.retryTimeoutMs || 22000;
  const maxAttempts = opts.maxAttempts || Math.min(10, Math.max(5, keyPool.length));

  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  let lastStatus = 503, lastErrText = "", lastModel = rankedModels[0];
  let modelIdx = 0;
  let keyIdx = 0;
  let sameModel429s = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const modelId = rankedModels[modelIdx % rankedModels.length];
    const keySlot = orderedKeys[keyIdx % orderedKeys.length];
    const apiKey = keyPool[keySlot];
    lastModel = modelId;

    const ctrl = new AbortController();
    const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, attempt === 0 ? firstTimeoutMs : retryTimeoutMs);
    const rStart = Date.now();

    try {
      const sendPayload = buildFastPayloadForModel(basePayload, modelId, tokenCap);
      const gResp = await fetchGeminiWithVertexSmart(apiKey, keySlot, modelId, sendPayload, ":generateContent", ctrl.signal);

      if (gResp.ok) {
        const bodyTxt = await gResp.text();
        clearTimeout(tm);
        const dt = Date.now() - rStart;
        recordModelSpeed(modelId, dt);
        keyCooldownMap.delete(keySlot);
        keyDead403Map.delete(keySlot);
        modelCooldownMap.delete(modelId);
        return {
          ok: true,
          response: new Response(bodyTxt, { status: 200, headers: gResp.headers }),
          modelId, keySlot, totalKeys: keyPool.length, attempts: attempt + 1,
          latencyMs: Date.now() - tStart, ttfbMs: dt
        };
      }

      lastStatus = gResp.status;
      try { lastErrText = await gResp.text(); } catch (e) { lastErrText = ""; }
      clearTimeout(tm);

      // ✅ 401/403 (PERMISSION_DENIED): केवल खराब Key को 6 घंटे क्वारंटाइन करें — #1 वर्किंग मॉडल (3.5-flash-lite) पर ही अगली Key आज़माएँ!
      if (lastStatus === 401 || lastStatus === 403) {
        keyDead403Map.set(keySlot, Date.now() + 6 * 3600 * 1000);
        keyIdx++;
        continue;
      }
      // ✅ 404 (बंद मॉडल): मॉडल को डिसेबल कर अगली मॉडल पर वही सही Key आज़माएँ
      if (lastStatus === 404) {
        disabledModelMap.set(modelId, Date.now() + 3600000);
        modelIdx++;
        continue;
      }
      // ✅ 429 (Rate Limit): पहले अगली स्वस्थ Key पर वही वर्किंग मॉडल आज़माएँ
      if (lastStatus === 429) {
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        keyCooldownMap.set(keySlot, Date.now() + (ra > 0 ? Math.min(30, ra) : 14) * 1000);
        keyIdx++;
        sameModel429s++;
        if (sameModel429s >= 2) { modelIdx++; sameModel429s = 0; }
        continue;
      }
      // ✅ 500/503 (मॉडल ओवरलोड): अगले मॉडल + अगली Key पर जाएँ
      if (lastStatus >= 500) {
        modelCooldownMap.set(modelId, Date.now() + 15000);
        modelIdx++;
        keyIdx++;
        continue;
      }
      break;
    } catch (err) {
      clearTimeout(tm);
      lastStatus = 503;
      lastErrText = JSON.stringify({ error: String(err && err.message ? err.message : err) });
      keyIdx++;
      if (attempt >= 1) modelIdx++;
    }
  }
  return { ok: false, lastStatus, lastErrText, lastModelTried: lastModel, attempts: maxAttempts, latencyMs: Date.now() - tStart };
}

async function callGeminiUltraRace(keyPool, requestedModel, basePayload, isStream, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);

  // पहले 3 रेसर्स में सबसे तेज़ LIVE मॉडल (gemini-3.5-flash-lite) को 3 अलग-अलग Keys पर चलाएँ ताकि 1-2 खराब Keys होने पर भी तुरंत 200 OK मिले!
  const totalRacers = Math.min(5, Math.max(2, orderedKeys.length));
  const racerSpecs = [];
  for (let i = 0; i < totalRacers; i++) {
    const keySlot = orderedKeys[i % orderedKeys.length];
    const modelForRacer = i < 3 ? rankedModels[0] : rankedModels[(i - 2) % rankedModels.length];
    racerSpecs.push({
      racerIdx: i,
      modelId: modelForRacer,
      keySlot,
      apiKey: keyPool[keySlot],
      delayMs: i < 2 ? 0 : (i === 2 ? 1200 : (i === 3 ? 2800 : 4800)),
      started: false
    });
  }

  return await new Promise((resolve) => {
    let settled = false, finishedCount = 0, lastStatus = 503, lastErrText = "", lastModelTried = racerSpecs[0].modelId;
    const controllers = [], timers = [];

    function cleanupOthers(winnerIdx) {
      timers.forEach((tm) => clearTimeout(tm));
      controllers.forEach((c, idx) => { if (idx !== winnerIdx && c) { try { c.abort(); } catch (e) {} } });
    }

    function markFailed(spec, status, errText) {
      if (settled) return;
      finishedCount++;
      if (status) lastStatus = status;
      if (errText) lastErrText = errText;
      lastModelTried = spec.modelId;
      if (finishedCount >= 1 && finishedCount < racerSpecs.length) {
        const nextSpec = racerSpecs.find((sp) => !sp.started);
        if (nextSpec) startRacer(nextSpec);
      }
      if (finishedCount >= racerSpecs.length) {
        settled = true; cleanupOthers(-1);
        resolve({ ok: false, lastStatus, lastErrText, lastModelTried, attempts: finishedCount, latencyMs: Date.now() - tStart });
      }
    }

    async function executeRacer(spec) {
      const rStart = Date.now(), ctrl = new AbortController();
      controllers[spec.racerIdx] = ctrl;
      const killTm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, isStream ? 32000 : 45000);
      timers.push(killTm);

      const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
      const sendPayload = buildFastPayloadForModel(basePayload, spec.modelId, 0);

      try {
        const gResp = await fetchGeminiWithVertexSmart(spec.apiKey, spec.keySlot, spec.modelId, sendPayload, action, ctrl.signal);
        if (settled) { try { if (gResp.body) gResp.body.cancel(); } catch (e) {} clearTimeout(killTm); return; }

        if (!gResp.ok) {
          const st = gResp.status; let txt = ""; try { txt = await gResp.text(); } catch (e) {}
          if (st === 404) disabledModelMap.set(spec.modelId, Date.now() + 3600000);
          else if (st === 401 || st === 403) keyDead403Map.set(spec.keySlot, Date.now() + 6 * 3600 * 1000);
          else if (st === 429) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            keyCooldownMap.set(spec.keySlot, Date.now() + (ra > 0 ? Math.min(35, ra) : 14) * 1000);
          } else if (st >= 500) modelCooldownMap.set(spec.modelId, Date.now() + 15000);
          clearTimeout(killTm); markFailed(spec, st, txt); return;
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
          settled = true; cleanupOthers(spec.racerIdx);
          const ttfbMs = Date.now() - rStart;
          recordModelSpeed(spec.modelId, ttfbMs);
          keyCooldownMap.delete(spec.keySlot);
          keyDead403Map.delete(spec.keySlot);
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
            ok: true, response: new Response(winnerStream, { status: 200, headers: gResp.headers }),
            modelId: spec.modelId, keySlot: spec.keySlot, totalKeys: keyPool.length,
            attempts: finishedCount + 1, latencyMs: Date.now() - tStart, ttfbMs
          });
          return;
        }

        const fullBody = await gResp.text();
        clearTimeout(killTm);
        if (settled) return;
        settled = true; cleanupOthers(spec.racerIdx);
        const totalMs = Date.now() - rStart;
        recordModelSpeed(spec.modelId, totalMs);
        keyCooldownMap.delete(spec.keySlot);
        keyDead403Map.delete(spec.keySlot);
        modelCooldownMap.delete(spec.modelId);
        resolve({
          ok: true, response: new Response(fullBody, { status: 200, headers: gResp.headers }),
          modelId: spec.modelId, keySlot: spec.keySlot, totalKeys: keyPool.length,
          attempts: finishedCount + 1, latencyMs: Date.now() - tStart, ttfbMs: totalMs
        });
      } catch (err) {
        clearTimeout(killTm);
        if (!settled) markFailed(spec, 503, JSON.stringify({ error: String(err && err.message ? err.message : err) }));
      }
    }

    function startRacer(spec) { if (settled || spec.started) return; spec.started = true; executeRacer(spec); }
    racerSpecs.forEach((spec) => {
      if (spec.delayMs === 0) startRacer(spec);
      else timers.push(setTimeout(() => startRacer(spec), spec.delayMs));
    });
  });
}

// ============================================================================
// 8. MAIN CLOUDFLARE WORKER ENTRYPOINT
// ============================================================================
export default {
  async fetch(request, env, ctx) {
    const corsHeaders = buildCorsHeaders(request);

    try {
      const url = new URL(request.url);
      const pathname = url.pathname || "/";

      // 0. Same-Origin Firebase Auth Reverse Proxy (/__/auth/* & /__/firebase/*)
      if (pathname.startsWith("/__/auth/") || pathname.startsWith("/__/firebase/")) {
        return await handleFirebaseAuthReverseProxy(request, env, url);
      }

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const projectId = String((env && env.FIREBASE_PROJECT_ID) || DEFAULT_PROJECT_ID).trim();

      // ==================== GET ROUTES ====================
      if (request.method === "GET") {
        if (pathname.startsWith("/fs/")) return await handleEdgeFirestore(request, env, ctx, url, corsHeaders);

        if (pathname === "/diagnose-shield" || pathname === "/api/diagnose-shield") {
          const [fullDiag, stuDiag] = await Promise.all([
            loadVerifiedShieldBundle(env, url.searchParams.get("key"), "full"),
            loadVerifiedShieldBundle(env, url.searchParams.get("key"), "student")
          ]);
          const safeFull = Object.assign({}, fullDiag); delete safeFull.cssText; delete safeFull.jsCode;
          const safeStu = Object.assign({}, stuDiag); delete safeStu.cssText; delete safeStu.jsCode;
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

        if (pathname === "/shield-bundle" || pathname === "/api/shield-bundle") {
          const reqTier = (url.searchParams.get("tier") || "full").toLowerCase() === "student" ? "student" : "full";
          const reqVer = String(url.searchParams.get("v") || "").replace(/[^0-9]/g, "");
          const bypass = url.searchParams.has("t") || url.searchParams.has("fresh") || !reqVer;
          const cache = typeof caches !== "undefined" ? caches.default : null;
          const cacheKey = new Request("https://ug-edge-cache.internal/shield-v71/" + projectId + "/" + reqTier + "/v" + reqVer, { method: "GET" });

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
              { ok: false, tier: sh.tier || reqTier, step: sh.step, workerVersion: WORKER_VERSION, shieldVersion: sh.shieldVersion || 0, error: sh.error },
              503,
              corsHeaders,
              { "Cache-Control": "no-store" }
            );
          }

          const isVersionExact = !!(reqVer && String(sh.shieldVersion) === reqVer && !sh.fallbackToFull);
          const response = jsonResp(
            {
              ok: true, tier: sh.tier, fallbackToFull: Boolean(sh.fallbackToFull),
              workerVersion: WORKER_VERSION, shieldVersion: sh.shieldVersion,
              totalFeaturesCount: sh.totalFeaturesCount, cssText: sh.cssText, jsCode: sh.jsCode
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

        if (pathname === "/health" || pathname === "/api/health") {
          const [keyInfo, sa, s2f, s2fTpl, sf2, sm9, rsd, brv, soFlag] = await Promise.all([
            collectAll20Keys(env, null, null),
            loadFirebaseServiceAccount(env),
            resolveEnvString(env && env.SMS_2FACTOR_API_KEY),
            resolveEnvString(env && env.SMS_2FACTOR_TEMPLATE),
            resolveEnvString(env && env.FAST2SMS_API_KEY),
            resolveEnvString(env && env.MSG91_AUTH_KEY),
            resolveEnvString(env && env.RESEND_API_KEY),
            resolveEnvString(env && env.BREVO_API_KEY),
            resolveEnvString(env && env.SAME_ORIGIN_GOOGLE_AUTH)
          ]);
          const lb = {};
          modelSpeedMap.forEach((v, k) => { lb[k] = v + "ms"; });
          const now = Date.now();
          let quarantined403 = 0;
          keyDead403Map.forEach((exp) => { if (exp > now) quarantined403++; });
          const mobileProvider = s2f ? "2Factor.in" : (sf2 ? "Fast2SMS" : (sm9 ? "MSG91" : "NOT_CONFIGURED"));
          const emailProvider = rsd ? "Resend" : (brv ? "Brevo" : "NOT_CONFIGURED");
          return jsonResp(
            {
              ok: true, healthy: true, status: "ok", version: WORKER_VERSION, workerHost: url.host,
              cors: "ENABLED", assetsBound: !!(env && env.ASSETS),
              firebaseServiceAccountReady: !!sa,
              mobileOtpReady: !!(sa && mobileProvider !== "NOT_CONFIGURED"),
              mobileOtpProvider: mobileProvider,
              mobileSmsDltTemplateConfigured: !!(s2fTpl && s2fTpl.trim()),
              mobileDualEmailBackupReady: !!(sa && emailProvider !== "NOT_CONFIGURED"),
              emailOtpReady: !!(sa && emailProvider !== "NOT_CONFIGURED"),
              emailOtpProvider: emailProvider,
              sameOriginGoogleAuthReady: String(soFlag || "").trim().toLowerCase() === "true",
              keys: keyInfo.keys.length, configuredServerKeys: keyInfo.keys.length,
              quarantined403Keys: quarantined403,
              aizaKeysCount: keyInfo.aizaCount, aq2026KeysCount: keyInfo.aqCount,
              sub1sFastModels: SUB_1S_FAST_MODELS,
              routes: [
                "/__/auth/*", "/auth/send-otp", "/auth/verify-otp", "/auth/send-email-otp", "/auth/verify-email-otp",
                "/diagnose-shield", "/shield-bundle?tier=student", "/shield-bundle?tier=full",
                "/gt-ultra", "/studio-page", "/micro-q", "/stream", "/fs/", "/health", "/speed-20key", "/check-20keys"
              ],
              speedLeaderboard: lb
            },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        // ✅ नया /check-20keys स्कैनर: सभी 20 Keys को एक साथ चेक कर खराब (403) Keys तुरंत अलग करता है
        if (pathname === "/check-20keys" || pathname === "/api/check-20keys") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          const testModel = url.searchParams.get("model") || "gemini-3.5-flash-lite";
          const samplePayload = buildFastPayloadForModel({
            contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 24, temperature: 0 }
          }, testModel, 64);

          const results = await Promise.all(keyInfo.keys.map(async (apiKey, idx) => {
            const t0 = Date.now();
            const ctrl = new AbortController();
            const tm = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 9000);
            try {
              const gResp = await fetchGeminiWithVertexSmart(apiKey, idx, testModel, samplePayload, ":generateContent", ctrl.signal);
              clearTimeout(tm);
              const dt = Date.now() - t0;
              if (gResp.ok) {
                keyDead403Map.delete(idx);
                keyCooldownMap.delete(idx);
                return { slot: idx + 1, envName: keyInfo.meta[idx].envName, mask: keyInfo.meta[idx].mask, ok: true, status: 200, latencyMs: dt };
              }
              const errTxt = await gResp.text().catch(() => "");
              if (gResp.status === 401 || gResp.status === 403) {
                keyDead403Map.set(idx, Date.now() + 6 * 3600 * 1000);
              }
              return { slot: idx + 1, envName: keyInfo.meta[idx].envName, mask: keyInfo.meta[idx].mask, ok: false, status: gResp.status, latencyMs: dt, note: errTxt.slice(0, 110) };
            } catch (e) {
              clearTimeout(tm);
              return { slot: idx + 1, envName: keyInfo.meta[idx].envName, mask: keyInfo.meta[idx].mask, ok: false, status: 503, latencyMs: Date.now() - t0, note: String(e && e.message || e) };
            }
          }));

          const working = results.filter((r) => r.ok);
          const dead403 = results.filter((r) => r.status === 401 || r.status === 403);
          return jsonResp(
            {
              ok: working.length > 0,
              version: WORKER_VERSION,
              testedModel: testModel,
              totalKeys: results.length,
              workingKeysCount: working.length,
              dead403KeysCount: dead403.length,
              workingEnvNames: working.map((r) => r.envName),
              dead403EnvNames: dead403.map((r) => r.envName),
              details: results
            },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        if (pathname === "/speed-20key" || pathname === "/test-live") {
          const keyInfo = await collectAll20Keys(env, null, null);
          if (!keyInfo.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          const samplePayload = {
            contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32, temperature: 0 }
          };
          const bench = await Promise.all(SUB_1S_FAST_MODELS.map(async (m, idx) => {
            const t0 = Date.now();
            const r = await callGeminiPinned20Key(keyInfo.keys, m, samplePayload, idx % keyInfo.keys.length, { tokenCap: 64, firstTimeoutMs: 10000, maxAttempts: 3 });
            return { model: m, ok: r.ok, latencyMs: Date.now() - t0, status: r.ok ? 200 : r.lastStatus, keySlot: r.ok ? (r.keySlot + 1) : null };
          }));
          bench.sort((a, b) => (a.ok === b.ok ? a.latencyMs - b.latencyMs : (a.ok ? -1 : 1)));
          return jsonResp(
            { ok: bench.some((b) => b.ok), version: WORKER_VERSION, configuredServerKeys: keyInfo.keys.length, fastestLiveModel: bench[0] && bench[0].ok ? bench[0].model : null, bench },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }

        if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
          return await serveAssetsWithShieldRescue(request, env, url);
        }

        const ki = await collectAll20Keys(env, null, null);
        return jsonResp({ ok: true, version: WORKER_VERSION, keys: ki.keys.length, sub1sFastModels: SUB_1S_FAST_MODELS }, 200, corsHeaders);
      }

      // ==================== POST ROUTES ====================
      if (request.method !== "POST") return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";

      if (pathname === "/auth/send-otp" || pathname === "/auth/verify-otp" || pathname === "/auth/send-email-otp" || pathname === "/auth/verify-email-otp") {
        const rawOtpTxt = await request.text();
        let otpBody = {};
        try { otpBody = JSON.parse(rawOtpTxt || "{}"); }
        catch (e) { return jsonResp({ ok: false, error: "Invalid JSON" }, 400, corsHeaders); }
        if (pathname === "/auth/send-otp") return await handleAuthSendOtp(env, otpBody, clientIp, corsHeaders);
        if (pathname === "/auth/verify-otp") return await handleAuthVerifyOtp(env, otpBody, corsHeaders);
        if (pathname === "/auth/send-email-otp") return await handleAuthSendEmailOtp(env, otpBody, clientIp, corsHeaders);
        return await handleAuthVerifyEmailOtp(env, otpBody, corsHeaders);
      }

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
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, { tokenCap: 8192, firstTimeoutMs: 32000, retryTimeoutMs: 38000, maxAttempts: 10 });
      } else if (isStudioPage) {
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, { tokenCap: 8192, firstTimeoutMs: 26000, retryTimeoutMs: 32000, maxAttempts: 10 });
      } else if (isMicroShard) {
        res = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedKeyIdx, { tokenCap: 2048, firstTimeoutMs: 12000, retryTimeoutMs: 16000, maxAttempts: 10 });
      } else {
        res = await callGeminiUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream, pinnedKeyIdx);
      }

      if (res.ok) {
        const respHeaders = new Headers(corsHeaders);
        respHeaders.set(
          "Content-Type",
          res.response.headers.get("Content-Type") || (norm.isStream && !isGtUltra && !isStudioPage && !isMicroShard ? "text/event-stream; charset=utf-8" : "application/json; charset=utf-8")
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
      return jsonResp({ error: "Fortress Worker v" + WORKER_VERSION + " Error: " + String(err && err.message ? err.message : err) }, 500, corsHeaders);
    }
  }
};
