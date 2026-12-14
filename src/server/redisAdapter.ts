import { Redis } from '@upstash/redis';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const DB_SNAPSHOT_KEY = 'aethel:db:state';
export const DB_LOCK_KEY = 'aethel:lock:db';
const SESSION_SECRET_KEY = 'system:session_secret';

let cachedUpstash: Redis | null = null;
let cachedUpstashKey = '';
let cachedSessionSecret: string | null = null;
const memoryStore = new Map<string, unknown>();

const activeLockContext = new AsyncLocalStorage<Set<string>>();

// Separate queues: one for atomic local-disk KV read/write, one for outer runWithDistributedLock
let storeIoQueue: Promise<void> = Promise.resolve();
async function withLocalStoreMutex<T>(fn: () => Promise<T> | T): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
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

let distLockQueue: Promise<void> = Promise.resolve();
async function withDistLockMutex<T>(fn: () => Promise<T> | T): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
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

export function resolveRedisEnv(): { url: string; token: string } {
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

  for (const key of Object.keys(process.env)) {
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

export function isRedisConfigured(): boolean {
  const { url, token } = resolveRedisEnv();
  return Boolean(url && token);
}

export function getStorageMode(): 'upstash-redis' | 'local-ephemeral' | 'local-disk' {
  if (isRedisConfigured()) return 'upstash-redis';
  if (process.env.VERCEL || process.env.VERCEL_ENV) return 'local-ephemeral';
  return 'local-disk';
}

export function parseRedisValue<T = unknown>(value: unknown): T {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        return value as T;
      }
    }
  }
  return value as T;
}

function getDataDir(): string {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');
}

function getLocalRedisStorePath(): string {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return '/tmp/aethel-redis-local.json';
  }
  return path.join(getDataDir(), 'redis-local.json');
}

function readLocalStore(): Record<string, unknown> {
  const filePath = getLocalRedisStorePath();
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      memoryStore.clear();
      for (const [k, v] of Object.entries(parsed)) {
        memoryStore.set(k, v);
      }
      return parsed;
    }
  } catch {
    // Fall back to in-memory store
  }
  return Object.fromEntries(memoryStore.entries());
}

function writeLocalStore(data: Record<string, unknown>): void {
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
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Ignore read-only filesystem errors; memoryStore keeps the active state
  }
}

export function getUpstashRedis(): Redis | null {
  const { url, token } = resolveRedisEnv();
  if (!url || !token) return null;
  const cacheKey = `${url}::${token}`;
  if (!cachedUpstash || cachedUpstashKey !== cacheKey) {
    cachedUpstash = new Redis({ url, token });
    cachedUpstashKey = cacheKey;
  }
  return cachedUpstash;
}

export async function redisGet<T = unknown>(key: string): Promise<T | null> {
  const client = getUpstashRedis();
  if (client) {
    const raw = await client.get(key);
    if (raw === null || raw === undefined) return null;
    return parseRedisValue<T>(raw);
  }
  const store = readLocalStore();
  if (!Object.prototype.hasOwnProperty.call(store, key)) return null;
  return parseRedisValue<T>(store[key]);
}

export async function redisSet(key: string, value: unknown): Promise<void> {
  const client = getUpstashRedis();
  if (client) {
    await client.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    return;
  }
  await withLocalStoreMutex(() => {
    const store = readLocalStore();
    store[key] = value;
    writeLocalStore(store);
  });
}

