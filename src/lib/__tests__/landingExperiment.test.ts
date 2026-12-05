import { describe, it, expect } from 'vitest';
import {
  FLAG_TIMEOUT_MS,
  LANDING_HERO_FLAG_KEY,
  SIGNUP_CLOCK_SKEW_MS,
  SIGNUP_WINDOW_MS,
  getSignupMethod,
  getSignupTrackedStorageKey,
  isRecentSignup,
  resolveHeroVariant,
} from '../landingExperiment';

describe('resolveHeroVariant', () => {
  it('returns pending when undefined and not timed out', () => {
    expect(resolveHeroVariant(undefined, false)).toBe('pending');
  });

  it('returns control when timed out even if flagValue is undefined', () => {
    expect(resolveHeroVariant(undefined, true)).toBe('control');
  });

  it('maps test and control values accurately', () => {
    expect(resolveHeroVariant('test', false)).toBe('test');
    expect(resolveHeroVariant('test', true)).toBe('test');
    expect(resolveHeroVariant('control', false)).toBe('control');
    expect(resolveHeroVariant(false, false)).toBe('control');
    expect(resolveHeroVariant(true, false)).toBe('control');
    expect(resolveHeroVariant('unexpected', false)).toBe('control');
  });

  it('exports expected flag key and 3s timeout', () => {
    expect(LANDING_HERO_FLAG_KEY).toBe('landing-hero-v2');
    expect(FLAG_TIMEOUT_MS).toBe(3000);
  });
});

describe('isRecentSignup', () => {
  const now = 1_700_000_000_000;

  it('accepts signups within [-30s, +2m]', () => {
    expect(isRecentSignup(new Date(now), now)).toBe(true);
    expect(isRecentSignup(new Date(now - 60_000), now)).toBe(true);
    expect(isRecentSignup(new Date(now - SIGNUP_WINDOW_MS), now)).toBe(true);
    expect(isRecentSignup(new Date(now + SIGNUP_CLOCK_SKEW_MS), now)).toBe(true);
  });

  it('rejects signups older than 2m or further than 30s in the future', () => {
    expect(isRecentSignup(new Date(now - SIGNUP_WINDOW_MS - 1), now)).toBe(false);
    expect(isRecentSignup(new Date(now + SIGNUP_CLOCK_SKEW_MS + 1), now)).toBe(false);
  });

  it('handles ISO strings, epoch ms, and missing/invalid values', () => {
    expect(isRecentSignup(new Date(now - 5000).toISOString(), now)).toBe(true);
    expect(isRecentSignup(now - 5000, now)).toBe(true);
    expect(isRecentSignup(null, now)).toBe(false);
    expect(isRecentSignup(undefined, now)).toBe(false);
    expect(isRecentSignup('not-a-date', now)).toBe(false);
  });
});

describe('getSignupMethod', () => {
  it('prefers normalized external OAuth provider when present', () => {
    expect(getSignupMethod({ externalAccounts: [{ provider: 'oauth_google' }] })).toBe('google');
    expect(getSignupMethod({ externalAccounts: [{ provider: 'github' }] })).toBe('github');
  });

  it('falls back to email or phone when no external account exists', () => {
    expect(getSignupMethod({ externalAccounts: [], passwordEnabled: true })).toBe('email');
    expect(getSignupMethod({ externalAccounts: [], primaryEmailAddressId: 'idn_123' })).toBe('email');
    expect(getSignupMethod({ externalAccounts: [], primaryPhoneNumberId: 'idn_456' })).toBe('phone');
  });

  it('returns undefined when no method information is available', () => {
    expect(getSignupMethod(null)).toBeUndefined();
    expect(getSignupMethod({})).toBeUndefined();
  });
});

describe('getSignupTrackedStorageKey', () => {
  it('scopes the localStorage flag per user id', () => {
    expect(getSignupTrackedStorageKey('user_abc')).toBe('lp_signup_tracked_user_abc');
  });
});
