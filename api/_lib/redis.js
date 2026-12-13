import { Redis } from '@upstash/redis';
import fs from 'fs';
import path from 'path';

export const MISSING_REDIS_ERROR =
  'Database not linked yet: open Vercel Dashboard -> Storage -> Connect Upstash Redis, then Redeploy.';

let cachedUpstash = null;
let cachedKey = '';
const memoryEphemeralStore = new Map();

function resolveRedisEnv() {
  const directUrl = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim();
  const directToken = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (directUrl && directToken) {
    return { url: directUrl, token: directToken };
  }

  // Scan prefixed Vercel Storage / Upstash environment variables automatically
  const envKeys = Object.keys(process.env);
  for (const key of envKeys) {
    if (key.endsWith('_KV_REST_API_URL')) {
      const prefix = key.slice(0, -'_KV_REST_API_URL'.length);
      const u = (process.env[key] || '').trim();
      const t = (process.env[`${prefix}_KV_REST_API_TOKEN`] || '').trim();
      if (u && t) return { url: u, token: t };
    }
    if (key.endsWith('_UPSTASH_REDIS_REST_URL')) {
      const prefix = key.slice(0, -'_UPSTASH_REDIS_REST_URL'.length);
      const u = (process.env[key] || '').trim();
      const t = (process.env[`${prefix}_UPSTASH_REDIS_REST_TOKEN`] || '').trim();
      if (u && t) return { url: u, token: t };
    }
    if (key.endsWith('_REDIS_REST_URL')) {
      const prefix = key.slice(0, -'_REDIS_REST_URL'.length);
      const u = (process.env[key] || '').trim();
      const t = (process.env[`${prefix}_REDIS_REST_TOKEN`] || '').trim();
      if (u && t) return { url: u, token: t };
    }
  }

  return { url: '', token: '' };
}

export function isRedisConfigured() {
  const { url, token } = resolveRedisEnv();
  return Boolean(url && token);
}

export function getStorageMode() {
  if (isRedisConfigured()) return 'upstash-redis';
  if (process.env.VERCEL || process.env.VERCEL_ENV) return 'local-ephemeral';
  return 'local-disk';
}

export function parseRedisValue(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
  }
  return value;
}

function getLocalStorePath() {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return '/tmp/hsbc-redis-local.json';
  }
  return path.resolve(process.cwd(), 'data', 'redis-local.json');
}

function readLocalStore() {
  const filePath = getLocalStorePath();
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = raw ? JSON.parse(raw) : {};
      for (const [k, v] of Object.entries(parsed)) {
        memoryEphemeralStore.set(k, v);
      }
      return parsed;
    }
  } catch {
    // Fall back to in-memory map
  }
  return Object.fromEntries(memoryEphemeralStore.entries());
}

function writeLocalStore(data) {
  memoryEphemeralStore.clear();
  for (const [k, v] of Object.entries(data)) {
    memoryEphemeralStore.set(k, v);
  }
  const filePath = getLocalStorePath();
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // Non-fatal if filesystem is read-only; memoryEphemeralStore retains data
  }
}

export function getRedisClient() {
  const { url, token } = resolveRedisEnv();

  if (url && token) {
    const key = `${url}::${token}`;
    if (!cachedUpstash || cachedKey !== key) {
      cachedUpstash = new Redis({ url, token });
      cachedKey = key;
    }
    return cachedUpstash;
  }

  return {
    async get(key) {
      const store = readLocalStore();
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    async set(key, value) {
      const store = readLocalStore();
      store[key] = value;
      writeLocalStore(store);
      return 'OK';
    },
    async del(key) {
      const store = readLocalStore();
      const existed = Object.prototype.hasOwnProperty.call(store, key);
      delete store[key];
      writeLocalStore(store);
      return existed ? 1 : 0;
    },
  };
}
