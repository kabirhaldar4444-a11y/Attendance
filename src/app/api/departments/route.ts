import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession, canAccessDepartment, writeAuditLog } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { departmentSchema } from '@/lib/validation';
import { cacheGet, cacheSet, invalidateOrgCaches } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';
import { HARDCODED_SUPERADMIN_ID } from '@/lib/superadmin-auth';

export async function GET() {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ departments: [], supabaseConfigured: false });
  }
  const { session } = auth;
  const cacheKey = `dept:org:${session.organizationId}:list`;
  const cached = await cacheGet<unknown[]>(cacheKey);

  const admin = await getSupabaseDbClient();
  let departments = cached;

  if (!departments) {
    const [{ data, error }, { data: empCounts }] = await Promise.all([
      admin
        .from('departments')
        .select('*, head:profiles!fk_departments_head(id, full_name, email)')
        .eq('organization_id', session.organizationId)
        .is('deleted_at', null)
        .order('name', { ascending: true }),
      admin
        .from('employees')
        .select('department_id')
        .eq('organization_id', session.organizationId)
        .is('deleted_at', null),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const countMap = new Map<string, number>();
    for (const row of empCounts ?? []) {
      if (row.department_id) {
        countMap.set(row.department_id, (countMap.get(row.department_id) ?? 0) + 1);
      }
    }

    departments = (data ?? []).map((d) => ({
      ...d,
      employeeCount: countMap.get(d.id) ?? 0,
    }));
    await cacheSet(cacheKey, departments, 60);
  }

  const scoped = (departments as { id: string }[]).filter((d) =>
    session.role === 'superadmin' || session.role === 'admin'
      ? canAccessDepartment(session, d.id)
      : d.id === session.departmentId
  );

  return NextResponse.json({ departments: scoped });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin', 'admin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          'Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured on the server.',
      },
      { status: 503 }
    );
  }
  if (session.userId === HARDCODED_SUPERADMIN_ID) {
    return NextResponse.json(
      {
        error:
          'Super Admin local bootstrap mode cannot write to Supabase. Run supabase/master_schema.sql in Supabase SQL Editor and sign out & sign back in.',
      },
      { status: 400 }
    );
  }
  const body = await request.json();
  const parsed = departmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  const { data, error } = await admin
    .from('departments')
    .insert({
      organization_id: session.organizationId,
      name: parsed.data.name,
      code: parsed.data.code,
      description: parsed.data.description || null,
      head_id: parsed.data.headId || null,
      is_active: parsed.data.isActive,
    })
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
      action: 'department.created',
      entityType: 'departments',
      entityId: data.id,
      newData: data,
    }),
  ]);

  return NextResponse.json({ ok: true, department: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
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
  const id = String(body.id || '');
  if (!id) {
    return NextResponse.json({ error: 'Department id is required.' }, { status: 400 });
  }

  if (!canAccessDepartment(session, id)) {
    return NextResponse.json({ error: 'Forbidden: Outside your department scope.' }, { status: 403 });
  }

  const parsed = departmentSchema.partial().safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  const updates: Record<string, unknown> = {};
  if (parsed.data.name) updates.name = parsed.data.name;
  if (parsed.data.code) updates.code = parsed.data.code;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.headId !== undefined) updates.head_id = parsed.data.headId || null;
  if (parsed.data.isActive !== undefined) updates.is_active = parsed.data.isActive;

  const { data, error } = await admin
    .from('departments')
    .update(updates)
    .eq('id', id)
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
      action: 'department.updated',
      entityType: 'departments',
      entityId: id,
      newData: updates,
    }),
  ]);

  return NextResponse.json({ ok: true, department: data });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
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
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') || '';
  if (!id) {
    return NextResponse.json({ error: 'Department id is required.' }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data: oldDept } = await db
    .from('departments')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (!oldDept) {
    return NextResponse.json({ error: 'Department not found.' }, { status: 404 });
  }

  const { error } = await db
    .from('departments')
    .update({ deleted_at: new Date().toISOString(), is_active: false })
    .eq('id', id);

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
      action: 'department.superadmin_deleted',
      entityType: 'departments',
      entityId: id,
      oldData: oldDept,
    }),
  ]);

  return NextResponse.json({ ok: true });
}

