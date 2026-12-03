import type { NextRequest } from 'next/server';
import { publicEnv } from './env';

type HeaderSource = Pick<Headers, 'get'>;

function extractHeadersAndUrl(source?: NextRequest | Request | HeaderSource | null): {
  headers: HeaderSource | null;
  url: string | null;
} {
  if (!source) return { headers: null, url: null };
  if ('headers' in source) {
    return { headers: source.headers, url: 'url' in source ? source.url : null };
  }
  return { headers: source, url: null };
}

/**
 * Detects whether the incoming request arrived over HTTPS (directly or behind a TLS reverse proxy).
 * Ensures auth cookies are not marked `Secure` on plain HTTP deployments (e.g., IP/VPS/LAN/Docker HTTP).
 */
export function isSecureRequest(source?: NextRequest | Request | HeaderSource | null): boolean {
  const { headers, url } = extractHeadersAndUrl(source);
  const forwardedProto = headers?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === 'https';
  }
  const forwardedSsl = headers?.get('x-forwarded-ssl')?.trim().toLowerCase();
  if (forwardedSsl === 'on') {
    return true;
  }
  if (url) {
    try {
      return new URL(url).protocol === 'https:';
    } catch {
      // ignore invalid URL
    }
  }
  if (publicEnv.appUrl.startsWith('https://')) {
    return true;
  }
  return false;
}

/**
 * Resolves the public origin for auth email redirects from proxy headers / request URL,
 * avoiding stale `http://localhost:3000` links when deployed on a server.
 */
export function getAppOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  const proto = isSecureRequest(request) ? 'https' : 'http';

  if (host) {
    return `${proto}://${host}`;
  }
  if (request.nextUrl?.origin && request.nextUrl.origin !== 'null') {
    return request.nextUrl.origin;
  }
  return publicEnv.appUrl;
}

