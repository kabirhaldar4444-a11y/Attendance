import { requirePageSession } from '@/lib/rbac';
import { PortalShell } from '@/components/layout/PortalShell';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageSession(['admin']);
  return <PortalShell user={session}>{children}</PortalShell>;
}

