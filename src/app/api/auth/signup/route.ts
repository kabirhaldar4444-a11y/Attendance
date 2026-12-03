import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { signupSchema } from '@/lib/validation';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  getJwtCookieOptions,
  signAccessJwt,
  signRefreshJwt,
} from '@/lib/jwt';
import { buildJwtInputFromDb } from '@/lib/rbac';
import { invalidateOrgCaches } from '@/lib/redis';
import { serverEnv, isSupabaseConfigured } from '@/lib/env';
import { getAppOrigin, isSecureRequest } from '@/lib/request-url';

export async function POST(request: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: 'Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured on the server.' },
        { status: 503 }
      );
    }

    const body = await request.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid signup details.' },
        { status: 400 }
      );
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const rl = await checkRateLimit('auth:signup', ip, 6, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many signup requests. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const { fullName, email, phone, password } = parsed.data;
    const supabase = await createSupabaseServerClient();

    const origin = getAppOrigin(request);
    const { data, error } = await supabase.auth.signUp({
      email: email.toLowerCase(),
      password,
      options: {
        emailRedirectTo: `${origin}/login/employee`,
        data: {
          full_name: fullName,
          phone: phone || null,
        },
      },
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (!data.user) {
      return NextResponse.json({ error: 'Unable to create account.' }, { status: 400 });
    }

    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in or reset your password.' },
        { status: 409 }
      );
    }

    // If Supabase email confirmation is enabled and no immediate session exists
    if (!data.session) {
      return NextResponse.json({
        ok: true,
        requiresEmailConfirm: true,
        message:
          'Account created! Please verify your email, then sign in. Your account will show the Welcome screen until Admin assigns your department.',
      });
    }

    // Immediate session: mint JWT locked to pending_assignment -> /welcome
    const jwtInput = await buildJwtInputFromDb(data.user.id);
    if (!jwtInput) {
      return NextResponse.json({
        ok: true,
        requiresEmailConfirm: false,
        redirectTo: '/login/employee',
      });
    }

    const [{ token: accessToken }, { token: refreshToken }] = await Promise.all([
      signAccessJwt(jwtInput),
      signRefreshJwt(jwtInput),
      invalidateOrgCaches(jwtInput.orgId),
    ]);

    const response = NextResponse.json({
      ok: true,
      requiresEmailConfirm: false,
      redirectTo: '/welcome',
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
      { error: err instanceof Error ? err.message : 'Signup failed.' },
      { status: 500 }
    );
  }
}