export async function redisDel(key: string): Promise<void> {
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

/**
 * Atomically claim a unique key (SET key value NX).
 * Returns true if claimed, false if key already exists.
 */
export async function claimUniqueKey(key: string, value: unknown): Promise<boolean> {
  const client = getUpstashRedis();
  const encoded = typeof value === 'string' ? value : JSON.stringify(value);
  if (client) {
    const result = await client.set(key, encoded, { nx: true });
    return result === 'OK';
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

export async function scanKeys(pattern: string): Promise<string[]> {
  const client = getUpstashRedis();
  if (client) {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [nextCursor, batch] = await client.scan(cursor, { match: pattern, count: 100 });
      if (Array.isArray(batch)) {
        for (const k of batch) {
          if (typeof k === 'string') keys.push(k);
        }
      }
      cursor = String(nextCursor);
    } while (cursor !== '0' && keys.length < 5000);
    return Array.from(new Set(keys));
  }

  const store = readLocalStore();
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const regex = new RegExp(`^${escaped}$`);
  return Object.keys(store).filter((k) => regex.test(k));
}

export async function resolveSessionSigningSecretAsync(): Promise<string> {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    cachedSessionSecret = envSecret;
    return envSecret;
  }
  if (cachedSessionSecret && cachedSessionSecret.length >= 32) {
    return cachedSessionSecret;
  }

  const secretFile = path.join(getDataDir(), '.session_secret');
  const client = getUpstashRedis();

  if (client) {
    try {
      const existing = await client.get<string>(SESSION_SECRET_KEY);
      if (typeof existing === 'string' && existing.trim().length >= 32) {
        cachedSessionSecret = existing.trim();
        return cachedSessionSecret;
      }
    } catch {
      // fall through
    }
  }

  try {
    if (fs.existsSync(secretFile)) {
      const localSecret = fs.readFileSync(secretFile, 'utf-8').trim();
      if (localSecret.length >= 32) {
        cachedSessionSecret = localSecret;
        if (client) {
          await client.set(SESSION_SECRET_KEY, localSecret, { nx: true }).catch(() => {});
          const confirmed = await client.get<string>(SESSION_SECRET_KEY).catch(() => null);
          if (typeof confirmed === 'string' && confirmed.trim().length >= 32) {
            cachedSessionSecret = confirmed.trim();
          }
        }
        return cachedSessionSecret;
      }
    }
  } catch {
    // ignore fs read error
  }

  const generated = crypto.randomBytes(32).toString('hex');
  if (client) {
    try {
      await client.set(SESSION_SECRET_KEY, generated, { nx: true });
      const stored = await client.get<string>(SESSION_SECRET_KEY);
      if (typeof stored === 'string' && stored.trim().length >= 32) {
        cachedSessionSecret = stored.trim();
        return cachedSessionSecret;
      }
    } catch {
      // ignore redis write error
    }
  }

  try {
    const dir = path.dirname(secretFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  } catch {
    // ignore read-only fs on Vercel
  }

  cachedSessionSecret = generated;
  return generated;
}

export function getCachedSessionSigningSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    cachedSessionSecret = envSecret;
    return envSecret;
  }
  if (cachedSessionSecret && cachedSessionSecret.length >= 32) {
    return cachedSessionSecret;
  }
  const secretFile = path.join(getDataDir(), '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return existing;
      }
    }
  } catch {
    // ignore
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    const dir = path.dirname(secretFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  } catch {
    // ignore read-only fs
  }
  cachedSessionSecret = generated;
  return generated;
}

export async function runWithDistributedLock<T>(
  lockKey: string,
  fn: () => Promise<T> | T,
  ttlMs = 10000
): Promise<T> {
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

      const token = crypto.randomBytes(16).toString('hex');
      const deadline = Date.now() + 8000;
      let acquired = false;

      while (Date.now() < deadline) {
        try {
          const res = await client.set(lockKey, token, { nx: true, px: ttlMs });
          if (res === 'OK') {
            acquired = true;
            break;
          }
        } catch {
          break;
        }
        await new Promise((r) => setTimeout(r, 35 + Math.floor(Math.random() * 40)));
      }

      if (!acquired) {
        throw new Error('Server is busy processing a concurrent request. Please retry.');
      }

      try {
        return await fn();
      } finally {
        try {
          const lua =
            'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
          await client.eval(lua, [lockKey], [token]);
        } catch {
          await client.del(lockKey).catch(() => {});
        }
      }
    });
  });
}

export async function readDbSnapshot<T = unknown>(): Promise<T | null> {
  return redisGet<T>(DB_SNAPSHOT_KEY);
}

export async function writeDbSnapshot(snapshot: unknown): Promise<void> {
  await redisSet(DB_SNAPSHOT_KEY, snapshot);
}
