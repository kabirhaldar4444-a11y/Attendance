import { NextResponse } from 'next/server';
import { getCurrentSession, getDestinationForUser } from '@/lib/rbac';
import { getRedisHealth } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    user: session,
    destination: getDestinationForUser(session),
  });
}

export async function HEAD() {
  const redis = await getRedisHealth();
  return NextResponse.json({
    ok: true,
    supabaseConfigured: isSupabaseConfigured(),
    redis,
  });
}

