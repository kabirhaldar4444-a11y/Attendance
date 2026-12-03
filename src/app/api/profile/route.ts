import { NextResponse, type NextRequest } from 'next/server';
import { buildJwtInputFromDb, requireApiSession } from '@/lib/rbac';
import { getSupabaseDbClient } from '@/lib/supabase/admin';
import { invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured, serverEnv } from '@/lib/env';
import { isSecureRequest } from '@/lib/request-url';
import { HARDCODED_SUPERADMIN_ID } from '@/lib/superadmin-auth';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  getJwtCookieOptions,
  signAccessJwt,
  signRefreshJwt,
} from '@/lib/jwt';

export async function GET() {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  if (!isSupabaseConfigured() || session.userId === HARDCODED_SUPERADMIN_ID) {
    return NextResponse.json({
      profile: {
        id: session.userId,
        email: session.email,
        full_name: session.fullName,
        phone: '',
        role: session.role,
        onboarding_status: session.onboardingStatus,
        address: '',
        emergency_contact: '',
        bio: '',
        date_of_birth: '',
      },
      employee: null,
    });
  }

  const admin = await getSupabaseDbClient();

  let profileRes = await admin
    .from('profiles')
    .select(
      'id, email, full_name, phone, avatar_url, role, onboarding_status, address, emergency_contact, bio, date_of_birth, last_login_at'
    )
    .eq('id', session.userId)
    .maybeSingle();

  if (profileRes.error && (profileRes.error.code === '42703' || profileRes.error.message.includes('column'))) {
    profileRes = (await admin
      .from('profiles')
      .select('id, email, full_name, phone, avatar_url, role, onboarding_status, last_login_at')
      .eq('id', session.userId)
      .maybeSingle()) as typeof profileRes;
  }

  if (profileRes.error) {
    return NextResponse.json({ error: profileRes.error.message }, { status: 400 });
  }

  const { data: empData, error: empError } = await admin
    .from('employees')
    .select(
      `*, profiles:profiles!employees_profile_id_fkey!inner(id, email, full_name, phone, avatar_url, role, onboarding_status), departments(id, name, code), shifts(id, name, start_time, end_time), manager:profiles!employees_reporting_manager_id_fkey(id, full_name, email)`
    )
    .eq('profile_id', session.userId)
    .is('deleted_at', null)
    .maybeSingle();

  if (empError) {
    return NextResponse.json({ error: empError.message }, { status: 400 });
  }

  return NextResponse.json({
    profile: profileRes.data,
    employee: empData,
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireApiSession();
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { session } = auth;

  if (!isSupabaseConfigured() || session.userId === HARDCODED_SUPERADMIN_ID) {
    return NextResponse.json(
      { error: 'Bootstrap local Super Admin profile is read-only. Sign in with a Supabase database account.' },
      { status: 400 }
    );
  }

  const body = await request.json();

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : undefined;
  const phone = typeof body.phone === 'string' ? body.phone.trim() : undefined;
  const address = typeof body.address === 'string' ? body.address.trim() : undefined;
  const emergencyContact =
    typeof body.emergencyContact === 'string' ? body.emergencyContact.trim() : undefined;
  const bio = typeof body.bio === 'string' ? body.bio.trim() : undefined;
  const dateOfBirth = typeof body.dateOfBirth === 'string' ? body.dateOfBirth.trim() : undefined;
  const branchLocation =
    typeof body.branchLocation === 'string' ? body.branchLocation.trim() : undefined;
  const designation = typeof body.designation === 'string' ? body.designation.trim() : undefined;

  const coreUpdates: Record<string, unknown> = {};
  if (fullName !== undefined) {
    if (fullName.length < 2) {
      return NextResponse.json({ error: 'Full name must be at least 2 characters.' }, { status: 400 });
    }
    coreUpdates.full_name = fullName;
  }
  if (phone !== undefined) coreUpdates.phone = phone || null;

  const extendedUpdates: Record<string, unknown> = { ...coreUpdates };
  if (address !== undefined) extendedUpdates.address = address || null;
  if (emergencyContact !== undefined) extendedUpdates.emergency_contact = emergencyContact || null;
  if (bio !== undefined) extendedUpdates.bio = bio || null;
  if (dateOfBirth !== undefined) extendedUpdates.date_of_birth = dateOfBirth || null;

  const hasEmpUpdates =
    (session.role === 'superadmin' || session.role === 'admin') &&
    (branchLocation !== undefined || (designation && designation.length >= 2));

  if (Object.keys(extendedUpdates).length === 0 && !hasEmpUpdates) {
    return NextResponse.json({ error: 'No valid personal fields provided.' }, { status: 400 });
  }

  const admin = await getSupabaseDbClient();
  let extendedSkipped = false;

  if (Object.keys(extendedUpdates).length > 0) {
    const updateRes = await admin.from('profiles').update(extendedUpdates).eq('id', session.userId);
    if (updateRes.error) {
      if (
        (updateRes.error.code === '42703' || updateRes.error.code === 'PGRST204' || updateRes.error.message.includes('column')) &&
        Object.keys(coreUpdates).length > 0
      ) {
        const fallbackRes = await admin.from('profiles').update(coreUpdates).eq('id', session.userId);
        if (fallbackRes.error) {
          return NextResponse.json({ error: fallbackRes.error.message }, { status: 400 });
        }
        extendedSkipped = true;
      } else {
        return NextResponse.json({ error: updateRes.error.message }, { status: 400 });
      }
    }
  }

  if (hasEmpUpdates) {
    const empUpdates: Record<string, unknown> = {};
    if (branchLocation !== undefined) empUpdates.branch_location = branchLocation || 'Headquarters';
    if (designation && designation.length >= 2) empUpdates.designation = designation;
    if (Object.keys(empUpdates).length > 0) {
      await admin.from('employees').update(empUpdates).eq('profile_id', session.userId);
    }
  }

  await Promise.all([
    invalidateUserRbacCache(session.userId),
    invalidateOrgCaches(session.organizationId),
  ]);

  const response = NextResponse.json({
    ok: true,
    extendedSkipped,
    message: extendedSkipped
      ? 'Name and phone updated. Re-run supabase/master_schema.sql in SQL Editor to persist address/DOB/bio columns.'
      : 'Profile details updated.',
  });

  const jwtInput = await buildJwtInputFromDb(session.userId);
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
