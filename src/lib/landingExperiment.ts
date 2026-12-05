export const LANDING_HERO_FLAG_KEY = 'landing-hero-v2';
export const FLAG_TIMEOUT_MS = 3000;
export const SIGNUP_WINDOW_MS = 2 * 60 * 1000;
export const SIGNUP_CLOCK_SKEW_MS = 30 * 1000;

export type HeroVariant = 'control' | 'test';
export type HeroExperimentState = HeroVariant | 'pending';

export interface SignupMethodUserLike {
  externalAccounts?: ReadonlyArray<{ provider?: string | null }> | null;
  passwordEnabled?: boolean | null;
  primaryEmailAddressId?: string | null;
  primaryPhoneNumberId?: string | null;
}

/**
 * Resolve the active landing hero experiment state from PostHog's flag value
 * and timeout status. Defaults to 'control' on timeout or non-'test' values.
 */
export function resolveHeroVariant(
  flagValue: string | boolean | undefined,
  timedOut: boolean
): HeroExperimentState {
  if (flagValue === 'test') return 'test';
  if (flagValue === 'control' || flagValue === false) return 'control';
  if (timedOut) return 'control';
  if (flagValue === undefined) return 'pending';
  return 'control';
}

/**
 * Return true if Clerk's user.createdAt falls within [-30s, +2m] of nowMs,
 * allowing small client/server clock skew without re-triggering for older users.
 */
export function isRecentSignup(
  createdAt: Date | string | number | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (createdAt == null) return false;
  const createdMs =
    createdAt instanceof Date
      ? createdAt.getTime()
      : typeof createdAt === 'number'
      ? createdAt
      : Date.parse(createdAt);

  if (!Number.isFinite(createdMs)) return false;

  const diffMs = nowMs - createdMs;
  return diffMs >= -SIGNUP_CLOCK_SKEW_MS && diffMs <= SIGNUP_WINDOW_MS;
}

/**
 * Derive a normalized signup method property from Clerk's user resource
 * when available (e.g. 'google', 'github', 'email', 'phone').
 */
export function getSignupMethod(
  user: SignupMethodUserLike | null | undefined
): string | undefined {
  if (!user) return undefined;

  const firstExternal = user.externalAccounts?.find((acc) => Boolean(acc?.provider));
  if (firstExternal?.provider) {
    return firstExternal.provider.replace(/^oauth_/, '');
  }

  if (user.passwordEnabled || user.primaryEmailAddressId) {
    return 'email';
  }

  if (user.primaryPhoneNumberId) {
    return 'phone';
  }

  return undefined;
}

export function getSignupTrackedStorageKey(userId: string): string {
  return `lp_signup_tracked_${userId}`;
}
