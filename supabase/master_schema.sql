-- ============================================================================
-- ENTERPRISE ATTENDANCE & WORKFORCE MANAGEMENT SYSTEM - MASTER SUPABASE SQL
-- ============================================================================
-- Safe to paste directly into Supabase SQL Editor.
-- Designed for maximum query speed (composite indexes), atomic transactions,
-- strict Row Level Security (RLS), immutable audit logs, and zero client trust.
--
-- Features included:
--   1. Multi-organization ready schema (default org seeded automatically)
--   2. Strict RBAC: superadmin, admin, staff, employee
--   3. Open Signup -> Pending Welcome Gate (cannot mark attendance until
--      Super Admin or Admin assigns Department, Shift, & approves account)
--   4. Atomic RPCs for Check-In, Check-Out, Bulk Attendance, Attendance Edit,
--      Leave Review + Balance Sync, and Employee Onboarding Activation
--   5. Immutable Audit Logs (UPDATE/DELETE blocked at trigger level)
--   6. Realtime enabled on attendance, leave_applications, notifications, profiles
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. EXTENSIONS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES (Idempotent creation)
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('superadmin', 'admin', 'staff', 'employee');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.onboarding_status AS ENUM ('pending_assignment', 'active', 'suspended', 'offboarded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.attendance_status AS ENUM ('present', 'late', 'half_day', 'absent', 'on_leave', 'holiday', 'weekend');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.correction_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. CORE TABLES
-- ----------------------------------------------------------------------------

-- Organizations (Multi-company architecture ready)
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Roles catalog
CREATE TABLE IF NOT EXISTS public.roles (
  name public.app_role PRIMARY KEY,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL,
  hierarchy_level INTEGER NOT NULL UNIQUE
);

-- Permissions catalog
CREATE TABLE IF NOT EXISTS public.permissions (
  code TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role public.app_role NOT NULL REFERENCES public.roles(name) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role, permission_code)
);

-- Shifts
CREATE TABLE IF NOT EXISTS public.shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_time TIME NOT NULL DEFAULT '09:00:00',
  end_time TIME NOT NULL DEFAULT '18:00:00',
  grace_period_minutes INTEGER NOT NULL DEFAULT 15 CHECK (grace_period_minutes >= 0 AND grace_period_minutes <= 180),
  half_day_minutes INTEGER NOT NULL DEFAULT 240 CHECK (half_day_minutes > 0),
  full_day_minutes INTEGER NOT NULL DEFAULT 480 CHECK (full_day_minutes > 0),
  overtime_threshold_minutes INTEGER NOT NULL DEFAULT 510,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

-- Departments
CREATE TABLE IF NOT EXISTS public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT,
  head_id UUID, -- FK added after profiles exists
  is_active BOOLEAN NOT NULL DEFAULT true,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, code),
  UNIQUE (organization_id, name)
);

-- Profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT
    DEFAULT '00000000-0000-0000-0000-000000000001',
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  phone TEXT,
  avatar_url TEXT,
  address TEXT,
  emergency_contact TEXT,
  bio TEXT,
  date_of_birth DATE,
  role public.app_role NOT NULL DEFAULT 'employee',
  onboarding_status public.onboarding_status NOT NULL DEFAULT 'pending_assignment',
  is_approved BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  can_approve_leave BOOLEAN NOT NULL DEFAULT false,
  can_assist_attendance BOOLEAN NOT NULL DEFAULT false,
  session_version INTEGER NOT NULL DEFAULT 1,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS emergency_contact TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS date_of_birth DATE;

DO $$ BEGIN
  ALTER TABLE public.departments
    ADD CONSTRAINT fk_departments_head
    FOREIGN KEY (head_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Employees (1:1 with profiles for workforce metadata)
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL UNIQUE,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  designation TEXT NOT NULL DEFAULT 'Unassigned',
  reporting_manager_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  shift_id UUID REFERENCES public.shifts(id) ON DELETE SET NULL,
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  employment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (employment_status IN ('pending', 'active', 'probation', 'on_notice', 'inactive', 'terminated')),
  branch_location TEXT DEFAULT 'Headquarters',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sequence for generating clean employee codes (EMP-0001, EMP-0002, ...)
CREATE SEQUENCE IF NOT EXISTS public.employee_code_seq START 1001;

-- Admin & Staff department scopes (restricts Admin/Staff to assigned departments when configured)
CREATE TABLE IF NOT EXISTS public.admin_department_scopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (profile_id, department_id)
);

-- Attendance records (strictly 1 row per employee per workday)
CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  shift_id UUID REFERENCES public.shifts(id) ON DELETE SET NULL,
  work_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  working_minutes INTEGER NOT NULL DEFAULT 0 CHECK (working_minutes >= 0),
  total_break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (total_break_minutes >= 0),
  short_break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (short_break_minutes >= 0),
  overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  status public.attendance_status NOT NULL DEFAULT 'present',
  is_late BOOLEAN NOT NULL DEFAULT false,
  is_early_departure BOOLEAN NOT NULL DEFAULT false,
  is_holiday_work BOOLEAN NOT NULL DEFAULT false,
  holiday_name TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  approval_notes TEXT,
  marked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  marked_via TEXT NOT NULL DEFAULT 'self' CHECK (marked_via IN ('self', 'admin', 'bulk', 'leave_sync', 'system')),
  last_edited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_edited_at TIMESTAMPTZ,
  notes TEXT,
  location_meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_attendance_employee_date UNIQUE (employee_id, work_date),
  CONSTRAINT chk_checkout_after_checkin CHECK (check_out_at IS NULL OR check_in_at IS NULL OR check_out_at >= check_in_at)
);

-- Employee Flexible Breaks (1-hr main break + separate 10-15m short/restroom breaks)
CREATE TABLE IF NOT EXISTS public.attendance_breaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  attendance_id UUID NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  break_type TEXT NOT NULL DEFAULT 'main_break' CHECK (break_type IN ('main_break', 'short_break')),
  break_start_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  break_end_at TIMESTAMPTZ,
  duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe idempotent column upgrades if tables already existed from an earlier run
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS total_break_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS short_break_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS is_holiday_work BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS holiday_name TEXT;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS approval_notes TEXT;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS task_assigned TEXT;
ALTER TABLE public.attendance_breaks ADD COLUMN IF NOT EXISTS break_type TEXT NOT NULL DEFAULT 'main_break';

-- Attendance Correction Requests (Employee requests -> Only Super Admin approves & applies)
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  attendance_id UUID NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  requested_check_in TIMESTAMPTZ,
  requested_check_out TIMESTAMPTZ,
  requested_status public.attendance_status,
  reason TEXT NOT NULL,
  status public.correction_status NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Leave Types
CREATE TABLE IF NOT EXISTS public.leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  default_days_per_year NUMERIC(5,1) NOT NULL DEFAULT 12,
  is_paid BOOLEAN NOT NULL DEFAULT true,
  requires_document BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, code)
);

-- Leave Balances
CREATE TABLE IF NOT EXISTS public.leave_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  allocated_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  used_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  pending_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, leave_type_id, year)
);

-- Leave Applications
CREATE TABLE IF NOT EXISTS public.leave_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days NUMERIC(5,1) NOT NULL CHECK (total_days > 0),
  reason TEXT NOT NULL,
  document_url TEXT,
  status public.leave_status NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_comments TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_leave_dates CHECK (end_date >= start_date)
);

-- Company Holidays
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  holiday_date DATE NOT NULL,
  is_optional BOOLEAN NOT NULL DEFAULT false,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, holiday_date, name)
);

-- Company Attendance Settings
CREATE TABLE IF NOT EXISTS public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  office_start_time TIME NOT NULL DEFAULT '09:00:00',
  office_end_time TIME NOT NULL DEFAULT '18:00:00',
  grace_period_minutes INTEGER NOT NULL DEFAULT 15,
  late_after_minutes INTEGER NOT NULL DEFAULT 15,
  early_departure_minutes INTEGER NOT NULL DEFAULT 15,
  half_day_hours NUMERIC(4,2) NOT NULL DEFAULT 4.00,
  full_day_hours NUMERIC(4,2) NOT NULL DEFAULT 8.00,
  overtime_enabled BOOLEAN NOT NULL DEFAULT true,
  max_break_minutes INTEGER NOT NULL DEFAULT 60,
  weekly_offs INTEGER[] NOT NULL DEFAULT ARRAY[0], -- 0=Sunday (Every Sunday is a holiday)
  admin_can_approve_leave BOOLEAN NOT NULL DEFAULT true,
  allow_self_checkin BOOLEAN NOT NULL DEFAULT true,
  require_geolocation BOOLEAN NOT NULL DEFAULT false,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- In-App Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'success', 'warning', 'error', 'announcement')),
  is_read BOOLEAN NOT NULL DEFAULT false,
  action_url TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  old_data JSONB,
  new_data JSONB,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. HIGH-PERFORMANCE COMPOSITE INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_org_role ON public.profiles(organization_id, role);
