You want to build an enterprise-level Attendance Management System using Next.js, React.js, and your existing Supabase database, with complete role-based access control, employee management, department management, attendance tracking, leave management, and a modern glassmorphism UI.

I've rewritten your requirements into a detailed, professional master prompt that you can copy and give directly to your AI coding agent (Cursor, Claude, ChatGPT, Windsurf, etc.).

# Enterprise Attendance Management System – Master AI Prompt

Writing

# Project: Enterprise Attendance & Workforce Management System

Act as a Senior Full-Stack Developer, Software Architect, UI/UX Designer, Database Architect, and Security Engineer.

I want you to design and develop a **fully functional, enterprise-grade Attendance Management System** using Next.js, React.js, and my existing Supabase database.

This must be a production-ready application, not just a UI prototype or demo. Every button, form, dashboard, action, permission, and workflow must work correctly.

The application should have a modern, futuristic, premium enterprise design with glassmorphism UI, smooth animations, reusable components, and complete responsiveness.

---

# 1\. Technology Stack

Use the following technologies:

- Frontend: Next.js (App Router)
- UI Framework: React.js
- Language: TypeScript
- Styling: CSS Modules / Global Master CSS
- UI Design: Modern Glassmorphism
- Backend: Next.js Server Actions / API Routes
- Database: My existing Supabase PostgreSQL database
- Authentication: Supabase Auth
- Authorization: Role-Based Access Control (RBAC)
- Realtime: Supabase Realtime
- Form Validation: Zod
- Form Management: React Hook Form
- Icons: Lucide React
- Notifications: Toast notifications
- Charts: Recharts
- Date Management: date-fns

IMPORTANT: Use my existing Supabase project. Do not create an unrelated database or replace my existing Supabase configuration.

Use environment variables for all credentials. Never expose the Supabase service role key on the client side.

# 2\. Complete Role-Based Access Control

Implement four separate roles with strict permissions.

## Role 1: Super Admin

Super Admin has complete control over the entire organization.

Permissions:

- Access the complete system.
- Create, edit, deactivate, and manage administrators.
- Create, edit, deactivate, and manage employees and staff.
- Create and manage departments.
- Assign employees to departments.
- Assign department heads and reporting managers.
- View all employees and departments.
- View company-wide attendance.
- Mark attendance for individual employees.
- Select multiple employees and mark attendance.
- Mark all employees present after confirmation.
- Edit attendance records.
- Correct attendance mistakes.
- Approve or reject leave applications.
- Manage attendance rules and working hours.
- Configure office timings and shifts.
- Configure holidays and weekly offs.
- Manage late arrivals and early departures.
- View attendance reports and analytics.
- Export attendance reports.
- View audit logs and system activities.
- Manage system settings.

Only the Super Admin should have unrestricted access to attendance editing and system-wide attendance configuration.

## Role 2: Admin

Admin should have controlled access to the organization.

Permissions:

- Create new staff and employees.
- Manage employees within their permitted organizational scope.
- View employee information.
- View department-wise attendance.
- Mark individual employees as present.
- Select multiple employees and mark attendance.
- Mark all eligible employees present after confirmation.
- View employee attendance history.
- Review leave applications.
- Approve or reject leave applications if authorized by the Super Admin.
- View attendance reports.
- View department-wise statistics.

Restrictions:

- Cannot edit existing attendance records.
- Cannot modify attendance dates or timestamps.
- Cannot change attendance rules.
- Cannot modify system-wide settings.
- Cannot manage Super Admin accounts.
- Cannot change their own role or permissions.
- Cannot bypass Super Admin restrictions.

## Role 3: Staff

Staff should have limited administrative access.

Permissions:

- View assigned department employees.
- View employee attendance.
- View attendance summaries.
- View leave information.
- Assist with attendance operations if explicitly authorized.

Restrictions:

- Cannot edit attendance records.
- Cannot change employee roles.
- Cannot manage administrators.
- Cannot modify attendance settings.
- Cannot access unauthorized departments.

## Role 4: Employee

Employees should have their own separate login experience.

Permissions:

