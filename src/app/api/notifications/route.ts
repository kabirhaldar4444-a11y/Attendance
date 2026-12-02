import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET() {
  const auth = await requireApiSession({ requireApproved: false });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ notifications: [] });
  }
  const { session } = auth;
  const admin = await getSupabaseDbClient();
  const { data } = await admin
    .from('notifications')
    .select('*')
    .eq('user_id', session.userId)
    .order('created_at', { ascending: false })
    .limit(20);

  return NextResponse.json({ notifications: data ?? [] });
}

export async function PATCH() {
  const auth = await requireApiSession({ requireApproved: false });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }
  const { session } = auth;
  const admin = await getSupabaseDbClient();
  await admin
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', session.userId)
    .eq('is_read', false);

  return NextResponse.json({ ok: true });
}

