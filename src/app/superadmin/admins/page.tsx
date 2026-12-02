import { EmployeesManager } from '@/components/employees/EmployeesManager';

export default function SuperAdminAdminsPage() {
  return <EmployeesManager role="superadmin" adminsOnly />;
}

