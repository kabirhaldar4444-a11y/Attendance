import { NextResponse, type NextRequest } from 'next/server';
import { format, subDays } from 'date-fns';
import { requireApiSession, canAccessDepartment } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { cacheGet, cacheSet } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      records: [],
      leaves: [],
      total: 0,
      page: 1,
      totalPages: 1,
      supabaseConfigured: false,
    });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);

  const reportType = searchParams.get('type') || 'monthly';
  const startDate = searchParams.get('startDate') || format(subDays(new Date(), 30), 'yyyy-MM-dd');
  const endDate = searchParams.get('endDate') || format(new Date(), 'yyyy-MM-dd');
  const departmentId = searchParams.get('departmentId') || '';
  const employeeId = searchParams.get('employeeId') || '';
  const search = searchParams.get('q')?.trim().toLowerCase() || '';
  const fetchAll = searchParams.get('all') === 'true';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') || '25')));

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const scopeSig =
    session.role === 'superadmin'
      ? 'all'
      : `${session.role}:${session.departmentId || ''}:${session.scopedDepartmentIds.join(',')}`;
  const cacheKey = `rep:org:${session.organizationId}:${scopeSig}:${reportType}:${startDate}:${endDate}:${departmentId}:${employeeId}:${search}:${fetchAll}:${page}:${pageSize}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cacheHit: true });
  }

  const includeAbsentTargetDate =
    startDate === endDate
      ? startDate
      : todayStr >= startDate && todayStr <= endDate
      ? todayStr
      : null;

  const admin = await getSupabaseDbClient();
  let attQuery = admin
    .from('attendance')
    .select(
      `*, employees!inner(id, employee_code, designation, profiles:profiles!employees_profile_id_fkey!inner(full_name, email, role)), departments(id, name, code)`
    )
    .eq('organization_id', session.organizationId)
    .gte('work_date', startDate)
    .lte('work_date', endDate)
    .order('work_date', { ascending: false })
    .limit(1500);

  if (departmentId) {
    if (!canAccessDepartment(session, departmentId)) {
      return NextResponse.json({ error: 'Forbidden: Department outside scope.' }, { status: 403 });
    }
    attQuery = attQuery.eq('department_id', departmentId);
  }
  if (employeeId) {
    attQuery = attQuery.eq('employee_id', employeeId);
  }

  let empQuery = admin
    .from('employees')
    .select(
      'id, employee_code, designation, profile_id, department_id, shift_id, profiles:profiles!employees_profile_id_fkey!inner(full_name, email, role, onboarding_status, is_active), departments(id, name, code)'
    )
    .eq('organization_id', session.organizationId)
    .is('deleted_at', null);

  if (departmentId) empQuery = empQuery.eq('department_id', departmentId);
  if (employeeId) empQuery = empQuery.eq('id', employeeId);

  const shouldSynthesizeAbsent =
    Boolean(includeAbsentTargetDate) && ['daily', 'weekly', 'monthly', 'absent'].includes(reportType);

  const [{ data: records, error }, empRes, leaveRes] = await Promise.all([
    attQuery,
    shouldSynthesizeAbsent ? empQuery : Promise.resolve({ data: [], error: null }),
    reportType === 'leave'
      ? admin
          .from('leave_applications')
          .select(
            `*, leave_types(name, code), departments(name), employees!inner(employee_code, profiles:profiles!employees_profile_id_fkey!inner(full_name, email))`
          )
          .eq('organization_id', session.organizationId)
          .gte('start_date', startDate)
          .lte('end_date', endDate)
      : Promise.resolve({ data: [] }),
  ]);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const allRows = [...(records ?? [])];
  if (shouldSynthesizeAbsent && includeAbsentTargetDate && !empRes.error) {
    const recordedOnTarget = new Set(
      allRows.filter((r) => r.work_date === includeAbsentTargetDate).map((r) => r.employee_id)
    );
    for (const emp of empRes.data ?? []) {
      const prof = Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles;
      if (!prof?.is_active || prof.onboarding_status !== 'active') continue;
      if (prof.role === 'admin' || prof.role === 'superadmin') continue;
      if (!canAccessDepartment(session, emp.department_id)) continue;
      if (recordedOnTarget.has(emp.id)) continue;

      const deptObj = Array.isArray(emp.departments) ? emp.departments[0] : emp.departments;
      allRows.push({
        id: `unmarked:${emp.id}:${includeAbsentTargetDate}`,
        organization_id: session.organizationId,
        employee_id: emp.id,
        department_id: emp.department_id,
        shift_id: emp.shift_id,
        work_date: includeAbsentTargetDate,
        check_in_at: null,
        check_out_at: null,
        working_minutes: 0,
        total_break_minutes: 0,
        short_break_minutes: 0,
        overtime_minutes: 0,
        status: 'absent',
        is_late: false,
        is_early_departure: false,
        approval_status: 'pending',
        notes: null,
        task_assigned: null,
        is_virtual_absent: true,
        employees: {
          id: emp.id,
          employee_code: emp.employee_code,
          designation: emp.designation,
          profiles: { full_name: prof.full_name, email: prof.email },
        },
        departments: deptObj ?? null,
      });
    }
  }

  const scoped = allRows.filter((r) => {
    const emp = r.employees as
      | {
          employee_code?: string;
          profiles?:
            | { full_name?: string; email?: string; role?: string }
            | { full_name?: string; email?: string; role?: string }[];
        }
      | undefined;
    const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
    if (prof?.role === 'admin' || prof?.role === 'superadmin') return false;
    if (!canAccessDepartment(session, r.department_id)) return false;
    if (reportType === 'late' && !r.is_late) return false;
    if (reportType === 'early' && !r.is_early_departure) return false;
    if (reportType === 'overtime' && !(r.overtime_minutes > 0)) return false;
    if (reportType === 'absent' && r.status !== 'absent') return false;
    if (search) {
      const hay = `${prof?.full_name || ''} ${prof?.email || ''} ${emp?.employee_code || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = scoped.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = fetchAll
    ? scoped
    : scoped.slice((safePage - 1) * pageSize, safePage * pageSize);

  const leaves: unknown[] =
    reportType === 'leave'
      ? (leaveRes.data ?? []).filter((l) => canAccessDepartment(session, l.department_id))
      : [];

  const payload = {
    reportType,
    startDate,
    endDate,
    records: pagedRecords,
    leaves,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
  await cacheSet(cacheKey, payload, 20);
  return NextResponse.json(payload);
}

