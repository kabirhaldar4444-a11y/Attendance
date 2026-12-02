import { requirePageSession } from '@/lib/rbac';
import { PortalShell } from '@/components/layout/PortalShell';

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession(['employee']);
  return <PortalShell user={session}>{children}</PortalShell>;
}