CREATE INDEX IF NOT EXISTS idx_profiles_onboarding ON public.profiles(onboarding_status, is_approved) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_employees_dept ON public.employees(department_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_employees_org_status ON public.employees(organization_id, employment_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_employees_manager ON public.employees(reporting_manager_id);
CREATE INDEX IF NOT EXISTS idx_attendance_org_date ON public.attendance(organization_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON public.attendance(employee_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_dept_date ON public.attendance(department_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_status_date ON public.attendance(status, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_leave_apps_org_status ON public.leave_applications(organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_apps_emp ON public.leave_applications(employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_apps_dept ON public.leave_applications(department_id, status);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_holidays_org_date ON public.holidays(organization_id, holiday_date);
CREATE INDEX IF NOT EXISTS idx_breaks_att_id ON public.attendance_breaks(attendance_id, break_start_at DESC);
CREATE INDEX IF NOT EXISTS idx_breaks_emp_date ON public.attendance_breaks(employee_id, work_date DESC);

-- ----------------------------------------------------------------------------
-- 4. UPDATED_AT TRIGGER & IMMUTABILITY GUARDS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organizations', 'shifts', 'departments', 'profiles', 'employees',
    'attendance', 'attendance_corrections', 'leave_applications', 'company_settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()', tbl, tbl);
  END LOOP;
END $$;

-- Block UPDATE/DELETE on audit_logs completely
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are strictly immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable_upd ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable_upd
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Prevent privilege escalation on profiles when edited directly via Supabase client
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role public.app_role;
BEGIN
  -- Allow postgres / service_role / internal security definer operations when auth.uid() is null
  IF auth.uid() IS NULL OR current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

  IF v_caller_role IS DISTINCT FROM 'superadmin' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_approved IS DISTINCT FROM OLD.is_approved
       OR NEW.onboarding_status IS DISTINCT FROM OLD.onboarding_status
       OR NEW.can_approve_leave IS DISTINCT FROM OLD.can_approve_leave
       OR NEW.can_assist_attendance IS DISTINCT FROM OLD.can_assist_attendance
       OR NEW.session_version IS DISTINCT FROM OLD.session_version
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
    THEN
      RAISE EXCEPTION 'Forbidden: Only Super Admin can modify privileged profile fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_no_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_no_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ----------------------------------------------------------------------------
-- 5. AUTOMATIC SIGNUP -> PENDING WELCOME GATE TRIGGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID := '00000000-0000-0000-0000-000000000001';
  v_full_name TEXT;
  v_phone TEXT;
  v_emp_code TEXT;
BEGIN
  v_full_name := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1));
  v_phone := NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), '');
  v_emp_code := 'EMP-' || LPAD(nextval('public.employee_code_seq')::TEXT, 4, '0');

  -- Always default to employee + pending_assignment + unapproved (never trust signup metadata role)
  INSERT INTO public.profiles (
    id, organization_id, email, full_name, phone,
    role, onboarding_status, is_approved, is_active
  ) VALUES (
    NEW.id, v_org_id, LOWER(NEW.email), v_full_name, v_phone,
    'employee', 'pending_assignment', false, true
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.employees (
    profile_id, organization_id, employee_code,
    department_id, designation, employment_status
  ) VALUES (
    NEW.id, v_org_id, v_emp_code,
    NULL, 'Awaiting Assignment', 'pending'
  )
  ON CONFLICT (profile_id) DO NOTHING;

  INSERT INTO public.notifications (
    organization_id, user_id, title, message, type, action_url
  ) VALUES (
    v_org_id, NEW.id,
    'Welcome! Account Pending Assignment',
    'Your account has been created. An Admin or Super Admin will assign your department and shift before your attendance portal activates.',
    'info', '/welcome'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_org_id, NEW.id, LOWER(NEW.email), 'employee',
    'user.signup_pending', 'profiles', NEW.id::TEXT,
    jsonb_build_object('email', LOWER(NEW.email), 'onboarding_status', 'pending_assignment')
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 6. SECURITY HELPER FUNCTIONS FOR RLS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_active_approved_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.employees e ON e.profile_id = p.id
    WHERE p.id = auth.uid()
      AND p.is_active = true
      AND p.is_approved = true
      AND p.onboarding_status = 'active'
      AND (p.role = 'superadmin' OR e.department_id IS NOT NULL)
  );
$$;

CREATE OR REPLACE FUNCTION public.has_department_scope(p_dept_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN public.current_app_role() = 'superadmin' THEN true
      WHEN public.current_app_role() IN ('admin', 'staff') THEN
        -- If explicit scopes exist, restrict to those; otherwise allow org-wide for admin or own dept for staff
        CASE
          WHEN EXISTS (SELECT 1 FROM public.admin_department_scopes s WHERE s.profile_id = auth.uid())
            THEN EXISTS (SELECT 1 FROM public.admin_department_scopes s WHERE s.profile_id = auth.uid() AND s.department_id = p_dept_id)
          WHEN public.current_app_role() = 'admin' THEN true
          ELSE EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = auth.uid() AND e.department_id = p_dept_id)
        END
      ELSE false
    END;
$$;

-- ----------------------------------------------------------------------------
-- 7. ATOMIC RPC BUSINESS OPERATIONS (SERVER-SIDE TIMESTAMPS & TRANSACTIONS)
-- ----------------------------------------------------------------------------

-- 7A. Employee Self Check-In (Supports Sunday / Holiday work confirmation)
CREATE OR REPLACE FUNCTION public.rpc_employee_check_in(
  p_actor_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_location_meta JSONB DEFAULT NULL,
  p_confirm_holiday_work BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_profile public.profiles%ROWTYPE;
  v_employee public.employees%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_shift public.shifts%ROWTYPE;
  v_work_date DATE;
  v_local_time TIME;
  v_grace_cutoff TIME;
  v_is_late BOOLEAN := false;
  v_status public.attendance_status := 'present';
  v_attendance public.attendance%ROWTYPE;
  v_dow INTEGER;
  v_holiday_rec public.holidays%ROWTYPE;
  v_holiday_label TEXT := NULL;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_actor_id;
  IF NOT FOUND OR NOT v_profile.is_active OR NOT v_profile.is_approved OR v_profile.onboarding_status <> 'active' THEN
    RAISE EXCEPTION 'Account is not active or awaiting department assignment.';
  END IF;

  SELECT * INTO v_employee FROM public.employees WHERE profile_id = p_actor_id AND deleted_at IS NULL;
  IF NOT FOUND OR v_employee.department_id IS NULL THEN
    RAISE EXCEPTION 'Department assignment is required before marking attendance.';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_profile.organization_id;
  IF FOUND AND NOT v_settings.allow_self_checkin THEN
    RAISE EXCEPTION 'Self check-in is currently disabled by Super Admin.';
  END IF;

  v_work_date := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::DATE;
  v_local_time := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::TIME;
  v_dow := EXTRACT(DOW FROM v_work_date)::INTEGER;

  -- Check if today is a Company Holiday or Sunday / Weekly Off
  SELECT * INTO v_holiday_rec
  FROM public.holidays
  WHERE organization_id = v_profile.organization_id AND holiday_date = v_work_date
  LIMIT 1;

  IF FOUND THEN
    v_holiday_label := v_holiday_rec.name;
  ELSIF v_dow = 0 OR v_dow = ANY(COALESCE(v_settings.weekly_offs, ARRAY[0])) THEN
    v_holiday_label := 'Sunday Weekly Holiday';
  END IF;

  IF v_holiday_label IS NOT NULL AND NOT p_confirm_holiday_work THEN
    RAISE EXCEPTION 'HOLIDAY_CONFIRM_REQUIRED:%', v_holiday_label;
  END IF;

  IF v_employee.shift_id IS NOT NULL THEN
    SELECT * INTO v_shift FROM public.shifts WHERE id = v_employee.shift_id;
  ELSE
    SELECT * INTO v_shift FROM public.shifts WHERE organization_id = v_profile.organization_id AND is_default = true LIMIT 1;
  END IF;

  v_grace_cutoff := COALESCE(v_shift.start_time, v_settings.office_start_time, '09:00:00'::TIME)
    + make_interval(mins => COALESCE(v_shift.grace_period_minutes, v_settings.grace_period_minutes, 15));

  IF v_holiday_label IS NULL AND v_local_time > v_grace_cutoff THEN
    v_is_late := true;
    v_status := 'late';
  END IF;

  INSERT INTO public.attendance (
    organization_id, employee_id, department_id, shift_id, work_date,
    check_in_at, status, is_late, is_holiday_work, holiday_name, approval_status, marked_by, marked_via, notes, location_meta
  ) VALUES (
    v_profile.organization_id, v_employee.id, v_employee.department_id, v_shift.id, v_work_date,
    v_now, v_status, v_is_late, (v_holiday_label IS NOT NULL), v_holiday_label, 'pending', p_actor_id, 'self', p_notes, p_location_meta
  )
  RETURNING * INTO v_attendance;

  -- Notify Super Admins & Admins about pending attendance check-in
  INSERT INTO public.notifications (organization_id, user_id, title, message, type, action_url)
  SELECT v_profile.organization_id, p.id,
         'Attendance Pending Verification',
         format('%s checked in for %s (%s). Review to accept or reject.', COALESCE(NULLIF(v_profile.full_name, ''), v_profile.email), v_work_date, v_status),
         'info',
         CASE WHEN p.role = 'superadmin' THEN '/superadmin/attendance' ELSE '/admin/attendance' END
  FROM public.profiles p
  WHERE p.organization_id = v_profile.organization_id
    AND p.role IN ('superadmin', 'admin')
    AND p.is_active = true;

  INSERT INTO public.notifications (organization_id, user_id, title, message, type, action_url)
  VALUES (
    v_profile.organization_id, p_actor_id,
    'Check-In Recorded',
    CASE WHEN v_holiday_label IS NOT NULL
      THEN format('Checked in on %s (%s) as holiday work.', v_holiday_label, v_work_date)
      ELSE format('Checked in for %s (%s).', v_work_date, v_status)
    END,
    'success', '/employee/attendance'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_profile.organization_id, p_actor_id, v_profile.email, v_profile.role::TEXT,
    'attendance.self_check_in', 'attendance', v_attendance.id::TEXT,
    to_jsonb(v_attendance)
  );

  RETURN to_jsonb(v_attendance);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Attendance already marked for today (%). Duplicate submissions are not allowed.', v_work_date;
END;
$$;

-- 7A-2. Employee Start Break (1-hr main break OR separate 10-15m short/restroom break)
CREATE OR REPLACE FUNCTION public.rpc_employee_start_break(
  p_actor_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_break_type TEXT DEFAULT 'main_break'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_profile public.profiles%ROWTYPE;
  v_employee public.employees%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_work_date DATE;
  v_att public.attendance%ROWTYPE;
  v_open_break public.attendance_breaks%ROWTYPE;
  v_break public.attendance_breaks%ROWTYPE;
  v_clean_type TEXT := CASE WHEN p_break_type = 'short_break' THEN 'short_break' ELSE 'main_break' END;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_actor_id AND is_active = true;
  SELECT * INTO v_employee FROM public.employees WHERE profile_id = p_actor_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee record not found.'; END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_profile.organization_id;
  v_work_date := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::DATE;

  SELECT * INTO v_att FROM public.attendance
  WHERE employee_id = v_employee.id AND work_date = v_work_date FOR UPDATE;

  IF NOT FOUND OR v_att.check_in_at IS NULL THEN
    RAISE EXCEPTION 'You must check in before starting a break.';
  END IF;
  IF v_att.check_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot start a break after checking out.';
  END IF;

  SELECT * INTO v_open_break FROM public.attendance_breaks
  WHERE attendance_id = v_att.id AND break_end_at IS NULL LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'You already have an active break in progress.';
  END IF;

  INSERT INTO public.attendance_breaks (
    organization_id, attendance_id, employee_id, work_date, break_type, break_start_at, notes
  ) VALUES (
    v_profile.organization_id, v_att.id, v_employee.id, v_work_date, v_clean_type, v_now,
    COALESCE(NULLIF(TRIM(p_notes), ''), CASE WHEN v_clean_type = 'short_break' THEN 'Restroom / Short Break' ELSE '1-Hour Flexible Break' END)
  )
  RETURNING * INTO v_break;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_profile.organization_id, p_actor_id, v_profile.email, v_profile.role::TEXT,
    'attendance.break_started', 'attendance_breaks', v_break.id::TEXT, to_jsonb(v_break)
  );

  RETURN to_jsonb(v_break);
END;
$$;

-- 7A-3. Employee End Break
CREATE OR REPLACE FUNCTION public.rpc_employee_end_break(
  p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_profile public.profiles%ROWTYPE;
  v_employee public.employees%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_work_date DATE;
  v_att public.attendance%ROWTYPE;
  v_break public.attendance_breaks%ROWTYPE;
  v_dur INTEGER;
  v_main_break INTEGER;
  v_short_break INTEGER;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_actor_id AND is_active = true;
  SELECT * INTO v_employee FROM public.employees WHERE profile_id = p_actor_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee record not found.'; END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_profile.organization_id;
  v_work_date := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::DATE;

  SELECT * INTO v_att FROM public.attendance
  WHERE employee_id = v_employee.id AND work_date = v_work_date FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Today attendance record not found.'; END IF;

  SELECT * INTO v_break FROM public.attendance_breaks
  WHERE attendance_id = v_att.id AND break_end_at IS NULL
  ORDER BY break_start_at DESC LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active break found to end.';
  END IF;

  v_dur := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (v_now - v_break.break_start_at)) / 60)::INTEGER);

  UPDATE public.attendance_breaks
  SET break_end_at = v_now,
      duration_minutes = v_dur
  WHERE id = v_break.id
  RETURNING * INTO v_break;

  SELECT
    COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'main_break'), 0)::INTEGER,
    COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'short_break'), 0)::INTEGER
  INTO v_main_break, v_short_break
  FROM public.attendance_breaks WHERE attendance_id = v_att.id;

  UPDATE public.attendance
  SET total_break_minutes = v_main_break,
      short_break_minutes = v_short_break
  WHERE id = v_att.id;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_profile.organization_id, p_actor_id, v_profile.email, v_profile.role::TEXT,
    'attendance.break_ended', 'attendance_breaks', v_break.id::TEXT, to_jsonb(v_break)
  );

  RETURN to_jsonb(v_break);
