import { redirect } from 'next/navigation';
import { getCurrentSession, getDestinationForUser } from '@/lib/rbac';
import { LoginPortalForm } from '@/components/auth/LoginPortalForm';

export default async function HomePage() {
  const session = await getCurrentSession();
  if (session) {
    redirect(getDestinationForUser(session));
  }
  return <LoginPortalForm />;
}
