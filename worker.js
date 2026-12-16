var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js — Complete Production Edition (v7.4.0 — 1-Pass Complete Review + Zero Duplicate Images + Smart Auto-Detect Visuals)
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
var WORKER_VERSION = "7.4.0-bilingual-studio-1pass-review-zero-dup-img";
var DEFAULT_PROJECT_ID = "unlimited-gyan1";
var BUNDLE_COL = "cloud_code_bundle";
var PHONE_DIR_COL = "phone_directory";
var EMAIL_DIR_COL = "email_directory";
var ALLOWED_PUBLIC_PREFIX = "artifacts/unlimited-gyan-secure-app/public/data/";
var FULL_SHIELD_DOC_ID = "permanent_shield_bundle";
var STUDENT_LITE_SHIELD_DOC_ID = "permanent_shield_student_lite";
var SUB_1S_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];
var ALL_2026_FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];
var SLOW_OR_PAID_OR_DEAD_RE = /^(?:gemini-4-(?:neon|carbon|argon)|gemini-3\.1-pro|gemini-3-flash-preview|gemini-2\.5-pro|gemini-2\.5-flash(?:-lite)?$|gemini-2\.0-flash|gemini-1\.5-)/i;
var keyRrCursor = 0;
var keyCooldownMap = /* @__PURE__ */ new Map();
var keyDead403Map = /* @__PURE__ */ new Map();
var keyPreferVertexSet = /* @__PURE__ */ new Set();
var modelCooldownMap = /* @__PURE__ */ new Map();
var disabledModelMap = /* @__PURE__ */ new Map();
var modelSpeedMap = /* @__PURE__ */ new Map();
var ipRateMap = /* @__PURE__ */ new Map();
var otpRateMap = /* @__PURE__ */ new Map();
var googleJwksCache = { keys: [], fetchedAt: 0 };
var adminAccessTokenCache = { token: "", expiresAt: 0 };

function buildCorsHeaders(request) {
  const origin = request && request.headers && request.headers.get("Origin") || "";
  const reqHeaders = request && request.headers && request.headers.get("Access-Control-Request-Headers") || "Content-Type, Authorization, x-goog-api-key, Accept, X-UG-Client, X-UG-Race-Mode, X-UG-Hyper-Shard, X-UG-Key-Index, X-UG-Micro-Shard, X-UG-Studio-Page, X-UG-GT-Ultra, Cache-Control";
  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": reqHeaders,
    "Access-Control-Expose-Headers": "X-UG-Model-Used, X-UG-Key-Slot, X-UG-Keys-Total, X-UG-Endpoint, X-UG-Latency-Ms, X-UG-TTFB-Ms, X-UG-Racer-Winner, X-UG-Micro-Shard, X-UG-Studio-Page, X-UG-GT-Ultra, X-UG-Edge-Cache, X-UG-Shield-Version, X-UG-Shield-Tier",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-UG-Fortress": "v" + WORKER_VERSION
  };
}
__name(buildCorsHeaders, "buildCorsHeaders");
__name2(buildCorsHeaders, "buildCorsHeaders");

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
__name(jsonResp, "jsonResp");
__name2(jsonResp, "jsonResp");

async function resolveEnvString(val) {
  try {
    if (typeof val === "string") return val;
    if (val && typeof val === "object" && typeof val.get === "function") {
      const resolved = await val.get();
      return typeof resolved === "string" ? resolved : "";
    }
  } catch (e) {
  }
  return "";
}
__name(resolveEnvString, "resolveEnvString");
__name2(resolveEnvString, "resolveEnvString");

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
__name(extractGeminiTokens, "extractGeminiTokens");
__name2(extractGeminiTokens, "extractGeminiTokens");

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
__name(buildExplicitKeyNameCandidates, "buildExplicitKeyNameCandidates");
__name2(buildExplicitKeyNameCandidates, "buildExplicitKeyNameCandidates");

async function collectAll20Keys(env, request, reqBody) {
  const rawList = [];
  const visited = /* @__PURE__ */ new Set();
  const skipSet = /* @__PURE__ */ new Set([
    "ASSETS",
    "PDF_EXTRACTOR_KV",
    "ALLOWED_ORIGINS",
    "STRICT_ORIGIN",
    "REQUIRE_AUTH",
    "RATE_LIMIT_PER_MIN",
    "ALLOW_CLIENT_KEY",
    "SAME_ORIGIN_GOOGLE_AUTH",
    "ADMIN_API_TOKEN",
    "MASTER_EMAIL",
    "FIREBASE_SERVICE_ACCOUNT_JSON",
    "FIREBASE_PROJECT_ID",
    "FIREBASE_API_KEY",
    "SMS_2FACTOR_API_KEY",
    "TWOFACTOR_API_KEY",
    "SMS_2FACTOR_TEMPLATE",
    "SMS_2FACTOR_DLT_APPROVED",
    "FAST2SMS_API_KEY",
    "FAST2SMS_ROUTE",
    "FAST2SMS_DLT_SENDER_ID",
    "FAST2SMS_DLT_TEMPLATE_ID",
    "MSG91_AUTH_KEY",
    "MSG91_TEMPLATE_ID",
    "GMAIL_OTP_WEBHOOK_URL",
    "RESEND_API_KEY",
    "BREVO_API_KEY",
    "EMAIL_FROM",
    "OTP_FROM_EMAIL",
    "OTP_HMAC_SECRET",
    "OTP_SIGNING_SECRET"
  ]);
  try {
    if (env && typeof env === "object") {
      const discovered = /* @__PURE__ */ new Set();
      try {
        Object.keys(env).forEach((k) => discovered.add(k));
      } catch (e) {
      }
      try {
        Object.getOwnPropertyNames(env).forEach((k) => discovered.add(k));
      } catch (e) {
      }
      buildExplicitKeyNameCandidates().forEach((k) => discovered.add(k));
      const sortedNames = Array.from(discovered).sort(
        (a, b) => a.localeCompare(b, void 0, { numeric: true, sensitivity: "base" })
      );
      for (let i = 0; i < sortedNames.length; i++) {
        const envName = sortedNames[i];
        if (visited.has(envName)) continue;
        visited.add(envName);
        const up = String(envName || "").toUpperCase();
        if (
          skipSet.has(up) ||
          up.includes("FIREBASE") ||
          up.includes("SMS") ||
          up.includes("TWOFACTOR") ||
          up.includes("MSG91") ||
          up.includes("OTP") ||
          up.includes("GMAIL_") ||
          up.includes("RESEND") ||
          up.includes("BREVO") ||
          up.includes("EMAIL_") ||
          up.includes("GOOGLE_AUTH") ||
          up.includes("ADMIN_API_TOKEN")
        ) continue;
        let envVal;
        try {
          envVal = env[envName];
        } catch (e) {
          continue;
        }
        if (envVal === void 0 || envVal === null) continue;
        const strVal = await resolveEnvString(envVal);
        if (!strVal) continue;
        const isGeminiVar = /GEMINI|GOOGLE_API|GENAI|API_KEY/i.test(up);
        extractGeminiTokens(strVal, isGeminiVar).forEach((t) => rawList.push({ token: t, envName }));
      }
    }
  } catch (e) {
  }
  try {
    if (String(env && env.ALLOW_CLIENT_KEY || "true").toLowerCase() !== "false" && request) {
      const hKey = String(request.headers.get("x-goog-api-key") || "").trim();
      const bKey = reqBody && reqBody.apiKey ? String(reqBody.apiKey).trim() : "";
      extractGeminiTokens(hKey, true).forEach((t) => rawList.push({ token: t, envName: "client_header" }));
      extractGeminiTokens(bKey, true).forEach((t) => rawList.push({ token: t, envName: "client_body" }));
    }
  } catch (e) {
  }
  const unique = [];
  const meta = [];
  const seen = /* @__PURE__ */ new Set();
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
__name(collectAll20Keys, "collectAll20Keys");
__name2(collectAll20Keys, "collectAll20Keys");

async function handleFirebaseAuthReverseProxy(request, env, url) {
  const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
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
    const setCookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : upstream.headers.has("set-cookie") ? [upstream.headers.get("set-cookie")] : [];
    if (setCookies && setCookies.length) {
      respHeaders.delete("set-cookie");
      const fbDomainRe = new RegExp(";\\s*Domain=[^;]*firebaseapp\\.com", "gi");
      setCookies.forEach((ck) => {
        if (ck) respHeaders.append("set-cookie", String(ck).replace(fbDomainRe, ""));
      });
    }
  } catch (e) {
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: respHeaders
  });
}
__name(handleFirebaseAuthReverseProxy, "handleFirebaseAuthReverseProxy");
__name2(handleFirebaseAuthReverseProxy, "handleFirebaseAuthReverseProxy");

function bytesToBase64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
__name(bytesToBase64Url, "bytesToBase64Url");
__name2(bytesToBase64Url, "bytesToBase64Url");

function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(String(str || "")));
}
__name(strToBase64Url, "strToBase64Url");
__name2(strToBase64Url, "strToBase64Url");

function pemToArrayBuffer(pem) {
  const b64 = String(pem || "").replace(/\\n/g, "\n").replace(/-----BEGIN [A-Z ]+-----/g, "").replace(/-----END [A-Z ]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
__name(pemToArrayBuffer, "pemToArrayBuffer");
__name2(pemToArrayBuffer, "pemToArrayBuffer");

function emailToDocKey(email) {
  return String(email || "").trim().toLowerCase().replace(/_/g, "__").replace(/@/g, "_at_").replace(/\./g, "_d_").replace(/[^a-z0-9_]/g, "_x_").slice(0, 120);
}
__name(emailToDocKey, "emailToDocKey");
__name2(emailToDocKey, "emailToDocKey");

function maskEmailSimple(email) {
  const s = String(email || "").trim().toLowerCase();
  const idx = s.indexOf("@");
  if (idx <= 1) return s;
  return s.slice(0, Math.min(3, idx)) + "***" + s.slice(idx);
}
__name(maskEmailSimple, "maskEmailSimple");
__name2(maskEmailSimple, "maskEmailSimple");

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
__name(computeHmacSha256B64Url, "computeHmacSha256B64Url");
__name2(computeHmacSha256B64Url, "computeHmacSha256B64Url");

function timingSafeEqualStr(a, b) {
  const sa = String(a || ""), sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}
__name(timingSafeEqualStr, "timingSafeEqualStr");
__name2(timingSafeEqualStr, "timingSafeEqualStr");

function generateSecure6DigitOtp() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(1e5 + arr[0] % 9e5);
}
__name(generateSecure6DigitOtp, "generateSecure6DigitOtp");
__name2(generateSecure6DigitOtp, "generateSecure6DigitOtp");

function checkOtpSendRateLimit(ip, targetKey) {
  const now = Date.now();
  if (otpRateMap.size > 3e3) {
    for (const [k, v] of otpRateMap.entries()) if (v.resetAt <= now) otpRateMap.delete(k);
  }
  const keys = ["ip:" + ip, "tgt:" + targetKey];
  for (let i = 0; i < keys.length; i++) {
    const cur = otpRateMap.get(keys[i]);
    if (cur && cur.resetAt > now && cur.count >= 6) {
      return { allowed: false, retryAfterSec: Math.max(15, Math.ceil((cur.resetAt - now) / 1e3)) };
    }
  }
  for (let j = 0; j < keys.length; j++) {
    const cur = otpRateMap.get(keys[j]);
    if (!cur || cur.resetAt <= now) otpRateMap.set(keys[j], { count: 1, resetAt: now + 6e5 });
    else cur.count++;
  }
  return { allowed: true };
}
__name(checkOtpSendRateLimit, "checkOtpSendRateLimit");
__name2(checkOtpSendRateLimit, "checkOtpSendRateLimit");

async function loadFirebaseServiceAccount(env) {
  const raw = await resolveEnvString(env && env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!raw || !raw.trim()) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj && obj.client_email && obj.private_key) return obj;
  } catch (e) {
  }
  return null;
}
__name(loadFirebaseServiceAccount, "loadFirebaseServiceAccount");
__name2(loadFirebaseServiceAccount, "loadFirebaseServiceAccount");

async function getOtpHmacSecret(env, sa) {
  const explicit1 = await resolveEnvString(env && env.OTP_HMAC_SECRET);
  if (explicit1 && explicit1.length >= 12) return explicit1.trim();
  const explicit2 = await resolveEnvString(env && env.OTP_SIGNING_SECRET);
  if (explicit2 && explicit2.length >= 12) return explicit2.trim();
  if (sa && sa.private_key) return "ug_otp_" + String(sa.private_key).slice(20, 96);
  const k1 = (await resolveEnvString(env && env.SMS_2FACTOR_API_KEY)) ||
    (await resolveEnvString(env && env.TWOFACTOR_API_KEY)) ||
    (await resolveEnvString(env && env.RESEND_API_KEY)) ||
    (await resolveEnvString(env && env.BREVO_API_KEY)) ||
    (await resolveEnvString(env && env.GMAIL_OTP_WEBHOOK_URL));
  return "ug_otp_fallback_" + (k1 || "default_secret_key_v72");
}
__name(getOtpHmacSecret, "getOtpHmacSecret");
__name2(getOtpHmacSecret, "getOtpHmacSecret");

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
__name(signRs256Jwt, "signRs256Jwt");
__name2(signRs256Jwt, "signRs256Jwt");

async function createFirebaseCustomToken(sa, uid, extraClaims) {
  const now = Math.floor(Date.now() / 1e3);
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
__name(createFirebaseCustomToken, "createFirebaseCustomToken");
__name2(createFirebaseCustomToken, "createFirebaseCustomToken");

async function getGoogleAdminAccessToken(sa) {
  const now = Date.now();
  if (adminAccessTokenCache.token && adminAccessTokenCache.expiresAt > now + 6e4) {
    return adminAccessTokenCache.token;
  }
  const nowSec = Math.floor(now / 1e3);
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
      expiresAt: now + Number(data.expires_in || 3500) * 1e3
    };
    return data.access_token;
  }
  return "";
}
__name(getGoogleAdminAccessToken, "getGoogleAdminAccessToken");
__name2(getGoogleAdminAccessToken, "getGoogleAdminAccessToken");

async function lookupFirebaseUserByEmailAdmin(env, sa, email) {
  try {
    const token = await getGoogleAdminAccessToken(sa);
    if (!token) return null;
    const projectId = String(env && env.FIREBASE_PROJECT_ID || sa.project_id || DEFAULT_PROJECT_ID).trim();
    const resp = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/accounts:lookup", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ email: [String(email || "").trim().toLowerCase()] })
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => ({}));
    const user = Array.isArray(data && data.users) ? data.users[0] : null;
    if (user && user.localId) {
      return { uid: String(user.localId), email: String(user.email || email).toLowerCase() };
    }
  } catch (e) {
  }
  return null;
}
__name(lookupFirebaseUserByEmailAdmin, "lookupFirebaseUserByEmailAdmin");
__name2(lookupFirebaseUserByEmailAdmin, "lookupFirebaseUserByEmailAdmin");

async function updateFirebaseUserPasswordAdmin(env, sa, uid, newPassword) {
  try {
    const token = await getGoogleAdminAccessToken(sa);
    if (!token || !uid || String(newPassword || "").length < 6) return false;
    const projectId = String(env && env.FIREBASE_PROJECT_ID || sa.project_id || DEFAULT_PROJECT_ID).trim();
    const resp = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/accounts:update", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ localId: String(uid), password: String(newPassword) })
    });
    return Boolean(resp && resp.ok);
  } catch (e) {
  }
  return false;
}
__name(updateFirebaseUserPasswordAdmin, "updateFirebaseUserPasswordAdmin");
__name2(updateFirebaseUserPasswordAdmin, "updateFirebaseUserPasswordAdmin");

async function fetchPublicDirectoryDoc(env, colName, docId) {
  const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const fbKey = String(await resolveEnvString(env && env.FIREBASE_API_KEY) || "").trim();
  const fsUrl = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/databases/(default)/documents/" + ALLOWED_PUBLIC_PREFIX + encodeURIComponent(colName) + "/" + encodeURIComponent(docId) + (fbKey ? "?key=" + encodeURIComponent(fbKey) : "");
  const resp = await fetch(fsUrl, {
    method: "GET",
    headers: { "Cache-Control": "no-cache" },
    cf: { cacheTtl: 0, cacheEverything: false }
  });
  if (!resp.ok) return null;
  return decodeFsDoc(await resp.json());
}
__name(fetchPublicDirectoryDoc, "fetchPublicDirectoryDoc");
__name2(fetchPublicDirectoryDoc, "fetchPublicDirectoryDoc");

// ==================== DUAL OTP PROVIDERS (STRICT INDIAN TEXT SMS ONLY — ZERO VOICE CALL) ====================
function isTwoFactorNonDltVoiceRiskTemplate(tplName) {
  const s = String(tplName || "").trim();
  if (!s) return true;
  // 2Factor.in automatically triggers a Voice Phone Call on default/autogen templates when DLT is not mapped!
  return /^(?:otp1|autogen|autogen2|autogen3|voice|default|test)$/i.test(s);
}
__name(isTwoFactorNonDltVoiceRiskTemplate, "isTwoFactorNonDltVoiceRiskTemplate");
__name2(isTwoFactorNonDltVoiceRiskTemplate, "isTwoFactorNonDltVoiceRiskTemplate");

