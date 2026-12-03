import { after, NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSupabaseAdminClient, getSupabaseDbClient } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/rate-limit';
import { loginSchema } from '@/lib/validation';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  getJwtCookieOptions,
  signAccessJwt,
  signRefreshJwt,
  type IssueJwtInput,
} from '@/lib/jwt';
import { buildJwtInputFromDb, getDestinationForUser } from '@/lib/rbac';
import { serverEnv, isSupabaseConfigured, isSupabaseAdminConfigured } from '@/lib/env';
import { isSecureRequest } from '@/lib/request-url';
import {
  HARDCODED_SUPERADMIN_EMAIL,
  HARDCODED_SUPERADMIN_ID,
  getHardcodedSuperAdminSession,
  isHardcodedSuperAdminUsername,
  verifyHardcodedSuperAdmin,
} from '@/lib/superadmin-auth';
import { setCachedRbacUser } from '@/lib/redis';

async function resolveEmailFromIdentifier(identifier: string): Promise<{
  email: string | null;
  ambiguous?: boolean;
}> {
  const trimmed = identifier.trim();
  if (trimmed.includes('@')) {
    return { email: trimmed.toLowerCase() };
  }

  if (!isSupabaseConfigured()) {
    return { email: null };
  }

  // Known demo aliases when logging in without '@' even if service_role is not configured
  const demoMap: Record<string, string> = {
    admin: 'admin@pulseattend.local',
    employee1: 'employee1@pulseattend.local',
    employee2: 'employee2@pulseattend.local',
    'emp-1002': 'admin@pulseattend.local',
    'emp-1003': 'employee1@pulseattend.local',
    'emp-1004': 'employee2@pulseattend.local',
  };
  if (demoMap[trimmed.toLowerCase()]) {
    return { email: demoMap[trimmed.toLowerCase()] };
  }

  if (!isSupabaseAdminConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: rpcResolved, error: rpcErr } = await supabase.rpc('rpc_resolve_login_email', {
        p_identifier: trimmed,
      });
      if (!rpcErr && rpcResolved && typeof rpcResolved === 'object') {
        const resObj = rpcResolved as { email?: string | null; ambiguous?: boolean };
        if (resObj.ambiguous) return { email: null, ambiguous: true };
        if (resObj.email) return { email: String(resObj.email).toLowerCase() };
      }
    } catch {
      // Fallback gracefully if RPC is not deployed yet
    }
    return { email: null };
  }

  const admin = getSupabaseAdminClient();

  const [{ data: byCode }, { data: byName }] = await Promise.all([
    admin
      .from('employees')
      .select('profiles:profiles!employees_profile_id_fkey!inner(email)')
      .ilike('employee_code', trimmed)
      .is('deleted_at', null)
      .limit(2),
    admin
      .from('profiles')
      .select('email')
      .ilike('full_name', trimmed)
      .limit(2),
  ]);

  if (byCode && byCode.length === 1) {
    const prof = Array.isArray(byCode[0].profiles) ? byCode[0].profiles[0] : byCode[0].profiles;
    if (prof?.email) return { email: String(prof.email).toLowerCase() };
  }

  if (byName && byName.length > 1) {
    return { email: null, ambiguous: true };
  }
  if (byName && byName.length === 1 && byName[0].email) {
    return { email: String(byName[0].email).toLowerCase() };
  }

  return { email: null };
}

