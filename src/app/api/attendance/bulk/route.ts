import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { bulkAttendanceSchema } from '@/lib/validation';
import { checkRateLimit } from '@/lib/rate-limit';
import { invalidateOrgCaches } from '@/lib/redis';

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin', 'staff'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  if (session.role === 'staff' && !session.canAssistAttendance) {
    return NextResponse.json(
      { error: 'Forbidden: Staff account does not have attendance assistance permission.' },
      { status: 403 }
    );
  }

  const rl = await checkRateLimit('att:bulk', session.userId, 20, 60);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many bulk operations. Slow down.' }, { status: 429 });
  }

  const body = await request.json();
  const parsed = bulkAttendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  const { data, error } = await admin.rpc('rpc_bulk_mark_attendance', {
    p_actor_id: session.userId,
    p_employee_ids: parsed.data.employeeIds,
    p_work_date: parsed.data.workDate,
    p_status: parsed.data.status,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true, summary: data });
}