async function sendIndianSmsOtp(env, phone10, otp) {
  let lastProviderErr = "";
  let anyProviderConfigured = false;
  let blockedVoiceRiskOn2Factor = false;

  // Provider 1 (PURE TEXT SMS — ZERO CALL CAPABILITY): Fast2SMS (DLT / OTP / Quick SMS non-DLT route)
  const fast2smsKey = await resolveEnvString(env && env.FAST2SMS_API_KEY);
  if (fast2smsKey && fast2smsKey.trim()) {
    anyProviderConfigured = true;
    const fRoutePref = String((await resolveEnvString(env && env.FAST2SMS_ROUTE)) || "").trim().toLowerCase();
    const fSenderId = String((await resolveEnvString(env && env.FAST2SMS_DLT_SENDER_ID)) || "").trim();
    const fTplId = String((await resolveEnvString(env && env.FAST2SMS_DLT_TEMPLATE_ID)) || "").trim();

    const fPayloads = [];
    if (fSenderId && fTplId) {
      fPayloads.push({
        tag: "Fast2SMS-DLT",
        body: { route: "dlt", sender_id: fSenderId, message: fTplId, variables_values: otp, numbers: phone10 }
      });
    } else if (fRoutePref === "q" || fRoutePref === "quick") {
      fPayloads.push({
        tag: "Fast2SMS-QuickSMS",
        body: {
          route: "q",
          message: "Your Unlimited Gyan verification OTP is " + otp + ". Valid for 10 minutes. Do not share this code.",
          numbers: phone10
        }
      });
    } else {
      fPayloads.push({
        tag: "Fast2SMS-OTP",
        body: { route: "otp", variables_values: otp, numbers: phone10 }
      });
      if (fRoutePref !== "otp") {
        fPayloads.push({
          tag: "Fast2SMS-QuickSMS",
          body: {
            route: "q",
            message: "Your Unlimited Gyan verification OTP is " + otp + ". Valid for 10 minutes. Do not share this code.",
            numbers: phone10
          }
        });
      }
    }

    for (let fi = 0; fi < fPayloads.length; fi++) {
      const r = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: { authorization: fast2smsKey.trim(), "Content-Type": "application/json" },
        body: JSON.stringify(fPayloads[fi].body)
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.return === true) {
        return { ok: true, provider: fPayloads[fi].tag, deliveryMode: "sms", viaVoiceFallback: false };
      }
      lastProviderErr = fPayloads[fi].tag + " \u0924\u094D\u0930\u0941\u091F\u093F: " + String(j.message || "HTTP " + r.status);
    }
  }

  // Provider 2 (PURE TEXT SMS — ZERO CALL): MSG91 DLT SMS OTP
  const msg91Key = await resolveEnvString(env && env.MSG91_AUTH_KEY);
  const msg91Tpl = await resolveEnvString(env && env.MSG91_TEMPLATE_ID);
  if (msg91Key && msg91Key.trim() && msg91Tpl && msg91Tpl.trim()) {
    anyProviderConfigured = true;
    const url = "https://control.msg91.com/api/v5/otp?template_id=" + encodeURIComponent(msg91Tpl.trim()) + "&mobile=91" + phone10 + "&otp=" + otp;
    const r = await fetch(url, { method: "POST", headers: { authkey: msg91Key.trim(), "Content-Type": "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (r.ok && String(j.type || "").toLowerCase() === "success") {
      return { ok: true, provider: "MSG91-SMS", deliveryMode: "sms", viaVoiceFallback: false };
    }
    lastProviderErr = "MSG91 \u0924\u094D\u0930\u0941\u091F\u093F: " + String(j.message || "HTTP " + r.status);
  }

  // Provider 3: 2Factor.in — STRICT DLT-APPROVED CUSTOM SMS TEMPLATE ONLY!
  // HARD-BLOCKS default/empty/OTP1/AUTOGEN so 2Factor can NEVER place an automated Voice Phone Call!
  const twoFactorKey = (await resolveEnvString(env && env.SMS_2FACTOR_API_KEY)) ||
    (await resolveEnvString(env && env.TWOFACTOR_API_KEY));
  if (twoFactorKey && twoFactorKey.trim()) {
    anyProviderConfigured = true;
    const rawTpl = String((await resolveEnvString(env && env.SMS_2FACTOR_TEMPLATE)) || "").trim();
    if (isTwoFactorNonDltVoiceRiskTemplate(rawTpl)) {
      blockedVoiceRiskOn2Factor = true;
      lastProviderErr = "sms_dlt_pending";
    } else {
      const cleanKey = encodeURIComponent(twoFactorKey.trim());
      const tplName = encodeURIComponent(rawTpl);
      const candidates = [
        "https://2factor.in/API/V1/" + cleanKey + "/SMS/+91" + phone10 + "/" + otp + "/" + tplName,
        "https://2factor.in/API/V1/" + cleanKey + "/SMS/91" + phone10 + "/" + otp + "/" + tplName
      ];
      for (let i = 0; i < candidates.length; i++) {
        const r = await fetch(candidates[i], { method: "GET" });
        const j = await r.json().catch(() => ({}));
        if (r.ok && String(j.Status || "").toLowerCase() === "success") {
          return {
            ok: true,
            provider: "2Factor-DLT-SMS",
            deliveryMode: "sms",
            sessionId: String(j.Details || ""),
            viaVoiceFallback: false
          };
        }
        lastProviderErr = "2Factor SMS error: " + String(j.Details || ("HTTP " + r.status));
        if (/invalid\s*api\s*key|insufficient|balance|unauthorized/i.test(lastProviderErr)) break;
      }
    }
  }

  // Never expose internal secret names or gateway warnings to Student UI!
  const cleanUserMsg = "\u092E\u094B\u092C\u093E\u0907\u0932 SMS \u0938\u0947\u0935\u093E \u0905\u092D\u0940 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0930\u0942\u092A \u0938\u0947 \u0905\u0928\u0941\u092A\u0932\u092C\u094D\u0927 \u0939\u0948 \u2014 \u0915\u0943\u092A\u092F\u093E \u0905\u092A\u0928\u0940 Email ID \u0926\u0930\u094D\u091C \u0915\u0930\u0947\u0902 \u0924\u093E\u0915\u093F 6-\u0905\u0902\u0915 \u0915\u093E OTP \u0924\u0941\u0930\u0902\u0924 Email \u092A\u0930 \u092D\u0947\u091C\u093E \u091C\u093E \u0938\u0915\u0947\u0964";
  return {
    ok: false,
    voiceCallBlocked: blockedVoiceRiskOn2Factor,
    smsDltRequired: blockedVoiceRiskOn2Factor,
    smsNotConfigured: !anyProviderConfigured,
    viaVoiceFallback: false,
    reasonCode: blockedVoiceRiskOn2Factor ? "SMS_DLT_PENDING" : (anyProviderConfigured ? "SMS_GATEWAY_ERROR" : "SMS_NOT_CONFIGURED"),
    error: cleanUserMsg
  };
}
__name(sendIndianSmsOtp, "sendIndianSmsOtp");
__name2(sendIndianSmsOtp, "sendIndianSmsOtp");

function __ugBuildBrandedOtpEmailHtml(otp, toEmail) {
  return [
    '<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:18px;overflow:hidden;border:2px solid #38bdf8;">',
    '  <div style="background:linear-gradient(135deg,#1e3a8a,#0284c7);padding:20px;text-align:center;">',
    '    <h2 style="margin:0;color:#ffffff;font-size:20px;">Unlimited Gyan Test</h2>',
    '    <div style="font-size:12px;color:#e0f2fe;margin-top:4px;">Instant Email OTP Verification</div>',
    '  </div>',
    '  <div style="padding:24px;text-align:center;">',
    '    <p style="margin:0 0 12px 0;font-size:14px;color:#cbd5e1;">\u0928\u092E\u0938\u094D\u0924\u0947! \u0906\u092A\u0915\u0947 \u0905\u0915\u093E\u0909\u0902\u091F (' + toEmail + ') \u0915\u093E 6-\u0905\u0902\u0915 \u0915\u093E OTP \u0928\u0940\u091A\u0947 \u0926\u093F\u092F\u093E \u0917\u092F\u093E \u0939\u0948:</p>',
    '    <div style="display:inline-block;padding:14px 28px;border-radius:14px;background:#020617;border:2px solid #fbbf24;font-size:30px;font-weight:900;letter-spacing:8px;color:#fde68a;margin:8px 0;">' + otp + '</div>',
    '    <p style="margin:14px 0 0 0;font-size:12px;color:#94a3b8;">\u092F\u0939 OTP 10 \u092E\u093F\u0928\u091F \u0915\u0947 \u0932\u093F\u090F \u092E\u093E\u0928\u094D\u092F \u0939\u0948\u0964 \u0907\u0938\u0947 \u0915\u093F\u0938\u0940 \u0915\u0947 \u0938\u093E\u0925 \u0938\u093E\u091D\u093E \u0928 \u0915\u0930\u0947\u0902\u0964</p>',
    '  </div>',
    '</div>'
  ].join("\n");
}
__name(__ugBuildBrandedOtpEmailHtml, "__ugBuildBrandedOtpEmailHtml");
__name2(__ugBuildBrandedOtpEmailHtml, "__ugBuildBrandedOtpEmailHtml");

async function sendEmailOtpMessage(env, toEmail, otp) {
  const fromEmail = (await resolveEnvString(env && env.EMAIL_FROM)) ||
    (await resolveEnvString(env && env.OTP_FROM_EMAIL)) ||
    "Unlimited Gyan <unlimitegyantest2.0@gmail.com>";
  const subject = otp + " \u2014 Unlimited Gyan Login OTP";
  const htmlBody = __ugBuildBrandedOtpEmailHtml(otp, toEmail);
  const textBody = "Your Unlimited Gyan Login OTP is: " + otp + " (Valid for 10 minutes).";

  // Provider 1: 100% FREE Google Apps Script Gmail Relay (Works directly from your Gmail!)
  const gasUrl = await resolveEnvString(env && env.GMAIL_OTP_WEBHOOK_URL);
  if (gasUrl && gasUrl.trim()) {
    const relaySecret = (await resolveEnvString(env && env.OTP_SIGNING_SECRET)) || "ug-otp-relay";
    const rGas = await fetch(gasUrl.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: relaySecret.trim(),
        to: toEmail,
        subject,
        otp,
        html: htmlBody,
        text: textBody
      })
    });
    if (rGas.ok) return { ok: true, provider: "Gmail-Relay" };
    return { ok: false, error: "Email OTP \u092D\u0947\u091C\u0928\u0947 \u092E\u0947\u0902 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0924\u094D\u0930\u0941\u091F\u093F \u2014 \u0915\u0943\u092A\u092F\u093E \u0926\u094B\u092C\u093E\u0930\u093E \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964" };
  }

  // Provider 2: Resend (3,000 Free Emails/Month)
  const resendKey = await resolveEnvString(env && env.RESEND_API_KEY);
  if (resendKey && resendKey.trim()) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromEmail.trim(), to: [toEmail], subject, html: htmlBody })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && j.id) return { ok: true, provider: "Resend" };
    return { ok: false, error: "Email OTP \u092D\u0947\u091C\u0928\u0947 \u092E\u0947\u0902 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0924\u094D\u0930\u0941\u091F\u093F \u2014 \u0915\u0943\u092A\u092F\u093E \u0926\u094B\u092C\u093E\u0930\u093E \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964" };
  }

  // Provider 3: Brevo (300 Free Emails/Day)
  const brevoKey = await resolveEnvString(env && env.BREVO_API_KEY);
  if (brevoKey && brevoKey.trim()) {
    const senderAddr = fromEmail.indexOf("<") !== -1
      ? fromEmail.slice(fromEmail.indexOf("<") + 1, fromEmail.indexOf(">")).trim()
      : fromEmail.trim();
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { name: "Unlimited Gyan Test", email: senderAddr },
        to: [{ email: toEmail }],
        subject,
        htmlContent: htmlBody
      })
    });
    if (r.ok) return { ok: true, provider: "Brevo" };
    return { ok: false, error: "Email OTP \u092D\u0947\u091C\u0928\u0947 \u092E\u0947\u0902 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0924\u094D\u0930\u0941\u091F\u093F \u2014 \u0915\u0943\u092A\u092F\u093E \u0926\u094B\u092C\u093E\u0930\u093E \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964" };
  }

  return {
    ok: false,
    emailOtpNotConfigured: true,
    error: "OTP \u0938\u0947\u0935\u093E \u0905\u092D\u0940 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0930\u0942\u092A \u0938\u0947 \u0905\u0928\u0941\u092A\u0932\u092C\u094D\u0927 \u0939\u0948\u0964"
  };
}
__name(sendEmailOtpMessage, "sendEmailOtpMessage");
__name2(sendEmailOtpMessage, "sendEmailOtpMessage");

