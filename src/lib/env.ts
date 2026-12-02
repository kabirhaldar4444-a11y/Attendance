function readEnv(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

export const publicEnv = {
  appName: readEnv('NEXT_PUBLIC_APP_NAME', 'PulseAttend Enterprise'),
  appUrl: readEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000'),
  supabaseUrl: readEnv('NEXT_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: readEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
};

export const serverEnv = {
  get supabaseServiceRoleKey(): string {
    const val = readEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (!val) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured on the server.');
    }
    return val;
  },
  get jwtAccessSecret(): Uint8Array {
    const secret = readEnv('JWT_ACCESS_SECRET') || 'dev-only-insecure-access-secret-change-in-production-32chars';
    return new TextEncoder().encode(secret);
  },
  get jwtRefreshSecret(): Uint8Array {
    const secret = readEnv('JWT_REFRESH_SECRET') || 'dev-only-insecure-refresh-secret-change-in-production-32chars';
    return new TextEncoder().encode(secret);
  },
  get jwtIssuer(): string {
    return readEnv('JWT_ISSUER', 'pulseattend-enterprise');
  },
  get jwtAudience(): string {
    return readEnv('JWT_AUDIENCE', 'pulseattend-web');
  },
  get jwtAccessTtlSeconds(): number {
    return Number(readEnv('JWT_ACCESS_TTL_SECONDS', '900')) || 900;
  },
  get jwtRefreshTtlSeconds(): number {
    return Number(readEnv('JWT_REFRESH_TTL_SECONDS', '604800')) || 604800;
  },
  get redisUrl(): string {
    return readEnv('REDIS_URL', 'redis://localhost:6379');
  },
  get redisPrefix(): string {
    return readEnv('REDIS_KEY_PREFIX', 'pulseattend:');
  },
  get redisRequired(): boolean {
    return readEnv('REDIS_REQUIRED', 'false') === 'true';
  },
};

export function isSupabaseConfigured(): boolean {
  return Boolean(
    publicEnv.supabaseUrl &&
      publicEnv.supabaseAnonKey &&
      !publicEnv.supabaseUrl.includes('your-project-ref')
  );
}

export function isSupabaseAdminConfigured(): boolean {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(
    isSupabaseConfigured() &&
      key &&
      !key.includes('your-supabase-service-role-key')
  );
}