- Securely log in using their individual credentials.
- View their personal dashboard.
- Mark their own attendance.
- View today's attendance status.
- View their attendance history.
- View check-in and check-out times.
- View monthly attendance summaries.
- Apply for leave.
- Select leave types.
- Enter leave dates and reasons.
- Upload supporting documents if required.
- Track leave application status.
- View approved and rejected leave requests.
- View assigned department.
- View assigned manager.
- Update permitted personal profile information.

Restrictions:

- Cannot edit attendance after submission.
- Cannot mark attendance for other employees.
- Cannot modify timestamps.
- Cannot approve their own leave.
- Cannot access other employees' private information.
- Cannot modify attendance rules.

# 3\. Authentication and Separate Login Experiences

Create separate login experiences for:

1. Super Admin
2. Admin
3. Staff
4. Employee

Use Supabase Authentication for secure authentication.

Requirements:

- Secure login and logout.
- Forgot password.
- Password reset.
- Session management.
- Protected routes.
- Role-based dashboard redirection.
- Account activation and deactivation.
- Secure password handling.
- Prevent unauthorized access through direct URLs.

Do not rely only on frontend role checks. Enforce all permissions on the server and through Supabase Row Level Security (RLS).

# 4\. Employee Management

Create a comprehensive employee management module.

Super Admin and authorized Admin users should be able to:

- Add new employees.
- Generate employee IDs.
- Assign employee names.
- Assign email addresses.
- Assign employee contact information.
- Assign departments.
- Assign designations.
- Assign reporting managers.
- Set joining dates.
- Set employment status.
- Assign shifts.
- Activate or deactivate employees.
- Edit employee profiles according to permissions.
- Search and filter employees.
- Import employees using CSV or Excel.
- Export employee information.

Employee profile should include:

- Employee ID
- Full name
- Email
- Phone number
- Profile picture
- Department
- Designation
- Reporting manager
- Joining date
- Employment status
- Assigned shift

# 5\. Department Management

Build a complete department management module.

Features:

- Create departments.
- Edit department details.
- Assign department heads.
- Assign employees to departments.
- Transfer employees between departments.
- View department-wise employees.
- View department-wise attendance.
- View department-wise leave information.
- Department-level analytics.

Example departments:

- Human Resources
- IT Department
- Finance
- Marketing
- Sales
- Operations
- Administration

Department access must follow role permissions.

# 6\. Attendance Management System

This is the most important module.

Create a fully functional attendance management system.

## Employee Attendance

Employees should be able to:

- Mark themselves present.
- Check in.
- Check out.
- View their attendance status.
- View their check-in time.
- View their check-out time.
- View working hours.
- View attendance history.

Prevent duplicate attendance submissions for the same employee and workday.

Use trusted server-side timestamps. Employees must not be able to manipulate attendance timestamps from the browser.

## Admin Attendance Dashboard

Create an advanced attendance dashboard where Admin and Super Admin can view employee attendance.

Display:

- Employee name.
- Employee ID.
- Department.
- Attendance date.
- Check-in time.
- Check-out time.
- Attendance status.
- Total working hours.

Provide attendance filters:

- Today.
- Yesterday.
- This week.
- This month.
- Custom date range.
- Department.
- Employee.
- Attendance status.

## Bulk Attendance Management

Implement the following actions:

1. Mark attendance for one employee.
2. Select multiple employees and mark them present.
3. Select all eligible employees and mark them present.
4. Display a confirmation dialog before bulk attendance submission.
5. Show the number of employees selected.
6. Display a final summary after successful submission.

IMPORTANT:

Bulk attendance must use secure server-side transactions or appropriate atomic database operations.

Prevent duplicate records.

Record who performed administrative attendance actions.

Only Super Admin can edit previously submitted attendance records.

Admin can perform permitted attendance marking but cannot edit existing records.

## Real-Time Attendance Updates

Use Supabase Realtime.

Whenever an employee marks attendance:

- Update the Admin dashboard automatically.
- Update the Super Admin dashboard automatically.
- Refresh department attendance summaries.
- Update attendance statistics.
- Display real-time notifications where appropriate.

Avoid requiring manual page refreshes.

