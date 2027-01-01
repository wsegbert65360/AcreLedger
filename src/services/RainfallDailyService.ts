import { supabase } from '@/lib/supabase';
import type { RainfallResult } from '@/services/RainService';

/**
 * Free-tier rainfall: one total per day (the 24 hours ending 8:00 am Central),
 * read from Supabase instead of the live Rain API. The server decides which
 * fields a free farm may read. The RPC raises PT402 (HTTP 402); older
 * databases still raise P0402.
 *
 * farm_rainfall_field_ids is a positive list of slot fields that still have
 * coordinates. A stored slot whose lat/lng were cleared is omitted there but
 * get_field_rainfall_daily still authorizes it. Callers treat a miss as "try
 * the daily RPC" and PT402, HTTP 402, or P0402 as the Pro restriction.
 */
export type DailyRainRow = { rain_date: string; rainfall_in: number };

/** Non-empty slot lists are reused for this long, then refetched. */
export const FREE_SLOT_FIELD_IDS_TTL_MS = 60_000;

type FreeSlotCacheEntry = {
  promise: Promise<string[]>;
  /** Set when a non-empty list resolves. In-flight entries have no timestamp. */
  resolvedAt?: number;
};

/**
 * Slot fields for one farm. A failed lookup, and a successful empty list, are
 * not kept so the next call tries again. Concurrent callers share the in-flight
 * promise. invalidateFreeSlotFieldIds drops a cached list (and makes an older
 * in-flight result ineligible to repopulate). A TTL is the safety net for a
 * missed invalidation path.
 */
const freeSlotFieldIdsCache = new Map<string, FreeSlotCacheEntry>();
const freeSlotFieldIdsGeneration = new Map<string, number>();

function bumpFreeSlotGeneration(farmId: string): number {
  const next = (freeSlotFieldIdsGeneration.get(farmId) ?? 0) + 1;
  freeSlotFieldIdsGeneration.set(farmId, next);
  return next;
}

/** Drop the cached slot list for one farm, or every farm when omitted. */
export function invalidateFreeSlotFieldIds(farmId?: string): void {
  if (farmId) {
    bumpFreeSlotGeneration(farmId);
    freeSlotFieldIdsCache.delete(farmId);
    return;
  }
  const ids = new Set([...freeSlotFieldIdsCache.keys(), ...freeSlotFieldIdsGeneration.keys()]);
  for (const id of ids) bumpFreeSlotGeneration(id);
  freeSlotFieldIdsCache.clear();
}

/** PostgREST returns SETOF uuid as strings; a row shape is accepted too. */
function parseFreeSlotFieldIds(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const row of data) {
    if (typeof row === 'string') {
      if (row) ids.push(row);
      continue;
    }
    if (row && typeof row === 'object') {
      const record = row as Record<string, unknown>;
      const id = record.farm_rainfall_field_ids ?? record.id;
      if (typeof id === 'string' && id) ids.push(id);
    }
  }
  return ids;
}

async function requestFreeSlotFieldIds(farmId: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('farm_rainfall_field_ids', { p_farm_id: farmId });
  if (error) throw error;
  return parseFreeSlotFieldIds(data);
}

const CHICAGO = 'America/Chicago';

/** Today's calendar date (YYYY-MM-DD) in America/Chicago. */
export function chicagoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CHICAGO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function shiftDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  // eslint-disable-next-line no-restricted-syntax -- date-only arithmetic done in UTC on purpose
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Sum of the days with rain_date >= start (inclusive). */
function sumFrom(rows: DailyRainRow[], start: string): number {
  return round3(rows.filter((r) => r.rain_date >= start).reduce((s, r) => s + r.rainfall_in, 0));
}

/**
 * Sum of the days strictly after an event date. A reading dated D covers the 24 hours
 * ending 8 am on D, i.e. mostly before a planting or spraying done during day D.
 */
function sumAfter(rows: DailyRainRow[], eventDate: string): number {
  return sumFrom(rows, shiftDate(eventDate, 1));
}

/**
 * Pure: build the same RainfallResult the live API returns, from daily rows.
 * 24h = the latest reading; 72h / 7d = the last 3 / 7 readings' dates.
 */
