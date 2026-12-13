import { Redis } from '@upstash/redis';
import fs from 'fs';
import path from 'path';

export const MISSING_REDIS_ERROR =
  'Database not linked yet: open Vercel Dashboard -> Storage -> Connect Upstash Redis, then Redeploy.';

let cachedUpstash = null;
let cachedKey = '';

function resolveRedisEnv() {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim();
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  return { url, token };
}

export function isRedisConfigured() {
  const { url, token } = resolveRedisEnv();
  return Boolean(url && token);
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

const localStorePath = path.resolve(process.cwd(), 'data', 'redis-local.json');

function readLocalStore() {
  try {
    if (!fs.existsSync(localStorePath)) return {};
    const raw = fs.readFileSync(localStorePath, 'utf-8');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalStore(data) {
  const dir = path.dirname(localStorePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(localStorePath, JSON.stringify(data, null, 2), 'utf-8');
}

export function getRedisClient() {
  const { url, token } = resolveRedisEnv();

  if (url && token) {
    const key = `${url}::${token}`;
    if (!cachedUpstash || cachedKey !== key) {
      cachedUpstash =
        process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN && !process.env.KV_REST_API_URL
          ? Redis.fromEnv()
          : new Redis({ url, token });
      cachedKey = key;
    }
    return cachedUpstash;
  }

  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    const err = new Error(MISSING_REDIS_ERROR);
    err.statusCode = 500;
    throw err;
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
