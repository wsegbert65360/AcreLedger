import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

import { isRainfallPremiumRequiredError } from '@/lib/entitlements';

import {
  FREE_SLOT_FIELD_IDS_TTL_MS,
  RainfallDailyService,
  summarizeDailyRainfall,
} from '../RainfallDailyService';

const rows = [
  { rain_date: '2026-07-10', rainfall_in: 0.5 },
  { rain_date: '2026-07-12', rainfall_in: 0.25 },
  { rain_date: '2026-07-14', rainfall_in: 0.1 },
  { rain_date: '2026-07-15', rainfall_in: 0.3 },
];

describe('summarizeDailyRainfall', () => {
  it('uses the latest reading for 24h and date windows for 72h / 7d', () => {
    const r = summarizeDailyRainfall(rows, { today: '2026-07-15' });
    expect(r['24h']).toBe(0.3);
    expect(r['72h']).toBe(0.4); // 07-13..07-15
    expect(r['168h']).toBe(1.15); // 07-09..07-15
    expect(r['7d']).toBe(r['168h']);
    expect(r.dataWarning).toBeUndefined();
    expect(r.sincePlanting).toBe(0);
    expect(r.sinceLastSpray).toBe(0);
  });

  it('sums only readings after the planting and spray dates', () => {
    const r = summarizeDailyRainfall(rows, {
      today: '2026-07-15', sincePlantingDate: '2026-07-12T09:00:00Z', sinceLastSprayDate: '2026-07-14',
    });
    expect(r.sincePlanting).toBe(0.4); // 07-14 + 07-15 (the 07-12 reading is the day before)
    expect(r.sinceLastSpray).toBe(0.3); // 07-15 only
  });

  it('warns when the newest reading is stale and handles no data', () => {
    expect(summarizeDailyRainfall(rows, { today: '2026-07-20' }).dataWarning).toMatch(/not updated/);
    const empty = summarizeDailyRainfall([], { today: '2026-07-15' });
    expect(empty['24h']).toBeNull();
    expect(empty.dailyReadingDate).toBeNull();
    const dry = summarizeDailyRainfall([{ rain_date: '2026-07-15', rainfall_in: 0 }], { today: '2026-07-15' });
    expect(dry['24h']).toBe(0);
    expect(dry.dailyReadingDate).toBe('2026-07-15');
    expect(empty.dataWarning).toBeDefined();
  });
});

