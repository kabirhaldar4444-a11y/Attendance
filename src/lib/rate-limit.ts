import { incrementCounter } from './redis';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
}

export async function checkRateLimit(
  bucket: string,
  identifier: string,
  limit = 20,
  windowSeconds = 60
): Promise<RateLimitResult> {
  const safeId = identifier.replace(/[^a-zA-Z0-9.:_-]/g, '_').slice(0, 120);
  const key = `rl:${bucket}:${safeId}`;
  const current = await incrementCounter(key, windowSeconds);

  return {
    allowed: current <= limit,
    remaining: Math.max(0, limit - current),
    limit,
    retryAfterSeconds: current > limit ? windowSeconds : 0,
  };
}

