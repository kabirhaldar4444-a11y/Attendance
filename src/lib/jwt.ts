import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { serverEnv } from './env';
import type { AppRole, OnboardingStatus } from '@/types/database';

export const ACCESS_JWT_COOKIE = 'att_access_jwt';
export const REFRESH_JWT_COOKIE = 'att_refresh_jwt';

export interface AppJwtClaims extends JWTPayload {
  sub: string;
  email: string;
  fullName: string;
  role: AppRole;
  orgId: string;
  empId: string | null;
  deptId: string | null;
  onboardingStatus: OnboardingStatus;
  isApproved: boolean;
  isActive: boolean;
  sv: number; // sessionVersion
  jti: string;
  typ: 'access' | 'refresh';
}

export interface IssueJwtInput {
  userId: string;
  email: string;
  fullName: string;
  role: AppRole;
  orgId: string;
  empId: string | null;
  deptId: string | null;
  onboardingStatus: OnboardingStatus;
  isApproved: boolean;
  isActive: boolean;
  sessionVersion: number;
}

export async function signAccessJwt(input: IssueJwtInput): Promise<{ token: string; jti: string }> {
  const jti = crypto.randomUUID();
  const token = await new SignJWT({
    email: input.email,
    fullName: input.fullName,
    role: input.role,
    orgId: input.orgId,
    empId: input.empId,
    deptId: input.deptId,
    onboardingStatus: input.onboardingStatus,
    isApproved: input.isApproved,
    isActive: input.isActive,
    sv: input.sessionVersion,
    typ: 'access',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(input.userId)
    .setJti(jti)
    .setIssuer(serverEnv.jwtIssuer)
    .setAudience(serverEnv.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${serverEnv.jwtAccessTtlSeconds}s`)
    .sign(serverEnv.jwtAccessSecret);

  return { token, jti };
}

export async function signRefreshJwt(input: IssueJwtInput): Promise<{ token: string; jti: string }> {
  const jti = crypto.randomUUID();
  const token = await new SignJWT({
    email: input.email,
    fullName: input.fullName,
    role: input.role,
    orgId: input.orgId,
    empId: input.empId,
    deptId: input.deptId,
    onboardingStatus: input.onboardingStatus,
    isApproved: input.isApproved,
    isActive: input.isActive,
    sv: input.sessionVersion,
    typ: 'refresh',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(input.userId)
    .setJti(jti)
    .setIssuer(serverEnv.jwtIssuer)
    .setAudience(serverEnv.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${serverEnv.jwtRefreshTtlSeconds}s`)
    .sign(serverEnv.jwtRefreshSecret);

  return { token, jti };
}

export async function verifyAccessJwt(token: string): Promise<AppJwtClaims | null> {
  try {
    const { payload } = await jwtVerify(token, serverEnv.jwtAccessSecret, {
      issuer: serverEnv.jwtIssuer,
      audience: serverEnv.jwtAudience,
    });
    if (payload.typ !== 'access' || !payload.sub || !payload.jti) return null;
    return payload as AppJwtClaims;
  } catch {
    return null;
  }
}

export async function verifyRefreshJwt(token: string): Promise<AppJwtClaims | null> {
  try {
    const { payload } = await jwtVerify(token, serverEnv.jwtRefreshSecret, {
      issuer: serverEnv.jwtIssuer,
      audience: serverEnv.jwtAudience,
    });
    if (payload.typ !== 'refresh' || !payload.sub || !payload.jti) return null;
    return payload as AppJwtClaims;
  } catch {
    return null;
  }
}

export function getJwtCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

