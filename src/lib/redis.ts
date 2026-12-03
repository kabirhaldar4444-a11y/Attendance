import Redis from 'ioredis';
import { serverEnv } from './env';
import type { AuthSessionUser } from '@/types/database';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

const globalForRedis = globalThis as unknown as {
  __redisClient?: Redis;
  __redisReady?: boolean;
  __redisCooldownUntil?: number;
  __memoryCache?: Map<string, MemoryEntry>;
};

const memoryCache = (globalForRedis.__memoryCache ??= new Map<string, MemoryEntry>());

function getMemoryValue(key: string): string | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

function setMemoryValue(key: string, value: string, ttlSeconds: number): void {
  if (memoryCache.size > 5000) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export function getRedisClient(): Redis | null {
  if (!serverEnv.redisUrl) return null;

  if (!globalForRedis.__redisClient) {
    const client = new Redis(serverEnv.redisUrl, {
      keyPrefix: serverEnv.redisPrefix,
      connectTimeout: 400,
      commandTimeout: 500,
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 1) return null;
        return 150;
      },
    });

    client.on('ready', () => {
      globalForRedis.__redisReady = true;
      globalForRedis.__redisCooldownUntil = 0;
    });

    client.on('error', () => {
      globalForRedis.__redisReady = false;
      globalForRedis.__redisCooldownUntil = Date.now() + 15_000;
    });

    client.on('close', () => {
      globalForRedis.__redisReady = false;
    });

    globalForRedis.__redisClient = client;
  }

  return globalForRedis.__redisClient;
}

async function ensureConnected(client: Redis): Promise<boolean> {
  if (client.status === 'ready') return true;
  if (client.status === 'end') return false;
  if (
    !serverEnv.redisRequired &&
    globalForRedis.__redisCooldownUntil &&
    Date.now() < globalForRedis.__redisCooldownUntil
  ) {
    return false;
  }
  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    return (client.status as string) === 'ready';
  } catch {
    globalForRedis.__redisCooldownUntil = Date.now() + 15_000;
    if (serverEnv.redisRequired) {
      throw new Error('Redis is required (REDIS_REQUIRED=true) but unavailable.');
    }
    return false;
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (client && (await ensureConnected(client))) {
    try {
      const raw = await client.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      if (serverEnv.redisRequired) throw new Error('Redis read failed.');
    }
  }
  const mem = getMemoryValue(key);
  return mem ? (JSON.parse(mem) as T) : null;
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds = 60): Promise<void> {
  const serialized = JSON.stringify(value);
  const client = getRedisClient();
  if (client && (await ensureConnected(client))) {
    try {
      await client.set(key, serialized, 'EX', ttlSeconds);
      return;
    } catch {
      if (serverEnv.redisRequired) throw new Error('Redis write failed.');
    }
  }
  setMemoryValue(key, serialized, ttlSeconds);
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const client = getRedisClient();
  if (client && (await ensureConnected(client))) {
    try {
      await client.del(...keys);
    } catch {
      // Fallback cleanup below
    }
  }
  for (const key of keys) {
    memoryCache.delete(key);
  }
}

export async function cacheInvalidatePrefix(prefix: string): Promise<void> {
  const client = getRedisClient();
  if (client && (await ensureConnected(client))) {
    try {
      const fullPattern = `${serverEnv.redisPrefix}${prefix}*`;
      let cursor = '0';
      do {
        const [nextCursor, foundKeys] = await client.scan(cursor, 'MATCH', fullPattern, 'COUNT', 100);
        cursor = nextCursor;
        if (foundKeys.length > 0) {
          const stripped = foundKeys.map((k) =>
            k.startsWith(serverEnv.redisPrefix) ? k.slice(serverEnv.redisPrefix.length) : k
          );
          await client.del(...stripped);
        }
      } while (cursor !== '0');
    } catch {
      // ignore scan failure if fallback mode
    }
  }
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export async function incrementCounter(key: string, windowSeconds: number): Promise<number> {
  const client = getRedisClient();
  if (client && (await ensureConnected(client))) {
    try {
      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, windowSeconds);
      }
      return count;
    } catch {
      if (serverEnv.redisRequired) throw new Error('Redis rate limit increment failed.');
    }
  }
  const existing = getMemoryValue(key);
  const next = existing ? Number(existing) + 1 : 1;
  setMemoryValue(key, String(next), windowSeconds);
  return next;
}

// --- Security & Session Cache Helpers ---

export async function revokeTokenJti(jti: string, ttlSeconds: number): Promise<void> {
  if (!jti) return;
  await cacheSet(`revoked:jti:${jti}`, true, Math.max(60, ttlSeconds));
}

export async function isTokenJtiRevoked(jti: string): Promise<boolean> {
  if (!jti) return true;
  const val = await cacheGet<boolean>(`revoked:jti:${jti}`);
  return val === true;
}

export async function getCachedRbacUser(userId: string): Promise<Omit<AuthSessionUser, 'jti'> | null> {
  return cacheGet<Omit<AuthSessionUser, 'jti'>>(`rbac:user:${userId}`);
}

export async function setCachedRbacUser(userId: string, user: Omit<AuthSessionUser, 'jti'>): Promise<void> {
  await cacheSet(`rbac:user:${userId}`, user, 180);
}

export async function invalidateUserRbacCache(userId: string): Promise<void> {
  await Promise.all([
    cacheDel(`rbac:user:${userId}`, `notif:user:${userId}`),
    cacheInvalidatePrefix(`dash:emp:${userId}`),
  ]);
}

export async function invalidateOrgCaches(organizationId: string): Promise<void> {
  await Promise.all([
    cacheInvalidatePrefix(`dash:org:${organizationId}`),
    cacheInvalidatePrefix(`dept:org:${organizationId}`),
    cacheInvalidatePrefix(`settings:org:${organizationId}`),
    cacheInvalidatePrefix(`emp:org:${organizationId}`),
    cacheInvalidatePrefix(`att:org:${organizationId}`),
    cacheInvalidatePrefix(`rep:org:${organizationId}`),
    cacheInvalidatePrefix(`leave:org:${organizationId}`),
  ]);
}

export async function getRedisHealth(): Promise<{
  connected: boolean;
  mode: 'redis' | 'memory-fallback';
  latencyMs: number | null;
}> {
  const client = getRedisClient();
  if (!client) {
    return { connected: false, mode: 'memory-fallback', latencyMs: null };
  }
  const start = Date.now();
  try {
    const ok = await ensureConnected(client);
    if (!ok) {
      return { connected: false, mode: 'memory-fallback', latencyMs: null };
    }
    await client.ping();
    return { connected: true, mode: 'redis', latencyMs: Date.now() - start };
  } catch {
    return { connected: false, mode: 'memory-fallback', latencyMs: null };
  }
}
