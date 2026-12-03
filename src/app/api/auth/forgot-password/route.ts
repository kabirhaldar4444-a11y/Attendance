import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { forgotPasswordSchema } from '@/lib/validation';
import { isSupabaseConfigured } from '@/lib/env';
import { getAppOrigin } from '@/lib/request-url';

export async function POST(request: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = await request.json();
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const rl = await checkRateLimit('auth:forgot', ip, 5, 300);
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Too many reset attempts. Try again later.' }, { status: 429 });
    }

    const supabase = await createSupabaseServerClient();
    const origin = getAppOrigin(request);
    const { error } = await supabase.auth.resetPasswordForEmail(
      parsed.data.email.toLowerCase(),
      {
        redirectTo: `${origin}/reset-password`,
      }
    );

    if (error && error.status === 429) {
      return NextResponse.json(
        { error: 'Email reset limit reached temporarily. Please wait a minute and try again.' },
        { status: 429 }
      );
    }

    // Return generic success otherwise to prevent email enumeration
    return NextResponse.json({
      ok: true,
      message: 'If an account matches that email, a password reset link has been sent.',
    });
  } catch {
    return NextResponse.json({ error: 'Unable to process request.' }, { status: 500 });
  }
}