describe('getFreeSlotFieldIds', () => {
  beforeEach(() => {
    rpc.mockReset();
    RainfallDailyService.invalidateFreeSlotFieldIds();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads farm_rainfall_field_ids once and reuses the result for that farm', async () => {
    let resolveRpc: (value: { data: string[]; error: null }) => void = () => {};
    rpc.mockImplementation(() => new Promise((resolve) => { resolveRpc = resolve; }));

    const first = RainfallDailyService.getFreeSlotFieldIds('farm-cache');
    const second = RainfallDailyService.getFreeSlotFieldIds('farm-cache');

    expect(second).toBe(first);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('farm_rainfall_field_ids', { p_farm_id: 'farm-cache' });
    expect(rpc.mock.calls.some(([name]) => name === 'get_field_rainfall_daily')).toBe(false);

    resolveRpc({ data: ['slot-a', 'slot-b'], error: null });
    await expect(first).resolves.toEqual(['slot-a', 'slot-b']);

    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-cache')).resolves.toEqual(['slot-a', 'slot-b']);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('re-requests an empty list and memoizes a non-empty list', async () => {
    let resolveRpc: (value: { data: string[]; error: null }) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((resolve) => { resolveRpc = resolve; }));

    const first = RainfallDailyService.getFreeSlotFieldIds('farm-open');
    const second = RainfallDailyService.getFreeSlotFieldIds('farm-open');
    expect(second).toBe(first);
    expect(rpc).toHaveBeenCalledTimes(1);

    resolveRpc({ data: [], error: null });
    await expect(first).resolves.toEqual([]);

    rpc.mockResolvedValueOnce({ data: ['slot-new'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-open')).resolves.toEqual(['slot-new']);
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-open')).resolves.toEqual(['slot-new']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('reads slot ids from row-shaped rpc data and treats an empty payload as no slots', async () => {
    rpc.mockResolvedValueOnce({ data: [{ farm_rainfall_field_ids: 'row-id' }], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-rows')).resolves.toEqual(['row-id']);

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-empty')).resolves.toEqual([]);
  });

  it('drops a failed lookup so the next call retries', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-retry')).rejects.toMatchObject({ message: 'network' });

    rpc.mockRejectedValueOnce(new Error('offline'));
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-retry')).rejects.toThrow('offline');

    rpc.mockResolvedValueOnce({ data: ['slot-a'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-retry')).resolves.toEqual(['slot-a']);
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('keeps another farm out of the cached list', async () => {
    rpc.mockResolvedValueOnce({ data: ['slot-a'], error: null });
    await RainfallDailyService.getFreeSlotFieldIds('farm-one');
    rpc.mockResolvedValueOnce({ data: ['slot-b'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-two')).resolves.toEqual(['slot-b']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('refetches after invalidateFreeSlotFieldIds for that farm', async () => {
    rpc.mockResolvedValueOnce({ data: ['slot-a'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-inv')).resolves.toEqual(['slot-a']);

    RainfallDailyService.invalidateFreeSlotFieldIds('farm-inv');
    rpc.mockResolvedValueOnce({ data: ['slot-a', 'slot-b'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-inv')).resolves.toEqual(['slot-a', 'slot-b']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('leaves another farm cached when one farm is invalidated', async () => {
    rpc.mockResolvedValueOnce({ data: ['slot-a'], error: null });
    await RainfallDailyService.getFreeSlotFieldIds('farm-one');
    rpc.mockResolvedValueOnce({ data: ['slot-b'], error: null });
    await RainfallDailyService.getFreeSlotFieldIds('farm-two');

    RainfallDailyService.invalidateFreeSlotFieldIds('farm-one');
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-two')).resolves.toEqual(['slot-b']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not let an older in-flight result repopulate the cache after invalidation', async () => {
    let resolveFirst: (value: { data: string[]; error: null }) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));

    const first = RainfallDailyService.getFreeSlotFieldIds('farm-stale');
    RainfallDailyService.invalidateFreeSlotFieldIds('farm-stale');

    let resolveSecond: (value: { data: string[]; error: null }) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    const second = RainfallDailyService.getFreeSlotFieldIds('farm-stale');
    expect(second).not.toBe(first);
    expect(rpc).toHaveBeenCalledTimes(2);

    resolveFirst({ data: ['old-slot'], error: null });
    await expect(first).resolves.toEqual(['old-slot']);

    const stillInFlight = RainfallDailyService.getFreeSlotFieldIds('farm-stale');
    expect(stillInFlight).toBe(second);

    resolveSecond({ data: ['new-slot'], error: null });
    await expect(second).resolves.toEqual(['new-slot']);
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-stale')).resolves.toEqual(['new-slot']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('refetches after the slot-list TTL expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-15T12:00:00.000Z'));

    rpc.mockResolvedValueOnce({ data: ['slot-a'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-ttl')).resolves.toEqual(['slot-a']);

    vi.setSystemTime(new Date(Date.now() + FREE_SLOT_FIELD_IDS_TTL_MS));
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-ttl')).resolves.toEqual(['slot-a']);
    expect(rpc).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(Date.now() + 1));
    rpc.mockResolvedValueOnce({ data: ['slot-a', 'slot-b'], error: null });
    await expect(RainfallDailyService.getFreeSlotFieldIds('farm-ttl')).resolves.toEqual(['slot-a', 'slot-b']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe('fetchRainfallFromDaily', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('still reads get_field_rainfall_daily', async () => {
    rpc.mockResolvedValue({
      data: [{ rain_date: '2026-07-15', rainfall_in: '0.2' }],
      error: null,
    });

    const result = await RainfallDailyService.fetchRainfallFromDaily({ fieldId: 'field-1' });

    expect(rpc).toHaveBeenCalledWith('get_field_rainfall_daily', expect.objectContaining({
      p_field_id: 'field-1',
    }));
    expect(rpc.mock.calls.some(([name]) => name === 'farm_rainfall_field_ids')).toBe(false);
    expect(result['24h']).toBe(0.2);
  });
});

describe('fetchDailyRows refusal status', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('keeps a bare HTTP 402 on the thrown error so the Pro notice can see it', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Payment Required' }, status: 402 });

    const error = await RainfallDailyService.fetchDailyRows('field-1', '2026-07-01', '2026-07-31').then(
      () => null,
      (rejected: unknown) => rejected,
    );
    expect(error).toMatchObject({ message: 'Payment Required', status: 402 });
    expect(isRainfallPremiumRequiredError(error)).toBe(true);
  });

  it('keeps PT402 and the older P0402, and leaves a genuine failure as an error', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PT402', message: 'premium_required:rainfall' },
      status: 402,
    });
    await expect(RainfallDailyService.fetchDailyRows('field-1', '2026-07-01', '2026-07-31')).rejects.toMatchObject({
      code: 'PT402',
      status: 402,
    });

    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0402', message: 'premium_required:rainfall' },
      status: 500,
    });
    await expect(RainfallDailyService.fetchDailyRows('field-1', '2026-07-01', '2026-07-31')).rejects.toMatchObject({
      code: 'P0402',
      status: 500,
    });

    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'boom' },
      status: 500,
    });
    const genuine = await RainfallDailyService.fetchDailyRows('field-1', '2026-07-01', '2026-07-31').then(
      () => null,
      (error: unknown) => error,
    );
    expect(isRainfallPremiumRequiredError(genuine)).toBe(false);
    expect(genuine).toMatchObject({ code: 'XX000', message: 'boom', status: 500 });
  });
});