export function summarizeDailyRainfall(
  rows: DailyRainRow[],
  opts: { today: string; sincePlantingDate?: string; sinceLastSprayDate?: string; now?: Date },
): RainfallResult {
  const sorted = [...rows].sort((a, b) => a.rain_date.localeCompare(b.rain_date));
  const latest = sorted[sorted.length - 1]?.rain_date ?? null;
  const day = (isoLike?: string) => (isoLike ? isoLike.slice(0, 10) : null);
  const planting = day(opts.sincePlantingDate);
  const spray = day(opts.sinceLastSprayDate);
  const stale = !latest || latest < shiftDate(opts.today, -2);
  return {
    dailyReadingDate: latest,
    '24h': latest ? round3(sorted[sorted.length - 1].rainfall_in) : null,
    '72h': latest ? sumFrom(sorted, shiftDate(latest, -2)) : null,
    '168h': latest ? sumFrom(sorted, shiftDate(latest, -6)) : null,
    '7d': latest ? sumFrom(sorted, shiftDate(latest, -6)) : null,
    sincePlanting: !latest ? null : opts.sincePlantingDate ? (planting ? sumAfter(sorted, planting) : null) : 0,
    sinceLastSpray: !latest ? null : opts.sinceLastSprayDate ? (spray ? sumAfter(sorted, spray) : null) : 0,
    periodEndUtc: (opts.now ?? new Date()).toISOString(),
    dataWarning: !latest ? 'No daily rainfall reading available.' : stale ? 'Daily rainfall has not updated recently. Totals are from the last available reading.' : undefined,
  };
}

export const RainfallDailyService = {
  async fetchDailyRows(fieldId: string, start: string, end: string): Promise<DailyRainRow[]> {
    const { data, error, status } = await supabase.rpc('get_field_rainfall_daily', {
      p_field_id: fieldId, p_start: start, p_end: end,
    });
    if (error) {
      // PostgREST puts the HTTP status beside the error. A bare 402 has no SQLSTATE.
      const refused = error as { status?: number };
      if (typeof status === 'number' && typeof refused.status !== 'number') refused.status = status;
      throw error;
    }
    return ((data ?? []) as Array<{ rain_date: string; rainfall_in: number | string }>).map((r) => ({
      rain_date: r.rain_date,
      rainfall_in: Number(r.rainfall_in),
    }));
  },

  /** Same shape as RainService.fetchComprehensiveRainfall, built from daily totals. */
  async fetchRainfallFromDaily(args: {
    fieldId: string;
    sincePlantingDate?: string;
    sinceLastSprayDate?: string;
  }): Promise<RainfallResult> {
    const today = chicagoToday();
    const earliest = [shiftDate(today, -8), args.sincePlantingDate?.slice(0, 10), args.sinceLastSprayDate?.slice(0, 10)]
      .filter((d): d is string => !!d)
      .sort()[0];
    // Cap the look-back at ~13 months so one call stays small.
    const start = earliest < shiftDate(today, -400) ? shiftDate(today, -400) : earliest;
    const rows = await this.fetchDailyRows(args.fieldId, start, today);
    return summarizeDailyRainfall(rows, { today, ...args });
  },

  invalidateFreeSlotFieldIds,

  /**
   * Active slot fields that still have coordinates. A non-empty list stays
   * memoized until invalidateFreeSlotFieldIds or the TTL. An empty list is
   * dropped after it resolves so a slot that appears later is picked up. One
   * request is shared while in flight. An older in-flight result that settles
   * after invalidation does not write back into the cache.
   */
  getFreeSlotFieldIds(farmId: string): Promise<string[]> {
    const existing = freeSlotFieldIdsCache.get(farmId);
    if (existing) {
      if (existing.resolvedAt == null || Date.now() - existing.resolvedAt <= FREE_SLOT_FIELD_IDS_TTL_MS) {
        return existing.promise;
      }
      freeSlotFieldIdsCache.delete(farmId);
    }

    const startedGeneration = freeSlotFieldIdsGeneration.get(farmId) ?? 0;
    const entry: FreeSlotCacheEntry = { promise: null as unknown as Promise<string[]> };
    const pending = requestFreeSlotFieldIds(farmId).then(
      (ids) => {
        const stillCurrent =
          (freeSlotFieldIdsGeneration.get(farmId) ?? 0) === startedGeneration
          && freeSlotFieldIdsCache.get(farmId) === entry;
        if (!stillCurrent) return ids;
        if (ids.length === 0) {
          freeSlotFieldIdsCache.delete(farmId);
        } else {
          entry.resolvedAt = Date.now();
        }
        return ids;
      },
      (err: unknown) => {
        if (freeSlotFieldIdsCache.get(farmId) === entry) freeSlotFieldIdsCache.delete(farmId);
        throw err;
      },
    );
    entry.promise = pending;
    freeSlotFieldIdsCache.set(farmId, entry);
    return pending;
  },
};
