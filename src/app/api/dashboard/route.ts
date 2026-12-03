import { NextResponse } from 'next/server';
import { format, subDays } from 'date-fns';
import { requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { cacheGet, cacheSet, getRedisHealth } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';
import { HARDCODED_SUPERADMIN_ID } from '@/lib/superadmin-auth';

export async function GET() {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const redisHealth = await getRedisHealth();
  const isSunday = new Date().getDay() === 0;
  const fallbackHoliday = isSunday
    ? { isHoliday: true, isSunday: true, name: 'Sunday Weekly Holiday' }
    : { isHoliday: false, isSunday: false, name: null };

  if (!isSupabaseConfigured() || session.userId === HARDCODED_SUPERADMIN_ID) {
    const missingEnv = !isSupabaseConfigured();
    return NextResponse.json({
      supabaseConfigured: !missingEnv,
      bootstrapMode: true,
      bootstrapReason: missingEnv ? 'missing_env_vars' : 'schema_or_auth_missing',
      todayHoliday: fallbackHoliday,
      stats: {
        totalEmployees: 0,
        totalAdmins: 1,
        totalDepartments: 0,
        presentToday: 0,
        absentToday: 0,
        onLeaveToday: 0,
        lateToday: 0,
        onBreakNow: 0,
        attendancePct: 0,
        pendingLeaves: 0,
        pendingOnboarding: 0,
      },
      pieDistribution: [
        { name: 'Present', value: 0, color: '#0d9466' },
        { name: 'Late', value: 0, color: '#c26d06' },
        { name: 'On Leave', value: 0, color: '#6c52f5' },
        { name: 'Absent', value: 0, color: '#d9264e' },
      ],
      hoverDetails: {
        presentList: [],
        lateList: [],
        leaveList: [],
        breakList: [],
      },
      trend: [],
      deptBreakdown: [],
      cacheHit: false,
      redis: redisHealth,
    });
  }

  const admin = await getSupabaseDbClient();
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const fourteenDaysAgoStr = format(subDays(new Date(), 13), 'yyyy-MM-dd');

  const cacheKey =
    session.role === 'employee'
      ? `dash:emp:${session.userId}:${todayStr}`
      : `dash:org:${session.organizationId}:${session.role}:${session.departmentId || 'all'}:${todayStr}`;

  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, supabaseConfigured: true, cacheHit: true, redis: redisHealth });
  }

  const holidayPromise = admin
    .from('holidays')
    .select('name, is_optional')
    .eq('organization_id', session.organizationId)
    .eq('holiday_date', todayStr)
    .maybeSingle();

  const settingsPromise = admin
    .from('company_settings')
    .select('max_break_minutes, weekly_offs')
    .eq('organization_id', session.organizationId)
    .maybeSingle();

  const resolveHolidayAndSettings = (
    holidayRec: { name: string; is_optional?: boolean } | null,
    settingsRec: { max_break_minutes?: number; weekly_offs?: number[] } | null
  ) => {
    const weeklyOffs: number[] = settingsRec?.weekly_offs ?? [0];
    const isWeeklyOff = isSunday || weeklyOffs.includes(new Date().getDay());
    const todayHoliday = holidayRec
      ? { isHoliday: true, isSunday, name: holidayRec.name as string }
      : isWeeklyOff
      ? { isHoliday: true, isSunday: true, name: 'Sunday Weekly Holiday' }
      : { isHoliday: false, isSunday: false, name: null };
    const maxBreakMinutes: number = settingsRec?.max_break_minutes ?? 60;
    return { todayHoliday, maxBreakMinutes };
  };

  if (session.role === 'employee') {
    const [
      { data: holidayRec },
      { data: settingsRec },
      { data: todayRec },
      { data: todayBreaks },
      { data: recentRecs },
      { data: balances },
      { data: pendingLeaves },
    ] = await Promise.all([
      holidayPromise,
      settingsPromise,
      admin
        .from('attendance')
        .select('*, approver:profiles!attendance_approved_by_fkey(full_name)')
        .eq('employee_id', session.employeeId ?? '')
        .eq('work_date', todayStr)
        .maybeSingle(),
      admin
        .from('attendance_breaks')
        .select('*')
        .eq('employee_id', session.employeeId ?? '')
        .eq('work_date', todayStr)
        .order('break_start_at', { ascending: false }),
      admin
        .from('attendance')
        .select('*')
        .eq('employee_id', session.employeeId ?? '')
        .order('work_date', { ascending: false })
        .limit(30),
      admin
        .from('leave_balances')
        .select('*, leave_types(name, code)')
        .eq('employee_id', session.employeeId ?? '')
        .eq('year', new Date().getFullYear()),
      admin
        .from('leave_applications')
        .select('*, leave_types(name)')
        .eq('employee_id', session.employeeId ?? '')
        .eq('status', 'pending'),
    ]);

    const { todayHoliday, maxBreakMinutes } = resolveHolidayAndSettings(holidayRec, settingsRec);
    const recs = recentRecs ?? [];
    const presentDays = recs.filter((r) => ['present', 'late', 'half_day'].includes(r.status)).length;
    const monthlyPct = recs.length > 0 ? Math.round((presentDays / recs.length) * 100) : 0;

    const payload = {
      todayHoliday,
      maxBreakMinutes,
      todayAttendance: todayRec,
      todayBreaks: todayBreaks ?? [],
      recentAttendance: recs.slice(0, 10),
      leaveBalances: balances ?? [],
      pendingLeaves: pendingLeaves ?? [],
      monthlyAttendancePct: monthlyPct,
    };

    await cacheSet(cacheKey, payload, 20);
    return NextResponse.json({ ...payload, supabaseConfigured: true, cacheHit: false, redis: redisHealth });
  }

  const deptScopeIds =
    session.role === 'superadmin'
      ? null
      : session.scopedDepartmentIds.length > 0
      ? session.scopedDepartmentIds
      : session.role === 'staff' && session.departmentId
      ? [session.departmentId]
      : null;

  let empQuery = admin
    .from('employees')
    .select('id, profile_id, employee_code, department_id, employment_status, profiles:profiles!employees_profile_id_fkey!inner(full_name, role, onboarding_status, is_active)')
    .eq('organization_id', session.organizationId)
    .is('deleted_at', null);

  if (deptScopeIds) {
    empQuery = empQuery.in('department_id', deptScopeIds);
  }

  let attQuery = admin
    .from('attendance')
    .select('id, employee_id, department_id, work_date, check_in_at, status, approval_status, is_late, working_minutes, total_break_minutes')
    .eq('organization_id', session.organizationId)
    .gte('work_date', fourteenDaysAgoStr)
    .lte('work_date', todayStr);

  if (deptScopeIds) {
    attQuery = attQuery.in('department_id', deptScopeIds);
  }

  let leaveQuery = admin
    .from('leave_applications')
    .select('id, status, department_id')
    .eq('organization_id', session.organizationId)
    .eq('status', 'pending');

  if (deptScopeIds) {
    leaveQuery = leaveQuery.in('department_id', deptScopeIds);
  }

  const [
    { data: holidayRec },
    { data: settingsRec },
    { data: employees },
    { data: departments },
    { data: attendanceRows },
    { data: pendingLeaves },
    { data: todayBreaks },
    { count: pendingCount },
  ] = await Promise.all([
    holidayPromise,
    settingsPromise,
    empQuery,
    admin
      .from('departments')
      .select('id, name, code')
      .eq('organization_id', session.organizationId)
      .is('deleted_at', null),
    attQuery,
    leaveQuery,
    admin
      .from('attendance_breaks')
      .select('employee_id, break_type, break_start_at, break_end_at, duration_minutes, notes')
      .eq('organization_id', session.organizationId)
      .eq('work_date', todayStr)
      .order('break_start_at', { ascending: false }),
    admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', session.organizationId)
      .eq('onboarding_status', 'pending_assignment'),
  ]);

  const { todayHoliday } = resolveHolidayAndSettings(holidayRec, settingsRec);

  const empNameMap = new Map<string, string>();
  const empCodeMap = new Map<string, string>();
  const empProfileMap = new Map<string, string>();
  const deptNameMap = new Map<string, string>();
  for (const d of departments ?? []) {
    deptNameMap.set(d.id, d.name);
  }
  const activeEmployees = (employees ?? []).filter(
    (e: { id: string; employee_code?: string; profile_id?: string; profiles: { full_name: string; onboarding_status: string; is_active: boolean; role: string } | { full_name: string; onboarding_status: string; is_active: boolean; role: string }[] }) => {
      const p = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
      if (p?.full_name) empNameMap.set(e.id, p.full_name);
      if (e.employee_code) empCodeMap.set(e.id, e.employee_code);
      if (e.profile_id) empProfileMap.set(e.id, e.profile_id);
      return p?.is_active && p?.onboarding_status === 'active';
    }
  );

  const adminCount = (employees ?? []).filter(
    (e: { profiles: { role: string } | { role: string }[] }) => {
      const p = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
      return p?.role === 'admin' || p?.role === 'superadmin';
    }
  ).length;

  const todayRows = (attendanceRows ?? []).filter((r) => r.work_date === todayStr);
  const presentRows = todayRows.filter((r) => ['present', 'late', 'half_day'].includes(r.status));
  const lateRows = todayRows.filter((r) => r.is_late || r.status === 'late');
  const leaveRows = todayRows.filter((r) => r.status === 'on_leave');
  const presentToday = presentRows.length;
  const lateToday = lateRows.length;
  const onLeaveToday = leaveRows.length;
  const absentToday = Math.max(0, activeEmployees.length - presentToday - onLeaveToday);
  const attendancePct =
    activeEmployees.length > 0 ? Math.round((presentToday / activeEmployees.length) * 100) : 0;

  const activeBreaks = (todayBreaks ?? []).filter((b) => !b.break_end_at);
  const pendingAttendanceApprovals = (attendanceRows ?? [])
    .filter((r) => (r.approval_status || 'pending') === 'pending')
    .slice(0, 15)
    .map((r) => ({
      id: r.id,
      employeeId: r.employee_id,
      employeeProfileId: empProfileMap.get(r.employee_id) || null,
      employeeName: empNameMap.get(r.employee_id) || 'Employee',
      employeeCode: empCodeMap.get(r.employee_id) || '',
      departmentName: (r.department_id && deptNameMap.get(r.department_id)) || '—',
      workDate: r.work_date,
      checkInAt: r.check_in_at,
      status: r.status,
    }));

  const trendMap = new Map<string, { date: string; present: number; late: number; leave: number }>();
  for (let i = 13; i >= 0; i--) {
    const d = format(subDays(new Date(), i), 'yyyy-MM-dd');
    trendMap.set(d, { date: format(subDays(new Date(), i), 'MMM dd'), present: 0, late: 0, leave: 0 });
  }
  for (const row of attendanceRows ?? []) {
    const entry = trendMap.get(row.work_date);
    if (!entry) continue;
    if (row.status === 'present' || row.status === 'half_day') entry.present += 1;
    if (row.status === 'late') entry.late += 1;
    if (row.status === 'on_leave') entry.leave += 1;
  }

  const deptBreakdown = (departments ?? []).map((d) => {
    const deptEmps = activeEmployees.filter((e) => e.department_id === d.id).length;
    const deptPresent = todayRows.filter(
      (r) => r.department_id === d.id && ['present', 'late', 'half_day'].includes(r.status)
    ).length;
    return {
      id: d.id,
      name: d.name,
      code: d.code,
      totalEmployees: deptEmps,
      presentToday: deptPresent,
      rate: deptEmps > 0 ? Math.round((deptPresent / deptEmps) * 100) : 0,
    };
  });

  const payload = {
    todayHoliday,
    stats: {
      totalEmployees: activeEmployees.length,
      totalAdmins: adminCount,
      totalDepartments: (departments ?? []).length,
      presentToday,
      absentToday,
      onLeaveToday,
      lateToday,
      onBreakNow: activeBreaks.length,
      attendancePct,
      pendingLeaves: (pendingLeaves ?? []).length,
      pendingOnboarding: pendingCount ?? 0,
    },
    pieDistribution: [
      { name: 'On-Time Present', value: Math.max(0, presentToday - lateToday), color: '#0d9466' },
      { name: 'Late Arrivals', value: lateToday, color: '#c26d06' },
      { name: 'On Leave', value: onLeaveToday, color: '#6c52f5' },
      { name: 'Absent', value: absentToday, color: '#d9264e' },
    ],
    hoverDetails: {
      presentList: presentRows.slice(0, 6).map((r) => empNameMap.get(r.employee_id) || 'Employee'),
      lateList: lateRows.slice(0, 6).map((r) => empNameMap.get(r.employee_id) || 'Employee'),
      leaveList: leaveRows.slice(0, 6).map((r) => empNameMap.get(r.employee_id) || 'Employee'),
      breakList: (todayBreaks ?? []).slice(0, 6).map((b) => ({
        name: empNameMap.get(b.employee_id) || 'Employee',
        breakType: b.break_type || 'main_break',
        notes: b.notes || '',
        start: b.break_start_at,
        end: b.break_end_at,
        duration: b.duration_minutes,
      })),
    },
    trend: Array.from(trendMap.values()),
    deptBreakdown,
    pendingAttendanceApprovals,
  };

  await cacheSet(cacheKey, payload, 20);
  return NextResponse.json({ ...payload, supabaseConfigured: true, cacheHit: false, redis: redisHealth });
}