async function handleAuthSendOtp(env, reqBody, clientIp, corsHeaders) {
  const rawPhone = String(reqBody && (reqBody.phone || reqBody.fullPhone || reqBody.target) || "").replace(/\D+/g, "");
  const phone10 = rawPhone.length === 12 && rawPhone.startsWith("91") ? rawPhone.slice(2) : rawPhone.slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone10)) {
    return jsonResp({ ok: false, error: "\u0915\u0943\u092A\u092F\u093E \u0938\u0939\u0940 10-\u0905\u0902\u0915 \u0915\u093E \u092D\u093E\u0930\u0924\u0940\u092F Mobile Number \u0926\u0930\u094D\u091C \u0915\u0930\u0947\u0902\u0964" }, 400, corsHeaders);
  }
  const purpose = String(reqBody && reqBody.purpose || "login").trim().toLowerCase();
  const isVerifyOnly = purpose === "verify_mobile" || purpose === "signup" || purpose === "update_phone";
  const requesterUid = String(reqBody && reqBody.uid || "").trim();
  const backupEmailInput = String(reqBody && (reqBody.backupEmail || reqBody.email) || "").trim().toLowerCase();

  const rl = checkOtpSendRateLimit(clientIp, (isVerifyOnly ? "vfy_" : "ph_") + phone10);
  if (!rl.allowed) {
    return jsonResp({ ok: false, error: "\u092C\u0939\u0941\u0924 \u0905\u0927\u093F\u0915 OTP \u0905\u0928\u0941\u0930\u094B\u0927 \u2014 \u0915\u0943\u092A\u092F\u093E " + rl.retryAfterSec + " \u0938\u0947\u0915\u0902\u0921 \u092C\u093E\u0926 \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964" }, 429, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  const dirDoc = await fetchPublicDirectoryDoc(env, PHONE_DIR_COL, phone10).catch(() => null);

  // MODE A: New Student Sign-Up OR Settings Profile Mobile Change Verification (STRICT SMS ONLY — ZERO VOICE CALL + SMART EMAIL BACKUP)
  if (isVerifyOnly) {
    if (dirDoc && dirDoc.uid && (!requesterUid || String(dirDoc.uid) !== requesterUid)) {
      return jsonResp({
        ok: false,
        error: "\u092F\u0939 Mobile Number (" + phone10 + ") \u092A\u0939\u0932\u0947 \u0938\u0947 \u0915\u093F\u0938\u0940 \u0905\u0928\u094D\u092F \u0905\u0915\u093E\u0909\u0902\u091F \u092E\u0947\u0902 \u0930\u091C\u093F\u0938\u094D\u091F\u0930\u094D\u0921 \u0939\u0948 \u2014 \u0915\u0943\u092A\u092F\u093E \u0926\u0942\u0938\u0930\u093E \u0928\u0902\u092C\u0930 \u0926\u0930\u094D\u091C \u0915\u0930\u0947\u0902\u0964"
      }, 409, corsHeaders);
    }
    const otpV = generateSecure6DigitOtp();
    const smsResV = await sendIndianSmsOtp(env, phone10, otpV).catch((e) => ({ ok: false, error: String(e) }));
    let mailResV = { ok: false };
    const hasBackupEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(backupEmailInput);

    // If Text SMS is unavailable (Voice Call hard-blocked), seamlessly deliver OTP to student's Email so Sign-Up never breaks!
    if (!smsResV.ok && hasBackupEmail) {
      mailResV = await sendEmailOtpMessage(env, backupEmailInput, otpV).catch((e) => ({ ok: false, error: String(e) }));
    }

    if (!smsResV.ok && !mailResV.ok) {
      return jsonResp(
        {
          ok: false,
          needBackupEmail: !hasBackupEmail,
          voiceCallBlocked: !!smsResV.voiceCallBlocked,
          error: !hasBackupEmail
            ? "\u0915\u0943\u092A\u092F\u093E \u090A\u092A\u0930 \u0905\u092A\u0928\u0940 \u0938\u0939\u0940 Email ID \u092D\u0940 \u092D\u0930\u0947\u0902 \u0914\u0930 \u0926\u094B\u092C\u093E\u0930\u093E 'SMS OTP' \u092C\u091F\u0928 \u0926\u092C\u093E\u090F\u0901 \u2014 6-\u0905\u0902\u0915 \u0915\u093E OTP \u0924\u0941\u0930\u0902\u0924 \u092D\u0947\u091C\u093E \u091C\u093E\u090F\u0917\u093E\u0964"
            : (mailResV.error || smsResV.error || "OTP \u092D\u0947\u091C\u0928\u0947 \u092E\u0947\u0902 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0924\u094D\u0930\u0941\u091F\u093F \u2014 \u0915\u0943\u092A\u092F\u093E \u0926\u094B\u092C\u093E\u0930\u093E \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964")
        },
        !hasBackupEmail ? 400 : 503,
        corsHeaders
      );
    }

    const expV = Date.now() + 10 * 60 * 1e3;
    const nonceBytesV = new Uint8Array(8);
    crypto.getRandomValues(nonceBytesV);
    const nonceV = bytesToBase64Url(nonceBytesV);
    const hmacSecretV = await getOtpHmacSecret(env, sa);
    const metaB64V = strToBase64Url(JSON.stringify({ k: "vfy", p: purpose, t: phone10, exp: expV, n: nonceV }));
    const sigV = await computeHmacSha256B64Url(hmacSecretV, "vfy|" + phone10 + "|" + otpV + "|" + expV + "|" + nonceV);
    return jsonResp(
      {
        ok: true,
        channel: "mobile",
        purpose,
        provider: smsResV.ok ? smsResV.provider : mailResV.provider,
        deliveryMode: smsResV.ok ? "sms" : "email_backup_only",
        mobileSent: !!smsResV.ok,
        emailBackupSent: !!mailResV.ok,
        maskedEmail: mailResV.ok ? maskEmailSimple(backupEmailInput) : "",
        mobileViaVoiceFallback: false,
        smsSessionId: smsResV.sessionId || "",
        expiresInSec: 600,
        challengeToken: metaB64V + "." + sigV
      },
      200,
      corsHeaders,
      { "Cache-Control": "no-store" }
    );
  }

  // MODE B: Existing Account Mobile OTP Login
  if (!dirDoc || !dirDoc.uid) {
    return jsonResp({ ok: false, error: "\u092F\u0939 Mobile Number (" + phone10 + ") \u0915\u093F\u0938\u0940 \u092A\u094D\u0930\u094B\u092B\u093C\u093E\u0907\u0932 \u0938\u0947 \u0932\u093F\u0902\u0915 \u0928\u0939\u0940\u0902 \u0939\u0948 \u2014 \u0915\u0943\u092A\u092F\u093E \u092A\u0939\u0932\u0947 'Create Profile' \u0938\u0947 \u092A\u094D\u0930\u094B\u092B\u093C\u093E\u0907\u0932 \u092C\u0928\u093E\u090F\u0901\u0964" }, 404, corsHeaders);
  }
  const otp = generateSecure6DigitOtp();
  const linkedEmail = String(dirDoc.email || "").trim().toLowerCase();
  const [smsRes, mailRes] = await Promise.all([
    sendIndianSmsOtp(env, phone10, otp).catch((e) => ({ ok: false, error: String(e) })),
    linkedEmail && linkedEmail.includes("@") ? sendEmailOtpMessage(env, linkedEmail, otp).catch((e) => ({ ok: false, error: String(e) })) : Promise.resolve({ ok: false })
  ]);
  if (!smsRes.ok && !mailRes.ok) {
    return jsonResp(
      { ok: false, error: "OTP \u092D\u0947\u091C\u0928\u0947 \u092E\u0947\u0902 \u0905\u0938\u094D\u0925\u093E\u092F\u0940 \u0938\u092E\u0938\u094D\u092F\u093E \u2014 \u0915\u0943\u092A\u092F\u093E Email OTP \u092F\u093E Google Login \u0915\u093E \u0909\u092A\u092F\u094B\u0917 \u0915\u0930\u0947\u0902\u0964" },
      503,
      corsHeaders
    );
  }
  const exp = Date.now() + 10 * 60 * 1e3;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToBase64Url(nonceBytes);
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const metaB64 = strToBase64Url(JSON.stringify({ k: "mob", t: phone10, exp, n: nonce }));
  const sig = await computeHmacSha256B64Url(hmacSecret, "mob|" + phone10 + "|" + otp + "|" + exp + "|" + nonce);
  return jsonResp(
    {
      ok: true,
      channel: "mobile",
      provider: smsRes.ok ? smsRes.provider : mailRes.provider,
      deliveryMode: smsRes.ok ? "sms" : "email_backup_only",
      mobileSent: !!smsRes.ok,
      mobileViaVoiceFallback: false,
      smsSessionId: smsRes.sessionId || "",
      smsError: smsRes.ok ? "" : "Email OTP \u0938\u0915\u094D\u0930\u093F\u092F",
      emailBackupSent: !!mailRes.ok,
      maskedEmail: mailRes.ok ? maskEmailSimple(linkedEmail) : "",
      expiresInSec: 600,
      challengeToken: metaB64 + "." + sig
    },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}
__name(handleAuthSendOtp, "handleAuthSendOtp");
__name2(handleAuthSendOtp, "handleAuthSendOtp");

async function handleAuthVerifyOtp(env, reqBody, corsHeaders) {
  const rawPhone = String(reqBody && (reqBody.phone || reqBody.fullPhone || reqBody.target) || "").replace(/\D+/g, "");
  const phone10 = rawPhone.length === 12 && rawPhone.startsWith("91") ? rawPhone.slice(2) : rawPhone.slice(-10);
  const otp = String(reqBody && reqBody.otp || "").replace(/\D+/g, "");
  const challengeToken = String(reqBody && reqBody.challengeToken || "").trim();
  const newPassword = String(reqBody && reqBody.newPassword || "").trim();
  if (!/^[6-9]\d{9}$/.test(phone10) || otp.length !== 6 || challengeToken.indexOf(".") === -1) {
    return jsonResp({ ok: false, error: "\u0905\u092E\u093E\u0928\u094D\u092F Mobile Number \u092F\u093E 6-Digit OTP\u0964" }, 400, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  const parts = challengeToken.split(".");
  let meta;
  try {
    meta = decodeJwtJson(parts[0]);
  } catch (e) {
    return jsonResp({ ok: false, error: "\u0905\u092E\u093E\u0928\u094D\u092F OTP \u091F\u094B\u0915\u0928 \u2014 \u0928\u092F\u093E OTP \u092E\u0901\u0917\u0935\u093E\u090F\u0901\u0964" }, 400, corsHeaders);
  }
  if (!meta || (meta.k !== "mob" && meta.k !== "vfy") || meta.t !== phone10 || Date.now() > Number(meta.exp || 0)) {
    return jsonResp({ ok: false, error: "OTP \u0915\u0940 \u0938\u092E\u092F-\u0938\u0940\u092E\u093E (10 \u092E\u093F\u0928\u091F) \u0938\u092E\u093E\u092A\u094D\u0924 \u0939\u094B \u0917\u0908 \u2014 \u0928\u092F\u093E OTP \u092E\u0901\u0917\u0935\u093E\u090F\u0901\u0964" }, 400, corsHeaders);
  }
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const expectedSig = await computeHmacSha256B64Url(hmacSecret, meta.k + "|" + phone10 + "|" + otp + "|" + meta.exp + "|" + meta.n);
  if (!timingSafeEqualStr(expectedSig, parts[1])) {
    return jsonResp({ ok: false, error: "\u0917\u0932\u0924 6-Digit SMS OTP \u2014 \u0915\u0943\u092A\u092F\u093E OTP \u0926\u094B\u092C\u093E\u0930\u093E \u091C\u093E\u0901\u091A\u0947\u0902\u0964" }, 401, corsHeaders);
  }

  // MODE A: Create Profile / Settings Mobile Update Verification Complete
  if (meta.k === "vfy") {
    return jsonResp(
      { ok: true, verified: true, channel: "mobile", purpose: meta.p || "verify_mobile", phone: phone10 },
      200,
      corsHeaders,
      { "Cache-Control": "no-store" }
    );
  }

  // MODE B: Existing Account Login Verification
  const dirDoc = await fetchPublicDirectoryDoc(env, PHONE_DIR_COL, phone10).catch(() => null);
  if (!dirDoc || !dirDoc.uid) {
    return jsonResp({ ok: false, error: "\u092F\u0939 Mobile Number \u0915\u093F\u0938\u0940 \u092A\u094D\u0930\u094B\u092B\u093C\u093E\u0907\u0932 \u0938\u0947 \u0932\u093F\u0902\u0915 \u0928\u0939\u0940\u0902 \u092E\u093F\u0932\u093E\u0964" }, 404, corsHeaders);
  }
  if (!sa) {
    return jsonResp({
      ok: true,
      verified: true,
      channel: "mobile",
      uid: String(dirDoc.uid),
      email: String(dirDoc.email || ""),
      customToken: "",
      note: "FIREBASE_SERVICE_ACCOUNT_JSON Secret \u091C\u094B\u0921\u093C\u0928\u0947 \u092A\u0930 1-\u0915\u094D\u0932\u093F\u0915 \u0911\u091F\u094B-\u0932\u0949\u0917\u093F\u0928 \u091A\u093E\u0932\u0942 \u0939\u094B \u091C\u093E\u090F\u0917\u093E\u0964"
    }, 200, corsHeaders, { "Cache-Control": "no-store" });
  }
  let passwordUpdated = false;
  if (newPassword.length >= 6) {
    passwordUpdated = await updateFirebaseUserPasswordAdmin(env, sa, String(dirDoc.uid), newPassword);
  }
  const claims = { phone: phone10 };
  if (dirDoc.email) claims.email = String(dirDoc.email).toLowerCase();
  const customToken = await createFirebaseCustomToken(sa, String(dirDoc.uid), claims);
  return jsonResp(
    { ok: true, verified: true, channel: "mobile", uid: String(dirDoc.uid), email: String(dirDoc.email || ""), passwordUpdated, customToken },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}
__name(handleAuthVerifyOtp, "handleAuthVerifyOtp");
__name2(handleAuthVerifyOtp, "handleAuthVerifyOtp");

async function handleAuthSendEmailOtp(env, reqBody, clientIp, corsHeaders) {
  const email = String(reqBody && (reqBody.email || reqBody.target) || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return jsonResp({ ok: false, error: "\u0915\u0943\u092A\u092F\u093E \u0938\u0939\u0940 Email ID \u0926\u0930\u094D\u091C \u0915\u0930\u0947\u0902\u0964" }, 400, corsHeaders);
  }
  const purpose = String(reqBody && reqBody.purpose || "login").trim().toLowerCase();
  const isVerifyOnly = purpose === "signup" || purpose === "verify_email";
  const rl = checkOtpSendRateLimit(clientIp, (isVerifyOnly ? "emv_" : "em_") + email);
  if (!rl.allowed) {
    return jsonResp({ ok: false, error: "\u092C\u0939\u0941\u0924 \u0905\u0927\u093F\u0915 OTP \u0905\u0928\u0941\u0930\u094B\u0927 \u2014 \u0915\u0943\u092A\u092F\u093E " + rl.retryAfterSec + " \u0938\u0947\u0915\u0902\u0921 \u092C\u093E\u0926 \u092A\u094D\u0930\u092F\u093E\u0938 \u0915\u0930\u0947\u0902\u0964" }, 429, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  const otp = generateSecure6DigitOtp();
  const mailRes = await sendEmailOtpMessage(env, email, otp);
  if (!mailRes.ok) {
    return jsonResp(
      { ok: false, emailOtpNotConfigured: !!mailRes.emailOtpNotConfigured, error: mailRes.error },
      mailRes.emailOtpNotConfigured ? 503 : 502,
      corsHeaders
    );
  }
  const exp = Date.now() + 10 * 60 * 1e3;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToBase64Url(nonceBytes);
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const tokenKind = isVerifyOnly ? "em_vfy" : "em";
  const metaB64 = strToBase64Url(JSON.stringify({ k: tokenKind, p: purpose, t: email, exp, n: nonce }));
  const sig = await computeHmacSha256B64Url(hmacSecret, tokenKind + "|" + email + "|" + otp + "|" + exp + "|" + nonce);
  return jsonResp(
    { ok: true, channel: "email", purpose, provider: mailRes.provider, expiresInSec: 600, challengeToken: metaB64 + "." + sig },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}
__name(handleAuthSendEmailOtp, "handleAuthSendEmailOtp");
__name2(handleAuthSendEmailOtp, "handleAuthSendEmailOtp");

async function handleAuthVerifyEmailOtp(env, reqBody, corsHeaders) {
  const email = String(reqBody && (reqBody.email || reqBody.target) || "").trim().toLowerCase();
  const otp = String(reqBody && reqBody.otp || "").replace(/\D+/g, "");
  const challengeToken = String(reqBody && reqBody.challengeToken || "").trim();
  const newPassword = String(reqBody && reqBody.newPassword || "").trim();
  const reqVerifyOnly = reqBody && (reqBody.verifyOnly === true || String(reqBody.purpose || "").toLowerCase() === "signup" || String(reqBody.purpose || "").toLowerCase() === "verify_email");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || otp.length !== 6 || challengeToken.indexOf(".") === -1) {
    return jsonResp({ ok: false, error: "\u0905\u092E\u093E\u0928\u094D\u092F Email ID \u092F\u093E 6-Digit OTP\u0964" }, 400, corsHeaders);
  }
  const sa = await loadFirebaseServiceAccount(env);
  const parts = challengeToken.split(".");
  let meta;
  try {
    meta = decodeJwtJson(parts[0]);
  } catch (e) {
    return jsonResp({ ok: false, error: "\u0905\u092E\u093E\u0928\u094D\u092F OTP \u091F\u094B\u0915\u0928 \u2014 \u0928\u092F\u093E OTP \u092E\u0901\u0917\u0935\u093E\u090F\u0901\u0964" }, 400, corsHeaders);
  }
  if (!meta || (meta.k !== "em" && meta.k !== "em_vfy") || meta.t !== email || Date.now() > Number(meta.exp || 0)) {
    return jsonResp({ ok: false, error: "OTP \u0915\u0940 \u0938\u092E\u092F-\u0938\u0940\u092E\u093E (10 \u092E\u093F\u0928\u091F) \u0938\u092E\u093E\u092A\u094D\u0924 \u0939\u094B \u0917\u0908 \u2014 \u0928\u092F\u093E OTP \u092E\u0901\u0917\u0935\u093E\u090F\u0901\u0964" }, 400, corsHeaders);
  }
  const hmacSecret = await getOtpHmacSecret(env, sa);
  const expectedSig = await computeHmacSha256B64Url(hmacSecret, meta.k + "|" + email + "|" + otp + "|" + meta.exp + "|" + meta.n);
  if (!timingSafeEqualStr(expectedSig, parts[1])) {
    return jsonResp({ ok: false, error: "\u0917\u0932\u0924 6-Digit OTP \u2014 \u0915\u0943\u092A\u092F\u093E \u0905\u092A\u0928\u093E \u0908\u092E\u0947\u0932 \u0926\u094B\u092C\u093E\u0930\u093E \u091C\u093E\u0901\u091A\u0947\u0902\u0964" }, 401, corsHeaders);
  }
  // New Student Sign-Up Email Verification Complete (no existing Firebase user required)
  if (meta.k === "em_vfy" || reqVerifyOnly) {
    return jsonResp(
      { ok: true, verified: true, channel: "email", purpose: meta.p || "signup", email },
      200,
      corsHeaders,
      { "Cache-Control": "no-store" }
    );
  }
  if (!sa) {
    return jsonResp({
      ok: true,
      verified: true,
      channel: "email",
      email,
      customToken: "",
      note: "FIREBASE_SERVICE_ACCOUNT_JSON Secret \u091C\u094B\u0921\u093C\u0928\u0947 \u092A\u0930 1-\u0915\u094D\u0932\u093F\u0915 \u0911\u091F\u094B-\u0932\u0949\u0917\u093F\u0928 \u091A\u093E\u0932\u0942 \u0939\u094B \u091C\u093E\u090F\u0917\u093E\u0964"
    }, 200, corsHeaders, { "Cache-Control": "no-store" });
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
    return jsonResp({ ok: false, error: "\u0907\u0938 Email ID (" + email + ") \u0938\u0947 \u0915\u094B\u0908 Student Profile \u0928\u0939\u0940\u0902 \u092E\u093F\u0932\u0940 \u2014 \u0915\u0943\u092A\u092F\u093E \u092A\u0939\u0932\u0947 'Create Profile' \u092C\u0928\u093E\u090F\u0901\u0964" }, 404, corsHeaders);
  }
  let passwordUpdated = false;
  if (newPassword.length >= 6) {
    passwordUpdated = await updateFirebaseUserPasswordAdmin(env, sa, uid, newPassword);
  }
  const customToken = await createFirebaseCustomToken(sa, uid, { email });
  return jsonResp(
    { ok: true, verified: true, channel: "email", uid, email, passwordUpdated, customToken },
    200,
    corsHeaders,
    { "Cache-Control": "no-store" }
  );
}
__name(handleAuthVerifyEmailOtp, "handleAuthVerifyEmailOtp");
__name2(handleAuthVerifyEmailOtp, "handleAuthVerifyEmailOtp");

function decodeFsVal(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return v.arrayValue && Array.isArray(v.arrayValue.values) ? v.arrayValue.values.map(decodeFsVal) : [];
  if ("mapValue" in v) {
    const f = v.mapValue && v.mapValue.fields ? v.mapValue.fields : {};
    const out = {};
    Object.keys(f).forEach((k) => {
      out[k] = decodeFsVal(f[k]);
    });
    return out;
  }
  return null;
}
__name(decodeFsVal, "decodeFsVal");
__name2(decodeFsVal, "decodeFsVal");

function decodeFsDoc(json) {
  if (!json || !json.fields) return null;
  const out = {};
  Object.keys(json.fields).forEach((k) => {
    out[k] = decodeFsVal(json.fields[k]);
  });
  return out;
}
__name(decodeFsDoc, "decodeFsDoc");
__name2(decodeFsDoc, "decodeFsDoc");

async function fetchBundleDocDirectNoCache(env, docId, optionalQueryKey) {
  const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const fbKey = String(optionalQueryKey || await resolveEnvString(env && env.FIREBASE_API_KEY) || "").trim();
  const fsUrl = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/databases/(default)/documents/" + ALLOWED_PUBLIC_PREFIX + BUNDLE_COL + "/" + encodeURIComponent(docId) + (fbKey ? "?key=" + encodeURIComponent(fbKey) : "");
  const resp = await fetch(fsUrl, {
    method: "GET",
    headers: { "Cache-Control": "no-cache" },
    cf: { cacheTtl: 0, cacheEverything: false }
  });
  if (resp.status === 404) return { ok: false, status: 404, data: null };
  if (!resp.ok) {
    let errTxt = "";
    try {
      errTxt = (await resp.text()).slice(0, 220);
    } catch (e) {
    }
    return { ok: false, status: resp.status, data: null, error: errTxt || "HTTP " + resp.status };
  }
  return { ok: true, status: 200, data: decodeFsDoc(await resp.json()) };
}
__name(fetchBundleDocDirectNoCache, "fetchBundleDocDirectNoCache");
__name2(fetchBundleDocDirectNoCache, "fetchBundleDocDirectNoCache");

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
        ok: false,
        step: "manifest_fetch",
        tier: activeTier,
        workerVersion: WORKER_VERSION,
        shieldVersion: 0,
        error: targetDocId + " Firestore \u092E\u0947\u0902 \u0928\u0939\u0940\u0902 \u092E\u093F\u0932\u093E",
        elapsedMs: Date.now() - t0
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
            ok: false,
            step: "missing_chunk",
            tier: activeTier,
            workerVersion: WORKER_VERSION,
            shieldVersion,
            isChunked,
            chunkPrefix,
            chunkCount,
            missingChunkIndex: i,
            error: "Shield Chunk '" + chunkPrefix + i + "' \u0917\u093E\u092F\u092C \u0939\u0948",
            elapsedMs: Date.now() - t0
          };
        }
        chunkVersions.push(Number(cr.data.shieldVersion || cr.data.version || 0));
        chunkSizes.push(cr.data.data.length);
        parts.push(cr.data.data);
      }
      if (chunkVersions.some((v) => v > 0 && v !== shieldVersion)) {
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
          error: "\u0905\u0927\u0942\u0930\u093E Sync \u092E\u093F\u0932\u093E! Manifest v" + shieldVersion + " vs Chunks [" + chunkVersions.join(", ") + "] \u2014 Cloud Uploader \u0938\u0947 'Shield Auto-Sync \u0915\u0930\u0947\u0902' \u0926\u092C\u093E\u090F\u0901\u0964",
          elapsedMs: Date.now() - t0
        };
      }
      let parsedObj = null;
      try {
        parsedObj = JSON.parse(parts.join(""));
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
          error: "Shield JSON Parse \u0924\u094D\u0930\u0941\u091F\u093F",
          elapsedMs: Date.now() - t0
        };
      }
      cssText = String(parsedObj && parsedObj.cssText || "");
      jsCode = String(parsedObj && parsedObj.jsCode || "");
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
        error: "Shield jsCode \u0916\u093E\u0932\u0940 \u092E\u093F\u0932\u093E\u0964",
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
      verdict: activeTier === "student" ? "STUDENT LITE 100% HEALTHY (v" + shieldVersion + ")" : "SHIELD 100% HEALTHY (v" + shieldVersion + ")"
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
__name(loadVerifiedShieldBundle, "loadVerifiedShieldBundle");
__name2(loadVerifiedShieldBundle, "loadVerifiedShieldBundle");

function buildHtmlAutoRescueSnippet() {
  return [
    '<script id="ug-worker-shield-rescue">',
    "(function(){",
    '  "use strict";',
    "  if (window.__UG_WORKER_RESCUE_ARMED__) return;",
    "  window.__UG_WORKER_RESCUE_ARMED__ = true;",
    "  function detectRescueTier() {",
    "    try {",
    "      var sp = new URLSearchParams(window.location.search);",
    '      if (sp.get("tier") === "full") return "full";',
    '      if (sp.get("tier") === "student") return "student";',
    '      var role = String(localStorage.getItem("ug_user_role_cache_v1") || "").toLowerCase();',
    '      if (role === "master" || role === "admin") return "full";',
    '      var mEmail = String(window.__UG_MAIN_MASTER_EMAIL__ || "unlimitegyantest2.0@gmail.com").toLowerCase();',
    "      for (var i = 0; i < localStorage.length; i++) {",
    '        var k = localStorage.key(i) || "";',
    '        if (k.indexOf("firebase:authUser:") === 0 || k.indexOf("ug_device_autologin_v1_") === 0) {',
    '          var v = String(localStorage.getItem(k) || "").toLowerCase();',
    '          if (mEmail && v.indexOf(mEmail) !== -1) return "full";',
    "        }",
    "      }",
    "    } catch (e) {}",
    '    return "student";',
    "  }",
    "  async function attemptAtomicShieldRescue() {",
    '    if (window.__UG_CLOUD_SHIELD_EXECUTED__ && document.getElementById("ug-permanent-main-lock-shield")) return;',
    "    try {",
    "      var tier = detectRescueTier();",
    '      var resp = await fetch("/shield-bundle?tier=" + tier + "&t=" + Date.now(), { cache: "no-store" });',
    "      if (!resp.ok) return;",
    "      var data = await resp.json();",
    "      if (!data || !data.ok || !data.jsCode) return;",
    '      if (window.__UG_CLOUD_SHIELD_EXECUTED__ && document.getElementById("ug-permanent-main-lock-shield")) return;',
    "      try { new Function(data.jsCode); } catch (synErr) { return; }",
    '      if (data.cssText && !document.getElementById("ug-permanent-main-lock-css")) {',
    '        var stEl = document.createElement("style"); stEl.id = "ug-permanent-main-lock-css"; stEl.textContent = data.cssText;',
    "        (document.head || document.documentElement).appendChild(stEl);",
    "      }",
    '      if (!document.getElementById("ug-permanent-main-lock-shield")) {',
    '        var scEl = document.createElement("script"); scEl.id = "ug-permanent-main-lock-shield";',
    '        scEl.textContent = data.jsCode + "\\n//# sourceURL=ug_atomic_rescue_" + tier + "_v" + (data.shieldVersion || 1) + ".js";',
    "        (document.head || document.documentElement).appendChild(scEl);",
    "      }",
    "      window.__UG_CLOUD_SHIELD_MOUNTED__ = true; window.__UG_CLOUD_SHIELD_VERSION__ = data.shieldVersion || 1; window.__UG_SHIELD_TIER__ = data.tier || tier;",
    "    } catch (e) {}",
    "  }",
    "  setTimeout(attemptAtomicShieldRescue, 2200);",
    "  setTimeout(attemptAtomicShieldRescue, 4800);",
    "})();",
    "<\/script>"
  ].join("\n");
}
__name(buildHtmlAutoRescueSnippet, "buildHtmlAutoRescueSnippet");
__name2(buildHtmlAutoRescueSnippet, "buildHtmlAutoRescueSnippet");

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
  nextHeaders.delete("Link");
  nextHeaders.set("X-UG-Worker-Version", WORKER_VERSION);
  return new Response(outHtml, { status: assetResp.status, headers: nextHeaders });
}
__name(serveAssetsWithShieldRescue, "serveAssetsWithShieldRescue");
__name2(serveAssetsWithShieldRescue, "serveAssetsWithShieldRescue");

function baseSpeedScore(id) {
  const s = String(id || "").toLowerCase();
  if (s === "gemini-3.5-flash-lite") return 100;
  if (s === "gemini-3.1-flash-lite") return 92;
  if (s === "gemini-3.8-flash") return 84;
  if (s === "gemini-3.6-flash") return 80;
  if (s === "gemini-4-hydrogen") return 76;
  return 0;
}
__name(baseSpeedScore, "baseSpeedScore");
__name2(baseSpeedScore, "baseSpeedScore");

function recordModelSpeed(modelId, ms) {
  if (!modelId || !isFinite(ms) || ms <= 0) return;
  const prev = modelSpeedMap.get(modelId);
  modelSpeedMap.set(modelId, prev ? Math.round(prev * 0.65 + ms * 0.35) : Math.round(ms));
}
__name(recordModelSpeed, "recordModelSpeed");
__name2(recordModelSpeed, "recordModelSpeed");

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
__name(buildFastestModelsOrder, "buildFastestModelsOrder");
__name2(buildFastestModelsOrder, "buildFastestModelsOrder");

function pickKeyOrderWithPin(keyPool, pinnedIdx) {
  const total = keyPool.length;
  const now = Date.now();
  let start = 0;
  if (pinnedIdx !== null && pinnedIdx !== void 0 && isFinite(pinnedIdx) && pinnedIdx >= 0) {
    start = Math.floor(pinnedIdx) % total;
  } else {
    start = keyRrCursor % total;
    keyRrCursor = (keyRrCursor + 1) % (total * 1e3);
  }
  const ready = [], cooling = [], dead403 = [], stride = total === 20 ? 7 : 1, used = /* @__PURE__ */ new Set();
  for (let i = 0; i < total; i++) {
    let idx = (start + i * stride) % total;
    if (used.has(idx)) {
      for (let f = 0; f < total; f++) {
        if (!used.has(f)) {
          idx = f;
          break;
        }
      }
    }
    used.add(idx);
    if ((keyDead403Map.get(idx) || 0) > now) dead403.push(idx);
    else if ((keyCooldownMap.get(idx) || 0) > now) cooling.push(idx);
    else ready.push(idx);
  }
  return ready.concat(cooling).concat(dead403);
}
__name(pickKeyOrderWithPin, "pickKeyOrderWithPin");
__name2(pickKeyOrderWithPin, "pickKeyOrderWithPin");

function base64UrlToBytes(str) {
  const b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - b64.length % 4) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
__name(base64UrlToBytes, "base64UrlToBytes");
__name2(base64UrlToBytes, "base64UrlToBytes");

function decodeJwtJson(part) {
  return JSON.parse(new TextDecoder("utf-8").decode(base64UrlToBytes(part)));
}
__name(decodeJwtJson, "decodeJwtJson");
__name2(decodeJwtJson, "decodeJwtJson");

async function fetchGoogleAuthJwks(forceRefresh) {
  const now = Date.now();
  if (!forceRefresh && googleJwksCache.keys.length > 0 && now - googleJwksCache.fetchedAt < 36e5) {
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
__name(fetchGoogleAuthJwks, "fetchGoogleAuthJwks");
__name2(fetchGoogleAuthJwks, "fetchGoogleAuthJwks");

async function verifyGoogleFirebaseIdToken(token, projectId) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return { ok: false, reason: "Invalid JWT" };
  let header, payload;
  try {
    header = decodeJwtJson(parts[0]);
    payload = decodeJwtJson(parts[1]);
  } catch (e) {
    return { ok: false, reason: "Malformed JWT" };
  }
  if (!header || header.alg !== "RS256" || !header.kid) return { ok: false, reason: "RS256 required" };
  const nowSec = Math.floor(Date.now() / 1e3);
  if (!payload || payload.aud !== projectId || payload.iss !== "https://securetoken.google.com/" + projectId) {
    return { ok: false, reason: "Project mismatch" };
  }
  if (Number(payload.exp || 0) <= nowSec) return { ok: false, reason: "Token expired" };
  let keys = await fetchGoogleAuthJwks(false);
  let jwk = keys.find((k) => k && k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleAuthJwks(true);
    jwk = keys.find((k) => k && k.kid === header.kid);
  }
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
__name(verifyGoogleFirebaseIdToken, "verifyGoogleFirebaseIdToken");
__name2(verifyGoogleFirebaseIdToken, "verifyGoogleFirebaseIdToken");

function checkEdgeRateLimit(ip, limitPerMin) {
  const now = Date.now();
  if (ipRateMap.size > 5e3) {
    for (const [k, v] of ipRateMap.entries()) if (v.resetAt <= now) ipRateMap.delete(k);
  }
  const cur = ipRateMap.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipRateMap.set(ip, { count: 1, resetAt: now + 6e4 });
    return { allowed: true };
  }
  cur.count++;
  if (cur.count > limitPerMin) {
    return { allowed: false, retryAfterSec: Math.max(5, Math.ceil((cur.resetAt - now) / 1e3)) };
  }
  return { allowed: true };
}
__name(checkEdgeRateLimit, "checkEdgeRateLimit");
__name2(checkEdgeRateLimit, "checkEdgeRateLimit");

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
  const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const isShieldDoc = /shield/i.test(docPath);
  const isVolatile = /(?:manifest|registry|bundle|lock)$/i.test(docPath);
  const bypass = isShieldDoc || url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const qs = new URLSearchParams(url.searchParams);
  qs.delete("fresh");
  qs.delete("nocache");
  const fbKey = await resolveEnvString(env && env.FIREBASE_API_KEY);
  if (!qs.get("key") && fbKey) qs.set("key", fbKey.trim());
  const fsUrl = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/databases/(default)/documents/" + docPath + (qs.toString() ? "?" + qs.toString() : "");
  const edgeTtl = isShieldDoc ? 0 : isVolatile ? 15 : 3600;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request("https://ug-edge-cache.internal/fs-v72/" + projectId + "/" + docPath, { method: "GET" });
  if (!bypass && edgeTtl > 0 && cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const h = new Headers(hit.headers);
        Object.keys(corsHeaders).forEach((k) => h.set(k, corsHeaders[k]));
        h.set("X-UG-Edge-Cache", "HIT");
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    } catch (e) {
    }
  }
  const upstream = await fetch(fsUrl, { method: "GET", cf: isShieldDoc ? { cacheTtl: 0, cacheEverything: false } : void 0 });
  if (!upstream.ok) return jsonResp({ error: "Firestore upstream error", status: upstream.status }, upstream.status, corsHeaders);
  const bodyText = await upstream.text();
  const response = new Response(bodyText, {
    status: 200,
    headers: Object.assign({}, corsHeaders, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": isShieldDoc ? "no-store, max-age=0" : "public, max-age=" + edgeTtl + ", s-maxage=" + edgeTtl + ", stale-while-revalidate=120",
      "X-UG-Edge-Cache": isShieldDoc ? "BYPASS-SHIELD" : "MISS"
    })
  });
  if (!bypass && edgeTtl > 0 && cache && ctx && typeof ctx.waitUntil === "function") {
    try {
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    } catch (e) {
    }
  }
  return response;
}
__name(handleEdgeFirestore, "handleEdgeFirestore");
__name2(handleEdgeFirestore, "handleEdgeFirestore");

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
  else if (reqBody && Array.isArray(reqBody.contents)) {
    payload = Object.assign({}, reqBody);
    delete payload.model;
    delete payload.apiKey;
  } else if (reqBody && typeof reqBody.prompt === "string") payload = { contents: [{ role: "user", parts: [{ text: reqBody.prompt }] }] };
  else {
    payload = Object.assign({}, reqBody || {});
    delete payload.model;
    delete payload.apiKey;
  }
  if (payload && Array.isArray(payload.contents)) {
    payload = Object.assign({}, payload, {
      contents: payload.contents.map((c) => c && !c.role ? Object.assign({ role: "user" }, c) : c)
    });
  }
  return { isStream, requestedModel, payload };
}
__name(normalizeGeminiRequest, "normalizeGeminiRequest");
__name2(normalizeGeminiRequest, "normalizeGeminiRequest");

