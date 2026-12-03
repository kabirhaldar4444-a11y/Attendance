import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  signAccessJwt,
  verifyAccessJwt,
  verifyRefreshJwt,
  getJwtCookieOptions,
  type IssueJwtInput,
} from './jwt';
import {
  getCachedRbacUser,
  setCachedRbacUser,
  isTokenJtiRevoked,
  invalidateUserRbacCache,
} from './redis';
import { getSupabaseDbClient } from './supabase/admin';
import { serverEnv, isSupabaseConfigured } from './env';
import { isSecureRequest } from './request-url';
import {
  HARDCODED_SUPERADMIN_ID,
  getHardcodedSuperAdminSession,
} from './superadmin-auth';
import type { AppRole, AuthSessionUser } from '@/types/database';

export const ROLE_DASHBOARD_MAP: Record<AppRole, string> = {
  superadmin: '/superadmin/dashboard',
  admin: '/admin/dashboard',
  staff: '/staff/dashboard',
  employee: '/employee/dashboard',
};

export function getDestinationForUser(user: Pick<AuthSessionUser, 'role' | 'onboardingStatus' | 'isApproved' | 'isActive' | 'departmentId'>): string {
  if (!user.isActive) return '/login?error=account_deactivated';
  if (
    user.onboardingStatus !== 'active' ||
    !user.isApproved ||
    (user.role !== 'superadmin' && !user.departmentId)
  ) {
    return '/welcome';
  }
  return ROLE_DASHBOARD_MAP[user.role];
}

const inflightRbacHydrations = new Map<string, Promise<Omit<AuthSessionUser, 'jti'> | null>>();

export async function hydrateUserRbacFromDb(userId: string): Promise<Omit<AuthSessionUser, 'jti'> | null> {
  if (userId === HARDCODED_SUPERADMIN_ID) {
    const fallback = getHardcodedSuperAdminSession();
    await setCachedRbacUser(userId, fallback);
    return fallback;
  }

  if (!isSupabaseConfigured()) return null;

  const existing = inflightRbacHydrations.get(userId);
  if (existing) return existing;

  const promise = (async (): Promise<Omit<AuthSessionUser, 'jti'> | null> => {
    const admin = await getSupabaseDbClient();
    const [profileRes, empRes, scopesRes] = await Promise.all([
      admin
        .from('profiles')
        .select(
          'id, organization_id, email, full_name, role, onboarding_status, is_approved, is_active, can_approve_leave, can_assist_attendance, session_version'
        )
        .eq('id', userId)
        .maybeSingle(),
      admin
        .from('employees')
        .select('id, department_id, shift_id, departments(name)')
        .eq('profile_id', userId)
        .is('deleted_at', null)
        .maybeSingle(),
      admin
        .from('admin_department_scopes')
        .select('department_id')
        .eq('profile_id', userId),
    ]);

    const { data: profile, error } = profileRes;
    if (error || !profile) return null;

    const emp = empRes.data;
    const scopes = scopesRes.data;
    const deptJoin = emp?.departments as unknown as { name: string } | { name: string }[] | null;
    const deptName = Array.isArray(deptJoin) ? deptJoin[0]?.name ?? null : deptJoin?.name ?? null;

    const hydrated: Omit<AuthSessionUser, 'jti'> = {
      userId: profile.id,
      employeeId: emp?.id ?? null,
      organizationId: profile.organization_id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role as AppRole,
      onboardingStatus: profile.onboarding_status,
      isApproved: profile.is_approved,
      isActive: profile.is_active,
      departmentId: emp?.department_id ?? null,
      departmentName: deptName,
      shiftId: emp?.shift_id ?? null,
      canApproveLeave: profile.can_approve_leave,
      canAssistAttendance: profile.can_assist_attendance,
      scopedDepartmentIds: (scopes ?? []).map((s) => s.department_id),
      sessionVersion: profile.session_version,
    };

    await setCachedRbacUser(userId, hydrated);
    return hydrated;
  })().finally(() => {
    inflightRbacHydrations.delete(userId);
  });

  inflightRbacHydrations.set(userId, promise);
  return promise;
}

export async function buildJwtInputFromDb(userId: string): Promise<IssueJwtInput | null> {
  const rbac = await hydrateUserRbacFromDb(userId);
  if (!rbac) return null;
  return {
    userId: rbac.userId,
    email: rbac.email,
    fullName: rbac.fullName,
    role: rbac.role,
    orgId: rbac.organizationId,
    empId: rbac.employeeId,
    deptId: rbac.departmentId,
    onboardingStatus: rbac.onboardingStatus,
    isApproved: rbac.isApproved,
    isActive: rbac.isActive,
    sessionVersion: rbac.sessionVersion,
  };
}

/**
 * Full server-side session verification:
 * 1. Verifies signed Access JWT (or refreshes silently from Refresh JWT)
 * 2. Checks Redis JTI revocation blacklist
 * 3. Loads Redis-cached RBAC context (or DB fallback)
 * 4. Verifies sessionVersion & active account status
 */
