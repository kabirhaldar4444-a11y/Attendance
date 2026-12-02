import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession, writeAuditLog } from '@/lib/rbac';
import { getSupabaseAdminClient, getSupabaseDbClient } from '@/lib/supabase/admin';
import { superadminResetUserPasswordSchema } from '@/lib/validation';
import { invalidateOrgCaches, invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/env';

export async function POST(request: NextRequest) {
  const auth = await requireApiSession({ allowedRoles: ['superadmin'] });
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const { session } = auth;
  const body = await request.json();
  const parsed = superadminResetUserPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const { profileId, newPassword } = parsed.data;

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    const { data: targetProfile } = await admin
      .from('profiles')
      .select('id, email, role, organization_id, session_version')
      .eq('id', profileId)
      .maybeSingle();

    if (!targetProfile) {
      return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
    }

    const { error: authErr } = await admin.auth.admin.updateUserById(profileId, {
      password: newPassword,
    });
    if (authErr) {
      return NextResponse.json({ error: authErr.message }, { status: 400 });
    }

    await Promise.all([
      admin
        .from('profiles')
        .update({ session_version: (targetProfile.session_version ?? 1) + 1 })
        .eq('id', profileId),
      admin.from('notifications').insert({
        organization_id: targetProfile.organization_id,
        user_id: profileId,
        title: 'Password Reset by Super Admin',
        message: 'Your login password was reset by Super Admin. Please sign in and update it from your Profile.',
        type: 'warning',
        action_url: '/login',
      }),
      writeAuditLog({
        organizationId: session.organizationId,
        actorId: session.userId,
        actorEmail: session.email,
        actorRole: 'superadmin',
        action: 'user.password_reset_by_superadmin',
        entityType: 'profiles',
        entityId: profileId,
        newData: { target_email: targetProfile.email, target_role: targetProfile.role },
      }),
    ]);
  } else {
    const db = await getSupabaseDbClient();
    const { error } = await db.rpc('rpc_superadmin_reset_user_password', {
      p_actor_id: session.userId,
      p_target_profile_id: profileId,
      p_new_password: newPassword,
    });

    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('Could not find the function')) {
        return NextResponse.json(
          {
            error:
              'Please run the updated supabase/master_schema.sql in Supabase SQL Editor (or add SUPABASE_SERVICE_ROLE_KEY in .env.local) to enable Super Admin password reset.',
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }

  await Promise.all([
    invalidateUserRbacCache(profileId),
    invalidateOrgCaches(session.organizationId),
  ]);

  return NextResponse.json({
    ok: true,
    message: 'Password has been reset successfully.',
  });
}