function buildFastPayloadForModel(basePayload, modelId, tokenCap) {
  const genCfg = Object.assign({}, basePayload && basePayload.generationConfig || {});
  if (tokenCap > 0) genCfg.maxOutputTokens = Math.min(Number(genCfg.maxOutputTokens || tokenCap), tokenCap);
  if (/^gemini-2\.5/i.test(modelId)) genCfg.thinkingConfig = { thinkingBudget: 0 };
  else if (/^gemini-3/i.test(modelId)) genCfg.thinkingConfig = { thinkingLevel: "MINIMAL", includeThoughts: false };
  else if (/^gemini-4-hydrogen/i.test(modelId)) genCfg.thinkingConfig = { thinkingLevel: "LOW", includeThoughts: false };
  else delete genCfg.thinkingConfig;
  return Object.assign({}, basePayload, { generationConfig: genCfg });
}
__name(buildFastPayloadForModel, "buildFastPayloadForModel");
__name2(buildFastPayloadForModel, "buildFastPayloadForModel");

function stripThinkingConfig(payload) {
  const genCfg = Object.assign({}, payload && payload.generationConfig || {});
  delete genCfg.thinkingConfig;
  return Object.assign({}, payload, { generationConfig: genCfg });
}
__name(stripThinkingConfig, "stripThinkingConfig");
__name2(stripThinkingConfig, "stripThinkingConfig");

async function fetchGeminiWithVertexSmart(apiKey, keySlot, modelId, sendPayload, actionSuffix, signal) {
  const hdrs = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
  const glUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}${actionSuffix}`;
  const vxUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelId)}${actionSuffix}`;
  const tryVertexFirst = apiKey.startsWith("AQ.") && keyPreferVertexSet.has(keySlot);
  let urlA = tryVertexFirst ? vxUrl : glUrl;
  let gResp = await fetch(urlA, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });
  if (gResp.status === 400 && sendPayload.generationConfig && sendPayload.generationConfig.thinkingConfig) {
    try {
      await gResp.text();
    } catch (e) {
    }
    sendPayload = stripThinkingConfig(sendPayload);
    gResp = await fetch(urlA, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });
  }
  if (!tryVertexFirst && (gResp.status === 401 || gResp.status === 403) && apiKey.startsWith("AQ.")) {
    try {
      await gResp.text();
    } catch (e) {
    }
    gResp = await fetch(vxUrl, { method: "POST", headers: hdrs, body: JSON.stringify(sendPayload), signal });
    if (gResp.ok) keyPreferVertexSet.add(keySlot);
  }
  return gResp;
}
__name(fetchGeminiWithVertexSmart, "fetchGeminiWithVertexSmart");
__name2(fetchGeminiWithVertexSmart, "fetchGeminiWithVertexSmart");

async function callGeminiPinned20Key(keyPool, requestedModel, basePayload, pinnedKeyIdx, opts) {
  opts = opts || {};
  const tStart = Date.now();
  const tokenCap = opts.tokenCap || 2048;
  const firstTimeoutMs = opts.firstTimeoutMs || 14e3;
  const retryTimeoutMs = opts.retryTimeoutMs || 22e3;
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
    const tm = setTimeout(() => {
      try {
        ctrl.abort();
      } catch (e) {
      }
    }, attempt === 0 ? firstTimeoutMs : retryTimeoutMs);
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
          modelId,
          keySlot,
          totalKeys: keyPool.length,
          attempts: attempt + 1,
          latencyMs: Date.now() - tStart,
          ttfbMs: dt
        };
      }
      lastStatus = gResp.status;
      try {
        lastErrText = await gResp.text();
      } catch (e) {
        lastErrText = "";
      }
      clearTimeout(tm);
      if (lastStatus === 401 || lastStatus === 403) {
        keyDead403Map.set(keySlot, Date.now() + 6 * 3600 * 1e3);
        keyIdx++;
        continue;
      }
      if (lastStatus === 404) {
        disabledModelMap.set(modelId, Date.now() + 36e5);
        modelIdx++;
        continue;
      }
      if (lastStatus === 429) {
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        keyCooldownMap.set(keySlot, Date.now() + (ra > 0 ? Math.min(30, ra) : 14) * 1e3);
        keyIdx++;
        sameModel429s++;
        if (sameModel429s >= 2) {
          modelIdx++;
          sameModel429s = 0;
        }
        continue;
      }
      if (lastStatus >= 500) {
        modelCooldownMap.set(modelId, Date.now() + 15e3);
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
__name(callGeminiPinned20Key, "callGeminiPinned20Key");
__name2(callGeminiPinned20Key, "callGeminiPinned20Key");

async function callGeminiUltraRace(keyPool, requestedModel, basePayload, isStream, pinnedKeyIdx) {
  const tStart = Date.now();
  const rankedModels = buildFastestModelsOrder(requestedModel, true);
  const orderedKeys = pickKeyOrderWithPin(keyPool, pinnedKeyIdx);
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
      delayMs: i < 2 ? 0 : i === 2 ? 1200 : i === 3 ? 2800 : 4800,
      started: false
    });
  }
  return await new Promise((resolve) => {
    let settled = false, finishedCount = 0, lastStatus = 503, lastErrText = "", lastModelTried = racerSpecs[0].modelId;
    const controllers = [], timers = [];
    function cleanupOthers(winnerIdx) {
      timers.forEach((tm) => clearTimeout(tm));
      controllers.forEach((c, idx) => {
        if (idx !== winnerIdx && c) {
          try {
            c.abort();
          } catch (e) {
          }
        }
      });
    }
    __name(cleanupOthers, "cleanupOthers");
    __name2(cleanupOthers, "cleanupOthers");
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
        settled = true;
        cleanupOthers(-1);
        resolve({ ok: false, lastStatus, lastErrText, lastModelTried, attempts: finishedCount, latencyMs: Date.now() - tStart });
      }
    }
    __name(markFailed, "markFailed");
    __name2(markFailed, "markFailed");
    async function executeRacer(spec) {
      const rStart = Date.now(), ctrl = new AbortController();
      controllers[spec.racerIdx] = ctrl;
      const killTm = setTimeout(() => {
        try {
          ctrl.abort();
        } catch (e) {
        }
      }, isStream ? 32e3 : 45e3);
      timers.push(killTm);
      const action = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
      const sendPayload = buildFastPayloadForModel(basePayload, spec.modelId, 0);
      try {
        const gResp = await fetchGeminiWithVertexSmart(spec.apiKey, spec.keySlot, spec.modelId, sendPayload, action, ctrl.signal);
        if (settled) {
          try {
            if (gResp.body) gResp.body.cancel();
          } catch (e) {
          }
          clearTimeout(killTm);
          return;
        }
        if (!gResp.ok) {
          const st = gResp.status;
          let txt = "";
          try {
            txt = await gResp.text();
          } catch (e) {
          }
          if (st === 404) disabledModelMap.set(spec.modelId, Date.now() + 36e5);
          else if (st === 401 || st === 403) keyDead403Map.set(spec.keySlot, Date.now() + 6 * 3600 * 1e3);
          else if (st === 429) {
            const ra = Number(gResp.headers.get("Retry-After") || 0);
            keyCooldownMap.set(spec.keySlot, Date.now() + (ra > 0 ? Math.min(35, ra) : 14) * 1e3);
          } else if (st >= 500) modelCooldownMap.set(spec.modelId, Date.now() + 15e3);
          clearTimeout(killTm);
          markFailed(spec, st, txt);
          return;
        }
        if (isStream && gResp.body && typeof gResp.body.getReader === "function") {
          const reader = gResp.body.getReader();
          const first = await reader.read();
          clearTimeout(killTm);
          if (settled) {
            try {
              reader.cancel();
            } catch (e) {
            }
            return;
          }
          if (first.done || !first.value || first.value.byteLength === 0) {
            try {
              reader.cancel();
            } catch (e) {
            }
            markFailed(spec, 503, '{"error":"Empty SSE stream"}');
            return;
          }
          settled = true;
          cleanupOthers(spec.racerIdx);
          const ttfbMs = Date.now() - rStart;
          recordModelSpeed(spec.modelId, ttfbMs);
          keyCooldownMap.delete(spec.keySlot);
          keyDead403Map.delete(spec.keySlot);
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
                try {
                  controller.close();
                } catch (e2) {
                }
              }
            },
            cancel() {
              try {
                reader.cancel();
              } catch (e) {
              }
              try {
                ctrl.abort();
              } catch (e) {
              }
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
        keyDead403Map.delete(spec.keySlot);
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
        if (!settled) markFailed(spec, 503, JSON.stringify({ error: String(err && err.message ? err.message : err) }));
      }
    }
    __name(executeRacer, "executeRacer");
    __name2(executeRacer, "executeRacer");
    function startRacer(spec) {
      if (settled || spec.started) return;
      spec.started = true;
      executeRacer(spec);
    }
    __name(startRacer, "startRacer");
    __name2(startRacer, "startRacer");
    racerSpecs.forEach((spec) => {
      if (spec.delayMs === 0) startRacer(spec);
      else timers.push(setTimeout(() => startRacer(spec), spec.delayMs));
    });
  });
}
__name(callGeminiUltraRace, "callGeminiUltraRace");
__name2(callGeminiUltraRace, "callGeminiUltraRace");

// ==================== STAGE 5 PDF EXTRACTOR & MASTER SOLVER ENGINE ====================
var STAGE3_LIMITS = Object.freeze({
  minSlots: 1,
  maxSlots: 20,
  defaultSlots: 20,
  minWorkers: 1,
  maxWorkers: 16,
  defaultWorkers: 10,
  minBatchSize: 1,
  maxBatchSize: 5,
  defaultBatchSize: 1,
  minRetries: 0,
  maxRetries: 6,
  defaultRetries: 3,
  minTimeoutMs: 1e4,
  maxTimeoutMs: 6e4,
  defaultTimeoutMs: 28e3,
  minPerKeyConcurrency: 1,
  maxPerKeyConcurrency: 4,
  defaultPerKeyConcurrency: 2,
  minPerKeyRpm: 1,
  maxPerKeyRpm: 30,
  defaultPerKeyRpm: 10,
  maxPagesPerDoc: 1e3,
  maxPayloadBytes: 12 * 1024 * 1024,
  allowedQualities: ["fast", "balanced", "high"],
  allowedLanguages: ["hi", "en", "bilingual"]
});
var __UG_PDF_OPT_LETTERS = ["A", "B", "C", "D"];
var __UG_PDF_MAP_CODE = {
  "1": "A",
  "2": "B",
  "3": "C",
  "4": "D",
  "\u0905": "A",
  "\u092C": "B",
  "\u0938": "C",
  "\u0926": "D"
};
var __UG_PDF_SYSTEM_PROMPT = [
  "You are the Unlimited Gyan Bilingual Studio PDF Question Extraction Engine (v7.4 Auto-Detect).",
  "Extract ALL exam questions in exact source order with original wording, 4 options in A-D order, tables and Match-the-Columns as clean pipe tables (| col1 | col2 |), and full bilingual Hindi + English.",
  "BILINGUAL OPTIONS RULE (ZERO DUPLICATION): Populate `optionsHi` (4 items in pure Hindi) and `optionsEn` (4 items in clean English). For pure numbers, currency, measurements, formulas, or matching codes (e.g. `\u20B92,780`, `29 m`, `A-S, B-R, C-P, D-Q`, `21(3/7)%`), keep them IDENTICAL and DO NOT duplicate them with ` / `.",
  'FORMATTING: Use clean plain text for simple numbers/percentages/currency (e.g., 10%, \u20B9480, 21(3/7)%, 1.3) \u2014 DO NOT wrap simple numbers in $...$ LaTeX. Use clean questionNumber digits only (e.g., "5" not "Q.5").',
  "STRICT VISUAL / DIAGRAM AUTO-DETECT RULE (ZERO DUPLICATE IMAGES — CRITICAL):",
  "1. NEVER set `hasVisualAsset=true` or `visualBbox` for HTML/pipe TABLES (sales tables, Match-the-Columns tables), pure-text word problems (Direction Sense, Blood Relation, Time & Work, Percentages), or text symbol/letter series (`^ T J # L R D Y...`). Those are already rendered as clean text/HTML tables!",
  "2. ONLY set `hasVisualAsset=true` when the question genuinely contains a drawn graphic/illustration/figure/circuit/joint/geometry-shape/Venn-diagram/pie-or-bar-chart/mirror-or-water-image that CANNOT be represented as text or a table.",
  "3. SINGLE PLACEMENT RULE: If the diagram is in the question stem, return `visualBbox: [ymin, xmin, ymax, xmax]` (0-1000 scale) tightly around ONLY the figure (exclude question text/options). If the 4 options A/B/C/D themselves are separate drawn figures, return `optionBboxes: [[y1,x1,y2,x2], ...4]` tightly around each option figure and leave `visualBbox: []` (unless the stem ALSO has a separate question figure) so NO image is ever duplicated!",
  "4. ANSWER DETECTION & AUTO-VERIFY (1-PASS ACCURACY): Detect the marked answer via (1) green tick/checkmark/[Correct Answer], (2) solution match, (3) green highlight, (4) 3 red/cross options -> 4th option, (5) explicit label (`Ans:`, `\u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930:`). If no mark is visible on a solvable text/math/GK question, SOLVE it accurately yourself and set `answerEvidenceSource=\"ai_verified\"` with `confidence>=0.90` and `reviewRequired=false`! Only set `reviewRequired=true` if truly ambiguous or missing a required drawing.",
  'Return STRICT JSON ONLY: {"pageSection":"...","questions":[{"questionNumber":"","pageNumber":1,"section":"","questionHi":"","questionEn":"","options":["","","",""],"optionsHi":["","","",""],"optionsEn":["","","",""],"answer":"","answerEvidenceSource":"","answerEvidenceDetail":"","solutionHi":"","solutionEn":"","solution":"","hasVisualAsset":false,"visualDescription":"","visualBbox":[],"optionBboxes":[],"confidence":0.95,"reviewRequired":false}]}'
].join("\n");

function __ugCleanReadableMath(str) {
  if (!str) return "";
  return String(str).replace(/\$(\d+)\s*\\frac\{([^}]+)\}\{([^}]+)\}\s*\\%\$/g, "$1($2/$3)%").replace(/\$\\frac\{([^}]+)\}\{([^}]+)\}\s*\\%\$/g, "($1/$2)%").replace(/\$\\frac\{([^}]+)\}\{([^}]+)\}\$/g, "($1/$2)").replace(/(\d+)\s*\\frac\{([^}]+)\}\{([^}]+)\}/g, "$1($2/$3)").replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1/$2)").replace(/\$([0-9.,+\-\u00D7\u00F7=\u20B9\u00B0\s]+)\\%\$/g, "$1%").replace(/\$([0-9.,\u20B9\s]+)\$/g, "$1").replace(/\\%/g, "%").replace(/\\times/g, "\xD7").replace(/\\div/g, "\xF7").replace(/\\sqrt\{([^}]+)\}/g, "\u221A($1)").replace(/\\rightarrow|\\Rightarrow/g, "\u2192");
}
__name(__ugCleanReadableMath, "__ugCleanReadableMath");
__name2(__ugCleanReadableMath, "__ugCleanReadableMath");

function __ugRedactWorkerSecrets(input) {
  if (input === null || input === void 0) return "";
  return String(input).replace(/AIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED_AIZA_KEY]").replace(/AQ\.[0-9A-Za-z_.\-]{20,}/g, "[REDACTED_AQ_KEY]").replace(/(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, "$1[REDACTED_TOKEN]").replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED_KEY]");
}
__name(__ugRedactWorkerSecrets, "__ugRedactWorkerSecrets");
__name2(__ugRedactWorkerSecrets, "__ugRedactWorkerSecrets");

function __ugClampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
__name(__ugClampInt, "__ugClampInt");
__name2(__ugClampInt, "__ugClampInt");

function __ugSanitizeAdminConfig(raw, base) {
  const src = Object.assign({}, base || {
    activeApiSlots: STAGE3_LIMITS.defaultSlots,
    workerCount: STAGE3_LIMITS.defaultWorkers,
    batchSize: STAGE3_LIMITS.defaultBatchSize,
    maxRetries: STAGE3_LIMITS.defaultRetries,
    requestTimeoutMs: STAGE3_LIMITS.defaultTimeoutMs,
    extractionQuality: "balanced",
    perKeyMaxConcurrency: STAGE3_LIMITS.defaultPerKeyConcurrency,
    perKeyRpmLimit: STAGE3_LIMITS.defaultPerKeyRpm,
    paused: false
  }, raw || {});
  const q = String(src.extractionQuality || "balanced").toLowerCase();
  return {
    activeApiSlots: __ugClampInt(src.activeApiSlots, STAGE3_LIMITS.minSlots, STAGE3_LIMITS.maxSlots, STAGE3_LIMITS.defaultSlots),
    workerCount: __ugClampInt(src.workerCount, STAGE3_LIMITS.minWorkers, STAGE3_LIMITS.maxWorkers, STAGE3_LIMITS.defaultWorkers),
    batchSize: __ugClampInt(src.batchSize, STAGE3_LIMITS.minBatchSize, STAGE3_LIMITS.maxBatchSize, STAGE3_LIMITS.defaultBatchSize),
    maxRetries: __ugClampInt(src.maxRetries, STAGE3_LIMITS.minRetries, STAGE3_LIMITS.maxRetries, STAGE3_LIMITS.defaultRetries),
    requestTimeoutMs: __ugClampInt(src.requestTimeoutMs, STAGE3_LIMITS.minTimeoutMs, STAGE3_LIMITS.maxTimeoutMs, STAGE3_LIMITS.defaultTimeoutMs),
    extractionQuality: STAGE3_LIMITS.allowedQualities.includes(q) ? q : "balanced",
    perKeyMaxConcurrency: __ugClampInt(src.perKeyMaxConcurrency, STAGE3_LIMITS.minPerKeyConcurrency, STAGE3_LIMITS.maxPerKeyConcurrency, STAGE3_LIMITS.defaultPerKeyConcurrency),
    perKeyRpmLimit: __ugClampInt(src.perKeyRpmLimit, STAGE3_LIMITS.minPerKeyRpm, STAGE3_LIMITS.maxPerKeyRpm, STAGE3_LIMITS.defaultPerKeyRpm),
    paused: Boolean(src.paused)
  };
}
__name(__ugSanitizeAdminConfig, "__ugSanitizeAdminConfig");
__name2(__ugSanitizeAdminConfig, "__ugSanitizeAdminConfig");

var __ugStage3State = {
  config: __ugSanitizeAdminConfig({}),
  slots: Array.from({ length: STAGE3_LIMITS.maxSlots }, (_, idx) => ({
    slotId: idx + 1,
    enabled: true,
    label: `API Slot ${idx + 1}`,
    rpmLimit: STAGE3_LIMITS.defaultPerKeyRpm,
    maxConcurrency: STAGE3_LIMITS.defaultPerKeyConcurrency,
    modelOverride: "",
    configured: false,
    envName: "",
    maskedKey: "",
    keyType: "none",
    inFlight: 0,
    requestTimestamps: [],
    totalRequests: 0,
    successCount: 0,
    errorCount: 0,
    rateLimitCount: 0,
    retryCount: 0,
    consecutiveFailures: 0,
    cooldownUntil: 0,
    quarantinedUntil: 0,
    lastLatencyMs: 0,
    lastModelUsed: "",
    lastError: "",
    lastUsedAt: 0
  })),
  metrics: {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    retryCount: 0,
    rateLimitEvents: 0,
    lastUpdatedAt: Date.now()
  },
  jobs: /* @__PURE__ */ new Map(),
  kvHydrated: false
};

async function __ugResolveCallerPrincipal(request, env) {
  const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const masterEmail = String(env && env.MASTER_EMAIL || "unlimitegyantest2.0@gmail.com").trim().toLowerCase();
  const authHeader = String(request.headers.get("Authorization") || "").trim();
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const adminSecret = await resolveEnvString(env && env.ADMIN_API_TOKEN);
    if (adminSecret && token === adminSecret.trim()) {
      return { authenticated: true, isMaster: true, uid: "admin_token", email: masterEmail };
    }
    const chk = await verifyGoogleFirebaseIdToken(token, projectId);
    if (chk.ok) {
      const em = String(chk.email || "").toLowerCase();
      return { authenticated: true, isMaster: em === masterEmail, uid: String(chk.uid || ""), email: em };
    }
    return { authenticated: false, invalidToken: true, reason: chk.reason || "Invalid token", isMaster: false, uid: "", email: "" };
  }
  return { authenticated: false, invalidToken: false, isMaster: false, uid: "", email: "" };
}
__name(__ugResolveCallerPrincipal, "__ugResolveCallerPrincipal");
__name2(__ugResolveCallerPrincipal, "__ugResolveCallerPrincipal");

async function __ugHydrateStage3FromKv(env) {
  if (__ugStage3State.kvHydrated || !env || !env.PDF_EXTRACTOR_KV) return;
  __ugStage3State.kvHydrated = true;
  try {
    const saved = await env.PDF_EXTRACTOR_KV.get("stage3:admin_state", { type: "json" });
    if (saved && saved.config) __ugStage3State.config = __ugSanitizeAdminConfig(saved.config, __ugStage3State.config);
    if (saved && Array.isArray(saved.slotPrefs)) {
      saved.slotPrefs.forEach((p) => {
        const s = __ugStage3State.slots[Number(p.slotId) - 1];
        if (!s) return;
        if (typeof p.enabled === "boolean") s.enabled = p.enabled;
        if (p.label) s.label = String(p.label).slice(0, 48);
        if (p.rpmLimit) s.rpmLimit = __ugClampInt(p.rpmLimit, STAGE3_LIMITS.minPerKeyRpm, STAGE3_LIMITS.maxPerKeyRpm, s.rpmLimit);
        if (p.maxConcurrency) s.maxConcurrency = __ugClampInt(p.maxConcurrency, STAGE3_LIMITS.minPerKeyConcurrency, STAGE3_LIMITS.maxPerKeyConcurrency, s.maxConcurrency);
        if (typeof p.modelOverride === "string") s.modelOverride = p.modelOverride.trim().slice(0, 48);
      });
    }
  } catch (e) {
  }
}
__name(__ugHydrateStage3FromKv, "__ugHydrateStage3FromKv");
__name2(__ugHydrateStage3FromKv, "__ugHydrateStage3FromKv");

async function __ugPersistStage3ToKv(env) {
  if (!env || !env.PDF_EXTRACTOR_KV) return;
  try {
    await env.PDF_EXTRACTOR_KV.put("stage3:admin_state", JSON.stringify({
      config: __ugStage3State.config,
      slotPrefs: __ugStage3State.slots.map((s) => ({
        slotId: s.slotId,
        enabled: s.enabled,
        label: s.label,
        rpmLimit: s.rpmLimit,
        maxConcurrency: s.maxConcurrency,
        modelOverride: s.modelOverride
      })),
      savedAt: Date.now()
    }));
  } catch (e) {
  }
}
__name(__ugPersistStage3ToKv, "__ugPersistStage3ToKv");
__name2(__ugPersistStage3ToKv, "__ugPersistStage3ToKv");

