/**
 * @vitest-environment jsdom
 */
import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { Field, PlantRecord } from '@/types/farm';
import { formatIsoDate } from '@/utils/dates';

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
  farm_id: 'farm-1',
  session: null as { user?: { id: string } } | null,
  fields: [] as Field[],
  plantRecords: [] as PlantRecord[],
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
  useEntitlement: () => ({ entitlement: null, loading: false, cachedEntitlement: null, failed: false }),
}));
vi.mock('@/services/RainService', () => ({
  RainService: { fetchComprehensiveRainfall: vi.fn().mockResolvedValue(null) },
}));

import FieldDetailScreen from './FieldDetailScreen';

async function renderField() {
  const view = render(
    <MemoryRouter initialEntries={['/fields/field-1']}>
      <Routes>
        <Route path="/fields/:id" element={<FieldDetailScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return view;
}

function cropCard() {
  const card = screen.getByText('Crop').closest('.bg-card');
  if (!(card instanceof HTMLElement)) throw new Error('CROP card not found');
  return card;
}

function headerCropRow() {
  const heading = screen.getByRole('heading', { name: 'North Field' });
  const row = heading.parentElement?.nextElementSibling;
  if (!(row instanceof HTMLElement)) throw new Error('header crop row not found');
  return row;
}

describe('Field detail CROP card crop plan', () => {
  beforeEach(() => {
    farmState.viewingSeason = 2026;
    farmState.fields = [{ ...baseField }];
    farmState.plantRecords = [];
  });

  it('shows the planned crop when nothing is planted for the viewing season', async () => {
    farmState.fields = [{ ...baseField, plannedCrops: { 2026: 'Corn' } }];

    await renderField();

    const card = cropCard();
    expect(within(card).getByText('Corn')).toBeInTheDocument();
    const planned = within(card).getByText('Planned for 2026 · Not planted');
    expect(planned).toBeInTheDocument();
    expect(planned).toHaveClass('whitespace-normal', 'leading-tight');
    expect(planned).not.toHaveClass('truncate');
    expect(within(card).queryByText('Grain')).toBeNull();
    expect(headerCropRow()).toHaveTextContent('Grain');
  });

  it('shows the planted crop and ignores the plan when a planting is logged', async () => {
    farmState.fields = [{ ...baseField, plannedCrops: { 2026: 'Corn' } }];
    farmState.plantRecords = [{
      id: 'plant-1',
      fieldId: 'field-1',
      fieldName: 'North Field',
      crop: 'Wheat',
      seedVariety: 'Pioneer 25R40',
      plantDate: '2026-04-15',
      acreage: 40,
      seasonYear: 2026,
      timestamp: 1,
      farm_id: 'farm-1',
      deleted_at: null,
    } as PlantRecord];

    await renderField();

    const card = cropCard();
    expect(within(card).getByText('Wheat')).toBeInTheDocument();
    const planted = within(card).getByText(`Set ${formatIsoDate('2026-04-15')}`);
    expect(planted).toBeInTheDocument();
    expect(planted).toHaveClass('truncate');
    expect(planted).not.toHaveClass('whitespace-normal');
    expect(within(card).getByText('Pioneer 25R40')).toBeInTheDocument();
    expect(within(card).queryByText('Corn')).toBeNull();
    expect(within(card).queryByText(/Planned for/)).toBeNull();
    expect(headerCropRow()).toHaveTextContent('Wheat');
  });

  it('leaves the card unchanged when the plan is for another season', async () => {
    farmState.fields = [{ ...baseField, plannedCrops: { 2027: 'Corn' } }];

    await renderField();

    const card = cropCard();
    expect(within(card).getByText('Grain')).toBeInTheDocument();
    expect(within(card).getByText('Not planted')).toBeInTheDocument();
    expect(within(card).queryByText('Corn')).toBeNull();
    expect(within(card).queryByText(/Planned for/)).toBeNull();
    expect(headerCropRow()).toHaveTextContent('Grain');
  });

  it('leaves the card unchanged when the field has no crop plan', async () => {
    await renderField();

    const card = cropCard();
    expect(within(card).getByText('Grain')).toBeInTheDocument();
    const unplanted = within(card).getByText('Not planted');
    expect(unplanted).toBeInTheDocument();
    expect(unplanted).toHaveClass('truncate');
    expect(unplanted).not.toHaveClass('whitespace-normal');
    expect(within(card).queryByText(/Planned for/)).toBeNull();
    expect(headerCropRow()).toHaveTextContent('Grain');
  });
});
