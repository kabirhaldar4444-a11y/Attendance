import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ logs: [], total: 0, page: 1, totalPages: 1, supabaseConfigured: false });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const actionFilter = searchParams.get('action') || '';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));
  const pageSize = 25;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = await getSupabaseDbClient();
  let query = admin
    .from('audit_logs')
    .select('*', { count: 'exact' })
    .eq('organization_id', session.organizationId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (actionFilter) {
    query = query.ilike('action', `%${actionFilter}%`);
  }

  const { data, count, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    logs: data ?? [],
    total: count ?? 0,
    page,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / pageSize)),
  });
}

