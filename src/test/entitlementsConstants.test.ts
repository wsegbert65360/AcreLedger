import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  FREE_LIMITS,
  PREMIUM_FEATURES,
  freeEntitlement,
  isEntitlementStale,
  isFreeTierLocked,
  isPremiumPlan,
  isPremiumRequiredError,
  isRainfallPremiumRequiredError,
  parseCachedEntitlement,
  parseEntitlementRow,
  premiumRequiredFeature,
} from '@/lib/entitlements';

const coreSql = readFileSync('supabase/migrations/20261107000000_entitlements_core.sql', 'utf8');
const hardeningSql = readFileSync('supabase/migrations/20261110190000_entitlements_hardening.sql', 'utf8');

describe('entitlement constants', () => {
  it('match entitlement_free_limits() numeric caps; photo_cap is not a client limit', () => {
    const m = /SELECT (\d+) AS field_cap, (\d+) AS rainfall_slot_cap, \d+ AS photo_cap, (\d+) AS history_seasons, (\d+) AS device_cap/.exec(coreSql);
    expect(m).not.toBeNull();
    const [fieldCap, rainfallSlotCap, historySeasons, deviceCap] = m!.slice(1).map(Number);
    expect(FREE_LIMITS).toEqual({ fieldCap, rainfallSlotCap, historySeasons, deviceCap });
    expect(FREE_LIMITS).not.toHaveProperty('photoCap');
    expect(hardeningSql).toMatch(/NULL::int AS photo_cap/);
  });
});

describe('premium feature allowlist', () => {
  // The newest migration that redefines assert_premium is the one that counts.
  const gateSql = readFileSync('supabase/migrations/20261115120000_cattle_events_pro_gate.sql', 'utf8');
  const sqlAllowlist = (sql: string) => {
    const body = /NOT IN \(([^)]*)\)/.exec(sql)?.[1] ?? '';
    return [...body.matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
  };

  it('matches the client list exactly, including cattle_events', () => {
    expect(sqlAllowlist(gateSql).sort()).toEqual([...PREMIUM_FEATURES].sort());
    expect(PREMIUM_FEATURES).toContain('cattle_events');
  });

  it('only adds to the hardening allowlist', () => {
    const previous = sqlAllowlist(hardeningSql);
    expect(previous.length).toBeGreaterThan(0);
    for (const feature of previous) expect(sqlAllowlist(gateSql)).toContain(feature);
  });
});

describe('entitlement helpers', () => {
  it('parses server rows and rejects unknown plans', () => {
    const parsed = parseEntitlementRow({
      plan: 'paid', premium_until: '2027-01-01T00:00:00Z', field_cap: null, photo_cap: 20,
    });
    expect(parsed).toMatchObject({
      plan: 'paid', premiumUntil: '2027-01-01T00:00:00Z', fieldCap: null,
    });
    expect(parsed).not.toHaveProperty('photoCap');
    expect(parseEntitlementRow({ plan: 'free', photo_cap: 'nope' })).toMatchObject({ plan: 'free', fieldCap: null });
    expect(parseEntitlementRow({ plan: 'platinum' })).toBeNull();
    expect(parseEntitlementRow(null)).toBeNull();
  });

  it('round-trips the cached shape and drops malformed cache', () => {
    const free = freeEntitlement();
    expect(parseCachedEntitlement(JSON.parse(JSON.stringify(free)))).toEqual(free);
    expect(parseCachedEntitlement({ plan: 'free', photoCap: 20, fieldCap: 50, enforced: false })).toMatchObject({
      plan: 'free', fieldCap: 50,
    });
    expect(parseCachedEntitlement({ plan: 'free', photoCap: 20, enforced: false })).not.toHaveProperty('photoCap');
    expect(parseCachedEntitlement({ plan: 'nope' })).toBeNull();
  });

  it('treats every non-free plan as premium', () => {
    expect(['free', 'paid', 'complimentary'].map(p => isPremiumPlan(p as never))).toEqual([false, true, true]);
  });

  it('expires a cached premium plan once premiumUntil passes (offline safety)', () => {
    const paid = { ...freeEntitlement(), plan: 'paid' as const, premiumUntil: '2026-11-01T00:00:00Z' };
    expect(isEntitlementStale(paid, Date.parse('2026-10-31T00:00:00Z'))).toBe(false);
    expect(isEntitlementStale(paid, Date.parse('2026-11-02T00:00:00Z'))).toBe(true);
    expect(isEntitlementStale({ ...paid, premiumUntil: null })).toBe(false);
    expect(isEntitlementStale(freeEntitlement())).toBe(false);
  });

  it('recognizes the stable premium_required error', () => {
    expect(isPremiumRequiredError({ code: 'P0402' })).toBe(true);
    expect(isPremiumRequiredError({ code: '23505', message: 'premium_required:grain' })).toBe(true);
    expect(isPremiumRequiredError({ code: '23505', message: 'dup' })).toBe(false);
    expect(premiumRequiredFeature({ message: 'premium_required:landlord_splits' })).toBe('landlord_splits');
  });

  it('maps rainfall PT402, HTTP 402, and the older P0402 to the Pro refusal', () => {
    expect(isRainfallPremiumRequiredError({ code: 'PT402', message: 'premium_required:rainfall', status: 402 })).toBe(true);
    expect(isRainfallPremiumRequiredError({ code: 'PT402', message: 'Payment Required' })).toBe(true);
    expect(isRainfallPremiumRequiredError({ message: 'Payment Required', status: 402 })).toBe(true);
    expect(isRainfallPremiumRequiredError({ code: 'P0402', message: 'premium_required:rainfall', status: 500 })).toBe(true);
    expect(isRainfallPremiumRequiredError({ code: 'P0402' })).toBe(true);
    expect(isRainfallPremiumRequiredError({ code: 'XX000', message: 'boom', status: 500 })).toBe(false);
    expect(isRainfallPremiumRequiredError(new Error('Radar is unavailable.'))).toBe(false);
    expect(isRainfallPremiumRequiredError(null)).toBe(false);
  });

  it('locks only free farms while the server enforces (mode off/shadow never locks)', () => {
    expect(isFreeTierLocked(freeEntitlement(false))).toBe(false); // off/shadow
    expect(isFreeTierLocked(freeEntitlement(true))).toBe(true);
    expect(isFreeTierLocked({ ...freeEntitlement(true), plan: 'paid' })).toBe(false);
    expect(isFreeTierLocked({ ...freeEntitlement(true), plan: 'complimentary' })).toBe(false);
    expect(isFreeTierLocked(null)).toBe(false);
    // Missing/odd `enforced` from the server means not enforced.
    expect(parseEntitlementRow({ plan: 'free' })?.enforced).toBe(false);
    expect(parseEntitlementRow({ plan: 'free', enforced: true })?.enforced).toBe(true);
    expect(parseCachedEntitlement(JSON.parse(JSON.stringify(freeEntitlement(true))))?.enforced).toBe(true);
  });
});
