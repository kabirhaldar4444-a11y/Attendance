import { NextResponse, type NextRequest } from 'next/server';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { requireApiSession, canAccessDepartment, writeAuditLog } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { leaveApplySchema, leaveReviewSchema } from '@/lib/validation';
import { invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      leaveTypes: [],
      balances: [],
      applications: [],
      total: 0,
      page: 1,
      totalPages: 1,
      supabaseConfigured: false,
    });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get('status') || 'all';
  const deptFilter = searchParams.get('departmentId') || '';
  const search = searchParams.get('q')?.trim().toLowerCase() || '';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') || '20')));

  const admin = await getSupabaseDbClient();
  const currentYear = new Date().getFullYear();

  const [{ data: leaveTypes }, { data: balances }] = await Promise.all([
    admin
      .from('leave_types')
      .select('*')
      .eq('organization_id', session.organizationId)
      .eq('is_active', true),
    session.employeeId
      ? admin
          .from('leave_balances')
          .select('*, leave_types(id, name, code, is_paid)')
          .eq('employee_id', session.employeeId)
          .eq('year', currentYear)
      : Promise.resolve({ data: [] }),
  ]);

  let appQuery = admin
    .from('leave_applications')
    .select(
      `*, leave_types(id, name, code), departments(id, name, code), employees!inner(id, employee_code, profile_id, profiles:profiles!employees_profile_id_fkey!inner(full_name, email))`
    )
    .eq('organization_id', session.organizationId)
    .order('created_at', { ascending: false })
    .limit(500);

  if (session.role === 'employee') {
    appQuery = appQuery.eq('employee_id', session.employeeId ?? '');
  }
  if (statusFilter !== 'all') {
    appQuery = appQuery.eq('status', statusFilter);
  }
  if (deptFilter) {
    appQuery = appQuery.eq('department_id', deptFilter);
  }

  const { data: applications, error } = await appQuery;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const scopedApps = (applications ?? []).filter((app) => {
    const allowed =
      session.role === 'employee'
        ? app.employee_id === session.employeeId
        : canAccessDepartment(session, app.department_id);
    if (!allowed) return false;
    if (search) {
      const emp = app.employees as { employee_code?: string; profiles?: { full_name?: string; email?: string } | { full_name?: string; email?: string }[] } | undefined;
      const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
      const hay = `${prof?.full_name || ''} ${prof?.email || ''} ${emp?.employee_code || ''} ${app.reason || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = scopedApps.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedApps = scopedApps.slice((safePage - 1) * pageSize, safePage * pageSize);

  return NextResponse.json({
    leaveTypes: leaveTypes ?? [],
    balances: balances ?? [],
    applications: pagedApps,
    total,
    page: safePage,
    pageSize,
    totalPages,
  });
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
  const parsed = leaveApplySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { leaveTypeId, startDate, endDate, reason, documentUrl } = parsed.data;
  const totalDays = differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1;
  if (totalDays <= 0) {
    return NextResponse.json({ error: 'End date must be on or after start date.' }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  const year = parseISO(startDate).getFullYear();

  const { data: balance } = await admin
    .from('leave_balances')
    .select('*')
    .eq('employee_id', session.employeeId)
    .eq('leave_type_id', leaveTypeId)
    .eq('year', year)
    .maybeSingle();

  if (balance) {
    const remaining = Number(balance.allocated_days) - Number(balance.used_days) - Number(balance.pending_days);
    if (remaining < totalDays) {
      return NextResponse.json(
        { error: `Insufficient leave balance (${remaining} days remaining).` },
        { status: 400 }
      );
    }
  }

  const { data: application, error } = await admin
    .from('leave_applications')
    .insert({
      organization_id: session.organizationId,
      employee_id: session.employeeId,
      department_id: session.departmentId,
      leave_type_id: leaveTypeId,
      start_date: startDate,
      end_date: endDate,
      total_days: totalDays,
      reason,
      document_url: documentUrl || null,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (balance) {
    await admin
      .from('leave_balances')
      .update({ pending_days: Number(balance.pending_days) + totalDays })
      .eq('id', balance.id);
  }

  await Promise.all([
    invalidateUserRbacCache(session.userId),
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'leave.applied',
      entityType: 'leave_applications',
      entityId: application.id,
      newData: application,
    }),
  ]);

  return NextResponse.json({ ok: true, application }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();
  const admin = await getSupabaseDbClient();

  // Employee cancels own pending leave
  if (body.action === 'cancel') {
    const applicationId = String(body.applicationId || '');
    const { data: app } = await admin
      .from('leave_applications')
      .select('*')
      .eq('id', applicationId)
      .eq('employee_id', session.employeeId ?? '')
      .eq('status', 'pending')
      .maybeSingle();

    if (!app) {
      return NextResponse.json({ error: 'Pending leave application not found.' }, { status: 404 });
    }

    await admin.from('leave_applications').update({ status: 'cancelled' }).eq('id', applicationId);

    const year = parseISO(app.start_date).getFullYear();
    const { data: bal } = await admin
      .from('leave_balances')
      .select('*')
      .eq('employee_id', app.employee_id)
      .eq('leave_type_id', app.leave_type_id)
      .eq('year', year)
      .maybeSingle();

    if (bal) {
      await admin
        .from('leave_balances')
        .update({ pending_days: Math.max(0, Number(bal.pending_days) - Number(app.total_days)) })
        .eq('id', bal.id);
    }

    await Promise.all([
      invalidateUserRbacCache(session.userId),
      invalidateOrgCaches(session.organizationId),
    ]);
    return NextResponse.json({ ok: true });
  }

  // Super Admin or authorized Admin reviews leave atomically via RPC
  const parsed = leaveReviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { data, error } = await admin.rpc('rpc_review_leave_application', {
    p_actor_id: session.userId,
    p_application_id: parsed.data.applicationId,
    p_decision: parsed.data.decision,
    p_comments: parsed.data.comments ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true, application: data });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const applicationId = searchParams.get('id') || '';
  if (!applicationId) {
    return NextResponse.json({ error: 'Leave application id is required.' }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data: app } = await db
    .from('leave_applications')
    .select('*')
    .eq('id', applicationId)
    .maybeSingle();

  if (!app) {
    return NextResponse.json({ error: 'Leave application not found.' }, { status: 404 });
  }

  if (app.status === 'pending') {
    const year = parseISO(app.start_date).getFullYear();
    const { data: bal } = await db
      .from('leave_balances')
      .select('*')
      .eq('employee_id', app.employee_id)
      .eq('leave_type_id', app.leave_type_id)
      .eq('year', year)
      .maybeSingle();

    if (bal) {
      await db
        .from('leave_balances')
        .update({ pending_days: Math.max(0, Number(bal.pending_days) - Number(app.total_days)) })
        .eq('id', bal.id);
    }
  }

  const { error } = await db.from('leave_applications').delete().eq('id', applicationId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await Promise.all([
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: 'superadmin',
      action: 'leave.superadmin_deleted',
      entityType: 'leave_applications',
      entityId: applicationId,
      oldData: app,
    }),
  ]);

  return NextResponse.json({ ok: true });
}

