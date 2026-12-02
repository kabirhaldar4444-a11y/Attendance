import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession, writeAuditLog } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { cacheGet, cacheSet, invalidateOrgCaches } from '@/lib/redis';
import { companySettingsSchema, holidaySchema } from '@/lib/validation';
import { isSupabaseConfigured } from '@/lib/env';

export async function GET() {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ settings: null, shifts: [], holidays: [], supabaseConfigured: false });
  }
  const { session } = auth;
  const cacheKey = `settings:org:${session.organizationId}`;
  const cached = await cacheGet<Record<string, unknown>>(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cacheHit: true });
  }

  const admin = await getSupabaseDbClient();
  const [{ data: settings }, { data: shifts }, { data: holidays }] = await Promise.all([
    admin
      .from('company_settings')
      .select('*')
      .eq('organization_id', session.organizationId)
      .maybeSingle(),
    admin
      .from('shifts')
      .select('*')
      .eq('organization_id', session.organizationId)
      .order('start_time', { ascending: true }),
    admin
      .from('holidays')
      .select('*')
      .eq('organization_id', session.organizationId)
      .order('holiday_date', { ascending: true }),
  ]);

  const payload = {
    settings,
    shifts: shifts ?? [],
    holidays: holidays ?? [],
  };
  await cacheSet(cacheKey, payload, 120);
  return NextResponse.json({ ...payload, cacheHit: false });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const body = await request.json();
  const parsed = companySettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  const { data: oldSettings } = await admin
    .from('company_settings')
    .select('*')
    .eq('organization_id', session.organizationId)
    .maybeSingle();

  const { data, error } = await admin
    .from('company_settings')
    .update({ ...parsed.data, updated_by: session.userId })
    .eq('organization_id', session.organizationId)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await Promise.all([
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'settings.updated',
      entityType: 'company_settings',
      entityId: data.id,
      oldData: oldSettings,
      newData: data,
    }),
  ]);

  return NextResponse.json({ ok: true, settings: data });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const isShiftAction = ['shift', 'update_shift', 'delete_shift'].includes(body.kind);
  const auth = await requireApiSession({
    allowedRoles: isShiftAction ? ['superadmin', 'admin'] : ['superadmin'],
  });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  const admin = await getSupabaseDbClient();

  if (body.kind === 'shift') {
    const { data, error } = await admin
      .from('shifts')
      .insert({
        organization_id: session.organizationId,
        name: String(body.name || 'Custom Shift').trim(),
        start_time: String(body.startTime || '09:00:00'),
        end_time: String(body.endTime || '18:00:00'),
        grace_period_minutes: Number(body.gracePeriodMinutes ?? 15),
        half_day_minutes: Number(body.halfDayMinutes ?? 240),
        full_day_minutes: Number(body.fullDayMinutes ?? 480),
        is_default: Boolean(body.isDefault),
      })
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await invalidateOrgCaches(session.organizationId);
    return NextResponse.json({ ok: true, shift: data }, { status: 201 });
  }

  if (body.kind === 'update_shift' && body.id) {
    const updates: Record<string, unknown> = {};
    if (body.name) updates.name = String(body.name).trim();
    if (body.startTime) updates.start_time = String(body.startTime);
    if (body.endTime) updates.end_time = String(body.endTime);
    if (body.gracePeriodMinutes !== undefined) updates.grace_period_minutes = Number(body.gracePeriodMinutes);
    if (body.halfDayMinutes !== undefined) updates.half_day_minutes = Number(body.halfDayMinutes);
    if (body.fullDayMinutes !== undefined) updates.full_day_minutes = Number(body.fullDayMinutes);
    if (typeof body.isDefault === 'boolean') updates.is_default = body.isDefault;

    const { data, error } = await admin
      .from('shifts')
      .update(updates)
      .eq('id', body.id)
      .eq('organization_id', session.organizationId)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await Promise.all([
      invalidateOrgCaches(session.organizationId),
      writeAuditLog({
        organizationId: session.organizationId,
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'shift.updated',
        entityType: 'shifts',
        entityId: String(body.id),
        newData: updates,
      }),
    ]);
    return NextResponse.json({ ok: true, shift: data });
  }

  if (body.kind === 'delete_shift' && body.id) {
    const { error } = await admin
      .from('shifts')
      .delete()
      .eq('id', body.id)
      .eq('organization_id', session.organizationId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await Promise.all([
      invalidateOrgCaches(session.organizationId),
      writeAuditLog({
        organizationId: session.organizationId,
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'shift.deleted',
        entityType: 'shifts',
        entityId: String(body.id),
      }),
    ]);
    return NextResponse.json({ ok: true });
  }

  if (body.kind === 'delete_holiday' && body.id) {
    await admin.from('holidays').delete().eq('id', body.id).eq('organization_id', session.organizationId);
    await invalidateOrgCaches(session.organizationId);
    return NextResponse.json({ ok: true });
  }

  if (body.kind === 'bulk_holidays' && Array.isArray(body.holidays)) {
    const validRows = body.holidays
      .filter((h: { name?: string; holidayDate?: string }) => h.name && /^\d{4}-\d{2}-\d{2}$/.test(String(h.holidayDate || '')))
      .slice(0, 366)
      .map((h: { name: string; holidayDate: string; isOptional?: boolean; description?: string }) => ({
        organization_id: session.organizationId,
        name: String(h.name).trim().slice(0, 100),
        holiday_date: h.holidayDate,
        is_optional: Boolean(h.isOptional),
        description: h.description ? String(h.description).trim().slice(0, 240) : null,
      }));

    if (validRows.length === 0) {
      return NextResponse.json({ error: 'No valid holiday rows (requires name and YYYY-MM-DD date).' }, { status: 400 });
    }

    const { data, error } = await admin
      .from('holidays')
      .upsert(validRows, { onConflict: 'organization_id,holiday_date,name', ignoreDuplicates: true })
      .select();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await Promise.all([
      invalidateOrgCaches(session.organizationId),
      writeAuditLog({
        organizationId: session.organizationId,
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'holiday.bulk_uploaded',
        entityType: 'holidays',
        newData: { count: validRows.length },
      }),
    ]);

    return NextResponse.json({ ok: true, inserted: data?.length ?? validRows.length }, { status: 201 });
  }

  const parsed = holidaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { data, error } = await admin
    .from('holidays')
    .insert({
      organization_id: session.organizationId,
      name: parsed.data.name,
      holiday_date: parsed.data.holidayDate,
      is_optional: parsed.data.isOptional,
      description: parsed.data.description || null,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await Promise.all([
    invalidateOrgCaches(session.organizationId),
    writeAuditLog({
      organizationId: session.organizationId,
      actorId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: 'holiday.created',
      entityType: 'holidays',
      entityId: data.id,
      newData: data,
    }),
  ]);

  return NextResponse.json({ ok: true, holiday: data }, { status: 201 });
}

