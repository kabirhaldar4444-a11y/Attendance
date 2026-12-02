import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { resetPasswordSchema } from '@/lib/validation';
import { invalidateUserRbacCache } from '@/lib/redis';
import { isSupabaseConfigured } from '@/lib/env';

export async function POST(request: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = await request.json();
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json(
        { error: 'Invalid or expired password recovery link.' },
        { status: 401 }
      );
    }

    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // Bump session_version so all old JWTs become invalid immediately
    const admin = getSupabaseAdminClient();
    const { data: prof } = await admin
      .from('profiles')
      .select('session_version')
      .eq('id', user.id)
      .maybeSingle();

    await admin
      .from('profiles')
      .update({ session_version: (prof?.session_version ?? 1) + 1 })
      .eq('id', user.id);

    await invalidateUserRbacCache(user.id);

    return NextResponse.json({
      ok: true,
      message: 'Password updated securely. Please sign in with your new password.',
    });
  } catch {
    return NextResponse.json({ error: 'Unable to reset password.' }, { status: 500 });
  }
}

