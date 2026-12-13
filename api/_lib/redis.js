import { Redis } from '@upstash/redis';
import fs from 'fs';
import path from 'path';

const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();

export const isRedisConfigured = Boolean(url && token);

const upstashClient = isRedisConfigured
  ? new Redis({
      url,
      token,
    })
  : null;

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
  if (upstashClient) {
    return upstashClient;
  }
  if (process.env.VERCEL) {
    throw new Error(
      'Upstash Redis is not configured. Set KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).'
    );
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