END;
$$;

-- 7B. Employee Self Check-Out (with optional daily Task Assigned details)
DROP FUNCTION IF EXISTS public.rpc_employee_check_out(UUID, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_employee_check_out(
  p_actor_id UUID,
  p_notes TEXT DEFAULT NULL,
  p_task_assigned TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_profile public.profiles%ROWTYPE;
  v_employee public.employees%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_shift public.shifts%ROWTYPE;
  v_work_date DATE;
  v_local_time TIME;
  v_attendance public.attendance%ROWTYPE;
  v_working_mins INTEGER;
  v_overtime_mins INTEGER := 0;
  v_is_early BOOLEAN := false;
  v_new_status public.attendance_status;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_actor_id;
  SELECT * INTO v_employee FROM public.employees WHERE profile_id = p_actor_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee record not found.';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_profile.organization_id;
  v_work_date := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::DATE;
  v_local_time := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::TIME;

  SELECT * INTO v_attendance
  FROM public.attendance
  WHERE employee_id = v_employee.id AND work_date = v_work_date
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You must check in before checking out.';
  END IF;

  IF v_attendance.check_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'Check-out has already been recorded for today.';
  END IF;

  IF v_attendance.shift_id IS NOT NULL THEN
    SELECT * INTO v_shift FROM public.shifts WHERE id = v_attendance.shift_id;
  END IF;

  -- Auto-close any open break if employee checks out while on break
  UPDATE public.attendance_breaks
  SET break_end_at = v_now,
      duration_minutes = GREATEST(1, ROUND(EXTRACT(EPOCH FROM (v_now - break_start_at)) / 60)::INTEGER)
  WHERE attendance_id = v_attendance.id AND break_end_at IS NULL;

  SELECT
    COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'main_break'), 0)::INTEGER,
    COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'short_break'), 0)::INTEGER
  INTO v_attendance.total_break_minutes, v_attendance.short_break_minutes
  FROM public.attendance_breaks WHERE attendance_id = v_attendance.id;

  v_working_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_attendance.check_in_at)) / 60)::INTEGER);

  IF COALESCE(v_settings.overtime_enabled, true) AND v_working_mins > COALESCE(v_shift.overtime_threshold_minutes, 510) THEN
    v_overtime_mins := v_working_mins - COALESCE(v_shift.full_day_minutes, 480);
  END IF;

  IF v_local_time < (COALESCE(v_shift.end_time, v_settings.office_end_time, '18:00:00'::TIME) - make_interval(mins => COALESCE(v_settings.early_departure_minutes, 15))) THEN
    v_is_early := true;
  END IF;

  v_new_status := v_attendance.status;
  IF v_working_mins < COALESCE(v_shift.half_day_minutes, 240) THEN
    v_new_status := 'half_day';
  END IF;

  UPDATE public.attendance
  SET check_out_at = v_now,
      working_minutes = v_working_mins,
      total_break_minutes = COALESCE(v_attendance.total_break_minutes, 0),
      short_break_minutes = COALESCE(v_attendance.short_break_minutes, 0),
      overtime_minutes = v_overtime_mins,
      is_early_departure = v_is_early,
      status = v_new_status,
      notes = COALESCE(NULLIF(p_notes, ''), notes),
      task_assigned = COALESCE(NULLIF(TRIM(p_task_assigned), ''), task_assigned)
  WHERE id = v_attendance.id
  RETURNING * INTO v_attendance;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_profile.organization_id, p_actor_id, v_profile.email, v_profile.role::TEXT,
    'attendance.self_check_out', 'attendance', v_attendance.id::TEXT,
    to_jsonb(v_attendance)
  );

  RETURN to_jsonb(v_attendance);
END;
$$;

-- 7B-2. Employee Save / Update Today's Task Assigned Details
CREATE OR REPLACE FUNCTION public.rpc_employee_update_task(
  p_actor_id UUID,
  p_task_assigned TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_profile public.profiles%ROWTYPE;
  v_employee public.employees%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_work_date DATE;
  v_attendance public.attendance%ROWTYPE;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_actor_id AND is_active = true;
  SELECT * INTO v_employee FROM public.employees WHERE profile_id = p_actor_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee record not found.';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_profile.organization_id;
  v_work_date := (v_now AT TIME ZONE COALESCE(v_settings.timezone, 'Asia/Kolkata'))::DATE;

  SELECT * INTO v_attendance
  FROM public.attendance
  WHERE employee_id = v_employee.id AND work_date = v_work_date
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Check in first before saving Task Assigned details.';
  END IF;

  UPDATE public.attendance
  SET task_assigned = NULLIF(TRIM(COALESCE(p_task_assigned, '')), ''),
      updated_at = now()
  WHERE id = v_attendance.id
  RETURNING * INTO v_attendance;

  RETURN to_jsonb(v_attendance);
END;
$$;

-- 7C. Atomic Bulk Attendance Marking (Admin & Super Admin; Staff only if authorized)
CREATE OR REPLACE FUNCTION public.rpc_bulk_mark_attendance(
  p_actor_id UUID,
  p_employee_ids UUID[],
  p_work_date DATE,
  p_status public.attendance_status DEFAULT 'present',
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_emp RECORD;
  v_inserted INTEGER := 0;
  v_skipped INTEGER := 0;
  v_now TIMESTAMPTZ := now();
  v_has_explicit_scope BOOLEAN;
BEGIN
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND is_active = true AND is_approved = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF v_actor.role NOT IN ('superadmin', 'admin', 'staff') THEN
    RAISE EXCEPTION 'Forbidden: Insufficient permissions to mark bulk attendance.';
  END IF;

  IF v_actor.role = 'staff' AND NOT v_actor.can_assist_attendance THEN
    RAISE EXCEPTION 'Forbidden: Staff account is not authorized to mark attendance.';
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.admin_department_scopes WHERE profile_id = p_actor_id)
  INTO v_has_explicit_scope;

  FOR v_emp IN
    SELECT e.id, e.profile_id, e.organization_id, e.department_id, e.shift_id
    FROM public.employees e
    JOIN public.profiles p ON p.id = e.profile_id
    WHERE e.id = ANY(p_employee_ids)
      AND e.deleted_at IS NULL
      AND p.is_active = true
      AND p.is_approved = true
      AND p.onboarding_status = 'active'
      AND e.department_id IS NOT NULL
  LOOP
    -- Enforce department scope for non-superadmin
    IF v_actor.role <> 'superadmin' AND v_has_explicit_scope THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.admin_department_scopes
        WHERE profile_id = p_actor_id AND department_id = v_emp.department_id
      ) THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO public.attendance (
      organization_id, employee_id, department_id, shift_id, work_date,
      check_in_at, status, is_late, approval_status, approved_by, approved_at, marked_by, marked_via, notes
    ) VALUES (
      v_emp.organization_id, v_emp.id, v_emp.department_id, v_emp.shift_id, p_work_date,
      CASE WHEN p_status IN ('present', 'late', 'half_day') THEN v_now ELSE NULL END,
      p_status, (p_status = 'late'), 'approved', p_actor_id, v_now, p_actor_id,
      CASE WHEN array_length(p_employee_ids, 1) > 1 THEN 'bulk' ELSE 'admin' END,
      p_notes
    )
    ON CONFLICT (employee_id, work_date) DO NOTHING;

    IF FOUND THEN
      v_inserted := v_inserted + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, new_data
  ) VALUES (
    v_actor.organization_id, p_actor_id, v_actor.email, v_actor.role::TEXT,
    'attendance.bulk_mark', 'attendance',
    jsonb_build_object(
      'work_date', p_work_date,
      'status', p_status,
      'requested', COALESCE(array_length(p_employee_ids, 1), 0),
      'inserted', v_inserted,
      'skipped', v_skipped
    )
  );

  RETURN jsonb_build_object(
    'requested', COALESCE(array_length(p_employee_ids, 1), 0),
    'inserted', v_inserted,
    'skipped', v_skipped
  );