# 7\. Leave Management System

Create a complete leave management module.

## Employee Leave Application

Employees can:

- Apply for leave.
- Select leave type.
- Select start date.
- Select end date.
- Enter leave reason.
- Upload supporting documents.
- Submit applications.
- Track application status.
- Cancel eligible pending applications.

Leave types should include:

- Casual Leave
- Sick Leave
- Earned Leave
- Paid Leave
- Unpaid Leave
- Emergency Leave
- Other Leave

## Admin and Super Admin Leave Dashboard

Display:

- Employee name.
- Employee ID.
- Department.
- Leave type.
- Start date.
- End date.
- Number of days.
- Reason.
- Application date.
- Current status.

Actions:

- Approve leave.
- Reject leave.
- Add review comments.
- View leave history.
- Filter by department.
- Filter by employee.
- Filter by status.

Leave approval permissions must be configurable by the Super Admin.

Update leave balances and attendance summaries appropriately after approval.

# 8\. Attendance Rules and Configuration

Create a dedicated attendance settings module.

Only Super Admin can modify these settings.

Features:

- Office start time.
- Office end time.
- Check-in rules.
- Check-out rules.
- Grace period.
- Late arrival rules.
- Early departure rules.
- Half-day rules.
- Full-day rules.
- Overtime calculations.
- Weekly holidays.
- Company holidays.
- Shift management.
- Attendance correction rules.

Changes must be audited and applied consistently.

# 9\. Dashboard Design

Create separate dashboards for each role.

## Super Admin Dashboard

Display:

- Total employees.
- Total administrators.
- Total departments.
- Present today.
- Absent today.
- Employees on leave.
- Late arrivals.
- Attendance percentage.
- Department-wise attendance.
- Monthly attendance trends.
- Recent activities.
- Pending leave requests.
- Attendance overview.

## Admin Dashboard

Display:

- Total employees under permitted scope.
- Present employees.
- Absent employees.
- Employees on leave.
- Pending leave requests.
- Department-wise attendance.
- Recent attendance activity.

## Staff Dashboard

Display:

- Assigned department employees.
- Today's attendance.
- Department attendance overview.
- Leave information.

## Employee Dashboard

Display:

- Welcome message.
- Today's attendance status.
- Check-in/check-out controls.
- Total working hours.
- Monthly attendance percentage.
- Leave balance.
- Pending leave requests.
- Recent attendance history.

# 10\. Reports and Analytics

Build an advanced reporting module.

Reports should include:

- Daily attendance report.
- Weekly attendance report.
- Monthly attendance report.
- Employee-wise attendance.
- Department-wise attendance.
- Late arrival report.
- Early departure report.
- Leave report.
- Overtime report.
- Absenteeism report.

Features:

- Date range filtering.
- Department filtering.
- Employee filtering.
- Export to CSV.
- Export to Excel.
- Download PDF.
- Print reports.

# 11\. Notifications

Create a notification system.

Examples:

- Attendance marked successfully.
- Leave application submitted.
- Leave approved.
- Leave rejected.
- Employee account created.
- Attendance updated.
- Important company announcements.

Use in-app notifications and optional email notifications.

Use Supabase Realtime where appropriate.

# 12\. Audit Logs and Security

Build an enterprise-level audit logging system.

Track:

- Who marked attendance.
- Who performed bulk attendance.
- Who edited attendance.
- Who approved leave.
- Who rejected leave.
- Who created employees.
- Who changed employee information.
- Who modified attendance settings.
- When each action happened.

Audit logs must be immutable to ordinary application users.

Security requirements:

- Supabase Row Level Security.
- Server-side authorization.
- Role-based permissions.
- Secure database operations.
- Input validation.
- Protection against unauthorized updates.
- Secure file uploads.
- Secure session handling.
- No exposed service role keys.
- No client-side trust for sensitive attendance fields.

# 13\. Database Architecture – Supabase

Use my existing Supabase database and inspect its current schema before making changes.

Create or extend the required tables through safe SQL migrations.

Suggested tables:

