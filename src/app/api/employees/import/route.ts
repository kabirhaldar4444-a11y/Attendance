import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseAdminClient, getSupabaseDbClient } from '@/lib/supabase/admin';
import { isSupabaseConfigured, isSupabaseAdminConfigured } from '@/lib/env';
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
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          'Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured on the server.',
      },
      { status: 503 }
    );
  }

  const { session } = auth;
  const body = await request.json();
  const rows: ImportRow[] = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0 || rows.length > 200) {
    return NextResponse.json({ error: 'Provide between 1 and 200 employee rows.' }, { status: 400 });
  }

  const useAdmin = isSupabaseAdminConfigured();
  const db = useAdmin ? getSupabaseAdminClient() : await getSupabaseDbClient();
  const { data: departments } = await db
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
    const email = row.email.trim().toLowerCase();
    const fullName = row.fullName.trim();
    const tempPassword = `Pulse#${Math.random().toString(36).slice(2, 10)}9`;
    const deptId =
      (row.departmentCode && deptByCode.get(row.departmentCode.trim().toUpperCase())) ||
      fallbackDeptId;

    if (useAdmin) {
      const admin = getSupabaseAdminClient();
      const { data: authUser, error } = await admin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, phone: row.phone || null },
      });
      if (error || !authUser.user) {
        failed += 1;
        continue;
      }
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
    } else {
      const { error } = await db.rpc('rpc_admin_create_employee_account', {
        p_actor_id: session.userId,
        p_email: email,
        p_password: tempPassword,
        p_full_name: fullName,
        p_phone: row.phone || null,
        p_department_id: deptId || null,
        p_designation: row.designation || 'Associate',
        p_role: 'employee',
      });
      if (error) {
        failed += 1;
        continue;
      }
      created += 1;
    }
  }

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true, created, failed });
}

