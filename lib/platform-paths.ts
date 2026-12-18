/**
 * Where the platform console lives, on the root domain. One place, so links,
 * redirects, the proxy's guard and revalidation can't drift apart.
 */
export const PLATFORM_HOME = "/admin/platform";
export const PLATFORM_SIGN_IN = `${PLATFORM_HOME}/sign-in`;
export const PLATFORM_FORGOT_PASSWORD = `${PLATFORM_HOME}/forgot-password`;
export const PLATFORM_SET_PASSWORD = `${PLATFORM_HOME}/set-password`;
export const PLATFORM_ORGANIZATIONS = `${PLATFORM_HOME}/organizations`;
export const PLATFORM_MESSAGES = `${PLATFORM_HOME}/messages`;
export const PLATFORM_AUDIT = `${PLATFORM_HOME}/audit`;
export const PLATFORM_STAFF = `${PLATFORM_HOME}/staff`;

/** The console's pages that work signed out. */
export const PLATFORM_PUBLIC_PATHS = [PLATFORM_SIGN_IN, PLATFORM_FORGOT_PASSWORD, PLATFORM_SET_PASSWORD];

/** The console's old address (before it moved under /admin): kept as a redirect. */
export const LEGACY_PLATFORM_PREFIX = "/platform";

export function organizationPath(id: string): string {
  return `${PLATFORM_ORGANIZATIONS}/${id}`;
}

/** True for a path inside the console (used to vet `?next=` after sign-in). */
export function isPlatformPath(path: string): boolean {
  return path === PLATFORM_HOME || path.startsWith(`${PLATFORM_HOME}/`);
}

/** /platform/x → /admin/platform/x, or null for any other path. */
export function legacyPlatformRedirect(pathname: string): string | null {
  if (pathname === LEGACY_PLATFORM_PREFIX) return PLATFORM_HOME;
  if (pathname.startsWith(`${LEGACY_PLATFORM_PREFIX}/`)) {
    return `${PLATFORM_HOME}${pathname.slice(LEGACY_PLATFORM_PREFIX.length)}`;
  }
  return null;
}