- profiles
- roles
- permissions
- departments
- employees
- attendance
- attendance_corrections
- leave_types
- leave_applications
- leave_balances
- shifts
- holidays
- notifications
- audit_logs
- company_settings

Requirements:

- Proper primary keys.
- Foreign key relationships.
- Unique constraints.
- Database indexes.
- Created and updated timestamps.
- Soft deletion where appropriate.
- Appropriate database constraints.
- Atomic operations for bulk attendance.
- Row Level Security policies for every sensitive table.

Use Supabase Auth user IDs to connect authenticated accounts with employee profiles.

Do not store plain-text passwords.

Do not allow employees to update their own roles or privileged fields.

Do not trust role information supplied by the frontend.

# 14\. UI/UX Design – Premium Glassmorphism

I want a futuristic, premium, professional enterprise dashboard.

Design inspiration:

- Modern SaaS dashboards.
- Apple-inspired minimalism.
- Premium enterprise software.
- Glassmorphism.
- Subtle gradients.
- Soft shadows.
- Translucent cards.
- Smooth transitions.
- Clean typography.
- Beautiful data visualization.

Design requirements:

- Modern sidebar navigation.
- Collapsible sidebar.
- Responsive top navigation.
- Dashboard cards.
- Modern tables.
- Advanced filters.
- Search functionality.
- Modal dialogs.
- Confirmation dialogs.
- Dropdown menus.
- Toast notifications.
- Loading skeletons.
- Empty states.
- Error states.
- Beautiful forms.
- Pagination.
- Mobile-friendly navigation.

Use a consistent design system with reusable components.

Create a centralized Master CSS system containing:

- CSS variables.
- Color palette.
- Typography.
- Spacing.
- Border radius.
- Shadows.
- Glassmorphism effects.
- Buttons.
- Inputs.
- Tables.
- Cards.
- Modals.
- Responsive breakpoints.
- Light and dark themes.

Avoid duplicated CSS.

# 15\. Component-Based Architecture

Build the application using reusable components.

Suggested structure:

- components/ui
- components/layout
- components/dashboard
- components/attendance
- components/employees
- components/departments
- components/leaves
- components/reports
- components/notifications
- components/forms
- components/tables

Create reusable components for:

- Sidebar.
- Header.
- Dashboard cards.
- Attendance table.
- Employee table.
- Department selector.
- Date filters.
- Search bar.
- Pagination.
- Confirmation modal.
- Form fields.
- Status badges.
- Charts.
- Notification dropdown.

Use clean, maintainable, scalable architecture.

# 16\. Responsive and Cross-Platform Compatibility

The entire application must work smoothly on:

- Desktop computers.
- Laptops.
- Tablets.
- iPhones.
- iPads.
- Android smartphones.
- Android tablets.

Requirements:

- Mobile-first responsive design.
- Touch-friendly controls.
- Responsive tables.
- Mobile navigation.
- Responsive dashboards.
- Proper form layouts.
- Cross-browser compatibility.
- iOS Safari support.
- Android Chrome support.

Use standard web technologies compatible with modern iOS and Android browsers.

Consider PWA support so employees can install the website on their home screens.

# 17\. Advanced Features

Design the architecture to support future enterprise features:

- Multiple company locations.
- Multiple branches.
- Multiple shifts.
- Employee onboarding.
- Employee offboarding.
- Attendance regularization requests.
- Geolocation-based attendance (optional).
- QR-based attendance (optional).
- Holiday calendar.
- Company announcements.
- Employee directory.
- Organization chart.
- Custom permissions.
- Multiple reporting levels.
- Advanced workforce analytics.

These features should be modular and should not compromise the core attendance workflows.

# 18\. Required Application Routes

Create separate protected route groups.

Example:

/login/superadmin /login/admin /login/staff /login/employee

/superadmin/dashboard /superadmin/employees /superadmin/admins /superadmin/departments /superadmin/attendance /superadmin/leaves /superadmin/reports /superadmin/settings /superadmin/audit-logs

/admin/dashboard /admin/employees /admin/departments /admin/attendance /admin/leaves /admin/reports

/staff/dashboard /staff/employees /staff/attendance

/employee/dashboard /employee/attendance /employee/leave /employee/profile /employee/history

