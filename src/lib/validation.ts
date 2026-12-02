import { z } from 'zod';

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Enter your work email, full name, or employee ID'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid work email address'),
  phone: z.string().trim().min(7, 'Enter a valid phone number').max(20).optional().or(z.literal('')),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export const resetPasswordSchema = z.object({
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[0-9]/, 'Include at least one number'),
});

export const superadminResetUserPasswordSchema = z.object({
  profileId: z.string().uuid('Invalid user profile identifier'),
  newPassword: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password is too long'),
});

export const updateOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(6, 'New password must be at least 6 characters')
      .max(128, 'Password is too long'),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New password and confirmation do not match',
    path: ['confirmPassword'],
  });

export const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  phone: z.string().trim().max(20).optional().nullable(),
  password: z.string().min(8).optional(),
  role: z.enum(['admin', 'staff', 'employee']).default('employee'),
  departmentId: z.string().uuid('Select a department'),
  shiftId: z.string().uuid().optional().nullable(),
  designation: z.string().trim().min(2).max(80),
  reportingManagerId: z.string().uuid().optional().nullable(),
  joiningDate: z.string().optional(),
  employmentStatus: z.enum(['active', 'probation', 'on_notice', 'inactive']).default('active'),
  branchLocation: z.string().trim().max(80).default('Headquarters'),
  canApproveLeave: z.boolean().optional(),
  canAssistAttendance: z.boolean().optional(),
});

export const assignPendingUserSchema = z.object({
  profileId: z.string().uuid(),
  departmentId: z.string().uuid('Select a department'),
  shiftId: z.string().uuid().optional().nullable(),
  designation: z.string().trim().min(2).max(80).default('Associate'),
  reportingManagerId: z.string().uuid().optional().nullable(),
  role: z.enum(['admin', 'staff', 'employee']).optional(),
});

export const departmentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(16).toUpperCase(),
  description: z.string().trim().max(300).optional().nullable(),
  headId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const bulkAttendanceSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, 'Select at least one employee'),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid work date (YYYY-MM-DD)'),
  status: z.enum(['present', 'late', 'half_day', 'absent', 'on_leave', 'holiday']).default('present'),
  notes: z.string().trim().max(250).optional().nullable(),
});

export const attendanceBreakEditSchema = z.object({
  id: z.string().optional(),
  break_type: z.enum(['main_break', 'short_break']).default('main_break'),
  break_start_at: z.string().min(1, 'Break start time is required'),
  break_end_at: z.string().optional().nullable(),
  duration_minutes: z.coerce.number().int().min(0).max(1440).optional(),
  notes: z.string().trim().max(200).optional().nullable(),
});

export const superadminEditAttendanceSchema = z.object({
  attendanceId: z
    .string()
    .refine(
      (v) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ||
        /^unmarked:[0-9a-f-]+:\d{4}-\d{2}-\d{2}$/i.test(v),
      'Invalid attendance identifier'
    ),
  employeeId: z.string().uuid().optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid work date').optional(),
  status: z.enum(['present', 'late', 'half_day', 'absent', 'on_leave', 'holiday', 'weekend']),
  checkInAt: z.string().optional().nullable(),
  checkOutAt: z.string().optional().nullable(),
  clearCheckIn: z.boolean().optional(),
  clearCheckOut: z.boolean().optional(),
  totalBreakMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  shortBreakMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  workingMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  overtimeMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  isLate: z.boolean().optional(),
  isEarlyDeparture: z.boolean().optional(),
  approvalStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
  taskAssigned: z.string().max(15000).optional().nullable(),
  breaks: z.array(attendanceBreakEditSchema).optional(),
});

export const leaveApplySchema = z.object({
  leaveTypeId: z.string().uuid('Select a leave type'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(5, 'Provide a brief reason').max(500),
  documentUrl: z.string().url().optional().or(z.literal('')).nullable(),
});

export const leaveReviewSchema = z.object({
  applicationId: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  comments: z.string().trim().max(400).optional().nullable(),
});

export const companySettingsSchema = z.object({
  office_start_time: z.string().min(4),
  office_end_time: z.string().min(4),
  grace_period_minutes: z.coerce.number().int().min(0).max(180),
  late_after_minutes: z.coerce.number().int().min(0).max(180),
  early_departure_minutes: z.coerce.number().int().min(0).max(180),
  half_day_hours: z.coerce.number().min(1).max(12),
  full_day_hours: z.coerce.number().min(2).max(16),
  overtime_enabled: z.boolean(),
  max_break_minutes: z.coerce.number().int().min(15).max(180).optional(),
  weekly_offs: z.array(z.number().int().min(0).max(6)),
  admin_can_approve_leave: z.boolean(),
  allow_self_checkin: z.boolean(),
  require_geolocation: z.boolean(),
  timezone: z.string().min(2).max(60),
});

export const holidaySchema = z.object({
  name: z.string().trim().min(2).max(100),
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isOptional: z.boolean().default(false),
  description: z.string().trim().max(240).optional().nullable(),
});
