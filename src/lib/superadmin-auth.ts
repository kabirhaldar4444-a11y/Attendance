import crypto from 'crypto';
import type { AuthSessionUser } from '@/types/database';

export const HARDCODED_SUPERADMIN_ID = '00000000-0000-0000-0000-000000000099';
export const HARDCODED_SUPERADMIN_EMAIL = 'superadmin@pulseattend.local';
export const DEFAULT_ORG_ID = '00000000-0000-0000-0000-000000000001';

const SUPERADMIN_USERNAME = 'superadmin';
const SUPERADMIN_PASSWORD = 'Superadmin@05';

function timingSafeStringEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function isHardcodedSuperAdminUsername(identifier: string): boolean {
  return identifier.trim().toLowerCase() === SUPERADMIN_USERNAME;
}

export function verifyHardcodedSuperAdmin(identifier: string, password: string): boolean {
  return (
    timingSafeStringEqual(identifier.trim().toLowerCase(), SUPERADMIN_USERNAME) &&
    timingSafeStringEqual(password, SUPERADMIN_PASSWORD)
  );
}

export function getHardcodedSuperAdminSession(
  userId = HARDCODED_SUPERADMIN_ID,
  email = HARDCODED_SUPERADMIN_EMAIL
): Omit<AuthSessionUser, 'jti'> {
  return {
    userId,
    employeeId: null,
    organizationId: DEFAULT_ORG_ID,
    email,
    fullName: 'Super Admin',
    role: 'superadmin',
    onboardingStatus: 'active',
    isApproved: true,
    isActive: true,
    departmentId: null,
    departmentName: 'Root Governance',
    shiftId: null,
    canApproveLeave: true,
    canAssistAttendance: true,
    scopedDepartmentIds: [],
    sessionVersion: 1,
  };
}