END;
$$;

-- 7D. Super Admin Only: Edit Existing Attendance Record (Times, Breaks, Hours, Status, Approval, Task)
DROP FUNCTION IF EXISTS public.rpc_superadmin_edit_attendance(UUID, UUID, public.attendance_status, TIMESTAMPTZ, TIMESTAMPTZ, TEXT);
DROP FUNCTION IF EXISTS public.rpc_superadmin_edit_attendance(UUID, UUID, public.attendance_status, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, DATE, BOOLEAN, BOOLEAN, INTEGER, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN, TEXT, JSONB);
CREATE OR REPLACE FUNCTION public.rpc_superadmin_edit_attendance(
  p_actor_id UUID,
  p_attendance_id UUID,
  p_status public.attendance_status,
  p_check_in_at TIMESTAMPTZ DEFAULT NULL,
  p_check_out_at TIMESTAMPTZ DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_work_date DATE DEFAULT NULL,
  p_clear_check_in BOOLEAN DEFAULT false,
  p_clear_check_out BOOLEAN DEFAULT false,
  p_total_break_minutes INTEGER DEFAULT NULL,
  p_short_break_minutes INTEGER DEFAULT NULL,
  p_working_minutes INTEGER DEFAULT NULL,
  p_overtime_minutes INTEGER DEFAULT NULL,
  p_is_late BOOLEAN DEFAULT NULL,
  p_is_early_departure BOOLEAN DEFAULT NULL,
  p_approval_status TEXT DEFAULT NULL,
  p_breaks JSONB DEFAULT NULL,
  p_task_assigned TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_old public.attendance%ROWTYPE;
  v_new public.attendance%ROWTYPE;
  v_work_date DATE;
  v_check_in TIMESTAMPTZ;
  v_check_out TIMESTAMPTZ;
  v_working_mins INTEGER;
  v_main_break INTEGER;
  v_short_break INTEGER;
  v_approval TEXT;
  v_break_item JSONB;
  v_b_start TIMESTAMPTZ;
  v_b_end TIMESTAMPTZ;
  v_b_dur INTEGER;
BEGIN
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND role = 'superadmin' AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin can edit existing attendance records.';
  END IF;

  SELECT * INTO v_old FROM public.attendance WHERE id = p_attendance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found.';
  END IF;

  v_work_date := COALESCE(p_work_date, v_old.work_date);
  v_check_in := CASE WHEN COALESCE(p_clear_check_in, false) THEN NULL ELSE COALESCE(p_check_in_at, v_old.check_in_at) END;
  v_check_out := CASE WHEN COALESCE(p_clear_check_out, false) THEN NULL ELSE COALESCE(p_check_out_at, v_old.check_out_at) END;

  IF v_check_in IS NOT NULL AND v_check_out IS NOT NULL AND v_check_out < v_check_in THEN
    RAISE EXCEPTION 'Check-out time cannot be earlier than check-in time.';
  END IF;

  IF p_breaks IS NOT NULL AND jsonb_typeof(p_breaks) = 'array' THEN
    DELETE FROM public.attendance_breaks WHERE attendance_id = p_attendance_id;
    FOR v_break_item IN SELECT * FROM jsonb_array_elements(p_breaks)
    LOOP
      v_b_start := (v_break_item->>'break_start_at')::TIMESTAMPTZ;
      v_b_end := CASE WHEN NULLIF(v_break_item->>'break_end_at', '') IS NOT NULL THEN (v_break_item->>'break_end_at')::TIMESTAMPTZ ELSE NULL END;
      IF v_b_end IS NOT NULL AND v_b_end < v_b_start THEN
        RAISE EXCEPTION 'Break end time cannot be earlier than break start time.';
      END IF;
      v_b_dur := COALESCE(
        NULLIF(v_break_item->>'duration_minutes', '')::INTEGER,
        CASE WHEN v_b_end IS NOT NULL THEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_b_end - v_b_start)) / 60)::INTEGER) ELSE 0 END
      );
      INSERT INTO public.attendance_breaks (
        organization_id, attendance_id, employee_id, work_date, break_type,
        break_start_at, break_end_at, duration_minutes, notes
      ) VALUES (
        v_old.organization_id,
        p_attendance_id,
        v_old.employee_id,
        v_work_date,
        CASE WHEN COALESCE(v_break_item->>'break_type', 'main_break') = 'short_break' THEN 'short_break' ELSE 'main_break' END,
        v_b_start,
        v_b_end,
        GREATEST(0, v_b_dur),
        NULLIF(TRIM(COALESCE(v_break_item->>'notes', '')), '')
      );
    END LOOP;

    SELECT
      COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'main_break'), 0)::INTEGER,
      COALESCE(SUM(duration_minutes) FILTER (WHERE break_type = 'short_break'), 0)::INTEGER
    INTO v_main_break, v_short_break
    FROM public.attendance_breaks
    WHERE attendance_id = p_attendance_id;
  ELSE
    v_main_break := v_old.total_break_minutes;
    v_short_break := v_old.short_break_minutes;
  END IF;

  v_main_break := GREATEST(0, COALESCE(p_total_break_minutes, v_main_break, 0));
  v_short_break := GREATEST(0, COALESCE(p_short_break_minutes, v_short_break, 0));

  IF p_working_minutes IS NOT NULL THEN
    v_working_mins := GREATEST(0, p_working_minutes);
  ELSIF v_check_in IS NOT NULL AND v_check_out IS NOT NULL THEN
    v_working_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_check_out - v_check_in)) / 60)::INTEGER);
  ELSIF COALESCE(p_clear_check_in, false) OR COALESCE(p_clear_check_out, false) THEN
    v_working_mins := 0;
  ELSE
    v_working_mins := v_old.working_minutes;
  END IF;

  v_approval := CASE
    WHEN p_approval_status IN ('pending', 'approved', 'rejected') THEN p_approval_status
    ELSE v_old.approval_status
  END;

  UPDATE public.attendance
  SET work_date = v_work_date,
      status = p_status,
      check_in_at = v_check_in,
      check_out_at = v_check_out,
      working_minutes = v_working_mins,
      total_break_minutes = v_main_break,
      short_break_minutes = v_short_break,
      overtime_minutes = GREATEST(0, COALESCE(p_overtime_minutes, overtime_minutes, 0)),
      is_late = COALESCE(p_is_late, (p_status = 'late')),
      is_early_departure = COALESCE(p_is_early_departure, is_early_departure),
      approval_status = v_approval,
      approved_by = CASE WHEN v_approval IN ('approved', 'rejected') AND approval_status IS DISTINCT FROM v_approval THEN p_actor_id ELSE approved_by END,
      approved_at = CASE WHEN v_approval IN ('approved', 'rejected') AND approval_status IS DISTINCT FROM v_approval THEN now() ELSE approved_at END,
      notes = CASE WHEN p_notes IS NOT NULL THEN NULLIF(TRIM(p_notes), '') ELSE notes END,
      task_assigned = CASE WHEN p_task_assigned IS NOT NULL THEN NULLIF(TRIM(p_task_assigned), '') ELSE task_assigned END,
      last_edited_by = p_actor_id,
      last_edited_at = now()
  WHERE id = p_attendance_id
  RETURNING * INTO v_new;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, old_data, new_data
  ) VALUES (
    v_actor.organization_id, p_actor_id, v_actor.email, 'superadmin',
    'attendance.superadmin_edit', 'attendance', p_attendance_id::TEXT,
    to_jsonb(v_old), to_jsonb(v_new)
  );

  RETURN to_jsonb(v_new);
END;
$$;

-- 7D-2. Super Admin Only: Delete Attendance Record (Preserves Old Record in Audit Log)
CREATE OR REPLACE FUNCTION public.rpc_superadmin_delete_attendance(
  p_actor_id UUID,
  p_attendance_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_old public.attendance%ROWTYPE;
BEGIN
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND role = 'superadmin' AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin can delete attendance records.';
  END IF;

  SELECT * INTO v_old FROM public.attendance WHERE id = p_attendance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found.';
  END IF;

  DELETE FROM public.attendance WHERE id = p_attendance_id;

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, old_data
  ) VALUES (
    v_actor.organization_id, p_actor_id, v_actor.email, 'superadmin',
    'attendance.superadmin_delete', 'attendance', p_attendance_id::TEXT, to_jsonb(v_old)
  );

  RETURN jsonb_build_object('deleted', true, 'id', p_attendance_id);
END;
$$;

