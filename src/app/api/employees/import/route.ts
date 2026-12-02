import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { invalidateOrgCaches } from '@/lib/redis';

interface ImportRow {
  fullName: string;
  email: string;
  phone?: string;
  designation?: string;
  departmentCode?: string;
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();
  const rows: ImportRow[] = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0 || rows.length > 200) {
    return NextResponse.json({ error: 'Provide between 1 and 200 employee rows.' }, { status: 400 });
  }

  const admin = getSupabaseAdminClient();
  const { data: departments } = await admin
    .from('departments')
    .select('id, code')
    .eq('organization_id', session.organizationId);

  const deptByCode = new Map<string, string>(
    (departments ?? []).map((d) => [d.code.toUpperCase(), d.id])
  );
  const fallbackDeptId = departments?.[0]?.id;

  let created = 0;
  let failed = 0;

  for (const row of rows) {
    if (!row.email || !row.fullName) {
      failed += 1;
      continue;
    }
    const tempPassword = `Pulse#${Math.random().toString(36).slice(2, 10)}9`;
    const { data: authUser, error } = await admin.auth.admin.createUser({
      email: row.email.trim().toLowerCase(),
      password: tempPassword,
      email_confirm: true,
      user_metadata: { full_name: row.fullName.trim(), phone: row.phone || null },
    });
    if (error || !authUser.user) {
      failed += 1;
      continue;
    }
    const deptId =
      (row.departmentCode && deptByCode.get(row.departmentCode.trim().toUpperCase())) ||
      fallbackDeptId;
    if (deptId) {
      await admin.rpc('rpc_assign_and_activate_employee', {
        p_actor_id: session.userId,
        p_target_profile_id: authUser.user.id,
        p_department_id: deptId,
        p_designation: row.designation || 'Associate',
        p_role: 'employee',
      });
    }
    created += 1;
  }

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true, created, failed });
}

