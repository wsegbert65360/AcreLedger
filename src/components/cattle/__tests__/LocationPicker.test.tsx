/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const farm = vi.hoisted(() => ({
  fields: [] as unknown[],
  plantRecords: [] as unknown[],
  harvestRecords: [] as unknown[],
  hayHarvestRecords: [] as unknown[],
  cattleMoves: [] as unknown[],
  activeSeason: '2026',
}));
vi.mock('@/store/farmStore', () => ({ useFarm: () => farm }));
// Winter (Nov 26) suggests harvested stalk fields; summer (Jun 1) hides them.
const TODAY = vi.hoisted(() => ({ iso: '2026-11-26' }));
vi.mock('@/lib/equipment', () => ({ localTodayIso: () => TODAY.iso }));
// Radix Select does not open reliably in jsdom; a native select exercises the same props.
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: ReactNode }) =>
    <select aria-label="Location" value={value} onChange={event => onValueChange(event.target.value)}><option value="" />{children}</select>,
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children, className }: { children: ReactNode; className?: string }) =>
    <div data-select-content className={className}>{children}</div>,
  SelectItem: ({ value, className, children }: { value: string; className?: string; children: ReactNode }) =>
    <option value={value} data-select-item className={className}>{children}</option>,
}));

import LocationPicker from '../LocationPicker';

const fields = [
  { id: 'pasture', name: 'Back Pasture', intendedUse: 'Pasture', deleted_at: null },
  { id: 'corn', name: 'Corn North', intendedUse: 'Row crop', deleted_at: null },
  { id: 'beans', name: 'Bean South', intendedUse: 'Row crop', deleted_at: null },
];

function renderPicker(props: Partial<Parameters<typeof LocationPicker>[0]> = {}) {
  return render(
    <LocationPicker
      id="location"
      value=""
      onChange={vi.fn()}
      confirmed={false}
      onConfirmChange={vi.fn()}
      {...props}
    />,
  );
}

describe('LocationPicker', () => {
  it('offers a prominent Show all fields button with the hidden count and reveals hidden fields', () => {
    farm.fields = fields;
    farm.plantRecords = [{ fieldId: 'corn', crop: 'Corn', seasonYear: 2026 }];
    farm.harvestRecords = [{ fieldId: 'corn', crop: 'Corn', harvestDate: '2026-10-20', seasonYear: 2026 }];
    farm.hayHarvestRecords = [];
    farm.cattleMoves = [];
    TODAY.iso = '2026-06-01'; // Summer: harvested stalk fields are not suggested.

    const { rerender } = renderPicker();
    const showAll = screen.getByRole('button', { name: 'Show all fields (1)' });
    expect(showAll).toHaveClass('w-full', 'min-h-11');
    expect(screen.queryByRole('option', { name: /Corn North .*not suggested/ })).toBeNull();

    fireEvent.click(showAll);
    expect(screen.getByRole('option', { name: /Corn North/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Show all fields/ })).toBeNull();
    void rerender;
    TODAY.iso = '2026-11-26';
  });

  it('wraps long option labels and keeps the dropdown inside the viewport width', () => {
    TODAY.iso = '2026-11-26';
    farm.fields = fields;
    farm.plantRecords = [
      { fieldId: 'corn', crop: 'Corn', seasonYear: 2026 },
      { fieldId: 'beans', crop: 'Soybeans', seasonYear: 2026 },
    ];
    farm.harvestRecords = [{ fieldId: 'beans', crop: 'Soybeans', harvestDate: '2026-10-20', seasonYear: 2026 }];
    farm.hayHarvestRecords = [];
    farm.cattleMoves = [];
    TODAY.iso = '2026-11-26';

    renderPicker({ value: 'corn' });
    const content = screen.getByText(/Bean South/).closest('[data-select-content]');
    expect(content).not.toBeNull();
    expect(content).toHaveClass('max-w-[calc(100vw-2rem)]');

    const items = screen.getAllByRole('option').filter(item => item.hasAttribute('data-select-item'));
    for (const item of items) {
      // The Off pasture row is short and keeps the shared classes; field rows wrap.
      if (item.textContent?.includes(' — ')) {
        expect(item).toHaveClass('min-h-11', 'whitespace-normal', 'break-words');
      } else {
        expect(item).toHaveClass('min-h-11');
      }
    }
  });
});
