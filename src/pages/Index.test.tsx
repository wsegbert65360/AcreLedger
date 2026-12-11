/**
 * @vitest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Field, PlantRecord } from '@/types/farm';

const farmState = vi.hoisted(() => ({
  farm_id: 'd4124658-d3dc-41e8-9792-b3327954c5c5',
  fields: [{
    id: 'field-1',
    name: 'North Field',
    acreage: 29,
    intendedUse: 'Corn',
    farm_id: 'farm-1',
    deleted_at: null,
  }] as Field[],
  cluAssignments: [],
  plantRecords: [] as PlantRecord[],
  sprayRecords: [],
  fertilizerApplications: [],
  harvestRecords: [],
  hayHarvestRecords: [],
  viewingSeason: 2026,
  equipment: [],
  maintenanceSchedules: [],
}));

vi.mock('@/store/farmStore', () => ({ useFarm: () => farmState }));
vi.mock('@/context/AskAcreLedgerContext', () => ({
  useAskAcreLedger: () => ({ openAsk: vi.fn() }),
}));
vi.mock('@/components/ErrorBoundary', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/FieldList', () => ({
  default: ({ fields }: { fields: Field[] }) => <ul>{fields.map(field => <li key={field.id}>{field.name}</li>)}</ul>,
}));
vi.mock('@/components/FieldManageModal', () => ({ default: () => null }));
vi.mock('@/components/FieldManager', () => ({ default: () => null }));
vi.mock('@/components/Logo', () => ({ default: () => <div>Logo</div> }));
vi.mock('@/components/SeasonSelect', () => ({ default: () => <div>Season</div> }));
vi.mock('@/components/WeatherWidget', () => ({ default: () => <div>Weather</div> }));
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SheetContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/lib/equipment/feature', () => ({ isEquipmentUiEnabled: () => false }));

import Index from './Index';

const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');
const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
const originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');

describe('Index field search keyboard visibility', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800, writable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
    } else {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: undefined,
      });
    }
    if (originalVisualViewport) {
      Object.defineProperty(window, 'visualViewport', originalVisualViewport);
    } else {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: undefined,
      });
    }
  });

  it('scrolls the field search into view when it receives focus', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 0;
    });

    render(<Index />);
    fireEvent.click(screen.getByRole('button', { name: 'Open search' }));
    fireEvent.focus(screen.getByLabelText('Search fields'));

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'end', inline: 'nearest' });
    });
  });

  it('adds scroll room and re-scrolls when the iOS visual viewport shrinks', async () => {
    let resizeListener: (() => void) | undefined;
    const viewport = {
      height: 800,
      offsetTop: 0,
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type === 'resize') resizeListener = listener as () => void;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 0;
    });

    render(<Index />);
    fireEvent.click(screen.getByRole('button', { name: 'Open search' }));
    const input = screen.getByLabelText('Search fields');
    act(() => input.focus());
    scrollIntoView.mockClear();

    viewport.height = 500;
    act(() => resizeListener?.());

    await waitFor(() => {
      expect(input.closest('main')).toHaveStyle({ paddingBottom: '300px' });
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'end', inline: 'nearest' });
    });
  });

  it('re-scrolls without extra padding when Android resizes both viewports', async () => {
    let resizeListener: (() => void) | undefined;
    const viewport = {
      height: 800,
      offsetTop: 0,
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type === 'resize') resizeListener = listener as () => void;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 0;
    });

    render(<Index />);
    fireEvent.click(screen.getByRole('button', { name: 'Open search' }));
    const input = screen.getByLabelText('Search fields');
    act(() => input.focus());
    scrollIntoView.mockClear();

    window.innerHeight = 500;
    viewport.height = 500;
    act(() => resizeListener?.());

    await waitFor(() => {
      expect(input.closest('main')).not.toHaveStyle({ paddingBottom: '300px' });
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'end', inline: 'nearest' });
    });
  });

  // jsdom's cssstyle cannot clear a padding longhand once set, so assert the reset path via the
  // viewport listeners being detached instead of reading main.style after close.
  it('stops tracking the keyboard when search closes', async () => {
    let resizeListener: (() => void) | undefined;
    const viewport = {
      height: 800,
      offsetTop: 0,
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type === 'resize') resizeListener = listener as () => void;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 0;
    });

    render(<Index />);
    fireEvent.click(screen.getByRole('button', { name: 'Open search' }));
    const main = screen.getByLabelText('Search fields').closest('main')!;
    viewport.height = 500;
    act(() => resizeListener?.());
    await waitFor(() => expect(main).toHaveStyle({ paddingBottom: '300px' }));

    fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
    expect(screen.queryByLabelText('Search fields')).toBeNull();
    expect(viewport.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(viewport.removeEventListener).toHaveBeenCalledWith('scroll', expect.any(Function));
  });
});

/** `absolute` at the mobile breakpoint, allowing only an `sm:`-prefixed token. */
function hasMobileAbsolute(className: string): boolean {
  return className.split(/\s+/).some((token) => {
    if (!token || token === 'sm:absolute') return false;
    return token === 'absolute' || (token.endsWith(':absolute') && !token.split(':').includes('sm'));
  });
}