async function ensureDbSuperAdminOrFallback(): Promise<IssueJwtInput> {
  const fallbackSession = getHardcodedSuperAdminSession();
  const fallbackInput: IssueJwtInput = {
    userId: HARDCODED_SUPERADMIN_ID,
    email: HARDCODED_SUPERADMIN_EMAIL,
    fullName: 'Super Admin',
    role: 'superadmin',
    orgId: fallbackSession.organizationId,
    empId: null,
    deptId: null,
    onboardingStatus: 'active',
    isApproved: true,
    isActive: true,
    sessionVersion: 1,
  };

  if (!isSupabaseConfigured()) {
    await setCachedRbacUser(HARDCODED_SUPERADMIN_ID, fallbackSession);
    return fallbackInput;
  }

  try {
    // 1. If Service Role Key is available, ensure DB user & profile exist
    if (isSupabaseAdminConfigured()) {
      const admin = getSupabaseAdminClient();
      const { data: existingProfile } = await admin
        .from('profiles')
        .select('id')
        .eq('email', HARDCODED_SUPERADMIN_EMAIL)
        .maybeSingle();

      let userId = existingProfile?.id as string | undefined;
      if (!userId) {
        const { data: created } = await admin.auth.admin.createUser({
          email: HARDCODED_SUPERADMIN_EMAIL,
          password: 'Superadmin@05',
          email_confirm: true,
          user_metadata: { full_name: 'Super Admin' },
        });
        userId = created?.user?.id;
      }

      if (userId) {
        await admin
          .from('profiles')
          .update({
            role: 'superadmin',
            onboarding_status: 'active',
            is_approved: true,
            is_active: true,
            can_approve_leave: true,
            can_assist_attendance: true,
            last_login_at: new Date().toISOString(),
          })
          .eq('id', userId);

        const dbJwtInput = await buildJwtInputFromDb(userId);
        if (dbJwtInput) return dbJwtInput;
      }
    } else {
      // 2. Anon-key mode: sign into Supabase Auth as seeded superadmin so SSR client carries RLS session
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: HARDCODED_SUPERADMIN_EMAIL,
        password: 'Superadmin@05',
      });
      if (!error && data.user) {
        const dbJwtInput = await buildJwtInputFromDb(data.user.id);
        if (dbJwtInput) return dbJwtInput;
      }
    }
  } catch {
    // Fall back cleanly if SQL schema is not pasted into Supabase yet
  }

  await setCachedRbacUser(HARDCODED_SUPERADMIN_ID, fallbackSession);
  return fallbackInput;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid login input.' },
        { status: 400 }
      );
    }

    const { identifier, password } = parsed.data;
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const rl = await checkRateLimit('auth:login', `${ip}:${identifier.toLowerCase()}`, 12, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    // Hardcoded Super Admin check (server-side timing-safe verification)
    if (isHardcodedSuperAdminUsername(identifier)) {
      if (!verifyHardcodedSuperAdmin(identifier, password)) {
        return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
      }

      const jwtInput = await ensureDbSuperAdminOrFallback();
      const [{ token: accessToken }, { token: refreshToken }] = await Promise.all([
        signAccessJwt(jwtInput),
        signRefreshJwt(jwtInput),
      ]);

      const dbForLog = isSupabaseConfigured() ? await getSupabaseDbClient().catch(() => null) : null;
      after(async () => {
        if (!dbForLog) return;
        const actorId = jwtInput.userId === HARDCODED_SUPERADMIN_ID ? null : jwtInput.userId;
        await Promise.allSettled([
          actorId
            ? dbForLog.from('profiles').update({ last_login_at: new Date().toISOString() }).eq('id', actorId)
            : Promise.resolve(),
          dbForLog.from('audit_logs').insert({
            organization_id: jwtInput.orgId,
            actor_id: actorId,
            actor_email: jwtInput.email,
            actor_role: 'superadmin',
            action: 'auth.superadmin_login_success',
            entity_type: 'auth',
            new_data: { redirectTo: '/superadmin/dashboard' },
            ip_address: ip,
            user_agent: userAgent,
          }),
        ]);
      });

      const response = NextResponse.json({
        ok: true,
        redirectTo: '/superadmin/dashboard',
        user: {
          userId: jwtInput.userId,
          email: jwtInput.email,
          fullName: jwtInput.fullName,
          role: 'superadmin',
          onboardingStatus: 'active',
          isApproved: true,
        },
      });

      const secureCookie = isSecureRequest(request);
      response.cookies.set(
        ACCESS_JWT_COOKIE,
        accessToken,
        getJwtCookieOptions(serverEnv.jwtAccessTtlSeconds, secureCookie)
      );
      response.cookies.set(
        REFRESH_JWT_COOKIE,
        refreshToken,
        getJwtCookieOptions(serverEnv.jwtRefreshTtlSeconds, secureCookie)
      );

      return response;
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

    const resolved = await resolveEmailFromIdentifier(identifier);
    if (resolved.ambiguous) {
      return NextResponse.json(
        { error: 'Multiple users share that name. Please sign in with your email or Employee ID.' },
        { status: 409 }
      );
    }
    if (!resolved.email) {
      return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: resolved.email,
      password,
    });

    if (error || !data.user) {
      return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
    }

    const jwtInput = await buildJwtInputFromDb(data.user.id);
    if (!jwtInput) {
      return NextResponse.json(
        { error: 'User profile not initialized. Run supabase/master_schema.sql in Supabase SQL Editor.' },
        { status: 403 }
      );
    }

    if (!jwtInput.isActive) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: 'Your account has been deactivated. Contact your administrator.' },
        { status: 403 }
      );
    }

    const db = await getSupabaseDbClient();
    const [{ token: accessToken }, { token: refreshToken }] = await Promise.all([
      signAccessJwt(jwtInput),
      signRefreshJwt(jwtInput),
    ]);

    const redirectTo = getDestinationForUser({
      role: jwtInput.role,
      onboardingStatus: jwtInput.onboardingStatus,
      isApproved: jwtInput.isApproved,
      isActive: jwtInput.isActive,
      departmentId: jwtInput.deptId,
    });

    after(async () => {
      await Promise.allSettled([
        db
          .from('profiles')
          .update({ last_login_at: new Date().toISOString() })
          .eq('id', jwtInput.userId),
        db.from('audit_logs').insert({
          organization_id: jwtInput.orgId,
          actor_id: jwtInput.userId,
          actor_email: jwtInput.email,
          actor_role: jwtInput.role,
          action: 'auth.login_success',
          entity_type: 'auth',
          new_data: { redirectTo, role: jwtInput.role },
          ip_address: ip,
          user_agent: userAgent,
        }),
      ]);
    });

    const response = NextResponse.json({
      ok: true,
      redirectTo,
      user: {
        userId: jwtInput.userId,
        email: jwtInput.email,
        fullName: jwtInput.fullName,
        role: jwtInput.role,
        onboardingStatus: jwtInput.onboardingStatus,
        isApproved: jwtInput.isApproved,
      },
    });

    const secureCookie = isSecureRequest(request);
    response.cookies.set(
      ACCESS_JWT_COOKIE,
      accessToken,
      getJwtCookieOptions(serverEnv.jwtAccessTtlSeconds, secureCookie)
    );
    response.cookies.set(
      REFRESH_JWT_COOKIE,
      refreshToken,
      getJwtCookieOptions(serverEnv.jwtRefreshTtlSeconds, secureCookie)
    );

    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Login failed.' },
      { status: 500 }
    );
  }
}
