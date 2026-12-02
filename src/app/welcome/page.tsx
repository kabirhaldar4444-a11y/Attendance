import { requireWelcomeSession } from '@/lib/rbac';
import { WelcomeGateClient } from '@/components/auth/WelcomeGateClient';

export default async function WelcomePage() {
  const session = await requireWelcomeSession();
  return <WelcomeGateClient user={session} />;
}

