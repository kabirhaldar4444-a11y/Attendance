import { NextResponse, type NextRequest } from 'next/server';
import { format, startOfMonth, startOfWeek, subDays } from 'date-fns';
import { requireApiSession, canAccessDepartment } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/rate-limit';
import { superadminEditAttendanceSchema } from '@/lib/validation';
import { cacheGet, cacheSet, invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      attendance: [],
      total: 0,
      page: 1,
      totalPages: 1,
      supabaseConfigured: false,
    });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);

  const range = searchParams.get('range') || 'today';
  const startParam = searchParams.get('startDate');
  const endParam = searchParams.get('endDate');
  const deptParam = searchParams.get('departmentId');
  const employeeParam = searchParams.get('employeeId');
  const statusParam = searchParams.get('status');
  const search = searchParams.get('q')?.trim().toLowerCase() || '';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') || '25')));

  const now = new Date();
  let startDate = format(now, 'yyyy-MM-dd');
  let endDate = startDate;

  if (range === 'yesterday') {
    startDate = format(subDays(now, 1), 'yyyy-MM-dd');
    endDate = startDate;
  } else if (range === 'week') {
    startDate = format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd');
  } else if (range === 'month') {
    startDate = format(startOfMonth(now), 'yyyy-MM-dd');
  } else if (range === 'custom' && startParam && endParam) {
    startDate = startParam;
    endDate = endParam;
  }

  const todayStr = format(now, 'yyyy-MM-dd');
  const scopeSig =
    session.role === 'superadmin'
      ? 'all'
      : `${session.role}:${session.employeeId || ''}:${session.departmentId || ''}:${session.scopedDepartmentIds.join(',')}`;
  const cacheKey = `att:org:${session.organizationId}:${scopeSig}:${startDate}:${endDate}:${deptParam || ''}:${employeeParam || ''}:${statusParam || ''}:${search}:${page}:${pageSize}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cacheHit: true });
  }

  const admin = await getSupabaseDbClient();
  let query = admin
    .from('attendance')
    .select(
      `*, approver:profiles!attendance_approved_by_fkey(full_name), employees!inner(id, employee_code, designation, profile_id, profiles:profiles!employees_profile_id_fkey!inner(full_name, email)), departments(id, name, code), attendance_breaks(id, break_type, break_start_at, break_end_at, duration_minutes, notes)`
    )
    .eq('organization_id', session.organizationId)
    .gte('work_date', startDate)
    .lte('work_date', endDate)
    .order('work_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);

  if (session.role === 'employee') {
    query = query.eq('employee_id', session.employeeId ?? '');
  } else if (employeeParam) {
    query = query.eq('employee_id', employeeParam);
  }

  if (deptParam) {
    if (!canAccessDepartment(session, deptParam)) {
      return NextResponse.json({ error: 'Forbidden: Department outside your scope.' }, { status: 403 });
    }
    query = query.eq('department_id', deptParam);
  }

  const targetAbsentDate =
    session.role !== 'employee'
      ? startDate === endDate
        ? startDate
        : todayStr >= startDate && todayStr <= endDate
        ? todayStr
        : null
      : null;

  let empQuery = admin
    .from('employees')
    .select(
      'id, employee_code, designation, profile_id, department_id, shift_id, profiles:profiles!employees_profile_id_fkey!inner(full_name, email, onboarding_status, is_active), departments(id, name, code)'
    )
    .eq('organization_id', session.organizationId)
    .is('deleted_at', null);

  if (employeeParam) empQuery = empQuery.eq('id', employeeParam);
  if (deptParam) empQuery = empQuery.eq('department_id', deptParam);

  const [{ data, error }, empRes] = await Promise.all([
    query,
    targetAbsentDate ? empQuery : Promise.resolve({ data: [], error: null }),
  ]);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const existingRows = data ?? [];
  const mergedRows = [...existingRows];

  if (targetAbsentDate && !empRes.error) {
    const recordedOnTarget = new Set(
      existingRows.filter((r) => r.work_date === targetAbsentDate).map((r) => r.employee_id)
    );
    for (const emp of empRes.data ?? []) {
      const prof = Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles;
      if (!prof?.is_active || prof.onboarding_status !== 'active') continue;
      if (!canAccessDepartment(session, emp.department_id)) continue;
      if (recordedOnTarget.has(emp.id)) continue;

      const deptObj = Array.isArray(emp.departments) ? emp.departments[0] : emp.departments;
      mergedRows.push({
        id: `unmarked:${emp.id}:${targetAbsentDate}`,
        organization_id: session.organizationId,
        employee_id: emp.id,
        department_id: emp.department_id,
        shift_id: emp.shift_id,
        work_date: targetAbsentDate,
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
        approved_by: null,
        approved_at: null,
        approval_notes: null,
        approver: null,
        marked_by: null,
        marked_via: 'not_marked',
        last_edited_by: null,
        last_edited_at: null,
        notes: null,
        created_at: `${targetAbsentDate}T00:00:00.000Z`,
        updated_at: `${targetAbsentDate}T00:00:00.000Z`,
        is_virtual_absent: true,
        employees: {
          id: emp.id,
          employee_code: emp.employee_code,
          designation: emp.designation,
          profile_id: emp.profile_id,
          profiles: {
            full_name: prof.full_name,
            email: prof.email,
          },
        },
        departments: deptObj ?? null,
        attendance_breaks: [],
      });
    }
  }

  const filtered = mergedRows.filter((row) => {
    const allowed =
      session.role === 'employee'
        ? row.employee_id === session.employeeId
        : canAccessDepartment(session, row.department_id);
    if (!allowed) return false;
    if (statusParam && statusParam !== 'all' && row.status !== statusParam) {
      return false;
    }
    if (search) {
      const emp = row.employees as { employee_code?: string; profiles?: { full_name?: string; email?: string } | { full_name?: string; email?: string }[] } | undefined;
      const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
      const hay = `${prof?.full_name || ''} ${prof?.email || ''} ${emp?.employee_code || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const attendance = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const payload = {
    attendance,
    startDate,
    endDate,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
  await cacheSet(cacheKey, payload, 15);
  return NextResponse.json(payload);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  const rl = await checkRateLimit('att:self', session.userId, 15, 60);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded. Please wait before retrying.' }, { status: 429 });
  }

  const body = await request.json();
  const action =
    body.action === 'check_out'
      ? 'check_out'
      : body.action === 'update_task'
      ? 'update_task'
      : body.action === 'start_break'
      ? 'start_break'
      : body.action === 'end_break'
      ? 'end_break'
      : 'check_in';
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 250) : null;
  const taskAssigned =
    typeof body.taskAssigned === 'string' ? body.taskAssigned.trim().slice(0, 15000) : null;
  const admin = await getSupabaseDbClient();

  if (action === 'check_in') {
    const { data, error } = await admin.rpc('rpc_employee_check_in', {
      p_actor_id: session.userId,
      p_notes: notes,
      p_location_meta: body.location ?? null,
      p_confirm_holiday_work: Boolean(body.confirmHolidayWork),
    });
    if (error) {
      if (error.message.startsWith('HOLIDAY_CONFIRM_REQUIRED:')) {
        const holidayName = error.message.split('HOLIDAY_CONFIRM_REQUIRED:')[1] || 'Holiday';
        return NextResponse.json(
          {
            requiresHolidayConfirm: true,
            holidayName,
            error: `Today is ${holidayName}. Confirm if you want to continue working.`,
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    await Promise.all([
      invalidateUserRbacCache(session.userId),
      invalidateOrgCaches(session.organizationId),
    ]);
    return NextResponse.json({ ok: true, attendance: data }, { status: 201 });
  }

  if (action === 'start_break') {
    const breakType = body.breakType === 'short_break' ? 'short_break' : 'main_break';
    const { data, error } = await admin.rpc('rpc_employee_start_break', {
      p_actor_id: session.userId,
      p_notes: notes,
      p_break_type: breakType,
    });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    await Promise.all([
      invalidateUserRbacCache(session.userId),
      invalidateOrgCaches(session.organizationId),
    ]);
    return NextResponse.json({ ok: true, breakRecord: data }, { status: 201 });
  }

  if (action === 'end_break') {
    const { data, error } = await admin.rpc('rpc_employee_end_break', {
      p_actor_id: session.userId,
    });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    await Promise.all([
      invalidateUserRbacCache(session.userId),
      invalidateOrgCaches(session.organizationId),
    ]);
    return NextResponse.json({ ok: true, breakRecord: data });
  }

  if (action === 'update_task') {
    const { data, error } = await admin.rpc('rpc_employee_update_task', {
      p_actor_id: session.userId,
      p_task_assigned: taskAssigned ?? '',
    });
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('Could not find the function')) {
        return NextResponse.json({ ok: true, pendingDbSync: true });
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    await Promise.all([
      invalidateUserRbacCache(session.userId),
      invalidateOrgCaches(session.organizationId),
    ]);
    return NextResponse.json({ ok: true, attendance: data });
  }

  let checkoutRes = await admin.rpc('rpc_employee_check_out', {
    p_actor_id: session.userId,
    p_notes: notes,
    p_task_assigned: taskAssigned,
  });

  if (
    checkoutRes.error &&
    (checkoutRes.error.code === 'PGRST202' ||
      checkoutRes.error.message.includes('Could not find the function'))
  ) {
    checkoutRes = await admin.rpc('rpc_employee_check_out', {
      p_actor_id: session.userId,
      p_notes: taskAssigned || notes,
    });
  }

  if (checkoutRes.error) {
    return NextResponse.json({ error: checkoutRes.error.message }, { status: 400 });
  }
  await Promise.all([
    invalidateUserRbacCache(session.userId),
    invalidateOrgCaches(session.organizationId),
  ]);
  return NextResponse.json({ ok: true, attendance: checkoutRes.data });
}

function toIsoOrNull(value?: string | null): string | null {
  if (!value) return null;
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  const body = await request.json();
  const parsed = superadminEditAttendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const payload = parsed.data;
  const checkInIso = payload.clearCheckIn ? null : toIsoOrNull(payload.checkInAt);
  const checkOutIso = payload.clearCheckOut ? null : toIsoOrNull(payload.checkOutAt);

  if (payload.checkInAt && !payload.clearCheckIn && !checkInIso) {
    return NextResponse.json({ error: 'Invalid check-in time format.' }, { status: 400 });
  }
  if (payload.checkOutAt && !payload.clearCheckOut && !checkOutIso) {
    return NextResponse.json({ error: 'Invalid check-out time format.' }, { status: 400 });
  }
  if (checkInIso && checkOutIso && new Date(checkOutIso) < new Date(checkInIso)) {
    return NextResponse.json({ error: 'Check-out time cannot be earlier than check-in time.' }, { status: 400 });
  }

  let normalizedBreaks:
    | {
        break_type: 'main_break' | 'short_break';
        break_start_at: string;
        break_end_at: string | null;
        duration_minutes: number;
        notes: string | null;
      }[]
    | undefined;

  if (payload.breaks) {
    try {
      normalizedBreaks = payload.breaks.map((b) => {
        const startIso = toIsoOrNull(b.break_start_at);
        const endIso = toIsoOrNull(b.break_end_at);
        if (!startIso) {
          throw new Error('Each break must have a valid start time.');
        }
        if (endIso && new Date(endIso) < new Date(startIso)) {
          throw new Error('Break end time cannot be earlier than break start time.');
        }
        const computedDur =
          typeof b.duration_minutes === 'number'
            ? Math.max(0, b.duration_minutes)
            : endIso
            ? Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000))
            : 0;
        return {
          break_type: b.break_type,
          break_start_at: startIso,
          break_end_at: endIso,
          duration_minutes: computedDur,
          notes: b.notes?.trim() || null,
        };
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Invalid break entry.' },
        { status: 400 }
      );
    }
  }

  const admin = await getSupabaseDbClient();

  let targetAttendanceId = payload.attendanceId;

  if (payload.attendanceId.startsWith('unmarked:')) {
    const [, parsedEmpId, parsedDate] = payload.attendanceId.split(':');
    const targetEmpId = payload.employeeId || parsedEmpId;
    const targetDate = payload.workDate || parsedDate;

    const { data: existingByEmpDate } = await admin
      .from('attendance')
      .select('id')
      .eq('employee_id', targetEmpId)
      .eq('work_date', targetDate)
      .maybeSingle();

    if (existingByEmpDate?.id) {
      targetAttendanceId = existingByEmpDate.id;
    } else {
      const { error: markErr } = await admin.rpc('rpc_bulk_mark_attendance', {
        p_actor_id: session.userId,
        p_employee_ids: [targetEmpId],
        p_work_date: targetDate,
        p_status: payload.status,
        p_notes: payload.notes ?? null,
      });
      if (markErr) {
        return NextResponse.json({ error: markErr.message }, { status: 400 });
      }
      const { data: createdRow, error: lookupErr } = await admin
        .from('attendance')
        .select('id')
        .eq('employee_id', targetEmpId)
        .eq('work_date', targetDate)
        .single();
      if (lookupErr || !createdRow) {
        return NextResponse.json(
          { error: lookupErr?.message || 'Could not materialize attendance row.' },
          { status: 400 }
        );
      }
      targetAttendanceId = createdRow.id;
    }
  }

  const { data: existing, error: existErr } = await admin
    .from('attendance')
    .select('id, organization_id, employee_id, work_date, check_in_at, check_out_at, working_minutes, total_break_minutes, short_break_minutes, overtime_minutes, is_late, is_early_departure, approval_status, employees(profile_id)')
    .eq('id', targetAttendanceId)
    .single();

  if (existErr || !existing) {
    return NextResponse.json({ error: existErr?.message || 'Attendance record not found.' }, { status: 404 });
  }

  const rpcAttempt = await admin.rpc('rpc_superadmin_edit_attendance', {
    p_actor_id: session.userId,
    p_attendance_id: targetAttendanceId,
    p_status: payload.status,
    p_check_in_at: checkInIso,
    p_check_out_at: checkOutIso,
    p_notes: payload.notes ?? null,
    p_work_date: payload.workDate ?? null,
    p_clear_check_in: Boolean(payload.clearCheckIn),
    p_clear_check_out: Boolean(payload.clearCheckOut),
    p_total_break_minutes: payload.totalBreakMinutes ?? null,
    p_short_break_minutes: payload.shortBreakMinutes ?? null,
    p_working_minutes: payload.workingMinutes ?? null,
    p_overtime_minutes: payload.overtimeMinutes ?? null,
    p_is_late: typeof payload.isLate === 'boolean' ? payload.isLate : null,
    p_is_early_departure:
      typeof payload.isEarlyDeparture === 'boolean' ? payload.isEarlyDeparture : null,
    p_approval_status: payload.approvalStatus ?? null,
    p_breaks: normalizedBreaks ?? null,
    p_task_assigned: payload.taskAssigned ?? null,
  });

  let updatedAttendance = rpcAttempt.data;

  if (rpcAttempt.error) {
    const isOldRpcSignature =
      rpcAttempt.error.code === 'PGRST202' ||
      rpcAttempt.error.message.includes('Could not find the function') ||
      rpcAttempt.error.message.includes('rpc_superadmin_edit_attendance');

    if (!isOldRpcSignature) {
      return NextResponse.json({ error: rpcAttempt.error.message }, { status: 400 });
    }

    // Legacy DB fallback: call 6-arg RPC for audit trail + apply full field updates via Super Admin RLS
    const legacyRpc = await admin.rpc('rpc_superadmin_edit_attendance', {
      p_actor_id: session.userId,
      p_attendance_id: targetAttendanceId,
      p_status: payload.status,
      p_check_in_at: checkInIso,
      p_check_out_at: checkOutIso,
      p_notes: payload.notes ?? null,
    });

    if (legacyRpc.error) {
      return NextResponse.json({ error: legacyRpc.error.message }, { status: 400 });
    }

    const resolvedCheckIn = payload.clearCheckIn
      ? null
      : checkInIso ?? existing.check_in_at;
    const resolvedCheckOut = payload.clearCheckOut
      ? null
      : checkOutIso ?? existing.check_out_at;

    const resolvedWorkDate = payload.workDate || existing.work_date;

    let mainBreakTotal = payload.totalBreakMinutes ?? existing.total_break_minutes ?? 0;
    let shortBreakTotal = payload.shortBreakMinutes ?? existing.short_break_minutes ?? 0;

    if (normalizedBreaks) {
      const { error: delBreakErr } = await admin
        .from('attendance_breaks')
        .delete()
        .eq('attendance_id', targetAttendanceId);
      if (delBreakErr) {
        return NextResponse.json({ error: delBreakErr.message }, { status: 400 });
      }
      if (normalizedBreaks.length > 0) {
        const { error: insBreakErr } = await admin.from('attendance_breaks').insert(
          normalizedBreaks.map((b) => ({
            organization_id: existing.organization_id,
            attendance_id: targetAttendanceId,
            employee_id: existing.employee_id,
            work_date: resolvedWorkDate,
            break_type: b.break_type,
            break_start_at: b.break_start_at,
            break_end_at: b.break_end_at,
            duration_minutes: b.duration_minutes,
            notes: b.notes,
          }))
        );
        if (insBreakErr) {
          return NextResponse.json({ error: insBreakErr.message }, { status: 400 });
        }
      }
      if (payload.totalBreakMinutes === undefined) {
        mainBreakTotal = normalizedBreaks
          .filter((b) => b.break_type === 'main_break')
          .reduce((acc, b) => acc + b.duration_minutes, 0);
      }
      if (payload.shortBreakMinutes === undefined) {
        shortBreakTotal = normalizedBreaks
          .filter((b) => b.break_type === 'short_break')
          .reduce((acc, b) => acc + b.duration_minutes, 0);
      }
    }

    let resolvedWorkingMins = existing.working_minutes ?? 0;
    if (typeof payload.workingMinutes === 'number') {
      resolvedWorkingMins = Math.max(0, payload.workingMinutes);
    } else if (resolvedCheckIn && resolvedCheckOut) {
      resolvedWorkingMins = Math.max(
        0,
        Math.floor((new Date(resolvedCheckOut).getTime() - new Date(resolvedCheckIn).getTime()) / 60000)
      );
    } else if (payload.clearCheckIn || payload.clearCheckOut) {
      resolvedWorkingMins = 0;
    }

    const updatePayload: Record<string, unknown> = {
      work_date: resolvedWorkDate,
      status: payload.status,
      check_in_at: resolvedCheckIn,
      check_out_at: resolvedCheckOut,
      working_minutes: resolvedWorkingMins,
      total_break_minutes: Math.max(0, mainBreakTotal),
      short_break_minutes: Math.max(0, shortBreakTotal),
      overtime_minutes: Math.max(0, payload.overtimeMinutes ?? existing.overtime_minutes ?? 0),
      is_late: typeof payload.isLate === 'boolean' ? payload.isLate : payload.status === 'late',
      is_early_departure:
        typeof payload.isEarlyDeparture === 'boolean'
          ? payload.isEarlyDeparture
          : existing.is_early_departure,
      last_edited_by: session.userId,
      last_edited_at: new Date().toISOString(),
    };

    if (payload.approvalStatus) {
      updatePayload.approval_status = payload.approvalStatus;
      if (payload.approvalStatus !== existing.approval_status) {
        updatePayload.approved_by =
          payload.approvalStatus === 'pending' ? null : session.userId;
        updatePayload.approved_at =
          payload.approvalStatus === 'pending' ? null : new Date().toISOString();
      }
    }
    if (payload.notes !== undefined) {
      updatePayload.notes = payload.notes?.trim() || null;
    }
    if (payload.taskAssigned !== undefined) {
      updatePayload.task_assigned = payload.taskAssigned?.trim() || null;
    }

    let patchRes = await admin
      .from('attendance')
      .update(updatePayload)
      .eq('id', targetAttendanceId)
      .select()
      .single();

    if (
      patchRes.error &&
      (patchRes.error.code === '42703' ||
        patchRes.error.code === 'PGRST204' ||
        patchRes.error.message.includes('task_assigned'))
    ) {
      delete updatePayload.task_assigned;
      if (payload.taskAssigned !== undefined && !payload.notes) {
        updatePayload.notes = payload.taskAssigned?.trim() || null;
      }
      patchRes = await admin
        .from('attendance')
        .update(updatePayload)
        .eq('id', targetAttendanceId)
        .select()
        .single();
    }

    if (patchRes.error) {
      return NextResponse.json({ error: patchRes.error.message }, { status: 400 });
    }
    updatedAttendance = patchRes.data;
  }

  const empRel = existing.employees as { profile_id?: string } | { profile_id?: string }[] | null;
  const empProfileId = Array.isArray(empRel) ? empRel[0]?.profile_id : empRel?.profile_id;

  await Promise.all([
    invalidateOrgCaches(session.organizationId),
    empProfileId ? invalidateUserRbacCache(empProfileId) : Promise.resolve(),
  ]);
  return NextResponse.json({ ok: true, attendance: updatedAttendance });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const { searchParams } = new URL(request.url);
  const attendanceId = searchParams.get('id') || '';
  if (!attendanceId) {
    return NextResponse.json({ error: 'Attendance id is required.' }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data, error } = await db.rpc('rpc_superadmin_delete_attendance', {
    p_actor_id: session.userId,
    p_attendance_id: attendanceId,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await invalidateOrgCaches(session.organizationId);
  return NextResponse.json({ ok: true, data });
}