-- 7D-2B. Super Admin Only: Reset Employee / Admin / Staff Password Directly
CREATE OR REPLACE FUNCTION public.rpc_superadmin_reset_user_password(
  p_actor_id UUID,
  p_target_profile_id UUID,
  p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_target public.profiles%ROWTYPE;
BEGIN
  IF length(COALESCE(p_new_password, '')) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND role = 'superadmin' AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin can reset user passwords.';
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_profile_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found.';
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_new_password, gen_salt('bf', 10)),
      updated_at = now()
  WHERE id = p_target_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auth account not found for this user.';
  END IF;

  UPDATE public.profiles
  SET session_version = session_version + 1,
      updated_at = now()
  WHERE id = p_target_profile_id;

  INSERT INTO public.notifications (
    organization_id, user_id, title, message, type, action_url
  ) VALUES (
    v_target.organization_id,
    p_target_profile_id,
    'Password Reset by Super Admin',
    'Your login password was reset by Super Admin. Please sign in and change it from your Profile.',
    'warning',
    '/login'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_actor.organization_id, p_actor_id, v_actor.email, 'superadmin',
    'user.password_reset_by_superadmin', 'profiles', p_target_profile_id::TEXT,
    jsonb_build_object('target_email', v_target.email, 'target_role', v_target.role)
  );

  RETURN jsonb_build_object('ok', true, 'profile_id', p_target_profile_id, 'email', v_target.email);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_superadmin_reset_user_password(UUID, UUID, TEXT) TO authenticated;

