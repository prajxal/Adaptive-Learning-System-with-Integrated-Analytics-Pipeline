export const SIGNUP_WINDOW_MS = 2 * 60 * 1000;
export const SIGNUP_CLOCK_SKEW_MS = 30 * 1000;

export interface SignupMethodUserLike {
  externalAccounts?: ReadonlyArray<{ provider?: string | null }> | null;
  passwordEnabled?: boolean | null;
  primaryEmailAddressId?: string | null;
  primaryPhoneNumberId?: string | null;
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
