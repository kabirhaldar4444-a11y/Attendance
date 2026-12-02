export type AppRole = 'superadmin' | 'admin' | 'staff' | 'employee';

export type OnboardingStatus =
  | 'pending_assignment'
  | 'active'
  | 'suspended'
  | 'offboarded';

export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'half_day'
  | 'absent'
  | 'on_leave'
  | 'holiday'
  | 'weekend';

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type CorrectionStatus = 'pending' | 'approved' | 'rejected';

export interface Profile {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  role: AppRole;
  onboarding_status: OnboardingStatus;
  is_approved: boolean;
  is_active: boolean;
  can_approve_leave: boolean;
  can_assist_attendance: boolean;
  session_version: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Department {
  id: string;
  organization_id: string;
  name: string;
  code: string;
  description: string | null;
  head_id: string | null;
  is_active: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Shift {
  id: string;
  organization_id: string;
  name: string;
  start_time: string;
  end_time: string;
  grace_period_minutes: number;
  half_day_minutes: number;
  full_day_minutes: number;
  overtime_threshold_minutes: number;
  is_default: boolean;
  is_active: boolean;
}

export interface Employee {
  id: string;
  profile_id: string;
  organization_id: string;
  employee_code: string;
  department_id: string | null;
  designation: string;
  reporting_manager_id: string | null;
  shift_id: string | null;
  joining_date: string;
  employment_status: string;
  branch_location: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  profiles?: Profile;
  departments?: Department | null;
  shifts?: Shift | null;
}

export interface AttendanceBreak {
  id: string;
  organization_id: string;
  attendance_id: string;
  employee_id: string;
  work_date: string;
  break_type?: 'main_break' | 'short_break';
  break_start_at: string;
  break_end_at: string | null;
  duration_minutes: number;
  notes: string | null;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  organization_id: string;
  employee_id: string;
  department_id: string | null;
  shift_id: string | null;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  working_minutes: number;
  total_break_minutes?: number;
  short_break_minutes?: number;
  overtime_minutes: number;
  status: AttendanceStatus;
  is_late: boolean;
  is_early_departure: boolean;
  is_holiday_work?: boolean;
  holiday_name?: string | null;
  approval_status?: 'pending' | 'approved' | 'rejected';
  approved_by?: string | null;
  approved_at?: string | null;
  approval_notes?: string | null;
  approver?: { full_name: string } | null;
  marked_by: string | null;
  marked_via: string;
  last_edited_by: string | null;
  last_edited_at: string | null;
  notes: string | null;
  task_assigned?: string | null;
  created_at: string;
  updated_at: string;
  is_virtual_absent?: boolean;
  employees?: Employee;
  departments?: Department | null;
  attendance_breaks?: AttendanceBreak[];
}

export interface LeaveType {
  id: string;
  organization_id: string;
  name: string;
  code: string;
  default_days_per_year: number;
  is_paid: boolean;
  requires_document: boolean;
  is_active: boolean;
}

export interface LeaveBalance {
  id: string;
  employee_id: string;
  leave_type_id: string;
  year: number;
  allocated_days: number;
  used_days: number;
  pending_days: number;
  leave_types?: LeaveType;
}

export interface LeaveApplication {
  id: string;
  organization_id: string;
  employee_id: string;
  department_id: string | null;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  reason: string;
  document_url: string | null;
  status: LeaveStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_comments: string | null;
  created_at: string;
  employees?: Employee;
  leave_types?: LeaveType;
  departments?: Department | null;
}

export interface CompanySettings {
  id: string;
  organization_id: string;
  office_start_time: string;
  office_end_time: string;
  grace_period_minutes: number;
  late_after_minutes: number;
  early_departure_minutes: number;
  half_day_hours: number;
  full_day_hours: number;
  overtime_enabled: boolean;
  max_break_minutes?: number;
  weekly_offs: number[];
  admin_can_approve_leave: boolean;
  allow_self_checkin: boolean;
  require_geolocation: boolean;
  timezone: string;
}

export interface Holiday {
  id: string;
  organization_id: string;
  name: string;
  holiday_date: string;
  is_optional: boolean;
  description: string | null;
}

export interface NotificationItem {
  id: string;
  organization_id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error' | 'announcement';
  is_read: boolean;
  action_url: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  organization_id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface AuthSessionUser {
  userId: string;
  employeeId: string | null;
  organizationId: string;
  email: string;
  fullName: string;
  role: AppRole;
  onboardingStatus: OnboardingStatus;
  isApproved: boolean;
  isActive: boolean;
  departmentId: string | null;
  departmentName: string | null;
  shiftId: string | null;
  canApproveLeave: boolean;
  canAssistAttendance: boolean;
  scopedDepartmentIds: string[];
  sessionVersion: number;
  jti: string;
}

