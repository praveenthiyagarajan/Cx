export const APP_DOMAIN = 'cx.educationally.in';
export const APP_CANONICAL_URL = `https://${APP_DOMAIN}`;

export const APP_ALLOWED_HOSTS: string[] = [
  APP_DOMAIN,
  `www.${APP_DOMAIN}`,
  '.educationally.in',
  '.run.app',
  'localhost',
  '127.0.0.1',
];

export function buildInviteUrl(token: string): string {
  return `${APP_CANONICAL_URL}/?invite=${encodeURIComponent(token)}`;
}

export function isAllowedAppOrigin(origin: string | undefined, extraAppUrl?: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === APP_DOMAIN ||
      host === `www.${APP_DOMAIN}` ||
      host.endsWith('.educationally.in') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app')
    ) {
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    }
    if (extraAppUrl) {
      try {
        const extraHost = new URL(extraAppUrl).hostname.toLowerCase();
        if (host === extraHost) return true;
      } catch {
        // ignore invalid extraAppUrl
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function resolveFirebaseAuthDomain(
  defaultAuthDomain: string,
  hostnameOverride?: string
): string {
  const host = (
    hostnameOverride ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  if (host === APP_DOMAIN || host === `www.${APP_DOMAIN}`) {
    return host;
  }
  return defaultAuthDomain;
}