function __ugPruneRpmWindow(slot, now) {
  const cutoff = now - 6e4;
  if (slot.requestTimestamps.length) slot.requestTimestamps = slot.requestTimestamps.filter((ts) => ts > cutoff);
  return slot.requestTimestamps.length;
}
__name(__ugPruneRpmWindow, "__ugPruneRpmWindow");
__name2(__ugPruneRpmWindow, "__ugPruneRpmWindow");

function __ugComputeSlotStatus(slot, now) {
  if (!slot.configured) return "unconfigured";
  if (!slot.enabled) return "disabled";
  if (slot.quarantinedUntil > now) return "quarantined_403";
  if (slot.cooldownUntil > now) return "cooling_down";
  const rpmUsed = __ugPruneRpmWindow(slot, now);
  const effRpm = Math.min(slot.rpmLimit, __ugStage3State.config.perKeyRpmLimit);
  const effConc = Math.min(slot.maxConcurrency, __ugStage3State.config.perKeyMaxConcurrency);
  if (rpmUsed >= effRpm) return "rpm_limited";
  if (slot.inFlight >= effConc) return "busy";
  return "ready";
}
__name(__ugComputeSlotStatus, "__ugComputeSlotStatus");
__name2(__ugComputeSlotStatus, "__ugComputeSlotStatus");

function __ugSyncSlotsWithServerKeys(keyInfo) {
  const now = Date.now();
  const keys = Array.isArray(keyInfo && keyInfo.keys) ? keyInfo.keys : [];
  const meta = Array.isArray(keyInfo && keyInfo.meta) ? keyInfo.meta : [];
  for (let i = 0; i < STAGE3_LIMITS.maxSlots; i++) {
    const slot = __ugStage3State.slots[i];
    const k = keys[i] || "";
    const m = meta[i] || null;
    slot.configured = Boolean(k);
    slot.envName = m ? String(m.envName || "") : "";
    slot.maskedKey = m ? String(m.mask || "") : "";
    slot.keyType = k.startsWith("AQ.") ? "AQ.2026" : k.startsWith("AIza") ? "AIza" : "none";
    const deadUntil = Number(keyDead403Map.get(i) || 0);
    if (deadUntil > slot.quarantinedUntil) slot.quarantinedUntil = deadUntil;
    const coolUntil = Number(keyCooldownMap.get(i) || 0);
    if (coolUntil > slot.cooldownUntil) slot.cooldownUntil = coolUntil;
    if (slot.cooldownUntil > 0 && slot.cooldownUntil <= now) slot.cooldownUntil = 0;
    if (slot.quarantinedUntil > 0 && slot.quarantinedUntil <= now) slot.quarantinedUntil = 0;
  }
  return keys;
}
__name(__ugSyncSlotsWithServerKeys, "__ugSyncSlotsWithServerKeys");
__name2(__ugSyncSlotsWithServerKeys, "__ugSyncSlotsWithServerKeys");

function __ugApplyClientSlotOverrides(overrides) {
  if (!overrides || typeof overrides !== "object") return;
  if (Array.isArray(overrides.disabledSlotIds)) {
    const disSet = new Set(overrides.disabledSlotIds.map(Number));
    __ugStage3State.slots.forEach((s) => {
      s.enabled = !disSet.has(s.slotId);
    });
  }
}
__name(__ugApplyClientSlotOverrides, "__ugApplyClientSlotOverrides");
__name2(__ugApplyClientSlotOverrides, "__ugApplyClientSlotOverrides");

function __ugBuildSafePoolSnapshot() {
  const now = Date.now();
  const cfg = __ugStage3State.config;
  let configuredCount = 0, enabledCount = 0, readyCount = 0, coolingCount = 0, quarantinedCount = 0, activeInFlight = 0;
  const slots = __ugStage3State.slots.map((s) => {
    const rpmUsed = __ugPruneRpmWindow(s, now);
    const status = __ugComputeSlotStatus(s, now);
    if (s.configured) configuredCount++;
    if (s.configured && s.enabled) enabledCount++;
    if (status === "ready" || status === "busy") readyCount++;
    if (status === "cooling_down" || status === "rpm_limited") coolingCount++;
    if (status === "quarantined_403") quarantinedCount++;
    activeInFlight += s.inFlight;
    return {
      slotId: s.slotId,
      label: s.label,
      configured: s.configured,
      enabled: s.enabled,
      envName: s.envName,
      maskedKey: s.maskedKey,
      keyType: s.keyType,
      status,
      rpmUsed,
      rpmLimit: Math.min(s.rpmLimit, cfg.perKeyRpmLimit),
      slotRpmLimit: s.rpmLimit,
      inFlight: s.inFlight,
      maxConcurrency: Math.min(s.maxConcurrency, cfg.perKeyMaxConcurrency),
      slotMaxConcurrency: s.maxConcurrency,
      modelOverride: s.modelOverride,
      totalRequests: s.totalRequests,
      successCount: s.successCount,
      errorCount: s.errorCount,
      rateLimitCount: s.rateLimitCount,
      retryCount: s.retryCount,
      consecutiveFailures: s.consecutiveFailures,
      cooldownRemainingSec: s.cooldownUntil > now ? Math.ceil((s.cooldownUntil - now) / 1e3) : 0,
      quarantineRemainingSec: s.quarantinedUntil > now ? Math.ceil((s.quarantinedUntil - now) / 1e3) : 0,
      lastLatencyMs: s.lastLatencyMs,
      lastModelUsed: s.lastModelUsed,
      lastError: __ugRedactWorkerSecrets(s.lastError),
      lastUsedAt: s.lastUsedAt
    };
  });
  return {
    configuredCount,
    enabledCount,
    activeSlotsEffective: Math.min(enabledCount, cfg.activeApiSlots),
    readyCount,
    coolingCount,
    quarantinedCount,
    activeInFlight,
    slots
  };
}
__name(__ugBuildSafePoolSnapshot, "__ugBuildSafePoolSnapshot");
__name2(__ugBuildSafePoolSnapshot, "__ugBuildSafePoolSnapshot");

function __ugAcquireQuotaAwareSlot(keys, preferredSlotId, triedSlotIds) {
  const now = Date.now();
  const maxActive = Math.max(1, Math.min(STAGE3_LIMITS.maxSlots, __ugStage3State.config.activeApiSlots));
  const enabledConfigured = __ugStage3State.slots.filter((s) => s.configured && s.enabled && keys[s.slotId - 1]).slice(0, maxActive);
  if (!enabledConfigured.length) return { slot: null, reason: "No enabled Gemini API slots available.", retryAfterMs: 0 };
  let soonestWaitMs = 0;
  const eligible = [];
  for (const s of enabledConfigured) {
    if (triedSlotIds && triedSlotIds.has(s.slotId)) continue;
    const status = __ugComputeSlotStatus(s, now);
    if (status === "quarantined_403") continue;
    if (status === "cooling_down") {
      const wait = Math.max(500, s.cooldownUntil - now);
      if (!soonestWaitMs || wait < soonestWaitMs) soonestWaitMs = wait;
      continue;
    }
    if (status === "rpm_limited") {
      const oldest = s.requestTimestamps[0] || now;
      const wait = Math.max(1e3, oldest + 6e4 - now);
      if (!soonestWaitMs || wait < soonestWaitMs) soonestWaitMs = wait;
      continue;
    }
    if (status === "busy") {
      if (!soonestWaitMs || 800 < soonestWaitMs) soonestWaitMs = 800;
      continue;
    }
    eligible.push(s);
  }
  if (!eligible.length) {
    return { slot: null, reason: "All active API slots are rate-limited, cooling down, or at concurrency capacity.", retryAfterMs: soonestWaitMs || 2500 };
  }
  if (preferredSlotId) {
    const pinned = eligible.find((s) => s.slotId === Number(preferredSlotId));
    if (pinned) return { slot: pinned, apiKey: keys[pinned.slotId - 1] };
  }
  eligible.sort((a, b) => {
    const aScore = a.inFlight * 100 + a.requestTimestamps.length / Math.max(1, a.rpmLimit) * 50 + a.consecutiveFailures * 35 + a.lastUsedAt / 1e13;
    const bScore = b.inFlight * 100 + b.requestTimestamps.length / Math.max(1, b.rpmLimit) * 50 + b.consecutiveFailures * 35 + b.lastUsedAt / 1e13;
    return aScore - bScore;
  });
  return { slot: eligible[0], apiKey: keys[eligible[0].slotId - 1] };
}
__name(__ugAcquireQuotaAwareSlot, "__ugAcquireQuotaAwareSlot");
__name2(__ugAcquireQuotaAwareSlot, "__ugAcquireQuotaAwareSlot");

function __ugPickModelsForQuality(quality, requestedModel) {
  const q = String(quality || __ugStage3State.config.extractionQuality || "balanced").toLowerCase();
  const baseOrder = buildFastestModelsOrder(requestedModel, true);
  if (q === "high") {
    const highPref = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
    const merged = [];
    if (requestedModel && !SLOW_OR_PAID_OR_DEAD_RE.test(requestedModel)) merged.push(requestedModel);
    highPref.concat(baseOrder).forEach((m) => {
      if (!merged.includes(m)) merged.push(m);
    });
    return merged;
  }
  return baseOrder;
}
__name(__ugPickModelsForQuality, "__ugPickModelsForQuality");
__name2(__ugPickModelsForQuality, "__ugPickModelsForQuality");

async function __ugCallGeminiStage3Pool(keys, basePayload, opts) {
  opts = opts || {};
  const cfg = __ugStage3State.config;
  const maxRetries = __ugClampInt(opts.maxRetries ?? cfg.maxRetries, STAGE3_LIMITS.minRetries, STAGE3_LIMITS.maxRetries, cfg.maxRetries);
  const timeoutMs = __ugClampInt(opts.timeoutMs ?? cfg.requestTimeoutMs, STAGE3_LIMITS.minTimeoutMs, STAGE3_LIMITS.maxTimeoutMs, cfg.requestTimeoutMs);
  const quality = opts.extractionQuality || cfg.extractionQuality || "balanced";
  const tokenCap = quality === "fast" ? 4096 : 8192;
  const models = __ugPickModelsForQuality(quality, opts.requestedModel || "");
  const triedSlots = /* @__PURE__ */ new Set();
  const tStart = Date.now();
  let lastStatus = 503, lastError = "No active API slot succeeded.", lastModel = models[0], retriesUsed = 0;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      retriesUsed++;
      __ugStage3State.metrics.retryCount++;
      const backoffMs = Math.min(8e3, 700 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250));
      await new Promise((r) => setTimeout(r, backoffMs));
    }
    const pick = __ugAcquireQuotaAwareSlot(keys, attempt === 0 ? opts.preferredSlotId : null, triedSlots);
    if (!pick.slot) {
      if (triedSlots.size > 0 && attempt < maxRetries) {
        triedSlots.clear();
        await new Promise((r) => setTimeout(r, Math.min(3500, pick.retryAfterMs || 1500)));
        continue;
      }
      return { ok: false, status: 429, error: pick.reason, retryAfterSec: Math.max(2, Math.ceil((pick.retryAfterMs || 3e3) / 1e3)), retriesUsed, latencyMs: Date.now() - tStart };
    }
    const slot = pick.slot;
    const modelId = slot.modelOverride || models[attempt % models.length];
    lastModel = modelId;
    triedSlots.add(slot.slotId);
    const now = Date.now();
    slot.inFlight++;
    slot.totalRequests++;
    slot.lastUsedAt = now;
    slot.requestTimestamps.push(now);
    __ugStage3State.metrics.totalRequests++;
    __ugStage3State.metrics.lastUpdatedAt = now;
    const ctrl = new AbortController();
    const tm = setTimeout(() => {
      try {
        ctrl.abort();
      } catch (e) {
      }
    }, timeoutMs);
    const reqStart = Date.now();
    try {
      const sendPayload = buildFastPayloadForModel(basePayload, modelId, tokenCap);
      const gResp = await fetchGeminiWithVertexSmart(pick.apiKey, slot.slotId - 1, modelId, sendPayload, ":generateContent", ctrl.signal);
      clearTimeout(tm);
      const dt = Date.now() - reqStart;
      if (gResp.ok) {
        const bodyTxt = await gResp.text();
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        slot.successCount++;
        slot.consecutiveFailures = 0;
        slot.cooldownUntil = 0;
        slot.quarantinedUntil = 0;
        slot.lastLatencyMs = dt;
        slot.lastModelUsed = modelId;
        slot.lastError = "";
        __ugStage3State.metrics.successfulRequests++;
        recordModelSpeed(modelId, dt);
        keyCooldownMap.delete(slot.slotId - 1);
        keyDead403Map.delete(slot.slotId - 1);
        modelCooldownMap.delete(modelId);
        return { ok: true, bodyText: bodyTxt, modelId, slotId: slot.slotId, totalKeys: keys.length, retriesUsed, latencyMs: Date.now() - tStart, ttfbMs: dt };
      }
      lastStatus = gResp.status;
      const errTxt = __ugRedactWorkerSecrets(await gResp.text().catch(() => ""));
      lastError = `HTTP ${lastStatus} on slot #${slot.slotId} (${modelId}): ${errTxt.slice(0, 160)}`;
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      slot.errorCount++;
      slot.consecutiveFailures++;
      slot.lastError = lastError;
      slot.lastLatencyMs = dt;
      __ugStage3State.metrics.failedRequests++;
      if (lastStatus === 401 || lastStatus === 403) {
        const qUntil = Date.now() + 6 * 3600 * 1e3;
        slot.quarantinedUntil = qUntil;
        keyDead403Map.set(slot.slotId - 1, qUntil);
        continue;
      }
      if (lastStatus === 404) {
        disabledModelMap.set(modelId, Date.now() + 3600 * 1e3);
        continue;
      }
      if (lastStatus === 429) {
        slot.rateLimitCount++;
        __ugStage3State.metrics.rateLimitEvents++;
        const ra = Number(gResp.headers.get("Retry-After") || 0);
        const coolSec = ra > 0 ? Math.min(60, ra) : Math.min(60, 12 * Math.pow(2, Math.min(3, slot.consecutiveFailures - 1)));
        const coolUntil = Date.now() + coolSec * 1e3;
        slot.cooldownUntil = coolUntil;
        keyCooldownMap.set(slot.slotId - 1, coolUntil);
        continue;
      }
      if (lastStatus >= 500) {
        slot.cooldownUntil = Date.now() + Math.min(45, 8 * Math.pow(2, Math.min(2, slot.consecutiveFailures - 1))) * 1e3;
        modelCooldownMap.set(modelId, Date.now() + 15e3);
        continue;
      }
      break;
    } catch (err) {
      clearTimeout(tm);
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      slot.errorCount++;
      slot.consecutiveFailures++;
      const msg = err && err.name === "AbortError" ? `Timeout after ${timeoutMs}ms` : __ugRedactWorkerSecrets(err && err.message ? err.message : err);
      lastStatus = 504;
      lastError = `Slot #${slot.slotId} (${modelId}): ${msg}`;
      slot.lastError = lastError;
      slot.cooldownUntil = Date.now() + Math.min(3e4, 6e3 * slot.consecutiveFailures);
      __ugStage3State.metrics.failedRequests++;
    }
  }
  return { ok: false, status: lastStatus, error: __ugRedactWorkerSecrets(lastError), lastModelTried: lastModel, retriesUsed, latencyMs: Date.now() - tStart };
}
__name(__ugCallGeminiStage3Pool, "__ugCallGeminiStage3Pool");
__name2(__ugCallGeminiStage3Pool, "__ugCallGeminiStage3Pool");

function __ugFixHindi(input) {
  if (!input) return "";
  const s = String(input).normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B-\u200F\uFEFF]/g, "");
  if (!/[\u0900-\u097F]/.test(s) || /\[IMG_CODE:data:image\/|<table\b/i.test(s)) return s.trim();
  return s.replace(/([\u0915-\u0939\u0958-\u095F])\s+([\u093E-\u094C\u0943\u0944\u0945\u0947\u0948\u094B\u094C\u0902\u0901\u0903\u094D])/g, "$1$2").replace(/([\u0915-\u0939\u0958-\u095F]\u094D)\s+([\u0915-\u0939\u0958-\u095F])/g, "$1$2").replace(/[ \t]{2,}/g, " ").trim();
}
__name(__ugFixHindi, "__ugFixHindi");
__name2(__ugFixHindi, "__ugFixHindi");

function __ugStripNoise(raw) {
  if (!raw) return "";
  return String(raw).replace(/(?:^|\n)\s*(?:Roll\s*Number|Candidate\s*Name|Test\s*Center\s*Name|Community|Test\s*Date|Test\s*Time|Subject|Application\s*Photograph|Exam\s*Day\s*Photograph)\b[^\n]*/gi, "").replace(/Join\s*Tele(?:g)?ram\s*[\-\u2013\u2014:]*\s*Science\s*By\s*Neeraj\s*Sir/gi, "").replace(/\b(?:Question\s*ID|Option\s*[1-4]\s*ID|Chosen\s*Option|Status)\s*[:\-]?\s*[A-Za-z0-9\-]+/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}
__name(__ugStripNoise, "__ugStripNoise");
__name2(__ugStripNoise, "__ugStripNoise");

function __ugPipeTablesToHtml(text) {
  if (!text || !String(text).includes("|")) return String(text || "");
  const lines = String(text).split("\n"), out = [];
  let rows = [];
  const esc = /* @__PURE__ */ __name((c) => String(c || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), "esc");
  const flush = /* @__PURE__ */ __name(() => {
    if (!rows.length) return;
    if (rows.length === 1 && rows[0].length < 2) {
      out.push(rows[0].join(" | "));
      rows = [];
      return;
    }
    let html = '<div style="overflow-x:auto; margin:10px 0;"><table style="width:100%; border-collapse:collapse; border:2px solid #334155; background:#ffffff; font-size:0.92rem; text-align:center;">';
    rows.forEach((cells, idx) => {
      const bg = idx === 0 ? "background:#e0f2fe; font-weight:900; color:#0f172a;" : "background:#ffffff; font-weight:700; color:#1e293b;";
      html += `<tr style="${bg}">${cells.map((c) => `<td style="border:1px solid #94a3b8; padding:8px 12px;">${esc(c)}</td>`).join("")}</tr>`;
    });
    html += "</table></div>";
    out.push(html);
    rows = [];
  }, "flush");
  for (const ln of lines) {
    const t = ln.trim(), pipes = (t.match(/\|/g) || []).length;
    if (pipes >= 2 && !/Question\s*ID|Option\s*1\s*ID|Chosen\s*Option/i.test(t) && !/^\|\s*\u0939\u0932\s*[\u0903:]/i.test(t)) {
      const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()).filter((c) => c !== "" || pipes >= 3);
      if (cells.every((c) => /^[\-:\s]+$/.test(c))) continue;
      if (cells.length >= 2) {
        rows.push(cells);
        continue;
      }
    }
    flush();
    out.push(ln);
  }
  flush();
  return out.join("\n");
}
__name(__ugPipeTablesToHtml, "__ugPipeTablesToHtml");
__name2(__ugPipeTablesToHtml, "__ugPipeTablesToHtml");

function __ugNormAnswer(raw) {
  const c = String(raw || "").trim().replace(/[\(\)\[\]\.\s]/g, "").toUpperCase();
  return __UG_PDF_OPT_LETTERS.includes(c) ? c : __UG_PDF_MAP_CODE[c] || "";
}
__name(__ugNormAnswer, "__ugNormAnswer");
__name2(__ugNormAnswer, "__ugNormAnswer");

function __ugMatchSolutionAnswer(solText, options) {
  if (!solText) return "";
  const s = String(solText);
  const m = s.match(/(?:\u0938\u0939\u0940\s*(?:\u0909\u0924\u094D\u0924\u0930|\u0935\u093F\u0915\u0932\u094D\u092A)|Correct\s*(?:Answer|Option))\s*[:\-]?\s*(?:\u0935\u093F\u0915\u0932\u094D\u092A|Option)?\s*\(?\s*([A-Da-d1-4\u0905-\u0926])\s*\)?/i) ||
    s.match(/(?:\u0935\u093F\u0915\u0932\u094D\u092A|Option|Ans(?:wer)?)\s*\(?\s*([A-Da-d1-4\u0905-\u0926])\s*\)?\s*(?:\u0938\u0939\u0940|correct|\u0909\u0924\u094D\u0924\u0930|\u2014|-)/i) ||
    s.match(/(?:^|\n)\s*\u2705[^\n]*?\(\s*([A-Da-d1-4\u0905-\u0926])\s*\)/i);
  if (m) return __ugNormAnswer(m[1]);
  if (Array.isArray(options) && options.length === 4) {
    const tail = s.slice(-140).toLowerCase();
    const hits = [];
    options.forEach((o, i) => {
      const clean = String(o || "").trim().toLowerCase();
      if (clean.length >= 2 && tail.includes(clean)) hits.push(i);
    });
    if (hits.length === 1) return __UG_PDF_OPT_LETTERS[hits[0]];
  }
  return "";
}
__name(__ugMatchSolutionAnswer, "__ugMatchSolutionAnswer");
__name2(__ugMatchSolutionAnswer, "__ugMatchSolutionAnswer");

function __ugFormatBilingualOption(hiVal, enVal, fallbackVal) {
  const h = __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(hiVal || "")));
  const e = __ugCleanReadableMath(__ugStripNoise(enVal || ""));
  const f = __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(fallbackVal || "")));
  if (h && e) {
    const normH = h.toLowerCase().replace(/[\s,\u20B9$%()\-]+/g, "");
    const normE = e.toLowerCase().replace(/[\s,\u20B9$%()\-]+/g, "");
    if (!normH || !normE || normH === normE) return h;
    if (h.includes(" / ") && h.toLowerCase().includes(e.toLowerCase())) return h;
    return `${h} / ${e}`;
  }
  return h || e || f || "";
}
__name(__ugFormatBilingualOption, "__ugFormatBilingualOption");
__name2(__ugFormatBilingualOption, "__ugFormatBilingualOption");

function __ugSanitizeBbox(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Math.max(0, Math.min(1e3, Math.round(Number(v)))));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  if (nums[2] - nums[0] < 25 || nums[3] - nums[1] < 25) return null;
  return nums;
}
__name(__ugSanitizeBbox, "__ugSanitizeBbox");
__name2(__ugSanitizeBbox, "__ugSanitizeBbox");

