import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession, writeAuditLog } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { invalidateOrgCaches } from '@/lib/redis';

export async function GET() {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const admin = await getSupabaseDbClient();

  let query = admin
    .from('attendance_corrections')
    .select(
      `*, attendance(work_date, status, check_in_at, check_out_at), employees!inner(employee_code, profiles:profiles!employees_profile_id_fkey!inner(full_name, email))`
    )
    .eq('organization_id', session.organizationId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (session.role !== 'superadmin') {
    query = query.eq('employee_id', session.employeeId ?? '');
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ corrections: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  if (!session.employeeId) {
    return NextResponse.json({ error: 'Employee profile missing.' }, { status: 400 });
  }

  const body = await request.json();
  const attendanceId = String(body.attendanceId || '');
  const reason = String(body.reason || '').trim();
  if (!attendanceId || reason.length < 5) {
    return NextResponse.json(
      { error: 'Attendance record and reason (min 5 chars) are required.' },
      { status: 400 }
    );
  }

  const admin = await getSupabaseDbClient();
  const { data: att } = await admin
    .from('attendance')
    .select('id, employee_id')
    .eq('id', attendanceId)
    .eq('employee_id', session.employeeId)
    .maybeSingle();

  if (!att) {
    return NextResponse.json({ error: 'Attendance record not found.' }, { status: 404 });
  }

  const { data, error } = await admin
    .from('attendance_corrections')
    .insert({
      organization_id: session.organizationId,
      attendance_id: attendanceId,
      employee_id: session.employeeId,
      requested_status: body.requestedStatus || null,
      requested_check_in: body.requestedCheckIn || null,
      requested_check_out: body.requestedCheckOut || null,
      reason,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await writeAuditLog({
    organizationId: session.organizationId,
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'attendance.correction_requested',
    entityType: 'attendance_corrections',
    entityId: data.id,
    newData: data,
  });

  return NextResponse.json({ ok: true, correction: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();
  const correctionId = String(body.correctionId || '');
  const decision = body.decision === 'approved' ? 'approved' : 'rejected';

  const admin = await getSupabaseDbClient();
  const { data: corr } = await admin
    .from('attendance_corrections')
    .select('*')
    .eq('id', correctionId)
    .maybeSingle();

  if (!corr || corr.status !== 'pending') {
    return NextResponse.json({ error: 'Pending correction request not found.' }, { status: 404 });
  }

  if (decision === 'approved') {
    const { error: editErr } = await admin.rpc('rpc_superadmin_edit_attendance', {
      p_actor_id: session.userId,
      p_attendance_id: corr.attendance_id,
      p_status: corr.requested_status || 'present',
      p_check_in_at: corr.requested_check_in,
      p_check_out_at: corr.requested_check_out,
      p_notes: `Correction approved: ${corr.reason}`,
    });
    if (editErr) {
      return NextResponse.json({ error: editErr.message }, { status: 400 });
    }
  }

  await admin
    .from('attendance_corrections')
    .update({
      status: decision,
      reviewed_by: session.userId,
      reviewed_at: new Date().toISOString(),
      review_notes: body.reviewNotes || null,
    })
    .eq('id', correctionId);

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true });
}