Adjust routes according to actual permission boundaries.

# 19\. Development Instructions

Follow this implementation process.

PHASE 1: Project Analysis

- Inspect the existing project.
- Inspect package dependencies.
- Inspect the existing Supabase connection.
- Inspect the existing database schema.
- Understand existing functionality.
- Do not overwrite existing working functionality unnecessarily.

PHASE 2: Database Architecture

- Create the database schema.
- Prepare SQL migrations.
- Configure relationships.
- Configure RLS policies.
- Implement database constraints.
- Test access permissions.

PHASE 3: Authentication and RBAC

- Implement authentication.
- Implement separate login experiences.
- Implement role-based routing.
- Implement server-side authorization.
- Test every role's permissions.

PHASE 4: UI Design System

- Build Master CSS.
- Build reusable components.
- Build layouts.
- Build responsive navigation.
- Establish consistent design language.

PHASE 5: Core Modules

- Employee management.
- Department management.
- Attendance management.
- Bulk attendance.
- Leave management.
- Dashboard analytics.

PHASE 6: Enterprise Features

- Reports.
- Notifications.
- Audit logs.
- Attendance configuration.
- Realtime updates.

PHASE 7: Testing

- Test all roles.
- Test all permissions.
- Test attendance submission.
- Test bulk attendance.
- Test leave approval.
- Test real-time updates.
- Test mobile responsiveness.
- Test iOS Safari and Android Chrome.
- Test database security.
- Fix all errors.

# 20\. Important Final Requirements

1. Do not build a static demo.
2. Do not use fake attendance data as the actual application backend.
3. Do not create non-functional buttons.
4. Do not leave important modules unfinished.
5. Do not use local storage as the main database.
6. Use my existing Supabase project.
7. Enforce security through database RLS and server-side authorization.
8. Use reusable React components.
9. Maintain centralized Master CSS.
10. Make every module responsive.
11. Use proper loading, success, and error states.
12. Maintain clean TypeScript code.
13. Use database transactions or atomic operations for critical workflows.
14. Provide SQL migrations and setup documentation.
15. Provide an `.env.example` file without real secrets.
16. Provide complete instructions for running and deploying the application.
17. Do not silently skip any requested feature.
18. If a feature requires additional configuration, explain it and provide the implementation steps.

**FINAL GOAL:**

Build a complete, production-ready, enterprise-level Attendance and Workforce Management System with Next.js, React.js, TypeScript, and my existing Supabase database.

The system must have separate role-based experiences for Super Admin, Admin, Staff, and Employees, secure attendance management, employee and department management, bulk attendance operations, leave applications and approvals, reports, analytics, realtime updates, audit logs, and a beautiful futuristic glassmorphism interface.

Prioritize security, scalability, maintainability, usability, and a premium user experience.

Do not stop after creating the dashboard UI. Complete the actual database integration, authentication, permissions, workflows, and functional implementation.

## Additional recommendations before development

There are a few important enterprise-level decisions I recommend adding to the project:

1. Attendance correction approval: Employees should be able to request corrections, but only Super Admin should be able to make final corrections.
2. Admin permission boundaries: Admins should only manage employees within their assigned departments or organizational scope.
3. Attendance history: Never overwrite important attendance history without preserving an audit trail.
4. Multi-company architecture: Keep the database ready for multiple organizations, even if you're initially deploying for one company.
5. Database security: Supabase RLS must enforce permissions independently of the UI. Hiding an Edit button is not sufficient security.

## One important architecture recommendation

Recommended system architecture

Next.js + React.js

Responsive frontend · Role-based dashboards

Next.js Server + Authorization

Business logic · Validation · Permission checks

Supabase

PostgreSQL · Auth · RLS · Realtime · Storage

My strongest recommendation: Build the database permissions and role architecture first, before developing all the dashboards. This will prevent major security and restructuring problems later.

also create master sql so i can directly paste that sql query in my superbase also fully fast and optimsied and

and also i anyone one can sigup but after signup just show onl;y welcome page after that only admin or superaaadmin will assin the dept and all then he can add attrance like that