-- 7D-3. Super Admin / Admin: Accept or Reject Employee Self Attendance
CREATE OR REPLACE FUNCTION public.rpc_review_attendance_approval(
  p_actor_id UUID,
  p_attendance_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_att public.attendance%ROWTYPE;
  v_emp public.employees%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid approval decision. Must be approved or rejected.';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND is_active = true AND is_approved = true;
  IF NOT FOUND OR v_actor.role NOT IN ('superadmin', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin or Admin can accept or reject attendance.';
  END IF;

  SELECT * INTO v_att FROM public.attendance WHERE id = p_attendance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_att.employee_id;

  IF v_actor.role = 'admin' THEN
    IF v_emp.profile_id = p_actor_id THEN
      RAISE EXCEPTION 'Forbidden: You cannot accept your own attendance.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.admin_department_scopes WHERE profile_id = p_actor_id)
       AND NOT EXISTS (SELECT 1 FROM public.admin_department_scopes WHERE profile_id = p_actor_id AND department_id = v_att.department_id) THEN
      RAISE EXCEPTION 'Forbidden: Employee is outside your department scope.';
    END IF;
  END IF;

  UPDATE public.attendance
  SET approval_status = p_decision,
      approved_by = p_actor_id,
      approved_at = now(),
      approval_notes = NULLIF(TRIM(p_notes), ''),
      status = CASE WHEN p_decision = 'rejected' THEN 'absent'::public.attendance_status ELSE status END
  WHERE id = p_attendance_id
  RETURNING * INTO v_att;

  INSERT INTO public.notifications (organization_id, user_id, title, message, type, action_url)
  VALUES (
    v_att.organization_id, v_emp.profile_id,
    CASE WHEN p_decision = 'approved' THEN 'Attendance Accepted!' ELSE 'Attendance Rejected' END,
    CASE WHEN p_decision = 'approved'
      THEN format('Your attendance for %s was accepted by %s.', v_att.work_date, COALESCE(NULLIF(v_actor.full_name, ''), v_actor.email))
      ELSE format('Your attendance for %s was rejected by %s.%s', v_att.work_date, COALESCE(NULLIF(v_actor.full_name, ''), v_actor.email), COALESCE(' Reason: ' || NULLIF(TRIM(p_notes), ''), ''))
    END,
    CASE WHEN p_decision = 'approved' THEN 'success' ELSE 'error' END,
    '/employee/attendance'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_att.organization_id, p_actor_id, v_actor.email, v_actor.role::TEXT,
    'attendance.approval_' || p_decision, 'attendance', p_attendance_id::TEXT,
    jsonb_build_object('approval_status', p_decision, 'notes', p_notes)
  );

  RETURN to_jsonb(v_att);
END;
$$;

-- 7E. Atomic Leave Review (Approve / Reject + Balance Update + Notification + Audit)
CREATE OR REPLACE FUNCTION public.rpc_review_leave_application(
  p_actor_id UUID,
  p_application_id UUID,
  p_decision public.leave_status,
  p_comments TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_settings public.company_settings%ROWTYPE;
  v_app public.leave_applications%ROWTYPE;
  v_emp public.employees%ROWTYPE;
  v_year INTEGER;
  v_d DATE;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid leave decision.';
  END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND is_active = true AND is_approved = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  SELECT * INTO v_app FROM public.leave_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave application not found.';
  END IF;

  IF v_app.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending leave applications can be reviewed.';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_app.employee_id;
  IF v_emp.profile_id = p_actor_id THEN
    RAISE EXCEPTION 'Forbidden: You cannot approve or reject your own leave.';
  END IF;

  SELECT * INTO v_settings FROM public.company_settings WHERE organization_id = v_app.organization_id;

  IF v_actor.role = 'superadmin' THEN
    NULL; -- Always allowed
  ELSIF v_actor.role = 'admin' THEN
    IF NOT (COALESCE(v_settings.admin_can_approve_leave, true) AND v_actor.can_approve_leave) THEN
      RAISE EXCEPTION 'Forbidden: Super Admin has not enabled leave approval for this Admin.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.admin_department_scopes WHERE profile_id = p_actor_id)
       AND NOT EXISTS (SELECT 1 FROM public.admin_department_scopes WHERE profile_id = p_actor_id AND department_id = v_app.department_id) THEN
      RAISE EXCEPTION 'Forbidden: Employee is outside your department scope.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Forbidden: Only Super Admin or authorized Admin can review leave.';
  END IF;

  UPDATE public.leave_applications
  SET status = p_decision,
      reviewed_by = p_actor_id,
      reviewed_at = now(),
      review_comments = p_comments
  WHERE id = p_application_id
  RETURNING * INTO v_app;

  v_year := EXTRACT(YEAR FROM v_app.start_date)::INTEGER;

  IF p_decision = 'approved' THEN
    UPDATE public.leave_balances
    SET used_days = used_days + v_app.total_days,
        pending_days = GREATEST(0, pending_days - v_app.total_days),
        updated_at = now()
    WHERE employee_id = v_app.employee_id AND leave_type_id = v_app.leave_type_id AND year = v_year;

    -- Mark leave days in attendance table if not already present
    v_d := v_app.start_date;
    WHILE v_d <= v_app.end_date LOOP
      INSERT INTO public.attendance (
        organization_id, employee_id, department_id, work_date, status, marked_by, marked_via, notes
      ) VALUES (
        v_app.organization_id, v_app.employee_id, v_app.department_id, v_d, 'on_leave', p_actor_id, 'leave_sync',
        'Approved leave: ' || COALESCE(p_comments, v_app.reason)
      )
      ON CONFLICT (employee_id, work_date) DO NOTHING;
      v_d := v_d + 1;
    END LOOP;
  ELSE
    UPDATE public.leave_balances
    SET pending_days = GREATEST(0, pending_days - v_app.total_days),
        updated_at = now()
    WHERE employee_id = v_app.employee_id AND leave_type_id = v_app.leave_type_id AND year = v_year;
  END IF;

  INSERT INTO public.notifications (organization_id, user_id, title, message, type, action_url)
  VALUES (
    v_app.organization_id, v_emp.profile_id,
    'Leave Request ' || INITCAP(p_decision::TEXT),
    format('Your leave request (%s to %s) was %s.', v_app.start_date, v_app.end_date, p_decision::TEXT),
    CASE WHEN p_decision = 'approved' THEN 'success' ELSE 'warning' END,
    '/employee/leave'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_app.organization_id, p_actor_id, v_actor.email, v_actor.role::TEXT,
    'leave.' || p_decision::TEXT, 'leave_applications', p_application_id::TEXT,
    jsonb_build_object('status', p_decision, 'comments', p_comments)
  );

  RETURN to_jsonb(v_app);
END;
$$;

-- 7F. Assign Department & Activate Pending User (Welcome Gate -> Active Employee)
CREATE OR REPLACE FUNCTION public.rpc_assign_and_activate_employee(
  p_actor_id UUID,
  p_target_profile_id UUID,
  p_department_id UUID,
  p_shift_id UUID DEFAULT NULL,
  p_designation TEXT DEFAULT 'Associate',
  p_reporting_manager_id UUID DEFAULT NULL,
  p_role public.app_role DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_shift_id UUID;
  v_emp public.employees%ROWTYPE;
  v_lt RECORD;
  v_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
BEGIN
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id AND is_active = true AND is_approved = true;
  IF NOT FOUND OR v_actor.role NOT IN ('superadmin', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin or Admin can assign and activate employees.';
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target profile not found.';
  END IF;

  IF p_role IS NOT NULL AND p_role <> v_target.role THEN
    IF v_actor.role <> 'superadmin' THEN
      IF p_role IN ('superadmin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Admin cannot promote users to Admin or Super Admin.';
      END IF;
    END IF;
  END IF;

  v_shift_id := p_shift_id;
  IF v_shift_id IS NULL THEN
    SELECT id INTO v_shift_id FROM public.shifts WHERE organization_id = v_target.organization_id AND is_default = true LIMIT 1;
  END IF;

  UPDATE public.profiles
  SET onboarding_status = 'active',
      is_approved = true,
      is_active = true,
      role = COALESCE(p_role, role),
      session_version = session_version + 1
  WHERE id = p_target_profile_id
  RETURNING * INTO v_target;

  UPDATE public.employees
  SET department_id = p_department_id,
      shift_id = v_shift_id,
      designation = COALESCE(NULLIF(p_designation, ''), designation),
      reporting_manager_id = COALESCE(p_reporting_manager_id, reporting_manager_id),
      employment_status = 'active'
  WHERE profile_id = p_target_profile_id
  RETURNING * INTO v_emp;

  -- Provision annual leave balances for the active employee
  FOR v_lt IN
    SELECT id, default_days_per_year FROM public.leave_types
    WHERE organization_id = v_target.organization_id AND is_active = true
  LOOP
    INSERT INTO public.leave_balances (employee_id, leave_type_id, year, allocated_days)
    VALUES (v_emp.id, v_lt.id, v_year, v_lt.default_days_per_year)
    ON CONFLICT (employee_id, leave_type_id, year) DO NOTHING;
  END LOOP;

  INSERT INTO public.notifications (organization_id, user_id, title, message, type, action_url)
  VALUES (
    v_target.organization_id, p_target_profile_id,
    'Account Activated!',
    'Your department and shift have been assigned. You can now access your dashboard and mark attendance.',
    'success', '/employee/dashboard'
  );

  INSERT INTO public.audit_logs (
    organization_id, actor_id, actor_email, actor_role, action, entity_type, entity_id, new_data
  ) VALUES (
    v_target.organization_id, p_actor_id, v_actor.email, v_actor.role::TEXT,
    'employee.assign_and_activate', 'employees', v_emp.id::TEXT,
    jsonb_build_object('profile_id', p_target_profile_id, 'department_id', p_department_id, 'shift_id', v_shift_id, 'role', v_target.role)
  );

  RETURN jsonb_build_object('profile', to_jsonb(v_target), 'employee', to_jsonb(v_emp));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_resolve_login_email(
  p_identifier TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ident TEXT := TRIM(COALESCE(p_identifier, ''));
  v_email TEXT;
  v_count INTEGER := 0;
BEGIN
  IF v_ident = '' THEN
    RETURN jsonb_build_object('email', NULL, 'ambiguous', false);
  END IF;

  IF position('@' in v_ident) > 0 THEN
    RETURN jsonb_build_object('email', LOWER(v_ident), 'ambiguous', false);
  END IF;

  SELECT p.email
  INTO v_email
  FROM public.employees e
  JOIN public.profiles p ON p.id = e.profile_id
  WHERE e.deleted_at IS NULL
    AND UPPER(e.employee_code) = UPPER(v_ident)
  LIMIT 1;

  IF v_email IS NOT NULL THEN
    RETURN jsonb_build_object('email', LOWER(v_email), 'ambiguous', false);
  END IF;

  SELECT COUNT(*), MIN(LOWER(email))
  INTO v_count, v_email
  FROM public.profiles
  WHERE LOWER(full_name) = LOWER(v_ident);

  IF v_count = 1 AND v_email IS NOT NULL THEN
    RETURN jsonb_build_object('email', v_email, 'ambiguous', false);
  ELSIF v_count > 1 THEN
    RETURN jsonb_build_object('email', NULL, 'ambiguous', true);
  END IF;

  RETURN jsonb_build_object('email', NULL, 'ambiguous', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_resolve_login_email(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_create_employee_account(
  p_actor_id UUID,
  p_email TEXT,
  p_password TEXT,
  p_full_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_department_id UUID DEFAULT NULL,
  p_shift_id UUID DEFAULT NULL,
  p_designation TEXT DEFAULT 'Associate',
  p_reporting_manager_id UUID DEFAULT NULL,
  p_role public.app_role DEFAULT 'employee',
  p_can_approve_leave BOOLEAN DEFAULT false,
  p_can_assist_attendance BOOLEAN DEFAULT false,
  p_branch_location TEXT DEFAULT 'Headquarters',
  p_joining_date DATE DEFAULT CURRENT_DATE,
  p_employment_status TEXT DEFAULT 'active'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_full_name TEXT := TRIM(COALESCE(p_full_name, ''));
  v_user_id UUID := gen_random_uuid();
  v_dept_id UUID := p_department_id;
  v_activated JSONB;
  v_emp public.employees%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_actor_id THEN
    RAISE EXCEPTION 'Forbidden: Actor mismatch.';
  END IF;

  SELECT * INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id AND is_active = true AND is_approved = true;

  IF NOT FOUND OR v_actor.role NOT IN ('superadmin', 'admin') THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin or Admin can create employee accounts.';
  END IF;

  IF p_role IN ('superadmin', 'admin') AND v_actor.role <> 'superadmin' THEN
    RAISE EXCEPTION 'Forbidden: Only Super Admin can create Admin or Super Admin accounts.';
  END IF;

  IF v_email = '' OR position('@' in v_email) = 0 THEN
    RAISE EXCEPTION 'Valid work email is required.';
  END IF;

  IF v_full_name = '' THEN
    RAISE EXCEPTION 'Full name is required.';
  END IF;

  IF length(COALESCE(p_password, '')) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.';
  END IF;

  IF v_dept_id IS NULL THEN
    SELECT id INTO v_dept_id
    FROM public.departments
    WHERE organization_id = v_actor.organization_id AND deleted_at IS NULL
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF v_dept_id IS NULL THEN
    RAISE EXCEPTION 'Please create at least one department first.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE id = v_dept_id AND organization_id = v_actor.organization_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Department not found in your organization.';
  END IF;

  IF v_actor.role = 'admin' AND NOT public.has_department_scope(v_dept_id) THEN
    RAISE EXCEPTION 'Forbidden: You cannot create employees outside your department scope.';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = v_email) THEN
    RAISE EXCEPTION 'An account with this email already exists.';
  END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
    email_change_token_new, email_change, created_at, updated_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf', 10)),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', v_full_name, 'phone', NULLIF(TRIM(COALESCE(p_phone, '')), '')),
    '', '', '', '',
    now(), now()
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_user_id,
    v_user_id::TEXT,
    jsonb_build_object('sub', v_user_id::TEXT, 'email', v_email),
    'email',
    now(), now(), now()
  );

  v_activated := public.rpc_assign_and_activate_employee(
    p_actor_id,
    v_user_id,
    v_dept_id,
    p_shift_id,
    COALESCE(NULLIF(TRIM(p_designation), ''), 'Associate'),
    p_reporting_manager_id,
    p_role
  );

  IF v_actor.role = 'superadmin' AND (COALESCE(p_can_approve_leave, false) OR COALESCE(p_can_assist_attendance, false)) THEN
    UPDATE public.profiles
    SET can_approve_leave = COALESCE(p_can_approve_leave, false),
        can_assist_attendance = COALESCE(p_can_assist_attendance, false),
        updated_at = now()
    WHERE id = v_user_id;
  END IF;

  UPDATE public.employees
  SET branch_location = COALESCE(NULLIF(TRIM(p_branch_location), ''), 'Headquarters'),
      joining_date = COALESCE(p_joining_date, CURRENT_DATE),
      employment_status = CASE
        WHEN p_employment_status IN ('pending', 'active', 'probation', 'on_notice', 'inactive', 'terminated')
        THEN p_employment_status
        ELSE 'active'
      END,
      updated_at = now()
  WHERE profile_id = v_user_id
  RETURNING * INTO v_emp;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_user_id;

  RETURN jsonb_build_object('profile', to_jsonb(v_profile), 'employee', to_jsonb(v_emp));
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_admin_create_employee_account(
  UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID, TEXT, UUID, public.app_role, BOOLEAN, BOOLEAN, TEXT, DATE, TEXT
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_department_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Public/Authenticated metadata read
DROP POLICY IF EXISTS "roles_read" ON public.roles;
CREATE POLICY "roles_read" ON public.roles FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "orgs_read" ON public.organizations;
CREATE POLICY "orgs_read" ON public.organizations FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "shifts_read" ON public.shifts;
CREATE POLICY "shifts_read" ON public.shifts FOR SELECT TO authenticated USING (public.is_active_approved_user());

DROP POLICY IF EXISTS "shifts_superadmin_all" ON public.shifts;
CREATE POLICY "shifts_superadmin_all" ON public.shifts FOR ALL TO authenticated
  USING (public.current_app_role() IN ('superadmin', 'admin'))
  WITH CHECK (public.current_app_role() IN ('superadmin', 'admin'));

DROP POLICY IF EXISTS "departments_read" ON public.departments;
CREATE POLICY "departments_read" ON public.departments FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('superadmin', 'admin') OR public.is_active_approved_user());

DROP POLICY IF EXISTS "departments_manage" ON public.departments;
CREATE POLICY "departments_manage" ON public.departments FOR ALL TO authenticated
  USING (public.current_app_role() IN ('superadmin', 'admin'))
  WITH CHECK (public.current_app_role() IN ('superadmin', 'admin'));

-- Profiles: own profile always readable (for welcome gate), superadmin/admin can read org profiles
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.current_app_role() IN ('superadmin', 'admin')
    OR (public.current_app_role() = 'staff' AND EXISTS (
      SELECT 1 FROM public.employees e WHERE e.profile_id = profiles.id AND public.has_department_scope(e.department_id)
    ))
  );

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.current_app_role() = 'superadmin')
  WITH CHECK (id = auth.uid() OR public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS "profiles_delete_superadmin" ON public.profiles;
CREATE POLICY "profiles_delete_superadmin" ON public.profiles FOR DELETE TO authenticated
  USING (public.current_app_role() = 'superadmin' AND id <> auth.uid());

-- Employees
DROP POLICY IF EXISTS "employees_select" ON public.employees;
CREATE POLICY "employees_select" ON public.employees FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.current_app_role() = 'superadmin'
    OR (public.current_app_role() IN ('admin', 'staff') AND (department_id IS NULL OR public.has_department_scope(department_id)))
  );

DROP POLICY IF EXISTS "employees_manage" ON public.employees;
CREATE POLICY "employees_manage" ON public.employees FOR ALL TO authenticated
  USING (public.current_app_role() IN ('superadmin', 'admin'))
  WITH CHECK (public.current_app_role() IN ('superadmin', 'admin'));

-- Attendance: STRICTLY blocks pending_assignment users and unauthorized edits
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
CREATE POLICY "attendance_select" ON public.attendance FOR SELECT TO authenticated
  USING (
    (public.is_active_approved_user() AND EXISTS (
      SELECT 1 FROM public.employees e WHERE e.id = attendance.employee_id AND e.profile_id = auth.uid()
    ))
    OR public.current_app_role() = 'superadmin'
    OR (public.current_app_role() IN ('admin', 'staff') AND public.has_department_scope(department_id))
  );

DROP POLICY IF EXISTS "attendance_update_superadmin_only" ON public.attendance;
CREATE POLICY "attendance_update_superadmin_only" ON public.attendance FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS "attendance_delete_superadmin_only" ON public.attendance;
CREATE POLICY "attendance_delete_superadmin_only" ON public.attendance FOR DELETE TO authenticated
  USING (public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS "attendance_breaks_select" ON public.attendance_breaks;
CREATE POLICY "attendance_breaks_select" ON public.attendance_breaks FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('superadmin', 'admin', 'staff')
    OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id = attendance_breaks.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "attendance_breaks_superadmin" ON public.attendance_breaks;
CREATE POLICY "attendance_breaks_superadmin" ON public.attendance_breaks FOR ALL TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

-- Attendance Corrections
DROP POLICY IF EXISTS "corrections_select" ON public.attendance_corrections;
CREATE POLICY "corrections_select" ON public.attendance_corrections FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'superadmin'
    OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id = attendance_corrections.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "corrections_insert_own" ON public.attendance_corrections;
CREATE POLICY "corrections_insert_own" ON public.attendance_corrections FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_user()
    AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = attendance_corrections.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "corrections_superadmin_update" ON public.attendance_corrections;
CREATE POLICY "corrections_superadmin_update" ON public.attendance_corrections FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

-- Leave Types & Holidays & Settings
DROP POLICY IF EXISTS "leave_types_read" ON public.leave_types;
CREATE POLICY "leave_types_read" ON public.leave_types FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "holidays_read" ON public.holidays;
CREATE POLICY "holidays_read" ON public.holidays FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "holidays_superadmin" ON public.holidays;
CREATE POLICY "holidays_superadmin" ON public.holidays FOR ALL TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS "settings_read" ON public.company_settings;
CREATE POLICY "settings_read" ON public.company_settings FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "settings_superadmin" ON public.company_settings;
CREATE POLICY "settings_superadmin" ON public.company_settings FOR ALL TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

-- Leave Balances & Applications
DROP POLICY IF EXISTS "leave_balances_select" ON public.leave_balances;
CREATE POLICY "leave_balances_select" ON public.leave_balances FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('superadmin', 'admin')
    OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id = leave_balances.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "leave_apps_select" ON public.leave_applications;
CREATE POLICY "leave_apps_select" ON public.leave_applications FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'superadmin'
    OR (public.current_app_role() IN ('admin', 'staff') AND public.has_department_scope(department_id))
    OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id = leave_applications.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "leave_apps_insert" ON public.leave_applications;
CREATE POLICY "leave_apps_insert" ON public.leave_applications FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_approved_user()
    AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = leave_applications.employee_id AND e.profile_id = auth.uid())
  );

DROP POLICY IF EXISTS "leave_apps_superadmin_all" ON public.leave_applications;
CREATE POLICY "leave_apps_superadmin_all" ON public.leave_applications FOR ALL TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS "leave_balances_superadmin_all" ON public.leave_balances;
CREATE POLICY "leave_balances_superadmin_all" ON public.leave_balances FOR ALL TO authenticated
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

-- Notifications
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own" ON public.notifications FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.current_app_role() = 'superadmin')
  WITH CHECK (user_id = auth.uid() OR public.current_app_role() = 'superadmin');

-- Audit Logs: Read-only for Super Admin; NO UPDATE/DELETE policies
DROP POLICY IF EXISTS "audit_logs_superadmin_read" ON public.audit_logs;
CREATE POLICY "audit_logs_superadmin_read" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.current_app_role() = 'superadmin');

-- ----------------------------------------------------------------------------
-- 9. SEED DEFAULT ENTERPRISE DATA (IDEMPOTENT)
-- ----------------------------------------------------------------------------
INSERT INTO public.organizations (id, name, slug, timezone)
VALUES ('00000000-0000-0000-0000-000000000001', 'PulseAttend Enterprise HQ', 'pulseattend-hq', 'Asia/Kolkata')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.roles (name, display_name, description, hierarchy_level) VALUES
  ('superadmin', 'Super Admin', 'Unrestricted organization control, attendance edits, rules, and audit logs.', 100),
  ('admin', 'Admin', 'Controlled employee management, bulk attendance, and delegated leave approvals.', 70),
  ('staff', 'Staff', 'Department-scoped attendance viewing and assisted operations.', 40),
  ('employee', 'Employee', 'Personal dashboard, self check-in/out, leave requests, and history.', 10)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.permissions (code, module, description) VALUES
  ('system.settings', 'settings', 'Modify attendance rules, holidays, shifts, and org settings'),
  ('audit.view', 'audit', 'View immutable system audit logs'),
  ('admins.manage', 'admins', 'Create, edit, and deactivate Admin accounts'),
  ('employees.manage', 'employees', 'Create, edit, assign departments, and activate employees'),
  ('departments.manage', 'departments', 'Create and edit departments and heads'),
  ('attendance.mark_self', 'attendance', 'Mark own daily check-in and check-out'),
  ('attendance.mark_bulk', 'attendance', 'Mark attendance for individual or multiple employees'),
  ('attendance.edit', 'attendance', 'Edit previously submitted attendance timestamps or statuses'),
  ('leave.apply', 'leave', 'Apply for and cancel own leave requests'),
  ('leave.review', 'leave', 'Approve or reject employee leave requests'),
  ('reports.export', 'reports', 'Export CSV, Excel, and PDF attendance reports')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_code) VALUES
  ('superadmin', 'system.settings'),
  ('superadmin', 'audit.view'),
  ('superadmin', 'admins.manage'),
  ('superadmin', 'employees.manage'),
  ('superadmin', 'departments.manage'),
  ('superadmin', 'attendance.mark_self'),
  ('superadmin', 'attendance.mark_bulk'),
  ('superadmin', 'attendance.edit'),
  ('superadmin', 'leave.apply'),
  ('superadmin', 'leave.review'),
  ('superadmin', 'reports.export'),
  ('admin', 'employees.manage'),
  ('admin', 'departments.manage'),
  ('admin', 'attendance.mark_self'),
  ('admin', 'attendance.mark_bulk'),
  ('admin', 'leave.apply'),
  ('admin', 'leave.review'),
  ('admin', 'reports.export'),
  ('staff', 'attendance.mark_self'),
  ('staff', 'leave.apply'),
  ('employee', 'attendance.mark_self'),
  ('employee', 'leave.apply')
ON CONFLICT DO NOTHING;

INSERT INTO public.shifts (organization_id, name, start_time, end_time, grace_period_minutes, half_day_minutes, full_day_minutes, overtime_threshold_minutes, is_default)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'General Day Shift', '09:00:00', '18:00:00', 15, 240, 480, 510, true),
  ('00000000-0000-0000-0000-000000000001', 'Morning Shift', '07:00:00', '16:00:00', 15, 240, 480, 510, false),
  ('00000000-0000-0000-0000-000000000001', 'Night Shift', '21:00:00', '06:00:00', 15, 240, 480, 510, false)
ON CONFLICT (organization_id, name) DO NOTHING;

INSERT INTO public.departments (organization_id, name, code, description) VALUES
  ('00000000-0000-0000-0000-000000000001', 'Human Resources', 'HR', 'People operations, onboarding, and compliance'),
  ('00000000-0000-0000-0000-000000000001', 'IT Department', 'IT', 'Engineering, infrastructure, and security'),
  ('00000000-0000-0000-0000-000000000001', 'Finance', 'FIN', 'Accounting, payroll, and financial planning'),
  ('00000000-0000-0000-0000-000000000001', 'Marketing', 'MKT', 'Brand, growth, and communications'),
  ('00000000-0000-0000-0000-000000000001', 'Sales', 'SLS', 'Enterprise revenue and client partnerships'),
  ('00000000-0000-0000-0000-000000000001', 'Operations', 'OPS', 'Daily operations and logistics'),
  ('00000000-0000-0000-0000-000000000001', 'Administration', 'ADM', 'Executive administration and facilities')
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO public.leave_types (organization_id, name, code, default_days_per_year, is_paid, requires_document) VALUES
  ('00000000-0000-0000-0000-000000000001', 'Casual Leave', 'CL', 12, true, false),
  ('00000000-0000-0000-0000-000000000001', 'Sick Leave', 'SL', 10, true, true),
  ('00000000-0000-0000-0000-000000000001', 'Earned Leave', 'EL', 15, true, false),
  ('00000000-0000-0000-0000-000000000001', 'Paid Leave', 'PL', 10, true, false),
  ('00000000-0000-0000-0000-000000000001', 'Unpaid Leave', 'UL', 30, false, false),
  ('00000000-0000-0000-0000-000000000001', 'Emergency Leave', 'EML', 5, true, true),
  ('00000000-0000-0000-0000-000000000001', 'Other Leave', 'OTH', 5, false, false)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO public.company_settings (organization_id)
VALUES ('00000000-0000-0000-0000-000000000001')
ON CONFLICT (organization_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 9B. SEED DEFAULT DEMO ACCOUNTS (1 SUPER ADMIN, 1 ADMIN, 2 EMPLOYEES)
-- ----------------------------------------------------------------------------
-- Default Credentials:
--   Super Admin : superadmin@pulseattend.local (or username: superadmin) / Superadmin@05
--   Admin       : admin@pulseattend.local (or username: admin) / Admin@1234
--   Employee 1  : employee1@pulseattend.local (or EMP-1003) / Employee@1234
--   Employee 2  : employee2@pulseattend.local (or EMP-1004) / Employee@1234
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_org_id UUID := '00000000-0000-0000-0000-000000000001';
  v_shift_id UUID;
  v_dept_adm UUID;
  v_dept_hr UUID;
  v_dept_it UUID;
  v_sa_id UUID := '10000000-0000-0000-0000-000000000001';
  v_adm_id UUID := '10000000-0000-0000-0000-000000000002';
  v_emp1_id UUID := '10000000-0000-0000-0000-000000000003';
  v_emp2_id UUID := '10000000-0000-0000-0000-000000000004';
  v_emp1_row UUID;
  v_emp2_row UUID;
  v_att1_id UUID;
  v_lt RECORD;
  v_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_today DATE := CURRENT_DATE;
BEGIN
  SELECT id INTO v_shift_id FROM public.shifts WHERE organization_id = v_org_id AND is_default = true LIMIT 1;
  SELECT id INTO v_dept_adm FROM public.departments WHERE organization_id = v_org_id AND code = 'ADM' LIMIT 1;
  SELECT id INTO v_dept_hr FROM public.departments WHERE organization_id = v_org_id AND code = 'HR' LIMIT 1;
  SELECT id INTO v_dept_it FROM public.departments WHERE organization_id = v_org_id AND code = 'IT' LIMIT 1;

  -- Helper inserts into auth.users + auth.identities (triggers handle_new_auth_user automatically)
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'superadmin@pulseattend.local') THEN
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
      email_change_token_new, email_change, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_sa_id, 'authenticated', 'authenticated',
      'superadmin@pulseattend.local', crypt('Superadmin@05', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Super Admin"}'::jsonb, '', '', '', '', now(), now()
    );
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_sa_id, v_sa_id::TEXT, jsonb_build_object('sub', v_sa_id::TEXT, 'email', 'superadmin@pulseattend.local'), 'email', now(), now(), now());
  ELSE
    SELECT id INTO v_sa_id FROM auth.users WHERE email = 'superadmin@pulseattend.local' LIMIT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'admin@pulseattend.local') THEN
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
      email_change_token_new, email_change, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_adm_id, 'authenticated', 'authenticated',
      'admin@pulseattend.local', crypt('Admin@1234', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Operations Admin"}'::jsonb, '', '', '', '', now(), now()
    );
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_adm_id, v_adm_id::TEXT, jsonb_build_object('sub', v_adm_id::TEXT, 'email', 'admin@pulseattend.local'), 'email', now(), now(), now());
  ELSE
    SELECT id INTO v_adm_id FROM auth.users WHERE email = 'admin@pulseattend.local' LIMIT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'employee1@pulseattend.local') THEN
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
      email_change_token_new, email_change, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_emp1_id, 'authenticated', 'authenticated',
      'employee1@pulseattend.local', crypt('Employee@1234', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Aarav Sharma"}'::jsonb, '', '', '', '', now(), now()
    );
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_emp1_id, v_emp1_id::TEXT, jsonb_build_object('sub', v_emp1_id::TEXT, 'email', 'employee1@pulseattend.local'), 'email', now(), now(), now());
  ELSE
    SELECT id INTO v_emp1_id FROM auth.users WHERE email = 'employee1@pulseattend.local' LIMIT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'employee2@pulseattend.local') THEN
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
      email_change_token_new, email_change, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_emp2_id, 'authenticated', 'authenticated',
      'employee2@pulseattend.local', crypt('Employee@1234', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Priya Nair"}'::jsonb, '', '', '', '', now(), now()
    );
    INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_emp2_id, v_emp2_id::TEXT, jsonb_build_object('sub', v_emp2_id::TEXT, 'email', 'employee2@pulseattend.local'), 'email', now(), now(), now());
  ELSE
    SELECT id INTO v_emp2_id FROM auth.users WHERE email = 'employee2@pulseattend.local' LIMIT 1;
  END IF;

  -- Activate & assign roles/departments for the 4 demo accounts
  UPDATE public.profiles
  SET role = 'superadmin', onboarding_status = 'active', is_approved = true, is_active = true,
      can_approve_leave = true, can_assist_attendance = true
  WHERE id = v_sa_id;

  UPDATE public.employees
  SET department_id = v_dept_adm, shift_id = v_shift_id,
      designation = 'Chief System Administrator', employment_status = 'active'
  WHERE profile_id = v_sa_id;

  UPDATE public.profiles
  SET role = 'admin', onboarding_status = 'active', is_approved = true, is_active = true,
      can_approve_leave = true, can_assist_attendance = true
  WHERE id = v_adm_id;

  UPDATE public.employees
  SET department_id = v_dept_hr, shift_id = v_shift_id,
      designation = 'HR & Operations Admin', reporting_manager_id = v_sa_id, employment_status = 'active'
  WHERE profile_id = v_adm_id;

  UPDATE public.profiles
  SET role = 'employee', onboarding_status = 'active', is_approved = true, is_active = true
  WHERE id IN (v_emp1_id, v_emp2_id);

  UPDATE public.employees
  SET department_id = v_dept_it, shift_id = v_shift_id,
      designation = 'Senior Software Engineer', reporting_manager_id = v_adm_id, employment_status = 'active'
  WHERE profile_id = v_emp1_id
  RETURNING id INTO v_emp1_row;

  UPDATE public.employees
  SET department_id = v_dept_hr, shift_id = v_shift_id,
      designation = 'People Operations Specialist', reporting_manager_id = v_adm_id, employment_status = 'active'
  WHERE profile_id = v_emp2_id
  RETURNING id INTO v_emp2_row;

  -- Provision leave balances for demo employees
  FOR v_lt IN SELECT id, default_days_per_year FROM public.leave_types WHERE organization_id = v_org_id AND is_active = true LOOP
    IF v_emp1_row IS NOT NULL THEN
      INSERT INTO public.leave_balances (employee_id, leave_type_id, year, allocated_days)
      VALUES (v_emp1_row, v_lt.id, v_year, v_lt.default_days_per_year)
      ON CONFLICT (employee_id, leave_type_id, year) DO NOTHING;
    END IF;
    IF v_emp2_row IS NOT NULL THEN
      INSERT INTO public.leave_balances (employee_id, leave_type_id, year, allocated_days)
      VALUES (v_emp2_row, v_lt.id, v_year, v_lt.default_days_per_year)
      ON CONFLICT (employee_id, leave_type_id, year) DO NOTHING;
    END IF;
  END LOOP;

  -- Seed demo attendance + break data (Employee 1 starts fresh today so they can click Check In Now; past 2 days seeded for history)
  IF v_emp1_row IS NOT NULL THEN
    INSERT INTO public.attendance (
      organization_id, employee_id, department_id, shift_id, work_date,
      check_in_at, check_out_at, working_minutes, total_break_minutes, short_break_minutes, status, is_late, approval_status, approved_by, approved_at, marked_by, marked_via
    ) VALUES (
      v_org_id, v_emp1_row, v_dept_it, v_shift_id, v_today - 1,
      ((v_today - 1)::TIMESTAMP + TIME '09:02:00') AT TIME ZONE 'Asia/Kolkata',
      ((v_today - 1)::TIMESTAMP + TIME '18:15:00') AT TIME ZONE 'Asia/Kolkata',
      553, 40, 12, 'present', false, 'approved', v_sa_id, now(), v_emp1_id, 'self'
    )
    ON CONFLICT (employee_id, work_date) DO NOTHING
    RETURNING id INTO v_att1_id;

    IF v_att1_id IS NOT NULL THEN
      INSERT INTO public.attendance_breaks (
        organization_id, attendance_id, employee_id, work_date, break_type, break_start_at, break_end_at, duration_minutes, notes
      ) VALUES
      (
        v_org_id, v_att1_id, v_emp1_row, v_today - 1, 'main_break',
        ((v_today - 1)::TIMESTAMP + TIME '13:10:00') AT TIME ZONE 'Asia/Kolkata',
        ((v_today - 1)::TIMESTAMP + TIME '13:50:00') AT TIME ZONE 'Asia/Kolkata',
        40, '1-Hour Flexible Lunch Break'
      ),
      (
        v_org_id, v_att1_id, v_emp1_row, v_today - 1, 'short_break',
        ((v_today - 1)::TIMESTAMP + TIME '16:05:00') AT TIME ZONE 'Asia/Kolkata',
        ((v_today - 1)::TIMESTAMP + TIME '16:17:00') AT TIME ZONE 'Asia/Kolkata',
        12, 'Restroom / Loo'
      );
    END IF;
  END IF;

  IF v_emp2_row IS NOT NULL THEN
    INSERT INTO public.attendance (
      organization_id, employee_id, department_id, shift_id, work_date,
      check_in_at, check_out_at, working_minutes, total_break_minutes, status, is_late, marked_by, marked_via
    ) VALUES (
      v_org_id, v_emp2_row, v_dept_hr, v_shift_id, v_today,
      (v_today::TIMESTAMP + TIME '09:28:00') AT TIME ZONE 'Asia/Kolkata',
      NULL, 0, 0, 'late', true, v_emp2_id, 'self'
    )
    ON CONFLICT (employee_id, work_date) DO NOTHING;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 10. ENABLE SUPABASE REALTIME FOR LIVE DASHBOARDS
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_breaks; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.leave_applications; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- HOW TO PROMOTE YOUR FIRST SUPER ADMIN (Run after signing up once in the UI):
-- ============================================================================
-- UPDATE public.profiles
-- SET role = 'superadmin',
--     onboarding_status = 'active',
--     is_approved = true,
--     is_active = true,
--     can_approve_leave = true,
--     can_assist_attendance = true
-- WHERE email = 'your-email@company.com';
--
-- UPDATE public.employees
-- SET department_id = (SELECT id FROM public.departments WHERE code = 'ADM' LIMIT 1),
--     shift_id = (SELECT id FROM public.shifts WHERE is_default = true LIMIT 1),
--     designation = 'Chief System Administrator',
--     employment_status = 'active'
-- WHERE profile_id = (SELECT id FROM public.profiles WHERE email = 'your-email@company.com');
-- ============================================================================

