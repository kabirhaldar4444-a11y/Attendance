import { requirePageSession } from '@/lib/rbac';
import { PortalShell } from '@/components/layout/PortalShell';

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession(['superadmin']);
  return <PortalShell user={session}>{children}</PortalShell>;
}

