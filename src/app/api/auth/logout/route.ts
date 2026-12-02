import { NextResponse, type NextRequest } from 'next/server';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  verifyAccessJwt,
  verifyRefreshJwt,
} from '@/lib/jwt';
import { invalidateUserRbacCache, revokeTokenJti } from '@/lib/redis';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { serverEnv, isSupabaseConfigured } from '@/lib/env';

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_JWT_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_JWT_COOKIE)?.value;

  const accessClaims = accessToken ? await verifyAccessJwt(accessToken) : null;
  const refreshClaims = refreshToken ? await verifyRefreshJwt(refreshToken) : null;

  const tasks: Promise<unknown>[] = [];

  if (accessClaims?.jti) {
    tasks.push(revokeTokenJti(accessClaims.jti, serverEnv.jwtAccessTtlSeconds));
  }
  if (refreshClaims?.jti) {
    tasks.push(revokeTokenJti(refreshClaims.jti, serverEnv.jwtRefreshTtlSeconds));
  }
  const userId = accessClaims?.sub || refreshClaims?.sub;
  if (userId) {
    tasks.push(invalidateUserRbacCache(userId));
  }

  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      tasks.push(supabase.auth.signOut());
    } catch {
      // Ignore if session already expired
    }
  }

  await Promise.allSettled(tasks);

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(ACCESS_JWT_COOKIE);
  response.cookies.delete(REFRESH_JWT_COOKIE);
  return response;
}

