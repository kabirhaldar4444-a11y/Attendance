import { NextResponse, type NextRequest } from 'next/server';
import {
  ACCESS_JWT_COOKIE,
  REFRESH_JWT_COOKIE,
  verifyAccessJwt,
} from '@/lib/jwt';
import type { AppRole } from '@/types/database';

const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/login/superadmin',
  '/login/admin',
  '/login/staff',
  '/login/employee',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/manifest.webmanifest',
]);

const ROLE_HOME: Record<AppRole, string> = {
  superadmin: '/superadmin/dashboard',
  admin: '/admin/dashboard',
  staff: '/staff/dashboard',
  employee: '/employee/dashboard',
};

const ROLE_PREFIXES: { prefix: string; role: AppRole }[] = [
  { prefix: '/superadmin', role: 'superadmin' },
  { prefix: '/admin', role: 'admin' },
  { prefix: '/staff', role: 'staff' },
  { prefix: '/employee', role: 'employee' },
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/api/health' ||
    pathname === '/favicon.ico' ||
    pathname.startsWith('/icons/')
  ) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_JWT_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_JWT_COOKIE)?.value;
  const claims = accessToken ? await verifyAccessJwt(accessToken) : null;

  // If user hits a login page while already possessing a valid active access JWT, route them cleanly
  if (PUBLIC_PATHS.has(pathname)) {
    if (claims && pathname.startsWith('/login')) {
      const pending =
        claims.onboardingStatus !== 'active' ||
        !claims.isApproved ||
        (claims.role !== 'superadmin' && !claims.deptId);
      const target = pending ? '/welcome' : ROLE_HOME[claims.role];
      return NextResponse.redirect(new URL(target, request.url));
    }
    return NextResponse.next();
  }

  // API routes enforce full Redis + DB RBAC inside each handler via requireApiSession()
  if (pathname.startsWith('/api/')) {
    if (!claims && !refreshToken) {
      return NextResponse.json(
        { error: 'Unauthorized: Missing authentication token.' },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // Protected page routes
  if (!claims) {
    // Allow silent refresh in Server Component if refresh cookie exists
    if (refreshToken) {
      return NextResponse.next();
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!claims.isActive) {
    return NextResponse.redirect(new URL('/login?error=account_deactivated', request.url));
  }

  const isPending =
    claims.onboardingStatus !== 'active' ||
    !claims.isApproved ||
    (claims.role !== 'superadmin' && !claims.deptId);

  if (pathname.startsWith('/welcome')) {
    if (!isPending) {
      return NextResponse.redirect(new URL(ROLE_HOME[claims.role], request.url));
    }
    return NextResponse.next();
  }

  // Any pending/unassigned user trying to access role dashboards is locked to /welcome
  if (isPending) {
    return NextResponse.redirect(new URL('/welcome', request.url));
  }

  // Strict role prefix matching
  const matched = ROLE_PREFIXES.find((r) => pathname.startsWith(r.prefix));
  if (matched && claims.role !== matched.role) {
    return NextResponse.redirect(new URL(ROLE_HOME[claims.role], request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

