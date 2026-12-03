import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession, canAccessDepartment, writeAuditLog } from '@/lib/rbac';
import { getSupabaseAdminClient, getSupabaseDbClient } from '@/lib/supabase/admin';
import { assignPendingUserSchema, createEmployeeSchema } from '@/lib/validation';
import { cacheGet, cacheSet, invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured, isSupabaseAdminConfigured } from '@/lib/env';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession({
    allowedRoles: ['superadmin', 'admin', 'staff'],
  });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      employees: [],
      total: 0,
      page: 1,
      totalPages: 1,
      supabaseConfigured: false,
    });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const search = searchParams.get('q')?.trim().toLowerCase() || '';
  const deptFilter = searchParams.get('departmentId') || '';
  const onboardingFilter = searchParams.get('onboarding') || 'all';
  const adminsOnly = searchParams.get('adminsOnly') === 'true';
  const fetchAll = searchParams.get('all') === 'true';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') || '20')));

  const scopeSig =
    session.role === 'superadmin'
      ? 'all'
      : `${session.role}:${session.departmentId || ''}:${session.scopedDepartmentIds.join(',')}`;
  const cacheKey = `emp:org:${session.organizationId}:${scopeSig}:${deptFilter}:${onboardingFilter}:${adminsOnly}:${fetchAll}:${search}:${page}:${pageSize}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cacheHit: true });
  }

  const admin = await getSupabaseDbClient();
  let query = admin
    .from('employees')
    .select(
      `*, profiles:profiles!employees_profile_id_fkey!inner(id, email, full_name, phone, role, onboarding_status, is_approved, is_active, can_approve_leave, can_assist_attendance, last_login_at), departments(id, name, code), shifts(id, name, start_time, end_time)`
    )
    .eq('organization_id', session.organizationId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  if (deptFilter) {
    query = query.eq('department_id', deptFilter);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const filtered = (data ?? []).filter((row) => {
    const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    if (!prof) return false;

    if (adminsOnly && prof.role !== 'admin' && prof.role !== 'superadmin') {
      return false;
    }

    if (onboardingFilter !== 'all' && prof.onboarding_status !== onboardingFilter) {
      return false;
    }

    if (session.role === 'staff') {
      if (prof.onboarding_status !== 'active' || !canAccessDepartment(session, row.department_id)) {
        return false;
      }
    } else if (session.role === 'admin') {
      if (row.department_id && !canAccessDepartment(session, row.department_id)) {
        return false;
      }
    }

    if (search) {
      const hay = `${prof.full_name} ${prof.email} ${row.employee_code} ${row.designation}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const employees = fetchAll
    ? filtered
    : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const payload = {
    employees,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
  await cacheSet(cacheKey, payload, 25);
  return NextResponse.json(payload);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  const body = await request.json();
  const parsed = createEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const input = parsed.data;
  if (session.role === 'admin' && input.role === 'admin') {
    return NextResponse.json(
      { error: 'Forbidden: Only Super Admin can create Admin accounts.' },
      { status: 403 }
    );
  }
  if (!canAccessDepartment(session, input.departmentId)) {
    return NextResponse.json(
      { error: 'Forbidden: You cannot create employees outside your department scope.' },
      { status: 403 }
    );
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

  const tempPassword = input.password || `Pulse#${Math.random().toString(36).slice(2, 10)}9`;

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();

    const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
      email: input.email.toLowerCase(),
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        full_name: input.fullName,
        phone: input.phone || null,
      },
    });

    if (authErr || !createdAuth.user) {
      return NextResponse.json({ error: authErr?.message || 'Failed to create auth user.' }, { status: 400 });
    }

    // Trigger created profile & shell employee; now assign department & activate atomically via RPC
    const { data: activated, error: rpcErr } = await admin.rpc('rpc_assign_and_activate_employee', {
      p_actor_id: session.userId,
      p_target_profile_id: createdAuth.user.id,
      p_department_id: input.departmentId,
      p_shift_id: input.shiftId || null,
      p_designation: input.designation,
      p_reporting_manager_id: input.reportingManagerId || null,
      p_role: input.role,
    });

    if (rpcErr) {
      return NextResponse.json({ error: rpcErr.message }, { status: 400 });
    }

    if (session.role === 'superadmin' && (input.canApproveLeave || input.canAssistAttendance)) {
      await admin
        .from('profiles')
        .update({
          can_approve_leave: Boolean(input.canApproveLeave),
          can_assist_attendance: Boolean(input.canAssistAttendance),
        })
        .eq('id', createdAuth.user.id);
    }

    if (input.branchLocation || input.joiningDate) {
      await admin
        .from('employees')
        .update({
          branch_location: input.branchLocation || 'Headquarters',
          joining_date: input.joiningDate || new Date().toISOString().slice(0, 10),
          employment_status: input.employmentStatus,
        })
        .eq('profile_id', createdAuth.user.id);
    }

    await invalidateOrgCaches(session.organizationId);
    await invalidateUserRbacCache(createdAuth.user.id);

    return NextResponse.json(
      { ok: true, data: activated, temporaryPassword: input.password ? undefined : tempPassword },
      { status: 201 }
    );
  }

  // Anon-key + SSR authenticated session mode: create user + profile + employee atomically via SECURITY DEFINER RPC
  const db = await getSupabaseDbClient();
  const { data: rpcCreated, error: rpcCreateErr } = await db.rpc('rpc_admin_create_employee_account', {
    p_actor_id: session.userId,
    p_email: input.email.toLowerCase(),
    p_password: tempPassword,
    p_full_name: input.fullName,
    p_phone: input.phone || null,
    p_department_id: input.departmentId,
    p_shift_id: input.shiftId || null,
    p_designation: input.designation,
    p_reporting_manager_id: input.reportingManagerId || null,
    p_role: input.role,
    p_can_approve_leave: session.role === 'superadmin' ? Boolean(input.canApproveLeave) : false,
    p_can_assist_attendance: session.role === 'superadmin' ? Boolean(input.canAssistAttendance) : false,
    p_branch_location: input.branchLocation || 'Headquarters',
    p_joining_date: input.joiningDate || new Date().toISOString().slice(0, 10),
    p_employment_status: input.employmentStatus,
  });

  if (rpcCreateErr) {
    const msg = rpcCreateErr.message || 'Failed to create employee.';
    if (msg.includes('rpc_admin_create_employee_account') || rpcCreateErr.code === 'PGRST202') {
      return NextResponse.json(
        {
          error:
            'Database function rpc_admin_create_employee_account is missing. Re-run the latest supabase/master_schema.sql in Supabase SQL Editor (or add SUPABASE_SERVICE_ROLE_KEY to server environment variables).',
        },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const createdProfileId = (rpcCreated as { profile?: { id?: string } } | null)?.profile?.id;
  await invalidateOrgCaches(session.organizationId);
  if (createdProfileId) {
    await invalidateUserRbacCache(createdProfileId);
  }

  return NextResponse.json(
    { ok: true, data: rpcCreated, temporaryPassword: input.password ? undefined : tempPassword },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();
  const admin = await getSupabaseDbClient();

  // Action 1: Assign department & activate a pending signup user
  if (body.action === 'assign_pending') {
    const parsed = assignPendingUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
    }
    const input = parsed.data;
    if (!canAccessDepartment(session, input.departmentId)) {
      return NextResponse.json({ error: 'Forbidden: Department outside your scope.' }, { status: 403 });
    }

    const { data, error } = await admin.rpc('rpc_assign_and_activate_employee', {
      p_actor_id: session.userId,
      p_target_profile_id: input.profileId,
      p_department_id: input.departmentId,
      p_shift_id: input.shiftId || null,
      p_designation: input.designation,
      p_reporting_manager_id: input.reportingManagerId || null,
      p_role: input.role || null,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await Promise.all([
      invalidateUserRbacCache(input.profileId),
      invalidateOrgCaches(session.organizationId),
    ]);

    return NextResponse.json({ ok: true, data });
  }

  // Action 2: Update existing employee / toggle active / change role (Super Admin only for role/admin edits)
  const targetProfileId = String(body.profileId || '');
  if (!targetProfileId) {
    return NextResponse.json({ error: 'profileId is required.' }, { status: 400 });
  }

  const { data: targetProfile } = await admin
    .from('profiles')
    .select('*, employees(*)')
    .eq('id', targetProfileId)
    .maybeSingle();

  if (!targetProfile) {
    return NextResponse.json({ error: 'Target employee not found.' }, { status: 404 });
  }

  if (session.role === 'admin') {
    if (targetProfile.role === 'superadmin' || targetProfile.role === 'admin') {
      return NextResponse.json({ error: 'Forbidden: Admin cannot modify Admin or Super Admin accounts.' }, { status: 403 });
    }
    if (body.role && ['superadmin', 'admin'].includes(body.role)) {
      return NextResponse.json({ error: 'Forbidden: Admin cannot elevate roles.' }, { status: 403 });
    }
  }

  const profileUpdates: Record<string, unknown> = {};
  if (typeof body.fullName === 'string') profileUpdates.full_name = body.fullName.trim();
  if (typeof body.phone === 'string') profileUpdates.phone = body.phone.trim();
  if (typeof body.isActive === 'boolean') {
    profileUpdates.is_active = body.isActive;
    profileUpdates.session_version = (targetProfile.session_version ?? 1) + 1;
  }
  if (session.role === 'superadmin') {
    if (body.role) {
      profileUpdates.role = body.role;
      profileUpdates.session_version = (targetProfile.session_version ?? 1) + 1;
    }
    if (typeof body.canApproveLeave === 'boolean') profileUpdates.can_approve_leave = body.canApproveLeave;
    if (typeof body.canAssistAttendance === 'boolean') profileUpdates.can_assist_attendance = body.canAssistAttendance;
  }

  if (Object.keys(profileUpdates).length > 0) {
    await admin.from('profiles').update(profileUpdates).eq('id', targetProfileId);
  }

  const empUpdates: Record<string, unknown> = {};
  if (body.departmentId) empUpdates.department_id = body.departmentId;
  if (body.shiftId !== undefined) empUpdates.shift_id = body.shiftId || null;
  if (typeof body.designation === 'string') empUpdates.designation = body.designation.trim();
  if (typeof body.employmentStatus === 'string') empUpdates.employment_status = body.employmentStatus;
  if (typeof body.branchLocation === 'string') empUpdates.branch_location = body.branchLocation.trim();
  if (body.reportingManagerId !== undefined) empUpdates.reporting_manager_id = body.reportingManagerId || null;

  if (Object.keys(empUpdates).length > 0) {
    await admin.from('employees').update(empUpdates).eq('profile_id', targetProfileId);
  }

  await Promise.all([
    invalidateUserRbacCache(targetProfileId),
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'employee.updated',
      entityType: 'employees',
      entityId: targetProfileId,
      newData: { profileUpdates, empUpdates },
    }),
  ]);

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const profileId = searchParams.get('profileId') || '';

  if (!profileId) {
    return NextResponse.json({ error: 'profileId is required.' }, { status: 400 });
  }
  if (profileId === session.userId) {
    return NextResponse.json({ error: 'You cannot delete your own active Super Admin account.' }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data: targetProfile } = await db
    .from('profiles')
    .select('id, email, role, session_version')
    .eq('id', profileId)
    .maybeSingle();

  if (!targetProfile) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }

  await db
    .from('employees')
    .update({
      deleted_at: new Date().toISOString(),
      employment_status: 'terminated',
    })
    .eq('profile_id', profileId);

  await db
    .from('profiles')
    .update({
      is_active: false,
      onboarding_status: 'offboarded',
      session_version: (targetProfile.session_version ?? 1) + 1,
    })
    .eq('id', profileId);

  if (isSupabaseAdminConfigured()) {
    try {
      await getSupabaseAdminClient().auth.admin.deleteUser(profileId);
    } catch {
      // Soft-delete already deactivated account
    }
  }

  await Promise.all([
    invalidateUserRbacCache(profileId),
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: 'superadmin',
      action: 'employee.superadmin_deleted',
      entityType: 'employees',
      entityId: profileId,
      oldData: targetProfile,
    }),
  ]);

  return NextResponse.json({ ok: true });
}