var __UG_REAL_VISUAL_CUE_RE = /(?:\u091A\u093F\u0924\u094D\u0930|\u0906\u0915\u0943\u0924\u093F|\u0906\u0930\u0947\u0916|\u0917\u094D\u0930\u093E\u092B|\u0926\u0930\u094D\u092A\u0923|\u091C\u0932\s*\u092A\u094D\u0930\u0924\u093F\u092C\u093F\u0902\u092C|\u092A\u093E\u0908\s*\u091A\u093E\u0930\u094D\u091F|\u0926\u0902\u0921\s*\u0906\u0930\u0947\u0916|\u0935\u0947\u0928\s*\u0906\u0930\u0947\u0916|\u092A\u0930\u093F\u092A\u0925|\u091C\u094B\u0921\u093C|\bfigure\b|\bdiagram\b|\bshown\s*below\b|\bgiven\s*below\b|\bshown\s*in\s*the\b|\bcircuit\b|\bbrazed\b|\bjoint\b|\bweld\b|\bgraph\b|\bbar\s*chart\b|\bpie\s*chart\b|\bhistogram\b|\bvenn\b|\bmirror\s*image\b|\bwater\s*image\b|\bembedded\s*figure\b|\bpaper\s*fold|\bdot\s*situation\b|\bimage\s*shown\b|\bsymbol\s*shown\b|\bpart\s*marked\b|\blabeled\s*['"]?[A-Z]['"]?)/i;

function __ugShouldSuppressDuplicateOrFalseVisual(questionHi, questionEn, visualDescription, hasOptionBboxes) {
  const combined = `${questionHi || ""} ${questionEn || ""}`;
  const hasHtmlTable = /<table\b/i.test(combined);
  const desc = String(visualDescription || "").trim();
  const hasRealCue = __UG_REAL_VISUAL_CUE_RE.test(combined);
  // 1. HTML table already rendered in both boxes -> NEVER duplicate with a screenshot of the same table!
  if (hasHtmlTable && !hasRealCue) return true;
  if (hasHtmlTable && /\b(?:table|tabular|columns?|match\s*the|rows?|mango|sales|sheet\s*size)\b/i.test(desc) && !/\b(?:graph|chart|circuit|diagram|joint|figure)\b/i.test(desc)) {
    return true;
  }
  // 2. Pure text / symbol series / direction-sense word problem with zero figure cues -> reject false visual flag!
  if (!hasRealCue && !hasOptionBboxes) {
    const looksTextSeriesOrWord = /(?:letter\s*and\s*symbol\s*series|walks?\s*from\s*point|turns?\s*right|turns?\s*left|north|south|east|west|percentage|ratio|average|simple\s*interest|compound\s*interest|\u0936\u094D\u0930\u0943\u0902\u0916\u0932\u093E|\u092C\u093F\u0902\u0926\u0941\s*[A-Z]\s*\u0938\u0947|\u0926\u093E\u090F\u0902|\u092C\u093E\u090F\u0902)/i.test(combined);
    if (looksTextSeriesOrWord || !/\b(?:diagram|figure|circuit|graph|chart|joint|mirror|image)\b/i.test(desc)) {
      return true;
    }
  }
  return false;
}
__name(__ugShouldSuppressDuplicateOrFalseVisual, "__ugShouldSuppressDuplicateOrFalseVisual");
__name2(__ugShouldSuppressDuplicateOrFalseVisual, "__ugShouldSuppressDuplicateOrFalseVisual");

function __ugNormQuestion(rq, ctx) {
  const questionHi = __ugFixHindi(__ugCleanReadableMath(__ugPipeTablesToHtml(__ugStripNoise(rq.questionHi || ""))));
  const questionEn = __ugCleanReadableMath(__ugPipeTablesToHtml(__ugStripNoise(rq.questionEn || "")));
  const rawOpts = Array.isArray(rq.options) ? rq.options : ["", "", "", ""];
  const optionsHi = Array.isArray(rq.optionsHi) && rq.optionsHi.length === 4 ? rq.optionsHi.map((x, i) => __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(x || rawOpts[i] || "")))) : [0, 1, 2, 3].map((i) => __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(rawOpts[i] || ""))));
  const optionsEn = Array.isArray(rq.optionsEn) && rq.optionsEn.length === 4 ? rq.optionsEn.map((x, i) => __ugCleanReadableMath(__ugStripNoise(x || rawOpts[i] || ""))) : [0, 1, 2, 3].map((i) => __ugCleanReadableMath(__ugStripNoise(rawOpts[i] || "")));
  const options = [0, 1, 2, 3].map((i) => __ugFormatBilingualOption(optionsHi[i], optionsEn[i], rawOpts[i]));
  const solutionHi = __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(rq.solutionHi || "")));
  const solutionEn = __ugCleanReadableMath(__ugStripNoise(rq.solutionEn || ""));
  const fallbackSol = __ugFixHindi(__ugCleanReadableMath(__ugStripNoise(rq.solution || "")));
  const solution = solutionHi && solutionEn ? `\u{1F1EE}\u{1F1F3} [\u0939\u093F\u0928\u094D\u0926\u0940 Master Solution]
${solutionHi}

\u{1F1EC}\u{1F1E7} [English Master Solution]
${solutionEn}` : solutionHi || solutionEn || fallbackSol;
  const geminiAns = __ugNormAnswer(rq.answer);
  const solAns = __ugMatchSolutionAnswer(solution, optionsEn);
  const srcType = String(rq.answerEvidenceSource || "").trim();
  const hasReliableSrc = Boolean(geminiAns && srcType !== "unverified");
  const finalAns = hasReliableSrc ? geminiAns : solAns;
  const finalSource = hasReliableSrc ? (srcType || "ai_verified") : solAns ? "solution_match" : "unverified";
  const conflict = Boolean(hasReliableSrc && solAns && geminiAns !== solAns);
  const rawConf = typeof rq.confidence === "number" ? Math.max(0, Math.min(1, rq.confidence)) : finalAns ? 0.9 : 0.45;
  const conf = conflict ? Math.min(rawConf, 0.65) : finalAns ? Math.max(rawConf, 0.85) : Math.min(rawConf, 0.45);

  const rawOptBboxes = Array.isArray(rq.optionBboxes) && rq.optionBboxes.length === 4 ? rq.optionBboxes.map(__ugSanitizeBbox) : null;
  const hasOptionBboxes = Boolean(rawOptBboxes && rawOptBboxes.filter(Boolean).length >= 2);
  const suppressVisual = __ugShouldSuppressDuplicateOrFalseVisual(questionHi, questionEn, rq.visualDescription, hasOptionBboxes);

  let visualBbox = suppressVisual ? null : __ugSanitizeBbox(rq.visualBbox);
  let optionBboxes = suppressVisual || !hasOptionBboxes ? null : rawOptBboxes;
  // Single-placement guarantee: if options already carry the 4 figure crops and stem has no separate figure cue, don't duplicate stem bbox!
  if (optionBboxes && visualBbox && !/\b(?:shown\s*above|question\s*figure|given\s*figure|\u092A\u094D\u0930\u0936\u094D\u0928\s*\u0906\u0915\u0943\u0924\u093F)\b/i.test(`${questionHi} ${questionEn}`)) {
    visualBbox = null;
  }
  const img = suppressVisual ? "" : (rq.image || (!optionBboxes && rq.hasVisualAsset && ctx.croppedImages && ctx.croppedImages[0] ? ctx.croppedImages[0] : ""));
  const hasVisualAsset = suppressVisual ? false : Boolean(img || visualBbox || optionBboxes || (rq.hasVisualAsset && __UG_REAL_VISUAL_CUE_RE.test(`${questionHi} ${questionEn}`)));

  const reviewReasons = [];
  if (!finalAns) reviewReasons.push("Unverified answer \u2014 manual review required.");
  if (conflict) reviewReasons.push(`Conflicting evidence: model=${geminiAns}, solution=${solAns}`);
  if (options.some((o) => !o) && !optionBboxes) reviewReasons.push("One or more options missing.");
  if (hasVisualAsset && !img && !visualBbox && !optionBboxes) reviewReasons.push("Visual diagram/graph detected; verify cropped image.");
  const reviewRequired = Boolean((!finalAns) || conflict || reviewReasons.length > 0 || (rq.reviewRequired && conf < 0.8));
  const cleanQNum = rq.questionNumber != null ? String(rq.questionNumber).replace(/^(?:Q(?:uestion)?|\u092A\u094D\u0930(?:\u0936\u094D\u0928)?)\s*(?:No\.?|\u0915\u094D\u0930\.?)?\s*[\.\-:]?\s*/i, "").trim() : null;
  return {
    id: `cf_p${ctx.pageNumber || 1}_q${ctx.idx + 1}_${Date.now().toString(36)}`,
    section: String(rq.section || ctx.section || "RRB ALP PYQ").trim(),
    questionHi,
    questionEn,
    options,
    optionsHi,
    optionsEn,
    answer: finalAns,
    solutionHi: solutionHi || fallbackSol,
    solutionEn,
    solution,
    image: img,
    optionImages: Array.isArray(rq.optionImages) ? rq.optionImages.slice(0, 4) : void 0,
    confidence: Number(conf.toFixed(3)),
    reviewRequired,
    questionNumber: cleanQNum || null,
    pageNumber: rq.pageNumber ?? ctx.pageNumber ?? 1,
    hasVisualAsset,
    visualDescription: suppressVisual ? "" : String(rq.visualDescription || "").trim(),
    visualBbox: visualBbox || void 0,
    optionBboxes: optionBboxes || void 0,
    answerEvidence: { source: finalSource, detail: String(rq.answerEvidenceDetail || (solAns ? `Matched option ${solAns} in solution` : "")) },
    reviewReasons
  };
}
__name(__ugNormQuestion, "__ugNormQuestion");
__name2(__ugNormQuestion, "__ugNormQuestion");

function __ugExtractJsonFromGeminiBody(rawText) {
  const data = JSON.parse(rawText);
  const outText = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || []).filter((p) => p && !p.thought && typeof p.text === "string").map((p) => p.text).join("").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const fb = outText.indexOf("{"), lb = outText.lastIndexOf("}");
  return JSON.parse(fb !== -1 && lb > fb ? outText.slice(fb, lb + 1) : outText);
}
__name(__ugExtractJsonFromGeminiBody, "__ugExtractJsonFromGeminiBody");
__name2(__ugExtractJsonFromGeminiBody, "__ugExtractJsonFromGeminiBody");

function __ugCanAccessJob(job, principal, requireAuth) {
  if (!job) return false;
  if (!requireAuth && !job.ownerUid) return true;
  if (principal.isMaster) return true;
  if (!principal.authenticated) return false;
  return Boolean(job.ownerUid && job.ownerUid === principal.uid);
}
__name(__ugCanAccessJob, "__ugCanAccessJob");
__name2(__ugCanAccessJob, "__ugCanAccessJob");

