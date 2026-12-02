import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();

  const attendanceId = String(body.attendanceId || '');
  const decision = body.decision === 'rejected' ? 'rejected' : 'approved';
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 300) : null;

  if (!attendanceId) {
    return NextResponse.json({ error: 'attendanceId is required.' }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data, error } = await db.rpc('rpc_review_attendance_approval', {
    p_actor_id: session.userId,
    p_attendance_id: attendanceId,
    p_decision: decision,
    p_notes: notes,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await invalidateOrgCaches(session.organizationId);
  if (body.employeeProfileId) {
    await invalidateUserRbacCache(String(body.employeeProfileId));
  }

  return NextResponse.json({ ok: true, attendance: data });
}

