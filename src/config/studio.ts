export const STUDIO_HOSTNAME = 'studio.redcover.app';
export const STUDIO_ORIGIN = `https://${STUDIO_HOSTNAME}`;
export const PUBLIC_SITE_ORIGIN = 'https://redcover.app';

export function isStudioHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === STUDIO_HOSTNAME || host === 'studio.localhost' || host === 'studio.localhost.' || host === 'studio.redcover.app';
}

export function isStudioPathname(pathname: string): boolean {
  return pathname === '/studio' || pathname.startsWith('/studio/');
}

export function getStudioBasePath(): string {
  return isStudioHost() ? '' : '/studio';
}

export function getStudioHref(path: string): string {
  const base = getStudioBasePath();
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}${clean}` || '/';
}

export function getStudioSection(pathname: string): string {
  const base = isStudioHost() ? '' : '/studio';
  const rest = base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  const trimmed = rest.replace(/^\/+|\/+$/g, '');
  return trimmed || '';
}

export function getPublicSiteHref(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return isStudioHost() ? `${PUBLIC_SITE_ORIGIN}${clean}` : clean;
}
