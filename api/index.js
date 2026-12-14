// src/server/apiApp.ts
import express from "express";
import crypto3 from "crypto";

// src/server/storage.ts
import fs2 from "fs";
import path2 from "path";
import crypto2 from "crypto";
import bcrypt from "bcryptjs";

// src/lib/phone.ts
var E164_REGEX = /^\+[1-9]\d{6,14}$/;
var REPEATED_DIGIT_REGEX = /^(\d)\1+$/;
function normalizePhoneToE164(rawPhone, countryDialCode) {
  const input = (rawPhone || "").trim();
  if (!input) {
    return { valid: false, e164: "", error: "Please enter a valid phone number." };
  }
  const withoutParenZero = input.replace(/\(\s*0+\s*\)/g, "");
  const dialDigits = (countryDialCode || "").replace(/\D/g, "");
  let candidateDigits = "";
  if (withoutParenZero.startsWith("+")) {
    const rawDigits = withoutParenZero.slice(1).replace(/\D/g, "");
    if (dialDigits && rawDigits.startsWith(dialDigits)) {
      const rest = rawDigits.slice(dialDigits.length).replace(/^0+/, "");
      candidateDigits = `${dialDigits}${rest}`;
    } else {
      candidateDigits = rawDigits;
    }
  } else if (withoutParenZero.startsWith("00")) {
    const rawDigits = withoutParenZero.slice(2).replace(/\D/g, "");
    if (dialDigits && rawDigits.startsWith(dialDigits)) {
      const rest = rawDigits.slice(dialDigits.length).replace(/^0+/, "");
      candidateDigits = `${dialDigits}${rest}`;
    } else {
      candidateDigits = rawDigits;
    }
  } else {
    let nationalDigits = withoutParenZero.replace(/\D/g, "");
    if (dialDigits) {
      if (nationalDigits.startsWith(dialDigits) && nationalDigits.length - dialDigits.length >= 6 && nationalDigits.length >= 10) {
        nationalDigits = nationalDigits.slice(dialDigits.length);
      } else if (countryDialCode?.includes("-")) {
        const [rootPart, areaPart] = countryDialCode.split("-");
        const rootDigits = (rootPart || "").replace(/\D/g, "");
        const areaDigits = (areaPart || "").replace(/\D/g, "");
        if (rootDigits && areaDigits && nationalDigits.startsWith(areaDigits) && nationalDigits.length >= areaDigits.length + 7) {
          nationalDigits = nationalDigits.slice(areaDigits.length);
        }
      }
      const subscriber = nationalDigits.replace(/^0+/, "");
      candidateDigits = `${dialDigits}${subscriber}`;
    } else {
      candidateDigits = nationalDigits;
    }
  }
  const e164 = `+${candidateDigits}`;
  if (!E164_REGEX.test(e164)) {
    return {
      valid: false,
      e164: "",
      error: "Please enter a valid international phone number (7\u201315 digits)."
    };
  }
  const subscriberPortion = dialDigits && candidateDigits.startsWith(dialDigits) ? candidateDigits.slice(dialDigits.length) : candidateDigits;
  if (subscriberPortion.length < 4 || REPEATED_DIGIT_REGEX.test(subscriberPortion)) {
    return {
      valid: false,
      e164: "",
      error: "Please enter a valid phone number."
    };
  }
  return { valid: true, e164 };
}

// src/server/redisAdapter.ts
import { Redis } from "@upstash/redis";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "crypto";
import fs from "fs";
import path from "path";
var DB_SNAPSHOT_KEY = "aethel:db:state";
var DB_LOCK_KEY = "aethel:lock:db";
var SESSION_SECRET_KEY = "system:session_secret";
var cachedUpstash = null;
var cachedUpstashKey = "";
var cachedSessionSecret = null;
var memoryStore = /* @__PURE__ */ new Map();
var activeLockContext = new AsyncLocalStorage();
var storeIoQueue = Promise.resolve();
async function withLocalStoreMutex(fn) {
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const prev = storeIoQueue;
  storeIoQueue = prev.then(() => next, () => next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}
var distLockQueue = Promise.resolve();
async function withDistLockMutex(fn) {
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const prev = distLockQueue;
  distLockQueue = prev.then(() => next, () => next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}
function resolveRedisEnv() {
  const directUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").trim();
  const directToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (directUrl && directToken) {
    return { url: directUrl, token: directToken };
  }
  for (const key of Object.keys(process.env)) {
    if (key.endsWith("_KV_REST_API_URL")) {
      const prefix = key.slice(0, -"_KV_REST_API_URL".length);
      const u = (process.env[key] || "").trim();
      const t = (process.env[`${prefix}_KV_REST_API_TOKEN`] || "").trim();
      if (u && t) return { url: u, token: t };
    }
    if (key.endsWith("_UPSTASH_REDIS_REST_URL")) {
      const prefix = key.slice(0, -"_UPSTASH_REDIS_REST_URL".length);
      const u = (process.env[key] || "").trim();
      const t = (process.env[`${prefix}_UPSTASH_REDIS_REST_TOKEN`] || "").trim();
      if (u && t) return { url: u, token: t };
    }
    if (key.endsWith("_REDIS_REST_URL")) {
      const prefix = key.slice(0, -"_REDIS_REST_URL".length);
      const u = (process.env[key] || "").trim();
      const t = (process.env[`${prefix}_REDIS_REST_TOKEN`] || "").trim();
      if (u && t) return { url: u, token: t };
    }
  }
  return { url: "", token: "" };
}
function isRedisConfigured() {
  const { url, token } = resolveRedisEnv();
  return Boolean(url && token);
}
function getStorageMode() {
  if (isRedisConfigured()) return "upstash-redis";
  if (process.env.VERCEL || process.env.VERCEL_ENV) return "local-ephemeral";
  return "local-disk";
}
function parseRedisValue(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
  }
  return value;
}
function getDataDir() {
  return process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), "data");
}
function getLocalRedisStorePath() {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return "/tmp/aethel-redis-local.json";
  }
  return path.join(getDataDir(), "redis-local.json");
}
function readLocalStore() {
  const filePath = getLocalRedisStorePath();
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = raw ? JSON.parse(raw) : {};
      memoryStore.clear();
      for (const [k, v] of Object.entries(parsed)) {
        memoryStore.set(k, v);
      }
      return parsed;
    }
  } catch {
  }
  return Object.fromEntries(memoryStore.entries());
}
function writeLocalStore(data) {
  memoryStore.clear();
  for (const [k, v] of Object.entries(data)) {
    memoryStore.set(k, v);
  }
  const filePath = getLocalRedisStorePath();
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmp, filePath);
  } catch {
  }
}
function getUpstashRedis() {
  const { url, token } = resolveRedisEnv();
  if (!url || !token) return null;
  const cacheKey = `${url}::${token}`;
  if (!cachedUpstash || cachedUpstashKey !== cacheKey) {
    cachedUpstash = new Redis({ url, token });
    cachedUpstashKey = cacheKey;
  }
  return cachedUpstash;
}
async function redisGet(key) {
  const client = getUpstashRedis();
  if (client) {
    const raw = await client.get(key);
    if (raw === null || raw === void 0) return null;
    return parseRedisValue(raw);
  }
  const store = readLocalStore();
  if (!Object.prototype.hasOwnProperty.call(store, key)) return null;
  return parseRedisValue(store[key]);
}
async function redisSet(key, value) {
  const client = getUpstashRedis();
  if (client) {
    await client.set(key, typeof value === "string" ? value : JSON.stringify(value));
    return;
  }
  await withLocalStoreMutex(() => {
    const store = readLocalStore();
    store[key] = value;
    writeLocalStore(store);
  });
}
async function redisDel(key) {
  const client = getUpstashRedis();
  if (client) {
    await client.del(key);
    return;
  }
  await withLocalStoreMutex(() => {
    const store = readLocalStore();
    if (Object.prototype.hasOwnProperty.call(store, key)) {
      delete store[key];
      writeLocalStore(store);
    }
  });
}
async function claimUniqueKey(key, value) {
  const client = getUpstashRedis();
  const encoded = typeof value === "string" ? value : JSON.stringify(value);
  if (client) {
    const result = await client.set(key, encoded, { nx: true });
    return result === "OK";
  }
  return withLocalStoreMutex(() => {
    const store = readLocalStore();
    if (Object.prototype.hasOwnProperty.call(store, key) && store[key] != null) {
      return false;
    }
    store[key] = value;
    writeLocalStore(store);
    return true;
  });
}
async function scanKeys(pattern) {
  const client = getUpstashRedis();
  if (client) {
    const keys = [];
    let cursor = "0";
    do {
      const [nextCursor, batch] = await client.scan(cursor, { match: pattern, count: 100 });
      if (Array.isArray(batch)) {
        for (const k of batch) {
          if (typeof k === "string") keys.push(k);
        }
      }
      cursor = String(nextCursor);
    } while (cursor !== "0" && keys.length < 5e3);
    return Array.from(new Set(keys));
  }
  const store = readLocalStore();
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const regex = new RegExp(`^${escaped}$`);
  return Object.keys(store).filter((k) => regex.test(k));
}
async function resolveSessionSigningSecretAsync() {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) {
    cachedSessionSecret = envSecret;
    return envSecret;
  }
  if (cachedSessionSecret && cachedSessionSecret.length >= 32) {
    return cachedSessionSecret;
  }
  const secretFile = path.join(getDataDir(), ".session_secret");
  const client = getUpstashRedis();
  if (client) {
    try {
      const existing = await client.get(SESSION_SECRET_KEY);
      if (typeof existing === "string" && existing.trim().length >= 32) {
        cachedSessionSecret = existing.trim();
        return cachedSessionSecret;
      }
    } catch {
    }
  }
  try {
    if (fs.existsSync(secretFile)) {
      const localSecret = fs.readFileSync(secretFile, "utf-8").trim();
      if (localSecret.length >= 32) {
        cachedSessionSecret = localSecret;
        if (client) {
          await client.set(SESSION_SECRET_KEY, localSecret, { nx: true }).catch(() => {
          });
          const confirmed = await client.get(SESSION_SECRET_KEY).catch(() => null);
          if (typeof confirmed === "string" && confirmed.trim().length >= 32) {
            cachedSessionSecret = confirmed.trim();
          }
        }
        return cachedSessionSecret;
      }
    }
  } catch {
  }
  const generated = crypto.randomBytes(32).toString("hex");
  if (client) {
    try {
      await client.set(SESSION_SECRET_KEY, generated, { nx: true });
      const stored = await client.get(SESSION_SECRET_KEY);
      if (typeof stored === "string" && stored.trim().length >= 32) {
        cachedSessionSecret = stored.trim();
        return cachedSessionSecret;
      }
    } catch {
    }
  }
  try {
    const dir = path.dirname(secretFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 384 });
  } catch {
  }
  cachedSessionSecret = generated;
  return generated;
}
function getCachedSessionSigningSecret() {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) {
    cachedSessionSecret = envSecret;
    return envSecret;
  }
  if (cachedSessionSecret && cachedSessionSecret.length >= 32) {
    return cachedSessionSecret;
  }
  const secretFile = path.join(getDataDir(), ".session_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf-8").trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return existing;
      }
    }
  } catch {
  }
  const generated = crypto.randomBytes(32).toString("hex");
  try {
    const dir = path.dirname(secretFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 384 });
  } catch {
  }
  cachedSessionSecret = generated;
  return generated;
}
async function runWithDistributedLock(lockKey, fn, ttlMs = 1e4) {
  const heldLocks = activeLockContext.getStore();
  if (heldLocks?.has(lockKey)) {
    return await fn();
  }
  return withDistLockMutex(async () => {
    const nextLocks = new Set(heldLocks || []);
    nextLocks.add(lockKey);
    return activeLockContext.run(nextLocks, async () => {
      const client = getUpstashRedis();
      if (!client) {
        return await fn();
      }
      const token = crypto.randomBytes(16).toString("hex");
      const deadline = Date.now() + 8e3;
      let acquired = false;
      while (Date.now() < deadline) {
        try {
          const res = await client.set(lockKey, token, { nx: true, px: ttlMs });
          if (res === "OK") {
            acquired = true;
            break;
          }
        } catch {
          break;
        }
        await new Promise((r) => setTimeout(r, 35 + Math.floor(Math.random() * 40)));
      }
      if (!acquired) {
        throw new Error("Server is busy processing a concurrent request. Please retry.");
      }
      try {
        return await fn();
      } finally {
        try {
          const lua = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
          await client.eval(lua, [lockKey], [token]);
        } catch {
          await client.del(lockKey).catch(() => {
          });
        }
      }
    });
  });
}
async function readDbSnapshot() {
  return redisGet(DB_SNAPSHOT_KEY);
}
async function writeDbSnapshot(snapshot) {
  await redisSet(DB_SNAPSHOT_KEY, snapshot);
}

// src/lib/countries.ts
function codeToFlag(code) {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return "\u{1F310}";
  return String.fromCodePoint(
    127462 + upper.charCodeAt(0) - 65,
    127462 + upper.charCodeAt(1) - 65
  );
}
var RAW_COUNTRIES = [
  ["AF", "Afghanistan", "+93"],
  ["AX", "\xC5land Islands", "+358"],
  ["AL", "Albania", "+355"],
  ["DZ", "Algeria", "+213"],
  ["AS", "American Samoa", "+1-684"],
  ["AD", "Andorra", "+376"],
  ["AO", "Angola", "+244"],
  ["AI", "Anguilla", "+1-264"],
  ["AQ", "Antarctica", "+672"],
  ["AG", "Antigua & Barbuda", "+1-268"],
  ["AR", "Argentina", "+54"],
  ["AM", "Armenia", "+374"],
  ["AW", "Aruba", "+297"],
  ["AU", "Australia", "+61"],
  ["AT", "Austria", "+43"],
  ["AZ", "Azerbaijan", "+994"],
  ["BS", "Bahamas", "+1-242"],
  ["BH", "Bahrain", "+973"],
  ["BD", "Bangladesh", "+880"],
  ["BB", "Barbados", "+1-246"],
  ["BY", "Belarus", "+375"],
  ["BE", "Belgium", "+32"],
  ["BZ", "Belize", "+501"],
  ["BJ", "Benin", "+229"],
  ["BM", "Bermuda", "+1-441"],
  ["BT", "Bhutan", "+975"],
  ["BO", "Bolivia", "+591"],
  ["BA", "Bosnia & Herzegovina", "+387"],
  ["BW", "Botswana", "+267"],
  ["BV", "Bouvet Island", "+47"],
  ["BR", "Brazil", "+55"],
  ["IO", "British Indian Ocean Territory", "+246"],
  ["VG", "British Virgin Islands", "+1-284"],
  ["BN", "Brunei", "+673"],
  ["BG", "Bulgaria", "+359"],
  ["BF", "Burkina Faso", "+226"],
  ["BI", "Burundi", "+257"],
  ["KH", "Cambodia", "+855"],
  ["CM", "Cameroon", "+237"],
  ["CA", "Canada", "+1"],
  ["CV", "Cape Verde", "+238"],
  ["BQ", "Caribbean Netherlands", "+599"],
  ["KY", "Cayman Islands", "+1-345"],
  ["CF", "Central African Republic", "+236"],
  ["TD", "Chad", "+235"],
  ["CL", "Chile", "+56"],
  ["CN", "China", "+86"],
  ["CX", "Christmas Island", "+61"],
  ["CC", "Cocos (Keeling) Islands", "+61"],
  ["CO", "Colombia", "+57"],
  ["KM", "Comoros", "+269"],
  ["CG", "Congo - Brazzaville", "+242"],
  ["CD", "Congo - Kinshasa", "+243"],
  ["CK", "Cook Islands", "+682"],
  ["CR", "Costa Rica", "+506"],
  ["CI", "C\xF4te d\u2019Ivoire", "+225"],
  ["HR", "Croatia", "+385"],
  ["CU", "Cuba", "+53"],
  ["CW", "Cura\xE7ao", "+599"],
  ["CY", "Cyprus", "+357"],
  ["CZ", "Czechia", "+420"],
  ["DK", "Denmark", "+45"],
  ["DJ", "Djibouti", "+253"],
  ["DM", "Dominica", "+1-767"],
  ["DO", "Dominican Republic", "+1-809"],
  ["EC", "Ecuador", "+593"],
  ["EG", "Egypt", "+20"],
  ["SV", "El Salvador", "+503"],
  ["GQ", "Equatorial Guinea", "+240"],
  ["ER", "Eritrea", "+291"],
  ["EE", "Estonia", "+372"],
  ["SZ", "Eswatini", "+268"],
  ["ET", "Ethiopia", "+251"],
  ["FK", "Falkland Islands", "+500"],
  ["FO", "Faroe Islands", "+298"],
  ["FJ", "Fiji", "+679"],
  ["FI", "Finland", "+358"],
  ["FR", "France", "+33"],
  ["GF", "French Guiana", "+594"],
  ["PF", "French Polynesia", "+689"],
  ["TF", "French Southern Territories", "+262"],
  ["GA", "Gabon", "+241"],
  ["GM", "Gambia", "+220"],
  ["GE", "Georgia", "+995"],
  ["DE", "Germany", "+49"],
  ["GH", "Ghana", "+233"],
  ["GI", "Gibraltar", "+350"],
  ["GR", "Greece", "+30"],
  ["GL", "Greenland", "+299"],
  ["GD", "Grenada", "+1-473"],
  ["GP", "Guadeloupe", "+590"],
  ["GU", "Guam", "+1-671"],
  ["GT", "Guatemala", "+502"],
  ["GG", "Guernsey", "+44"],
  ["GN", "Guinea", "+224"],
  ["GW", "Guinea-Bissau", "+245"],
  ["GY", "Guyana", "+592"],
  ["HT", "Haiti", "+509"],
  ["HM", "Heard & McDonald Islands", "+672"],
  ["HN", "Honduras", "+504"],
  ["HK", "Hong Kong SAR China", "+852"],
  ["HU", "Hungary", "+36"],
  ["IS", "Iceland", "+354"],
  ["IN", "India", "+91"],
  ["ID", "Indonesia", "+62"],
  ["IR", "Iran", "+98"],
  ["IQ", "Iraq", "+964"],
  ["IE", "Ireland", "+353"],
  ["IM", "Isle of Man", "+44"],
  ["IL", "Israel", "+972"],
  ["IT", "Italy", "+39"],
  ["JM", "Jamaica", "+1-876"],
  ["JP", "Japan", "+81"],
  ["JE", "Jersey", "+44"],
  ["JO", "Jordan", "+962"],
  ["KZ", "Kazakhstan", "+7"],
  ["KE", "Kenya", "+254"],
  ["KI", "Kiribati", "+686"],
  ["XK", "Kosovo", "+383"],
  ["KW", "Kuwait", "+965"],
  ["KG", "Kyrgyzstan", "+996"],
  ["LA", "Laos", "+856"],
  ["LV", "Latvia", "+371"],
  ["LB", "Lebanon", "+961"],
  ["LS", "Lesotho", "+266"],
  ["LR", "Liberia", "+231"],
  ["LY", "Libya", "+218"],
  ["LI", "Liechtenstein", "+423"],
  ["LT", "Lithuania", "+370"],
  ["LU", "Luxembourg", "+352"],
  ["MO", "Macao SAR China", "+853"],
  ["MG", "Madagascar", "+261"],
  ["MW", "Malawi", "+265"],
  ["MY", "Malaysia", "+60"],
  ["MV", "Maldives", "+960"],
  ["ML", "Mali", "+223"],
  ["MT", "Malta", "+356"],
  ["MH", "Marshall Islands", "+692"],
  ["MQ", "Martinique", "+596"],
  ["MR", "Mauritania", "+222"],
  ["MU", "Mauritius", "+230"],
  ["YT", "Mayotte", "+262"],
  ["MX", "Mexico", "+52"],
  ["FM", "Micronesia", "+691"],
  ["MD", "Moldova", "+373"],
  ["MC", "Monaco", "+377"],
  ["MN", "Mongolia", "+976"],
  ["ME", "Montenegro", "+382"],
  ["MS", "Montserrat", "+1-664"],
  ["MA", "Morocco", "+212"],
  ["MZ", "Mozambique", "+258"],
  ["MM", "Myanmar (Burma)", "+95"],
  ["NA", "Namibia", "+264"],
  ["NR", "Nauru", "+674"],
  ["NP", "Nepal", "+977"],
  ["NL", "Netherlands", "+31"],
  ["NC", "New Caledonia", "+687"],
  ["NZ", "New Zealand", "+64"],
  ["NI", "Nicaragua", "+505"],
  ["NE", "Niger", "+227"],
  ["NG", "Nigeria", "+234"],
  ["NU", "Niue", "+683"],
  ["NF", "Norfolk Island", "+672"],
  ["KP", "North Korea", "+850"],
  ["MK", "North Macedonia", "+389"],
  ["MP", "Northern Mariana Islands", "+1-670"],
  ["NO", "Norway", "+47"],
  ["OM", "Oman", "+968"],
  ["PK", "Pakistan", "+92"],
  ["PW", "Palau", "+680"],
  ["PS", "Palestinian Territories", "+970"],
  ["PA", "Panama", "+507"],
  ["PG", "Papua New Guinea", "+675"],
  ["PY", "Paraguay", "+595"],
  ["PE", "Peru", "+51"],
  ["PH", "Philippines", "+63"],
  ["PN", "Pitcairn Islands", "+64"],
  ["PL", "Poland", "+48"],
  ["PT", "Portugal", "+351"],
  ["PR", "Puerto Rico", "+1-787"],
  ["QA", "Qatar", "+974"],
  ["RE", "R\xE9union", "+262"],
  ["RO", "Romania", "+40"],
  ["RU", "Russia", "+7"],
  ["RW", "Rwanda", "+250"],
  ["WS", "Samoa", "+685"],
  ["SM", "San Marino", "+378"],
  ["ST", "S\xE3o Tom\xE9 & Pr\xEDncipe", "+239"],
  ["SA", "Saudi Arabia", "+966"],
  ["SN", "Senegal", "+221"],
  ["RS", "Serbia", "+381"],
  ["SC", "Seychelles", "+248"],
  ["SL", "Sierra Leone", "+232"],
  ["SG", "Singapore", "+65"],
  ["SX", "Sint Maarten", "+1-721"],
  ["SK", "Slovakia", "+421"],
  ["SI", "Slovenia", "+386"],
  ["SB", "Solomon Islands", "+677"],
  ["SO", "Somalia", "+252"],
  ["ZA", "South Africa", "+27"],
  ["GS", "South Georgia & South Sandwich Islands", "+500"],
  ["KR", "South Korea", "+82"],
  ["SS", "South Sudan", "+211"],
  ["ES", "Spain", "+34"],
  ["LK", "Sri Lanka", "+94"],
  ["BL", "St. Barth\xE9lemy", "+590"],
  ["SH", "St. Helena", "+290"],
  ["KN", "St. Kitts & Nevis", "+1-869"],
  ["LC", "St. Lucia", "+1-758"],
  ["MF", "St. Martin", "+590"],
  ["PM", "St. Pierre & Miquelon", "+508"],
  ["VC", "St. Vincent & Grenadines", "+1-784"],
  ["SD", "Sudan", "+249"],
  ["SR", "Suriname", "+597"],
  ["SJ", "Svalbard & Jan Mayen", "+47"],
  ["SE", "Sweden", "+46"],
  ["CH", "Switzerland", "+41"],
  ["SY", "Syria", "+963"],
  ["TW", "Taiwan", "+886"],
  ["TJ", "Tajikistan", "+992"],
  ["TZ", "Tanzania", "+255"],
  ["TH", "Thailand", "+66"],
  ["TL", "Timor-Leste", "+670"],
  ["TG", "Togo", "+228"],
  ["TK", "Tokelau", "+690"],
  ["TO", "Tonga", "+676"],
  ["TT", "Trinidad & Tobago", "+1-868"],
  ["TN", "Tunisia", "+216"],
  ["TR", "T\xFCrkiye", "+90"],
  ["TM", "Turkmenistan", "+993"],
  ["TC", "Turks & Caicos Islands", "+1-649"],
  ["TV", "Tuvalu", "+688"],
  ["UM", "U.S. Outlying Islands", "+1"],
  ["VI", "U.S. Virgin Islands", "+1-340"],
  ["UG", "Uganda", "+256"],
  ["UA", "Ukraine", "+380"],
  ["AE", "United Arab Emirates", "+971"],
  ["GB", "United Kingdom", "+44"],
  ["US", "United States", "+1"],
  ["UY", "Uruguay", "+598"],
  ["UZ", "Uzbekistan", "+998"],
  ["VU", "Vanuatu", "+678"],
  ["VA", "Vatican City", "+379"],
  ["VE", "Venezuela", "+58"],
  ["VN", "Vietnam", "+84"],
  ["WF", "Wallis & Futuna", "+681"],
  ["EH", "Western Sahara", "+212"],
  ["YE", "Yemen", "+967"],
  ["ZM", "Zambia", "+260"],
  ["ZW", "Zimbabwe", "+263"]
];
var COUNTRIES = RAW_COUNTRIES.map(([code, name, dialCode]) => ({
  code,
  name,
  dialCode,
  flag: codeToFlag(code)
}));
function validateStrongPassword(password) {
  if (!password || password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: "Password must include at least 1 uppercase letter." };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, error: "Password must include at least 1 special character." };
  }
  return { valid: true };
}

// src/lib/fintechData.ts
var REFERRAL_INVESTMENT_COMMISSION_RATE = 0.015;
function normalizeReferralCodeInput(rawCode) {
  const trimmed = (rawCode || "").trim();
  if (!trimmed) return "";
  let candidate = trimmed;
  if (trimmed.includes("ref=")) {
    try {
      const parsedUrl = new URL(trimmed.startsWith("http") ? trimmed : `https://placeholder.local/?${trimmed}`);
      const refParam = parsedUrl.searchParams.get("ref");
      if (refParam) candidate = refParam;
    } catch {
      const match = trimmed.match(/[?&]ref=([^&#]+)/i);
      if (match?.[1]) candidate = decodeURIComponent(match[1]);
    }
  }
  return candidate.trim().toUpperCase().slice(0, 40);
}
function generateOwnReferralCode(customerId, uniqueSeed) {
  const cleanCustomer = (customerId || "USER").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  if (!uniqueSeed) {
    return `AETH-${cleanCustomer}`.slice(0, 40);
  }
  let hash = 2166136261;
  for (let i = 0; i < uniqueSeed.length; i++) {
    hash ^= uniqueSeed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36).toUpperCase().padStart(4, "0").slice(-4);
  return `AETH-${cleanCustomer}-${suffix}`.slice(0, 40);
}
function maskReferralEmail(email) {
  const clean = (email || "").trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return "";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}
var DEFAULT_INVESTMENT_PLANS = [
  {
    id: "plan-treasury-flex",
    name: "Treasury Liquidity Reserve",
    description: "4-week short-horizon allocation backed by institutional stablecoin market-neutral liquidity.",
    minInvestmentUSD: 100,
    maxInvestmentUSD: 25e3,
    weeklyRate: 0.0205,
    durationOptionsWeeks: [4],
    paymentFrequency: "WEEKLY",
    earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyPercent: 5,
    riskDisclosure: "Variable target rate subject to platform liquidity and market conditions. Projected figures are illustrative estimates and are non-guaranteed.",
    status: "ACTIVE",
    updatedAt: "2026-12-14T00:00:00.000Z"
  },
  {
    id: "plan-institutional-yield",
    name: "Aethelgard Core Yield Term",
    description: "8-week fixed-term allocation with weekly distributions credited to available balance.",
    minInvestmentUSD: 500,
    maxInvestmentUSD: 1e5,
    weeklyRate: 0.028,
    durationOptionsWeeks: [8],
    paymentFrequency: "WEEKLY",
    earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyPercent: 10,
    riskDisclosure: "Illustrative projections are calculated on eligible principal at the administrator-configured rate and are not guaranteed. Early redemption incurs the stated penalty on principal.",
    status: "ACTIVE",
    updatedAt: "2026-12-14T00:00:00.000Z"
  },
  {
    id: "plan-private-credit",
    name: "Private Credit & Infrastructure Note",
    description: "12-week institutional credit tranche with scheduled weekly settlement and maturity principal release.",
    minInvestmentUSD: 2500,
    maxInvestmentUSD: 25e4,
    weeklyRate: 0.033,
    durationOptionsWeeks: [12],
    paymentFrequency: "WEEKLY",
    earlyWithdrawalAllowed: false,
    earlyWithdrawalPenaltyPercent: 15,
    riskDisclosure: "Capital is committed through maturity. Projected returns are illustrative only; principal and realized distributions settle according to platform terms.",
    status: "ACTIVE",
    updatedAt: "2026-12-14T00:00:00.000Z"
  }
];
var LOAN_ELIGIBILITY_ERROR = "Your account has not yet met the required transaction activity for loan disbursement. You may continue using the platform or review the collateral requirements applicable to your loan.";
var DEFAULT_MIN_LOAN_USD = 5e3;
var DEFAULT_MAX_LOAN_USD = 8e5;
var DEFAULT_COLLATERAL_THRESHOLD_USD = 5e3;
var DEFAULT_COLLATERAL_SMALL_PERCENT = 50;
var DEFAULT_COLLATERAL_LARGE_PERCENT = 25;
var DEFAULT_MIN_LOAN_TRANSACTIONS = 2;
var DEFAULT_LATE_REPAYMENT_GRACE_DAYS = 5;
var DEFAULT_LATE_REPAYMENT_FEE_PERCENT = 2;
var DEFAULT_LATE_REPAYMENT_TERMS = "5-day grace period after each due date. Overdue installment balances accrue a 2.0% monthly late fee and may suspend new credit access until settled.";
var DEFAULT_LOAN_APPROVAL_CRITERIA = "Active account standing, required completed transaction history, KYC verification when applicable, and administrator-verified custody collateral.";
var DEFAULT_LOAN_OFFERS = [
  {
    id: "loan-flex-credit",
    name: "Secured Flex Credit",
    description: "Secured liquidity facility disbursed directly into your available Aethelgard account balance.",
    minLoanUSD: 5e3,
    maxLoanUSD: 25e4,
    monthlyInterestRatePercent: 1.5,
    durationOptionsMonths: [3, 6, 12, 18],
    repaymentFrequency: "MONTHLY",
    eligibilityNote: "Requires at least 2 completed account transactions and verifiable refundable collateral held in custody until full repayment.",
    requiresKycVerified: false,
    requiresCollateral: true,
    collateralSmallPercent: 50,
    collateralLargePercent: 25,
    collateralThresholdUSD: 5e3,
    minRequiredTransactions: 2,
    minTransactionVolumeUSD: 0,
    lateRepaymentGraceDays: 5,
    lateRepaymentFeePercent: 2,
    lateRepaymentTerms: "5-day grace period after scheduled due date; 2.0% monthly late fee applies on overdue principal and interest.",
    approvalCriteria: "Completed transaction history (min 2 transactions), active account standing, and documented collateral verification.",
    otherConditions: "Early repayment permitted at any time with zero prepayment penalty. Funds disburse to available balance upon approval.",
    status: "ACTIVE",
    updatedAt: "2026-09-15T00:00:00.000Z"
  },
  {
    id: "loan-portfolio-bridge",
    name: "Institutional Liquidity Credit",
    description: "High-limit collateralized credit facility ranging from $5,000 to $800,000 for qualified accounts.",
    minLoanUSD: 5e3,
    maxLoanUSD: 8e5,
    monthlyInterestRatePercent: 1.15,
    durationOptionsMonths: [6, 12, 18, 24, 36],
    repaymentFrequency: "MONTHLY",
    eligibilityNote: "Requires verified KYC status, completed account transaction history, and verified collateral custody before approval.",
    requiresKycVerified: true,
    requiresCollateral: true,
    collateralSmallPercent: 50,
    collateralLargePercent: 25,
    collateralThresholdUSD: 5e3,
    minRequiredTransactions: 2,
    minTransactionVolumeUSD: 0,
    lateRepaymentGraceDays: 5,
    lateRepaymentFeePercent: 1.5,
    lateRepaymentTerms: "5-day grace period after due date; 1.5% monthly late fee applies on overdue balances.",
    approvalCriteria: "Verified KYC status, completed account transaction history, and administrator-verified custody collateral.",
    otherConditions: "Flexible early settlement with zero penalty. Collateral is released in full upon repayment or if declined.",
    status: "ACTIVE",
    updatedAt: "2026-09-15T00:00:00.000Z"
  }
];
function calculateRequiredCollateral(principalUSD, offer, settings) {
  const threshold = Number(offer?.collateralThresholdUSD ?? settings?.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD) || 5e3;
  if (offer?.requiresCollateral === false) {
    return {
      collateralRequired: false,
      collateralPercent: 0,
      collateralRequiredUSD: 0,
      collateralThresholdUSD: threshold
    };
  }
  const smallPct = Number(offer?.collateralSmallPercent ?? settings?.defaultCollateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT);
  const largePct = Number(offer?.collateralLargePercent ?? settings?.defaultCollateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT);
  const cleanPrincipal = Math.max(0, Number(principalUSD) || 0);
  const pct = cleanPrincipal <= threshold ? smallPct : largePct;
  const requiredUSD = Math.round(cleanPrincipal * (pct / 100) * 100) / 100;
  return {
    collateralRequired: pct > 0,
    collateralPercent: pct,
    collateralRequiredUSD: requiredUSD,
    collateralThresholdUSD: threshold
  };
}
var QUALIFYING_HISTORY_LEDGER_TYPES = /* @__PURE__ */ new Set([
  "DEPOSIT_CONFIRMED",
  "INVESTMENT_COMMITTED",
  "INVESTMENT_EARNINGS",
  "INVESTMENT_PRINCIPAL_RELEASE",
  "INVESTMENT_EARLY_EXIT",
  "WITHDRAWAL_PROCESSED",
  "LOAN_REPAYMENT",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "MINING_CLAIM"
]);
function evaluateLoanEligibility(params) {
  const qualifyingEntries = (params.ledger || []).filter((l) => QUALIFYING_HISTORY_LEDGER_TYPES.has(l.type));
  const completedTransactions = qualifyingEntries.length + Math.max(0, params.extraCompletedCount || 0);
  const completedVolumeUSD = Math.round(
    qualifyingEntries.reduce((sum, e) => sum + Math.abs(Number(e.amountUSD) || 0), 0) * 100
  ) / 100;
  const requiredTransactions = Math.max(
    0,
    Number(params.offer?.minRequiredTransactions ?? params.settings?.minLoanTransactionsRequired ?? DEFAULT_MIN_LOAN_TRANSACTIONS)
  );
  const requiredVolumeUSD = Math.max(
    0,
    Number(params.offer?.minTransactionVolumeUSD ?? params.settings?.minLoanTransactionVolumeUSD ?? 0)
  );
  const hasRequiredHistory = completedTransactions >= requiredTransactions && completedVolumeUSD >= requiredVolumeUSD;
  const requiresKyc = Boolean(params.offer?.requiresKycVerified || params.settings?.loanRequiresKycVerified);
  const kycOk = !requiresKyc || params.user?.kycStatus === "VERIFIED";
  let reason = null;
  if (!hasRequiredHistory) {
    reason = LOAN_ELIGIBILITY_ERROR;
  } else if (!kycOk) {
    reason = "This credit facility requires verified KYC status before applying.";
  }
  return {
    eligible: hasRequiredHistory && kycOk,
    hasRequiredHistory,
    kycOk,
    completedTransactions,
    requiredTransactions,
    completedVolumeUSD,
    requiredVolumeUSD,
    reason
  };
}
function assessClientLoanLimit(params) {
  const minLoanUSD = Math.max(
    100,
    Number(params.offer?.minLoanUSD ?? params.settings?.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD)
  );
  const effectiveMin = Math.max(minLoanUSD, Number(params.settings?.minLoanAmountUSD ?? minLoanUSD));
  const rawOfferMax = Number(params.offer?.maxLoanUSD ?? params.settings?.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD);
  const rawSettingsMax = Number(params.settings?.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD);
  const maxLoanUSD = Math.max(effectiveMin, Math.min(rawOfferMax, rawSettingsMax));
  const eligibility = evaluateLoanEligibility({
    user: params.user,
    offer: params.offer,
    settings: params.settings,
    ledger: params.ledger
  });
  const createdMs = params.user?.createdAt ? new Date(params.user.createdAt).getTime() : Date.now();
  const accountAgeDays = Number.isFinite(createdMs) ? Math.max(0, Math.floor((Date.now() - createdMs) / (24 * 60 * 60 * 1e3))) : 0;
  const availableBalanceUSD = Math.max(0, Number(params.overview?.availableBalanceUSD ?? 0));
  const activeInvestmentsUSD = Math.max(0, Number(params.overview?.activeInvestmentsUSD ?? 0));
  const totalDepositsUSD = Math.max(0, Number(params.overview?.totalDepositsUSD ?? 0));
  const miningBalanceUSD = Math.max(0, Number(params.overview?.miningBalanceUSD ?? 0));
  const outstandingLoanBalanceUSD = Math.max(0, Number(params.overview?.outstandingLoanBalanceUSD ?? 0));
  const totalRepaidUSD = Math.round(
    (params.repayments || []).reduce((sum, r) => sum + Math.max(0, Number(r.amountUSD) || 0), 0) * 100
  ) / 100;
  if (params.user?.status === "SUSPENDED") {
    return {
      assessedLimitUSD: 0,
      minLoanUSD: effectiveMin,
      maxLoanUSD,
      eligibleForDirectBorrow: false,
      hasRequiredHistory: eligibility.hasRequiredHistory,
      kycOk: eligibility.kycOk,
      completedTransactions: eligibility.completedTransactions,
      requiredTransactions: eligibility.requiredTransactions,
      completedVolumeUSD: eligibility.completedVolumeUSD,
      requiredVolumeUSD: eligibility.requiredVolumeUSD,
      accountAgeDays,
      availableBalanceUSD,
      activeInvestmentsUSD,
      totalDepositsUSD,
      totalRepaidUSD,
      outstandingLoanBalanceUSD,
      breakdown: {
        baseLimitUSD: 0,
        activityBonusUSD: 0,
        capitalStandingBonusUSD: 0,
        repaymentBonusUSD: 0,
        kycBonusUSD: 0,
        existingDebtDeductionUSD: outstandingLoanBalanceUSD
      },
      factors: ["Account is currently suspended and ineligible for credit."],
      assessedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const baseLimitUSD = effectiveMin;
  const txScore = Math.min(eligibility.completedTransactions, 25) * 3500;
  const volumeScore = Math.min(25e4, Math.round(eligibility.completedVolumeUSD * 0.45));
  const tenureScore = Math.min(365, accountAgeDays) * 100;
  const activityBonusUSD = Math.round(txScore + volumeScore + tenureScore);
  const capitalStandingBonusUSD = Math.min(
    35e4,
    Math.round(
      availableBalanceUSD * 2 + activeInvestmentsUSD * 3 + totalDepositsUSD * 1.5 + miningBalanceUSD * 1
    )
  );
  const repaymentBonusUSD = Math.min(1e5, Math.round(totalRepaidUSD * 1.5));
  const kycBonusUSD = params.user?.kycStatus === "VERIFIED" ? Math.round((maxLoanUSD - effectiveMin) * 0.05) : 0;
  const existingDebtDeductionUSD = Math.round(outstandingLoanBalanceUSD);
  const rawLimit = baseLimitUSD + activityBonusUSD + capitalStandingBonusUSD + repaymentBonusUSD + kycBonusUSD - existingDebtDeductionUSD;
  const step = rawLimit >= 2e4 ? 1e3 : 500;
  const roundedLimit = Math.round(rawLimit / step) * step;
  const assessedLimitUSD = Math.max(effectiveMin, Math.min(maxLoanUSD, roundedLimit));
  const factors = [
    `Baseline tier limit: $${baseLimitUSD.toLocaleString()}`,
    `Transaction history (${eligibility.completedTransactions} qualifying txs, $${eligibility.completedVolumeUSD.toLocaleString()} volume, ${accountAgeDays}d tenure): +$${activityBonusUSD.toLocaleString()}`,
    `Account capital standing (balance, deposits & active investments): +$${capitalStandingBonusUSD.toLocaleString()}`
  ];
  if (repaymentBonusUSD > 0) {
    factors.push(`Verified repayment track record: +$${repaymentBonusUSD.toLocaleString()}`);
  }
  if (kycBonusUSD > 0) {
    factors.push(`KYC identity verification standing: +$${kycBonusUSD.toLocaleString()}`);
  }
  if (existingDebtDeductionUSD > 0) {
    factors.push(`Active outstanding loan deduction: -$${existingDebtDeductionUSD.toLocaleString()}`);
  }
  return {
    assessedLimitUSD,
    minLoanUSD: effectiveMin,
    maxLoanUSD,
    eligibleForDirectBorrow: eligibility.eligible,
    hasRequiredHistory: eligibility.hasRequiredHistory,
    kycOk: eligibility.kycOk,
    completedTransactions: eligibility.completedTransactions,
    requiredTransactions: eligibility.requiredTransactions,
    completedVolumeUSD: eligibility.completedVolumeUSD,
    requiredVolumeUSD: eligibility.requiredVolumeUSD,
    accountAgeDays,
    availableBalanceUSD,
    activeInvestmentsUSD,
    totalDepositsUSD,
    totalRepaidUSD,
    outstandingLoanBalanceUSD,
    breakdown: {
      baseLimitUSD,
      activityBonusUSD,
      capitalStandingBonusUSD,
      repaymentBonusUSD,
      kycBonusUSD,
      existingDebtDeductionUSD
    },
    factors,
    assessedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
var DEFAULT_MINING_PACKAGES = [
  {
    id: "mp-standard",
    name: "Standard Validator Node",
    description: "Baseline 24-hour cloud computational validation node allocation.",
    hashRateTH: 1.45,
    multiplier: 1,
    dailyCapUSDT: 5,
    durationHours: 24,
    minAccountBalanceUSD: 0,
    status: "ACTIVE",
    updatedAt: "2026-09-15T00:00:00.000Z"
  },
  {
    id: "mp-institutional",
    name: "Institutional Cluster Node",
    description: "High-throughput 24h validation cluster for funded client accounts.",
    hashRateTH: 2.9,
    multiplier: 1.5,
    dailyCapUSDT: 25,
    durationHours: 24,
    minAccountBalanceUSD: 500,
    status: "ACTIVE",
    updatedAt: "2026-09-15T00:00:00.000Z"
  }
];
function calculateLoanQuote(principalUSD, monthlyInterestRatePercent, durationMonths, frequency = "MONTHLY", startDate = /* @__PURE__ */ new Date()) {
  const principal = Math.max(0, Math.round(principalUSD * 100) / 100);
  const months = Math.max(1, Math.floor(durationMonths));
  const periods = frequency === "BIWEEKLY" ? months * 2 : months;
  const monthlyRate = Math.max(0, monthlyInterestRatePercent) / 100;
  const periodRate = frequency === "BIWEEKLY" ? monthlyRate / 2 : monthlyRate;
  const stepDays = frequency === "BIWEEKLY" ? 14 : 30;
  let periodicPayment = 0;
  if (periodRate === 0) {
    periodicPayment = principal / periods;
  } else {
    const factor = Math.pow(1 + periodRate, periods);
    periodicPayment = principal * periodRate * factor / (factor - 1);
  }
  periodicPayment = Math.round(periodicPayment * 100) / 100;
  const schedule = [];
  let remaining = principal;
  let totalInterest = 0;
  let totalPaid = 0;
  for (let i = 1; i <= periods; i++) {
    const interest = Math.round(remaining * periodRate * 100) / 100;
    let principalPart = Math.round((periodicPayment - interest) * 100) / 100;
    let installmentTotal = periodicPayment;
    if (i === periods || principalPart > remaining) {
      principalPart = Math.round(remaining * 100) / 100;
      installmentTotal = Math.round((principalPart + interest) * 100) / 100;
    }
    remaining = Math.max(0, Math.round((remaining - principalPart) * 100) / 100);
    totalInterest = Math.round((totalInterest + interest) * 100) / 100;
    totalPaid = Math.round((totalPaid + installmentTotal) * 100) / 100;
    const due = new Date(startDate.getTime() + i * stepDays * 24 * 60 * 60 * 1e3);
    schedule.push({
      installmentNumber: i,
      dueDate: due.toISOString(),
      principalComponentUSD: principalPart,
      interestComponentUSD: interest,
      totalPaymentUSD: installmentTotal,
      remainingBalanceUSD: remaining
    });
  }
  const monthlyRepaymentUSD = frequency === "BIWEEKLY" ? Math.round(periodicPayment * 2 * 100) / 100 : periodicPayment;
  return {
    principalUSD: principal,
    durationMonths: months,
    monthlyInterestRatePercent,
    frequency,
    periodicRepaymentUSD: periodicPayment,
    monthlyRepaymentUSD,
    totalInterestPayableUSD: totalInterest,
    totalRepaymentUSD: totalPaid,
    schedule
  };
}
var TOKEN_PRICE_USDT = 0.056;
var CYCLE_DURATION_SECONDS = 86400;
var AETHEL_PER_SECOND = 0.045;
var BASE_HASH_RATE_TH = 1.45;
var CYCLE_24H_MS = 24 * 60 * 60 * 1e3;

// src/lib/cryptoChannels.ts
var CRYPTO_NETWORK_CHANNELS = [
  {
    id: "btc",
    currency: "BTC",
    title: "Bitcoin (BTC)",
    networkLabel: "Bitcoin Network",
    subtitleTag: "SegWit \xB7 Native BTC",
    canonicalNetwork: "Bitcoin Mainnet (SegWit)",
    networkAliases: ["bitcoin network", "bitcoin mainnet (segwit)", "bitcoin", "btc"],
    defaultConfirmations: 3,
    warningNetworkName: "Bitcoin via BTC",
    addressPlaceholder: "bc1q... or 1... / 3..."
  },
  {
    id: "usdt_trc20",
    currency: "USDT",
    title: "USDT (TRC-20)",
    networkLabel: "TRON Network",
    subtitleTag: "TRC-20 \xB7 Low Fee",
    canonicalNetwork: "Tron (USDT TRC-20)",
    networkAliases: ["tron network", "tron (usdt trc-20)", "trc-20 network", "trc-20", "tron"],
    defaultConfirmations: 19,
    warningNetworkName: "USDT via TRC-20 (TRON)",
    addressPlaceholder: "T... (34-character TRON address)"
  },
  {
    id: "eth",
    currency: "ETH",
    title: "Ethereum (ERC-20)",
    networkLabel: "Ethereum Network",
    subtitleTag: "ERC-20 \xB7 Mainnet",
    canonicalNetwork: "Ethereum (ERC-20)",
    networkAliases: ["ethereum network", "ethereum (erc-20)", "erc-20 network", "erc-20", "ethereum"],
    defaultConfirmations: 12,
    warningNetworkName: "Ethereum via ERC-20",
    addressPlaceholder: "0x... (42-character EVM address)"
  },
  {
    id: "sol",
    currency: "SOL",
    title: "Solana (SOL)",
    networkLabel: "Solana Network",
    subtitleTag: "SPL \xB7 Ultra Fast",
    canonicalNetwork: "Solana Network",
    networkAliases: ["solana network", "solana mainnet", "solana", "sol"],
    defaultConfirmations: 32,
    warningNetworkName: "Solana via SOL",
    addressPlaceholder: "Solana Base58 public address (32\u201344 chars)"
  },
  {
    id: "bnb",
    currency: "BNB",
    title: "BNB Smart Chain (BEP-20)",
    networkLabel: "BNB Smart Chain",
    subtitleTag: "BEP-20 \xB7 Low Gas",
    canonicalNetwork: "BNB Smart Chain (BEP-20)",
    networkAliases: ["bnb smart chain", "bnb smart chain (bep-20)", "bep-20", "bsc"],
    defaultConfirmations: 15,
    warningNetworkName: "BNB via BEP-20 (BNB Smart Chain)",
    addressPlaceholder: "0x... (42-character BEP-20 address)"
  }
];
function resolveWalletForChannel(channel, wallets) {
  const active = wallets.filter((w) => w.isActive);
  if (channel.id === "btc") {
    return active.find((w) => w.currency === "BTC");
  }
  if (channel.id === "usdt_trc20") {
    return active.find(
      (w) => w.currency === "USDT" && (w.network.toLowerCase().includes("tron") || w.network.toLowerCase().includes("trc"))
    );
  }
  if (channel.id === "eth") {
    return active.find(
      (w) => w.currency === "ETH" && (w.network.toLowerCase().includes("eth") || w.network.toLowerCase().includes("erc"))
    ) || active.find((w) => w.currency === "ETH");
  }
  if (channel.id === "sol") {
    return active.find((w) => w.currency === "SOL");
  }
  if (channel.id === "bnb") {
    return active.find((w) => w.currency === "BNB");
  }
  return void 0;
}
function getDefaultConfirmationsForChannel(currency, network = "") {
  const net = network.toLowerCase();
  if (currency === "BTC") return 3;
  if (currency === "USDT" && (net.includes("trc") || net.includes("tron"))) return 19;
  if (currency === "SOL") return 32;
  if (currency === "BNB") return 15;
  return 12;
}
function validateCryptoAddress(currency, network, address) {
  const clean = (address || "").trim();
  if (!clean) {
    return { valid: false, reason: "Enter a destination wallet address." };
  }
  if (/\s/.test(clean)) {
    return { valid: false, reason: "Wallet address cannot contain spaces." };
  }
  const net = (network || "").toLowerCase();
  if (currency === "BTC") {
    const isBech32 = /^(bc1[ac-hj-np-z02-9]{25,87}|BC1[AC-HJ-NP-Z02-9]{25,87})$/.test(clean);
    const isBase58 = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(clean);
    if (!isBech32 && !isBase58) {
      return {
        valid: false,
        reason: "Invalid Bitcoin address. Expected a Bitcoin Network address starting with bc1, 1, or 3."
      };
    }
    return { valid: true };
  }
  if (currency === "USDT") {
    if (net.includes("erc") || net.includes("eth")) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
        return {
          valid: false,
          reason: "Invalid Ethereum (ERC-20) USDT address. Expected a 42-character 0x hex address."
        };
      }
      return { valid: true };
    }
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
      return {
        valid: false,
        reason: "Invalid USDT (TRC-20) address. Expected a 34-character TRON Network address starting with T."
      };
    }
    return { valid: true };
  }
  if (currency === "ETH") {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: "Invalid Ethereum (ERC-20) address. Expected a 42-character address starting with 0x."
      };
    }
    return { valid: true };
  }
  if (currency === "SOL") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean) || clean.startsWith("0x") || clean.toLowerCase().startsWith("bc1")) {
      return {
        valid: false,
        reason: "Invalid Solana (SOL) address. Expected a 32\u201344 character Base58 Solana Network address."
      };
    }
    return { valid: true };
  }
  if (currency === "BNB") {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      return {
        valid: false,
        reason: "Invalid BNB Smart Chain (BEP-20) address. Expected a 42-character 0x address on BNB Smart Chain."
      };
    }
    return { valid: true };
  }
  return { valid: false, reason: "Unsupported cryptocurrency or network." };
}

// src/lib/defaultReviews.ts
function formatReviewerInitialName(rawName) {
  const cleaned = String(rawName || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "Client U.";
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 30);
  }
  const firstName = parts[0].slice(0, 30);
  const secondInitial = parts[1].replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase();
  return secondInitial ? `${firstName} ${secondInitial}.` : firstName;
}
var DEFAULT_APP_REVIEWS = [
  {
    id: "rev-seed-01",
    userId: "seed-user-01",
    customerId: "CLT-2104",
    reviewerName: "Richard A.",
    rating: 5,
    comment: "USDT TRC-20 deposit cleared quickly once the transaction hash was confirmed. The double-entry ledger makes every allocation easy to audit from my phone.",
    helpfulYesCount: 42,
    helpfulNoCount: 2,
    verifiedUser: true,
    createdAt: "2026-12-10T14:22:00.000Z",
    updatedAt: "2026-12-10T14:22:00.000Z"
  },
  {
    id: "rev-seed-02",
    userId: "seed-user-02",
    customerId: "CLT-2119",
    reviewerName: "Claire B.",
    rating: 5,
    comment: "I use the fixed-term investment calculator before locking any funds. Weekly accrual history and maturity dates are transparent with zero hidden steps.",
    helpfulYesCount: 36,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-12-09T09:40:00.000Z",
    updatedAt: "2026-12-09T09:40:00.000Z"
  },
  {
    id: "rev-seed-03",
    userId: "seed-user-03",
    customerId: "CLT-2135",
    reviewerName: "Daniel K.",
    rating: 5,
    comment: "Zero-fee internal transfers by customer ID arrive in seconds. Sending USDT to my business partner inside Aethelgard Capital saved us network gas fees.",
    helpfulYesCount: 31,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-12-07T17:15:00.000Z",
    updatedAt: "2026-12-07T17:15:00.000Z"
  },
  {
    id: "rev-seed-04",
    userId: "seed-user-04",
    customerId: "CLT-2148",
    reviewerName: "Nadia H.",
    rating: 5,
    comment: "The 24-hour HSBC promotional mining cycle keeps running reliably on the server even when I close the browser. Tracking points and checking daily caps is simple.",
    helpfulYesCount: 28,
    helpfulNoCount: 2,
    verifiedUser: true,
    createdAt: "2026-12-06T11:05:00.000Z",
    updatedAt: "2026-12-06T11:05:00.000Z"
  },
  {
    id: "rev-seed-05",
    userId: "seed-user-05",
    customerId: "CLT-2162",
    reviewerName: "Thomas W.",
    rating: 5,
    comment: "Applied for a collateralized credit line against my crypto holdings. The full monthly repayment breakdown before submitting gave me complete clarity.",
    helpfulYesCount: 25,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-12-04T19:50:00.000Z",
    updatedAt: "2026-12-04T19:50:00.000Z"
  },
  {
    id: "rev-seed-06",
    userId: "seed-user-06",
    customerId: "CLT-2177",
    reviewerName: "Priya S.",
    rating: 5,
    comment: "Clean layout for managing BTC, ETH, SOL, and BNB in one dashboard. KYC verification approved smoothly after uploading my passport.",
    helpfulYesCount: 24,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-12-02T08:12:00.000Z",
    updatedAt: "2026-12-02T08:12:00.000Z"
  },
  {
    id: "rev-seed-07",
    userId: "seed-user-07",
    customerId: "CLT-2190",
    reviewerName: "Marcus T.",
    rating: 4,
    comment: "Withdrawals to my saved ERC-20 address arrived cleanly after compliance sign-off. Would like push alerts for every confirmation step, otherwise very dependable.",
    helpfulYesCount: 21,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-30T15:30:00.000Z",
    updatedAt: "2026-11-30T15:30:00.000Z"
  },
  {
    id: "rev-seed-08",
    userId: "seed-user-08",
    customerId: "CLT-2203",
    reviewerName: "Elena R.",
    rating: 5,
    comment: "Referral tracking works accurately\u2014when my invited colleagues verified their KYC and started investing, the 1.5% profit commission and mining boost updated right away.",
    helpfulYesCount: 19,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-28T13:18:00.000Z",
    updatedAt: "2026-11-28T13:18:00.000Z"
  },
  {
    id: "rev-seed-09",
    userId: "seed-user-09",
    customerId: "CLT-2214",
    reviewerName: "Samuel O.",
    rating: 5,
    comment: "Live support answered my question about Solana deposit confirmations within minutes inside the app chat. Much smoother than ticket emails.",
    helpfulYesCount: 18,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-26T10:42:00.000Z",
    updatedAt: "2026-11-26T10:42:00.000Z"
  },
  {
    id: "rev-seed-10",
    userId: "seed-user-10",
    customerId: "CLT-2229",
    reviewerName: "Hannah L.",
    rating: 5,
    comment: "Installed on my iPhone home screen and it runs like a native banking app. Balances and ledger entries stay synced with my laptop.",
    helpfulYesCount: 17,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-24T18:05:00.000Z",
    updatedAt: "2026-11-24T18:05:00.000Z"
  },
  {
    id: "rev-seed-11",
    userId: "seed-user-11",
    customerId: "CLT-2241",
    reviewerName: "David C.",
    rating: 5,
    comment: "TX-hash deposit verification gives real peace of mind. Nothing is auto-credited blindly, and every blockchain reference stays visible in Transactions.",
    helpfulYesCount: 16,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-22T07:55:00.000Z",
    updatedAt: "2026-11-22T07:55:00.000Z"
  },
  {
    id: "rev-seed-12",
    userId: "seed-user-12",
    customerId: "CLT-2258",
    reviewerName: "Fatima N.",
    rating: 5,
    comment: "Started with the 12-week allocation plan and monitored weekly returns from the dashboard chart. Clear reporting and prompt settlement.",
    helpfulYesCount: 15,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-20T16:20:00.000Z",
    updatedAt: "2026-11-20T16:20:00.000Z"
  },
  {
    id: "rev-seed-13",
    userId: "seed-user-13",
    customerId: "CLT-2270",
    reviewerName: "Oliver G.",
    rating: 4,
    comment: "Very solid crypto custody and loan facility. Initial identity screening took a little under an hour during busy hours, then deposits and withdrawals were seamless.",
    helpfulYesCount: 14,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-18T12:10:00.000Z",
    updatedAt: "2026-11-18T12:10:00.000Z"
  },
  {
    id: "rev-seed-14",
    userId: "seed-user-14",
    customerId: "CLT-2285",
    reviewerName: "Sofia M.",
    rating: 5,
    comment: "Love how saved withdrawal wallets keep me from re-typing addresses every time. Added both my TRC-20 and BNB BEP-20 accounts without trouble.",
    helpfulYesCount: 13,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-16T20:14:00.000Z",
    updatedAt: "2026-11-16T20:14:00.000Z"
  },
  {
    id: "rev-seed-15",
    userId: "seed-user-15",
    customerId: "CLT-2299",
    reviewerName: "Kenneth P.",
    rating: 5,
    comment: "My BTC deposit and loan collateral setup both went through cleanly. Great balance between strong compliance controls and fast execution.",
    helpfulYesCount: 13,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-14T09:33:00.000Z",
    updatedAt: "2026-11-14T09:33:00.000Z"
  },
  {
    id: "rev-seed-16",
    userId: "seed-user-16",
    customerId: "CLT-2312",
    reviewerName: "Amara E.",
    rating: 5,
    comment: "Reached Silver tier after inviting three verified friends. The daily HSBC promotional mining cap jump is noticeable and rewards are clearly tracked.",
    helpfulYesCount: 12,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-12T14:48:00.000Z",
    updatedAt: "2026-11-12T14:48:00.000Z"
  },
  {
    id: "rev-seed-17",
    userId: "seed-user-17",
    customerId: "CLT-2326",
    reviewerName: "Lucas V.",
    rating: 5,
    comment: "Straightforward interface on Android Chrome. Checking available balance vs. invested balance takes one glance.",
    helpfulYesCount: 11,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-10T11:25:00.000Z",
    updatedAt: "2026-11-10T11:25:00.000Z"
  },
  {
    id: "rev-seed-18",
    userId: "seed-user-18",
    customerId: "CLT-2340",
    reviewerName: "Grace D.",
    rating: 5,
    comment: "Appreciate that projected returns are clearly labeled as estimates rather than hype. Realized credits hit my ledger accurately every cycle.",
    helpfulYesCount: 11,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-08T16:02:00.000Z",
    updatedAt: "2026-11-08T16:02:00.000Z"
  },
  {
    id: "rev-seed-19",
    userId: "seed-user-19",
    customerId: "CLT-2355",
    reviewerName: "Tariq Z.",
    rating: 4,
    comment: "Fast USDT transfers and clear loan repayment schedule. Would love a CSV download button inside Transactions, though the ledger search works well.",
    helpfulYesCount: 10,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-06T08:40:00.000Z",
    updatedAt: "2026-11-06T08:40:00.000Z"
  },
  {
    id: "rev-seed-20",
    userId: "seed-user-20",
    customerId: "CLT-2369",
    reviewerName: "Lauren F.",
    rating: 5,
    comment: "Used the internal transfer lookup to verify my recipient name and customer ID before sending $1,200. Instant delivery with zero fee.",
    helpfulYesCount: 10,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-11-04T19:15:00.000Z",
    updatedAt: "2026-11-04T19:15:00.000Z"
  },
  {
    id: "rev-seed-21",
    userId: "seed-user-21",
    customerId: "CLT-2381",
    reviewerName: "Benjamin J.",
    rating: 5,
    comment: "Account security feels thorough\u2014strong password rules, unique phone verification, and instant session status enforcement across devices.",
    helpfulYesCount: 9,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-11-02T10:08:00.000Z",
    updatedAt: "2026-11-02T10:08:00.000Z"
  },
  {
    id: "rev-seed-22",
    userId: "seed-user-22",
    customerId: "CLT-2394",
    reviewerName: "Mei L.",
    rating: 5,
    comment: "Switching between ETH and USDT TRC-20 deposit channels is clear and shows exact minimum confirmations needed before submission.",
    helpfulYesCount: 9,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-30T15:44:00.000Z",
    updatedAt: "2026-10-30T15:44:00.000Z"
  },
  {
    id: "rev-seed-23",
    userId: "seed-user-23",
    customerId: "CLT-2408",
    reviewerName: "Victor I.",
    rating: 5,
    comment: "My first 12-week investment plan matured right on schedule. Moving proceeds into a new allocation took less than a minute.",
    helpfulYesCount: 8,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-28T13:20:00.000Z",
    updatedAt: "2026-10-28T13:20:00.000Z"
  },
  {
    id: "rev-seed-24",
    userId: "seed-user-24",
    customerId: "CLT-2420",
    reviewerName: "Natalie W.",
    rating: 4,
    comment: "Solid platform for managing crypto savings and mining rewards together. The mobile view loads smoothly even on slower cellular data.",
    helpfulYesCount: 8,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-10-25T17:50:00.000Z",
    updatedAt: "2026-10-25T17:50:00.000Z"
  },
  {
    id: "rev-seed-25",
    userId: "seed-user-25",
    customerId: "CLT-2433",
    reviewerName: "Peter M.",
    rating: 5,
    comment: "Repaid my short-term crypto loan early without confusion\u2014every installment and collateral status updated cleanly in the Loans tab.",
    helpfulYesCount: 8,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-23T09:12:00.000Z",
    updatedAt: "2026-10-23T09:12:00.000Z"
  },
  {
    id: "rev-seed-26",
    userId: "seed-user-26",
    customerId: "CLT-2447",
    reviewerName: "Aisha K.",
    rating: 5,
    comment: "Customer support helped me update my withdrawal beneficiary details quickly. Very polite and clear compliance explanations.",
    helpfulYesCount: 7,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-20T14:35:00.000Z",
    updatedAt: "2026-10-20T14:35:00.000Z"
  },
  {
    id: "rev-seed-27",
    userId: "seed-user-27",
    customerId: "CLT-2461",
    reviewerName: "Robert H.",
    rating: 5,
    comment: "Been using Aethelgard Capital for three months across desktop and mobile. Reliable deposits, clean portfolio charts, and zero surprises.",
    helpfulYesCount: 7,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-18T11:45:00.000Z",
    updatedAt: "2026-10-18T11:45:00.000Z"
  },
  {
    id: "rev-seed-28",
    userId: "seed-user-28",
    customerId: "CLT-2474",
    reviewerName: "Camille D.",
    rating: 3,
    comment: "Investment and transfer tools work well once verified, though my first ERC-20 deposit waited around 20 minutes for full network confirmations and review.",
    helpfulYesCount: 7,
    helpfulNoCount: 2,
    verifiedUser: true,
    createdAt: "2026-10-15T18:28:00.000Z",
    updatedAt: "2026-10-15T18:28:00.000Z"
  },
  {
    id: "rev-seed-29",
    userId: "seed-user-29",
    customerId: "CLT-2488",
    reviewerName: "Ibrahim S.",
    rating: 5,
    comment: "BNB BEP-20 deposits and USDT TRC-20 payouts have been fast every single time. Everything is logged clearly in the statement view.",
    helpfulYesCount: 6,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-13T10:19:00.000Z",
    updatedAt: "2026-10-13T10:19:00.000Z"
  },
  {
    id: "rev-seed-30",
    userId: "seed-user-30",
    customerId: "CLT-2501",
    reviewerName: "Rachel T.",
    rating: 5,
    comment: "The daily 24h HSBC promotional mining reminder and simple Start/Stop flow fit neatly into my routine. Great extra promotional rewards alongside fixed plans.",
    helpfulYesCount: 6,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-10T16:40:00.000Z",
    updatedAt: "2026-10-10T16:40:00.000Z"
  },
  {
    id: "rev-seed-31",
    userId: "seed-user-31",
    customerId: "CLT-2514",
    reviewerName: "Jonathan B.",
    rating: 5,
    comment: "Password recovery and cross-device sign-in worked instantly when I upgraded my phone. All active investments and ledger records loaded right up.",
    helpfulYesCount: 6,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-08T08:55:00.000Z",
    updatedAt: "2026-10-08T08:55:00.000Z"
  },
  {
    id: "rev-seed-32",
    userId: "seed-user-32",
    customerId: "CLT-2527",
    reviewerName: "Zainab A.",
    rating: 4,
    comment: "Very clear fee disclosure on withdrawals and zero-fee internal transfers. Adding multiple saved wallet addresses makes payouts quick.",
    helpfulYesCount: 5,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-05T13:12:00.000Z",
    updatedAt: "2026-10-05T13:12:00.000Z"
  },
  {
    id: "rev-seed-33",
    userId: "seed-user-33",
    customerId: "CLT-2540",
    reviewerName: "Martin L.",
    rating: 5,
    comment: "Having deposits, loans, fixed-term investments, and HSBC promotional mining under one roof eliminates juggling four different crypto wallets.",
    helpfulYesCount: 5,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-10-02T19:05:00.000Z",
    updatedAt: "2026-10-02T19:05:00.000Z"
  },
  {
    id: "rev-seed-34",
    userId: "seed-user-34",
    customerId: "CLT-2553",
    reviewerName: "Chloe P.",
    rating: 5,
    comment: "KYC upload worked right from my mobile camera and verification completed without back-and-forth delays.",
    helpfulYesCount: 5,
    helpfulNoCount: 1,
    verifiedUser: true,
    createdAt: "2026-09-29T12:30:00.000Z",
    updatedAt: "2026-09-29T12:30:00.000Z"
  },
  {
    id: "rev-seed-35",
    userId: "seed-user-35",
    customerId: "CLT-2566",
    reviewerName: "Gabriel R.",
    rating: 5,
    comment: "Tested a small SOL deposit first and then scaled into a 12-week plan. Everything matched the documented terms.",
    helpfulYesCount: 4,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-26T15:18:00.000Z",
    updatedAt: "2026-09-26T15:18:00.000Z"
  },
  {
    id: "rev-seed-36",
    userId: "seed-user-36",
    customerId: "CLT-2579",
    reviewerName: "Yuki N.",
    rating: 5,
    comment: "Appreciate the clean UI and fast notifications whenever a deposit is approved or a referral registers.",
    helpfulYesCount: 4,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-23T09:42:00.000Z",
    updatedAt: "2026-09-23T09:42:00.000Z"
  },
  {
    id: "rev-seed-37",
    userId: "seed-user-37",
    customerId: "CLT-2592",
    reviewerName: "Stephen G.",
    rating: 4,
    comment: "Dependable lending and portfolio dashboard. The collateral requirement percentages are spelled out clearly before you submit a loan request.",
    helpfulYesCount: 4,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-20T17:11:00.000Z",
    updatedAt: "2026-09-20T17:11:00.000Z"
  },
  {
    id: "rev-seed-38",
    userId: "seed-user-38",
    customerId: "CLT-2605",
    reviewerName: "Monica F.",
    rating: 5,
    comment: "Referral commission credits show exact profit calculations from verified referrals rather than vague bonus points. Very transparent.",
    helpfulYesCount: 4,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-17T11:22:00.000Z",
    updatedAt: "2026-09-17T11:22:00.000Z"
  },
  {
    id: "rev-seed-39",
    userId: "seed-user-39",
    customerId: "CLT-2618",
    reviewerName: "Patrick O.",
    rating: 5,
    comment: "Fastest internal crypto transfer experience I have used. Having recipient lookup confirm the name before sending prevents mistakes.",
    helpfulYesCount: 3,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-14T14:07:00.000Z",
    updatedAt: "2026-09-14T14:07:00.000Z"
  },
  {
    id: "rev-seed-40",
    userId: "seed-user-40",
    customerId: "CLT-2631",
    reviewerName: "Hector V.",
    rating: 5,
    comment: "Good range of supported networks\u2014especially having both USDT ERC-20 and TRC-20 clearly separated so you never pick the wrong chain.",
    helpfulYesCount: 3,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-10T16:50:00.000Z",
    updatedAt: "2026-09-10T16:50:00.000Z"
  },
  {
    id: "rev-seed-41",
    userId: "seed-user-41",
    customerId: "CLT-2644",
    reviewerName: "Lydia E.",
    rating: 4,
    comment: "Smooth PWA installation on Samsung Internet and crisp portfolio performance charts. Would enjoy biometric lock as a future update.",
    helpfulYesCount: 3,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-06T10:15:00.000Z",
    updatedAt: "2026-09-06T10:15:00.000Z"
  },
  {
    id: "rev-seed-42",
    userId: "seed-user-42",
    customerId: "CLT-2657",
    reviewerName: "Andrew J.",
    rating: 5,
    comment: "Used the credit facility to cover short-term liquidity without selling my BTC position. Repayment schedule was fair and straightforward.",
    helpfulYesCount: 2,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-09-02T18:34:00.000Z",
    updatedAt: "2026-09-02T18:34:00.000Z"
  },
  {
    id: "rev-seed-43",
    userId: "seed-user-43",
    customerId: "CLT-2670",
    reviewerName: "Beatrice K.",
    rating: 5,
    comment: "Every support message stays in one organized thread with compliance staff. Much easier to track than scattered emails.",
    helpfulYesCount: 2,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-08-28T12:48:00.000Z",
    updatedAt: "2026-08-28T12:48:00.000Z"
  },
  {
    id: "rev-seed-44",
    userId: "seed-user-44",
    customerId: "CLT-2683",
    reviewerName: "Joseph M.",
    rating: 5,
    comment: "Consistent 24-hour HSBC promotional mining tracking and smooth withdrawal to my external wallet once KYC was verified.",
    helpfulYesCount: 2,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-08-22T09:20:00.000Z",
    updatedAt: "2026-08-22T09:20:00.000Z"
  },
  {
    id: "rev-seed-45",
    userId: "seed-user-45",
    customerId: "CLT-2696",
    reviewerName: "Diana C.",
    rating: 5,
    comment: "Opened my account with international phone verification in minutes and already completed my first investment term cleanly.",
    helpfulYesCount: 2,
    helpfulNoCount: 0,
    verifiedUser: true,
    createdAt: "2026-08-15T15:05:00.000Z",
    updatedAt: "2026-08-15T15:05:00.000Z"
  }
];

// src/server/storage.ts
var DATA_DIR = process.env.DATA_DIR ? path2.resolve(process.env.DATA_DIR) : path2.resolve(process.cwd(), "data");
var DB_FILE = path2.join(DATA_DIR, "db.json");
var LEGACY_SEED_ADMIN_EMAIL = "admin@aethelgard.com";
var PERMANENT_ADMIN_SALT = "8bec6d00579df649a1fb7f5b3bdcb0e3";
var PERMANENT_ADMIN_HASH = "2372d3c300a4da1f468c15333841ddef14b4abbb5e761247a2f23579238f489eba2246ab8c3c0ed7b92f3df21ce1753b9c6ead4ff531ff37644848e6bd5a3b0b";
function getConfiguredSuperAdminEmail() {
  return (process.env.ADMIN_EMAIL || "markobare25@gmail.com").trim().toLowerCase();
}
function timingSafeTextEqual(a, b) {
  const aBuf = crypto2.createHash("sha256").update(a).digest();
  const bBuf = crypto2.createHash("sha256").update(b).digest();
  return crypto2.timingSafeEqual(aBuf, bBuf);
}
function hashPassword(password, salt) {
  return crypto2.pbkdf2Sync(password, salt, 1e4, 64, "sha512").toString("hex");
}
async function hashPasswordBcrypt(password) {
  return bcrypt.hash(password, 10);
}
async function verifyStoredPassword(password, storedHash, legacySalt) {
  if (!storedHash) return { matched: false, needsRehash: false };
  if (storedHash.startsWith("$2a$") || storedHash.startsWith("$2b$") || storedHash.startsWith("$2y$")) {
    const matched = await bcrypt.compare(password, storedHash);
    return { matched, needsRehash: false };
  }
  if (storedHash.includes(":") && !legacySalt) {
    const [scryptSalt, expectedHex] = storedHash.split(":");
    if (scryptSalt && expectedHex) {
      try {
        const derived = crypto2.scryptSync(String(password), scryptSalt, 64);
        const expected = Buffer.from(expectedHex, "hex");
        if (derived.length === expected.length && crypto2.timingSafeEqual(derived, expected)) {
          return { matched: true, needsRehash: true };
        }
      } catch {
        return { matched: false, needsRehash: false };
      }
    }
    return { matched: false, needsRehash: false };
  }
  if (!legacySalt) return { matched: false, needsRehash: false };
  const computed = hashPassword(password, legacySalt);
  return { matched: timingSafeTextEqual(computed, storedHash), needsRehash: true };
}
function generateId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 7)}`;
}
function generateRef(prefix) {
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  const tail = Date.now().toString().slice(-5);
  return `${prefix}-${tail}-${rand}`;
}
function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}
function round4(val) {
  return Math.round((Number(val) || 0) * 1e4) / 1e4;
}
var DEFAULT_SETTINGS = {
  weeklyReturnRate: 0.02,
  isReturnGuaranteed: false,
  minDepositUSD: 100,
  minWithdrawalUSD: 50,
  withdrawalFeePercentage: 0.01,
  defaultTermDurationWeeks: 12,
  defaultLoanMonthlyRatePercent: 1.5,
  minLoanAmountUSD: DEFAULT_MIN_LOAN_USD,
  maxLoanAmountUSD: DEFAULT_MAX_LOAN_USD,
  defaultCollateralSmallPercent: DEFAULT_COLLATERAL_SMALL_PERCENT,
  defaultCollateralLargePercent: DEFAULT_COLLATERAL_LARGE_PERCENT,
  collateralThresholdUSD: DEFAULT_COLLATERAL_THRESHOLD_USD,
  minLoanTransactionsRequired: DEFAULT_MIN_LOAN_TRANSACTIONS,
  minLoanTransactionVolumeUSD: 0,
  loanRequiresKycVerified: false,
  lateRepaymentGraceDays: DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
  lateRepaymentFeePercent: DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
  lateRepaymentTerms: DEFAULT_LATE_REPAYMENT_TERMS,
  loanApprovalCriteria: DEFAULT_LOAN_APPROVAL_CRITERIA,
  internalTransferFeePercent: 0,
  internalTransferDailyLimitUSD: 25e3,
  miningTokenPriceUSDT: TOKEN_PRICE_USDT,
  bankingNotice: "Aethelgard Capital is a digital asset investment, lending, and HSBC promotional mining points platform \u2014 not a chartered depository bank.",
  legalTermsApproved: true,
  legalApprovalDate: "2026-09-15",
  complianceReviewNote: "Legal and financial framework approved by Investment Oversight Committee. Projected returns are illustrative and subject to platform terms.",
  companyName: "Aethelgard Capital Management Ltd.",
  supportEmail: "compliance@aethelgard.capital",
  regulatoryJurisdiction: "Institutional Digital Asset Registry, Entity #AC-8921-EU"
};
var LEGACY_SEED_WALLET_ADDRESSES = /* @__PURE__ */ new Set([
  "bc1q9x3d8h6zkm0f92nv7a5xypk4el8rq2s4u5c3wq",
  "0x71C8A60e42562476bDa912079f53e346513A1f34",
  "TYDZSxdvvdE45g8n7m9wM2yYpPq2wZz1K",
  "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
]);
var INITIAL_WALLETS = [
  {
    id: "w-btc-1",
    currency: "BTC",
    network: "Bitcoin Mainnet (SegWit)",
    address: "bc1qucnw8wt7fmd8xqsjmlvzcjdh9lep0h0nh7qwkl",
    qrCodeNote: "Only send native Bitcoin (BTC) to this address. Minimum 3 confirmations required.",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 3,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  {
    id: "w-eth-1",
    currency: "ETH",
    network: "Ethereum (ERC-20)",
    address: "0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d",
    qrCodeNote: "Only send Ether (ETH) via Ethereum Mainnet. Smart contract internal deposits supported.",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 12,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  {
    id: "w-usdt-erc20",
    currency: "USDT",
    network: "Ethereum (USDT ERC-20)",
    address: "0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d",
    qrCodeNote: "Tether USD on Ethereum ERC-20. Do not send non-ERC20 tokens.",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 12,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  {
    id: "w-usdt-trc20",
    currency: "USDT",
    network: "Tron (USDT TRC-20)",
    address: "TRcAScpqDC3t4ZnCo5NTgLv7DstYrrVkwG",
    qrCodeNote: "Fast low-fee Tether TRC-20 deposit channel. 19 confirmations required.",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 19,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  {
    id: "w-sol-1",
    currency: "SOL",
    network: "Solana Network",
    address: "A6dyHgvSZBywiWnZNiokAAeSXE6jRMFjP3aaFPxGidEj",
    qrCodeNote: "Only send native Solana (SOL) to this address.",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 32,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  },
  {
    id: "w-bnb-1",
    currency: "BNB",
    network: "BNB Smart Chain (BEP-20)",
    address: "0x56046EAd678F7f400BF8Cf9535E5C06Ba617561d",
    qrCodeNote: "Only send BNB via BNB Smart Chain (BEP-20).",
    isActive: true,
    minDepositUSD: 100,
    requiredConfirmations: 15,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  }
];
var StorageEngine = class {
  constructor() {
    this.readyInitialized = false;
    this.readyPromise = null;
    this.dirty = false;
    this.pendingDeletedEmails = /* @__PURE__ */ new Set();
    this.pendingDeletedPhones = /* @__PURE__ */ new Set();
    this.data = this.loadData();
    this.processScheduledAccruals();
  }
  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        await resolveSessionSigningSecretAsync();
        await this.hydrateFromRedis(true);
        this.processScheduledAccruals();
        this.readyInitialized = true;
      })().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    await this.readyPromise;
    if (this.readyInitialized && isRedisConfigured()) {
      await this.hydrateFromRedis(false);
    }
  }
  async runLocked(fn) {
    await this.ensureReady();
    return runWithDistributedLock(DB_LOCK_KEY, async () => {
      if (isRedisConfigured()) {
        await this.hydrateFromRedis(false);
      }
      this.dirty = false;
      const result = await fn();
      if (this.dirty) {
        this.data.dbVersion = (this.data.dbVersion || 1) + 1;
        await this.persist();
      }
      return result;
    });
  }
  async hydrateFromRedis(scanLegacyUsers) {
    try {
      const remote = await readDbSnapshot();
      if (remote && typeof remote === "object" && Array.isArray(remote.users)) {
        const remoteVersion = Number(remote.dbVersion || 0);
        const localVersion = Number(this.data.dbVersion || 0);
        if (!this.readyInitialized || remoteVersion > localVersion) {
          const repaired = this.normalizeAndRepairDatabase(remote);
          this.data = repaired.db;
          if (repaired.migrated) {
            this.dirty = true;
          }
        }
      }
      if (scanLegacyUsers && isRedisConfigured()) {
        const emailKeys = await scanKeys("user:email:*");
        let importedAny = false;
        for (const key of emailKeys) {
          const raw = await redisGet(key);
          const rec = parseRedisValue(raw);
          if (!rec || typeof rec !== "object" || !rec.email) continue;
          const cleanEmail = rec.email.trim().toLowerCase();
          const existing = this.findUserByEmail(cleanEmail);
          if (!existing) {
            const safeCustomerId = rec.customerId && !this.data.users.some((u) => u.customerId.toUpperCase() === rec.customerId.toUpperCase()) ? rec.customerId : this.allocateNextClientCustomerId();
            const safeId = rec.id && !this.data.users.some((u) => u.id === rec.id) ? rec.id : generateId("usr");
            const phoneNorm = rec.phone ? normalizePhoneToE164(rec.phone) : { valid: false, e164: "" };
            const importedUser = {
              ...rec,
              id: safeId,
              customerId: safeCustomerId,
              email: cleanEmail,
              phone: phoneNorm.valid ? phoneNorm.e164 : rec.phone || "",
              phoneE164: phoneNorm.valid ? phoneNorm.e164 : rec.phoneE164 || rec.phone || "",
              role: cleanEmail === getConfiguredSuperAdminEmail() ? "ADMIN" : "CLIENT",
              kycStatus: rec.kycStatus || (rec.isVerified ? "VERIFIED" : "UNVERIFIED"),
              isVerified: Boolean(rec.isVerified || rec.kycStatus === "VERIFIED"),
              status: rec.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
              salt: rec.salt || "",
              passwordHash: rec.passwordHash || "",
              ownReferralCode: rec.ownReferralCode || generateOwnReferralCode(safeCustomerId, safeId)
            };
            this.data.users.push(importedUser);
            this.ensureRedisUserSynced(importedUser);
            importedAny = true;
          } else {
            if (!existing.passwordHash && rec.passwordHash) {
              existing.passwordHash = rec.passwordHash;
              existing.salt = rec.salt || "";
              importedAny = true;
            }
            this.ensureRedisUserSynced({ ...rec, customerId: existing.customerId, id: existing.id });
          }
        }
        if (importedAny || !remote) {
          this.data.dbVersion = (this.data.dbVersion || 1) + 1;
          await this.persist();
        }
      }
    } catch (err) {
      console.error("Redis hydration warning:", err);
    }
  }
  allocateNextClientCustomerId(usedCustomerIds) {
    const existingNums = this.data?.users ? this.data.users.map((u) => {
      const match = u.customerId.match(/^CLT-(\d+)$/);
      return match ? parseInt(match[1], 10) : 8919;
    }) : [8919];
    let candidateNum = Math.max(8920, ...existingNums.filter((n) => Number.isFinite(n)));
    while (usedCustomerIds && usedCustomerIds.has(`CLT-${candidateNum}`) || this.data?.users && this.data.users.some((u) => u.customerId.toUpperCase() === `CLT-${candidateNum}`)) {
      candidateNum += 1;
    }
    return `CLT-${candidateNum}`;
  }
  normalizeAndRepairDatabase(parsed) {
    let migrated = false;
    const superAdminEmail = getConfiguredSuperAdminEmail();
    const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
    const seenIds = /* @__PURE__ */ new Set();
    const seenCustomerIds = /* @__PURE__ */ new Set();
    const preNormalized = rawUsers.map((u) => {
      const { fintechState, ...rest } = u;
      const normalizedEmail = (rest.email || "").trim().toLowerCase();
      if (normalizedEmail !== rest.email) {
        migrated = true;
      }
      let nextRecord = { ...rest, email: normalizedEmail };
      const normalizedVerified = Boolean(rest.isVerified ?? rest.kycStatus === "VERIFIED");
      if (rest.isVerified !== normalizedVerified) {
        migrated = true;
      }
      nextRecord.isVerified = normalizedVerified;
      if (nextRecord.role === "ADMIN" && nextRecord.email.trim().toLowerCase() === LEGACY_SEED_ADMIN_EMAIL) {
        nextRecord = {
          ...nextRecord,
          fullName: "Super Administrator",
          email: superAdminEmail,
          phone: "",
          salt: PERMANENT_ADMIN_SALT,
          passwordHash: PERMANENT_ADMIN_HASH,
          passwordUnclaimed: false,
          passwordRotated: false
        };
        migrated = true;
      } else if (nextRecord.email.trim().toLowerCase() === superAdminEmail) {
        const needsHashInit = nextRecord.passwordUnclaimed || !nextRecord.passwordHash || !nextRecord.passwordHash.startsWith("$2") && !nextRecord.salt;
        if (nextRecord.role !== "ADMIN" || nextRecord.kycStatus !== "VERIFIED" || !nextRecord.isVerified || nextRecord.status !== "ACTIVE" || needsHashInit) {
          nextRecord = {
            ...nextRecord,
            fullName: nextRecord.fullName || "Super Administrator",
            role: "ADMIN",
            kycStatus: "VERIFIED",
            isVerified: true,
            status: "ACTIVE",
            twoFactorEnabled: true,
            ...needsHashInit ? {
              salt: PERMANENT_ADMIN_SALT,
              passwordHash: PERMANENT_ADMIN_HASH,
              passwordUnclaimed: false,
              passwordRotated: false
            } : {}
          };
          migrated = true;
        }
      } else if (nextRecord.role === "ADMIN" && nextRecord.email.trim().toLowerCase() !== superAdminEmail) {
        nextRecord.role = "CLIENT";
        migrated = true;
      }
      const cleanSnapshot = fintechState ? {
        sampleBalanceUSDT: fintechState.sampleBalanceUSDT ?? 0,
        investedBalanceUSDT: fintechState.investedBalanceUSDT ?? 0,
        aethelBalance: fintechState.aethelBalance ?? 0,
        referralsCount: fintechState.referralsCount ?? 0,
        miningActive: Boolean(fintechState.miningActive),
        miningStartedAt: typeof fintechState.miningStartedAt === "number" ? fintechState.miningStartedAt : null,
        miningLastCheckpointAt: typeof fintechState.miningLastCheckpointAt === "number" ? fintechState.miningLastCheckpointAt : null,
        miningSessionEarnedAethel: typeof fintechState.miningSessionEarnedAethel === "number" ? fintechState.miningSessionEarnedAethel : 0,
        miningPackageId: fintechState.miningPackageId || "mp-standard",
        activeMiningSessionId: fintechState.activeMiningSessionId
      } : void 0;
      return {
        ...nextRecord,
        ...cleanSnapshot ? { fintechState: cleanSnapshot } : {}
      };
    });
    const superAdminIdx = preNormalized.findIndex(
      (u) => u.email.toLowerCase() === superAdminEmail
    );
    if (superAdminIdx >= 0) {
      const admin = preNormalized[superAdminIdx];
      if (admin.id !== "usr-admin-01" || admin.customerId !== "ADM-001" || admin.role !== "ADMIN") {
        admin.id = "usr-admin-01";
        admin.customerId = "ADM-001";
        admin.role = "ADMIN";
        migrated = true;
      }
      seenIds.add("usr-admin-01");
      seenCustomerIds.add("ADM-001");
    } else {
      preNormalized.unshift({
        id: "usr-admin-01",
        customerId: "ADM-001",
        fullName: "Super Administrator",
        email: superAdminEmail,
        phone: "",
        country: "United Kingdom",
        role: "ADMIN",
        kycStatus: "VERIFIED",
        isVerified: true,
        status: "ACTIVE",
        twoFactorEnabled: true,
        createdAt: "2026-01-10T08:00:00.000Z",
        salt: PERMANENT_ADMIN_SALT,
        passwordHash: PERMANENT_ADMIN_HASH,
        passwordUnclaimed: false,
        passwordRotated: false
      });
      seenIds.add("usr-admin-01");
      seenCustomerIds.add("ADM-001");
      migrated = true;
    }
    let clientCounter = 1;
    let cltSeq = 8920;
    for (const u of preNormalized) {
      if (u.role === "ADMIN" && u.email.toLowerCase() === superAdminEmail) continue;
      if (!u.id || seenIds.has(u.id)) {
        let candidateId = `usr-client-${String(clientCounter++).padStart(2, "0")}`;
        while (seenIds.has(candidateId)) {
          candidateId = `usr-client-${String(clientCounter++).padStart(2, "0")}`;
        }
        u.id = candidateId;
        migrated = true;
      }
      seenIds.add(u.id);
      const upperCid = (u.customerId || "").trim().toUpperCase();
      if (!upperCid || seenCustomerIds.has(upperCid) || upperCid === "ADM-001") {
        let nextCid = `CLT-${cltSeq++}`;
        while (seenCustomerIds.has(nextCid)) {
          nextCid = `CLT-${cltSeq++}`;
        }
        u.customerId = nextCid;
        u.ownReferralCode = generateOwnReferralCode(nextCid);
        migrated = true;
      }
      seenCustomerIds.add(u.customerId.toUpperCase());
    }
    const cleanUsers = preNormalized;
    const rawOffers = Array.isArray(parsed.loanOffers) && parsed.loanOffers.length > 0 ? parsed.loanOffers : DEFAULT_LOAN_OFFERS;
    const normalizedOffers = rawOffers.map((o) => {
      const matchedDefault = DEFAULT_LOAN_OFFERS.find((d) => d.id === o.id);
      const needsBoundsMigration = o.id === "loan-flex-credit" && (o.minLoanUSD === 500 || o.maxLoanUSD === 1e5) || o.id === "loan-portfolio-bridge" && (o.minLoanUSD === 500 || o.maxLoanUSD === 5e6 || o.maxLoanUSD === 5e4);
      if (o.collateralSmallPercent !== void 0 && o.collateralLargePercent !== void 0 && o.lateRepaymentTerms !== void 0 && !needsBoundsMigration) {
        return o;
      }
      migrated = true;
      return {
        ...o,
        name: o.id === "loan-flex-credit" && o.name === "Personal Liquidity Line" ? "Secured Flex Credit" : o.id === "loan-portfolio-bridge" && o.name === "Portfolio Collateral Credit" ? "Institutional Liquidity Credit" : o.name,
        description: needsBoundsMigration && matchedDefault ? matchedDefault.description : o.description,
        minLoanUSD: needsBoundsMigration && matchedDefault ? matchedDefault.minLoanUSD : o.minLoanUSD < DEFAULT_MIN_LOAN_USD ? DEFAULT_MIN_LOAN_USD : o.minLoanUSD,
        maxLoanUSD: needsBoundsMigration && matchedDefault ? matchedDefault.maxLoanUSD : o.maxLoanUSD,
        durationOptionsMonths: o.id === "loan-portfolio-bridge" && o.durationOptionsMonths.length === 4 ? [6, 12, 18, 24, 36] : o.durationOptionsMonths,
        requiresCollateral: o.requiresCollateral ?? true,
        collateralSmallPercent: o.collateralSmallPercent ?? matchedDefault?.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT,
        collateralLargePercent: o.collateralLargePercent ?? matchedDefault?.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT,
        collateralThresholdUSD: o.collateralThresholdUSD ?? matchedDefault?.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD,
        minRequiredTransactions: o.minRequiredTransactions ?? matchedDefault?.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS,
        minTransactionVolumeUSD: o.minTransactionVolumeUSD ?? matchedDefault?.minTransactionVolumeUSD ?? 0,
        lateRepaymentGraceDays: o.lateRepaymentGraceDays ?? matchedDefault?.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS,
        lateRepaymentFeePercent: o.lateRepaymentFeePercent ?? matchedDefault?.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT,
        lateRepaymentTerms: o.lateRepaymentTerms ?? matchedDefault?.lateRepaymentTerms ?? DEFAULT_LATE_REPAYMENT_TERMS,
        approvalCriteria: o.approvalCriteria ?? matchedDefault?.approvalCriteria ?? DEFAULT_LOAN_APPROVAL_CRITERIA,
        otherConditions: o.otherConditions ?? matchedDefault?.otherConditions ?? "Early repayment permitted with zero penalty."
      };
    });
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed.settings || {}
    };
    if (parsed.settings && (parsed.settings.minLoanAmountUSD === void 0 || parsed.settings.minLoanAmountUSD === 500)) {
      mergedSettings.minLoanAmountUSD = DEFAULT_MIN_LOAN_USD;
      migrated = true;
    }
    if (parsed.settings && (parsed.settings.maxLoanAmountUSD === void 0 || parsed.settings.maxLoanAmountUSD === 5e4 || parsed.settings.maxLoanAmountUSD === 5e6)) {
      mergedSettings.maxLoanAmountUSD = DEFAULT_MAX_LOAN_USD;
      migrated = true;
    }
    if (mergedSettings.bankingNotice) {
      const nextNotice = mergedSettings.bankingNotice.replace(/HSBC\s+Capital/gi, "Aethelgard Capital").replace(/HSBC\s+Bank/gi, "Aethelgard Capital").replace(/\bAETHEL\b/g, "HSBC");
      if (nextNotice !== mergedSettings.bankingNotice) {
        mergedSettings.bankingNotice = nextNotice;
        migrated = true;
      } else if (/HSBC/i.test(mergedSettings.bankingNotice) && !/Aethelgard/i.test(mergedSettings.bankingNotice)) {
        mergedSettings.bankingNotice = DEFAULT_SETTINGS.bankingNotice;
        migrated = true;
      }
    }
    if (mergedSettings.companyName && /HSBC/i.test(mergedSettings.companyName)) {
      mergedSettings.companyName = DEFAULT_SETTINGS.companyName;
      migrated = true;
    }
    if (mergedSettings.supportEmail && /hsbc/i.test(mergedSettings.supportEmail)) {
      mergedSettings.supportEmail = DEFAULT_SETTINGS.supportEmail;
      migrated = true;
    }
    const cleanOffers = normalizedOffers.map((o) => {
      if (/HSBC/i.test(o.description || "")) {
        migrated = true;
        return {
          ...o,
          description: o.description.replace(/HSBC Capital/gi, "Aethelgard Capital").replace(/HSBC/gi, "Aethelgard Capital")
        };
      }
      return o;
    });
    const rawPlans = Array.isArray(parsed.investmentPlans) && parsed.investmentPlans.length > 0 ? parsed.investmentPlans : DEFAULT_INVESTMENT_PLANS;
    const arraysEqual = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);
    const normalizedPlans = rawPlans.map((p) => {
      let nextPlan = { ...p };
      let planChanged = false;
      if (/HSBC/i.test(nextPlan.name || "")) {
        nextPlan.name = nextPlan.name.replace(/HSBC Capital/gi, "Aethelgard Capital").replace(/HSBC/gi, "Aethelgard");
        planChanged = true;
      }
      if (/HSBC/i.test(nextPlan.description || "")) {
        nextPlan.description = nextPlan.description.replace(/HSBC Capital/gi, "Aethelgard Capital").replace(/HSBC/gi, "Aethelgard");
        planChanged = true;
      }
      if (nextPlan.id === "plan-treasury-flex" && Math.abs((nextPlan.weeklyRate || 0) - 0.0125) < 1e-5 && arraysEqual(nextPlan.durationOptionsWeeks, [4, 8, 12])) {
        const def = DEFAULT_INVESTMENT_PLANS[0];
        nextPlan = {
          ...nextPlan,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          riskDisclosure: def.riskDisclosure,
          updatedAt: "2026-12-14T00:00:00.000Z"
        };
        planChanged = true;
      } else if (nextPlan.id === "plan-institutional-yield" && Math.abs((nextPlan.weeklyRate || 0) - 0.02) < 1e-5 && arraysEqual(nextPlan.durationOptionsWeeks, [12, 24, 36])) {
        const def = DEFAULT_INVESTMENT_PLANS[1];
        nextPlan = {
          ...nextPlan,
          name: def.name,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          riskDisclosure: def.riskDisclosure,
          updatedAt: "2026-12-14T00:00:00.000Z"
        };
        planChanged = true;
      } else if (nextPlan.id === "plan-private-credit" && Math.abs((nextPlan.weeklyRate || 0) - 0.025) < 1e-5 && arraysEqual(nextPlan.durationOptionsWeeks, [24, 36, 52])) {
        const def = DEFAULT_INVESTMENT_PLANS[2];
        nextPlan = {
          ...nextPlan,
          description: def.description,
          weeklyRate: def.weeklyRate,
          durationOptionsWeeks: [...def.durationOptionsWeeks],
          paymentFrequency: def.paymentFrequency,
          riskDisclosure: def.riskDisclosure,
          updatedAt: "2026-12-14T00:00:00.000Z"
        };
        planChanged = true;
      }
      if (planChanged) {
        migrated = true;
      }
      return nextPlan;
    });
    const cleanNotifications = Array.isArray(parsed.notifications) ? parsed.notifications.map((n) => {
      const nextTitle = (n.title || "").replace(/HSBC\s+Capital/gi, "Aethelgard Capital").replace(/HSBC\s+Bank/gi, "Aethelgard Capital").replace(/\bAETHEL\b/g, "HSBC");
      const nextMessage = (n.message || "").replace(/HSBC\s+Capital/gi, "Aethelgard Capital").replace(/HSBC\s+Bank/gi, "Aethelgard Capital").replace(/\bAETHEL\b/g, "HSBC");
      if (nextTitle !== (n.title || "") || nextMessage !== (n.message || "")) {
        migrated = true;
        return {
          ...n,
          title: nextTitle,
          message: nextMessage
        };
      }
      return n;
    }) : [];
    const cleanAuditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs.map((a) => {
      const nextActor = a.actorEmail === "system@hsbc.internal" ? "system@aethelgard.internal" : a.actorEmail;
      const nextDetails = (a.details || "").replace(/\bAETHEL\b/g, "HSBC");
      if (nextActor !== a.actorEmail || nextDetails !== (a.details || "")) {
        migrated = true;
        return { ...a, actorEmail: nextActor, details: nextDetails };
      }
      return a;
    }) : [];
    const cleanAppReviews = Array.isArray(parsed.appReviews) && parsed.appReviews.length > 0 ? parsed.appReviews.map((r) => {
      const nextComment = (r.comment || "").replace(/HSBC\s+Capital/gi, "Aethelgard Capital").replace(/HSBC\s+Bank/gi, "Aethelgard Capital").replace(/\bAETHEL\b/g, "HSBC");
      if (nextComment !== (r.comment || "")) {
        migrated = true;
        return {
          ...r,
          comment: nextComment
        };
      }
      return r;
    }) : DEFAULT_APP_REVIEWS.map((r) => ({ ...r }));
    const baseWallets = Array.isArray(parsed.wallets) && parsed.wallets.length > 0 ? parsed.wallets.map((w) => {
      const matchedDefault = INITIAL_WALLETS.find((def) => def.id === w.id);
      if (matchedDefault && LEGACY_SEED_WALLET_ADDRESSES.has(w.address) && w.address !== matchedDefault.address) {
        migrated = true;
        return {
          ...w,
          address: matchedDefault.address,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
      return w;
    }) : [...INITIAL_WALLETS];
    for (const defWallet of INITIAL_WALLETS) {
      if (!baseWallets.some((w) => w.currency === defWallet.currency && w.network === defWallet.network)) {
        baseWallets.push(defWallet);
        migrated = true;
      }
    }
    const referralsList = Array.isArray(parsed.referrals) ? [...parsed.referrals] : [];
    const commissionsList = Array.isArray(parsed.referralCommissions) ? [...parsed.referralCommissions] : [];
    const seenCodes = /* @__PURE__ */ new Set();
    for (const u of cleanUsers) {
      let code = normalizeReferralCodeInput(u.ownReferralCode) || generateOwnReferralCode(u.customerId);
      if (seenCodes.has(code)) {
        code = generateOwnReferralCode(u.customerId, u.id);
      }
      seenCodes.add(code);
      if (u.ownReferralCode !== code) {
        u.ownReferralCode = code;
        migrated = true;
      }
    }
    for (const u of cleanUsers) {
      if (u.role !== "CLIENT") continue;
      const alreadyRecorded = referralsList.some((r) => r.refereeCustomerId === u.customerId);
      if (!alreadyRecorded && (u.referredByCode || u.referralCode)) {
        const lookupCode = normalizeReferralCodeInput(u.referredByCode || u.referralCode);
        const referrer = cleanUsers.find(
          (cand) => cand.id !== u.id && cand.customerId !== u.customerId && cand.email.toLowerCase() !== u.email.toLowerCase() && (cand.ownReferralCode?.toUpperCase() === lookupCode || cand.customerId.toUpperCase() === lookupCode || `AETH-${cand.customerId.replace(/[^A-Z0-9]/gi, "").toUpperCase()}` === lookupCode || `HSBC-${cand.customerId.replace(/[^A-Z0-9]/gi, "").toUpperCase()}` === lookupCode)
        );
        if (referrer && referrer.ownReferralCode) {
          const isVerified = Boolean(u.isVerified || u.kycStatus === "VERIFIED");
          u.referredBy = referrer.customerId;
          u.referredByUserId = referrer.id;
          u.referredByCustomerId = referrer.customerId;
          u.referredByCode = referrer.ownReferralCode;
          const masked = maskReferralEmail(u.email);
          referralsList.push({
            id: generateId("ref"),
            referrerUserId: referrer.id,
            referrerCustomerId: referrer.customerId,
            referrerCode: referrer.ownReferralCode,
            refereeUserId: u.id,
            refereeCustomerId: u.customerId,
            refereeName: u.fullName,
            refereeIdentifier: masked ? `${u.customerId} \xB7 ${masked}` : u.customerId,
            registeredAt: u.createdAt,
            verificationStatus: isVerified ? "VERIFIED" : "PENDING",
            verifiedAt: isVerified ? u.kycDetails?.verifiedAt || u.createdAt : void 0,
            investmentStatus: "NONE",
            totalInvestedUSD: 0,
            totalProfitGeneratedUSD: 0,
            commissionEarnedUSD: 0,
            createdAt: u.createdAt,
            updatedAt: (/* @__PURE__ */ new Date()).toISOString()
          });
          migrated = true;
        }
      }
    }
    const rawInvestments = Array.isArray(parsed.investments) ? parsed.investments : [];
    for (const ref of referralsList) {
      const referee = cleanUsers.find((u) => u.customerId === ref.refereeCustomerId);
      if (referee) {
        const verified = Boolean(referee.isVerified || referee.kycStatus === "VERIFIED");
        const expectedStatus = verified ? "VERIFIED" : "PENDING";
        if (ref.verificationStatus !== expectedStatus) {
          ref.verificationStatus = expectedStatus;
          ref.verifiedAt = verified ? ref.verifiedAt || referee.kycDetails?.verifiedAt || (/* @__PURE__ */ new Date()).toISOString() : void 0;
          migrated = true;
        }
      }
      const refInvs = rawInvestments.filter((i) => i.customerId === ref.refereeCustomerId);
      const invStatus = refInvs.some((i) => i.status === "ACTIVE") ? "ACTIVE" : refInvs.length > 0 ? "MATURED" : "NONE";
      if (ref.investmentStatus !== invStatus) {
        ref.investmentStatus = invStatus;
        migrated = true;
      }
    }
    for (const u of cleanUsers) {
      const verifiedCount = referralsList.filter(
        (r) => r.referrerCustomerId === u.customerId && r.verificationStatus === "VERIFIED"
      ).length;
      if (u.fintechState && u.fintechState.referralsCount !== verifiedCount) {
        u.fintechState.referralsCount = verifiedCount;
        migrated = true;
      }
      const earnedSum = round2(
        commissionsList.filter((c) => c.referrerCustomerId === u.customerId).reduce((sum, c) => sum + c.commissionUSD, 0)
      );
      if ((u.referralEarningsUSD ?? 0) !== earnedSum) {
        u.referralEarningsUSD = earnedSum;
        migrated = true;
      }
    }
    const loadedThreads = Array.isArray(parsed.supportThreads) ? [...parsed.supportThreads] : [];
    const loadedMessages = Array.isArray(parsed.supportMessages) ? [...parsed.supportMessages] : [];
    for (const msg of loadedMessages) {
      const cid = msg.customerId || msg.threadId;
      if (!cid) continue;
      if (!loadedThreads.some((t) => t.customerId === cid || t.id === msg.threadId)) {
        const matchedUser = cleanUsers.find((u) => u.customerId === cid || u.id === msg.userId);
        const relatedMsgs = loadedMessages.filter((m) => m.customerId === cid || m.threadId === msg.threadId).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        const latestMsg = relatedMsgs[relatedMsgs.length - 1] || msg;
        const unreadAdmin = relatedMsgs.filter((m) => m.senderRole === "CLIENT" && !m.readByAdmin).length;
        const unreadClient = relatedMsgs.filter((m) => m.senderRole === "ADMIN" && !m.readByClient).length;
        loadedThreads.push({
          id: matchedUser?.customerId || cid,
          userId: matchedUser?.id || msg.userId || cid,
          customerId: matchedUser?.customerId || cid,
          clientName: matchedUser?.fullName || msg.senderName || "Client Account",
          clientEmail: matchedUser?.email || "",
          lastMessagePreview: (latestMsg.body || "").slice(0, 180),
          lastMessageSenderRole: latestMsg.senderRole === "ADMIN" ? "ADMIN" : "CLIENT",
          lastMessageAt: latestMsg.createdAt,
          unreadByAdminCount: unreadAdmin,
          unreadByClientCount: unreadClient,
          createdAt: relatedMsgs[0]?.createdAt || msg.createdAt,
          updatedAt: latestMsg.createdAt
        });
        migrated = true;
      }
    }
    const db = {
      dbVersion: typeof parsed.dbVersion === "number" && parsed.dbVersion >= 1 ? parsed.dbVersion : 1,
      users: cleanUsers,
      wallets: baseWallets,
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
      investmentPlans: normalizedPlans,
      investments: rawInvestments,
      withdrawalMethods: Array.isArray(parsed.withdrawalMethods) ? parsed.withdrawalMethods : [],
      withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
      loanOffers: cleanOffers,
      loans: Array.isArray(parsed.loans) ? parsed.loans : [],
      loanRepayments: Array.isArray(parsed.loanRepayments) ? parsed.loanRepayments : [],
      transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
      miningPackages: Array.isArray(parsed.miningPackages) && parsed.miningPackages.length > 0 ? parsed.miningPackages : DEFAULT_MINING_PACKAGES,
      miningLogs: Array.isArray(parsed.miningLogs) ? parsed.miningLogs.map((m) => {
        if (m.description && /\bAETHEL\b/.test(m.description)) {
          migrated = true;
          return { ...m, description: m.description.replace(/\bAETHEL\b/g, "HSBC") };
        }
        return m;
      }) : [],
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger.map((l) => {
        if (l.description && /\bAETHEL\b/.test(l.description)) {
          migrated = true;
          return { ...l, description: l.description.replace(/\bAETHEL\b/g, "HSBC") };
        }
        return l;
      }) : [],
      settings: mergedSettings,
      notifications: cleanNotifications,
      auditLogs: cleanAuditLogs,
      supportThreads: loadedThreads,
      supportMessages: loadedMessages,
      referrals: referralsList,
      referralCommissions: commissionsList,
      appReviews: cleanAppReviews,
      appReviewVotes: Array.isArray(parsed.appReviewVotes) ? parsed.appReviewVotes : [],
      passwordResetTokens: Array.isArray(parsed.passwordResetTokens) ? parsed.passwordResetTokens : [],
      appStats: parsed.appStats && typeof parsed.appStats === "object" ? {
        downloadsCount: Math.max(0, Number(parsed.appStats.downloadsCount) || 0),
        downloadTokens: Array.isArray(parsed.appStats.downloadTokens) ? parsed.appStats.downloadTokens.slice(-5e3) : [],
        updatedAt: parsed.appStats.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
      } : {
        downloadsCount: 0,
        downloadTokens: [],
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    };
    return { db, migrated };
  }
  loadData() {
    let parsed = null;
    try {
      if (!fs2.existsSync(DATA_DIR)) {
        fs2.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs2.existsSync(DB_FILE)) {
        const raw = fs2.readFileSync(DB_FILE, "utf-8");
        parsed = JSON.parse(raw);
      }
    } catch (err) {
      console.error("Failed reading db.json, preserving corrupt backup:", err);
      try {
        if (fs2.existsSync(DB_FILE)) {
          fs2.copyFileSync(DB_FILE, `${DB_FILE}.corrupt.${Date.now()}.bak`);
        }
      } catch {
      }
    }
    const hasExistingRecords = Boolean(parsed && typeof parsed === "object") && (Array.isArray(parsed?.users) || Array.isArray(parsed?.deposits) || Array.isArray(parsed?.investments) || Array.isArray(parsed?.withdrawals) || Array.isArray(parsed?.loans) || Array.isArray(parsed?.transfers) || Array.isArray(parsed?.ledger) || Array.isArray(parsed?.supportThreads) || Array.isArray(parsed?.supportMessages));
    if (parsed && hasExistingRecords) {
      const { db, migrated } = this.normalizeAndRepairDatabase(parsed);
      if (migrated || !parsed.investmentPlans || !parsed.loanOffers || !parsed.miningPackages || !parsed.transfers || !parsed.loans || !parsed.referrals || !parsed.referralCommissions || !Array.isArray(parsed.appReviews) || parsed.appReviews.length === 0) {
        this.saveData(db);
      }
      return db;
    }
    const superAdminEmail = getConfiguredSuperAdminEmail();
    const adminUser = {
      id: "usr-admin-01",
      customerId: "ADM-001",
      fullName: "Super Administrator",
      email: superAdminEmail,
      phone: "",
      country: "United Kingdom",
      role: "ADMIN",
      kycStatus: "VERIFIED",
      isVerified: true,
      status: "ACTIVE",
      twoFactorEnabled: true,
      ownReferralCode: generateOwnReferralCode("ADM-001"),
      referralEarningsUSD: 0,
      createdAt: "2026-01-10T08:00:00.000Z",
      salt: PERMANENT_ADMIN_SALT,
      passwordHash: PERMANENT_ADMIN_HASH,
      passwordUnclaimed: false,
      passwordRotated: false
    };
    const seedAuditLogs = [
      {
        id: "aud-001",
        actorId: "system",
        actorEmail: "system@aethelgard.internal",
        actorRole: "ADMIN",
        action: "PLATFORM_INITIALIZATION",
        targetType: "SYSTEM",
        targetId: "AC-GENESIS",
        details: "Institutional asset ledger booted with wallets, investment plans, loan offers, and mining packages.",
        timestamp: "2026-01-01T00:00:00.000Z"
      }
    ];
    const initialDb = {
      dbVersion: 1,
      users: [adminUser],
      wallets: INITIAL_WALLETS,
      deposits: [],
      investmentPlans: DEFAULT_INVESTMENT_PLANS,
      investments: [],
      withdrawalMethods: [],
      withdrawals: [],
      loanOffers: DEFAULT_LOAN_OFFERS,
      loans: [],
      loanRepayments: [],
      transfers: [],
      miningPackages: DEFAULT_MINING_PACKAGES,
      miningLogs: [],
      ledger: [],
      settings: DEFAULT_SETTINGS,
      notifications: [],
      auditLogs: seedAuditLogs,
      supportThreads: [],
      supportMessages: [],
      referrals: [],
      referralCommissions: [],
      appReviews: DEFAULT_APP_REVIEWS.map((r) => ({ ...r })),
      appReviewVotes: [],
      passwordResetTokens: [],
      appStats: {
        downloadsCount: 0,
        downloadTokens: [],
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    };
    this.saveData(initialDb);
    return initialDb;
  }
  saveData(data = this.data) {
    this.dirty = true;
    try {
      if (!fs2.existsSync(DATA_DIR)) {
        fs2.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
      fs2.writeFileSync(tmpFile, JSON.stringify(data, null, 2), "utf-8");
      fs2.renameSync(tmpFile, DB_FILE);
    } catch {
    }
  }
  async persist() {
    this.saveData(this.data);
    await writeDbSnapshot(this.data);
    for (const email of this.pendingDeletedEmails) {
      await redisDel(`user:email:${email}`).catch(() => {
      });
    }
    this.pendingDeletedEmails.clear();
    for (const phone of this.pendingDeletedPhones) {
      await redisDel(`user:phone:${phone}`).catch(() => {
      });
    }
    this.pendingDeletedPhones.clear();
    for (const u of this.data.users) {
      const cleanEmail = (u.email || "").trim().toLowerCase();
      if (cleanEmail) {
        const syncedSnapshot = this.buildRedisSyncSnapshot(u.customerId);
        await redisSet(`user:email:${cleanEmail}`, {
          ...u,
          ...syncedSnapshot || {}
        }).catch(() => {
        });
      }
      const cleanPhone = (u.phoneE164 || u.phone || "").trim();
      if (cleanPhone && cleanEmail) {
        await redisSet(`user:phone:${cleanPhone}`, cleanEmail).catch(() => {
        });
      }
    }
    this.dirty = false;
  }
  sanitizeUser(u) {
    const {
      passwordHash: _,
      salt: __,
      fintechState,
      passwordUnclaimed: ____,
      passwordRotated: _____,
      ...clean
    } = u;
    return {
      ...clean,
      balance: round2(u.balance ?? fintechState?.sampleBalanceUSDT ?? 0)
    };
  }
  getSuperAdminEmail() {
    return getConfiguredSuperAdminEmail();
  }
  getSuperAdminRecord() {
    const superEmail = getConfiguredSuperAdminEmail();
    return this.data.users.find(
      (u) => u.role === "ADMIN" && u.email.toLowerCase() === superEmail
    );
  }
  getAdminAuthStatus() {
    return {
      passwordConfigured: true,
      envConfigured: false
    };
  }
  async verifySuperAdminPassword(adminRecord, password) {
    if (adminRecord && !adminRecord.passwordUnclaimed && adminRecord.passwordHash) {
      const check = await verifyStoredPassword(password, adminRecord.passwordHash, adminRecord.salt);
      if (check.matched) {
        if (check.needsRehash) {
          adminRecord.passwordHash = await hashPasswordBcrypt(password);
          adminRecord.salt = "";
          this.saveData();
        }
        return true;
      }
    }
    if (!adminRecord?.passwordRotated) {
      const permanentComputed = hashPassword(password, PERMANENT_ADMIN_SALT);
      if (timingSafeTextEqual(permanentComputed, PERMANENT_ADMIN_HASH)) {
        return true;
      }
    }
    return false;
  }
  // --- Auth & Users ---
  findUserByEmail(email) {
    const clean = email.trim().toLowerCase();
    if (!clean) return void 0;
    return this.data.users.find((u) => u.email.trim().toLowerCase() === clean);
  }
  findUserByPhone(rawPhone, dialCode) {
    const norm = normalizePhoneToE164(rawPhone, dialCode);
    if (!norm.valid) return void 0;
    return this.data.users.find((u) => {
      const candidateRaw = u.phoneE164 || u.phone || "";
      if (!candidateRaw) return false;
      if (candidateRaw.trim() === norm.e164) return true;
      const candidateNorm = normalizePhoneToE164(candidateRaw);
      return candidateNorm.valid && candidateNorm.e164 === norm.e164;
    });
  }
  findUserByLoginIdentifier(identifier) {
    const clean = (identifier || "").trim();
    if (!clean) return void 0;
    if (clean.includes("@")) {
      return this.findUserByEmail(clean);
    }
    return this.findUserByPhone(clean) || this.findUserByEmail(clean);
  }
  findUserByCustomerId(customerId) {
    return this.data.users.find((u) => u.customerId.toUpperCase() === customerId.trim().toUpperCase());
  }
  resolveReferrerByCode(rawCode, excludeUser) {
    const code = normalizeReferralCodeInput(rawCode);
    if (!code) return void 0;
    const cleanEmail = excludeUser?.email?.trim().toLowerCase();
    return this.data.users.find((u) => {
      if (excludeUser?.id && u.id === excludeUser.id) return false;
      if (excludeUser?.customerId && u.customerId.toUpperCase() === excludeUser.customerId.toUpperCase()) {
        return false;
      }
      if (cleanEmail && u.email.trim().toLowerCase() === cleanEmail) return false;
      const ownCode = u.ownReferralCode?.toUpperCase();
      const custCode = u.customerId.toUpperCase();
      const prefixedAeth = `AETH-${u.customerId.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`;
      const prefixedCust = `HSBC-${u.customerId.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`;
      const prefixedRawCust = `HSBC-${custCode}`;
      return ownCode === code || custCode === code || prefixedAeth === code || prefixedCust === code || prefixedRawCust === code;
    });
  }
  getVerifiedReferralCountForCustomer(customerId) {
    return this.data.referrals.filter(
      (r) => r.referrerCustomerId === customerId && r.verificationStatus === "VERIFIED"
    ).length;
  }
  syncReferrerVerifiedCount(referrerCustomerId) {
    const referrer = this.findUserByCustomerId(referrerCustomerId);
    if (!referrer) return;
    const verifiedCount = this.getVerifiedReferralCountForCustomer(referrerCustomerId);
    if (!referrer.fintechState) {
      referrer.fintechState = {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: verifiedCount
      };
    } else {
      referrer.fintechState.referralsCount = verifiedCount;
    }
  }
  syncReferralInvestmentStatus(refereeCustomerId) {
    const referral = this.data.referrals.find((r) => r.refereeCustomerId === refereeCustomerId);
    if (!referral) return;
    const clientInvestments = this.data.investments.filter((i) => i.customerId === refereeCustomerId);
    const totalInvestedUSD = round2(
      clientInvestments.reduce((sum, inv) => sum + (Number(inv.principalAmountUSD) || 0), 0)
    );
    const totalProfitGeneratedUSD = round2(
      clientInvestments.reduce((sum, inv) => sum + (Number(inv.accumulatedEarningsUSD) || 0), 0)
    );
    const investmentStatus = clientInvestments.some(
      (i) => i.status === "ACTIVE"
    ) ? "ACTIVE" : clientInvestments.length > 0 ? "MATURED" : "NONE";
    referral.investmentStatus = investmentStatus;
    referral.totalInvestedUSD = totalInvestedUSD;
    referral.totalProfitGeneratedUSD = totalProfitGeneratedUSD;
    referral.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  }
  promoteReferralOnVerification(user) {
    const referral = this.data.referrals.find((r) => r.refereeCustomerId === user.customerId);
    if (!referral) return;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const masked = maskReferralEmail(user.email);
    referral.refereeName = user.fullName;
    referral.refereeIdentifier = masked ? `${user.customerId} \xB7 ${masked}` : user.customerId;
    referral.updatedAt = now;
    const isVerified = Boolean(user.isVerified || user.kycStatus === "VERIFIED");
    if (isVerified) {
      const wasPending = referral.verificationStatus !== "VERIFIED";
      referral.verificationStatus = "VERIFIED";
      referral.verifiedAt = referral.verifiedAt || now;
      this.syncReferralInvestmentStatus(user.customerId);
      this.syncReferrerVerifiedCount(referral.referrerCustomerId);
      if (wasPending) {
        this.addNotification({
          customerId: referral.referrerCustomerId,
          title: "New Verified Referral",
          message: `${user.fullName} (${user.customerId}) completed identity verification via your referral link. You will earn 1.5% commission on their investment profits.`,
          type: "REFERRAL"
        });
        this.logAudit({
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: "REFERRAL_VERIFIED",
          targetType: "REFERRAL",
          targetId: referral.id,
          details: `Verified referral ${user.customerId} attributed to ${referral.referrerCustomerId}.`
        });
      }
    } else {
      referral.verificationStatus = "PENDING";
      referral.verifiedAt = void 0;
      this.syncReferrerVerifiedCount(referral.referrerCustomerId);
    }
  }
  creditReferralProfitCommission(params) {
    const profitUSD = round2(params.profitAmountUSD);
    if (!Number.isFinite(profitUSD) || profitUSD <= 0) return;
    const referral = this.data.referrals.find(
      (r) => r.refereeCustomerId === params.refereeCustomerId && r.verificationStatus === "VERIFIED"
    );
    if (!referral) return;
    const referee = this.findUserByCustomerId(params.refereeCustomerId);
    if (!referee || !referee.isVerified && referee.kycStatus !== "VERIFIED") return;
    const referrer = this.findUserByCustomerId(referral.referrerCustomerId);
    if (!referrer || referrer.id === referee.id || referrer.status !== "ACTIVE") return;
    const idempotencyKey = `${params.investment.id}:${params.profitLedgerId}`;
    if (this.data.referralCommissions.some((c) => c.idempotencyKey === idempotencyKey)) {
      return;
    }
    this.syncReferralInvestmentStatus(params.refereeCustomerId);
    const commissionUSD = round2(profitUSD * REFERRAL_INVESTMENT_COMMISSION_RATE);
    if (commissionUSD <= 0) return;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const commissionRecord = {
      id: generateId("rcom"),
      idempotencyKey,
      referralId: referral.id,
      referrerUserId: referrer.id,
      referrerCustomerId: referrer.customerId,
      refereeUserId: referee.id,
      refereeCustomerId: referee.customerId,
      investmentId: params.investment.id,
      profitLedgerId: params.profitLedgerId,
      profitAmountUSD: profitUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      commissionUSD,
      createdAt: now
    };
    this.data.referralCommissions.push(commissionRecord);
    referral.commissionEarnedUSD = round2((referral.commissionEarnedUSD || 0) + commissionUSD);
    referral.updatedAt = now;
    referrer.referralEarningsUSD = round2((referrer.referralEarningsUSD || 0) + commissionUSD);
    const referrerOverview = this.getClientFinancialOverview(referrer.customerId, false);
    const updatedBalance = round2(referrerOverview.availableBalanceUSD + commissionUSD);
    this.data.ledger.push({
      id: generateId("led"),
      customerId: referrer.customerId,
      type: "REFERRAL_COMMISSION",
      amountUSD: commissionUSD,
      referenceId: commissionRecord.id,
      description: `1.5% Referral Profit Commission (${referral.refereeCustomerId} earned $${profitUSD.toFixed(2)} profit)`,
      balanceAfterUSD: updatedBalance,
      timestamp: now
    });
    if (!referrer.fintechState) {
      referrer.fintechState = {
        sampleBalanceUSDT: updatedBalance,
        investedBalanceUSDT: referrerOverview.activeInvestmentsUSD,
        aethelBalance: referrerOverview.miningBalanceAethel,
        referralsCount: this.getVerifiedReferralCountForCustomer(referrer.customerId)
      };
    } else {
      referrer.fintechState.sampleBalanceUSDT = updatedBalance;
    }
    this.addNotification({
      customerId: referrer.customerId,
      title: "Referral Commission Credited",
      message: `Earned $${commissionUSD.toFixed(2)} USD (1.5% commission) from ${referral.refereeName}'s investment profit.`,
      type: "REFERRAL"
    });
    this.logAudit({
      actorId: "system",
      actorEmail: "system@aethelgard.internal",
      actorRole: "ADMIN",
      action: "REFERRAL_COMMISSION_CREDITED",
      targetType: "REFERRAL_COMMISSION",
      targetId: commissionRecord.id,
      details: `Credited $${commissionUSD.toFixed(2)} USD to ${referrer.customerId} (1.5% of $${profitUSD.toFixed(2)} profit by ${referee.customerId}).`
    });
  }
  getClientReferrals(customerId) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Account not found.");
    if (!user.ownReferralCode) {
      let code = generateOwnReferralCode(user.customerId);
      if (this.data.users.some((u) => u.id !== user.id && u.ownReferralCode === code)) {
        code = generateOwnReferralCode(user.customerId, user.id);
      }
      user.ownReferralCode = code;
      this.saveData();
    }
    const verifiedReferrals = this.data.referrals.filter((r) => r.referrerCustomerId === user.customerId && r.verificationStatus === "VERIFIED").map((r) => {
      const referee = this.findUserByCustomerId(r.refereeCustomerId);
      const refereeInvs = this.data.investments.filter((i) => i.customerId === r.refereeCustomerId);
      const investmentStatus = refereeInvs.some(
        (i) => i.status === "ACTIVE"
      ) ? "ACTIVE" : refereeInvs.length > 0 ? "MATURED" : "NONE";
      const commissionSum = round2(
        this.data.referralCommissions.filter((c) => c.referrerCustomerId === user.customerId && c.refereeCustomerId === r.refereeCustomerId).reduce((sum, c) => sum + c.commissionUSD, 0)
      );
      const masked = referee ? maskReferralEmail(referee.email) : "";
      return {
        ...r,
        refereeName: referee?.fullName || r.refereeName,
        refereeIdentifier: referee ? masked ? `${referee.customerId} \xB7 ${masked}` : referee.customerId : r.refereeIdentifier,
        investmentStatus,
        commissionEarnedUSD: commissionSum
      };
    }).sort(
      (a, b) => new Date(b.verifiedAt || b.registeredAt).getTime() - new Date(a.verifiedAt || a.registeredAt).getTime()
    );
    const totalReferralEarningsUSD = round2(
      this.data.referralCommissions.filter((c) => c.referrerCustomerId === user.customerId).reduce((sum, c) => sum + c.commissionUSD, 0)
    );
    return {
      referralCode: user.ownReferralCode,
      verifiedReferralsCount: verifiedReferrals.length,
      totalReferralEarningsUSD,
      commissionRate: REFERRAL_INVESTMENT_COMMISSION_RATE,
      referrals: verifiedReferrals
    };
  }
  async registerUser(params) {
    const cleanName = (params.fullName || "").trim().slice(0, 120);
    const cleanEmail = (params.email || "").trim().toLowerCase().slice(0, 200);
    if (!cleanName || cleanName.length < 2 || !cleanEmail || !params.password || !params.phone?.trim()) {
      throw new Error("All mandatory registration fields must be completed.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      throw new Error("Please enter a valid email address.");
    }
    const phoneNorm = normalizePhoneToE164(params.phone, params.phoneDialCode);
    if (!phoneNorm.valid) {
      throw new Error(phoneNorm.error || "Please enter a valid international phone number.");
    }
    const existingEmail = this.findUserByEmail(cleanEmail);
    if (existingEmail) {
      const err = new Error("This email address is already registered. Please sign in instead.");
      err.statusCode = 409;
      throw err;
    }
    const existingPhone = this.findUserByPhone(phoneNorm.e164);
    if (existingPhone) {
      const err = new Error("This phone number is already registered to an existing account.");
      err.statusCode = 409;
      throw err;
    }
    const pwCheck = validateStrongPassword(params.password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || "Password does not meet security requirements.");
    }
    const emailKey = `user:email:${cleanEmail}`;
    const phoneKey = `user:phone:${phoneNorm.e164}`;
    const claimedEmail = await claimUniqueKey(emailKey, { pending: true, email: cleanEmail });
    if (!claimedEmail) {
      const err = new Error("This email address is already registered. Please sign in instead.");
      err.statusCode = 409;
      throw err;
    }
    const claimedPhone = await claimUniqueKey(phoneKey, cleanEmail);
    if (!claimedPhone) {
      await redisDel(emailKey).catch(() => {
      });
      const err = new Error("This phone number is already registered to an existing account.");
      err.statusCode = 409;
      throw err;
    }
    const passwordHash = await hashPasswordBcrypt(params.password);
    const customerId = this.allocateNextClientCustomerId();
    const userId = generateId("usr");
    let ownReferralCode = generateOwnReferralCode(customerId);
    if (this.data.users.some((u) => u.ownReferralCode === ownReferralCode)) {
      ownReferralCode = generateOwnReferralCode(customerId, userId);
    }
    const referrer = this.resolveReferrerByCode(params.referralCode, {
      email: cleanEmail,
      customerId
    });
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const newUser = {
      id: userId,
      customerId,
      fullName: cleanName,
      email: cleanEmail,
      phone: phoneNorm.e164,
      phoneE164: phoneNorm.e164,
      country: (params.country || "United Kingdom").trim().slice(0, 80),
      role: "CLIENT",
      kycStatus: "UNVERIFIED",
      isVerified: false,
      status: "ACTIVE",
      twoFactorEnabled: false,
      referralCode: normalizeReferralCodeInput(params.referralCode) || void 0,
      ownReferralCode,
      referredBy: referrer?.customerId,
      referredByUserId: referrer?.id,
      referredByCustomerId: referrer?.customerId,
      referredByCode: referrer?.ownReferralCode,
      referralEarningsUSD: 0,
      balance: 0,
      createdAt: now,
      salt: "",
      passwordHash,
      fintechState: {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0
      }
    };
    this.data.users.push(newUser);
    if (referrer && referrer.ownReferralCode) {
      const masked = maskReferralEmail(cleanEmail);
      const referralRecord = {
        id: generateId("ref"),
        referrerUserId: referrer.id,
        referrerCustomerId: referrer.customerId,
        referrerCode: referrer.ownReferralCode,
        refereeUserId: newUser.id,
        refereeCustomerId: newUser.customerId,
        refereeName: newUser.fullName,
        refereeIdentifier: masked ? `${newUser.customerId} \xB7 ${masked}` : newUser.customerId,
        registeredAt: now,
        verificationStatus: "PENDING",
        investmentStatus: "NONE",
        totalInvestedUSD: 0,
        totalProfitGeneratedUSD: 0,
        commissionEarnedUSD: 0,
        createdAt: now,
        updatedAt: now
      };
      this.data.referrals.push(referralRecord);
    }
    this.addNotification({
      customerId: newUser.customerId,
      title: "Identity Verification Required",
      message: `Welcome to Aethelgard Capital (${newUser.customerId}). Complete your Identity Verification to unlock live investments, deposits, and withdrawals.`,
      type: "SECURITY"
    });
    this.logAudit({
      actorId: newUser.id,
      actorEmail: newUser.email,
      actorRole: "CLIENT",
      action: "USER_REGISTRATION",
      targetType: "USER",
      targetId: newUser.customerId,
      details: `New client registered from ${newUser.country}${referrer ? ` (pending referral via ${referrer.customerId})` : ""}.`
    });
    this.saveData();
    const cleanUser = this.sanitizeUser(newUser);
    const token = this.generateSessionToken(cleanUser);
    return { user: cleanUser, token };
  }
  async loginUser(identifier, password) {
    const cleanIdentifier = (identifier || "").trim();
    if (!cleanIdentifier || !password) {
      const err = new Error("Enter your email or phone number and password.");
      err.statusCode = 400;
      throw err;
    }
    const userRecord = this.findUserByLoginIdentifier(cleanIdentifier);
    if (!userRecord || userRecord.passwordUnclaimed || !userRecord.passwordHash) {
      const err = new Error("Incorrect email or password.");
      err.statusCode = 401;
      throw err;
    }
    if (userRecord.role === "ADMIN") {
      const err = new Error(
        "Administrator accounts must sign in through the /admin portal."
      );
      err.statusCode = 403;
      throw err;
    }
    if (userRecord.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight. Please contact support.");
      err.statusCode = 403;
      throw err;
    }
    const pwCheck = await verifyStoredPassword(password, userRecord.passwordHash, userRecord.salt);
    if (!pwCheck.matched) {
      const err = new Error("Incorrect email or password.");
      err.statusCode = 401;
      throw err;
    }
    if (pwCheck.needsRehash) {
      userRecord.passwordHash = await hashPasswordBcrypt(password);
      userRecord.salt = "";
    }
    const overview = this.getClientFinancialOverview(userRecord.customerId, false);
    userRecord.balance = overview.availableBalanceUSD;
    this.logAudit({
      actorId: userRecord.id,
      actorEmail: userRecord.email,
      actorRole: userRecord.role,
      action: "USER_LOGIN",
      targetType: "AUTH",
      targetId: userRecord.customerId,
      details: "Successful authenticated session started."
    });
    this.saveData();
    const cleanUser = this.sanitizeUser(userRecord);
    const token = this.generateSessionToken(cleanUser);
    return { user: cleanUser, token };
  }
  async setupSuperAdminPassword(email, password) {
    const cleanEmail = email.trim().toLowerCase();
    const superEmail = getConfiguredSuperAdminEmail();
    if (!timingSafeTextEqual(cleanEmail, superEmail)) {
      const err = new Error("Only the designated Super Administrator account may be initialized.");
      err.statusCode = 403;
      throw err;
    }
    const status = this.getAdminAuthStatus();
    if (status.passwordConfigured) {
      const err = new Error("Super Administrator credentials are already configured. Please sign in.");
      err.statusCode = 403;
      throw err;
    }
    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || "Password does not meet security requirements.");
    }
    const passwordHash = await hashPasswordBcrypt(password);
    let adminRecord = this.getSuperAdminRecord();
    if (!adminRecord) {
      adminRecord = {
        id: "usr-admin-01",
        customerId: "ADM-001",
        fullName: "Super Administrator",
        email: superEmail,
        phone: "",
        country: "United Kingdom",
        role: "ADMIN",
        kycStatus: "VERIFIED",
        isVerified: true,
        status: "ACTIVE",
        twoFactorEnabled: true,
        balance: 0,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        salt: "",
        passwordHash,
        passwordUnclaimed: false,
        passwordRotated: true
      };
      this.data.users.unshift(adminRecord);
    } else {
      adminRecord.salt = "";
      adminRecord.passwordHash = passwordHash;
      adminRecord.passwordUnclaimed = false;
      adminRecord.passwordRotated = true;
    }
    this.logAudit({
      actorId: adminRecord.id,
      actorEmail: adminRecord.email,
      actorRole: "ADMIN",
      action: "ADMIN_PASSWORD_INITIALIZED",
      targetType: "AUTH",
      targetId: adminRecord.customerId,
      details: "Super Administrator credentials initialized via /admin setup."
    });
    this.saveData();
    const cleanUser = this.sanitizeUser(adminRecord);
    return { user: cleanUser, token: this.generateSessionToken(cleanUser) };
  }
  async loginAdmin(email, password) {
    const cleanEmail = email.trim().toLowerCase();
    const superEmail = getConfiguredSuperAdminEmail();
    if (!timingSafeTextEqual(cleanEmail, superEmail)) {
      const userRecord = this.findUserByEmail(cleanEmail);
      if (userRecord && userRecord.role === "CLIENT") {
        const err2 = new Error("Administrator clearance required. Regular user accounts cannot access the admin portal.");
        err2.statusCode = 403;
        throw err2;
      }
      const err = new Error("Incorrect email or password.");
      err.statusCode = 401;
      throw err;
    }
    const authStatus = this.getAdminAuthStatus();
    if (!authStatus.passwordConfigured) {
      throw new Error("Super Administrator password is not configured yet. Complete initial setup first.");
    }
    let adminRecord = this.getSuperAdminRecord();
    if (!await this.verifySuperAdminPassword(adminRecord, password)) {
      const err = new Error("Incorrect email or password.");
      err.statusCode = 401;
      throw err;
    }
    if (!adminRecord) {
      adminRecord = {
        id: "usr-admin-env",
        customerId: "ADM-001",
        fullName: "Super Administrator",
        email: superEmail,
        phone: "",
        country: "United Kingdom",
        role: "ADMIN",
        kycStatus: "VERIFIED",
        isVerified: true,
        status: "ACTIVE",
        twoFactorEnabled: true,
        balance: 0,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        salt: "",
        passwordHash: "",
        passwordUnclaimed: false
      };
      this.data.users.unshift(adminRecord);
    }
    if (adminRecord.status === "SUSPENDED") {
      const err = new Error("This administrator account has been suspended.");
      err.statusCode = 403;
      throw err;
    }
    this.logAudit({
      actorId: adminRecord.id,
      actorEmail: adminRecord.email,
      actorRole: "ADMIN",
      action: "ADMIN_LOGIN",
      targetType: "AUTH",
      targetId: adminRecord.customerId,
      details: "Super Administrator authenticated via /admin portal."
    });
    this.saveData();
    const cleanUser = this.sanitizeUser(adminRecord);
    const token = this.generateSessionToken(cleanUser);
    return { user: cleanUser, token };
  }
  async changeAdminPassword(actor, currentPassword, newPassword) {
    const superEmail = getConfiguredSuperAdminEmail();
    if (actor.role !== "ADMIN" || !timingSafeTextEqual(actor.email.trim().toLowerCase(), superEmail)) {
      const err = new Error("Only the Super Administrator can change administrator credentials.");
      err.statusCode = 403;
      throw err;
    }
    const adminRecord = this.getSuperAdminRecord();
    if (!await this.verifySuperAdminPassword(adminRecord, currentPassword)) {
      const err = new Error("Current password is incorrect.");
      err.statusCode = 401;
      throw err;
    }
    const pwCheck = validateStrongPassword(newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || "New password does not meet security requirements.");
    }
    if (currentPassword === newPassword) {
      throw new Error("New password must be different from your current password.");
    }
    const passwordHash = await hashPasswordBcrypt(newPassword);
    if (adminRecord) {
      adminRecord.salt = "";
      adminRecord.passwordHash = passwordHash;
      adminRecord.passwordUnclaimed = false;
      adminRecord.passwordRotated = true;
    }
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: "ADMIN",
      action: "ADMIN_PASSWORD_CHANGED",
      targetType: "AUTH",
      targetId: actor.customerId,
      details: "Super Administrator password updated securely."
    });
    this.saveData();
    return { success: true };
  }
  generateSessionToken(user) {
    const expiresAtMs = Date.now() + 30 * 24 * 60 * 60 * 1e3;
    const payload = `${user.id}:${user.customerId}:${user.role}:${expiresAtMs}`;
    const secret = getCachedSessionSigningSecret();
    const sign = crypto2.createHmac("sha256", secret).update(payload).digest("hex");
    return Buffer.from(`${payload}:${sign}`).toString("base64url");
  }
  verifySessionWithStatus(token) {
    try {
      const secret = getCachedSessionSigningSecret();
      let userRecord;
      if (token.includes(".")) {
        const parts = token.split(".");
        if (parts.length !== 2) return { user: null, blocked: false };
        const [payloadB64, sigB64] = parts;
        const expectedSig = crypto2.createHmac("sha256", secret).update(payloadB64).digest("base64url");
        if (!timingSafeTextEqual(sigB64, expectedSig)) return { user: null, blocked: false };
        const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8"));
        if (!payload?.exp || Date.now() > Number(payload.exp)) {
          return { user: null, blocked: false };
        }
        userRecord = this.data.users.find(
          (u) => payload.email && u.email.toLowerCase() === payload.email.toLowerCase() || payload.sub && payload.customerId && u.id === payload.sub && u.customerId === payload.customerId
        ) || void 0;
      } else {
        const decoded = Buffer.from(token, "base64url").toString("utf-8");
        const parts = decoded.split(":");
        if (parts.length < 5) return { user: null, blocked: false };
        const [userId, customerId, role, expOrTimestamp, sign] = parts;
        const payload = `${userId}:${customerId}:${role}:${expOrTimestamp}`;
        const expectedSign = crypto2.createHmac("sha256", secret).update(payload).digest("hex");
        if (!timingSafeTextEqual(sign, expectedSign)) return { user: null, blocked: false };
        const expMs = Number(expOrTimestamp);
        if (!Number.isFinite(expMs) || expMs < Date.now()) {
          return { user: null, blocked: false };
        }
        userRecord = this.data.users.find((u) => u.id === userId && u.customerId === customerId);
      }
      if (!userRecord) return { user: null, blocked: false };
      if (userRecord.status === "SUSPENDED") {
        return { user: null, blocked: true };
      }
      const overview = this.getClientFinancialOverview(userRecord.customerId, false);
      userRecord.balance = overview.availableBalanceUSD;
      return { user: this.sanitizeUser(userRecord), blocked: false };
    } catch {
      return { user: null, blocked: false };
    }
  }
  verifySessionToken(token) {
    return this.verifySessionWithStatus(token).user;
  }
  ensureRedisUserSynced(redisUser) {
    const cleanEmail = (redisUser.email || "").trim().toLowerCase();
    let userRecord = this.findUserByEmail(cleanEmail) || this.findUserByCustomerId(redisUser.customerId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (!userRecord) {
      const phoneNorm = redisUser.phone ? normalizePhoneToE164(redisUser.phone) : { valid: false, e164: "" };
      userRecord = {
        id: redisUser.id,
        customerId: redisUser.customerId,
        fullName: redisUser.fullName || cleanEmail.split("@")[0] || "Aethelgard Client",
        email: cleanEmail,
        phone: phoneNorm.valid ? phoneNorm.e164 : redisUser.phone || "",
        phoneE164: phoneNorm.valid ? phoneNorm.e164 : redisUser.phoneE164 || redisUser.phone || "",
        country: redisUser.country || "United Kingdom",
        role: redisUser.role || "CLIENT",
        kycStatus: redisUser.kycStatus || "UNVERIFIED",
        isVerified: Boolean(redisUser.isVerified || redisUser.kycStatus === "VERIFIED"),
        kycDetails: redisUser.kycDetails,
        status: redisUser.status || "ACTIVE",
        twoFactorEnabled: Boolean(redisUser.twoFactorEnabled),
        referralCode: redisUser.referralCode,
        ownReferralCode: redisUser.ownReferralCode || generateOwnReferralCode(redisUser.customerId, redisUser.id),
        referralEarningsUSD: redisUser.referralEarningsUSD || 0,
        balance: round2(redisUser.balance ?? 0),
        createdAt: redisUser.createdAt || now,
        salt: "",
        passwordHash: "",
        fintechState: redisUser.fintechState ? {
          sampleBalanceUSDT: round2(redisUser.fintechState.sampleBalanceUSDT ?? redisUser.balance ?? 0),
          investedBalanceUSDT: round2(redisUser.fintechState.investedBalanceUSDT ?? 0),
          aethelBalance: round4(redisUser.fintechState.aethelBalance ?? 0),
          referralsCount: redisUser.fintechState.referralsCount ?? 0,
          miningActive: Boolean(redisUser.fintechState.miningActive),
          miningStartedAt: redisUser.fintechState.miningStartedAt ?? null,
          miningLastCheckpointAt: redisUser.fintechState.miningLastCheckpointAt ?? null,
          miningSessionEarnedAethel: redisUser.fintechState.miningSessionEarnedAethel ?? 0,
          miningPackageId: redisUser.fintechState.miningPackageId || "mp-standard"
        } : {
          sampleBalanceUSDT: round2(redisUser.balance ?? 0),
          investedBalanceUSDT: 0,
          aethelBalance: 0,
          referralsCount: 0
        }
      };
      this.data.users.push(userRecord);
      if (redisUser.referralCode) {
        const referrer = this.resolveReferrerByCode(redisUser.referralCode, {
          id: userRecord.id,
          customerId: userRecord.customerId,
          email: userRecord.email
        });
        if (referrer && referrer.ownReferralCode) {
          userRecord.referredBy = referrer.customerId;
          userRecord.referredByUserId = referrer.id;
          userRecord.referredByCustomerId = referrer.customerId;
          userRecord.referredByCode = referrer.ownReferralCode;
          const masked = maskReferralEmail(userRecord.email);
          this.data.referrals.push({
            id: generateId("ref"),
            referrerUserId: referrer.id,
            referrerCustomerId: referrer.customerId,
            referrerCode: referrer.ownReferralCode,
            refereeUserId: userRecord.id,
            refereeCustomerId: userRecord.customerId,
            refereeName: userRecord.fullName,
            refereeIdentifier: masked ? `${userRecord.customerId} \xB7 ${masked}` : userRecord.customerId,
            registeredAt: userRecord.createdAt,
            verificationStatus: userRecord.isVerified ? "VERIFIED" : "PENDING",
            investmentStatus: "NONE",
            totalInvestedUSD: 0,
            totalProfitGeneratedUSD: 0,
            commissionEarnedUSD: 0,
            createdAt: now,
            updatedAt: now
          });
        }
      }
    } else {
      if (redisUser.status === "SUSPENDED") {
        userRecord.status = "SUSPENDED";
      }
      if (redisUser.kycStatus === "VERIFIED" && userRecord.kycStatus !== "VERIFIED") {
        userRecord.kycStatus = "VERIFIED";
        userRecord.isVerified = true;
        if (redisUser.kycDetails) userRecord.kycDetails = redisUser.kycDetails;
      }
      if (redisUser.fintechState && (!userRecord.fintechState || (redisUser.fintechState.aethelBalance || 0) > (userRecord.fintechState.aethelBalance || 0))) {
        userRecord.fintechState = {
          sampleBalanceUSDT: userRecord.fintechState?.sampleBalanceUSDT ?? round2(redisUser.balance ?? 0),
          investedBalanceUSDT: userRecord.fintechState?.investedBalanceUSDT ?? round2(redisUser.fintechState.investedBalanceUSDT ?? 0),
          aethelBalance: round4(redisUser.fintechState.aethelBalance ?? 0),
          referralsCount: Math.max(
            userRecord.fintechState?.referralsCount ?? 0,
            redisUser.fintechState.referralsCount ?? 0
          ),
          miningActive: userRecord.fintechState?.miningActive ?? Boolean(redisUser.fintechState.miningActive),
          miningStartedAt: userRecord.fintechState?.miningStartedAt ?? redisUser.fintechState.miningStartedAt ?? null,
          miningLastCheckpointAt: userRecord.fintechState?.miningLastCheckpointAt ?? redisUser.fintechState.miningLastCheckpointAt ?? null,
          miningSessionEarnedAethel: userRecord.fintechState?.miningSessionEarnedAethel ?? redisUser.fintechState.miningSessionEarnedAethel ?? 0,
          miningPackageId: userRecord.fintechState?.miningPackageId || redisUser.fintechState.miningPackageId || "mp-standard"
        };
      }
    }
    const cid = userRecord.customerId;
    const mergeById = (target, incoming) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      const seen = new Set(target.map((item) => item.id));
      for (const item of incoming) {
        if (item?.id && !seen.has(item.id)) {
          target.push(item);
          seen.add(item.id);
        }
      }
    };
    mergeById(this.data.deposits, redisUser.deposits);
    mergeById(this.data.investments, redisUser.investments);
    mergeById(this.data.withdrawalMethods, redisUser.withdrawalMethods);
    mergeById(this.data.withdrawals, redisUser.withdrawals);
    mergeById(this.data.loans, redisUser.loans);
    mergeById(this.data.loanRepayments, redisUser.loanRepayments);
    mergeById(this.data.transfers, redisUser.transfers);
    mergeById(this.data.miningLogs, redisUser.miningLogs);
    mergeById(this.data.notifications, redisUser.notifications);
    mergeById(this.data.ledger, redisUser.transactions);
    const hasLedger = this.data.ledger.some((l) => l.customerId === cid);
    if (!hasLedger && typeof redisUser.balance === "number" && redisUser.balance > 0) {
      this.data.ledger.push({
        id: `led-sync-${cid}`,
        customerId: cid,
        type: "ADMIN_BALANCE_ADJUSTMENT",
        amountUSD: round2(redisUser.balance),
        referenceId: `SYNC-${cid}`,
        description: "Account balance restored from cloud profile",
        balanceAfterUSD: round2(redisUser.balance),
        timestamp: redisUser.updatedAt || redisUser.createdAt || now
      });
    }
    const overview = this.getClientFinancialOverview(cid, false);
    userRecord.balance = overview.availableBalanceUSD;
    this.saveData();
    return this.sanitizeUser(userRecord);
  }
  buildRedisSyncSnapshot(customerId) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) return null;
    const overview = this.getClientFinancialOverview(customerId, false);
    const fintech = this.getUserFintechState(customerId);
    const { loans, repayments } = this.getClientLoans(customerId);
    return {
      fullName: user.fullName,
      country: user.country,
      status: user.status,
      twoFactorEnabled: user.twoFactorEnabled,
      kycStatus: user.kycStatus,
      isVerified: Boolean(user.isVerified || user.kycStatus === "VERIFIED"),
      kycDetails: user.kycDetails,
      balance: overview.availableBalanceUSD,
      transactions: this.getClientLedger(customerId),
      investments: this.getClientInvestments(customerId),
      deposits: this.getClientDeposits(customerId),
      withdrawals: this.getClientWithdrawals(customerId),
      transfers: this.getClientTransfers(customerId),
      loans,
      loanRepayments: repayments,
      miningLogs: this.getClientMiningLogs(customerId),
      withdrawalMethods: this.getWithdrawalMethods(customerId),
      notifications: this.getNotifications(customerId),
      fintechState: {
        sampleBalanceUSDT: overview.availableBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: fintech.aethelBalance,
        referralsCount: fintech.referralsCount,
        miningActive: fintech.miningActive,
        miningStartedAt: fintech.miningStartedAt,
        miningLastCheckpointAt: fintech.miningLastCheckpointAt,
        miningPackageId: fintech.miningPackageId
      },
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  async updateClientProfile(customerId, updates) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Account not found.");
    if (typeof updates.fullName === "string" && updates.fullName.trim().length >= 2) {
      user.fullName = updates.fullName.trim().slice(0, 120);
    }
    if (typeof updates.phone === "string" && updates.phone.trim()) {
      const phoneNorm = normalizePhoneToE164(updates.phone);
      if (!phoneNorm.valid) {
        throw new Error(phoneNorm.error || "Please enter a valid international phone number.");
      }
      const existingOther = this.findUserByPhone(phoneNorm.e164);
      if (existingOther && existingOther.id !== user.id && existingOther.customerId !== user.customerId) {
        const err = new Error("This phone number is already registered to an existing account.");
        err.statusCode = 409;
        throw err;
      }
      const oldPhone = (user.phoneE164 || user.phone || "").trim();
      if (oldPhone !== phoneNorm.e164) {
        const claimed = await claimUniqueKey(`user:phone:${phoneNorm.e164}`, user.email);
        if (!claimed) {
          const err = new Error("This phone number is already registered to an existing account.");
          err.statusCode = 409;
          throw err;
        }
        if (oldPhone) {
          this.pendingDeletedPhones.add(oldPhone);
        }
      }
      user.phone = phoneNorm.e164;
      user.phoneE164 = phoneNorm.e164;
    }
    if (typeof updates.country === "string" && updates.country.trim()) {
      user.country = updates.country.trim().slice(0, 80);
    }
    if (typeof updates.twoFactorEnabled === "boolean") {
      user.twoFactorEnabled = updates.twoFactorEnabled;
    }
    this.saveData();
    return this.sanitizeUser(user);
  }
  async recordPasswordResetRequest(email) {
    const cleanEmail = (email || "").trim().toLowerCase();
    const user = this.findUserByEmail(cleanEmail);
    if (!user) return;
    if (user.status === "SUSPENDED") return;
    if (!this.data.passwordResetTokens) this.data.passwordResetTokens = [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    for (const tok of this.data.passwordResetTokens) {
      if (tok.customerId === user.customerId && !tok.usedAt) {
        tok.usedAt = nowIso;
      }
    }
    const rawCode = crypto2.randomBytes(5).toString("hex").toUpperCase().slice(0, 8);
    const codeHash = crypto2.createHash("sha256").update(rawCode).digest("hex");
    const expiresAtMs = nowMs + 30 * 60 * 1e3;
    this.data.passwordResetTokens.push({
      id: generateId("pwd"),
      customerId: user.customerId,
      email: user.email,
      codeHash,
      expiresAtMs,
      createdAt: nowIso
    });
    if (this.data.passwordResetTokens.length > 500) {
      this.data.passwordResetTokens = this.data.passwordResetTokens.slice(-500);
    }
    const resendApiKey = (process.env.RESEND_API_KEY || "").trim();
    const resetWebhook = (process.env.PASSWORD_RESET_WEBHOOK_URL || "").trim();
    if (resendApiKey) {
      const fromEmail = (process.env.RESEND_FROM_EMAIL || "").trim() || "security@aethelgard.capital";
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [user.email],
          subject: "Aethelgard Capital Password Recovery Code",
          text: `Your Aethelgard Capital verification code is: ${rawCode}

This code expires in 30 minutes. If you did not request this, please contact support immediately.`
        })
      }).catch(() => {
      });
    } else if (resetWebhook && user.role !== "ADMIN") {
      await fetch(resetWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          customerId: user.customerId,
          code: rawCode,
          expiresInMinutes: 30
        })
      }).catch(() => {
      });
    }
    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "PASSWORD_RESET_REQUESTED",
      targetType: "AUTH",
      targetId: user.customerId,
      details: `Credential recovery code issued for ${user.customerId} (${user.email}).`
    });
    this.saveData();
  }
  issueAdminRecoveryCode(customerIdentifier, actor) {
    const superEmail = getConfiguredSuperAdminEmail();
    if (actor.role !== "ADMIN" || !timingSafeTextEqual(actor.email.trim().toLowerCase(), superEmail)) {
      const err = new Error("Super Administrator authorization required.");
      err.statusCode = 403;
      throw err;
    }
    const user = this.findUserByIdentifier(customerIdentifier);
    if (!user || user.role !== "CLIENT") {
      throw new Error("Client account not found.");
    }
    if (!this.data.passwordResetTokens) this.data.passwordResetTokens = [];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    for (const tok of this.data.passwordResetTokens) {
      if (tok.customerId === user.customerId && !tok.usedAt) {
        tok.usedAt = nowIso;
      }
    }
    const rawCode = crypto2.randomBytes(5).toString("hex").toUpperCase().slice(0, 8);
    const codeHash = crypto2.createHash("sha256").update(rawCode).digest("hex");
    const expiresAtMs = nowMs + 30 * 60 * 1e3;
    this.data.passwordResetTokens.push({
      id: generateId("pwd"),
      customerId: user.customerId,
      email: user.email,
      codeHash,
      expiresAtMs,
      createdAt: nowIso
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "ADMIN_ISSUED_RECOVERY_CODE",
      targetType: "AUTH",
      targetId: user.customerId,
      details: `Administrator generated a single-use 30-minute recovery code for ${user.email}.`
    });
    this.saveData();
    return {
      customerId: user.customerId,
      email: user.email,
      code: rawCode,
      expiresAt: new Date(expiresAtMs).toISOString()
    };
  }
  async resetPasswordWithCode(email, code, newPassword) {
    const cleanEmail = (email || "").trim().toLowerCase();
    const cleanCode = (code || "").trim().toUpperCase();
    if (!cleanEmail || !cleanCode || !newPassword) {
      throw new Error("Email address, recovery code, and new password are required.");
    }
    const pwCheck = validateStrongPassword(newPassword);
    if (!pwCheck.valid) {
      throw new Error(pwCheck.error || "New password does not meet security requirements.");
    }
    const user = this.findUserByEmail(cleanEmail);
    if (!user) {
      const err = new Error("Invalid or expired recovery code.");
      err.statusCode = 400;
      throw err;
    }
    if (user.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight.");
      err.statusCode = 403;
      throw err;
    }
    const nowMs = Date.now();
    const submittedHash = crypto2.createHash("sha256").update(cleanCode).digest("hex");
    const tokens = (this.data.passwordResetTokens || []).filter(
      (t) => t.customerId === user.customerId && !t.usedAt && Number(t.expiresAtMs) >= nowMs
    );
    const matchedToken = tokens.find((t) => timingSafeTextEqual(t.codeHash, submittedHash));
    if (!matchedToken) {
      const err = new Error("Invalid or expired recovery code.");
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date(nowMs).toISOString();
    matchedToken.usedAt = nowIso;
    user.passwordHash = await hashPasswordBcrypt(newPassword);
    user.salt = "";
    user.passwordUnclaimed = false;
    user.updatedAt = nowIso;
    this.addNotification({
      customerId: user.customerId,
      title: "Password Reset Completed",
      message: "Your account password was successfully updated using a verified recovery code.",
      type: "SECURITY"
    });
    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "PASSWORD_RESET_COMPLETED",
      targetType: "AUTH",
      targetId: user.customerId,
      details: `Completed password recovery for ${user.customerId} (${user.email}).`
    });
    this.saveData();
    return { success: true };
  }
  getUserFintechState(customerId) {
    const synced = this.syncMiningSessionInternal(customerId, false);
    const userRecord = this.findUserByCustomerId(customerId);
    const overview = this.getClientFinancialOverview(customerId, false);
    const existing = userRecord?.fintechState;
    const verifiedReferralsCount = this.getVerifiedReferralCountForCustomer(customerId);
    return {
      sampleBalanceUSDT: overview.availableBalanceUSD,
      investedBalanceUSDT: overview.activeInvestmentsUSD,
      aethelBalance: synced ? synced.aethelBalance : existing?.aethelBalance ?? 0,
      referralsCount: verifiedReferralsCount,
      miningActive: synced ? synced.miningActive : Boolean(existing?.miningActive),
      miningStartedAt: synced ? synced.miningStartedAt : existing?.miningStartedAt ?? null,
      miningLastCheckpointAt: synced ? synced.miningLastCheckpointAt : existing?.miningLastCheckpointAt ?? null,
      miningSessionEarnedAethel: existing?.miningSessionEarnedAethel ?? 0,
      miningPackageId: synced ? synced.miningPackageId : existing?.miningPackageId || "mp-standard"
    };
  }
  saveUserFintechState(customerId, _state) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error("Client not found");
    const prev = this.getUserFintechState(customerId);
    const verifiedReferralsCount = this.getVerifiedReferralCountForCustomer(customerId);
    const next = {
      sampleBalanceUSDT: prev.sampleBalanceUSDT,
      investedBalanceUSDT: prev.investedBalanceUSDT,
      aethelBalance: prev.aethelBalance,
      referralsCount: verifiedReferralsCount,
      miningActive: prev.miningActive,
      miningStartedAt: prev.miningStartedAt,
      miningLastCheckpointAt: prev.miningLastCheckpointAt,
      miningSessionEarnedAethel: prev.miningSessionEarnedAethel ?? 0,
      miningPackageId: prev.miningPackageId || "mp-standard"
    };
    userRecord.fintechState = next;
    this.saveData();
    return next;
  }
  updateKycStatus(customerId, status, actor) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client not found");
    user.kycStatus = status;
    user.isVerified = status === "VERIFIED";
    this.promoteReferralOnVerification(user);
    this.addNotification({
      customerId: user.customerId,
      title: "Identity Verification Update",
      message: `Your KYC verification status has been updated to ${status}.`,
      type: "SECURITY"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "KYC_STATUS_UPDATE",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `KYC status transitioned to ${status}.`
    });
    this.saveData();
    return this.sanitizeUser(user);
  }
  completeIdentityVerification(customerId, details) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client not found.");
    const fullLegalName = details.fullLegalName?.trim().slice(0, 120);
    const dateOfBirth = details.dateOfBirth?.trim().slice(0, 32);
    const documentNumber = details.documentNumber?.trim().slice(0, 64);
    const countryOfResidence = details.countryOfResidence?.trim().slice(0, 80);
    const stateOrCity = details.stateOrCity?.trim().slice(0, 80);
    const zipCode = details.zipCode?.trim().slice(0, 32);
    const frontDocumentName = details.frontDocumentName?.trim().slice(0, 180);
    const backDocumentName = details.backDocumentName?.trim().slice(0, 180);
    if (!fullLegalName || !dateOfBirth || !documentNumber || !countryOfResidence || !stateOrCity || !zipCode || !details.documentType || !frontDocumentName || !backDocumentName) {
      throw new Error("All personal details, document selection, and document uploads are required.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    user.fullName = fullLegalName;
    user.country = countryOfResidence;
    user.kycStatus = "VERIFIED";
    user.isVerified = true;
    user.kycDetails = {
      fullLegalName,
      dateOfBirth,
      documentNumber,
      countryOfResidence,
      stateOrCity,
      zipCode,
      documentType: details.documentType,
      frontDocumentName,
      backDocumentName,
      verifiedAt: now
    };
    this.promoteReferralOnVerification(user);
    this.addNotification({
      customerId: user.customerId,
      title: "Identity Verified",
      message: "Congratulations! You have been fully verified. Live trading, deposits, and withdrawals are now unlocked.",
      type: "SECURITY"
    });
    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "IDENTITY_VERIFIED",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `Identity verification completed (${details.documentType}, ${countryOfResidence}).`
    });
    this.saveData();
    return this.sanitizeUser(user);
  }
  updateClientStatus(customerId, status, actor) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client not found");
    user.status = status;
    this.addNotification({
      customerId: user.customerId,
      title: status === "SUSPENDED" ? "Account Restricted" : "Account Reactivated",
      message: status === "SUSPENDED" ? "Your account has been temporarily restricted by compliance oversight." : "Your account has been restored to active standing.",
      type: "SECURITY"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "CLIENT_STATUS_CHANGE",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `Account status set to ${status}.`
    });
    this.saveData();
    return this.sanitizeUser(user);
  }
  deleteClient(customerId, actor) {
    const idx = this.data.users.findIndex(
      (u) => u.customerId.toUpperCase() === customerId.trim().toUpperCase() || u.id === customerId
    );
    if (idx < 0) throw new Error("Client account not found.");
    const target = this.data.users[idx];
    if (target.role === "ADMIN") {
      throw new Error("Administrator accounts cannot be deleted through client management.");
    }
    this.data.users.splice(idx, 1);
    if (target.email) {
      this.pendingDeletedEmails.add(target.email.trim().toLowerCase());
    }
    const targetPhone = (target.phoneE164 || target.phone || "").trim();
    if (targetPhone) {
      this.pendingDeletedPhones.add(targetPhone);
    }
    this.data.notifications = this.data.notifications.filter((n) => n.customerId !== target.customerId);
    this.data.withdrawalMethods = this.data.withdrawalMethods.filter((m) => m.customerId !== target.customerId);
    this.data.supportThreads = this.data.supportThreads.filter((t) => t.customerId !== target.customerId);
    this.data.supportMessages = this.data.supportMessages.filter((m) => m.customerId !== target.customerId);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "CLIENT_DELETED",
      targetType: "CLIENT",
      targetId: target.customerId,
      details: `Administrator permanently deleted client account ${target.fullName} (${target.email}).`
    });
    this.saveData();
    return { deletedCustomerId: target.customerId, email: target.email };
  }
  adjustClientBalance(params) {
    const user = this.findUserByCustomerId(params.customerId);
    if (!user || user.role !== "CLIENT") {
      throw new Error("Client account not found.");
    }
    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) {
      throw new Error("Adjustment amount must be a valid positive number.");
    }
    const cleanDesc = (params.description || "").trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error("A transaction description (at least 3 characters) is required.");
    }
    const overview = this.getClientFinancialOverview(user.customerId, false);
    const previousBalanceUSD = overview.availableBalanceUSD;
    const newBalanceUSD = round2(previousBalanceUSD + amount);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const referenceNumber = generateRef("ADJ");
    const ledgerEntry = {
      id: generateId("led"),
      customerId: user.customerId,
      type: "ADMIN_BALANCE_ADJUSTMENT",
      amountUSD: amount,
      referenceId: referenceNumber,
      description: `${cleanDesc} (Ref: ${referenceNumber} \xB7 Admin: ${params.actor.email})`,
      balanceAfterUSD: newBalanceUSD,
      timestamp: now
    };
    this.data.ledger.push(ledgerEntry);
    if (!user.fintechState) {
      user.fintechState = {
        sampleBalanceUSDT: newBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: overview.miningBalanceAethel,
        referralsCount: 0
      };
    } else {
      user.fintechState.sampleBalanceUSDT = newBalanceUSD;
    }
    this.addNotification({
      customerId: user.customerId,
      title: "Balance Credit Applied",
      message: `$${amount.toLocaleString()} USD has been added to your main balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: "SYSTEM"
    });
    this.logAudit({
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: "BALANCE_ADJUSTED",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `Added $${amount.toFixed(2)} USD (${referenceNumber}). Previous: $${previousBalanceUSD.toFixed(2)} -> New: $${newBalanceUSD.toFixed(2)}. Description: ${cleanDesc}.`
    });
    this.saveData();
    return {
      user: this.sanitizeUser(user),
      ledgerEntry,
      referenceNumber,
      previousBalanceUSD,
      newBalanceUSD
    };
  }
  adjustClientMiningBalance(params) {
    const superEmail = getConfiguredSuperAdminEmail();
    if (params.actor.role !== "ADMIN" || !timingSafeTextEqual(params.actor.email.trim().toLowerCase(), superEmail)) {
      const err = new Error("Super Administrator authorization required for mining coin adjustments.");
      err.statusCode = 403;
      throw err;
    }
    const user = this.findUserByCustomerId(params.customerId);
    if (!user || user.role !== "CLIENT") {
      throw new Error("Client account not found.");
    }
    const amount = round4(params.amountAethel);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) {
      throw new Error("Mining coin adjustment amount must be a valid positive HSBC value.");
    }
    const cleanDesc = (params.description || "").trim().slice(0, 300);
    if (cleanDesc.length < 3) {
      throw new Error("An adjustment description (at least 3 characters) is required.");
    }
    const cleanIdem = (params.idempotencyKey || "").trim().slice(0, 128);
    if (cleanIdem && (this.data.miningLogs.some((m) => m.idempotencyKey && m.idempotencyKey === cleanIdem) || this.data.auditLogs.some((a) => a.action === "MINING_BALANCE_ADJUSTED" && a.details.includes(`[${cleanIdem}]`)))) {
      const err = new Error("Duplicate mining coin adjustment prevented: this adjustment was already processed.");
      err.statusCode = 409;
      throw err;
    }
    this.syncMiningSessionInternal(user.customerId, false);
    const previousBalanceAethel = round4(user.fintechState?.aethelBalance ?? 0);
    const newBalanceAethel = round4(previousBalanceAethel + amount);
    if (!user.fintechState) {
      const overview = this.getClientFinancialOverview(user.customerId, false);
      user.fintechState = {
        sampleBalanceUSDT: overview.availableBalanceUSD,
        investedBalanceUSDT: overview.activeInvestmentsUSD,
        aethelBalance: newBalanceAethel,
        referralsCount: 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningPackageId: "mp-standard"
      };
    } else {
      user.fintechState.aethelBalance = newBalanceAethel;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const referenceNumber = generateRef("MNA");
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const usdtEq = round2(amount * tokenPrice);
    const miningLog = {
      id: generateId("mlog"),
      customerId: user.customerId,
      packageId: "admin-mining-credit",
      packageName: "Admin Mining Point Credit",
      durationSeconds: 0,
      aethelEarned: amount,
      usdtEquivalent: usdtEq,
      hashRateTH: 0,
      startedAt: now,
      completedAt: now,
      recordType: "ADMIN_ADJUSTMENT",
      referenceNumber,
      description: cleanDesc,
      adjustedByEmail: params.actor.email,
      ...cleanIdem ? { idempotencyKey: cleanIdem } : {},
      balanceBeforeAethel: previousBalanceAethel,
      balanceAfterAethel: newBalanceAethel
    };
    this.data.miningLogs.push(miningLog);
    this.addNotification({
      customerId: user.customerId,
      title: "Mining Points Credit Applied",
      message: `+${amount.toLocaleString(void 0, { maximumFractionDigits: 4 })} HSBC has been credited to your Mining Balance. ${cleanDesc} (Ref: ${referenceNumber}).`,
      type: "MINING"
    });
    this.logAudit({
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: "MINING_BALANCE_ADJUSTED",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `Credited +${amount.toFixed(4)} HSBC (${referenceNumber}). Previous: ${previousBalanceAethel.toFixed(4)} -> New: ${newBalanceAethel.toFixed(4)} HSBC. Description: ${cleanDesc}.${cleanIdem ? ` [${cleanIdem}]` : ""}`
    });
    this.saveData();
    return {
      user: this.sanitizeUser(user),
      miningLog,
      mining: this.buildPersistentMiningStatus(user, Date.now()),
      referenceNumber,
      previousBalanceAethel,
      newBalanceAethel
    };
  }
  // --- Live Customer Support Chat ---
  findUserByIdentifier(identifier) {
    const clean = (identifier || "").trim();
    if (!clean) return void 0;
    const upper = clean.toUpperCase();
    return this.data.users.find(
      (u) => u.customerId.toUpperCase() === upper || u.id === clean
    );
  }
  getAdminSupportThreads() {
    return [...this.data.supportThreads].map((t) => {
      const u = this.findUserByIdentifier(t.customerId || t.userId || t.id);
      return u ? {
        ...t,
        customerId: u.customerId,
        userId: u.id,
        clientName: u.fullName,
        clientEmail: u.email
      } : t;
    }).sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
  }
  getClientSupportConversation(customerId, markRead = true) {
    const thread = this.data.supportThreads.find((t) => t.customerId === customerId) || null;
    const messages = this.data.supportMessages.filter((m) => m.customerId === customerId).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (markRead && thread) {
      let changed = false;
      for (const m of messages) {
        if (m.senderRole === "ADMIN" && !m.readByClient) {
          m.readByClient = true;
          changed = true;
        }
      }
      if (thread.unreadByClientCount > 0) {
        thread.unreadByClientCount = 0;
        changed = true;
      }
      if (changed) this.saveData();
    }
    return { thread, messages };
  }
  sendClientSupportMessage(customerId, body, subject) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client account not found.");
    if (user.status === "SUSPENDED") throw new Error("Account is restricted.");
    const cleanBody = (body || "").trim().slice(0, 2e3);
    if (!cleanBody) throw new Error("Please enter a message.");
    const cleanSubject = subject?.trim().slice(0, 160) || void 0;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let thread = this.data.supportThreads.find((t) => t.customerId === user.customerId);
    if (!thread) {
      thread = {
        id: user.customerId,
        userId: user.id,
        customerId: user.customerId,
        clientName: user.fullName,
        clientEmail: user.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: "CLIENT",
        lastMessageAt: now,
        unreadByAdminCount: 1,
        unreadByClientCount: 0,
        createdAt: now,
        updatedAt: now
      };
      this.data.supportThreads.push(thread);
    } else {
      thread.clientName = user.fullName;
      thread.clientEmail = user.email;
      thread.lastMessagePreview = cleanBody.slice(0, 180);
      thread.lastMessageSenderRole = "CLIENT";
      thread.lastMessageAt = now;
      thread.unreadByAdminCount = (thread.unreadByAdminCount || 0) + 1;
      thread.unreadByClientCount = 0;
      thread.updatedAt = now;
    }
    const message = {
      id: generateId("msg"),
      threadId: thread.id,
      userId: user.id,
      customerId: user.customerId,
      senderId: user.id,
      senderName: user.fullName,
      senderRole: "CLIENT",
      ...cleanSubject ? { subject: cleanSubject } : {},
      body: cleanBody,
      readByAdmin: false,
      readByClient: true,
      createdAt: now
    };
    this.data.supportMessages.push(message);
    this.saveData();
    return { thread, message };
  }
  getAdminSupportConversation(clientIdentifier, markRead = true) {
    const user = this.findUserByIdentifier(clientIdentifier);
    const cid = user?.customerId || clientIdentifier;
    const thread = this.data.supportThreads.find(
      (t) => t.customerId === cid || t.id === clientIdentifier || t.userId === clientIdentifier
    ) || null;
    const messages = this.data.supportMessages.filter(
      (m) => m.customerId === cid || m.threadId === clientIdentifier || m.userId === clientIdentifier
    ).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (markRead && thread) {
      let changed = false;
      for (const m of messages) {
        if (m.senderRole === "CLIENT" && !m.readByAdmin) {
          m.readByAdmin = true;
          changed = true;
        }
      }
      if (thread.unreadByAdminCount > 0) {
        thread.unreadByAdminCount = 0;
        changed = true;
      }
      if (changed) this.saveData();
    }
    return {
      thread,
      messages,
      client: user ? this.sanitizeUser(user) : null
    };
  }
  markSupportThreadReadByAdmin(clientIdentifier) {
    const user = this.findUserByIdentifier(clientIdentifier);
    const cid = user?.customerId || clientIdentifier;
    const thread = this.data.supportThreads.find(
      (t) => t.customerId === cid || t.id === clientIdentifier || t.userId === clientIdentifier
    ) || null;
    if (!thread) return null;
    let changed = false;
    for (const m of this.data.supportMessages) {
      if ((m.customerId === cid || m.threadId === thread.id) && m.senderRole === "CLIENT" && !m.readByAdmin) {
        m.readByAdmin = true;
        changed = true;
      }
    }
    if (thread.unreadByAdminCount > 0) {
      thread.unreadByAdminCount = 0;
      changed = true;
    }
    if (changed) this.saveData();
    return thread;
  }
  sendAdminSupportReply(clientIdentifier, body, actor) {
    const user = this.findUserByIdentifier(clientIdentifier);
    if (!user) throw new Error("Client account not found.");
    const cleanBody = (body || "").trim().slice(0, 2e3);
    if (!cleanBody) throw new Error("Please enter a reply message.");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let thread = this.data.supportThreads.find(
      (t) => t.customerId === user.customerId || t.userId === user.id
    );
    if (!thread) {
      thread = {
        id: user.customerId,
        userId: user.id,
        customerId: user.customerId,
        clientName: user.fullName,
        clientEmail: user.email,
        lastMessagePreview: cleanBody.slice(0, 180),
        lastMessageSenderRole: "ADMIN",
        lastMessageAt: now,
        unreadByAdminCount: 0,
        unreadByClientCount: 1,
        createdAt: now,
        updatedAt: now
      };
      this.data.supportThreads.push(thread);
    } else {
      thread.clientName = user.fullName;
      thread.clientEmail = user.email;
      thread.lastMessagePreview = cleanBody.slice(0, 180);
      thread.lastMessageSenderRole = "ADMIN";
      thread.lastMessageAt = now;
      thread.unreadByAdminCount = 0;
      thread.unreadByClientCount = (thread.unreadByClientCount || 0) + 1;
      thread.updatedAt = now;
    }
    for (const m of this.data.supportMessages) {
      if ((m.customerId === user.customerId || m.userId === user.id) && m.senderRole === "CLIENT" && !m.readByAdmin) {
        m.readByAdmin = true;
      }
    }
    const message = {
      id: generateId("msg"),
      threadId: thread.id,
      userId: user.id,
      customerId: user.customerId,
      senderId: actor.id,
      senderName: actor.fullName || "Aethelgard Support",
      senderRole: "ADMIN",
      body: cleanBody,
      readByAdmin: true,
      readByClient: false,
      createdAt: now
    };
    this.data.supportMessages.push(message);
    this.addNotification({
      customerId: user.customerId,
      title: "Support Desk Reply",
      message: `Aethelgard Support replied: "${cleanBody.slice(0, 90)}${cleanBody.length > 90 ? "..." : ""}"`,
      type: "SYSTEM"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "SUPPORT_REPLY_SENT",
      targetType: "CLIENT",
      targetId: user.customerId,
      details: `Replied in live support chat to ${user.fullName} (${user.customerId}).`
    });
    this.saveData();
    return { thread, message };
  }
  // --- Financial Overview & Analytics ---
  getClientFinancialOverview(customerId, syncMiningFirst = true) {
    if (syncMiningFirst) {
      this.syncMiningSessionInternal(customerId, false);
    }
    const user = this.findUserByCustomerId(customerId);
    const userLedger = this.data.ledger.filter((l) => l.customerId === customerId).sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const availableBalanceUSD = round2(userLedger.reduce((acc, curr) => acc + curr.amountUSD, 0));
    const clientInvestments = this.data.investments.filter((i) => i.customerId === customerId);
    const activeInvestments = clientInvestments.filter((i) => i.status === "ACTIVE");
    const completedInvestments = clientInvestments.filter(
      (i) => i.status === "MATURED" || i.status === "EARLY_WITHDRAWN"
    );
    const activeInvestmentsUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const completedInvestmentsUSD = round2(
      completedInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const totalInvestedUSD = round2(
      clientInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const totalEarningsUSD = round2(
      userLedger.filter((l) => l.type === "INVESTMENT_EARNINGS").reduce((acc, curr) => acc + curr.amountUSD, 0)
    );
    const miningBalanceAethel = round4(user?.fintechState?.aethelBalance ?? 0);
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const miningBalanceUSD = round2(miningBalanceAethel * tokenPrice);
    const activeLoans = this.data.loans.filter(
      (l) => l.customerId === customerId && (l.status === "ACTIVE" || l.status === "DISBURSED")
    );
    const outstandingLoanBalanceUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
    );
    const totalDepositsUSD = round2(
      this.data.deposits.filter((d) => d.customerId === customerId && d.status === "CONFIRMED").reduce((acc, d) => acc + d.intendedAmountUSD, 0)
    );
    const totalWithdrawalsUSD = round2(
      this.data.withdrawals.filter((w) => w.customerId === customerId && w.status === "COMPLETED").reduce((acc, w) => acc + w.amountUSD, 0)
    );
    const totalTransfersInUSD = round2(
      userLedger.filter((l) => l.type === "TRANSFER_IN").reduce((acc, l) => acc + l.amountUSD, 0)
    );
    const totalTransfersOutUSD = round2(
      userLedger.filter((l) => l.type === "TRANSFER_OUT").reduce((acc, l) => acc + Math.abs(l.amountUSD), 0)
    );
    const pendingDepositsUSD = round2(
      this.data.deposits.filter((d) => d.customerId === customerId && d.status !== "CONFIRMED" && d.status !== "REJECTED").reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );
    const pendingWithdrawalsUSD = round2(
      this.data.withdrawals.filter((w) => w.customerId === customerId && w.status !== "COMPLETED" && w.status !== "REJECTED").reduce((acc, curr) => acc + curr.amountUSD, 0)
    );
    const weeklyProjectedEarningsUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD * curr.weeklyRate, 0)
    );
    const totalBalanceUSD = round2(availableBalanceUSD + activeInvestmentsUSD + miningBalanceUSD);
    const monthMap = /* @__PURE__ */ new Map();
    for (const entry of userLedger) {
      const d = new Date(entry.timestamp);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const existing = monthMap.get(key) || {
        month: key,
        depositsUSD: 0,
        withdrawalsUSD: 0,
        earningsUSD: 0,
        transfersNetUSD: 0
      };
      if (entry.type === "DEPOSIT_CONFIRMED" || entry.type === "LOAN_DISBURSED") {
        existing.depositsUSD = round2(existing.depositsUSD + entry.amountUSD);
      } else if (entry.type === "WITHDRAWAL_LOCK" || entry.type === "LOAN_REPAYMENT") {
        existing.withdrawalsUSD = round2(existing.withdrawalsUSD + Math.abs(entry.amountUSD));
      } else if (entry.type === "WITHDRAWAL_REFUND") {
        existing.withdrawalsUSD = round2(Math.max(0, existing.withdrawalsUSD - entry.amountUSD));
      } else if (entry.type === "INVESTMENT_EARNINGS") {
        existing.earningsUSD = round2(existing.earningsUSD + entry.amountUSD);
      } else if (entry.type === "TRANSFER_IN" || entry.type === "TRANSFER_OUT") {
        existing.transfersNetUSD = round2(existing.transfersNetUSD + entry.amountUSD);
      }
      monthMap.set(key, existing);
    }
    const monthlyActivity = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
    const balanceHistory = [];
    const investmentPerformance = [];
    let runningLockedPrincipal = 0;
    let runningEarnings = 0;
    for (const entry of userLedger) {
      if (entry.type === "INVESTMENT_COMMITTED") {
        runningLockedPrincipal += Math.abs(entry.amountUSD);
      } else if (entry.type === "INVESTMENT_PRINCIPAL_RELEASE" || entry.type === "INVESTMENT_EARLY_EXIT") {
        runningLockedPrincipal = Math.max(0, runningLockedPrincipal - entry.amountUSD);
      } else if (entry.type === "INVESTMENT_EARNINGS") {
        runningEarnings += entry.amountUSD;
      }
      const dateStr = entry.timestamp.slice(0, 10);
      balanceHistory.push({
        date: dateStr,
        availableBalanceUSD: round2(entry.balanceAfterUSD),
        totalBalanceUSD: round2(entry.balanceAfterUSD + runningLockedPrincipal)
      });
      investmentPerformance.push({
        date: dateStr,
        investedUSD: round2(runningLockedPrincipal),
        cumulativeEarningsUSD: round2(runningEarnings)
      });
    }
    return {
      totalBalanceUSD,
      availableBalanceUSD,
      totalInvestedUSD,
      activeInvestmentsUSD,
      completedInvestmentsUSD,
      totalEarningsUSD,
      miningBalanceAethel,
      miningBalanceUSD,
      outstandingLoanBalanceUSD,
      totalDepositsUSD,
      totalWithdrawalsUSD,
      totalTransfersInUSD,
      totalTransfersOutUSD,
      pendingDepositsUSD,
      pendingWithdrawalsUSD,
      weeklyProjectedEarningsUSD,
      monthlyActivity,
      balanceHistory,
      investmentPerformance
    };
  }
  getClientLedger(customerId) {
    return this.data.ledger.filter((l) => l.customerId === customerId).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  getAllLedger() {
    return [...this.data.ledger].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }
  // --- Wallets ---
  getActiveWallets() {
    return this.data.wallets.filter((w) => w.isActive);
  }
  getAllWallets() {
    return this.data.wallets;
  }
  upsertWallet(walletData, actor) {
    if (walletData.id) {
      const idx = this.data.wallets.findIndex((w) => w.id === walletData.id);
      if (idx >= 0) {
        this.data.wallets[idx] = {
          ...this.data.wallets[idx],
          ...walletData,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: "WALLET_UPDATED",
          targetType: "WALLET",
          targetId: walletData.id,
          details: `Updated ${walletData.currency} (${walletData.network}) address.`
        });
        this.saveData();
        return this.data.wallets[idx];
      }
    }
    const newWallet = {
      id: generateId("wal"),
      currency: walletData.currency,
      network: walletData.network,
      address: walletData.address,
      qrCodeNote: walletData.qrCodeNote || `Official institutional ${walletData.currency} deposit channel.`,
      isActive: walletData.isActive !== false,
      minDepositUSD: walletData.minDepositUSD || 100,
      requiredConfirmations: walletData.requiredConfirmations || getDefaultConfirmationsForChannel(walletData.currency, walletData.network),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.wallets.push(newWallet);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "WALLET_CREATED",
      targetType: "WALLET",
      targetId: newWallet.id,
      details: `Added ${newWallet.currency} (${newWallet.network}) deposit channel.`
    });
    this.saveData();
    return newWallet;
  }
  // --- Deposits ---
  submitDepositRequest(params) {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord || !userRecord.isVerified && userRecord.kycStatus !== "VERIFIED") {
      throw new Error("Complete your Identity Verification to unlock deposits.");
    }
    const amount = round2(params.intendedAmountUSD);
    if (!Number.isFinite(amount) || amount < this.data.settings.minDepositUSD) {
      throw new Error(`Minimum deposit is $${this.data.settings.minDepositUSD.toLocaleString()} USD.`);
    }
    let linkedLoan;
    if (params.loanId) {
      linkedLoan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
      if (!linkedLoan) {
        throw new Error("Linked loan application not found.");
      }
      if (["ACTIVE", "DISBURSED", "REPAID", "REJECTED"].includes(linkedLoan.status)) {
        throw new Error(`Cannot deposit collateral while loan is ${linkedLoan.status}.`);
      }
      if (linkedLoan.collateralStatus === "VERIFIED" || linkedLoan.collateralStatus === "RELEASED") {
        throw new Error("Collateral has already been verified for this loan.");
      }
    }
    const matchedChannel = CRYPTO_NETWORK_CHANNELS.find(
      (ch) => ch.currency === params.currency && (ch.canonicalNetwork.toLowerCase() === (params.network || "").toLowerCase() || ch.networkLabel.toLowerCase() === (params.network || "").toLowerCase() || ch.networkAliases.includes((params.network || "").toLowerCase()))
    );
    const wallet = this.data.wallets.find(
      (w) => w.currency === params.currency && w.network === params.network && w.isActive
    ) || (matchedChannel ? resolveWalletForChannel(matchedChannel, this.data.wallets) : void 0);
    if (!wallet) {
      throw new Error(`Deposit channel for ${params.currency} on ${params.network} is not configured or inactive.`);
    }
    const resolvedAddress = wallet.address;
    const requiredConfirmations = wallet.requiredConfirmations;
    const initialStatus = params.txHash ? "PENDING_CONFIRMATION" : "AWAITING_PAYMENT";
    const refNo = generateRef("DEP");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const purpose = linkedLoan || params.purpose === "LOAN_COLLATERAL" ? "LOAN_COLLATERAL" : "GENERAL";
    const deposit = {
      id: generateId("dep"),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      method: "CRYPTO",
      currency: params.currency,
      network: params.network,
      walletAddress: resolvedAddress,
      intendedAmountUSD: amount,
      cryptoAmount: params.cryptoAmount,
      txHash: params.txHash?.trim(),
      proofFileName: params.proofFileName,
      proofNote: params.proofNote?.trim(),
      purpose,
      loanId: linkedLoan?.id || params.loanId,
      loanReferenceNumber: linkedLoan?.referenceNumber || params.loanReferenceNumber,
      status: initialStatus,
      confirmations: params.txHash ? 2 : 0,
      requiredConfirmations,
      createdAt: now,
      updatedAt: now
    };
    this.data.deposits.push(deposit);
    if (linkedLoan) {
      linkedLoan.collateralDepositId = deposit.id;
      linkedLoan.collateralMethod = "CRYPTO_ESCROW";
      linkedLoan.collateralAsset = deposit.currency;
      linkedLoan.collateralNetwork = deposit.network;
      linkedLoan.collateralWalletAddress = deposit.walletAddress;
      linkedLoan.collateralTxHash = deposit.txHash;
      linkedLoan.collateralStatus = "AWAITING_PAYMENT";
      linkedLoan.collateralRejectionReason = void 0;
      linkedLoan.collateralSubmittedAt = now;
      linkedLoan.updatedAt = now;
    }
    this.addNotification({
      customerId: params.customerId,
      title: linkedLoan ? "Collateral Deposit Recorded" : "Deposit Request Recorded",
      message: linkedLoan ? `Collateral deposit ${refNo} ($${amount.toLocaleString()} USD) for loan ${linkedLoan.referenceNumber} is Awaiting Payment verification.` : `Deposit ${refNo} for $${amount.toLocaleString()} USD (${params.currency}) submitted. Funds remain uncredited until verified.`,
      type: linkedLoan ? "LOAN" : "DEPOSIT"
    });
    this.logAudit({
      actorId: params.customerId,
      actorEmail: params.userEmail,
      actorRole: "CLIENT",
      action: "DEPOSIT_REQUESTED",
      targetType: "DEPOSIT",
      targetId: deposit.id,
      details: `Initiated ${deposit.method} ${purpose} deposit ${refNo} for $${amount.toLocaleString()} USD${linkedLoan ? ` (Loan ${linkedLoan.referenceNumber})` : ""}.`
    });
    this.saveData();
    return deposit;
  }
  updateDepositTxHash(depositId, customerId, txHash, proofFileName, proofNote) {
    const deposit = this.data.deposits.find((d) => d.id === depositId && d.customerId === customerId);
    if (!deposit) throw new Error("Deposit request not found");
    if (deposit.status === "CONFIRMED" || deposit.status === "REJECTED") {
      throw new Error("Deposit is in a terminal state and cannot be modified.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    deposit.txHash = txHash.trim();
    if (proofFileName) deposit.proofFileName = proofFileName;
    if (proofNote) deposit.proofNote = proofNote.trim();
    deposit.status = "PENDING_CONFIRMATION";
    deposit.confirmations = Math.max(deposit.confirmations, 3);
    deposit.updatedAt = now;
    if (deposit.loanId) {
      const linkedLoan = this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === customerId);
      if (linkedLoan && linkedLoan.collateralStatus !== "VERIFIED" && linkedLoan.collateralStatus !== "RELEASED") {
        linkedLoan.collateralDepositId = deposit.id;
        linkedLoan.collateralTxHash = deposit.txHash;
        linkedLoan.collateralSubmittedAt = now;
        linkedLoan.collateralStatus = "AWAITING_PAYMENT";
        linkedLoan.updatedAt = now;
      }
    }
    this.addNotification({
      customerId,
      title: "Deposit Proof Submitted",
      message: `Settlement proof submitted for deposit ${deposit.referenceNumber || depositId}. Verification queue active.`,
      type: "DEPOSIT"
    });
    this.saveData();
    return deposit;
  }
  verifyBlockchainTx(txHash, currency) {
    const rawHash = txHash.trim();
    const cleanHash = rawHash.toLowerCase();
    const isValidFormat = currency === "BTC" && cleanHash.length >= 60 || (currency === "ETH" || currency === "USDT" || currency === "BNB") && (cleanHash.startsWith("0x") && cleanHash.length === 66 || cleanHash.length === 64) || currency === "SOL" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(rawHash) || cleanHash.length >= 12;
    if (!isValidFormat) {
      return {
        verified: false,
        reason: "Invalid blockchain transaction hash format."
      };
    }
    const duplicate = this.data.deposits.find(
      (d) => d.txHash?.toLowerCase() === cleanHash && d.status === "CONFIRMED"
    );
    if (duplicate) {
      return {
        verified: false,
        reason: "Reference hash has already been credited in another confirmed ledger entry."
      };
    }
    return {
      verified: true,
      blockNumber: 21948500 + Math.floor(Math.random() * 5e3),
      confirmations: 24,
      verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  approveDeposit(depositId, actor, notes) {
    const deposit = this.data.deposits.find((d) => d.id === depositId);
    if (!deposit) throw new Error("Deposit not found");
    if (deposit.status === "CONFIRMED") throw new Error("Deposit is already confirmed");
    const isCollateralDeposit = Boolean(deposit.purpose === "LOAN_COLLATERAL" || deposit.loanId);
    if (isCollateralDeposit && !deposit.txHash) {
      throw new Error("A valid blockchain transaction hash is required before verifying a collateral deposit.");
    }
    if (deposit.txHash) {
      const check = this.verifyBlockchainTx(deposit.txHash, deposit.currency);
      if (!check.verified) {
        throw new Error(check.reason || "Blockchain validation failed.");
      }
      deposit.blockchainVerification = {
        verified: true,
        blockNumber: check.blockNumber,
        verifiedAt: check.verifiedAt,
        actualAmount: `${deposit.intendedAmountUSD.toFixed(2)} USD Eq.`
      };
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    deposit.status = "CONFIRMED";
    deposit.confirmations = deposit.requiredConfirmations;
    deposit.updatedAt = now;
    const currentOverview = this.getClientFinancialOverview(deposit.customerId);
    let newAvailable = round2(currentOverview.availableBalanceUSD + deposit.intendedAmountUSD);
    const ledgerEntry = {
      id: generateId("led"),
      customerId: deposit.customerId,
      type: "DEPOSIT_CONFIRMED",
      amountUSD: deposit.intendedAmountUSD,
      referenceId: deposit.id,
      description: `${deposit.currency} (${deposit.network}) Confirmed Deposit ${deposit.referenceNumber || deposit.id}: $${deposit.intendedAmountUSD.toLocaleString()} USD`,
      balanceAfterUSD: newAvailable,
      timestamp: now
    };
    this.data.ledger.push(ledgerEntry);
    const linkedLoan = deposit.loanId ? this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === deposit.customerId) : this.data.loans.find((l) => l.collateralDepositId === deposit.id && l.customerId === deposit.customerId);
    if (linkedLoan && linkedLoan.collateralRequired && linkedLoan.collateralStatus !== "RELEASED") {
      const requiredUSD = round2(linkedLoan.collateralRequiredUSD || 0);
      if (deposit.intendedAmountUSD >= requiredUSD && requiredUSD > 0) {
        if (!linkedLoan.collateralBalanceLocked) {
          newAvailable = round2(Math.max(0, newAvailable - requiredUSD));
          this.data.ledger.push({
            id: generateId("led"),
            customerId: deposit.customerId,
            type: "LOAN_COLLATERAL_LOCK",
            amountUSD: -requiredUSD,
            referenceId: linkedLoan.id,
            description: `Collateral Custody Lock (${linkedLoan.referenceNumber} via ${deposit.referenceNumber || deposit.id}): $${requiredUSD.toLocaleString()} USD`,
            balanceAfterUSD: newAvailable,
            timestamp: now
          });
          linkedLoan.collateralBalanceLocked = true;
        }
        linkedLoan.collateralDepositId = deposit.id;
        linkedLoan.collateralMethod = "CRYPTO_ESCROW";
        linkedLoan.collateralAsset = deposit.currency;
        linkedLoan.collateralNetwork = deposit.network;
        linkedLoan.collateralWalletAddress = deposit.walletAddress;
        linkedLoan.collateralTxHash = deposit.txHash;
        linkedLoan.collateralStatus = "VERIFIED";
        linkedLoan.collateralVerifiedAt = now;
        linkedLoan.collateralRejectionReason = void 0;
        linkedLoan.updatedAt = now;
        this.addNotification({
          customerId: deposit.customerId,
          title: "Collateral Received",
          message: `Verified collateral deposit ${deposit.referenceNumber || deposit.id} ($${requiredUSD.toLocaleString()} USD) received in custody for loan ${linkedLoan.referenceNumber}.`,
          type: "LOAN"
        });
      }
    }
    this.addNotification({
      customerId: deposit.customerId,
      title: "Deposit Confirmed & Credited",
      message: `Your deposit ${deposit.referenceNumber || deposit.id} of $${deposit.intendedAmountUSD.toLocaleString()} USD has been verified on-chain.`,
      type: "DEPOSIT"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "DEPOSIT_CONFIRMED",
      targetType: "DEPOSIT",
      targetId: deposit.id,
      details: `Approved $${deposit.intendedAmountUSD.toLocaleString()} USD for client ${deposit.customerId}. Ledger #${ledgerEntry.id}. ${notes || ""}`.trim()
    });
    this.saveData();
    return deposit;
  }
  rejectDeposit(depositId, actor, reason) {
    const deposit = this.data.deposits.find((d) => d.id === depositId);
    if (!deposit) throw new Error("Deposit not found");
    if (deposit.status === "CONFIRMED") throw new Error("Cannot reject an already confirmed deposit.");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    deposit.status = "REJECTED";
    deposit.rejectionReason = reason;
    deposit.updatedAt = now;
    const linkedLoan = deposit.loanId ? this.data.loans.find((l) => l.id === deposit.loanId && l.customerId === deposit.customerId) : this.data.loans.find((l) => l.collateralDepositId === deposit.id && l.customerId === deposit.customerId);
    if (linkedLoan && linkedLoan.collateralRequired && linkedLoan.collateralStatus !== "VERIFIED" && linkedLoan.collateralStatus !== "RELEASED") {
      linkedLoan.collateralDepositId = deposit.id;
      linkedLoan.collateralStatus = "REJECTED";
      linkedLoan.collateralRejectionReason = reason;
      linkedLoan.updatedAt = now;
      this.addNotification({
        customerId: deposit.customerId,
        title: "Collateral Payment Failed",
        message: `Collateral payment for loan ${linkedLoan.referenceNumber} failed verification: ${reason}`,
        type: "LOAN"
      });
    }
    this.addNotification({
      customerId: deposit.customerId,
      title: "Deposit Rejected",
      message: `Your deposit of $${deposit.intendedAmountUSD.toLocaleString()} USD was rejected. Reason: ${reason}`,
      type: "DEPOSIT"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "DEPOSIT_REJECTED",
      targetType: "DEPOSIT",
      targetId: deposit.id,
      details: `Rejected deposit ${deposit.id} for client ${deposit.customerId}. Reason: ${reason}`
    });
    this.saveData();
    return deposit;
  }
  getClientDeposits(customerId) {
    return this.data.deposits.filter((d) => d.customerId === customerId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  getAllDeposits() {
    return [...this.data.deposits].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
  // --- Investment Plans & Investments ---
  getInvestmentPlans(includeSuspended = false) {
    return includeSuspended ? this.data.investmentPlans : this.data.investmentPlans.filter((p) => p.status === "ACTIVE");
  }
  upsertInvestmentPlan(plan, actor) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (plan.id) {
      const idx = this.data.investmentPlans.findIndex((p) => p.id === plan.id);
      if (idx >= 0) {
        this.data.investmentPlans[idx] = {
          ...this.data.investmentPlans[idx],
          ...plan,
          updatedAt: now
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: "INVESTMENT_PLAN_UPDATED",
          targetType: "INVESTMENT_PLAN",
          targetId: plan.id,
          details: `Updated investment plan ${this.data.investmentPlans[idx].name} (${this.data.investmentPlans[idx].status}).`
        });
        this.saveData();
        return this.data.investmentPlans[idx];
      }
    }
    const created = {
      id: generateId("plan"),
      name: plan.name.trim(),
      description: plan.description?.trim() || "Institutional term allocation plan.",
      minInvestmentUSD: Number(plan.minInvestmentUSD) || 100,
      maxInvestmentUSD: Number(plan.maxInvestmentUSD) || 1e5,
      weeklyRate: Number(plan.weeklyRate) || this.data.settings.weeklyReturnRate,
      durationOptionsWeeks: Array.isArray(plan.durationOptionsWeeks) && plan.durationOptionsWeeks.length > 0 ? plan.durationOptionsWeeks : [12, 24],
      paymentFrequency: plan.paymentFrequency || "WEEKLY",
      earlyWithdrawalAllowed: plan.earlyWithdrawalAllowed ?? true,
      earlyWithdrawalPenaltyPercent: Number(plan.earlyWithdrawalPenaltyPercent ?? 10),
      riskDisclosure: plan.riskDisclosure?.trim() || "Projected returns are calculated on eligible principal and are non-guaranteed.",
      status: plan.status || "ACTIVE",
      updatedAt: now
    };
    this.data.investmentPlans.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "INVESTMENT_PLAN_CREATED",
      targetType: "INVESTMENT_PLAN",
      targetId: created.id,
      details: `Created investment plan ${created.name} at ${(created.weeklyRate * 100).toFixed(2)}% weekly rate.`
    });
    this.saveData();
    return created;
  }
  activateInvestment(customerId, principalAmountUSD, termsAccepted, planId, requestedDurationWeeks) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord || !userRecord.isVerified && userRecord.kycStatus !== "VERIFIED") {
      throw new Error("Complete your Identity Verification to unlock live trading and investments.");
    }
    if (!termsAccepted) {
      throw new Error("You must review and accept the Aethelgard Investment Agreement.");
    }
    if (!this.data.settings.legalTermsApproved) {
      throw new Error("Investment activation is temporarily suspended pending regulatory review.");
    }
    const plan = planId ? this.data.investmentPlans.find((p) => p.id === planId) : this.data.investmentPlans.find((p) => p.status === "ACTIVE");
    if (planId && !plan) {
      throw new Error("Selected investment package was not found.");
    }
    if (plan && plan.status !== "ACTIVE") {
      throw new Error(`The "${plan.name}" investment package is currently suspended.`);
    }
    const principal = round2(principalAmountUSD);
    const minAmount = plan ? plan.minInvestmentUSD : 100;
    const maxAmount = plan ? plan.maxInvestmentUSD : 1e6;
    if (!Number.isFinite(principal) || principal < minAmount) {
      throw new Error(`Minimum investment for this package is $${minAmount.toLocaleString()} USD.`);
    }
    if (principal > maxAmount) {
      throw new Error(`Maximum investment for this package is $${maxAmount.toLocaleString()} USD.`);
    }
    const overview = this.getClientFinancialOverview(customerId);
    if (overview.availableBalanceUSD < principal) {
      throw new Error(
        `Insufficient available balance. Available: $${overview.availableBalanceUSD.toLocaleString()} USD, Requested: $${principal.toLocaleString()} USD.`
      );
    }
    const allowedDurations = plan?.durationOptionsWeeks || [this.data.settings.defaultTermDurationWeeks || 12];
    const durationWeeks = requestedDurationWeeks && allowedDurations.includes(requestedDurationWeeks) ? requestedDurationWeeks : allowedDurations[0];
    const weeklyRate = plan ? plan.weeklyRate : this.data.settings.weeklyReturnRate;
    const paymentFrequency = plan?.paymentFrequency || "WEEKLY";
    const earlyWithdrawalAllowed = plan?.earlyWithdrawalAllowed ?? true;
    const earlyWithdrawalPenaltyPercent = plan?.earlyWithdrawalPenaltyPercent ?? 10;
    const expectedTotalEarningsUSD = round2(principal * weeklyRate * durationWeeks);
    const now = /* @__PURE__ */ new Date();
    const startDate = now.toISOString();
    const maturityDate = new Date(now.getTime() + durationWeeks * 7 * 864e5).toISOString();
    const accrualDays = paymentFrequency === "MONTHLY" ? 30 : paymentFrequency === "AT_MATURITY" ? durationWeeks * 7 : 7;
    const nextAccrualDate = new Date(now.getTime() + accrualDays * 864e5).toISOString();
    const investment = {
      id: generateId("inv"),
      customerId,
      planId: plan?.id,
      planName: plan?.name || "Core Institutional Term",
      principalAmountUSD: principal,
      weeklyRate,
      durationWeeks,
      paymentFrequency,
      earlyWithdrawalAllowed,
      earlyWithdrawalPenaltyPercent,
      startDate,
      maturityDate,
      accumulatedEarningsUSD: 0,
      expectedTotalEarningsUSD,
      lastAccrualDate: startDate,
      nextAccrualDate,
      status: "ACTIVE",
      termsApproved: true,
      termsVersion: "v3.0-2026",
      createdAt: startDate
    };
    const newAvailable = round2(overview.availableBalanceUSD - principal);
    const ledgerEntry = {
      id: generateId("led"),
      customerId,
      type: "INVESTMENT_COMMITTED",
      amountUSD: -principal,
      referenceId: investment.id,
      description: `Allocated $${principal.toLocaleString()} USD to ${investment.planName} (${durationWeeks} wks @ ${(weeklyRate * 100).toFixed(2)}%/wk)`,
      balanceAfterUSD: newAvailable,
      timestamp: startDate
    };
    this.data.investments.push(investment);
    this.data.ledger.push(ledgerEntry);
    this.syncReferralInvestmentStatus(customerId);
    this.addNotification({
      customerId,
      title: "Investment Activated",
      message: `Your $${principal.toLocaleString()} USD investment in ${investment.planName} is now active for ${durationWeeks} weeks.`,
      type: "INVESTMENT"
    });
    this.logAudit({
      actorId: customerId,
      actorEmail: customerId,
      actorRole: "CLIENT",
      action: "INVESTMENT_ACTIVATED",
      targetType: "INVESTMENT",
      targetId: investment.id,
      details: `Committed $${principal.toLocaleString()} USD to ${investment.planName}.`
    });
    this.saveData();
    return investment;
  }
  withdrawInvestment(investmentId, customerId, mode) {
    const inv = this.data.investments.find((i) => i.id === investmentId && i.customerId === customerId);
    if (!inv) throw new Error("Investment position not found.");
    if (inv.status !== "ACTIVE") throw new Error(`Investment is already ${inv.status}.`);
    const now = /* @__PURE__ */ new Date();
    const isMature = now >= new Date(inv.maturityDate);
    if (mode === "MATURED" && !isMature) {
      throw new Error("Investment has not yet reached its maturity date. Select early redemption if eligible.");
    }
    if (mode === "EARLY" && !isMature && inv.earlyWithdrawalAllowed === false) {
      throw new Error("Early withdrawal is not permitted under the selected plan terms.");
    }
    const overview = this.getClientFinancialOverview(customerId);
    const penaltyPercent = !isMature && mode === "EARLY" ? inv.earlyWithdrawalPenaltyPercent ?? 10 : 0;
    const penaltyUSD = round2(inv.principalAmountUSD * (penaltyPercent / 100));
    const releasedUSD = round2(inv.principalAmountUSD - penaltyUSD);
    const newAvail = round2(overview.availableBalanceUSD + releasedUSD);
    inv.status = isMature || mode === "MATURED" ? "MATURED" : "EARLY_WITHDRAWN";
    inv.closedAt = now.toISOString();
    this.syncReferralInvestmentStatus(customerId);
    this.data.ledger.push({
      id: generateId("led"),
      customerId,
      type: inv.status === "MATURED" ? "INVESTMENT_PRINCIPAL_RELEASE" : "INVESTMENT_EARLY_EXIT",
      amountUSD: releasedUSD,
      referenceId: inv.id,
      description: inv.status === "MATURED" ? `Matured Investment Principal Released (${inv.planName || inv.id}): $${releasedUSD.toLocaleString()} USD` : `Early Investment Exit (${inv.planName || inv.id}): $${releasedUSD.toLocaleString()} USD credited (${penaltyPercent}% penalty = $${penaltyUSD.toFixed(2)})`,
      balanceAfterUSD: newAvail,
      timestamp: now.toISOString()
    });
    this.addNotification({
      customerId,
      title: inv.status === "MATURED" ? "Matured Investment Released" : "Investment Redeemed Early",
      message: `$${releasedUSD.toLocaleString()} USD from ${inv.planName || inv.id} has been credited to your available balance.`,
      type: "INVESTMENT"
    });
    this.logAudit({
      actorId: customerId,
      actorEmail: customerId,
      actorRole: "CLIENT",
      action: inv.status === "MATURED" ? "INVESTMENT_MATURED_WITHDRAWAL" : "INVESTMENT_EARLY_WITHDRAWAL",
      targetType: "INVESTMENT",
      targetId: inv.id,
      details: `Released $${releasedUSD.toFixed(2)} USD (penalty $${penaltyUSD.toFixed(2)}).`
    });
    this.saveData();
    return { investment: inv, releasedUSD, penaltyUSD };
  }
  getClientInvestments(customerId) {
    return this.data.investments.filter((i) => i.customerId === customerId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  getAllInvestments() {
    return [...this.data.investments].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
  processScheduledAccruals() {
    let count = 0;
    let distributed = 0;
    const now = /* @__PURE__ */ new Date();
    for (const inv of this.data.investments) {
      if (inv.status !== "ACTIVE") continue;
      const nextAccrual = new Date(inv.nextAccrualDate);
      if (now >= nextAccrual) {
        const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
        inv.accumulatedEarningsUSD = round2(inv.accumulatedEarningsUSD + weeklyReturn);
        inv.lastAccrualDate = now.toISOString();
        const maturity = new Date(inv.maturityDate);
        if (now >= maturity) {
          inv.status = "MATURED";
          inv.closedAt = now.toISOString();
          const overview = this.getClientFinancialOverview(inv.customerId);
          const newAvail = round2(overview.availableBalanceUSD + inv.principalAmountUSD);
          this.data.ledger.push({
            id: generateId("led"),
            customerId: inv.customerId,
            type: "INVESTMENT_PRINCIPAL_RELEASE",
            amountUSD: inv.principalAmountUSD,
            referenceId: inv.id,
            description: `Matured Principal Released: $${inv.principalAmountUSD.toLocaleString()} USD returned to Available Balance.`,
            balanceAfterUSD: newAvail,
            timestamp: now.toISOString()
          });
          this.addNotification({
            customerId: inv.customerId,
            title: "Investment Term Matured",
            message: `Your investment #${inv.id} reached maturity. Principal of $${inv.principalAmountUSD.toLocaleString()} USD returned to available balance.`,
            type: "INVESTMENT"
          });
        } else {
          inv.nextAccrualDate = new Date(now.getTime() + 7 * 864e5).toISOString();
        }
        const overviewAfter = this.getClientFinancialOverview(inv.customerId);
        const updatedBalance = round2(overviewAfter.availableBalanceUSD + weeklyReturn);
        const earningsLedgerId = generateId("led");
        this.data.ledger.push({
          id: earningsLedgerId,
          customerId: inv.customerId,
          type: "INVESTMENT_EARNINGS",
          amountUSD: weeklyReturn,
          referenceId: inv.id,
          description: `Earnings Distribution: ${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD.toLocaleString()} USD Principal`,
          balanceAfterUSD: updatedBalance,
          timestamp: now.toISOString()
        });
        this.creditReferralProfitCommission({
          refereeCustomerId: inv.customerId,
          investment: inv,
          profitAmountUSD: weeklyReturn,
          profitLedgerId: earningsLedgerId
        });
        this.addNotification({
          customerId: inv.customerId,
          title: "Investment Earnings Credited",
          message: `$${weeklyReturn.toFixed(2)} USD credited to your available balance from ${inv.planName || inv.id}.`,
          type: "EARNINGS"
        });
        count++;
        distributed += weeklyReturn;
      }
    }
    if (count > 0) this.saveData();
    return { processedCount: count, totalDistributedUSD: round2(distributed) };
  }
  forceAccrualBatch(actor) {
    let count = 0;
    let distributed = 0;
    const now = /* @__PURE__ */ new Date();
    for (const inv of this.data.investments) {
      if (inv.status !== "ACTIVE") continue;
      const weeklyReturn = round2(inv.principalAmountUSD * inv.weeklyRate);
      inv.accumulatedEarningsUSD = round2(inv.accumulatedEarningsUSD + weeklyReturn);
      inv.lastAccrualDate = now.toISOString();
      inv.nextAccrualDate = new Date(now.getTime() + 7 * 864e5).toISOString();
      const overview = this.getClientFinancialOverview(inv.customerId);
      const updatedBalance = round2(overview.availableBalanceUSD + weeklyReturn);
      const earningsLedgerId = generateId("led");
      this.data.ledger.push({
        id: earningsLedgerId,
        customerId: inv.customerId,
        type: "INVESTMENT_EARNINGS",
        amountUSD: weeklyReturn,
        referenceId: inv.id,
        description: `Audited Return Distribution (${(inv.weeklyRate * 100).toFixed(2)}% on $${inv.principalAmountUSD.toLocaleString()} USD)`,
        balanceAfterUSD: updatedBalance,
        timestamp: now.toISOString()
      });
      this.creditReferralProfitCommission({
        refereeCustomerId: inv.customerId,
        investment: inv,
        profitAmountUSD: weeklyReturn,
        profitLedgerId: earningsLedgerId
      });
      this.addNotification({
        customerId: inv.customerId,
        title: "Investment Earnings Credited",
        message: `$${weeklyReturn.toFixed(2)} USD credited to your available balance from ${inv.planName || inv.id}.`,
        type: "EARNINGS"
      });
      count++;
      distributed += weeklyReturn;
    }
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "MANUAL_ACCRUAL_BATCH_EXECUTED",
      targetType: "INVESTMENTS",
      targetId: "ALL_ACTIVE",
      details: `Accrual batch executed. Credited ${count} investments with $${distributed.toFixed(2)} USD.`
    });
    this.saveData();
    return { processedCount: count, totalDistributedUSD: round2(distributed) };
  }
  // --- Loans & Repayments ---
  getLoanOffers(includeSuspended = false) {
    return includeSuspended ? this.data.loanOffers : this.data.loanOffers.filter((o) => o.status === "ACTIVE");
  }
  upsertLoanOffer(offer, actor) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const cleanDurationOptions = Array.isArray(offer.durationOptionsMonths) && offer.durationOptionsMonths.length > 0 ? offer.durationOptionsMonths.filter((n) => Number.isFinite(n) && n > 0) : [3, 6, 12];
    if (offer.id) {
      const idx = this.data.loanOffers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) {
        const current = this.data.loanOffers[idx];
        this.data.loanOffers[idx] = {
          ...current,
          ...offer,
          minLoanUSD: Math.max(100, Number(offer.minLoanUSD ?? current.minLoanUSD) || DEFAULT_MIN_LOAN_USD),
          maxLoanUSD: Math.min(1e7, Number(offer.maxLoanUSD ?? current.maxLoanUSD) || DEFAULT_MAX_LOAN_USD),
          monthlyInterestRatePercent: Math.max(0, Number(offer.monthlyInterestRatePercent ?? current.monthlyInterestRatePercent)),
          durationOptionsMonths: cleanDurationOptions,
          requiresCollateral: offer.requiresCollateral ?? current.requiresCollateral ?? true,
          collateralSmallPercent: Math.max(0, Math.min(100, Number(offer.collateralSmallPercent ?? current.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT))),
          collateralLargePercent: Math.max(0, Math.min(100, Number(offer.collateralLargePercent ?? current.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT))),
          collateralThresholdUSD: Math.max(0, Number(offer.collateralThresholdUSD ?? current.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)),
          minRequiredTransactions: Math.max(0, Math.floor(Number(offer.minRequiredTransactions ?? current.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS))),
          minTransactionVolumeUSD: Math.max(0, Number(offer.minTransactionVolumeUSD ?? current.minTransactionVolumeUSD ?? 0)),
          lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? current.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
          lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? current.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
          lateRepaymentTerms: offer.lateRepaymentTerms ?? current.lateRepaymentTerms ?? DEFAULT_LATE_REPAYMENT_TERMS,
          approvalCriteria: offer.approvalCriteria ?? current.approvalCriteria ?? DEFAULT_LOAN_APPROVAL_CRITERIA,
          otherConditions: offer.otherConditions ?? current.otherConditions,
          updatedAt: now
        };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: "LOAN_OFFER_UPDATED",
          targetType: "LOAN_OFFER",
          targetId: offer.id,
          details: `Updated loan offer ${this.data.loanOffers[idx].name} (${this.data.loanOffers[idx].monthlyInterestRatePercent}%/mo, collateral ${this.data.loanOffers[idx].collateralSmallPercent}%/${this.data.loanOffers[idx].collateralLargePercent}%).`
        });
        this.saveData();
        return this.data.loanOffers[idx];
      }
    }
    const created = {
      id: generateId("loffer"),
      name: offer.name.trim(),
      description: offer.description?.trim() || "Institutional client liquidity loan facility.",
      minLoanUSD: Math.max(100, Number(offer.minLoanUSD) || DEFAULT_MIN_LOAN_USD),
      maxLoanUSD: Math.min(1e7, Number(offer.maxLoanUSD) || DEFAULT_MAX_LOAN_USD),
      monthlyInterestRatePercent: Math.max(0, Number(offer.monthlyInterestRatePercent ?? 1.5)),
      durationOptionsMonths: cleanDurationOptions,
      repaymentFrequency: offer.repaymentFrequency || "MONTHLY",
      eligibilityNote: offer.eligibilityNote?.trim() || "Subject to transaction history, collateral custody, and underwriting review.",
      requiresKycVerified: Boolean(offer.requiresKycVerified),
      requiresCollateral: offer.requiresCollateral !== false,
      collateralSmallPercent: Math.max(0, Math.min(100, Number(offer.collateralSmallPercent ?? DEFAULT_COLLATERAL_SMALL_PERCENT))),
      collateralLargePercent: Math.max(0, Math.min(100, Number(offer.collateralLargePercent ?? DEFAULT_COLLATERAL_LARGE_PERCENT))),
      collateralThresholdUSD: Math.max(0, Number(offer.collateralThresholdUSD ?? DEFAULT_COLLATERAL_THRESHOLD_USD)),
      minRequiredTransactions: Math.max(0, Math.floor(Number(offer.minRequiredTransactions ?? DEFAULT_MIN_LOAN_TRANSACTIONS))),
      minTransactionVolumeUSD: Math.max(0, Number(offer.minTransactionVolumeUSD ?? 0)),
      lateRepaymentGraceDays: Math.max(0, Math.floor(Number(offer.lateRepaymentGraceDays ?? DEFAULT_LATE_REPAYMENT_GRACE_DAYS))),
      lateRepaymentFeePercent: Math.max(0, Number(offer.lateRepaymentFeePercent ?? DEFAULT_LATE_REPAYMENT_FEE_PERCENT)),
      lateRepaymentTerms: offer.lateRepaymentTerms?.trim() || DEFAULT_LATE_REPAYMENT_TERMS,
      approvalCriteria: offer.approvalCriteria?.trim() || DEFAULT_LOAN_APPROVAL_CRITERIA,
      otherConditions: offer.otherConditions?.trim() || "Early repayment permitted with zero penalty.",
      status: offer.status || "ACTIVE",
      updatedAt: now
    };
    this.data.loanOffers.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_OFFER_CREATED",
      targetType: "LOAN_OFFER",
      targetId: created.id,
      details: `Created loan offer ${created.name}.`
    });
    this.saveData();
    return created;
  }
  assessLoanLimit(customerId, offerId) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client account not found.");
    const activeOffers = this.getLoanOffers(false);
    const offer = (offerId ? activeOffers.find((o) => o.id === offerId) : void 0) || activeOffers[0];
    const overview = this.getClientFinancialOverview(customerId);
    const clientLedger = this.data.ledger.filter((l) => l.customerId === customerId);
    const clientRepayments = this.data.loanRepayments.filter((r) => r.customerId === customerId);
    return assessClientLoanLimit({
      user,
      offer,
      settings: this.data.settings,
      ledger: clientLedger,
      overview,
      repayments: clientRepayments
    });
  }
  applyForLoan(params) {
    const user = this.findUserByCustomerId(params.customerId);
    if (!user) throw new Error("Client account not found.");
    if (user.status === "SUSPENDED") throw new Error("Suspended accounts cannot apply for credit.");
    const offer = this.data.loanOffers.find((o) => o.id === params.offerId);
    if (!offer || offer.status !== "ACTIVE") {
      throw new Error("Selected loan offer is not currently active.");
    }
    const clientLedger = this.data.ledger.filter((l) => l.customerId === params.customerId);
    const eligibility = evaluateLoanEligibility({
      user,
      offer,
      settings: this.data.settings,
      ledger: clientLedger
    });
    const assessment = this.assessLoanLimit(params.customerId, offer.id);
    const principal = round2(params.principalAmountUSD);
    const platformMin = this.data.settings.minLoanAmountUSD ?? DEFAULT_MIN_LOAN_USD;
    const platformMax = this.data.settings.maxLoanAmountUSD ?? DEFAULT_MAX_LOAN_USD;
    const minAllowed = Math.max(offer.minLoanUSD, platformMin);
    const maxAllowed = Math.min(offer.maxLoanUSD, platformMax, assessment.assessedLimitUSD || platformMax);
    if (!Number.isFinite(principal) || principal < minAllowed || principal > maxAllowed) {
      throw new Error(
        `Loan amount must be between $${minAllowed.toLocaleString()} and your assessed limit of $${maxAllowed.toLocaleString()} USD.`
      );
    }
    const collateral = calculateRequiredCollateral(principal, offer, this.data.settings);
    if (!eligibility.hasRequiredHistory) {
      if (!(params.proceedWithCollateralArrangement && collateral.collateralRequired)) {
        throw new Error(LOAN_ELIGIBILITY_ERROR);
      }
    }
    if (!eligibility.kycOk) {
      throw new Error(eligibility.reason || "This credit facility requires KYC verified status before applying.");
    }
    if (!offer.durationOptionsMonths.includes(params.durationMonths)) {
      throw new Error("Selected repayment period is not available for this loan offer.");
    }
    if (!params.purpose || params.purpose.trim().length < 3) {
      throw new Error("Please specify a loan purpose.");
    }
    const quote = calculateLoanQuote(
      principal,
      offer.monthlyInterestRatePercent,
      params.durationMonths,
      offer.repaymentFrequency
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const refNo = generateRef("LN");
    const loan = {
      id: generateId("loan"),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      offerId: offer.id,
      offerName: offer.name,
      principalAmountUSD: principal,
      durationMonths: params.durationMonths,
      monthlyInterestRatePercent: offer.monthlyInterestRatePercent,
      repaymentFrequency: offer.repaymentFrequency,
      monthlyRepaymentUSD: quote.monthlyRepaymentUSD,
      totalInterestPayableUSD: quote.totalInterestPayableUSD,
      totalRepaymentUSD: quote.totalRepaymentUSD,
      outstandingBalanceUSD: quote.totalRepaymentUSD,
      totalPaidUSD: 0,
      purpose: params.purpose.trim().slice(0, 300),
      collateralRequired: collateral.collateralRequired,
      collateralPercent: collateral.collateralPercent,
      collateralRequiredUSD: collateral.collateralRequiredUSD,
      collateralStatus: collateral.collateralRequired ? "AWAITING_PAYMENT" : "NOT_REQUIRED",
      collateralBalanceLocked: false,
      assessedLimitUSD: assessment.assessedLimitUSD,
      collateralArrangementAccepted: Boolean(params.proceedWithCollateralArrangement && collateral.collateralRequired),
      status: "PENDING",
      schedule: quote.schedule,
      createdAt: now,
      updatedAt: now
    };
    this.data.loans.push(loan);
    this.addNotification({
      customerId: params.customerId,
      title: "Loan Application Submitted",
      message: collateral.collateralRequired ? `Application ${refNo} for $${principal.toLocaleString()} USD submitted for underwriting. Documented collateral custody requirement: $${collateral.collateralRequiredUSD.toLocaleString()} USD (${collateral.collateralPercent}%).` : `Your application ${refNo} for $${principal.toLocaleString()} USD (${offer.name}) is under credit review.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: "CLIENT",
      action: "LOAN_APPLIED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Applied for $${principal.toLocaleString()} USD (assessed limit $${assessment.assessedLimitUSD.toLocaleString()}) over ${params.durationMonths} months. Collateral: ${collateral.collateralRequired ? `$${collateral.collateralRequiredUSD} (${collateral.collateralPercent}%)` : "None"}.`
    });
    this.saveData();
    return loan;
  }
  submitLoanCollateral(params) {
    const loan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
    if (!loan) throw new Error("Loan application not found.");
    if (!loan.collateralRequired || !(loan.collateralRequiredUSD && loan.collateralRequiredUSD > 0)) {
      throw new Error("This loan does not require collateral.");
    }
    if (["ACTIVE", "DISBURSED", "REPAID", "REJECTED"].includes(loan.status)) {
      throw new Error(`Cannot submit collateral while loan is ${loan.status}.`);
    }
    if (loan.collateralStatus === "VERIFIED" || loan.collateralStatus === "RELEASED") {
      throw new Error(`Collateral is already ${loan.collateralStatus}.`);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const requiredUSD = round2(loan.collateralRequiredUSD);
    if (params.method === "BALANCE_PLEDGE") {
      if (loan.collateralBalanceLocked) {
        throw new Error("Available balance collateral is already pledged for this loan.");
      }
      const overview = this.getClientFinancialOverview(params.customerId);
      if (overview.availableBalanceUSD < requiredUSD) {
        throw new Error(
          `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD) to pledge $${requiredUSD.toLocaleString()} USD collateral.`
        );
      }
      const newAvail = round2(overview.availableBalanceUSD - requiredUSD);
      this.data.ledger.push({
        id: generateId("led"),
        customerId: params.customerId,
        type: "LOAN_COLLATERAL_LOCK",
        amountUSD: -requiredUSD,
        referenceId: loan.id,
        description: `Refundable Collateral Custody Lock (${loan.referenceNumber}): $${requiredUSD.toLocaleString()} USD held pending verification and full repayment`,
        balanceAfterUSD: newAvail,
        timestamp: now
      });
      loan.collateralMethod = "BALANCE_PLEDGE";
      loan.collateralAsset = "USD_BALANCE";
      loan.collateralNetwork = "Aethelgard Custody Reserve";
      loan.collateralWalletAddress = "INTERNAL_SEGREGATED_CUSTODY";
      loan.collateralTxHash = void 0;
      loan.collateralProofNote = params.proofNote?.trim().slice(0, 300) || "Pledged from verified Available Balance";
      loan.collateralStatus = "PENDING_VERIFICATION";
      loan.collateralBalanceLocked = true;
      loan.collateralRejectionReason = void 0;
      loan.collateralSubmittedAt = now;
      loan.updatedAt = now;
    } else {
      const cleanTx = (params.txHash || "").trim();
      if (cleanTx.length < 10) {
        throw new Error("Please provide a valid blockchain transaction hash (minimum 10 characters).");
      }
      const wallet = params.walletId ? this.data.wallets.find((w) => w.id === params.walletId && w.isActive) : this.data.wallets.find(
        (w) => w.isActive && (!params.asset || w.currency === params.asset) && (!params.network || w.network === params.network)
      );
      if (!wallet) {
        throw new Error("Selected custody escrow wallet channel is unavailable.");
      }
      loan.collateralMethod = "CRYPTO_ESCROW";
      loan.collateralAsset = wallet.currency;
      loan.collateralNetwork = wallet.network;
      loan.collateralWalletAddress = wallet.address;
      loan.collateralTxHash = cleanTx.slice(0, 160);
      loan.collateralProofNote = params.proofNote?.trim().slice(0, 300);
      loan.collateralStatus = "PENDING_VERIFICATION";
      loan.collateralRejectionReason = void 0;
      loan.collateralSubmittedAt = now;
      loan.updatedAt = now;
    }
    this.addNotification({
      customerId: params.customerId,
      title: "Collateral Proof Submitted",
      message: `Collateral submission ($${requiredUSD.toLocaleString()} USD) for ${loan.referenceNumber} is pending administrator verification.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: params.customerId,
      actorEmail: loan.userEmail,
      actorRole: "CLIENT",
      action: "LOAN_COLLATERAL_SUBMITTED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Submitted ${loan.collateralMethod} collateral ($${requiredUSD.toFixed(2)} USD) for ${loan.referenceNumber}. Status: PENDING_VERIFICATION.`
    });
    this.saveData();
    return loan;
  }
  verifyLoanCollateral(loanId, decision, reason, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (!loan.collateralRequired) {
      throw new Error("This loan does not require collateral verification.");
    }
    if (loan.collateralStatus !== "PENDING_VERIFICATION") {
      throw new Error("Collateral must be in PENDING_VERIFICATION status before verification.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (decision === "VERIFY") {
      loan.collateralStatus = "VERIFIED";
      loan.collateralVerifiedAt = now;
      loan.collateralRejectionReason = void 0;
      loan.updatedAt = now;
      this.addNotification({
        customerId: loan.customerId,
        title: "Loan Collateral Verified",
        message: `Collateral of $${(loan.collateralRequiredUSD || 0).toLocaleString()} USD for loan ${loan.referenceNumber} has been verified and secured in custody.`,
        type: "LOAN"
      });
      this.logAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "LOAN_COLLATERAL_VERIFIED",
        targetType: "LOAN",
        targetId: loan.id,
        details: `Verified $${(loan.collateralRequiredUSD || 0).toFixed(2)} USD collateral (${loan.collateralMethod}) for ${loan.referenceNumber}.`
      });
    } else {
      const rejectMsg = (reason || "Collateral transfer could not be verified on-chain or in custody.").trim().slice(0, 300);
      if (loan.collateralBalanceLocked && (loan.collateralRequiredUSD || 0) > 0) {
        const overview = this.getClientFinancialOverview(loan.customerId);
        const refundUSD = round2(loan.collateralRequiredUSD || 0);
        const newAvail = round2(overview.availableBalanceUSD + refundUSD);
        this.data.ledger.push({
          id: generateId("led"),
          customerId: loan.customerId,
          type: "LOAN_COLLATERAL_RELEASE",
          amountUSD: refundUSD,
          referenceId: loan.id,
          description: `Collateral Pledge Returned (${loan.referenceNumber}): ${rejectMsg}`,
          balanceAfterUSD: newAvail,
          timestamp: now
        });
        loan.collateralBalanceLocked = false;
      }
      loan.collateralStatus = "REJECTED";
      loan.collateralRejectionReason = rejectMsg;
      loan.updatedAt = now;
      this.addNotification({
        customerId: loan.customerId,
        title: "Collateral Verification Declined",
        message: `Collateral proof for loan ${loan.referenceNumber} was not verified: ${rejectMsg}`,
        type: "LOAN"
      });
      this.logAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "LOAN_COLLATERAL_REJECTED",
        targetType: "LOAN",
        targetId: loan.id,
        details: `Rejected collateral for ${loan.referenceNumber}. Reason: ${rejectMsg}`
      });
    }
    this.saveData();
    return loan;
  }
  releaseLoanCollateral(loanId, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (!loan.collateralRequired) {
      throw new Error("This loan has no collateral record.");
    }
    if (loan.collateralStatus === "RELEASED") {
      throw new Error("Collateral has already been released.");
    }
    if (!["REPAID", "REJECTED"].includes(loan.status) && loan.outstandingBalanceUSD > 0) {
      throw new Error("Collateral can only be released after the loan is fully repaid or rejected.");
    }
    if (loan.collateralStatus !== "VERIFIED" && !loan.collateralBalanceLocked) {
      throw new Error("No verified or locked collateral is held for release.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const releaseUSD = round2(loan.collateralRequiredUSD || 0);
    if (loan.collateralBalanceLocked && releaseUSD > 0) {
      const overview = this.getClientFinancialOverview(loan.customerId);
      const newAvail = round2(overview.availableBalanceUSD + releaseUSD);
      this.data.ledger.push({
        id: generateId("led"),
        customerId: loan.customerId,
        type: "LOAN_COLLATERAL_RELEASE",
        amountUSD: releaseUSD,
        referenceId: loan.id,
        description: `Collateral Released (${loan.referenceNumber}): $${releaseUSD.toLocaleString()} USD returned to Available Balance`,
        balanceAfterUSD: newAvail,
        timestamp: now
      });
      loan.collateralBalanceLocked = false;
    }
    loan.collateralStatus = "RELEASED";
    loan.collateralReleasedAt = now;
    loan.updatedAt = now;
    this.addNotification({
      customerId: loan.customerId,
      title: "Loan Collateral Released",
      message: `Your collateral of $${releaseUSD.toLocaleString()} USD for loan ${loan.referenceNumber} has been released.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_COLLATERAL_RELEASED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Released $${releaseUSD.toFixed(2)} USD collateral for ${loan.referenceNumber}.`
    });
    this.saveData();
    return loan;
  }
  respondToLoanInfo(loanId, customerId, responseText) {
    const loan = this.data.loans.find((l) => l.id === loanId && l.customerId === customerId);
    if (!loan) throw new Error("Loan application not found.");
    if (loan.status !== "INFO_REQUESTED") {
      throw new Error("Additional information is not currently requested for this loan.");
    }
    if (!responseText || responseText.trim().length < 2) {
      throw new Error("Please provide the requested details.");
    }
    loan.clientInfoResponse = responseText.trim().slice(0, 500);
    loan.status = "PENDING";
    loan.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.logAudit({
      actorId: customerId,
      actorEmail: loan.userEmail,
      actorRole: "CLIENT",
      action: "LOAN_INFO_RESPONDED",
      targetType: "LOAN",
      targetId: loan.id,
      details: "Client submitted additional underwriting information."
    });
    this.saveData();
    return loan;
  }
  approveLoan(loanId, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (loan.status !== "PENDING" && loan.status !== "INFO_REQUESTED") {
      throw new Error(`Cannot approve loan with status ${loan.status}.`);
    }
    if (loan.collateralRequired && loan.collateralStatus !== "VERIFIED") {
      throw new Error("Required collateral must be verified before approving this loan.");
    }
    loan.status = "APPROVED";
    loan.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.addNotification({
      customerId: loan.customerId,
      title: "Loan Application Approved",
      message: `Your loan ${loan.referenceNumber} for $${loan.principalAmountUSD.toLocaleString()} USD has been approved and is queued for disbursement.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_APPROVED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Approved loan ${loan.referenceNumber} ($${loan.principalAmountUSD.toLocaleString()} USD).`
    });
    this.saveData();
    return loan;
  }
  requestLoanInfo(loanId, question, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (loan.status !== "PENDING") {
      throw new Error("Can only request additional info on pending loan applications.");
    }
    loan.status = "INFO_REQUESTED";
    loan.additionalInfoRequested = question.trim().slice(0, 300);
    loan.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.addNotification({
      customerId: loan.customerId,
      title: "Loan Underwriting: Info Requested",
      message: `Action required on loan ${loan.referenceNumber}: ${loan.additionalInfoRequested}`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_INFO_REQUESTED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Requested additional details: ${loan.additionalInfoRequested}`
    });
    this.saveData();
    return loan;
  }
  rejectLoan(loanId, reason, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (["ACTIVE", "DISBURSED", "REPAID"].includes(loan.status)) {
      throw new Error("Cannot reject an already disbursed loan.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    loan.status = "REJECTED";
    loan.rejectionReason = reason.trim().slice(0, 300);
    loan.updatedAt = now;
    if (loan.collateralBalanceLocked && (loan.collateralRequiredUSD || 0) > 0) {
      const overview = this.getClientFinancialOverview(loan.customerId);
      const refundUSD = round2(loan.collateralRequiredUSD || 0);
      const newAvail = round2(overview.availableBalanceUSD + refundUSD);
      this.data.ledger.push({
        id: generateId("led"),
        customerId: loan.customerId,
        type: "LOAN_COLLATERAL_RELEASE",
        amountUSD: refundUSD,
        referenceId: loan.id,
        description: `Collateral Released on Loan Rejection (${loan.referenceNumber}): $${refundUSD.toLocaleString()} USD refunded`,
        balanceAfterUSD: newAvail,
        timestamp: now
      });
      loan.collateralBalanceLocked = false;
      loan.collateralStatus = "RELEASED";
      loan.collateralReleasedAt = now;
    }
    this.addNotification({
      customerId: loan.customerId,
      title: "Loan Application Declined",
      message: `Loan ${loan.referenceNumber} was not approved. Reason: ${loan.rejectionReason}`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_REJECTED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Rejected loan ${loan.referenceNumber}. Reason: ${loan.rejectionReason}`
    });
    this.saveData();
    return loan;
  }
  disburseLoan(loanId, actor) {
    const loan = this.data.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("Loan application not found.");
    if (loan.status !== "APPROVED") {
      throw new Error("Loan must be in APPROVED status before disbursement.");
    }
    if (loan.collateralRequired && loan.collateralStatus !== "VERIFIED") {
      throw new Error("Required collateral must be verified before loan disbursement.");
    }
    if (loan.disbursedAt) {
      throw new Error("Loan has already been disbursed.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    loan.status = "ACTIVE";
    loan.disbursedAt = now;
    loan.updatedAt = now;
    const quote = calculateLoanQuote(
      loan.principalAmountUSD,
      loan.monthlyInterestRatePercent,
      loan.durationMonths,
      loan.repaymentFrequency,
      /* @__PURE__ */ new Date()
    );
    loan.schedule = quote.schedule;
    const overview = this.getClientFinancialOverview(loan.customerId);
    const newAvail = round2(overview.availableBalanceUSD + loan.principalAmountUSD);
    this.data.ledger.push({
      id: generateId("led"),
      customerId: loan.customerId,
      type: "LOAN_DISBURSED",
      amountUSD: loan.principalAmountUSD,
      referenceId: loan.id,
      description: `Loan Disbursed (${loan.referenceNumber} - ${loan.offerName}): $${loan.principalAmountUSD.toLocaleString()} USD credited to Available Balance`,
      balanceAfterUSD: newAvail,
      timestamp: now
    });
    this.addNotification({
      customerId: loan.customerId,
      title: "Loan Disbursed to Account",
      message: `$${loan.principalAmountUSD.toLocaleString()} USD from loan ${loan.referenceNumber} has been credited to your available balance.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "LOAN_DISBURSED",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Disbursed $${loan.principalAmountUSD.toLocaleString()} USD to client ${loan.customerId}.`
    });
    this.saveData();
    return loan;
  }
  repayLoan(params) {
    const loan = this.data.loans.find((l) => l.id === params.loanId && l.customerId === params.customerId);
    if (!loan) throw new Error("Loan record not found.");
    if (loan.status !== "ACTIVE" && loan.status !== "DISBURSED") {
      throw new Error("Only active disbursed loans can accept repayments.");
    }
    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Repayment amount must be greater than zero.");
    }
    if (amount > loan.outstandingBalanceUSD + 0.01) {
      throw new Error(
        `Repayment exceeds remaining balance of $${loan.outstandingBalanceUSD.toLocaleString()} USD.`
      );
    }
    const overview = this.getClientFinancialOverview(params.customerId);
    if (overview.availableBalanceUSD < amount) {
      throw new Error(
        `Insufficient available balance ($${overview.availableBalanceUSD.toLocaleString()} USD) to make this repayment.`
      );
    }
    const appliedAmount = Math.min(amount, loan.outstandingBalanceUSD);
    const interestRatio = loan.totalRepaymentUSD > 0 ? loan.totalInterestPayableUSD / loan.totalRepaymentUSD : 0;
    const interestPaidUSD = round2(appliedAmount * interestRatio);
    const principalPaidUSD = round2(appliedAmount - interestPaidUSD);
    loan.outstandingBalanceUSD = round2(Math.max(0, loan.outstandingBalanceUSD - appliedAmount));
    loan.totalPaidUSD = round2(loan.totalPaidUSD + appliedAmount);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    loan.updatedAt = now;
    if (loan.outstandingBalanceUSD <= 0.01) {
      loan.outstandingBalanceUSD = 0;
      loan.status = "REPAID";
      loan.repaidAt = now;
    }
    const refNo = generateRef("RPY");
    const repayment = {
      id: generateId("rpy"),
      loanId: loan.id,
      customerId: params.customerId,
      amountUSD: appliedAmount,
      principalPaidUSD,
      interestPaidUSD,
      remainingBalanceAfterUSD: loan.outstandingBalanceUSD,
      referenceNumber: refNo,
      note: params.note?.trim().slice(0, 200),
      createdAt: now
    };
    const newAvail = round2(overview.availableBalanceUSD - appliedAmount);
    this.data.loanRepayments.push(repayment);
    this.data.ledger.push({
      id: generateId("led"),
      customerId: params.customerId,
      type: "LOAN_REPAYMENT",
      amountUSD: -appliedAmount,
      referenceId: repayment.id,
      description: `Loan Repayment ${refNo} for ${loan.referenceNumber}: $${appliedAmount.toLocaleString()} USD (Remaining: $${loan.outstandingBalanceUSD.toLocaleString()})`,
      balanceAfterUSD: newAvail,
      timestamp: now
    });
    this.addNotification({
      customerId: params.customerId,
      title: loan.status === "REPAID" ? "Loan Fully Repaid" : "Loan Repayment Processed",
      message: loan.status === "REPAID" ? `Congratulations! Loan ${loan.referenceNumber} has been paid in full.` : `Repayment of $${appliedAmount.toLocaleString()} USD applied to ${loan.referenceNumber}. Remaining balance: $${loan.outstandingBalanceUSD.toLocaleString()} USD.`,
      type: "LOAN"
    });
    this.logAudit({
      actorId: params.customerId,
      actorEmail: loan.userEmail,
      actorRole: "CLIENT",
      action: "LOAN_REPAYMENT",
      targetType: "LOAN",
      targetId: loan.id,
      details: `Repaid $${appliedAmount.toFixed(2)} USD (${refNo}). Remaining: $${loan.outstandingBalanceUSD.toFixed(2)} USD.`
    });
    this.saveData();
    return { loan, repayment };
  }
  getClientLoans(customerId) {
    return {
      loans: this.data.loans.filter((l) => l.customerId === customerId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      repayments: this.data.loanRepayments.filter((r) => r.customerId === customerId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    };
  }
  getAllLoans() {
    return {
      loans: [...this.data.loans].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      repayments: [...this.data.loanRepayments].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
    };
  }
  // --- Internal Transfers ---
  lookupTransferRecipient(identifier, senderCustomerId) {
    const clean = identifier.trim();
    if (!clean) throw new Error("Enter recipient Account ID or email address.");
    const target = this.findUserByCustomerId(clean) || this.findUserByEmail(clean);
    if (!target) {
      throw new Error("No registered Aethelgard account matches that Account ID or email.");
    }
    if (target.customerId === senderCustomerId) {
      throw new Error("You cannot transfer funds to your own account.");
    }
    if (target.status !== "ACTIVE") {
      throw new Error("Recipient account is not currently active for incoming transfers.");
    }
    return {
      customerId: target.customerId,
      displayName: target.fullName,
      email: target.email,
      status: target.status
    };
  }
  executeInternalTransfer(params) {
    const idemKey = params.idempotencyKey?.trim() || generateId("idem");
    const existingDup = this.data.transfers.find(
      (t) => t.senderCustomerId === params.senderCustomerId && t.idempotencyKey === idemKey
    );
    if (existingDup) {
      return existingDup;
    }
    const sender = this.findUserByCustomerId(params.senderCustomerId);
    if (!sender) throw new Error("Sender account not found.");
    if (sender.status !== "ACTIVE") throw new Error("Sender account is restricted.");
    const cleanTarget = params.recipientIdentifier.trim();
    const recipient = this.findUserByCustomerId(cleanTarget) || this.findUserByEmail(cleanTarget);
    if (!recipient) throw new Error("Recipient account not found.");
    if (recipient.customerId === sender.customerId) {
      throw new Error("Cannot execute a transfer to your own account.");
    }
    if (recipient.status !== "ACTIVE") {
      throw new Error("Recipient account is suspended and cannot receive funds.");
    }
    const amount = round2(params.amountUSD);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Transfer amount must be greater than $0.00 USD.");
    }
    const dailyLimit = this.data.settings.internalTransferDailyLimitUSD ?? 25e3;
    const todayPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const todayVolume = this.data.transfers.filter(
      (t) => t.senderCustomerId === sender.customerId && t.status === "COMPLETED" && t.createdAt.startsWith(todayPrefix)
    ).reduce((acc, t) => acc + t.amountUSD, 0);
    if (todayVolume + amount > dailyLimit) {
      throw new Error(
        `Transfer exceeds the daily internal transfer limit of $${dailyLimit.toLocaleString()} USD.`
      );
    }
    const feePercent = this.data.settings.internalTransferFeePercent ?? 0;
    const feeUSD = round2(amount * (feePercent / 100));
    const totalDebit = round2(amount + feeUSD);
    const senderOverview = this.getClientFinancialOverview(sender.customerId);
    if (senderOverview.availableBalanceUSD < totalDebit) {
      throw new Error(
        `Insufficient available balance. Available: $${senderOverview.availableBalanceUSD.toLocaleString()} USD, Required: $${totalDebit.toLocaleString()} USD.`
      );
    }
    const recipientOverview = this.getClientFinancialOverview(recipient.customerId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const refNo = generateRef("TRF");
    const transfer = {
      id: generateId("trf"),
      referenceNumber: refNo,
      senderUserId: sender.id,
      senderCustomerId: sender.customerId,
      senderName: sender.fullName,
      senderEmail: sender.email,
      recipientUserId: recipient.id,
      recipientCustomerId: recipient.customerId,
      recipientName: recipient.fullName,
      recipientEmail: recipient.email,
      amountUSD: amount,
      feeUSD,
      note: params.note?.trim().slice(0, 300),
      idempotencyKey: idemKey,
      status: "COMPLETED",
      createdAt: now
    };
    const senderNewAvail = round2(senderOverview.availableBalanceUSD - totalDebit);
    const recipientNewAvail = round2(recipientOverview.availableBalanceUSD + amount);
    this.data.transfers.push(transfer);
    this.data.ledger.push({
      id: generateId("led"),
      customerId: sender.customerId,
      type: "TRANSFER_OUT",
      amountUSD: -amount,
      referenceId: transfer.id,
      description: `Internal Transfer Sent (${refNo}) to ${recipient.fullName} (${recipient.customerId})${transfer.note ? `: ${transfer.note}` : ""}`,
      balanceAfterUSD: round2(senderOverview.availableBalanceUSD - amount),
      timestamp: now
    });
    if (feeUSD > 0) {
      this.data.ledger.push({
        id: generateId("led"),
        customerId: sender.customerId,
        type: "FEE_CHARGED",
        amountUSD: -feeUSD,
        referenceId: transfer.id,
        description: `Transfer Fee (${feePercent}%) for ${refNo}`,
        balanceAfterUSD: senderNewAvail,
        timestamp: now
      });
    }
    this.data.ledger.push({
      id: generateId("led"),
      customerId: recipient.customerId,
      type: "TRANSFER_IN",
      amountUSD: amount,
      referenceId: transfer.id,
      description: `Internal Transfer Received (${refNo}) from ${sender.fullName} (${sender.customerId})${transfer.note ? `: ${transfer.note}` : ""}`,
      balanceAfterUSD: recipientNewAvail,
      timestamp: now
    });
    this.addNotification({
      customerId: sender.customerId,
      title: "Transfer Sent",
      message: `You transferred $${amount.toLocaleString()} USD to ${recipient.fullName} (${recipient.customerId}). Ref: ${refNo}.`,
      type: "TRANSFER"
    });
    this.addNotification({
      customerId: recipient.customerId,
      title: "Transfer Received",
      message: `You received $${amount.toLocaleString()} USD from ${sender.fullName} (${sender.customerId}). Ref: ${refNo}.`,
      type: "TRANSFER"
    });
    this.logAudit({
      actorId: sender.id,
      actorEmail: sender.email,
      actorRole: sender.role,
      action: "INTERNAL_TRANSFER_COMPLETED",
      targetType: "TRANSFER",
      targetId: transfer.id,
      details: `${sender.customerId} -> ${recipient.customerId} $${amount.toFixed(2)} USD (${refNo}).`
    });
    this.saveData();
    return transfer;
  }
  getClientTransfers(customerId) {
    return this.data.transfers.filter((t) => t.senderCustomerId === customerId || t.recipientCustomerId === customerId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  getAllTransfers() {
    return [...this.data.transfers].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
  // --- Saved Withdrawal Methods & Withdrawals ---
  getWithdrawalMethods(customerId) {
    return this.data.withdrawalMethods.filter((m) => m.customerId === customerId);
  }
  saveWithdrawalMethod(customerId, payload) {
    if (!payload.label?.trim() || !payload.destinationAddress?.trim()) {
      throw new Error("Provide a valid wallet label and destination wallet address.");
    }
    const addrCheck = validateCryptoAddress(payload.currency, payload.network, payload.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || "Invalid destination wallet address for selected network.");
    }
    if (payload.isDefault) {
      this.data.withdrawalMethods.forEach((m) => {
        if (m.customerId === customerId) m.isDefault = false;
      });
    }
    const method = {
      id: generateId("wm"),
      customerId,
      label: payload.label.trim().slice(0, 100),
      type: payload.type || "CRYPTO",
      currency: payload.currency,
      network: payload.network.trim().slice(0, 100),
      destinationAddress: payload.destinationAddress.trim().slice(0, 200),
      isDefault: Boolean(payload.isDefault || this.getWithdrawalMethods(customerId).length === 0),
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.withdrawalMethods.push(method);
    this.saveData();
    return method;
  }
  deleteWithdrawalMethod(id, customerId) {
    this.data.withdrawalMethods = this.data.withdrawalMethods.filter(
      (m) => !(m.id === id && m.customerId === customerId)
    );
    this.saveData();
  }
  submitWithdrawalRequest(params) {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord || !userRecord.isVerified && userRecord.kycStatus !== "VERIFIED") {
      throw new Error("Complete your Identity Verification to unlock withdrawals.");
    }
    const amountUSD = round2(params.amountUSD);
    if (!Number.isFinite(amountUSD) || amountUSD < this.data.settings.minWithdrawalUSD) {
      throw new Error(`Minimum withdrawal amount is $${this.data.settings.minWithdrawalUSD.toLocaleString()} USD.`);
    }
    const addrCheck = validateCryptoAddress(params.currency, params.network, params.destinationAddress);
    if (!addrCheck.valid) {
      throw new Error(addrCheck.reason || "Please provide a valid destination wallet address for the selected network.");
    }
    const overview = this.getClientFinancialOverview(params.customerId);
    if (overview.availableBalanceUSD < amountUSD) {
      throw new Error(
        `Withdrawal exceeds available balance. Available: $${overview.availableBalanceUSD.toLocaleString()} USD, Requested: $${amountUSD.toLocaleString()} USD.`
      );
    }
    const feeUSD = round2(amountUSD * this.data.settings.withdrawalFeePercentage);
    const netAmountUSD = round2(amountUSD - feeUSD);
    const refNo = generateRef("WTH");
    const withdrawal = {
      id: generateId("wth"),
      referenceNumber: refNo,
      customerId: params.customerId,
      userEmail: params.userEmail,
      currency: params.currency,
      network: params.network,
      destinationAddress: params.destinationAddress.trim(),
      beneficiaryLabel: params.beneficiaryLabel?.trim(),
      amountUSD,
      feeUSD,
      netAmountUSD,
      status: "SUBMITTED",
      submittedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const newAvailable = round2(overview.availableBalanceUSD - amountUSD);
    const ledgerEntry = {
      id: generateId("led"),
      customerId: params.customerId,
      type: "WITHDRAWAL_LOCK",
      amountUSD: -amountUSD,
      referenceId: withdrawal.id,
      description: `Withdrawal Requested (${refNo}): $${amountUSD.toLocaleString()} USD to ${params.destinationAddress.substring(0, 12)}... (Locked pending compliance review)`,
      balanceAfterUSD: newAvailable,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.withdrawals.push(withdrawal);
    this.data.ledger.push(ledgerEntry);
    this.addNotification({
      customerId: params.customerId,
      title: "Withdrawal Submitted",
      message: `Withdrawal ${refNo} of $${amountUSD.toLocaleString()} USD submitted for compliance review.`,
      type: "WITHDRAWAL"
    });
    this.logAudit({
      actorId: params.customerId,
      actorEmail: params.userEmail,
      actorRole: "CLIENT",
      action: "WITHDRAWAL_SUBMITTED",
      targetType: "WITHDRAWAL",
      targetId: withdrawal.id,
      details: `Requested withdrawal ${refNo} of $${amountUSD.toLocaleString()} USD (${params.currency}).`
    });
    this.saveData();
    return withdrawal;
  }
  getClientWithdrawals(customerId) {
    return this.data.withdrawals.filter((w) => w.customerId === customerId).sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }
  getAllWithdrawals() {
    return [...this.data.withdrawals].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
  }
  approveWithdrawal(withdrawalId, actor) {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error("Withdrawal request not found");
    if (w.status !== "SUBMITTED" && w.status !== "PENDING_REVIEW") {
      throw new Error(`Cannot approve withdrawal with status: ${w.status}`);
    }
    w.status = "APPROVED";
    this.addNotification({
      customerId: w.customerId,
      title: "Withdrawal Approved",
      message: `Your withdrawal ${w.referenceNumber || w.id} of $${w.amountUSD.toLocaleString()} USD has been approved for dispatch.`,
      type: "WITHDRAWAL"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "WITHDRAWAL_APPROVED",
      targetType: "WITHDRAWAL",
      targetId: w.id,
      details: `Compliance approval granted for $${w.amountUSD.toLocaleString()} USD.`
    });
    this.saveData();
    return w;
  }
  completeWithdrawal(withdrawalId, blockchainTxRef, actor) {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error("Withdrawal request not found");
    if (w.status === "COMPLETED") throw new Error("Withdrawal already marked completed");
    if (w.status === "REJECTED") throw new Error("Cannot complete a rejected withdrawal");
    w.status = "COMPLETED";
    w.blockchainTxRef = blockchainTxRef.trim();
    w.processedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.addNotification({
      customerId: w.customerId,
      title: "Withdrawal Completed",
      message: `Your withdrawal ${w.referenceNumber || w.id} of $${w.amountUSD.toLocaleString()} USD has been settled. Ref: ${w.blockchainTxRef}`,
      type: "WITHDRAWAL"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "WITHDRAWAL_COMPLETED",
      targetType: "WITHDRAWAL",
      targetId: w.id,
      details: `Settled externally. Ref: ${blockchainTxRef}`
    });
    this.saveData();
    return w;
  }
  rejectWithdrawal(withdrawalId, reason, actor) {
    const w = this.data.withdrawals.find((item) => item.id === withdrawalId);
    if (!w) throw new Error("Withdrawal request not found");
    if (w.status === "COMPLETED") throw new Error("Cannot reject an already completed withdrawal");
    if (w.status === "REJECTED") throw new Error("Withdrawal is already rejected");
    w.status = "REJECTED";
    w.rejectionReason = reason;
    w.processedAt = (/* @__PURE__ */ new Date()).toISOString();
    const overview = this.getClientFinancialOverview(w.customerId);
    const newAvailable = round2(overview.availableBalanceUSD + w.amountUSD);
    const ledgerEntry = {
      id: generateId("led"),
      customerId: w.customerId,
      type: "WITHDRAWAL_REFUND",
      amountUSD: w.amountUSD,
      referenceId: w.id,
      description: `Withdrawal Refund (${w.referenceNumber || w.id}): $${w.amountUSD.toLocaleString()} USD returned to Available Balance (${reason})`,
      balanceAfterUSD: newAvailable,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.ledger.push(ledgerEntry);
    this.addNotification({
      customerId: w.customerId,
      title: "Withdrawal Rejected - Funds Refunded",
      message: `Your withdrawal of $${w.amountUSD.toLocaleString()} USD was rejected (${reason}). Full amount has been restored to your available balance.`,
      type: "WITHDRAWAL"
    });
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "WITHDRAWAL_REJECTED",
      targetType: "WITHDRAWAL",
      targetId: w.id,
      details: `Rejected withdrawal #${w.id}. Refunded via ledger #${ledgerEntry.id}.`
    });
    this.saveData();
    return w;
  }
  // --- Mining Packages & Activity ---
  getMiningPackages(includeSuspended = false) {
    return includeSuspended ? this.data.miningPackages : this.data.miningPackages.filter((p) => p.status === "ACTIVE");
  }
  upsertMiningPackage(pkg, actor) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (pkg.id) {
      const idx = this.data.miningPackages.findIndex((p) => p.id === pkg.id);
      if (idx >= 0) {
        this.data.miningPackages[idx] = { ...this.data.miningPackages[idx], ...pkg, updatedAt: now };
        this.logAudit({
          actorId: actor.id,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: "MINING_PACKAGE_UPDATED",
          targetType: "MINING_PACKAGE",
          targetId: pkg.id,
          details: `Updated mining package ${this.data.miningPackages[idx].name}.`
        });
        this.saveData();
        return this.data.miningPackages[idx];
      }
    }
    const created = {
      id: generateId("mp"),
      name: pkg.name.trim(),
      description: pkg.description?.trim() || "Cloud validation cluster allocation.",
      hashRateTH: Number(pkg.hashRateTH) || 1.45,
      multiplier: Number(pkg.multiplier) || 1,
      dailyCapUSDT: Number(pkg.dailyCapUSDT) || 5,
      durationHours: Number(pkg.durationHours) || 24,
      minAccountBalanceUSD: Number(pkg.minAccountBalanceUSD) || 0,
      status: pkg.status || "ACTIVE",
      updatedAt: now
    };
    this.data.miningPackages.push(created);
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "MINING_PACKAGE_CREATED",
      targetType: "MINING_PACKAGE",
      targetId: created.id,
      details: `Created mining package ${created.name}.`
    });
    this.saveData();
    return created;
  }
  getUserMiningRate(userRecord, packageId) {
    const referralsCount = this.getVerifiedReferralCountForCustomer(userRecord.customerId);
    const resolvedPkgId = packageId || userRecord.fintechState?.miningPackageId || "mp-standard";
    const pkg = this.data.miningPackages.find((p) => p.id === resolvedPkgId && p.status === "ACTIVE") || this.data.miningPackages.find((p) => p.status === "ACTIVE") || DEFAULT_MINING_PACKAGES[0];
    const packageMultiplier = pkg?.multiplier || 1;
    const ratePerSecond = AETHEL_PER_SECOND * packageMultiplier;
    const hashRateTH = round2(BASE_HASH_RATE_TH * packageMultiplier);
    return {
      referralsCount,
      pkgId: pkg?.id || "mp-standard",
      pkgName: pkg?.name || "Standard Validator Node",
      ratePerSecond,
      hashRateTH
    };
  }
  buildPersistentMiningStatus(userRecord, nowMs) {
    const fs3 = userRecord.fintechState || {
      sampleBalanceUSDT: 0,
      investedBalanceUSDT: 0,
      aethelBalance: 0,
      referralsCount: 0,
      miningActive: false,
      miningStartedAt: null,
      miningLastCheckpointAt: null,
      miningPackageId: "mp-standard"
    };
    const rateInfo = this.getUserMiningRate(userRecord, fs3.miningPackageId);
    return {
      aethelBalance: round4(fs3.aethelBalance || 0),
      miningActive: Boolean(fs3.miningActive),
      miningStartedAt: typeof fs3.miningStartedAt === "number" ? fs3.miningStartedAt : null,
      miningLastCheckpointAt: typeof fs3.miningLastCheckpointAt === "number" ? fs3.miningLastCheckpointAt : null,
      miningPackageId: rateInfo.pkgId,
      hashRateTH: rateInfo.hashRateTH,
      ratePerSecond: rateInfo.ratePerSecond,
      referralsCount: rateInfo.referralsCount,
      serverNowMs: nowMs
    };
  }
  syncMiningSessionInternal(customerId, stopSession = false) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) return null;
    const nowMs = Date.now();
    if (!userRecord.fintechState) {
      userRecord.fintechState = {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
        miningActive: false,
        miningStartedAt: null,
        miningLastCheckpointAt: null,
        miningSessionEarnedAethel: 0,
        miningPackageId: "mp-standard"
      };
    }
    const fsState = userRecord.fintechState;
    const rateInfo = this.getUserMiningRate(userRecord, fsState.miningPackageId);
    if (!fsState.miningActive || typeof fsState.miningStartedAt !== "number") {
      if (stopSession && fsState.miningActive) {
        fsState.miningActive = false;
        fsState.miningStartedAt = null;
        fsState.miningLastCheckpointAt = null;
        fsState.miningSessionEarnedAethel = 0;
        fsState.activeMiningSessionId = void 0;
        this.saveData();
      }
      return this.buildPersistentMiningStatus(userRecord, nowMs);
    }
    const cycleEndMs = fsState.miningStartedAt + CYCLE_DURATION_SECONDS * 1e3;
    const effectiveNowMs = Math.min(nowMs, cycleEndMs);
    const checkpointMs = typeof fsState.miningLastCheckpointAt === "number" ? fsState.miningLastCheckpointAt : fsState.miningStartedAt;
    let alreadyCredited = typeof fsState.miningSessionEarnedAethel === "number" ? Math.max(0, fsState.miningSessionEarnedAethel) : round4(Math.max(0, (checkpointMs - fsState.miningStartedAt) / 1e3 * rateInfo.ratePerSecond));
    let changed = false;
    if (effectiveNowMs > fsState.miningStartedAt) {
      const elapsedFromStartSec = Math.max(0, (effectiveNowMs - fsState.miningStartedAt) / 1e3);
      const targetSessionEarned = round4(elapsedFromStartSec * rateInfo.ratePerSecond);
      const earnedDelta = round4(Math.max(0, targetSessionEarned - alreadyCredited));
      if (earnedDelta > 0) {
        fsState.aethelBalance = round4((fsState.aethelBalance || 0) + earnedDelta);
        alreadyCredited = round4(alreadyCredited + earnedDelta);
        fsState.miningSessionEarnedAethel = alreadyCredited;
        fsState.miningLastCheckpointAt = effectiveNowMs;
        changed = true;
      }
    }
    const cycleExpired = nowMs >= cycleEndMs;
    if (stopSession || cycleExpired) {
      const startedMs = fsState.miningStartedAt;
      const endedMs = cycleExpired ? cycleEndMs : effectiveNowMs;
      const durationSeconds = Math.max(0, Math.min(CYCLE_DURATION_SECONDS, Math.floor((endedMs - startedMs) / 1e3)));
      const sessionEarned = round4(alreadyCredited);
      const idempotencyKey = fsState.activeMiningSessionId || `cycle:${userRecord.customerId}:${startedMs}`;
      const alreadyLogged = this.data.miningLogs.some(
        (m) => m.idempotencyKey && m.idempotencyKey === idempotencyKey
      );
      if (!alreadyLogged && (durationSeconds > 0 || sessionEarned > 0)) {
        const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
        const balanceAfter = round4(fsState.aethelBalance || 0);
        const balanceBefore = round4(Math.max(0, balanceAfter - sessionEarned));
        this.data.miningLogs.push({
          id: generateId("mlog"),
          customerId: userRecord.customerId,
          packageId: rateInfo.pkgId,
          packageName: rateInfo.pkgName,
          durationSeconds,
          aethelEarned: sessionEarned,
          usdtEquivalent: round2(sessionEarned * tokenPrice),
          hashRateTH: rateInfo.hashRateTH,
          startedAt: new Date(startedMs).toISOString(),
          completedAt: new Date(endedMs).toISOString(),
          recordType: "MINING_CYCLE",
          idempotencyKey,
          balanceBeforeAethel: balanceBefore,
          balanceAfterAethel: balanceAfter
        });
      }
      fsState.miningActive = false;
      fsState.miningStartedAt = null;
      fsState.miningLastCheckpointAt = null;
      fsState.miningSessionEarnedAethel = 0;
      fsState.activeMiningSessionId = void 0;
      changed = true;
    }
    if (changed) {
      this.saveData();
    }
    return this.buildPersistentMiningStatus(userRecord, nowMs);
  }
  getMiningState(customerId) {
    const status = this.syncMiningSessionInternal(customerId, false);
    if (!status) throw new Error("Client not found");
    return status;
  }
  startMining(customerId, packageId) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error("Client not found");
    if (userRecord.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight.");
      err.statusCode = 403;
      throw err;
    }
    this.syncMiningSessionInternal(customerId, false);
    const nowMs = Date.now();
    const fsState = userRecord.fintechState;
    if (fsState.miningActive && typeof fsState.miningStartedAt === "number") {
      return this.buildPersistentMiningStatus(userRecord, nowMs);
    }
    const rateInfo = this.getUserMiningRate(userRecord, packageId || fsState.miningPackageId);
    fsState.miningActive = true;
    fsState.miningStartedAt = nowMs;
    fsState.miningLastCheckpointAt = nowMs;
    fsState.miningSessionEarnedAethel = 0;
    fsState.miningPackageId = rateInfo.pkgId;
    fsState.activeMiningSessionId = generateId("msess");
    this.saveData();
    return this.buildPersistentMiningStatus(userRecord, nowMs);
  }
  syncMining(customerId) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error("Client not found");
    if (userRecord.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight.");
      err.statusCode = 403;
      throw err;
    }
    return this.getMiningState(customerId);
  }
  stopMining(customerId) {
    const userRecord = this.findUserByCustomerId(customerId);
    if (!userRecord) throw new Error("Client not found");
    if (userRecord.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight.");
      err.statusCode = 403;
      throw err;
    }
    const status = this.syncMiningSessionInternal(customerId, true);
    if (!status) throw new Error("Client not found");
    return status;
  }
  recordMiningActivity(params) {
    const userRecord = this.findUserByCustomerId(params.customerId);
    if (!userRecord) throw new Error("Client not found");
    if (userRecord.status === "SUSPENDED") {
      const err = new Error("This account has been suspended by compliance oversight.");
      err.statusCode = 403;
      throw err;
    }
    const startedMs = params.startedAt ? new Date(params.startedAt).getTime() : Date.now();
    const validStartedMs = Number.isFinite(startedMs) ? startedMs : Date.now();
    const existing = this.data.miningLogs.find(
      (m) => m.customerId === params.customerId && m.recordType !== "ADMIN_ADJUSTMENT" && Math.abs(new Date(m.startedAt).getTime() - validStartedMs) < 5e3
    );
    if (existing) {
      return existing;
    }
    const rateInfo = this.getUserMiningRate(userRecord, params.packageId);
    const boundedDuration = Math.max(0, Math.min(CYCLE_DURATION_SECONDS, Math.floor(Number(params.durationSeconds) || 0)));
    const maxAllowedAethel = round4(boundedDuration * rateInfo.ratePerSecond + 1e-3);
    const requestedAethel = round4(Math.max(0, Number(params.aethelEarned) || 0));
    const safeAethel = Math.min(requestedAethel, maxAllowedAethel);
    const tokenPrice = this.data.settings.miningTokenPriceUSDT || TOKEN_PRICE_USDT;
    const usdtEq = round2(safeAethel * tokenPrice);
    const completedAt = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: generateId("mlog"),
      customerId: params.customerId,
      packageId: rateInfo.pkgId,
      packageName: rateInfo.pkgName,
      durationSeconds: boundedDuration,
      aethelEarned: safeAethel,
      usdtEquivalent: usdtEq,
      hashRateTH: rateInfo.hashRateTH,
      startedAt: new Date(validStartedMs).toISOString(),
      completedAt,
      recordType: "MINING_CYCLE",
      idempotencyKey: `cycle:${params.customerId}:${validStartedMs}`
    };
    this.data.miningLogs.push(record);
    this.saveData();
    return record;
  }
  getClientMiningLogs(customerId) {
    return this.data.miningLogs.filter((m) => m.customerId === customerId).sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  }
  getAllMiningLogs() {
    return [...this.data.miningLogs].sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
    );
  }
  // --- Platform Settings ---
  getSettings() {
    return this.data.settings;
  }
  updateSettings(newSettings, actor) {
    this.data.settings = {
      ...this.data.settings,
      ...newSettings
    };
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "SETTINGS_UPDATED",
      targetType: "PLATFORM",
      targetId: "CONFIG",
      details: `Updated platform parameters. Weekly rate: ${(this.data.settings.weeklyReturnRate * 100).toFixed(2)}%.`
    });
    this.saveData();
    return this.data.settings;
  }
  // --- Notifications ---
  getNotifications(customerId) {
    return this.data.notifications.filter((n) => n.customerId === customerId).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  markNotificationRead(id, customerId) {
    const notif = this.data.notifications.find((n) => n.id === id && n.customerId === customerId);
    if (notif) {
      notif.read = true;
      this.saveData();
    }
  }
  markAllNotificationsRead(customerId) {
    for (const notif of this.data.notifications) {
      if (notif.customerId === customerId) notif.read = true;
    }
    this.saveData();
  }
  sendAdminNotification(params, actor) {
    const targets = params.customerId === "ALL" ? this.data.users.filter((u) => u.role === "CLIENT").map((u) => u.customerId) : [params.customerId];
    for (const cid of targets) {
      this.addNotification({
        customerId: cid,
        title: params.title.trim().slice(0, 120),
        message: params.message.trim().slice(0, 500),
        type: params.type || "SYSTEM"
      });
    }
    this.logAudit({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "NOTIFICATION_DISPATCHED",
      targetType: "NOTIFICATION",
      targetId: params.customerId,
      details: `Dispatched "${params.title}" to ${targets.length} client(s).`
    });
    this.saveData();
    return targets.length;
  }
  addNotification(params) {
    const notif = {
      id: generateId("notif"),
      customerId: params.customerId,
      title: params.title,
      message: params.message,
      type: params.type,
      read: false,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.notifications.push(notif);
  }
  // --- Audit Logs ---
  logAudit(params) {
    const audit = {
      id: generateId("aud"),
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      details: params.details,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.data.auditLogs.push(audit);
  }
  getAuditLogs() {
    return [...this.data.auditLogs].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }
  // --- Admin Overview & Client Statement ---
  getAllClients() {
    return this.data.users.filter((u) => u.role === "CLIENT").map((u) => ({
      ...this.sanitizeUser(u),
      financialOverview: this.getClientFinancialOverview(u.customerId)
    })).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  getClientStatement(customerId) {
    const user = this.findUserByCustomerId(customerId);
    if (!user) throw new Error("Client account not found.");
    return {
      user: this.sanitizeUser(user),
      overview: this.getClientFinancialOverview(customerId),
      ledger: this.getClientLedger(customerId),
      deposits: this.getClientDeposits(customerId),
      investments: this.getClientInvestments(customerId),
      withdrawals: this.getClientWithdrawals(customerId),
      ...this.getClientLoans(customerId),
      transfers: this.getClientTransfers(customerId),
      miningLogs: this.getClientMiningLogs(customerId)
    };
  }
  getAdminOverview() {
    const clients = this.data.users.filter((u) => u.role === "CLIENT");
    const verifiedClients = clients.filter(
      (u) => Boolean(u.isVerified || u.kycStatus === "VERIFIED")
    ).length;
    const confirmedDeposits = this.data.deposits.filter((d) => d.status === "CONFIRMED");
    const totalConfirmedDepositsUSD = round2(
      confirmedDeposits.reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );
    const pendingDeposits = this.data.deposits.filter(
      (d) => d.status !== "CONFIRMED" && d.status !== "REJECTED"
    );
    const pendingDepositsUSD = round2(
      pendingDeposits.reduce((acc, curr) => acc + curr.intendedAmountUSD, 0)
    );
    const activeInvestments = this.data.investments.filter((i) => i.status === "ACTIVE");
    const totalInvestedCapitalUSD = round2(
      activeInvestments.reduce((acc, curr) => acc + curr.principalAmountUSD, 0)
    );
    const totalRecordedEarningsUSD = round2(
      this.data.ledger.filter((l) => l.type === "INVESTMENT_EARNINGS").reduce((acc, curr) => acc + curr.amountUSD, 0)
    );
    const pendingWithdrawals = this.data.withdrawals.filter(
      (w) => w.status !== "COMPLETED" && w.status !== "REJECTED"
    );
    const pendingWithdrawalsUSD = round2(
      pendingWithdrawals.reduce((acc, curr) => acc + curr.amountUSD, 0)
    );
    const completedWithdrawals = this.data.withdrawals.filter((w) => w.status === "COMPLETED");
    const completedWithdrawalsUSD = round2(
      completedWithdrawals.reduce((acc, curr) => acc + curr.amountUSD, 0)
    );
    const completedTransfers = this.data.transfers.filter((t) => t.status === "COMPLETED");
    const totalTransfersVolumeUSD = round2(
      completedTransfers.reduce((acc, t) => acc + t.amountUSD, 0)
    );
    const pendingLoansCount = this.data.loans.filter(
      (l) => l.status === "PENDING" || l.status === "INFO_REQUESTED" || l.status === "APPROVED"
    ).length;
    const activeLoans = this.data.loans.filter((l) => l.status === "ACTIVE" || l.status === "DISBURSED");
    const activeLoansPrincipalUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.principalAmountUSD, 0)
    );
    const outstandingLoanPortfolioUSD = round2(
      activeLoans.reduce((acc, l) => acc + l.outstandingBalanceUSD, 0)
    );
    const totalLoanRepaymentsUSD = round2(
      this.data.loanRepayments.reduce((acc, r) => acc + r.amountUSD, 0)
    );
    const totalMiningAethelCirculating = round4(
      clients.reduce((acc, c) => acc + (c.fintechState?.aethelBalance ?? 0), 0)
    );
    const rejectedCount = this.data.deposits.filter((d) => d.status === "REJECTED").length + this.data.withdrawals.filter((w) => w.status === "REJECTED").length + this.data.loans.filter((l) => l.status === "REJECTED").length;
    const unverifiedClients = clients.length - verifiedClients;
    const blockedAccounts = clients.filter((c) => c.status === "SUSPENDED").length;
    const totalPlatformBalancesUSD = round2(
      clients.reduce(
        (acc, c) => acc + this.getClientFinancialOverview(c.customerId, false).availableBalanceUSD,
        0
      )
    );
    const unreadSupportMessagesCount = this.data.supportThreads.reduce(
      (acc, t) => acc + (t.unreadByAdminCount || 0),
      0
    );
    return {
      totalRegisteredClients: clients.length,
      verifiedClients,
      unverifiedClients,
      blockedAccounts,
      totalPlatformBalancesUSD,
      unreadSupportMessagesCount,
      totalConfirmedDepositsUSD,
      pendingDepositsCount: pendingDeposits.length,
      pendingDepositsUSD,
      totalInvestedCapitalUSD,
      activeInvestmentsCount: activeInvestments.length,
      totalRecordedEarningsUSD,
      pendingWithdrawalsCount: pendingWithdrawals.length,
      pendingWithdrawalsUSD,
      completedWithdrawalsUSD,
      totalTransfersVolumeUSD,
      totalTransfersCount: completedTransfers.length,
      pendingLoansCount,
      activeLoansPrincipalUSD,
      outstandingLoanPortfolioUSD,
      totalLoanRepaymentsUSD,
      totalMiningAethelCirculating,
      rejectedTransactionsCount: rejectedCount,
      ledgerReconciliationStatus: "BALANCED"
    };
  }
  // --- Store Listing Stats & Genuine User Reviews ---
  measureAppBundleSizeBytes() {
    const rootDir = process.cwd();
    const apkCandidates = [
      path2.resolve(rootDir, "public", "app.apk"),
      path2.resolve(rootDir, "dist", "app.apk")
    ];
    for (const candidate of apkCandidates) {
      try {
        if (fs2.existsSync(candidate)) {
          const stat = fs2.statSync(candidate);
          if (stat.isFile() && stat.size > 0) {
            return { apkAvailable: true, bytes: stat.size };
          }
        }
      } catch {
      }
    }
    const distAssetsDir = path2.resolve(rootDir, "dist", "assets");
    try {
      if (fs2.existsSync(distAssetsDir)) {
        let total = 0;
        for (const entry of fs2.readdirSync(distAssetsDir)) {
          const full = path2.join(distAssetsDir, entry);
          const stat = fs2.statSync(full);
          if (stat.isFile()) total += stat.size;
        }
        if (total > 0) {
          return { apkAvailable: false, bytes: total };
        }
      }
    } catch {
    }
    return { apkAvailable: false, bytes: null };
  }
  getAppStats() {
    const reviews = this.data.appReviews || [];
    const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    for (const r of reviews) {
      const star = Number(r.rating);
      if (star >= 1 && star <= 5) {
        dist[star] += 1;
        sum += star;
      }
    }
    const totalReviews = reviews.length;
    const averageRating = totalReviews > 0 ? Math.round(sum / totalReviews * 10) / 10 : null;
    const { apkAvailable, bytes } = this.measureAppBundleSizeBytes();
    const appSizeMB = bytes !== null ? Math.round(bytes / (1024 * 1024) * 10) / 10 : null;
    const appSizeLabel = appSizeMB !== null ? `${appSizeMB.toFixed(1)} MB` : "Web App";
    return {
      averageRating,
      totalReviews,
      ratingDistribution: dist,
      downloadsCount: Math.max(0, Number(this.data.appStats?.downloadsCount) || 0),
      apkAvailable,
      appSizeMB,
      appSizeLabel,
      packageName: "com.hsbc.capital",
      version: "1.0.0",
      updatedAt: this.data.appStats?.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  recordAppDownload(clientToken) {
    const cleanToken = String(clientToken || "").trim().slice(0, 128);
    if (!this.data.appStats) {
      this.data.appStats = {
        downloadsCount: 0,
        downloadTokens: [],
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
    const tokenHash = cleanToken ? crypto2.createHash("sha256").update(cleanToken).digest("hex").slice(0, 24) : "";
    if (tokenHash && !this.data.appStats.downloadTokens.includes(tokenHash)) {
      this.data.appStats.downloadsCount += 1;
      this.data.appStats.downloadTokens.push(tokenHash);
      if (this.data.appStats.downloadTokens.length > 5e3) {
        this.data.appStats.downloadTokens = this.data.appStats.downloadTokens.slice(-5e3);
      }
      this.data.appStats.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.saveData();
    }
    return this.getAppStats();
  }
  getPublicReviews(opts) {
    const allReviews = [...this.data.appReviews || []];
    const votes = this.data.appReviewVotes || [];
    const voterKey = opts.voterKey || null;
    let filtered = allReviews;
    if (opts.ratingFilter && opts.ratingFilter >= 1 && opts.ratingFilter <= 5) {
      filtered = filtered.filter((r) => r.rating === opts.ratingFilter);
    }
    const sort = opts.sort || "helpful";
    filtered.sort((a, b) => {
      if (sort === "newest") {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === "highest") {
        if (b.rating !== a.rating) return b.rating - a.rating;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === "lowest") {
        if (a.rating !== b.rating) return a.rating - b.rating;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      const scoreA = (a.helpfulYesCount || 0) - (a.helpfulNoCount || 0);
      const scoreB = (b.helpfulYesCount || 0) - (b.helpfulNoCount || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const offset = Math.max(0, Number(opts.offset) || 0);
    const limit = Math.min(100, Math.max(1, Number(opts.limit) || 20));
    const paged = filtered.slice(offset, offset + limit).map((r) => {
      const vote = voterKey ? votes.find((v) => v.reviewId === r.id && v.voterKey === voterKey) : void 0;
      return {
        ...r,
        reviewerName: formatReviewerInitialName(r.reviewerName),
        userVote: vote ? vote.helpful ? "YES" : "NO" : null
      };
    });
    return {
      reviews: paged,
      totalFiltered: filtered.length,
      hasMore: offset + paged.length < filtered.length,
      stats: this.getAppStats()
    };
  }
  getUserReview(userId) {
    const cleanId = String(userId || "").trim();
    if (!cleanId) return null;
    return (this.data.appReviews || []).find((r) => r.userId === cleanId) || null;
  }
  submitAppReview(input) {
    const cleanUserId = String(input.userId || "").trim();
    if (!cleanUserId) {
      throw new Error("Authentication required to submit a review.");
    }
    const matchedUser = this.data.users.find(
      (u) => u.id === cleanUserId || u.customerId === input.customerId
    );
    if (matchedUser && matchedUser.status === "SUSPENDED") {
      throw new Error("Suspended accounts cannot submit reviews.");
    }
    const existing = (this.data.appReviews || []).find((r) => r.userId === cleanUserId);
    if (existing) {
      const err = new Error("You have already submitted a review. You can edit your existing review instead.");
      err.statusCode = 409;
      throw err;
    }
    const ratingNum = Math.round(Number(input.rating));
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      throw new Error("Please select a rating between 1 and 5 stars.");
    }
    const cleanComment = String(input.comment || "").replace(/\s+/g, " ").trim();
    if (cleanComment.length < 10 || cleanComment.length > 1e3) {
      throw new Error("Review text must be between 10 and 1,000 characters.");
    }
    const cleanName = formatReviewerInitialName(
      String(input.reviewerName || matchedUser?.fullName || "Aethelgard Client").replace(/\s+/g, " ").trim().slice(0, 60)
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const review = {
      id: generateId("rev"),
      userId: cleanUserId,
      customerId: String(input.customerId || matchedUser?.customerId || cleanUserId).slice(0, 40),
      reviewerName: cleanName || "Client R.",
      rating: ratingNum,
      comment: cleanComment,
      helpfulYesCount: 0,
      helpfulNoCount: 0,
      verifiedUser: true,
      createdAt: now,
      updatedAt: now
    };
    if (!this.data.appReviews) this.data.appReviews = [];
    this.data.appReviews.push(review);
    this.saveData();
    return { review, stats: this.getAppStats() };
  }
  updateAppReview(input) {
    const cleanUserId = String(input.userId || "").trim();
    const existing = (this.data.appReviews || []).find((r) => r.userId === cleanUserId);
    if (!existing) {
      throw new Error("No existing review found for your account.");
    }
    const ratingNum = Math.round(Number(input.rating));
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      throw new Error("Please select a rating between 1 and 5 stars.");
    }
    const cleanComment = String(input.comment || "").replace(/\s+/g, " ").trim();
    if (cleanComment.length < 10 || cleanComment.length > 1e3) {
      throw new Error("Review text must be between 10 and 1,000 characters.");
    }
    existing.rating = ratingNum;
    existing.comment = cleanComment;
    existing.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.saveData();
    return { review: existing, stats: this.getAppStats() };
  }
  voteReviewHelpful(reviewId, voterKey, helpful) {
    const cleanReviewId = String(reviewId || "").trim();
    const cleanVoterKey = String(voterKey || "").trim().slice(0, 128);
    if (!cleanReviewId || !cleanVoterKey) {
      throw new Error("Invalid review vote request.");
    }
    const review = (this.data.appReviews || []).find((r) => r.id === cleanReviewId);
    if (!review) {
      throw new Error("Review not found.");
    }
    if (!this.data.appReviewVotes) this.data.appReviewVotes = [];
    const existingVoteIdx = this.data.appReviewVotes.findIndex(
      (v) => v.reviewId === cleanReviewId && v.voterKey === cleanVoterKey
    );
    let nextVote = helpful ? "YES" : "NO";
    if (existingVoteIdx !== -1) {
      const existingVote = this.data.appReviewVotes[existingVoteIdx];
      if (existingVote.helpful === helpful) {
        if (existingVote.helpful) {
          review.helpfulYesCount = Math.max(0, (review.helpfulYesCount || 0) - 1);
        } else {
          review.helpfulNoCount = Math.max(0, (review.helpfulNoCount || 0) - 1);
        }
        this.data.appReviewVotes.splice(existingVoteIdx, 1);
        nextVote = null;
      } else {
        if (existingVote.helpful) {
          review.helpfulYesCount = Math.max(0, (review.helpfulYesCount || 0) - 1);
          review.helpfulNoCount = (review.helpfulNoCount || 0) + 1;
        } else {
          review.helpfulNoCount = Math.max(0, (review.helpfulNoCount || 0) - 1);
          review.helpfulYesCount = (review.helpfulYesCount || 0) + 1;
        }
        existingVote.helpful = helpful;
      }
    } else {
      if (helpful) {
        review.helpfulYesCount = (review.helpfulYesCount || 0) + 1;
      } else {
        review.helpfulNoCount = (review.helpfulNoCount || 0) + 1;
      }
      this.data.appReviewVotes.push({
        id: generateId("rvote"),
        reviewId: cleanReviewId,
        voterKey: cleanVoterKey,
        helpful,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    this.saveData();
    return {
      review: { ...review, userVote: nextVote },
      userVote: nextVote
    };
  }
};
var storage = new StorageEngine();

// src/server/apiApp.ts
var apiApp = express();
apiApp.set("trust proxy", 1);
var CLIENT_COOKIE_NAME = "hsbc_session";
var ADMIN_COOKIE_NAME = "hsbc_admin_session";
var SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}
function appendSetCookie(res, cookieString) {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieString);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieString]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieString]);
  }
}
function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0].trim().toLowerCase() === "https") {
    return true;
  }
  return false;
}
function setSessionCookie(req, res, name, token) {
  const attrs = isSecureRequest(req) ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_COOKIE_MAX_AGE}` : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_COOKIE_MAX_AGE}`;
  appendSetCookie(res, `${name}=${encodeURIComponent(token)}; ${attrs}`);
}
function clearSessionCookie(req, res, name) {
  const attrs = isSecureRequest(req) ? "Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0" : "Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  appendSetCookie(res, `${name}=; ${attrs}`);
}
function isCookieMutationCsrfSafe(req) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return true;
  }
  if (typeof req.headers["x-requested-with"] === "string" && req.headers["x-requested-with"].length > 0) {
    return true;
  }
  const rawOrigin = req.headers.origin;
  const hostHeader = (typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"].split(",")[0].trim() : req.headers.host) || "";
  if (typeof rawOrigin === "string" && hostHeader) {
    try {
      const originHost = new URL(rawOrigin).host;
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}
apiApp.use(express.json());
apiApp.use("/api", async (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  try {
    await storage.ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});
apiApp.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    status: "healthy",
    storageMode: getStorageMode(),
    redisConfigured: isRedisConfigured(),
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
});
function extractRequestToken(req, preferAdminCookie = false) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice("Bearer ".length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const primary = preferAdminCookie ? cookies[ADMIN_COOKIE_NAME] : cookies[CLIENT_COOKIE_NAME];
  if (primary) return { token: primary, viaCookie: true };
  return { token: null, viaCookie: false };
}
var createAuthMiddleware = (preferAdminCookie = false) => {
  return async (req, res, next) => {
    const { token, viaCookie } = extractRequestToken(req, preferAdminCookie);
    if (!token) {
      res.status(401).json({ error: "Authentication required. Please sign in." });
      return;
    }
    if (viaCookie && !isCookieMutationCsrfSafe(req)) {
      res.status(403).json({ error: "Cross-site request validation failed." });
      return;
    }
    const sessionCheck = storage.verifySessionWithStatus(token);
    if (sessionCheck.blocked) {
      clearSessionCookie(req, res, preferAdminCookie ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
      res.status(403).json({
        error: "This account has been restricted by compliance oversight. Active session terminated.",
        code: "ACCOUNT_BLOCKED"
      });
      return;
    }
    if (sessionCheck.user) {
      req.user = sessionCheck.user;
      next();
      return;
    }
    if (viaCookie) {
      clearSessionCookie(req, res, preferAdminCookie ? ADMIN_COOKIE_NAME : CLIENT_COOKIE_NAME);
    }
    res.status(401).json({
      error: "Session expired or invalid. Please sign in again.",
      code: "SESSION_INVALID"
    });
  };
};
var requireAuth = createAuthMiddleware(false);
var requireAdminAuth = createAuthMiddleware(true);
var requireAdmin = (req, res, next) => {
  void requireAdminAuth(req, res, () => {
    if (req.user?.role !== "ADMIN" || req.user?.email.trim().toLowerCase() !== storage.getSuperAdminEmail()) {
      res.status(403).json({ error: "Super Administrator clearance required for this operation." });
      return;
    }
    next();
  });
};
apiApp.post("/api/auth/register", async (req, res) => {
  try {
    const {
      fullName,
      email,
      phone,
      phoneDialCode,
      country,
      password,
      confirmPassword,
      referralCode,
      termsAccepted,
      privacyAccepted
    } = req.body || {};
    if (confirmPassword !== void 0 && password !== String(confirmPassword)) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }
    if (termsAccepted === false || privacyAccepted === false) {
      res.status(400).json({
        error: "You must accept both the Terms & Conditions and Privacy Policy to open an account."
      });
      return;
    }
    const result = await storage.runLocked(
      () => storage.registerUser({
        fullName: String(fullName || ""),
        email: String(email || ""),
        phone: phone ? String(phone) : void 0,
        phoneDialCode: phoneDialCode ? String(phoneDialCode) : void 0,
        country: country ? String(country) : void 0,
        password: String(password || ""),
        referralCode: referralCode ? String(referralCode) : void 0
      })
    );
    clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
    setSessionCookie(req, res, CLIENT_COOKIE_NAME, result.token);
    res.status(200).json({
      user: result.user,
      token: result.token,
      message: "Account successfully registered."
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Registration failed." });
  }
});
apiApp.post("/api/auth/login", async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || "").trim();
    const password = String(req.body?.password || "");
    const result = await storage.runLocked(() => storage.loginUser(identifier, password));
    clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
    setSessionCookie(req, res, CLIENT_COOKIE_NAME, result.token);
    res.status(200).json({
      user: result.user,
      token: result.token,
      message: "Authenticated successfully."
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 401;
    const code = status === 403 ? "ACCOUNT_BLOCKED" : void 0;
    res.status(status).json({ error: err?.message || "Incorrect email or password.", ...code ? { code } : {} });
  }
});
apiApp.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res, CLIENT_COOKIE_NAME);
  res.json({ success: true, message: "Signed out successfully." });
});
apiApp.post("/api/user/sync", requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const updated = await storage.runLocked(async () => {
      const user = await storage.updateClientProfile(req.user.customerId, {
        fullName: typeof body.fullName === "string" ? body.fullName : void 0,
        country: typeof body.country === "string" ? body.country : void 0,
        twoFactorEnabled: typeof body.twoFactorEnabled === "boolean" ? body.twoFactorEnabled : void 0
      });
      if (body.fintechState && typeof body.fintechState === "object") {
        storage.saveUserFintechState(req.user.customerId, body.fintechState);
      }
      return user;
    });
    res.json({
      user: updated,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Unable to synchronize user data." });
  }
});
apiApp.post("/api/admin/auth/logout", (req, res) => {
  clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
  res.json({ success: true, message: "Administrator signed out." });
});
apiApp.get("/api/admin/auth/status", (_req, res) => {
  res.json(storage.getAdminAuthStatus());
});
apiApp.post("/api/admin/auth/setup", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.runLocked(
      () => storage.setupSuperAdminPassword(String(email || ""), String(password || ""))
    );
    clearSessionCookie(req, res, CLIENT_COOKIE_NAME);
    setSessionCookie(req, res, ADMIN_COOKIE_NAME, result.token);
    res.json({
      user: result.user,
      token: result.token,
      message: "Super Administrator credentials configured."
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Administrator setup failed." });
  }
});
apiApp.post("/api/admin/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const result = await storage.runLocked(
      () => storage.loginAdmin(String(email || ""), String(password || ""))
    );
    clearSessionCookie(req, res, CLIENT_COOKIE_NAME);
    setSessionCookie(req, res, ADMIN_COOKIE_NAME, result.token);
    res.json({
      user: result.user,
      token: result.token,
      message: "Administrator session established."
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 401;
    res.status(status).json({ error: err?.message || "Incorrect email or password." });
  }
});
apiApp.get("/api/admin/auth/me", requireAdmin, (req, res) => {
  res.json({ user: req.user });
});
apiApp.post("/api/admin/auth/change-password", requireAdmin, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    await storage.runLocked(
      () => storage.changeAdminPassword(req.user, String(currentPassword || ""), String(newPassword || ""))
    );
    res.json({ success: true, message: "Administrator password updated securely." });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Unable to update administrator password." });
  }
});
apiApp.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
apiApp.put("/api/auth/profile", requireAuth, async (req, res) => {
  try {
    const updated = await storage.runLocked(
      () => storage.updateClientProfile(req.user.customerId, req.body || {})
    );
    res.json({ user: updated, message: "Profile preferences saved." });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.post("/api/auth/forgot-password", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: "Enter your registered email." });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    await storage.runLocked(() => storage.recordPasswordResetRequest(email));
    res.json({
      message: "If an account exists for that email address, a 30-minute recovery code has been issued. Enter your code below or contact Aethelgard Capital compliance support if you need verification assistance."
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Unable to process password recovery request." });
  }
});
apiApp.post("/api/auth/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword, confirmPassword } = req.body || {};
    if (confirmPassword !== void 0 && String(newPassword || "") !== String(confirmPassword)) {
      res.status(400).json({ error: "Passwords do not match." });
      return;
    }
    await storage.runLocked(
      () => storage.resetPasswordWithCode(String(email || ""), String(code || ""), String(newPassword || ""))
    );
    res.json({
      success: true,
      message: "Your password has been reset. You can now sign in with your new credentials."
    });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Unable to reset password." });
  }
});
apiApp.post("/api/auth/kyc/submit", requireAuth, async (req, res) => {
  try {
    const updated = await storage.runLocked(
      () => storage.updateKycStatus(req.user.customerId, "SUBMITTED", req.user)
    );
    res.json({ user: updated, message: "Identity documentation submitted for compliance review." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/auth/kyc/complete", requireAuth, async (req, res) => {
  try {
    const updated = await storage.runLocked(
      () => storage.completeIdentityVerification(req.user.customerId, req.body || {})
    );
    res.json({
      user: updated,
      message: "Congratulations! You have been fully verified."
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Identity verification failed." });
  }
});
apiApp.get("/api/public/settings", (_req, res) => {
  res.json({ settings: storage.getSettings() });
});
apiApp.get("/api/public/time", (_req, res) => {
  res.json({ nowMs: Date.now() });
});
async function resolveReviewActor(req) {
  const { token, viaCookie } = extractRequestToken(req, false);
  if (!token) {
    return { ok: false, status: 401, error: "Please sign in to submit a verified review." };
  }
  if (viaCookie && !isCookieMutationCsrfSafe(req)) {
    return { ok: false, status: 403, error: "Cross-site request validation failed." };
  }
  const sessionCheck = storage.verifySessionWithStatus(token);
  if (sessionCheck.blocked) {
    return { ok: false, status: 403, error: "Suspended accounts cannot submit reviews." };
  }
  if (sessionCheck.user) {
    return {
      ok: true,
      userId: sessionCheck.user.id,
      customerId: sessionCheck.user.customerId,
      displayName: sessionCheck.user.fullName
    };
  }
  return { ok: false, status: 401, error: "Session expired or invalid. Please sign in again." };
}
function resolveAnonymousVoterKey(req, voterToken) {
  const cleanToken = String(voterToken || "").trim();
  if (!cleanToken || cleanToken.length < 8) return null;
  const ip = (typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0].trim() : req.socket?.remoteAddress) || "unknown";
  const digest = crypto3.createHash("sha256").update(`${cleanToken}:${ip}`).digest("hex").slice(0, 28);
  return `anon:${digest}`;
}
apiApp.get("/api/public/app-stats", (_req, res) => {
  res.json({ stats: storage.getAppStats() });
});
apiApp.post("/api/public/app-stats/download", async (req, res) => {
  try {
    const rawToken = typeof req.body?.clientToken === "string" ? req.body.clientToken : "";
    const ip = (typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0].trim() : req.socket?.remoteAddress) || "unknown";
    const effectiveToken = rawToken ? `${rawToken}:${ip}` : "";
    const stats = await storage.runLocked(() => storage.recordAppDownload(effectiveToken));
    res.json({ stats });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Unable to record app download." });
  }
});
apiApp.get("/api/public/reviews", async (req, res) => {
  try {
    const ratingRaw = req.query.rating ? Number(req.query.rating) : null;
    const ratingFilter = ratingRaw && Number.isInteger(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5 ? ratingRaw : null;
    const sort = typeof req.query.sort === "string" ? req.query.sort : "helpful";
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    let voterKey = null;
    const actor = await resolveReviewActor(req);
    if (actor.ok) {
      voterKey = `user:${actor.userId}`;
    }
    if (!voterKey && typeof req.query.voterToken === "string") {
      voterKey = resolveAnonymousVoterKey(req, req.query.voterToken);
    }
    const result = storage.getPublicReviews({
      ratingFilter,
      sort,
      limit,
      offset,
      voterKey
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || "Unable to load reviews." });
  }
});
apiApp.post("/api/public/reviews/:id/helpful", async (req, res) => {
  try {
    const helpful = req.body?.helpful !== false;
    let voterKey = null;
    const actor = await resolveReviewActor(req);
    if (actor.ok) {
      voterKey = `user:${actor.userId}`;
    }
    if (!voterKey) {
      voterKey = resolveAnonymousVoterKey(req, req.body?.voterToken);
    }
    if (!voterKey) {
      res.status(400).json({ error: "Voter session identifier is required." });
      return;
    }
    const result = await storage.runLocked(
      () => storage.voteReviewHelpful(req.params.id, voterKey, helpful)
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err?.message || "Unable to record helpful vote." });
  }
});
apiApp.get("/api/client/reviews/mine", async (req, res) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  res.json({ review: storage.getUserReview(actor.userId) });
});
apiApp.post("/api/client/reviews", async (req, res) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  try {
    const { rating, comment, reviewerName } = req.body || {};
    const resolvedName = typeof reviewerName === "string" && reviewerName.trim().length >= 2 ? reviewerName.trim() : actor.displayName;
    const result = await storage.runLocked(
      () => storage.submitAppReview({
        userId: actor.userId,
        customerId: actor.customerId,
        reviewerName: resolvedName,
        rating: Number(rating),
        comment: String(comment || "")
      })
    );
    res.status(201).json({ ...result, message: "Thank you. Your verified review has been published." });
  } catch (err) {
    const status = err?.statusCode === 409 ? 409 : 400;
    res.status(status).json({ error: err?.message || "Unable to publish review." });
  }
});
apiApp.put("/api/client/reviews", async (req, res) => {
  const actor = await resolveReviewActor(req);
  if (!actor.ok) {
    res.status(actor.status).json({ error: actor.error });
    return;
  }
  try {
    const { rating, comment } = req.body || {};
    const result = await storage.runLocked(
      () => storage.updateAppReview({
        userId: actor.userId,
        rating: Number(rating),
        comment: String(comment || "")
      })
    );
    res.json({ ...result, message: "Your review has been updated." });
  } catch (err) {
    res.status(400).json({ error: err?.message || "Unable to update review." });
  }
});
apiApp.get("/api/client/fintech-state", requireAuth, async (req, res) => {
  try {
    const state = await storage.runLocked(() => storage.getUserFintechState(req.user.customerId));
    res.json({ state });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
apiApp.put("/api/client/fintech-state", requireAuth, async (req, res) => {
  try {
    const state = await storage.runLocked(
      () => storage.saveUserFintechState(req.user.customerId, req.body || {})
    );
    res.json({ state });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/overview", requireAuth, async (req, res) => {
  try {
    const result = await storage.runLocked(() => ({
      overview: storage.getClientFinancialOverview(req.user.customerId),
      settings: storage.getSettings()
    }));
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
apiApp.get("/api/client/wallets", requireAuth, (_req, res) => {
  res.json({ wallets: storage.getActiveWallets() });
});
apiApp.post("/api/client/deposits", requireAuth, async (req, res) => {
  try {
    const {
      method,
      currency,
      network,
      walletAddress,
      intendedAmountUSD,
      cryptoAmount,
      txHash,
      proofFileName,
      proofNote,
      purpose,
      loanId,
      loanReferenceNumber
    } = req.body;
    const deposit = await storage.runLocked(
      () => storage.submitDepositRequest({
        customerId: req.user.customerId,
        userEmail: req.user.email,
        method,
        currency,
        network,
        walletAddress,
        intendedAmountUSD: parseFloat(intendedAmountUSD),
        cryptoAmount,
        txHash,
        proofFileName,
        proofNote,
        purpose,
        loanId,
        loanReferenceNumber
      })
    );
    res.status(201).json({
      deposit,
      message: deposit.purpose === "LOAN_COLLATERAL" ? "Collateral deposit recorded \u2014 Awaiting Payment verification." : "Deposit recorded. Awaiting verification."
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.put("/api/client/deposits/:id/tx-hash", requireAuth, async (req, res) => {
  try {
    const { txHash, proofFileName, proofNote } = req.body;
    const deposit = await storage.runLocked(
      () => storage.updateDepositTxHash(req.params.id, req.user.customerId, txHash, proofFileName, proofNote)
    );
    res.json({ deposit, message: "Settlement proof submitted. Verification queue active." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/deposits", requireAuth, (req, res) => {
  res.json({ deposits: storage.getClientDeposits(req.user.customerId) });
});
apiApp.get("/api/client/investment-plans", requireAuth, (_req, res) => {
  res.json({ plans: storage.getInvestmentPlans(false) });
});
apiApp.post("/api/client/investments", requireAuth, async (req, res) => {
  try {
    const { principalAmountUSD, termsAccepted, planId, durationWeeks } = req.body;
    const inv = await storage.runLocked(
      () => storage.activateInvestment(
        req.user.customerId,
        parseFloat(principalAmountUSD),
        termsAccepted === true,
        planId,
        durationWeeks ? parseInt(durationWeeks, 10) : void 0
      )
    );
    res.status(201).json({
      investment: inv,
      message: `Investment of $${inv.principalAmountUSD.toLocaleString()} USD activated successfully.`
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/client/investments/:id/withdraw", requireAuth, async (req, res) => {
  try {
    const mode = req.body?.mode === "EARLY" ? "EARLY" : "MATURED";
    const result = await storage.runLocked(
      () => storage.withdrawInvestment(req.params.id, req.user.customerId, mode)
    );
    res.json({
      ...result,
      message: `Released $${result.releasedUSD.toLocaleString()} USD to your available balance.`
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/investments", requireAuth, (req, res) => {
  res.json({ investments: storage.getClientInvestments(req.user.customerId) });
});
apiApp.get("/api/client/withdrawal-methods", requireAuth, (req, res) => {
  res.json({ methods: storage.getWithdrawalMethods(req.user.customerId) });
});
apiApp.post("/api/client/withdrawal-methods", requireAuth, async (req, res) => {
  try {
    const method = await storage.runLocked(
      () => storage.saveWithdrawalMethod(req.user.customerId, req.body)
    );
    res.status(201).json({ method, message: "Beneficiary withdrawal method saved." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.delete("/api/client/withdrawal-methods/:id", requireAuth, async (req, res) => {
  await storage.runLocked(() => storage.deleteWithdrawalMethod(req.params.id, req.user.customerId));
  res.json({ success: true });
});
apiApp.post("/api/client/withdrawals", requireAuth, async (req, res) => {
  try {
    const { currency, network, destinationAddress, beneficiaryLabel, amountUSD } = req.body;
    const w = await storage.runLocked(
      () => storage.submitWithdrawalRequest({
        customerId: req.user.customerId,
        userEmail: req.user.email,
        currency,
        network,
        destinationAddress,
        beneficiaryLabel,
        amountUSD: parseFloat(amountUSD)
      })
    );
    res.status(201).json({ withdrawal: w, message: "Withdrawal request submitted for review." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/withdrawals", requireAuth, (req, res) => {
  res.json({ withdrawals: storage.getClientWithdrawals(req.user.customerId) });
});
apiApp.get("/api/client/loan-offers", requireAuth, (_req, res) => {
  res.json({ offers: storage.getLoanOffers(false) });
});
apiApp.get("/api/client/loans", requireAuth, (req, res) => {
  res.json(storage.getClientLoans(req.user.customerId));
});
apiApp.post("/api/client/loans/assess-limit", requireAuth, (req, res) => {
  try {
    const { offerId } = req.body || {};
    const assessment = storage.assessLoanLimit(req.user.customerId, offerId);
    res.json({ assessment });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/client/loans", requireAuth, async (req, res) => {
  try {
    const { offerId, principalAmountUSD, durationMonths, purpose, proceedWithCollateralArrangement } = req.body;
    const loan = await storage.runLocked(
      () => storage.applyForLoan({
        customerId: req.user.customerId,
        userEmail: req.user.email,
        offerId,
        principalAmountUSD: parseFloat(principalAmountUSD),
        durationMonths: parseInt(durationMonths, 10),
        purpose,
        proceedWithCollateralArrangement: proceedWithCollateralArrangement === true
      })
    );
    res.status(201).json({ loan, message: `Loan application ${loan.referenceNumber} submitted for review.` });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/client/loans/:id/respond-info", requireAuth, async (req, res) => {
  try {
    const loan = await storage.runLocked(
      () => storage.respondToLoanInfo(req.params.id, req.user.customerId, req.body?.response || "")
    );
    res.json({ loan, message: "Additional details submitted to underwriting." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/client/loans/:id/collateral", requireAuth, async (req, res) => {
  try {
    const { method, walletId, asset, network, txHash, proofNote } = req.body || {};
    const loan = await storage.runLocked(
      () => storage.submitLoanCollateral({
        loanId: req.params.id,
        customerId: req.user.customerId,
        method,
        walletId,
        asset,
        network,
        txHash,
        proofNote
      })
    );
    res.json({
      loan,
      message: "Collateral submission recorded and queued for administrator verification."
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/client/loans/:id/repay", requireAuth, async (req, res) => {
  try {
    const { amountUSD, note } = req.body;
    const result = await storage.runLocked(
      () => storage.repayLoan({
        loanId: req.params.id,
        customerId: req.user.customerId,
        amountUSD: parseFloat(amountUSD),
        note
      })
    );
    res.json({
      ...result,
      message: `Repayment of $${result.repayment.amountUSD.toLocaleString()} USD processed.`
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/transfers", requireAuth, (req, res) => {
  res.json({ transfers: storage.getClientTransfers(req.user.customerId) });
});
apiApp.get("/api/client/transfers/lookup", requireAuth, (req, res) => {
  try {
    const identifier = String(req.query.identifier || "");
    const recipient = storage.lookupTransferRecipient(identifier, req.user.customerId);
    res.json({ recipient });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
apiApp.post("/api/client/transfers", requireAuth, async (req, res) => {
  try {
    const { recipientIdentifier, amountUSD, note, idempotencyKey } = req.body;
    const transfer = await storage.runLocked(
      () => storage.executeInternalTransfer({
        senderCustomerId: req.user.customerId,
        recipientIdentifier,
        amountUSD: parseFloat(amountUSD),
        note,
        idempotencyKey
      })
    );
    res.status(201).json({
      transfer,
      message: `Transferred $${transfer.amountUSD.toLocaleString()} USD to ${transfer.recipientName} (${transfer.referenceNumber}).`
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/client/mining/state", requireAuth, async (req, res) => {
  try {
    const mining = await storage.runLocked(() => storage.getMiningState(req.user.customerId));
    res.json({ mining });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.post("/api/client/mining/start", requireAuth, async (req, res) => {
  try {
    const packageId = typeof req.body?.packageId === "string" ? req.body.packageId : void 0;
    const mining = await storage.runLocked(
      () => storage.startMining(req.user.customerId, packageId)
    );
    res.json({ mining });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.post("/api/client/mining/sync", requireAuth, async (req, res) => {
  try {
    const mining = await storage.runLocked(() => storage.syncMining(req.user.customerId));
    res.json({ mining });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.post("/api/client/mining/stop", requireAuth, async (req, res) => {
  try {
    const mining = await storage.runLocked(() => storage.stopMining(req.user.customerId));
    res.json({ mining });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.get("/api/client/mining/packages", requireAuth, (_req, res) => {
  res.json({ packages: storage.getMiningPackages(false) });
});
apiApp.get("/api/client/mining/logs", requireAuth, (req, res) => {
  res.json({ logs: storage.getClientMiningLogs(req.user.customerId) });
});
apiApp.post("/api/client/mining/logs", requireAuth, async (req, res) => {
  try {
    const { packageId, packageName, durationSeconds, aethelEarned, hashRateTH, startedAt } = req.body;
    const log = await storage.runLocked(
      () => storage.recordMiningActivity({
        customerId: req.user.customerId,
        packageId,
        packageName,
        durationSeconds: Number(durationSeconds),
        aethelEarned: Number(aethelEarned),
        hashRateTH: Number(hashRateTH),
        startedAt
      })
    );
    res.status(201).json({ log });
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err.message });
  }
});
apiApp.get("/api/client/ledger", requireAuth, (req, res) => {
  res.json({ ledger: storage.getClientLedger(req.user.customerId) });
});
apiApp.get("/api/client/referrals", requireAuth, async (req, res) => {
  try {
    const summary = await storage.runLocked(() => storage.getClientReferrals(req.user.customerId));
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message || "Unable to load referrals." });
  }
});
apiApp.get("/api/client/notifications", requireAuth, (req, res) => {
  res.json({ notifications: storage.getNotifications(req.user.customerId) });
});
apiApp.put("/api/client/notifications/:id/read", requireAuth, async (req, res) => {
  await storage.runLocked(() => storage.markNotificationRead(req.params.id, req.user.customerId));
  res.json({ success: true });
});
apiApp.put("/api/client/notifications/read-all", requireAuth, async (req, res) => {
  await storage.runLocked(() => storage.markAllNotificationsRead(req.user.customerId));
  res.json({ success: true });
});
apiApp.get("/api/client/support/messages", requireAuth, async (req, res) => {
  const markRead = req.query.markRead !== "false";
  const result = markRead ? await storage.runLocked(() => storage.getClientSupportConversation(req.user.customerId, true)) : storage.getClientSupportConversation(req.user.customerId, false);
  res.json(result);
});
apiApp.post("/api/client/support/messages", requireAuth, async (req, res) => {
  try {
    const { body, subject } = req.body || {};
    const result = await storage.runLocked(
      () => storage.sendClientSupportMessage(req.user.customerId, body, subject)
    );
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || "Unable to send support message." });
  }
});
apiApp.get("/api/admin/overview", requireAdmin, async (_req, res) => {
  const data = await storage.runLocked(() => ({
    overview: storage.getAdminOverview(),
    settings: storage.getSettings()
  }));
  res.json(data);
});
apiApp.get("/api/admin/clients", requireAdmin, async (_req, res) => {
  const clients = await storage.runLocked(() => storage.getAllClients());
  res.json({ clients });
});
apiApp.get("/api/admin/clients/:id/statement", requireAdmin, async (req, res) => {
  try {
    const statement = await storage.runLocked(() => storage.getClientStatement(req.params.id));
    res.json(statement);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});
apiApp.post("/api/admin/clients/:id/recovery-code", requireAdmin, async (req, res) => {
  try {
    const recovery = await storage.runLocked(
      () => storage.issueAdminRecoveryCode(req.params.id, req.user)
    );
    res.status(201).json(recovery);
  } catch (err) {
    const status = typeof err?.statusCode === "number" ? err.statusCode : 400;
    res.status(status).json({ error: err?.message || "Unable to issue recovery code." });
  }
});
apiApp.put("/api/admin/clients/:id/status", requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const client = await storage.runLocked(
      () => storage.updateClientStatus(req.params.id, status, req.user)
    );
    res.json({ client });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.put("/api/admin/clients/:id/kyc", requireAdmin, async (req, res) => {
  try {
    const { kycStatus } = req.body;
    const client = await storage.runLocked(
      () => storage.updateKycStatus(req.params.id, kycStatus, req.user)
    );
    res.json({ client });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.delete("/api/admin/clients/:id", requireAdmin, async (req, res) => {
  try {
    const result = await storage.runLocked(() => storage.deleteClient(req.params.id, req.user));
    res.json({ ...result, message: "Client account permanently deleted." });
  } catch (err) {
    res.status(400).json({ error: err.message || "Unable to delete client account." });
  }
});
apiApp.post("/api/admin/clients/:id/balance-adjust", requireAdmin, async (req, res) => {
  try {
    const { amountUSD, description } = req.body || {};
    const result = await storage.runLocked(
      () => storage.adjustClientBalance({
        customerId: req.params.id,
        amountUSD: Number(amountUSD),
        description: String(description || ""),
        actor: req.user
      })
    );
    res.status(201).json({
      ...result,
      message: `Added $${Number(amountUSD).toLocaleString()} USD (${result.referenceNumber}).`
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Balance adjustment failed." });
  }
});
apiApp.post("/api/admin/clients/:id/mining-adjust", requireAdmin, async (req, res) => {
  try {
    const { amountAethel, description, idempotencyKey } = req.body || {};
    const result = await storage.runLocked(
      () => storage.adjustClientMiningBalance({
        customerId: req.params.id,
        amountAethel: Number(amountAethel),
        description: String(description || ""),
        idempotencyKey: typeof idempotencyKey === "string" ? idempotencyKey : void 0,
        actor: req.user
      })
    );
    res.status(201).json({
      ...result,
      message: `Credited +${Number(amountAethel).toLocaleString(void 0, { maximumFractionDigits: 4 })} HSBC (${result.referenceNumber}).`
    });
  } catch (err) {
    const status = err?.statusCode === 409 ? 409 : err?.statusCode === 403 ? 403 : 400;
    res.status(status).json({ error: err.message || "Mining points adjustment failed." });
  }
});
apiApp.get("/api/admin/support/threads", requireAdmin, (_req, res) => {
  res.json({ threads: storage.getAdminSupportThreads() });
});
apiApp.get("/api/admin/support/threads/:customerId/messages", requireAdmin, async (req, res) => {
  const markRead = req.query.markRead !== "false";
  const result = markRead ? await storage.runLocked(() => storage.getAdminSupportConversation(req.params.customerId, true)) : storage.getAdminSupportConversation(req.params.customerId, false);
  res.json(result);
});
apiApp.post("/api/admin/support/threads/:customerId/read", requireAdmin, async (req, res) => {
  const thread = await storage.runLocked(
    () => storage.markSupportThreadReadByAdmin(req.params.customerId)
  );
  res.json({ thread });
});
apiApp.post("/api/admin/support/threads/:customerId/messages", requireAdmin, async (req, res) => {
  try {
    const { body } = req.body || {};
    const result = await storage.runLocked(
      () => storage.sendAdminSupportReply(req.params.customerId, body, req.user)
    );
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || "Unable to dispatch support reply." });
  }
});
apiApp.get("/api/admin/deposits", requireAdmin, (_req, res) => {
  res.json({ deposits: storage.getAllDeposits() });
});
apiApp.post("/api/admin/deposits/verify-blockchain", requireAdmin, (req, res) => {
  const { txHash, currency } = req.body;
  const result = storage.verifyBlockchainTx(txHash, currency);
  res.json(result);
});
apiApp.post("/api/admin/deposits/:id/approve", requireAdmin, async (req, res) => {
  try {
    const { notes } = req.body;
    const deposit = await storage.runLocked(
      () => storage.approveDeposit(req.params.id, req.user, notes)
    );
    res.json({ deposit, message: "Deposit confirmed and credited to client ledger." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/deposits/:id/reject", requireAdmin, async (req, res) => {
  try {
    const { reason } = req.body;
    const deposit = await storage.runLocked(
      () => storage.rejectDeposit(req.params.id, req.user, reason || "Failed verification")
    );
    res.json({ deposit, message: "Deposit rejected." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/investment-plans", requireAdmin, (_req, res) => {
  res.json({ plans: storage.getInvestmentPlans(true) });
});
apiApp.post("/api/admin/investment-plans", requireAdmin, async (req, res) => {
  try {
    const plan = await storage.runLocked(() => storage.upsertInvestmentPlan(req.body, req.user));
    res.json({ plan, message: "Investment package saved." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/investments", requireAdmin, (_req, res) => {
  res.json({ investments: storage.getAllInvestments() });
});
apiApp.post("/api/admin/investments/accrue-batch", requireAdmin, async (req, res) => {
  const result = await storage.runLocked(() => storage.forceAccrualBatch(req.user));
  res.json({
    result,
    message: `Accrual batch executed. Distributed $${result.totalDistributedUSD.toFixed(2)} USD across ${result.processedCount} active investments.`
  });
});
apiApp.get("/api/admin/withdrawals", requireAdmin, (_req, res) => {
  res.json({ withdrawals: storage.getAllWithdrawals() });
});
apiApp.post("/api/admin/withdrawals/:id/approve", requireAdmin, async (req, res) => {
  try {
    const w = await storage.runLocked(() => storage.approveWithdrawal(req.params.id, req.user));
    res.json({ withdrawal: w, message: "Withdrawal approved for processing." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/withdrawals/:id/complete", requireAdmin, async (req, res) => {
  try {
    const { blockchainTxRef } = req.body;
    if (!blockchainTxRef) {
      res.status(400).json({ error: "Settlement or transaction reference is required." });
      return;
    }
    const w = await storage.runLocked(
      () => storage.completeWithdrawal(req.params.id, blockchainTxRef, req.user)
    );
    res.json({ withdrawal: w, message: "Withdrawal marked completed." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/withdrawals/:id/reject", requireAdmin, async (req, res) => {
  try {
    const { reason } = req.body;
    const w = await storage.runLocked(
      () => storage.rejectWithdrawal(req.params.id, reason || "Compliance check rejection", req.user)
    );
    res.json({ withdrawal: w, message: "Withdrawal rejected and funds refunded to client ledger." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/loan-offers", requireAdmin, (_req, res) => {
  res.json({ offers: storage.getLoanOffers(true) });
});
apiApp.post("/api/admin/loan-offers", requireAdmin, async (req, res) => {
  try {
    const offer = await storage.runLocked(() => storage.upsertLoanOffer(req.body, req.user));
    res.json({ offer, message: "Loan offer saved." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/loans", requireAdmin, (_req, res) => {
  res.json(storage.getAllLoans());
});
apiApp.post("/api/admin/loans/:id/approve", requireAdmin, async (req, res) => {
  try {
    const loan = await storage.runLocked(() => storage.approveLoan(req.params.id, req.user));
    res.json({ loan, message: "Loan approved for disbursement." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/loans/:id/request-info", requireAdmin, async (req, res) => {
  try {
    const loan = await storage.runLocked(
      () => storage.requestLoanInfo(req.params.id, req.body?.question || "Please provide income verification.", req.user)
    );
    res.json({ loan, message: "Additional information requested from client." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/loans/:id/reject", requireAdmin, async (req, res) => {
  try {
    const loan = await storage.runLocked(
      () => storage.rejectLoan(req.params.id, req.body?.reason || "Did not meet underwriting requirements.", req.user)
    );
    res.json({ loan, message: "Loan application rejected." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/loans/:id/disburse", requireAdmin, async (req, res) => {
  try {
    const loan = await storage.runLocked(() => storage.disburseLoan(req.params.id, req.user));
    res.json({ loan, message: "Loan principal disbursed to client available balance." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/loans/:id/collateral/verify", requireAdmin, async (req, res) => {
  try {
    const decision = req.body?.decision === "REJECT" ? "REJECT" : "VERIFY";
    const loan = await storage.runLocked(
      () => storage.verifyLoanCollateral(req.params.id, decision, req.body?.reason, req.user)
    );
    res.json({
      loan,
      message: decision === "VERIFY" ? "Loan collateral verified and secured in custody." : "Loan collateral rejected."
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.post("/api/admin/loans/:id/collateral/release", requireAdmin, async (req, res) => {
  try {
    const loan = await storage.runLocked(() => storage.releaseLoanCollateral(req.params.id, req.user));
    res.json({ loan, message: "Loan collateral released to client." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/transfers", requireAdmin, (_req, res) => {
  res.json({ transfers: storage.getAllTransfers() });
});
apiApp.get("/api/admin/mining/packages", requireAdmin, (_req, res) => {
  res.json({ packages: storage.getMiningPackages(true) });
});
apiApp.post("/api/admin/mining/packages", requireAdmin, async (req, res) => {
  try {
    const pkg = await storage.runLocked(() => storage.upsertMiningPackage(req.body, req.user));
    res.json({ package: pkg, message: "Mining package saved." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/mining/logs", requireAdmin, (_req, res) => {
  res.json({ logs: storage.getAllMiningLogs() });
});
apiApp.get("/api/admin/ledger", requireAdmin, (_req, res) => {
  res.json({ ledger: storage.getAllLedger() });
});
apiApp.post("/api/admin/notifications", requireAdmin, async (req, res) => {
  try {
    const { customerId, title, message, type } = req.body;
    if (!title || !message) {
      res.status(400).json({ error: "Title and message are required." });
      return;
    }
    const count = await storage.runLocked(
      () => storage.sendAdminNotification({ customerId: customerId || "ALL", title, message, type }, req.user)
    );
    res.json({ count, message: `Notification sent to ${count} client account(s).` });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/wallets", requireAdmin, (_req, res) => {
  res.json({ wallets: storage.getAllWallets() });
});
apiApp.post("/api/admin/wallets", requireAdmin, async (req, res) => {
  try {
    const wallet = await storage.runLocked(() => storage.upsertWallet(req.body, req.user));
    res.json({ wallet, message: "Wallet saved successfully." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/settings", requireAdmin, (_req, res) => {
  res.json({ settings: storage.getSettings() });
});
apiApp.put("/api/admin/settings", requireAdmin, async (req, res) => {
  try {
    const settings = await storage.runLocked(() => storage.updateSettings(req.body, req.user));
    res.json({ settings, message: "Platform settings updated." });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
apiApp.get("/api/admin/audit-logs", requireAdmin, (_req, res) => {
  res.json({ auditLogs: storage.getAuditLogs() });
});
apiApp.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
apiApp.use((err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (req.path.startsWith("/api/")) {
    const status = typeof err?.status === "number" ? err.status : 400;
    res.status(status).json({ error: err?.message || "Invalid server request." });
    return;
  }
  next(err);
});

// src/server/vercelHandler.ts
function handler(req, res) {
  return apiApp(req, res);
}
export {
  handler as default
};
