// Free tier entitlements. Display-only on the client: the server (farm_entitlement /
// assert_premium) is the source of truth. FREE_LIMITS mirrors the numeric caps in
// entitlement_free_limits(); src/test/entitlementsConstants.test.ts fails if they drift.
// photo_cap stays in the SQL return type and is NULL (photos are not in the product).
// null = unlimited.

export type EntitlementPlan = 'free' | 'paid' | 'complimentary';

export interface Entitlement {
  plan: EntitlementPlan;
  premiumUntil: string | null;
  fieldCap: number | null;
  rainfallSlotCap: number | null;
  historySeasons: number | null;
  deviceCap: number | null;
  /** True only when the server is in enforce mode. Never lock features unless this is true. */
  enforced: boolean;
}

export const FREE_LIMITS = {
  fieldCap: 50,
  rainfallSlotCap: 2,
  historySeasons: 2,
  deviceCap: 1,
} as const;

export const PREMIUM_REQUIRED_ERRCODE = 'P0402';

/** Feature names exactly as the server raises them (premium_required:<feature>). */
export const PREMIUM_FEATURES = [
  'reports', 'grain', 'equipment', 'landlord_split', 'fsa_tract',
  'backup_restore', 'field_cap', 'rainfall', 'cattle_events',
] as const;
export type PremiumFeature = (typeof PREMIUM_FEATURES)[number];

/**
 * Prepared reports that need Pro: FSA-578, crop insurance production, spray log,
 * fertilizer, Hay Summary, and landlord / farm-owner statements. FSA/CLU data
 * entry itself is free. Save, share, print, and export ask the server first
 * (authorizeReportExport) and fail closed. Reports are still built on the device.
 */
const PAID_REPORT_TYPES: ReadonlySet<string> = new Set([
  'fsa-plant', 'insurance-production', 'spray-audit', 'custom-spray', 'calendar-year', 'fertilizer-summary', 'hay-summary',
  'landlord-statement', 'farm-owner-summary', 'cattle-csv', 'cattle-treatment-record',
]);

export function isPaidReport(reportType: string): boolean {
  return PAID_REPORT_TYPES.has(reportType);
}

export function isPremiumPlan(plan: EntitlementPlan): boolean {
  return plan !== 'free';
}

export function freeEntitlement(enforced = false): Entitlement {
  return { plan: 'free', premiumUntil: null, ...FREE_LIMITS, enforced };
}

/** The single display rule: a feature is locked only for a free farm while the server enforces. */
export function isFreeTierLocked(e: Entitlement | null | undefined): boolean {
  return !!e && e.enforced && e.plan === 'free';
}

/** Normalize a farm_entitlement row (snake_case) into the client shape. Unknown plans fail to free. */
export function parseEntitlementRow(row: unknown): Entitlement | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const plan = r.plan;
  if (plan !== 'free' && plan !== 'paid' && plan !== 'complimentary') return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  // photo_cap may still be present on the server row. It is ignored.
  return {
    plan,
    premiumUntil: typeof r.premium_until === 'string' ? r.premium_until : null,
    fieldCap: num(r.field_cap),
    rainfallSlotCap: num(r.rainfall_slot_cap),
    historySeasons: num(r.history_seasons),
    deviceCap: num(r.device_cap),
    enforced: r.enforced === true,
  };
}

/** Validate a previously cached (client-shape) entitlement; anything malformed is dropped. */
export function parseCachedEntitlement(value: unknown): Entitlement | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  return parseEntitlementRow({
    plan: v.plan, premium_until: v.premiumUntil, field_cap: v.fieldCap, rainfall_slot_cap: v.rainfallSlotCap,
    history_seasons: v.historySeasons, device_cap: v.deviceCap,
    enforced: v.enforced,
  });
}

/** A cached premium entitlement stops counting once its premiumUntil has passed. */
export function isEntitlementStale(e: Entitlement, now = Date.now()): boolean {
  if (!isPremiumPlan(e.plan) || !e.premiumUntil) return false;
  const until = Date.parse(e.premiumUntil);
  return Number.isFinite(until) && until <= now;
}

export function isPremiumRequiredError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  return !!error && (error.code === PREMIUM_REQUIRED_ERRCODE || /premium_required:/.test(error.message ?? ''));
}

/**
 * Daily rainfall Pro refusal on Field Detail, Weather, and WeatherWidget.
 * New databases raise PT402, which PostgREST answers with HTTP 402. The HTTP
 * status is a sibling of the PostgREST error, so a bare 402 may carry no
 * SQLSTATE. Older databases still raise P0402 (HTTP 500). Other premium
 * features stay on P0402 and isPremiumRequiredError.
 */
export function isRainfallPremiumRequiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; message?: unknown; status?: unknown };
  if (record.status === 402) return true;
  if (record.code === 'PT402' || record.code === PREMIUM_REQUIRED_ERRCODE) return true;
  return isPremiumRequiredError({
    code: typeof record.code === 'string' ? record.code : null,
    message: typeof record.message === 'string' ? record.message : null,
  });
}

export function premiumRequiredFeature(error: { message?: string | null } | null | undefined): string | null {
  return /premium_required:([a-z_]+)/.exec(error?.message ?? '')?.[1] ?? null;
}
