import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { publicEnv, serverEnv, isSupabaseAdminConfigured } from '@/lib/env';
import { createSupabaseServerClient } from './server';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnySupabaseClient = SupabaseClient<any, 'public', any>;

const globalForAdmin = globalThis as unknown as {
  __supabaseAdmin?: AnySupabaseClient;
};

export function getSupabaseAdminClient(): AnySupabaseClient {
  if (!publicEnv.supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not configured.');
  }
  if (!globalForAdmin.__supabaseAdmin) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalForAdmin.__supabaseAdmin = createClient<any>(
      publicEnv.supabaseUrl,
      serverEnv.supabaseServiceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return globalForAdmin.__supabaseAdmin;
}

/**
 * Uses Service Role client when configured, or falls back to the
 * authenticated user's SSR Supabase client (enforced by PostgreSQL RLS).
 */
export async function getSupabaseDbClient(): Promise<AnySupabaseClient> {
  if (isSupabaseAdminConfigured()) {
    return getSupabaseAdminClient();
  }
  return (await createSupabaseServerClient()) as unknown as AnySupabaseClient;
}
