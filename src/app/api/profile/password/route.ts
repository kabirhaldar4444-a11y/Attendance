import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { buildJwtInputFromDb, requireApiSession, writeAuditLog } from '@/lib/rbac';
import { updateOwnPasswordSchema } from '@/lib/validation';
import { invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';
import { isSecureRequest } from '@/lib/request-url';
import { HARDCODED_SUPERADMIN_ID } from '@/lib/superadmin-auth';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  getJwtCookieOptions,
  signAccessJwt,
  signRefreshJwt,
} from '@/lib/jwt';
import { serverEnv } from '@/lib/env';

export async function POST(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  if (session.userId === HARDCODED_SUPERADMIN_ID) {
    return NextResponse.json(
      {
        error:
          'Local bootstrap Super Admin uses environment credentials. Sign in with the database Super Admin account to manage password in Supabase.',
      },
      { status: 400 }
    );
  }

  const body = await request.json();
  const parsed = updateOwnPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { currentPassword, newPassword } = parsed.data;
  const supabase = await createSupabaseServerClient();

  const { data: verifyData, error: verifyErr } = await supabase.auth.signInWithPassword({
    email: session.email,
    password: currentPassword,
  });

  if (verifyErr || !verifyData.user) {
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 401 });
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 400 });
  }

  const db = await getSupabaseDbClient();
  const { data: prof } = await db
    .from('profiles')
    .select('session_version')
    .eq('id', session.userId)
    .maybeSingle();

  await db
    .from('profiles')
    .update({ session_version: (prof?.session_version ?? 1) + 1 })
    .eq('id', session.userId);

  await invalidateUserRbacCache(session.userId);

  await writeAuditLog({
    organizationId: session.organizationId,
    actorId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: 'profile.password_updated',
    entityType: 'profiles',
    entityId: session.userId,
  });

  const jwtInput = await buildJwtInputFromDb(session.userId);
  const response = NextResponse.json({
    ok: true,
    message: 'Your password has been updated.',
  });

  if (jwtInput) {
    const secureCookie = isSecureRequest(request);
    const [{ token: accessToken }, { token: refreshToken }] = await Promise.all([
      signAccessJwt(jwtInput),
      signRefreshJwt(jwtInput),
    ]);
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
  }

  return response;
}

