import { NextResponse } from 'next/server';
import { getRedisHealth } from '@/lib/redis';
import { isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/env';

export async function GET() {
  const redis = await getRedisHealth();
  return NextResponse.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseConfigured(),
    supabaseAdminConfigured: isSupabaseAdminConfigured(),
    redis,
  });
}