describe('dashboard header season pill at 360px and 400px (#63)', () => {
  it('keeps the season selector in flow below the Manage button instead of overlapping it', () => {
    render(<Index />);

    const manage = screen.getByRole('button', { name: 'Manage fields' });
    const actionRow = manage.parentElement as HTMLElement;
    expect(hasMobileAbsolute(actionRow.className)).toBe(false);

    const seasonRow = screen.getAllByText('Season')
      .map((node) => node.parentElement as HTMLElement)
      .find((row) => row.className.split(/\s+/).includes('sm:hidden'));
    expect(seasonRow).toBeTruthy();
    expect(hasMobileAbsolute(seasonRow!.className)).toBe(false);
    expect(actionRow.contains(seasonRow!)).toBe(false);
    expect(seasonRow!.parentElement).toBe(actionRow.parentElement);

    const siblings = Array.from(actionRow.parentElement!.children);
    expect(siblings.indexOf(seasonRow!)).toBeGreaterThan(siblings.indexOf(actionRow));
  });
});

describe('Ask the book farm access', () => {
  it.each([
    ['d4124658-d3dc-41e8-9792-b3327954c5c5', false],
    ['28e107ba-3384-4b6e-9917-8a694803cb82', true],
    ['cc3280e8-8fe3-49a8-9020-7132a7e8241c', false],
  ])('checks entry visibility for %s', (farmId, enabled) => {
    farmState.farm_id = farmId;
    render(<Index />);
    expect(screen.queryByRole('button', { name: 'Ask the book' }) !== null).toBe(enabled);
  });
});

