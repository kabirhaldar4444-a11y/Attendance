import { requirePageSession } from '@/lib/rbac';
import { PortalShell } from '@/components/layout/PortalShell';

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession(['staff']);
  return <PortalShell user={session}>{children}</PortalShell>;
}

