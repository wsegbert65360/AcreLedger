import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CropPlanDialog from '../CropPlanDialog';

const { saveCropPlan } = vi.hoisted(() => ({ saveCropPlan: vi.fn().mockResolvedValue(true) }));

vi.mock('@/store/farmStore', () => ({
  useFarm: () => ({
    farm_id: 'farm',
    fields: [
      { id: 'north', name: 'North', acreage: 40, deleted_at: null, plannedCrops: { 2026: 'Wheat' } },
      { id: 'south', name: 'South', acreage: 60, deleted_at: null },
    ],
    cluAssignments: [],
    plantRecords: [],
    seasonOptions: [2027, 2026],
    viewingSeason: 2027,
    isOnline: true,
    saveCropPlan,
  }),
}));

it('totals the viewed plan and saves a bulk assignment only for the selected fields', async () => {
  render(<CropPlanDialog onClose={vi.fn()} />);
  const totals = within(screen.getByLabelText('Planned acreage'));
  expect(totals.getByText('100 acres')).toBeVisible();
  expect(screen.getByLabelText('North planned crop')).toHaveValue('');

  fireEvent.click(screen.getByLabelText('Select North for bulk update'));
  fireEvent.change(screen.getByLabelText('Crop for selected fields'), { target: { value: 'Soybeans' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply crop' }));

  expect(totals.getByText('Soybean')).toBeVisible();
  expect(totals.getByText('40 acres')).toBeVisible();
  expect(totals.getByText('60 acres')).toBeVisible();
  expect(screen.getByLabelText('South planned crop')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
  await waitFor(() => expect(saveCropPlan).toHaveBeenCalledWith({ north: 'Soybean' }));
});

it('saves a typed soybean spelling as Soybean and totals both spellings together', async () => {
  saveCropPlan.mockClear();
  render(<CropPlanDialog onClose={vi.fn()} />);
  const totals = within(screen.getByLabelText('Planned acreage'));
  const north = screen.getByLabelText('North planned crop');
  fireEvent.change(north, { target: { value: 'soy beans' } });
  fireEvent.change(screen.getByLabelText('South planned crop'), { target: { value: 'Soybeans' } });
  expect(totals.getByText('Soybean')).toBeVisible();
  expect(totals.getByText('100 acres')).toBeVisible();
  fireEvent.blur(north);
  expect(north).toHaveValue('Soybean');
  fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
  await waitFor(() => expect(saveCropPlan).toHaveBeenCalledWith({ north: 'Soybean', south: 'Soybeans' }));
});
