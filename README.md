# PulseAttend Enterprise — Attendance & Workforce Management System

Production-grade Attendance & Workforce Management System built with **Next.js (App Router)**, **React**, **TypeScript**, **Supabase (PostgreSQL + Auth + RLS + Realtime)**, **Redis Cache**, and **Cryptographic JWT Role-Based Access Control (RBAC)**.

## Key Security & Performance Architecture

1. **Dual-Layer Authentication + JWT RBAC**:
   - **Supabase Auth** handles credential hashing, account recovery, and Row Level Security (`auth.uid()`).
   - **Signed HTTP-only JWTs (`jose` HS256)** (`att_access_jwt` + `att_refresh_jwt`) carry verified `role`, `onboardingStatus`, `isApproved`, `sessionVersion`, and `jti`.
   - **Redis Revocation & Session Version Verification**: Logging out immediately blacklists the token `jti` in Redis. Changing a user's role, deactivating them, or resetting their password increments `session_version` in PostgreSQL and invalidates Redis RBAC cache immediately.
   - **Redis Rate Limiting**: Protects `/api/auth/login`, `/api/auth/signup`, `/api/auth/forgot-password`, self check-in/out, and bulk attendance endpoints.
   - **Redis Read Caching**: Caches dashboard analytics, department lists, and company settings with automatic prefix invalidation on writes.

2. **Open Signup → Welcome & Approval Gate**:
   - Anyone can register at `/signup`.
   - New accounts automatically enter `onboarding_status = 'pending_assignment'` with `department_id = NULL` via a PostgreSQL `AFTER INSERT` trigger (`handle_new_auth_user`).
   - Until a **Super Admin** or **Admin** assigns their department, shift, and activates them, they are restricted exclusively to `/welcome` across Middleware, Server Components, API routes, and Supabase RLS.

3. **Separate Login Portals**:
   - `/login/superadmin`
   - `/login/admin`
   - `/login/staff`
   - `/login/employee`
   - Attempting to sign into the wrong role portal is rejected (`403`) and logged in `audit_logs`.

## Setup Guide

### 1. Apply the Master SQL Schema in Supabase

1. Open your existing Supabase project → **SQL Editor**.
2. Copy the entire contents of `supabase/master_schema.sql` and run it.
   - Creates all tables, composite indexes, triggers, atomic RPCs (`rpc_employee_check_in`, `rpc_employee_check_out`, `rpc_bulk_mark_attendance`, `rpc_superadmin_edit_attendance`, `rpc_review_leave_application`, `rpc_assign_and_activate_employee`), immutable `audit_logs`, strict RLS policies, and Realtime publications.

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Generate two strong 48-byte secrets for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`:

```bash
openssl rand -base64 48
```

### 3. Start Redis Cache

Using Docker:

```bash
docker compose up -d
```

Or point `REDIS_URL` in `.env.local` to your Redis Cloud / Upstash `rediss://` endpoint. (In local dev without Redis running, an in-memory fallback is active unless `REDIS_REQUIRED=true`.)

### 4. Run the Application

```bash
npm install
npm run dev
```

### 5. Promote Your First Super Admin

1. Sign up once via `/signup` in the browser.
2. Run this in Supabase SQL Editor (replacing with your email):

```sql
UPDATE public.profiles
SET role = 'superadmin',
    onboarding_status = 'active',
    is_approved = true,
    is_active = true,
    can_approve_leave = true,
    can_assist_attendance = true
WHERE email = 'your-email@company.com';

UPDATE public.employees
SET department_id = (SELECT id FROM public.departments WHERE code = 'ADM' LIMIT 1),
    shift_id = (SELECT id FROM public.shifts WHERE is_default = true LIMIT 1),
    designation = 'Chief System Administrator',
    employment_status = 'active'
WHERE profile_id = (SELECT id FROM public.profiles WHERE email = 'your-email@company.com');
```

3. Sign in at `/login/superadmin`.

#Github link

https://github.com/kabirhaldar4444-a11y/Attendance
