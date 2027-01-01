/**
 * @vitest-environment jsdom
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ENTITLEMENT_COPY } from '@/copy/entitlements';
import type { Field } from '@/types/farm';

const fetchComprehensiveRainfall = vi.hoisted(() => vi.fn());
const getFreeSlotFieldIds = vi.hoisted(() => vi.fn());
const fetchRainfallFromDaily = vi.hoisted(() => vi.fn());
const entState = vi.hoisted(() => ({
  entitlement: null as null | { enforced: boolean; plan: string },
}));

const baseField: Field = {
  id: 'field-1',
  name: 'North Field',
  acreage: 40,
  lat: null,
  lng: null,
  intendedUse: 'Grain',
  farm_id: 'farm-1',
  deleted_at: null,
};

const farmState = vi.hoisted(() => ({
  farm_id: 'farm-1' as string | null,
  session: null as { user?: { id: string } } | null,
  fields: [] as Field[],
  plantRecords: [] as never[],
  sprayRecords: [] as never[],
  harvestRecords: [] as never[],
  hayHarvestRecords: [] as never[],
  customSprayRecords: [] as never[],
  fertilizerApplications: [] as never[],
  tillageRecords: [] as never[],
  cluAssignments: [] as never[],
  countyAssignments: [] as never[],
  fsaTracts: [] as never[],
  viewingSeason: 2026,
  farmName: 'Home Farm',
  runsCattle: false,
  cattleGroups: [] as never[],
  cattleMoves: [] as never[],
  updateField: vi.fn(),
  flushFieldNotes: vi.fn(),
}));

vi.mock('@/store/farmStore', () => ({ useFarm: () => farmState }));
vi.mock('@/store/useAppPreferences', () => ({
  useAppPreferences: () => ({ preferences: { country: 'US', locale: 'en-US', unitSystem: 'imperial' } }),
}));
vi.mock('@/hooks/useEntitlement', () => ({
  useEntitlement: () => ({ entitlement: entState.entitlement, loading: false, cachedEntitlement: null, failed: false }),
}));
vi.mock('@/services/RainService', () => ({
  RainService: { fetchComprehensiveRainfall: (...args: unknown[]) => fetchComprehensiveRainfall(...args) },
}));
vi.mock('@/services/RainfallDailyService', () => ({
  RainfallDailyService: {
    getFreeSlotFieldIds: (...args: unknown[]) => getFreeSlotFieldIds(...args),
    fetchRainfallFromDaily: (...args: unknown[]) => fetchRainfallFromDaily(...args),
  },
}));

import FieldDetailScreen from './FieldDetailScreen';

const dailyRain = {
  '24h': 1.25,
  '72h': 2,
  '168h': 3,
  '7d': 3,
  sincePlanting: 0.4,
  sinceLastSpray: 0.1,
  periodEndUtc: '2026-07-15T15:00:00.000Z',
};

const liveRain = {
  '24h': 0.42,
  '72h': 0.9,
  '168h': 1.5,
  '7d': 1.5,
  sincePlanting: 0,
  sinceLastSpray: 0,
  periodEndUtc: '2026-07-15T15:00:00.000Z',
};

function renderField() {
  return render(
    <MemoryRouter initialEntries={['/fields/field-1']}>
      <Routes>
        <Route path="/fields/:id" element={<FieldDetailScreen />} />
      </Routes>
    </MemoryRouter>,
  );
}

function rainfallSummary(): HTMLElement {
  const heading = screen.getByRole('heading', { name: 'Rainfall Summary' });
  const section = heading.closest('section');
  if (!(section instanceof HTMLElement)) throw new Error('rainfall summary missing');
  return section;
}

function rainfallRefresh(): HTMLButtonElement {
  const button = rainfallSummary().querySelector('button');
  if (!(button instanceof HTMLButtonElement)) throw new Error('rainfall refresh missing');
  return button;
}

function expectSummaryHours(value: string) {
  expect(within(rainfallSummary()).getByText('24 Hours').parentElement).toHaveTextContent(value);
}

function expectCalmRainNotice() {
  const notice = within(rainfallSummary()).getByTestId('rainfall-pro-notice');
  expect(notice).toHaveTextContent(ENTITLEMENT_COPY.rainfallLocked);
  expect(notice.className).toContain('bg-primary/5');
  expect(notice.className).not.toContain('destructive');
  const summary = rainfallSummary();
  expect(summary.querySelector('.text-destructive')).toBeNull();
  expect(summary.querySelector('.lucide-info')).toBeNull();
  expect(within(summary).queryByRole('alert')).toBeNull();
  expect(within(summary).queryByText('—')).toBeNull();
  expect(within(summary).queryByText('24 Hours')).toBeNull();
}

describe('Field detail free-tier rainfall', () => {
  beforeEach(() => {
    entState.entitlement = null;
    farmState.farm_id = 'farm-1';
    farmState.fields = [{ ...baseField }];
    farmState.plantRecords = [];
    farmState.sprayRecords = [];
    fetchComprehensiveRainfall.mockReset();
    fetchComprehensiveRainfall.mockResolvedValue(liveRain);
    getFreeSlotFieldIds.mockReset();
    fetchRainfallFromDaily.mockReset();
    getFreeSlotFieldIds.mockResolvedValue([]);
    fetchRainfallFromDaily.mockResolvedValue(dailyRain);
  });

  it.each([
    ['P0402', { code: 'P0402', message: 'premium_required:rainfall', status: 500 }],
    ['PT402', { code: 'PT402', message: 'premium_required:rainfall', status: 402 }],
    ['a bare HTTP 402', { message: 'Payment Required', status: 402 }],
  ])('shows the calm Pro notice for a free non-slot field refused with %s', async (_label, refusal) => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['other-field']);
    fetchRainfallFromDaily.mockRejectedValue(refusal);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderField();

    expect(await screen.findByText(ENTITLEMENT_COPY.rainfallLocked)).toBeInTheDocument();
    expectCalmRainNotice();
    expect(rainfallRefresh()).not.toBeDisabled();
    expect(getFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-1' }));
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows the calm Pro notice when a listed field is still refused with P0402', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-1']);
    fetchRainfallFromDaily.mockRejectedValue({ code: 'P0402', message: 'premium_required:rainfall' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderField();

    expect(await screen.findByTestId('rainfall-pro-notice')).toBeInTheDocument();
    expectCalmRainNotice();
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-1' }));
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('keeps a genuine rainfall failure as an error', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-1']);
    fetchRainfallFromDaily.mockRejectedValue(Object.assign(new Error('Radar is unavailable.'), { status: 500, code: 'XX000' }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderField();

    const alert = await within(rainfallSummary()).findByRole('alert');
    expect(alert).toHaveTextContent('Radar is unavailable.');
    expect(alert.className).toContain('destructive');
    expect(screen.queryByTestId('rainfall-pro-notice')).toBeNull();
    expect(within(rainfallSummary()).getByText('24 Hours').parentElement).toHaveTextContent('—');
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows daily totals for a slot field omitted from the slot list (cleared coordinates)', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['other-field']);

    renderField();

    await waitFor(() => expectSummaryHours('1.25'));
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-1' }));
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(screen.queryByText(ENTITLEMENT_COPY.rainfallLocked)).toBeNull();
  });

  it('shows daily totals for a free farm slot field', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-1']);

    renderField();

    await waitFor(() => expectSummaryHours('1.25'));
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-1' }));
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(screen.queryByText(ENTITLEMENT_COPY.rainfallLocked)).toBeNull();
    expect(rainfallRefresh()).not.toBeDisabled();
  });

  it('still reads daily rainfall when the slot lookup fails', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockRejectedValue(new Error('slots down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderField();

    await waitFor(() => expectSummaryHours('1.25'));
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-1' }));
    expect(screen.queryByText(ENTITLEMENT_COPY.rainfallLocked)).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it.each([
    ['still loading', null],
    ['paid', { enforced: true, plan: 'paid' }],
    ['complimentary', { enforced: true, plan: 'complimentary' }],
    ['free while not enforced', { enforced: false, plan: 'free' }],
  ])('keeps the live rain path for a %s farm and does not look up slots', async (_label, entitlement) => {
    entState.entitlement = entitlement;

    renderField();

    await waitFor(() => expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'field-1',
    })));
    await waitFor(() => expectSummaryHours('0.42'));
    expect(getFreeSlotFieldIds).not.toHaveBeenCalled();
    expect(fetchRainfallFromDaily).not.toHaveBeenCalled();
  });
});