describe('Your operation crop totals', () => {
  const originalFields = farmState.fields;

  afterEach(() => {
    farmState.fields = originalFields;
    farmState.plantRecords = [];
    farmState.viewingSeason = 2026;
  });

  it('switches crop totals and filters to the selected season', () => {
    farmState.fields = [
      { ...originalFields[0], plannedCrops: { 2027: 'Soybeans' } },
      { ...originalFields[0], id: 'field-2', name: 'South Field', acreage: 15, intendedUse: 'Wheat' },
      { ...originalFields[0], id: 'field-3', name: 'Home Pasture', acreage: 10, intendedUse: 'Pasture' },
    ];
    farmState.plantRecords = [{
      id: 'plant-1', fieldId: 'field-1', fieldName: 'North Field', crop: 'Corn', seasonYear: 2026,
      plantDate: '2026-05-12', timestamp: 1, deleted_at: null,
    } as PlantRecord];

    const { rerender } = render(<Index />);
    expect(screen.getByText('Your operation · 2026 · 3 fields')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Corn: 29 AC' }));
    expect(screen.getByText('North Field')).toBeVisible();
    expect(screen.queryByText('South Field')).toBeNull();

    farmState.viewingSeason = 2027;
    rerender(<Index />);
    expect(screen.getByText('Your operation · 2027 · 3 fields')).toBeVisible();
    expect(screen.getByText('54 Acres')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^(Corn|Wheat):/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pasture: 10 AC' })).toBeVisible();
    expect(screen.getByText('South Field')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Soybean: 29 AC' }));
    expect(screen.getByText('North Field')).toBeVisible();
    expect(screen.queryByText('South Field')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Soybean: 29 AC' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unassigned: 15 AC' }));
    expect(screen.getByText('South Field')).toBeVisible();
    expect(screen.queryByText('North Field')).toBeNull();
  });

  it('uses the recorded planting over the plan in the same season', () => {
    farmState.viewingSeason = 2027;
    farmState.fields = [{ ...originalFields[0], plannedCrops: { 2027: 'Corn' } }];
    farmState.plantRecords = [{
      id: 'plant-1', fieldId: 'field-1', fieldName: 'North Field', crop: 'Wheat', seasonYear: 2027,
      plantDate: '2026-10-02', timestamp: 1, deleted_at: null,
    } as PlantRecord];

    render(<Index />);
    expect(screen.getByRole('button', { name: 'Wheat: 29 AC' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Corn: 29 AC' })).toBeNull();
  });

  it('keeps the main planting in the summary when a partial cover crop is planted later', () => {
    farmState.fields = [{ ...originalFields[0], acreage: 80 }];
    farmState.plantRecords = [
      { id: 'corn', fieldId: 'field-1', crop: 'Corn', plantDate: '2026-05-01', acreage: 80, seasonYear: 2026,
        timestamp: 1, deleted_at: null, cropStatus: 'Planted' } as PlantRecord,
      { id: 'rye', fieldId: 'field-1', crop: 'Rye', plantDate: '2026-10-01', acreage: 10, seasonYear: 2026,
        timestamp: 2, deleted_at: null, cropStatus: 'Cover Crop' } as PlantRecord,
    ];

    render(<Index />);
    expect(screen.getByRole('button', { name: 'Corn: 80 AC' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Rye:/ })).toBeNull();
  });

  it('clears the active crop filter when the last field for that crop is reassigned', () => {
    farmState.viewingSeason = 2027;
    const field = { ...originalFields[0], plannedCrops: { 2027: 'Corn' } };
    farmState.fields = [field];
    const { rerender } = render(<Index />);
    fireEvent.click(screen.getByRole('button', { name: 'Corn: 29 AC' }));

    farmState.fields = [{ ...field, plannedCrops: { 2027: 'Soybean' } }];
    rerender(<Index />);

    expect(screen.getByRole('button', { name: 'Soybean: 29 AC', pressed: false })).toBeVisible();
    expect(screen.getByText('North Field')).toBeVisible();
  });


  it.each([
    { cornAcres: 40, soyAcres: 40, sequence: 'First Crop' },
    { cornAcres: 80, soyAcres: 80, sequence: 'Second Crop' },
  ])('uses recorded crop acreages and counts an 80-acre field once ($sequence)', ({ cornAcres, soyAcres, sequence }) => {
    farmState.viewingSeason = 2027;
    farmState.fields = [{ ...originalFields[0], acreage: 80 }];
    farmState.plantRecords = [
      { id: 'corn', fieldId: 'field-1', crop: 'Corn', plantDate: '2027-05-01', acreage: cornAcres, seasonYear: 2027,
        timestamp: 1, deleted_at: null, cropStatus: 'Planted' } as PlantRecord,
      { id: 'soy', fieldId: 'field-1', crop: 'Soybean', plantDate: '2027-05-02', acreage: soyAcres, seasonYear: 2027,
        timestamp: 2, deleted_at: null, cropStatus: 'Planted', cropSequence: sequence } as PlantRecord,
    ];

    render(<Index />);
    expect(screen.getByText('80 Acres')).toBeVisible();
    const corn = screen.getByRole('button', { name: `Corn: ${cornAcres} AC` });
    const soy = screen.getByRole('button', { name: `Soybean: ${soyAcres} AC` });
    fireEvent.click(corn);
    expect(screen.getByText('North Field')).toBeVisible();
    fireEvent.click(corn);
    fireEvent.click(soy);
    expect(screen.getByText('North Field')).toBeVisible();
  });

});
