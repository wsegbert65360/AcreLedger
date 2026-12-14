import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Field } from '@/types/farm';
import CropPlanDialog from '../CropPlanDialog';

const toast = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

type TestField = Pick<Field, 'id' | 'name' | 'acreage' | 'deleted_at' | 'plannedCrops'>;

const { saveCropPlan, getFields } = vi.hoisted(() => ({
  saveCropPlan: vi.fn().mockResolvedValue({ status: 'saved' }),
  getFields: vi.fn((): TestField[] => [
    { id: 'north', name: 'North', acreage: 40, deleted_at: null, plannedCrops: { 2026: 'Wheat' } },
    { id: 'south', name: 'South', acreage: 60, deleted_at: null },
  ]),
}));

vi.mock('@/store/farmStore', () => ({
  useFarm: () => ({
    farm_id: 'farm',
    fields: getFields(),
    cluAssignments: [],
    plantRecords: [
      { fieldId: 'north', seasonYear: 2024, crop: 'Corn', plantDate: '2024-05-01', deleted_at: null },
      { fieldId: 'north', seasonYear: 2025, crop: 'Wheat', plantDate: '2024-10-01', deleted_at: null },
      { fieldId: 'north', seasonYear: 2025, crop: 'Soybean', plantDate: '2025-06-01', deleted_at: null },
      { fieldId: 'north', seasonYear: 2026, crop: 'Corn', cropStatus: 'Prevented Planting', deleted_at: null },
      { fieldId: 'north', seasonYear: 2026, crop: 'Wheat', deleted_at: '2026-07-01' },
      { fieldId: 'north', seasonYear: 2027, crop: 'Corn', deleted_at: null },
    ],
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
  await waitFor(() => expect(saveCropPlan).toHaveBeenCalledWith({ north: { crop: 'Soybean', previousCrop: null } }));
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
  await waitFor(() => expect(saveCropPlan).toHaveBeenCalledWith({
    north: { crop: 'Soybean', previousCrop: null },
    south: { crop: 'Soybeans', previousCrop: null },
  }));
});

it.each(['Close', 'Escape', 'outside tap'])('confirms before discarding edits via %s', async method => {
  const onClose = vi.fn();
  render(<CropPlanDialog onClose={onClose} />);
  const north = screen.getByLabelText('North planned crop');
  fireEvent.change(north, { target: { value: 'Corn' } });

  if (method === 'Close') fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  if (method === 'Escape') fireEvent.keyDown(north, { key: 'Escape' });
  if (method === 'outside tap') {
    await waitFor(() => {
      fireEvent.pointerDown(document.body);
      expect(screen.getByRole('alertdialog', { name: 'Discard changes?' })).toBeVisible();
    });
  }

  const confirmation = screen.getByRole('alertdialog', { name: 'Discard changes?' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Keep editing' }));
  expect(north).toHaveValue('Corn');

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('shows the latest actual crop before the selected season, even after a gap', () => {
  render(<CropPlanDialog onClose={vi.fn()} />);
  expect(screen.getByText(/Last planted 2025 Soybean/)).toBeVisible();
  expect(screen.getAllByText(/Last planted/)).toHaveLength(1);
});

it('keeps the original saved crop through a background refresh and rebases only after a conflict', async () => {
  saveCropPlan.mockClear();
  const { rerender } = render(<CropPlanDialog onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('North planned crop'), { target: { value: 'Corn' } });

  await getFields.withImplementation(() => [
    { id: 'north', name: 'North', acreage: 40, deleted_at: null, plannedCrops: { 2026: 'Wheat', 2027: 'Soybean' } },
  ], async () => {
    rerender(<CropPlanDialog onClose={vi.fn()} />);
    expect(screen.getByLabelText('North planned crop')).toHaveValue('Corn');
    expect(screen.getByText('Saved plan · Soybean')).toBeVisible();

    fireEvent.change(screen.getByLabelText('Find a field'), { target: { value: 'South' } });
    expect(screen.queryByLabelText('North planned crop')).toBeNull();
    saveCropPlan.mockResolvedValueOnce({
      status: 'review', savedCrops: { north: 'Soybean' }, unavailableFieldIds: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save crop plan' })).toBeEnabled());
    expect(saveCropPlan).toHaveBeenNthCalledWith(1, { north: { crop: 'Corn', previousCrop: null } });
    expect(screen.getByLabelText('North planned crop')).toHaveValue('Corn');
    expect(screen.getByText('North · Saved plan Soybean · Your edit Corn')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save crop plan' })).toBeDisabled());
    expect(saveCropPlan).toHaveBeenNthCalledWith(2, { north: { crop: 'Corn', previousCrop: 'Soybean' } });
  });
});

it('removes only the unavailable field edit and preserves the rest of the draft', async () => {
  saveCropPlan.mockClear();
  render(<CropPlanDialog onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('North planned crop'), { target: { value: 'Corn' } });
  fireEvent.change(screen.getByLabelText('South planned crop'), { target: { value: 'Soybean' } });
  saveCropPlan.mockResolvedValueOnce({ status: 'review', savedCrops: {}, unavailableFieldIds: ['north'] });
  fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));

  const remove = await screen.findByRole('button', { name: 'Remove unavailable edits' });
  expect(screen.getByText('North', { selector: 'li' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save crop plan' })).toBeDisabled();
  fireEvent.click(remove);
  expect(screen.getByLabelText('South planned crop')).toHaveValue('Soybean');
  fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
  await waitFor(() => expect(saveCropPlan).toHaveBeenLastCalledWith({
    south: { crop: 'Soybean', previousCrop: null },
  }));
});

describe('save confirmation and 400px layout', () => {
  const editNorthAndSave = async (onClose = vi.fn()) => {
    saveCropPlan.mockClear();
    render(<CropPlanDialog onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('North planned crop'), { target: { value: 'Corn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save crop plan' }));
    await waitFor(() => expect(saveCropPlan).toHaveBeenCalled());
    return onClose;
  };

  it('shows a success toast and closes after a successful save without a discard prompt', async () => {
    toast.success.mockClear();
    saveCropPlan.mockResolvedValueOnce({ status: 'saved' });
    const onClose = await editNorthAndSave();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    // Same id as the store's toast so Sonner shows a single toast.
    expect(toast.success).toHaveBeenCalledWith('Crop plan saved for 2027.', { id: 'crop-plan-saved' });
    expect(screen.queryByRole('alertdialog', { name: 'Discard changes?' })).not.toBeInTheDocument();
    // The test parent does not unmount. A later dismiss must still skip the prompt.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alertdialog', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not show a success toast or close on a failed save', async () => {
    toast.success.mockClear();
    saveCropPlan.mockResolvedValueOnce({ status: 'failed' });
    const onClose = await editNorthAndSave();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save crop plan' })).toBeEnabled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /Crop Plan ·/ })).toBeVisible();
    expect(screen.queryByRole('alertdialog', { name: 'Discard changes?' })).not.toBeInTheDocument();
  });

  it('does not show a success toast or close on a review result (inline review UI instead)', async () => {
    toast.success.mockClear();
    saveCropPlan.mockResolvedValueOnce({ status: 'review', savedCrops: {}, unavailableFieldIds: ['north'] });
    const onClose = await editNorthAndSave();
    expect(await screen.findByRole('button', { name: 'Remove unavailable edits' })).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /Crop Plan ·/ })).toBeVisible();
  });

  it('keeps the header and close control visible above a scrolling body', () => {
    render(<CropPlanDialog onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: /Crop Plan ·/ });
    expect(dialog).toHaveClass('flex', 'flex-col', 'overflow-hidden', 'z-[60]');
    // Centered positioning from the shared component is preserved.
    expect(dialog).not.toHaveClass('left-0', 'right-0', 'app-shell');

    const heading = screen.getByRole('heading', { name: /Crop Plan ·/ });
    const header = heading.parentElement as HTMLElement;
    expect(header).toHaveClass('shrink-0', 'pr-14');

    const body = header.nextElementSibling as HTMLElement;
    expect(body).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');

    // The close button lives inside the non-scrolling dialog, not the scrolling body.
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close.closest('[role="dialog"]')).toBe(dialog);
    expect(body.contains(close)).toBe(false);

    // Opaque scrim covers the z-50 tab bar. Other dialogs keep bg-black/80.
    const overlay = Array.from(document.body.querySelectorAll('[data-state="open"]')).find(
      (node) => node !== dialog && node.classList.contains('inset-0'),
    );
    expect(overlay).toHaveClass('fixed', 'inset-0', 'z-[60]', 'bg-black');
    expect(overlay).not.toHaveClass('bg-black/80');
  });

  it.each(['Close', 'Escape', 'outside tap'])('stacks the discard confirmation above the dialog via %s', async method => {
    render(<CropPlanDialog onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('North planned crop'), { target: { value: 'Corn' } });

    if (method === 'Close') fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    if (method === 'Escape') fireEvent.keyDown(screen.getByLabelText('North planned crop'), { key: 'Escape' });
    if (method === 'outside tap') {
      await waitFor(() => {
        fireEvent.pointerDown(document.body);
        expect(screen.getByRole('alertdialog', { name: 'Discard changes?' })).toBeVisible();
      });
    }

    const confirmation = screen.getByRole('alertdialog', { name: 'Discard changes?' });
    expect(confirmation).toHaveClass('z-[70]');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Keep editing' }));
  });
});