async function handlePdfExtractorRoutes(request, env, baseCorsHeaders) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/pdf-extract/")) return null;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: baseCorsHeaders });
  await __ugHydrateStage3FromKv(env);
  const requireAuth = String(env && env.REQUIRE_AUTH || "false").toLowerCase() === "true";
  const principal = await __ugResolveCallerPrincipal(request, env);
  if (principal.invalidToken) {
    return jsonResp({ ok: false, error: "Unauthorized: " + principal.reason }, 401, baseCorsHeaders);
  }
  const keyInfo = await collectAll20Keys(env, request, null);
  const keys = __ugSyncSlotsWithServerKeys(keyInfo);
  if (url.pathname === "/api/pdf-extract/health" && request.method === "GET") {
    const snap = __ugBuildSafePoolSnapshot();
    return jsonResp({
      ok: true,
      stage: 5,
      service: "cf-edge-pdf-extractor-stage5",
      workerVersion: WORKER_VERSION,
      keySlotsConfigured: snap.configuredCount,
      activeApiSlots: snap.activeSlotsEffective,
      readySlots: snap.readyCount,
      coolingSlots: snap.coolingCount,
      quarantined403Keys: snap.quarantinedCount,
      aizaKeysCount: keyInfo.aizaCount,
      aq2026KeysCount: keyInfo.aqCount,
      kvEnabled: Boolean(env && env.PDF_EXTRACTOR_KV),
      config: __ugStage3State.config,
      limits: STAGE3_LIMITS,
      models: SUB_1S_FAST_MODELS
    }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (url.pathname === "/api/pdf-extract/admin/status" && request.method === "GET") {
    if (requireAuth && !principal.authenticated) {
      return jsonResp({ ok: false, error: "Unauthorized \u2014 Admin authentication required." }, 401, baseCorsHeaders);
    }
    const pool = __ugBuildSafePoolSnapshot();
    const visibleJobs = [...__ugStage3State.jobs.values()].filter((j) => __ugCanAccessJob(j, principal, requireAuth)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 20);
    return jsonResp({
      ok: true,
      stage: 5,
      workerVersion: WORKER_VERSION,
      config: __ugStage3State.config,
      limits: STAGE3_LIMITS,
      metrics: __ugStage3State.metrics,
      pool,
      jobs: visibleJobs
    }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  const singleJobMatch = url.pathname.match(/^\/api\/pdf-extract\/jobs\/([a-zA-Z0-9_-]{3,80})$/);
  if (singleJobMatch && request.method === "GET") {
    const jobId = singleJobMatch[1];
    let job = __ugStage3State.jobs.get(jobId) || null;
    if (!job && env && env.PDF_EXTRACTOR_KV) {
      job = await env.PDF_EXTRACTOR_KV.get(`job:${jobId}:meta`, { type: "json" }).catch(() => null);
    }
    if (!job) return jsonResp({ ok: false, error: "Job not found." }, 404, baseCorsHeaders);
    if (!__ugCanAccessJob(job, principal, true)) {
      return jsonResp({ ok: false, error: "Forbidden: you are not authorized to access this job." }, 403, baseCorsHeaders);
    }
    return jsonResp({ ok: true, job }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (url.pathname === "/api/pdf-extract/jobs" && request.method === "GET") {
    if (requireAuth && !principal.authenticated) {
      return jsonResp({ ok: false, error: "Unauthorized \u2014 Login required." }, 401, baseCorsHeaders);
    }
    const jobs = [...__ugStage3State.jobs.values()].filter((j) => __ugCanAccessJob(j, principal, requireAuth)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 30);
    return jsonResp({ ok: true, count: jobs.length, jobs }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (request.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405, baseCorsHeaders);
  }
  if (requireAuth && !principal.authenticated) {
    return jsonResp({ ok: false, error: "Unauthorized \u2014 Login required." }, 401, baseCorsHeaders);
  }
  const rawBodyText = await request.text();
  if (!rawBodyText || !rawBodyText.trim()) return jsonResp({ ok: false, error: "Request body cannot be empty." }, 400, baseCorsHeaders);
  if (rawBodyText.length > STAGE3_LIMITS.maxPayloadBytes) {
    return jsonResp({ ok: false, error: "Request payload exceeds 12 MB Edge limit." }, 413, baseCorsHeaders);
  }
  let body;
  try {
    body = JSON.parse(rawBodyText);
  } catch (e) {
    return jsonResp({ ok: false, error: "Invalid JSON body." }, 400, baseCorsHeaders);
  }
  if (url.pathname === "/api/pdf-extract/admin/config") {
    __ugStage3State.config = __ugSanitizeAdminConfig(body, __ugStage3State.config);
    await __ugPersistStage3ToKv(env);
    return jsonResp({ ok: true, config: __ugStage3State.config, limits: STAGE3_LIMITS }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (url.pathname === "/api/pdf-extract/admin/slots/bulk") {
    const action = String(body.action || "").toLowerCase();
    if (action === "enable_all") __ugStage3State.slots.forEach((s) => {
      if (s.configured) s.enabled = true;
    });
    else if (action === "disable_all") __ugStage3State.slots.forEach((s) => {
      s.enabled = false;
    });
    else if (action === "reset_cooldowns") {
      __ugStage3State.slots.forEach((s) => {
        s.cooldownUntil = 0;
        s.quarantinedUntil = 0;
        s.consecutiveFailures = 0;
        s.lastError = "";
        keyCooldownMap.delete(s.slotId - 1);
        keyDead403Map.delete(s.slotId - 1);
      });
    } else return jsonResp({ ok: false, error: "Invalid bulk action." }, 400, baseCorsHeaders);
    await __ugPersistStage3ToKv(env);
    return jsonResp({ ok: true, action, pool: __ugBuildSafePoolSnapshot() }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  const testSlotMatch = url.pathname.match(/^\/api\/pdf-extract\/admin\/slots\/(\d+)\/test$/);
  if (testSlotMatch) {
    const slotId = __ugClampInt(testSlotMatch[1], 1, STAGE3_LIMITS.maxSlots, 0);
    const slot = __ugStage3State.slots[slotId - 1];
    const apiKey = keys[slotId - 1];
    if (!slot || !apiKey) return jsonResp({ ok: false, slotId, error: `API Slot #${slotId} not configured.` }, 404, baseCorsHeaders);
    const testModel = slot.modelOverride || String(body.model || SUB_1S_FAST_MODELS[0]);
    const t0 = Date.now(), ctrl = new AbortController();
    const tm = setTimeout(() => {
      try {
        ctrl.abort();
      } catch (e) {
      }
    }, 12e3);
    try {
      const samplePayload = buildFastPayloadForModel({
        contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 24, temperature: 0 }
      }, testModel, 64);
      const gResp = await fetchGeminiWithVertexSmart(apiKey, slotId - 1, testModel, samplePayload, ":generateContent", ctrl.signal);
      clearTimeout(tm);
      const dt = Date.now() - t0;
      if (gResp.ok) {
        slot.cooldownUntil = 0;
        slot.quarantinedUntil = 0;
        slot.consecutiveFailures = 0;
        slot.lastLatencyMs = dt;
        slot.lastModelUsed = testModel;
        slot.lastError = "";
        keyCooldownMap.delete(slotId - 1);
        keyDead403Map.delete(slotId - 1);
        return jsonResp({ ok: true, slotId, status: 200, model: testModel, latencyMs: dt, maskedKey: slot.maskedKey }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
      }
      const errTxt = __ugRedactWorkerSecrets(await gResp.text().catch(() => ""));
      slot.lastError = `Test HTTP ${gResp.status}: ${errTxt.slice(0, 120)}`;
      if (gResp.status === 401 || gResp.status === 403) {
        slot.quarantinedUntil = Date.now() + 6 * 3600 * 1e3;
        keyDead403Map.set(slotId - 1, slot.quarantinedUntil);
      }
      return jsonResp({ ok: false, slotId, status: gResp.status, model: testModel, latencyMs: dt, error: slot.lastError }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
    } catch (err) {
      clearTimeout(tm);
      return jsonResp({ ok: false, slotId, status: 504, error: __ugRedactWorkerSecrets(err && err.message || err) }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
    }
  }
  const slotMatch = url.pathname.match(/^\/api\/pdf-extract\/admin\/slots\/(\d+)$/);
  if (slotMatch) {
    const slotId = __ugClampInt(slotMatch[1], 1, STAGE3_LIMITS.maxSlots, 0);
    const slot = __ugStage3State.slots[slotId - 1];
    if (!slot) return jsonResp({ ok: false, error: "Slot ID must be between 1 and 20." }, 400, baseCorsHeaders);
    if (body.action === "reset") {
      slot.cooldownUntil = 0;
      slot.quarantinedUntil = 0;
      slot.consecutiveFailures = 0;
      slot.lastError = "";
      keyCooldownMap.delete(slotId - 1);
      keyDead403Map.delete(slotId - 1);
    }
    if (typeof body.enabled === "boolean") slot.enabled = body.enabled;
    if (typeof body.label === "string" && body.label.trim()) slot.label = body.label.trim().slice(0, 48);
    if (body.rpmLimit !== void 0) slot.rpmLimit = __ugClampInt(body.rpmLimit, STAGE3_LIMITS.minPerKeyRpm, STAGE3_LIMITS.maxPerKeyRpm, slot.rpmLimit);
    if (body.maxConcurrency !== void 0) slot.maxConcurrency = __ugClampInt(body.maxConcurrency, STAGE3_LIMITS.minPerKeyConcurrency, STAGE3_LIMITS.maxPerKeyConcurrency, slot.maxConcurrency);
    if (typeof body.modelOverride === "string") slot.modelOverride = body.modelOverride.trim().slice(0, 48);
    await __ugPersistStage3ToKv(env);
    return jsonResp({ ok: true, slotId, pool: __ugBuildSafePoolSnapshot() }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (url.pathname === "/api/pdf-extract/jobs/checkpoint") {
    const jobId = String(body.jobId || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!jobId) return jsonResp({ ok: false, error: "Valid jobId is required." }, 400, baseCorsHeaders);
    const existing = __ugStage3State.jobs.get(jobId);
    if (existing && !__ugCanAccessJob(existing, principal, Boolean(existing.ownerUid))) {
      return jsonResp({ ok: false, error: "Forbidden: cannot overwrite another user's job." }, 403, baseCorsHeaders);
    }
    const record = {
      jobId,
      ownerUid: existing ? existing.ownerUid : principal.uid || "",
      fileName: String(body.fileName || "document.pdf").slice(0, 140),
      section: String(body.section || "RRB ALP PYQ").slice(0, 80),
      status: String(body.status || "running").slice(0, 32),
      totalPages: __ugClampInt(body.totalPages, 0, STAGE3_LIMITS.maxPagesPerDoc, 0),
      pagesProcessed: __ugClampInt(body.pagesProcessed, 0, STAGE3_LIMITS.maxPagesPerDoc, 0),
      questionsExtracted: __ugClampInt(body.questionsExtracted, 0, 1e4, 0),
      failedPages: Array.isArray(body.failedPages) ? body.failedPages.slice(0, 200) : [],
      workerCount: __ugClampInt(body.workerCount, STAGE3_LIMITS.minWorkers, STAGE3_LIMITS.maxWorkers, __ugStage3State.config.workerCount),
      updatedAt: Date.now()
    };
    __ugStage3State.jobs.set(jobId, record);
    if (env && env.PDF_EXTRACTOR_KV) {
      try {
        await env.PDF_EXTRACTOR_KV.put(`job:${jobId}:meta`, JSON.stringify(record), { expirationTtl: 86400 * 7 });
      } catch (e) {
      }
    }
    return jsonResp({ ok: true, job: record }, 200, baseCorsHeaders, { "Cache-Control": "no-store" });
  }
  if (body.adminConfig && typeof body.adminConfig === "object") {
    __ugStage3State.config = __ugSanitizeAdminConfig(body.adminConfig, __ugStage3State.config);
  }
  if (body.slotOverrides) {
    __ugApplyClientSlotOverrides(body.slotOverrides);
  }
  if (__ugStage3State.config.paused) {
    return jsonResp({ ok: false, paused: true, error: "Processing is currently paused by Administrator." }, 423, baseCorsHeaders);
  }
  if (!keys.length) return jsonResp({ ok: false, error: "No Gemini API keys configured in Worker." }, 500, baseCorsHeaders);
  const pinHdr = request.headers.get("X-UG-Key-Index");
  const preferredSlotId = body.preferredSlotId ? __ugClampInt(body.preferredSlotId, 1, STAGE3_LIMITS.maxSlots, null) : pinHdr !== null && /^\d+$/.test(pinHdr.trim()) ? __ugClampInt(Number(pinHdr.trim()) + 1, 1, STAGE3_LIMITS.maxSlots, null) : null;
  if (url.pathname === "/api/pdf-extract/page") {
    const pageNumber = Number(body.pageNumber || 1);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > STAGE3_LIMITS.maxPagesPerDoc) {
      return jsonResp({ ok: false, error: "Invalid pageNumber (must be integer 1..1000)." }, 400, baseCorsHeaders);
    }
    const languageMode = String(body.languageMode || "bilingual").toLowerCase();
    if (!STAGE3_LIMITS.allowedLanguages.includes(languageMode)) {
      return jsonResp({ ok: false, error: "Invalid languageMode (use hi, en, or bilingual)." }, 400, baseCorsHeaders);
    }
    const extractionQuality = String(body.extractionQuality || __ugStage3State.config.extractionQuality || "balanced").toLowerCase();
    if (!STAGE3_LIMITS.allowedQualities.includes(extractionQuality)) {
      return jsonResp({ ok: false, error: "Invalid extractionQuality (use fast, balanced, or high)." }, 400, baseCorsHeaders);
    }
    const hasContent = Boolean(
      body.pageTextWithMarkers && String(body.pageTextWithMarkers).trim() || body.pdfChunkBase64 || body.pageImageBase64 || Array.isArray(body.pageImages) && body.pageImages.length > 0
    );
    if (!hasContent) {
      return jsonResp({ ok: false, error: "Request must include pageTextWithMarkers, pdfChunkBase64, or pageImage(s)." }, 400, baseCorsHeaders);
    }
    try {
      const pageNumbers = Array.isArray(body.pageNumbers) ? body.pageNumbers.slice(0, STAGE3_LIMITS.maxBatchSize) : [pageNumber];
      const section = String(body.section || "RRB ALP PYQ").trim().slice(0, 80);
      const parts = [
        {
          text: [
            `Extract all exam questions from Page(s) ${pageNumbers.join(", ")} (Section: ${section}, LanguageMode: ${languageMode}, Quality: ${extractionQuality}).`,
            body.pageTextWithMarkers ? `PDF.js markers & text:
${String(body.pageTextWithMarkers).slice(0, 6e4)}` : ""
          ].filter(Boolean).join("\n\n")
        }
      ];
      if (body.pdfChunkBase64) {
        parts.push({ inline_data: { mime_type: "application/pdf", data: String(body.pdfChunkBase64) } });
      } else if (Array.isArray(body.pageImages) && body.pageImages.length) {
        body.pageImages.slice(0, STAGE3_LIMITS.maxBatchSize).forEach((imgObj) => {
          const clean = String(imgObj.base64 || imgObj).replace(/^data:image\/[a-zA-Z0-9+.\-]+;base64,/, "");
          if (clean) parts.push({ inline_data: { mime_type: imgObj.mime || "image/jpeg", data: clean } });
        });
      } else if (body.pageImageBase64) {
        const clean = String(body.pageImageBase64).replace(/^data:image\/[a-zA-Z0-9+.\-]+;base64,/, "");
        parts.push({ inline_data: { mime_type: body.pageImageMime || "image/jpeg", data: clean } });
      }
      const geminiPayload = {
        system_instruction: { parts: [{ text: __UG_PDF_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: extractionQuality === "high" ? 0.05 : 0.1,
          responseMimeType: "application/json",
          maxOutputTokens: extractionQuality === "fast" ? 4096 : 8192
        }
      };
      const res = await __ugCallGeminiStage3Pool(keys, geminiPayload, {
        preferredSlotId,
        requestedModel: String(body.model || "").trim(),
        maxRetries: body.maxRetries,
        timeoutMs: body.requestTimeoutMs,
        extractionQuality
      });
      if (!res.ok) {
        return jsonResp({
          ok: false,
          error: __ugRedactWorkerSecrets(res.error || "Gemini extraction failed"),
          status: res.status || 503,
          retriesUsed: res.retriesUsed || 0,
          retryAfterSec: res.retryAfterSec || 4,
          pool: __ugBuildSafePoolSnapshot()
        }, res.status || 503, baseCorsHeaders, res.retryAfterSec ? { "Retry-After": String(res.retryAfterSec) } : {});
      }
      const parsed = __ugExtractJsonFromGeminiBody(res.bodyText);
      const rawQs = Array.isArray(parsed && parsed.questions) ? parsed.questions : [];
      const croppedImages = Array.isArray(body.croppedImages) ? body.croppedImages : [];
      let cropIdx = 0;
      const questions = rawQs.map(
        (rq, idx) => __ugNormQuestion(rq, {
          section: parsed && parsed.pageSection || section,
          pageNumber: rq.pageNumber || pageNumber,
          idx,
          croppedImages: rq.hasVisualAsset && cropIdx < croppedImages.length ? [croppedImages[cropIdx++]] : []
        })
      );
      return jsonResp({
        ok: true,
        pageNumber,
        pageNumbers,
        modelUsed: res.modelId,
        slotId: res.slotId,
        keySlot: `${res.slotId}/${res.totalKeys}`,
        retriesUsed: res.retriesUsed,
        latencyMs: res.latencyMs,
        count: questions.length,
        questions,
        metrics: __ugStage3State.metrics
      }, 200, baseCorsHeaders, {
        "Cache-Control": "no-store",
        "X-UG-Model-Used": res.modelId,
        "X-UG-Key-Slot": `${res.slotId}/${res.totalKeys}`,
        "X-UG-Latency-Ms": String(res.latencyMs)
      });
    } catch (err) {
      return jsonResp({ ok: false, error: __ugRedactWorkerSecrets(err && err.message ? err.message : err) }, 500, baseCorsHeaders);
    }
  }
  if (url.pathname === "/api/pdf-extract/translate-solve" || url.pathname === "/api/pdf-extract/master-solve") {
    const qs = Array.isArray(body.questions) ? body.questions : [];
    if (!qs.length || qs.length > 25) {
      return jsonResp({ ok: false, error: "questions array must contain between 1 and 25 items per batch." }, 400, baseCorsHeaders);
    }
    const targetMode = String(body.targetMode || "bilingual").toLowerCase();
    if (!STAGE3_LIMITS.allowedLanguages.includes(targetMode)) {
      return jsonResp({ ok: false, error: "Invalid targetMode." }, 400, baseCorsHeaders);
    }
    const taskMode = String(body.taskMode || "master_solve").toLowerCase();
    const verifyReview = body.verifyReview !== false;
    const includeShortTrick = body.includeShortTrick !== false;
    try {
      const batchSlice = qs.slice(0, 12);
      const runSolvePass = /* @__PURE__ */ __name(async (targetList, qualityHint, passSlotHint) => {
        const compactInput = targetList.map((q, idx) => ({
          idx,
          id: String(q.id || `q_${idx}`),
          questionHi: q.questionHi || "",
          questionEn: q.questionEn || "",
          options: Array.isArray(q.options) ? q.options : ["", "", "", ""],
          optionsHi: Array.isArray(q.optionsHi) ? q.optionsHi : void 0,
          optionsEn: Array.isArray(q.optionsEn) ? q.optionsEn : void 0,
          answer: q.answer || "",
          reviewRequired: Boolean(q.reviewRequired || !q.answer),
          hasTableHtml: /<table\b/i.test(`${q.questionHi || ""} ${q.questionEn || ""}`),
          hasImageAttached: Boolean(q.image || (Array.isArray(q.optionImages) && q.optionImages.some(Boolean)))
        }));
        const masterRules = [
          `You are India's Top RRB/SSC Exam Master Verifier & Bilingual Solver Engine (Mode: ${taskMode}, Language: ${targetMode}).`,
          "CRITICAL 1-PASS COMPLETION MISSION: Return an output object inside `items` for EVERY SINGLE input item, preserving BOTH `idx` (exact integer) AND `id` (exact string)!",
          '1. BILINGUAL QUESTIONS & OPTIONS (ZERO DUPLICATION): Ensure `questionHi` is pure Unicode Hindi and `questionEn` is clean English. Return `optionsHi[4]` and `optionsEn[4]`. Keep pure numbers/currency/codes identical (NO `29 m / 29 m`). Preserve HTML <table> markup verbatim.',
          "2. INDEPENDENT ANSWER SOLVING & VERIFICATION (CRITICAL): For EVERY question (especially when `reviewRequired=true` or `answer=\"\"`), SOLVE it rigorously step-by-step from scratch! Return `verifiedAnswer` as a SINGLE uppercase letter \"A\", \"B\", \"C\", or \"D\", `verificationConfidence` (0.92-0.99 for all solvable questions), and `verificationReason`. NEVER leave `verifiedAnswer` empty on any text, math, reasoning, direction-sense, series, table, science, or GK question!",
          "3. AUTO-DETECT REAL VISUAL NECESSITY (`needsVisualDiagram`): Set `needsVisualDiagram: false` for ALL text questions, direction-sense problems, symbol/letter series, GK/Science questions, AND HTML `<table>` / Match-the-Columns questions (so duplicate/fake image warnings are auto-removed!). Set `needsVisualDiagram: true` ONLY if the question genuinely requires a drawn geometric figure, circuit, brazed joint, graph, or mirror-image that is not text/table.",
          includeShortTrick ? "4. BILINGUAL MASTER APPROACH SOLUTIONS (MANDATORY \u2014 BOTH `solutionHi` AND `solutionEn`): Return clear step-by-step calculation + short trick + final verified option in BOTH `solutionHi` (Hindi) and `solutionEn` (English)." : "4. Return step-by-step solutions in BOTH `solutionHi` and `solutionEn`.",
          'Return STRICT JSON ONLY: {"items":[{"idx":0,"id":"","questionHi":"","questionEn":"","optionsHi":["","","",""],"optionsEn":["","","",""],"verifiedAnswer":"A","verificationConfidence":0.96,"verificationReason":"","needsVisualDiagram":false,"solutionHi":"","solutionEn":""}]}',
          "INPUT:\n" + JSON.stringify(compactInput)
        ].join("\n");
        const res = await __ugCallGeminiStage3Pool(keys, {
          contents: [{ role: "user", parts: [{ text: masterRules }] }],
          generationConfig: { temperature: 0.08, responseMimeType: "application/json", maxOutputTokens: 8192 }
        }, {
          preferredSlotId: passSlotHint,
          requestedModel: String(body.model || "").trim(),
          maxRetries: body.maxRetries,
          timeoutMs: body.requestTimeoutMs,
          extractionQuality: qualityHint
        });
        if (!res.ok) return { ok: false, res, items: [] };
        const parsed = __ugExtractJsonFromGeminiBody(res.bodyText);
        const arr = Array.isArray(parsed && parsed.items) ? parsed.items : Array.isArray(parsed && parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : [];
        return { ok: true, res, items: arr };
      }, "runSolvePass");

      const firstQuality = body.extractionQuality || (taskMode === "complete_review" ? "high" : "balanced");
      const pass1 = await runSolvePass(batchSlice, firstQuality, preferredSlotId);
      if (!pass1.ok) {
        return jsonResp({ ok: false, error: pass1.res && pass1.res.error || "Master solve failed", status: pass1.res && pass1.res.status }, pass1.res && pass1.res.status || 503, baseCorsHeaders);
      }

      const matchMapById = /* @__PURE__ */ new Map();
      const matchMapByIdx = /* @__PURE__ */ new Map();
      const ingestPassItems = /* @__PURE__ */ __name((arr, origList) => {
        arr.forEach((it, pos) => {
          if (!it || typeof it !== "object") return;
          if (it.id != null && String(it.id).trim()) matchMapById.set(String(it.id).trim(), it);
          if (it.idx != null && Number.isInteger(Number(it.idx)) && origList[Number(it.idx)]) {
            matchMapByIdx.set(String(origList[Number(it.idx)].id || Number(it.idx)), it);
          } else if (arr.length === origList.length && origList[pos]) {
            matchMapByIdx.set(String(origList[pos].id || pos), it);
          }
        });
      }, "ingestPassItems");
      ingestPassItems(pass1.items, batchSlice);

      // Server-side instant auto-retry for any item missed or still unverified on Pass 1 -> Guarantees 1-Pass Completion!
      const missedForRetry = batchSlice.filter((q, idx) => {
        const keyId = String(q.id || `q_${idx}`);
        const hit = matchMapById.get(keyId) || matchMapByIdx.get(keyId);
        if (!hit) return true;
        if (verifyReview && !__ugNormAnswer(hit.verifiedAnswer) && !__ugMatchSolutionAnswer(hit.solutionHi || hit.solutionEn || "", q.options)) {
          return true;
        }
        return false;
      });
      if (missedForRetry.length > 0 && missedForRetry.length < batchSlice.length) {
        const pass2 = await runSolvePass(missedForRetry, "high", null).catch(() => ({ ok: false, items: [] }));
        if (pass2.ok && pass2.items.length) ingestPassItems(pass2.items, missedForRetry);
      }

      let resolvedCount = 0;
      let dedupedImagesCount = 0;
      const updated = qs.map((q, qIdx) => {
        const keyId = String(q.id || `q_${qIdx}`);
        const tr = matchMapById.get(keyId) || matchMapByIdx.get(keyId);
        if (!tr) return q;
        const cleanHi = __ugFixHindi(__ugCleanReadableMath(__ugPipeTablesToHtml(tr.questionHi || q.questionHi || "")));
        const cleanEn = __ugCleanReadableMath(__ugPipeTablesToHtml(tr.questionEn || q.questionEn || ""));
        const baseOpts = Array.isArray(q.options) ? q.options : ["", "", "", ""];
        const cleanOptsHi = Array.isArray(tr.optionsHi) && tr.optionsHi.length === 4 ? tr.optionsHi.map((o, i) => __ugFixHindi(__ugCleanReadableMath(o || q.optionsHi && q.optionsHi[i] || baseOpts[i] || ""))) : Array.isArray(q.optionsHi) && q.optionsHi.length === 4 ? q.optionsHi : baseOpts.map((o) => __ugFixHindi(__ugCleanReadableMath(o)));
        const cleanOptsEn = Array.isArray(tr.optionsEn) && tr.optionsEn.length === 4 ? tr.optionsEn.map((o, i) => __ugCleanReadableMath(o || q.optionsEn && q.optionsEn[i] || baseOpts[i] || "")) : Array.isArray(q.optionsEn) && q.optionsEn.length === 4 ? q.optionsEn : baseOpts.map((o) => __ugCleanReadableMath(o));
        const mergedBilingualOpts = [0, 1, 2, 3].map((i) => __ugFormatBilingualOption(cleanOptsHi[i], cleanOptsEn[i], baseOpts[i]));
        const cleanSolHi = __ugFixHindi(__ugCleanReadableMath(tr.solutionHi || tr.solution || q.solutionHi || ""));
        const cleanSolEn = __ugCleanReadableMath(tr.solutionEn || q.solutionEn || "");
        const mergedSol = cleanSolHi && cleanSolEn ? `\u{1F1EE}\u{1F1F3} [\u0939\u093F\u0928\u094D\u0926\u0940 Master Solution]
${cleanSolHi}

\u{1F1EC}\u{1F1E7} [English Master Solution]
${cleanSolEn}` : cleanSolHi || cleanSolEn || __ugFixHindi(__ugCleanReadableMath(q.solution || ""));

        // Auto-detect & remove duplicate/false visual images (HTML tables, pure text, symbol series)
        const hasOptImgs = Array.isArray(q.optionImages) && q.optionImages.some(Boolean);
        const autoDropVisual = tr.needsVisualDiagram === false || __ugShouldSuppressDuplicateOrFalseVisual(cleanHi, cleanEn, q.visualDescription, hasOptImgs);
        let nextHasVisual = autoDropVisual ? false : Boolean(q.hasVisualAsset || q.image || hasOptImgs);
        let nextImage = autoDropVisual ? "" : (hasOptImgs && !/\b(?:question\s*figure|\u092A\u094D\u0930\u0936\u094D\u0928\s*\u0906\u0915\u0943\u0924\u093F)\b/i.test(`${cleanHi} ${cleanEn}`) ? "" : (q.image || ""));
        let nextVisualBbox = autoDropVisual ? void 0 : q.visualBbox;
        if (autoDropVisual && (q.image || q.hasVisualAsset)) dedupedImagesCount++;

        let nextAnswer = __ugNormAnswer(q.answer);
        let nextReview = Boolean(q.reviewRequired);
        let nextConf = Number(q.confidence || 0.45);
        let nextEvidence = q.answerEvidence || { source: "unverified", detail: "" };
        let nextReasons = Array.isArray(q.reviewReasons) ? q.reviewReasons.filter((r) => !(autoDropVisual && /visual|diagram|crop/i.test(String(r)))) : [];

        if (verifyReview && (!nextAnswer || nextReview)) {
          const solvedAns = __ugNormAnswer(tr.verifiedAnswer) || __ugMatchSolutionAnswer(cleanSolHi, cleanOptsHi) || __ugMatchSolutionAnswer(cleanSolEn, cleanOptsEn) || nextAnswer;
          const solvedConf = typeof tr.verificationConfidence === "number" ? Math.max(0, Math.min(1, tr.verificationConfidence)) : solvedAns ? 0.95 : 0.45;
          const hasAll4 = (mergedBilingualOpts.length === 4 && mergedBilingualOpts.every((o) => String(o || "").trim())) || hasOptImgs;
          if (solvedAns && (solvedConf >= 0.72 || taskMode === "complete_review")) {
            nextAnswer = solvedAns;
            nextConf = Number(Math.max(nextConf, solvedConf, 0.92).toFixed(3));
            nextEvidence = {
              source: "ai_master_verified",
              detail: String(tr.verificationReason || `Verified via Gemini 1-Pass Master Solver (Option ${solvedAns})`)
            };
            if (hasAll4 && !q.isDuplicate) {
              nextReview = false;
              nextReasons = [];
              resolvedCount++;
            }
          }
        } else if (!nextReview) {
          resolvedCount++;
        }

        return Object.assign({}, q, {
          questionHi: cleanHi,
          questionEn: cleanEn,
          options: mergedBilingualOpts,
          optionsHi: cleanOptsHi,
          optionsEn: cleanOptsEn,
          answer: nextAnswer,
          confidence: nextConf,
          reviewRequired: nextReview,
          hasVisualAsset: nextHasVisual,
          image: nextImage,
          visualBbox: nextVisualBbox,
          answerEvidence: nextEvidence,
          reviewReasons: nextReasons,
          solutionHi: cleanSolHi,
          solutionEn: cleanSolEn,
          solution: mergedSol
        });
      });
      const res = pass1.res;
      return jsonResp(
        {
          ok: true,
          taskMode,
          modelUsed: res.modelId,
          slotId: res.slotId,
          keySlot: `${res.slotId}/${res.totalKeys}`,
          retriesUsed: res.retriesUsed,
          latencyMs: res.latencyMs,
          count: updated.length,
          resolvedCount,
          dedupedImagesCount,
          questions: updated
        },
        200,
        baseCorsHeaders,
        {
          "Cache-Control": "no-store",
          "X-UG-Model-Used": res.modelId,
          "X-UG-Key-Slot": `${res.slotId}/${res.totalKeys}`
        }
      );
    } catch (err) {
      return jsonResp({ ok: false, error: __ugRedactWorkerSecrets(err && err.message ? err.message : err) }, 500, baseCorsHeaders);
    }
  }
  return jsonResp({ ok: false, error: "Route not found" }, 404, baseCorsHeaders);
}
__name(handlePdfExtractorRoutes, "handlePdfExtractorRoutes");
__name2(handlePdfExtractorRoutes, "handlePdfExtractorRoutes");

// ==================== PERMANENT OFFICIAL UNLIMITED GYAN LOGO SERVING (/official-logo) ====================
function decodeDataUriToBinary(dataUri) {
  const m = String(dataUri || "").trim().match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|x-icon));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  const b64 = m[2].replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}
__name(decodeDataUriToBinary, "decodeDataUriToBinary");
__name2(decodeDataUriToBinary, "decodeDataUriToBinary");

async function fetchExternalImageAsBinary(imgUrl) {
  if (!imgUrl || !/^https?:\/\//i.test(imgUrl)) return null;
  const r = await fetch(imgUrl, { method: "GET", cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null);
  if (!r || !r.ok) return null;
  const ct = String(r.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.startsWith("image/") || ct.includes("svg")) return null;
  const buf = await r.arrayBuffer();
  if (!buf || buf.byteLength < 200) return null;
  return { mime: ct.split(";")[0].trim(), bytes: new Uint8Array(buf) };
}
__name(fetchExternalImageAsBinary, "fetchExternalImageAsBinary");
__name2(fetchExternalImageAsBinary, "fetchExternalImageAsBinary");

function extractOfficialLogoSourceFromBundleRaw(rawBundleStr) {
  const txt = String(rawBundleStr || "").replace(/\\\//g, "/");
  if (!txt) return "";

  // 1. Prefer raster base64 data:image/(png|jpeg|webp) near brand/logo keywords
  const dataRe = /data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{1200,}/gi;
  let bestData = "";
  let bestDataScore = -1;
  let dm;
  while ((dm = dataRe.exec(txt)) !== null) {
    const val = dm[0];
    if (val.length > 650000) continue;
    const around = txt.slice(Math.max(0, dm.index - 260), Math.min(txt.length, dm.index + 260)).toLowerCase();
    let score = 10;
    if (/unlimited|gyan|brand|logo|emblem|aside|sidebar|header/.test(around)) score += 60;
    if (/qr|upi|paytm|gpay|banner|sample|question/.test(around)) score -= 40;
    if (score > bestDataScore) {
      bestDataScore = score;
      bestData = val;
    }
  }
  if (bestData) return bestData;

  // 2. Otherwise search for official HTTPS raster image URLs in bundle
  const urlRe = /https:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g;
  let bestUrl = "";
  let bestUrlScore = -1;
  let um;
  while ((um = urlRe.exec(txt)) !== null) {
    const u = um[0].replace(/["'\\),;]+$/g, "");
    if (!/(?:\.(?:png|jpe?g|webp)(?:\?|$)|firebasestorage\.googleapis\.com|i\.ibb\.co|postimg\.cc|imgur\.com|lh3\.googleusercontent\.com|raw\.githubusercontent\.com)/i.test(u)) continue;
    if (/\.svg(?:\?|$)|cdnjs|jsdelivr|unpkg|fonts\.gstatic|razorpay/i.test(u)) continue;
    const around = txt.slice(Math.max(0, um.index - 260), Math.min(txt.length, um.index + 260)).toLowerCase();
    let score = 10;
    if (/unlimited|gyan|logo|brand|emblem|aside|sidebar/.test(around + " " + u.toLowerCase())) score += 80;
    if (/qr|upi|sample|banner/.test(around + " " + u.toLowerCase())) score -= 40;
    if (score > bestUrlScore) {
      bestUrlScore = score;
      bestUrl = u;
    }
  }
  return bestUrl;
}
__name(extractOfficialLogoSourceFromBundleRaw, "extractOfficialLogoSourceFromBundleRaw");
__name2(extractOfficialLogoSourceFromBundleRaw, "extractOfficialLogoSourceFromBundleRaw");

async function handleOfficialBrandLogo(request, env, ctx, url, corsHeaders) {
  const bypass = url.searchParams.has("fresh") || url.searchParams.has("nocache");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request("https://ug-edge-cache.internal/official-logo-v1", { method: "GET" });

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

  function makeLogoResp(bytes, mime, sourceTag) {
    const resp = new Response(bytes, {
      status: 200,
      headers: Object.assign({}, corsHeaders, {
        "Content-Type": mime || "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
        "X-UG-Logo-Source": sourceTag,
        "X-UG-Edge-Cache": "MISS-STORED"
      })
    });
    if (cache && ctx && typeof ctx.waitUntil === "function") {
      try { ctx.waitUntil(cache.put(cacheKey, resp.clone())); } catch (e) {}
    }
    return resp;
  }

  // Tier 1: Direct official static image file in GitHub/Assets (/logo.png, /logo.webp, /logo.jpg)
  if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
    const assetCandidates = ["/logo.png", "/logo.webp", "/logo.jpg", "/unlimited-gyan-logo.png"];
    for (let i = 0; i < assetCandidates.length; i++) {
      try {
        const aResp = await env.ASSETS.fetch(new Request(url.origin + assetCandidates[i], { method: "GET" }));
        const ct = String(aResp.headers.get("Content-Type") || "").toLowerCase();
        if (aResp.ok && ct.startsWith("image/") && !ct.includes("svg")) {
          const ab = await aResp.arrayBuffer();
          if (ab && ab.byteLength > 200) return makeLogoResp(new Uint8Array(ab), ct.split(";")[0].trim(), "assets:" + assetCandidates[i]);
        }
      } catch (eA) {}
    }
  }

  // Tier 2: Official logo saved in Firestore public settings/brand_logo (auto-synced by Master)
  try {
    const brandDoc = await fetchPublicDirectoryDoc(env, "settings", "brand_logo");
    const savedSrc = String(brandDoc && (brandDoc.logoSrc || brandDoc.logoUrl || brandDoc.dataUrl) || "").trim();
    if (savedSrc) {
      const bin = savedSrc.startsWith("data:image/") ? decodeDataUriToBinary(savedSrc) : await fetchExternalImageAsBinary(savedSrc);
      if (bin && bin.bytes && bin.bytes.byteLength > 200) {
        return makeLogoResp(bin.bytes, bin.mime, "firestore:settings/brand_logo");
      }
    }
  } catch (eB) {}

  // Tier 3: Automatic zero-config extraction directly from uploaded live Base Website (cloud_code_bundle)
  try {
    const manRes = await fetchBundleDocDirectNoCache(env, "manifest", null);
    if (manRes.ok && manRes.data && Number(manRes.data.chunkCount) > 0) {
      const cnt = Math.min(8, Number(manRes.data.chunkCount));
      const jobs = [];
      for (let i = 0; i < cnt; i++) jobs.push(fetchBundleDocDirectNoCache(env, "chunk_" + i, null));
      const chunks = await Promise.all(jobs);
      const joined = chunks.map((c) => (c && c.ok && c.data && typeof c.data.data === "string") ? c.data.data : "").join("");
      const foundSrc = extractOfficialLogoSourceFromBundleRaw(joined);
      if (foundSrc) {
        const bin = foundSrc.startsWith("data:image/") ? decodeDataUriToBinary(foundSrc) : await fetchExternalImageAsBinary(foundSrc);
        if (bin && bin.bytes && bin.bytes.byteLength > 200) {
          return makeLogoResp(bin.bytes, bin.mime, "bundle-auto-extracted");
        }
      }
    }
  } catch (eC) {}

  return new Response(null, { status: 404, headers: Object.assign({}, corsHeaders, { "Cache-Control": "no-store" }) });
}
__name(handleOfficialBrandLogo, "handleOfficialBrandLogo");
__name2(handleOfficialBrandLogo, "handleOfficialBrandLogo");

// ==================== WORKER MAIN FETCH HANDLER ====================
var worker_default = {
  async fetch(request, env, ctx) {
    const corsHeaders = buildCorsHeaders(request);
    try {
      const url = new URL(request.url);
      const pathname = url.pathname || "/";
      if (pathname.startsWith("/__/auth/") || pathname.startsWith("/__/firebase/")) {
        return await handleFirebaseAuthReverseProxy(request, env, url);
      }
      if (pathname.startsWith("/api/pdf-extract/")) {
        return await handlePdfExtractorRoutes(request, env, corsHeaders);
      }
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      const projectId = String(env && env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
      if (request.method === "GET") {
        if (pathname === "/official-logo" || pathname === "/favicon.ico") {
          return await handleOfficialBrandLogo(request, env, ctx, url, corsHeaders);
        }
        if (pathname.startsWith("/fs/")) return await handleEdgeFirestore(request, env, ctx, url, corsHeaders);
        if (pathname === "/auth/otp-diag" || pathname === "/api/auth/otp-diag") {
          const [sa, s2fA, s2fB, s2fTpl, sf2, brv, rsd, gas, fromEm] = await Promise.all([
            loadFirebaseServiceAccount(env),
            resolveEnvString(env && env.SMS_2FACTOR_API_KEY),
            resolveEnvString(env && env.TWOFACTOR_API_KEY),
            resolveEnvString(env && env.SMS_2FACTOR_TEMPLATE),
            resolveEnvString(env && env.FAST2SMS_API_KEY),
            resolveEnvString(env && env.BREVO_API_KEY),
            resolveEnvString(env && env.RESEND_API_KEY),
            resolveEnvString(env && env.GMAIL_OTP_WEBHOOK_URL),
            resolveEnvString(env && env.EMAIL_FROM)
          ]);
          const twoFactorKey = (s2fA || s2fB || "").trim();
          const twoFactorCustomDltTpl = !isTwoFactorNonDltVoiceRiskTemplate(s2fTpl);
          let twoFactorBalance = null;
          if (twoFactorKey) {
            try {
              const balResp = await fetch("https://2factor.in/API/V1/" + encodeURIComponent(twoFactorKey) + "/BAL/SMS", { method: "GET" });
              twoFactorBalance = await balResp.json().catch(() => ({ Status: "Error", Details: "HTTP " + balResp.status }));
            } catch (e) {
              twoFactorBalance = { Status: "Error", Details: String(e && e.message || e) };
            }
          }
          return jsonResp({
            ok: true,
            workerVersion: WORKER_VERSION,
            firebaseServiceAccountReady: !!sa,
            voiceCallHardBlocked: true,
            fast2smsConfigured: !!(sf2 && sf2.trim()),
            twoFactorConfigured: !!twoFactorKey,
            twoFactorDltTemplateName: s2fTpl ? s2fTpl.trim() : "(NOT SET — Voice Call Blocked!)",
            twoFactorSmsOnlySafe: twoFactorCustomDltTpl,
            twoFactorSmsBalanceCheck: twoFactorBalance,
            emailOtpProvider: gas ? "Gmail-Relay" : rsd ? "Resend" : brv ? "Brevo" : "NOT_CONFIGURED",
            emailFromConfigured: !!(fromEm && fromEm.trim())
          }, 200, corsHeaders, { "Cache-Control": "no-store" });
        }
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
          const savedPct = fullBytes > 0 && stuDiag.ok && !stuDiag.fallbackToFull ? Math.max(0, Math.round((fullBytes - stuBytes) / fullBytes * 100)) : 0;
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
          const cacheKey = new Request("https://ug-edge-cache.internal/shield-v72/" + projectId + "/" + reqTier + "/v" + reqVer, { method: "GET" });
          if (!bypass && cache) {
            try {
              const hit = await cache.match(cacheKey);
              if (hit) {
                const h = new Headers(hit.headers);
                Object.keys(corsHeaders).forEach((k) => h.set(k, corsHeaders[k]));
                h.set("X-UG-Edge-Cache", "HIT");
                return new Response(hit.body, { status: hit.status, headers: h });
              }
            } catch (e) {
            }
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
            try {
              ctx.waitUntil(cache.put(cacheKey, response.clone()));
            } catch (e) {
            }
          }
          return response;
        }
        if (pathname === "/health" || pathname === "/api/health") {
          const [keyInfo2, sa, s2fA, s2fB, s2fTpl, sf2, sm9, gasUrl, rsd, brv, soFlag] = await Promise.all([
            collectAll20Keys(env, null, null),
            loadFirebaseServiceAccount(env),
            resolveEnvString(env && env.SMS_2FACTOR_API_KEY),
            resolveEnvString(env && env.TWOFACTOR_API_KEY),
            resolveEnvString(env && env.SMS_2FACTOR_TEMPLATE),
            resolveEnvString(env && env.FAST2SMS_API_KEY),
            resolveEnvString(env && env.MSG91_AUTH_KEY),
            resolveEnvString(env && env.GMAIL_OTP_WEBHOOK_URL),
            resolveEnvString(env && env.RESEND_API_KEY),
            resolveEnvString(env && env.BREVO_API_KEY),
            resolveEnvString(env && env.SAME_ORIGIN_GOOGLE_AUTH)
          ]);
          const s2f = s2fA || s2fB;
          const lb = {};
          modelSpeedMap.forEach((v, k) => {
            lb[k] = v + "ms";
          });
          const now = Date.now();
          let quarantined403 = 0;
          keyDead403Map.forEach((exp) => {
            if (exp > now) quarantined403++;
          });
          const mobileProvider = (sf2 && sf2.trim()) ? "Fast2SMS" : (sm9 && sm9.trim()) ? "MSG91" : (s2f && !isTwoFactorNonDltVoiceRiskTemplate(s2fTpl)) ? "2Factor-DLT-SMS" : (s2f ? "2Factor (Voice-Blocked: Set DLT Template or Fast2SMS)" : "NOT_CONFIGURED");
          const emailProvider = gasUrl ? "Gmail-Relay (Free)" : rsd ? "Resend" : brv ? "Brevo" : "NOT_CONFIGURED";
          return jsonResp(
            {
              ok: true,
              healthy: true,
              status: "ok",
              version: WORKER_VERSION,
              workerHost: url.host,
              cors: "ENABLED",
              assetsBound: !!(env && env.ASSETS),
              firebaseServiceAccountReady: !!sa,
              mobileOtpReady: mobileProvider !== "NOT_CONFIGURED",
              mobileOtpProvider: mobileProvider,
              mobileSmsDltTemplateConfigured: !!(s2fTpl && s2fTpl.trim()),
              mobileDualEmailBackupReady: emailProvider !== "NOT_CONFIGURED",
              emailOtpReady: emailProvider !== "NOT_CONFIGURED",
              emailOtpProvider: emailProvider,
              sameOriginGoogleAuthReady: String(soFlag || "").trim().toLowerCase() === "true",
              keys: keyInfo2.keys.length,
              configuredServerKeys: keyInfo2.keys.length,
              quarantined403Keys: quarantined403,
              aizaKeysCount: keyInfo2.aizaCount,
              aq2026KeysCount: keyInfo2.aqCount,
              sub1sFastModels: SUB_1S_FAST_MODELS,
              routes: [
                "/__/auth/*",
                "/auth/send-otp (Dual: Mobile SMS + Free Email)",
                "/auth/verify-otp (Dual: Mobile + Email)",
                "/auth/send-email-otp",
                "/auth/verify-email-otp",
                "/api/pdf-extract/*",
                "/diagnose-shield",
                "/shield-bundle?tier=student",
                "/shield-bundle?tier=full",
                "/gt-ultra",
                "/studio-page",
                "/micro-q",
                "/stream",
                "/fs/",
                "/health",
                "/speed-20key",
                "/check-20keys"
              ],
              speedLeaderboard: lb
            },
            200,
            corsHeaders,
            { "Cache-Control": "no-store" }
          );
        }
        if (pathname === "/check-20keys" || pathname === "/api/check-20keys") {
          const keyInfo2 = await collectAll20Keys(env, null, null);
          if (!keyInfo2.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          const testModel = url.searchParams.get("model") || "gemini-3.5-flash-lite";
          const samplePayload = buildFastPayloadForModel({
            contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 24, temperature: 0 }
          }, testModel, 64);
          const results = await Promise.all(keyInfo2.keys.map(async (apiKey, idx) => {
            const t0 = Date.now();
            const ctrl = new AbortController();
            const tm = setTimeout(() => {
              try {
                ctrl.abort();
              } catch (e) {
              }
            }, 9e3);
            try {
              const gResp = await fetchGeminiWithVertexSmart(apiKey, idx, testModel, samplePayload, ":generateContent", ctrl.signal);
              clearTimeout(tm);
              const dt = Date.now() - t0;
              if (gResp.ok) {
                keyDead403Map.delete(idx);
                keyCooldownMap.delete(idx);
                return { slot: idx + 1, envName: keyInfo2.meta[idx].envName, mask: keyInfo2.meta[idx].mask, ok: true, status: 200, latencyMs: dt };
              }
              const errTxt = await gResp.text().catch(() => "");
              if (gResp.status === 401 || gResp.status === 403) {
                keyDead403Map.set(idx, Date.now() + 6 * 3600 * 1e3);
              }
              return { slot: idx + 1, envName: keyInfo2.meta[idx].envName, mask: keyInfo2.meta[idx].mask, ok: false, status: gResp.status, latencyMs: dt, note: errTxt.slice(0, 110) };
            } catch (e) {
              clearTimeout(tm);
              return { slot: idx + 1, envName: keyInfo2.meta[idx].envName, mask: keyInfo2.meta[idx].mask, ok: false, status: 503, latencyMs: Date.now() - t0, note: String(e && e.message || e) };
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
          const keyInfo2 = await collectAll20Keys(env, null, null);
          if (!keyInfo2.keys.length) return jsonResp({ ok: false, error: "No Gemini API Keys found" }, 500, corsHeaders);
          const samplePayload = {
            contents: [{ role: "user", parts: [{ text: 'Return ONLY JSON: {"ok":true}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32, temperature: 0 }
          };
          const bench = await Promise.all(SUB_1S_FAST_MODELS.map(async (m, idx) => {
            const t0 = Date.now();
            const r = await callGeminiPinned20Key(keyInfo2.keys, m, samplePayload, idx % keyInfo2.keys.length, { tokenCap: 64, firstTimeoutMs: 1e4, maxAttempts: 3 });
            return { model: m, ok: r.ok, latencyMs: Date.now() - t0, status: r.ok ? 200 : r.lastStatus, keySlot: r.ok ? r.keySlot + 1 : null };
          }));
          bench.sort((a, b) => a.ok === b.ok ? a.latencyMs - b.latencyMs : a.ok ? -1 : 1);
          return jsonResp(
            { ok: bench.some((b) => b.ok), version: WORKER_VERSION, configuredServerKeys: keyInfo2.keys.length, fastestLiveModel: bench[0] && bench[0].ok ? bench[0].model : null, bench },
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

      if (request.method !== "POST") return jsonResp({ error: "Method Not Allowed" }, 405, corsHeaders);
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";

      // ==================== SMART DUAL-CHANNEL OTP ROUTING (MOBILE SMS + FREE EMAIL OTP) ====================
      if (pathname === "/auth/send-otp" || pathname === "/auth/verify-otp" || pathname === "/auth/send-email-otp" || pathname === "/auth/verify-email-otp") {
        const rawOtpTxt = await request.text();
        let otpBody = {};
        try {
          otpBody = JSON.parse(rawOtpTxt || "{}");
        } catch (e) {
          return jsonResp({ ok: false, error: "Invalid JSON" }, 400, corsHeaders);
        }
        if (pathname === "/auth/send-email-otp") {
          return await handleAuthSendEmailOtp(env, otpBody, clientIp, corsHeaders);
        }
        if (pathname === "/auth/verify-email-otp") {
          return await handleAuthVerifyEmailOtp(env, otpBody, corsHeaders);
        }
        if (pathname === "/auth/send-otp") {
          const ch = String(otpBody.channel || otpBody.mode || "").toLowerCase();
          const hasEmail = String(otpBody.email || otpBody.target || "").trim().includes("@");
          if (ch === "email" || (hasEmail && ch !== "mobile")) {
            return await handleAuthSendEmailOtp(env, otpBody, clientIp, corsHeaders);
          }
          return await handleAuthSendOtp(env, otpBody, clientIp, corsHeaders);
        }
        if (pathname === "/auth/verify-otp") {
          const ch = String(otpBody.channel || otpBody.mode || "").toLowerCase();
          const hasEmail = String(otpBody.email || otpBody.target || "").trim().includes("@");
          let tkKind = "";
          try {
            const tk = String(otpBody.challengeToken || "");
            if (tk.includes(".")) tkKind = (decodeJwtJson(tk.split(".")[0]) || {}).k || "";
          } catch (e) {
          }
          if (tkKind === "em" || tkKind === "em_vfy" || ch === "email" || (hasEmail && ch !== "mobile")) {
            return await handleAuthVerifyEmailOtp(env, otpBody, corsHeaders);
          }
          return await handleAuthVerifyOtp(env, otpBody, corsHeaders);
        }
      }

      const maxRpm = Math.max(80, Number(env && env.RATE_LIMIT_PER_MIN || 800));
      const rl = checkEdgeRateLimit(clientIp, maxRpm);
      if (!rl.allowed) return jsonResp({ error: "Too Many Requests" }, 429, corsHeaders, { "Retry-After": String(rl.retryAfterSec) });
      const requireAuth = String(env && env.REQUIRE_AUTH || "false").toLowerCase() === "true";
      const authHeader = String(request.headers.get("Authorization") || "").trim();
      let verifiedUser = null;
      if (authHeader.startsWith("Bearer ")) {
        const chk = await verifyGoogleFirebaseIdToken(authHeader.slice(7).trim(), projectId);
        if (!chk.ok && requireAuth) return jsonResp({ error: "Auth Failed: " + chk.reason }, 401, corsHeaders);
        if (chk.ok) verifiedUser = chk;
      } else if (requireAuth) {
        return jsonResp({ error: "Unauthorized \u2014 Login required" }, 401, corsHeaders);
      }
      const rawText = await request.text();
      if (!rawText || !rawText.trim()) return jsonResp({ error: "Empty body" }, 400, corsHeaders);
      if (rawText.length > 14 * 1024 * 1024) return jsonResp({ error: "Payload too large" }, 413, corsHeaders);
      let reqBody;
      try {
        reqBody = JSON.parse(rawText);
      } catch (e) {
        return jsonResp({ error: "Invalid JSON body" }, 400, corsHeaders);
      }
      const keyInfo = await collectAll20Keys(env, request, reqBody);
      if (!keyInfo.keys.length) return jsonResp({ error: "Cloudflare Worker Secrets \u092E\u0947\u0902 \u0915\u094B\u0908 Gemini API Key \u0928\u0939\u0940\u0902 \u092E\u093F\u0932\u0940!" }, 500, corsHeaders);
      const norm = normalizeGeminiRequest(url, reqBody);
      const pinHdr = request.headers.get("X-UG-Key-Index");
      const pinnedIdx = pinHdr !== null && /^\d+$/.test(pinHdr.trim()) ? Number(pinHdr.trim()) : null;
      const isStudioPage = pathname === "/studio-page" || request.headers.get("X-UG-Studio-Page") === "1";
      const isMicroQ = pathname === "/micro-q" || request.headers.get("X-UG-Micro-Shard") === "1";
      const isGtUltra = pathname === "/gt-ultra" || request.headers.get("X-UG-GT-Ultra") === "1";

      let result;
      if (isStudioPage || isMicroQ || isGtUltra) {
        const tokenCap = isMicroQ ? 1024 : 8192;
        result = await callGeminiPinned20Key(keyInfo.keys, norm.requestedModel, norm.payload, pinnedIdx, {
          tokenCap,
          firstTimeoutMs: isMicroQ ? 12e3 : 22e3,
          retryTimeoutMs: 28e3,
          maxAttempts: Math.min(10, Math.max(4, keyInfo.keys.length))
        });
      } else {
        result = await callGeminiUltraRace(keyInfo.keys, norm.requestedModel, norm.payload, norm.isStream, pinnedIdx);
      }

      if (!result || !result.ok) {
        return jsonResp(
          {
            error: "AI Upstream Error",
            status: result && result.lastStatus || 503,
            modelTried: result && result.lastModelTried || norm.requestedModel || "",
            attempts: result && result.attempts || 0,
            detail: __ugRedactWorkerSecrets(result && result.lastErrText || "").slice(0, 320)
          },
          result && result.lastStatus || 503,
          corsHeaders,
          { "Cache-Control": "no-store" }
        );
      }

      const outHeaders = new Headers(result.response.headers);
      Object.keys(corsHeaders).forEach((k) => outHeaders.set(k, corsHeaders[k]));
      outHeaders.set("Cache-Control", "no-store");
      outHeaders.set("X-UG-Model-Used", String(result.modelId || ""));
      outHeaders.set("X-UG-Key-Slot", String((result.keySlot != null ? result.keySlot + 1 : 1) + "/" + (result.totalKeys || keyInfo.keys.length)));
      outHeaders.set("X-UG-Keys-Total", String(result.totalKeys || keyInfo.keys.length));
      outHeaders.set("X-UG-Latency-Ms", String(result.latencyMs || 0));
      outHeaders.set("X-UG-TTFB-Ms", String(result.ttfbMs || 0));
      if (isStudioPage) outHeaders.set("X-UG-Studio-Page", "1");
      if (isMicroQ) outHeaders.set("X-UG-Micro-Shard", "1");
      if (isGtUltra) outHeaders.set("X-UG-GT-Ultra", "1");

      return new Response(result.response.body, {
        status: result.response.status || 200,
        headers: outHeaders
      });
    } catch (err) {
      return jsonResp(
        { ok: false, error: __ugRedactWorkerSecrets(err && err.message ? err.message : String(err)) },
        500,
        corsHeaders,
        { "Cache-Control": "no-store" }
      );
    }
  }
};
export {
  worker_default as default
};