export async function getCurrentSession(): Promise<AuthSessionUser | null> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_JWT_COOKIE)?.value;
  let claims = accessToken ? await verifyAccessJwt(accessToken) : null;
  let refreshedToken: string | null = null;

  if (!claims) {
    const refreshToken = cookieStore.get(REFRESH_JWT_COOKIE)?.value;
    if (!refreshToken) return null;

    const refreshClaims = await verifyRefreshJwt(refreshToken);
    if (!refreshClaims) return null;

    const refreshRevoked = await isTokenJtiRevoked(refreshClaims.jti);
    if (refreshRevoked) return null;

    const fresh = await hydrateUserRbacFromDb(refreshClaims.sub);
    if (!fresh || !fresh.isActive || fresh.sessionVersion !== refreshClaims.sv) {
      return null;
    }

    const issued = await signAccessJwt({
      userId: fresh.userId,
      email: fresh.email,
      fullName: fresh.fullName,
      role: fresh.role,
      orgId: fresh.organizationId,
      empId: fresh.employeeId,
      deptId: fresh.departmentId,
      onboardingStatus: fresh.onboardingStatus,
      isApproved: fresh.isApproved,
      isActive: fresh.isActive,
      sessionVersion: fresh.sessionVersion,
    });

    refreshedToken = issued.token;
    claims = await verifyAccessJwt(issued.token);
    if (!claims) return null;

    try {
      const reqHeaders = await headers();
      cookieStore.set(
        ACCESS_JWT_COOKIE,
        refreshedToken,
        getJwtCookieOptions(serverEnv.jwtAccessTtlSeconds, isSecureRequest(reqHeaders))
      );
    } catch {
      // Ignore if called from Server Component render
    }
  }

  // Verify token JTI was not revoked in Redis
  if (await isTokenJtiRevoked(claims.jti)) {
    return null;
  }

  let rbac = await getCachedRbacUser(claims.sub);
  if (!rbac) {
    rbac = await hydrateUserRbacFromDb(claims.sub);
  }

  if (!rbac || !rbac.isActive) {
    return null;
  }

  // If Super Admin changed role/status/password, stale JWT sessionVersion is immediately rejected
  if (rbac.sessionVersion !== claims.sv) {
    await invalidateUserRbacCache(claims.sub);
    const latest = await hydrateUserRbacFromDb(claims.sub);
    if (!latest || latest.sessionVersion !== claims.sv) {
      return null;
    }
    rbac = latest;
  }

  return {
    ...rbac,
    jti: claims.jti,
  };
}

export async function requirePageSession(allowedRoles?: AppRole[]): Promise<AuthSessionUser> {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login');
  }

  const dest = getDestinationForUser(session);
  if (dest === '/welcome') {
    redirect('/welcome');
  }
  if (dest.startsWith('/login')) {
    redirect(dest);
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    redirect(ROLE_DASHBOARD_MAP[session.role]);
  }

  return session;
}

export async function requireWelcomeSession(): Promise<AuthSessionUser> {
  const session = await getCurrentSession();
  if (!session) {
    redirect('/login');
  }
  if (!session.isActive) {
    redirect('/login?error=account_deactivated');
  }
  if (
    session.onboardingStatus === 'active' &&
    session.isApproved &&
    (session.role === 'superadmin' || Boolean(session.departmentId))
  ) {
    redirect(ROLE_DASHBOARD_MAP[session.role]);
  }
  return session;
}

export async function requireApiSession(options?: {
  allowedRoles?: AppRole[];
  requireApproved?: boolean;
}): Promise<{ session: AuthSessionUser } | { error: string; status: number }> {
  const session = await getCurrentSession();
  if (!session) {
    return { error: 'Unauthorized: Invalid or expired session token.', status: 401 };
  }
  if (!session.isActive) {
    return { error: 'Forbidden: Account is deactivated.', status: 403 };
  }
  if (options?.requireApproved !== false) {
    if (
      session.onboardingStatus !== 'active' ||
      !session.isApproved ||
      (session.role !== 'superadmin' && !session.departmentId)
    ) {
      return {
        error: 'Forbidden: Your account is awaiting department assignment and approval.',
        status: 403,
      };
    }
  }
  if (options?.allowedRoles && !options.allowedRoles.includes(session.role)) {
    return { error: 'Forbidden: Insufficient role permissions.', status: 403 };
  }
  return { session };
}

export function canAccessDepartment(session: AuthSessionUser, departmentId: string | null): boolean {
  if (session.role === 'superadmin') return true;
  if (!departmentId) return session.role === 'admin' && session.scopedDepartmentIds.length === 0;
  if (session.scopedDepartmentIds.length > 0) {
    return session.scopedDepartmentIds.includes(departmentId);
  }
  if (session.role === 'admin') return true;
  if (session.role === 'staff') return session.departmentId === departmentId;
  return session.departmentId === departmentId;
}

export async function writeAuditLog(params: {
  organizationId: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const admin = await getSupabaseDbClient();
    await admin.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_id: params.actorId,
      actor_email: params.actorEmail,
      actor_role: params.actorRole,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      old_data: params.oldData ?? null,
      new_data: params.newData ?? null,
      ip_address: params.ipAddress ?? null,
      user_agent: params.userAgent ?? null,
    });
  } catch {
    // Audit write failure should not crash response if DB is unavailable
  }
}

