/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/SeasonSelect', () => ({ default: () => <div>Season</div> }));
vi.mock('@/context/AskAcreLedgerContext', () => ({ useAskAcreLedger: () => ({ openAsk: vi.fn() }) }));
vi.mock('@/context/QuickAddContext', () => ({ useQuickAdd: () => ({ openQuickAdd: vi.fn() }) }));
vi.mock('@/lib/native', () => ({ native: { haptic: { light: vi.fn() } } }));

const farmState = vi.hoisted(() => ({ farm_id: 'd4124658-d3dc-41e8-9792-b3327954c5c5', runsCattle: false }));
vi.mock('@/store/farmStore', () => ({ useFarm: () => farmState }));

import Sidebar from '../Sidebar';

const packageVersion = JSON.parse(
  readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'),
).version as string;

describe('Sidebar version', () => {
  it('displays the package.json version from the build-time constant', () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    );
    expect(__APP_VERSION__).toBe(packageVersion);
    expect(screen.getByText(`v${packageVersion}`)).toBeInTheDocument();
  });
});

describe('Cattle tab', () => {
  beforeEach(() => {
    farmState.runsCattle = false;
  });

  it('hides Cattle when the farm does not run cattle', () => {
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Cattle' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Fields',
      'Storage',
      'Activity',
      'Reports',
      'Settings',
    ]);
  });

  it('shows Cattle after Fields when the farm runs cattle', () => {
    farmState.runsCattle = true;
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Fields',
      'Cattle',
      'Storage',
      'Activity',
      'Reports',
      'Settings',
    ]);
    expect(screen.getByRole('link', { name: 'Cattle' })).toHaveAttribute('href', '/cattle');
    expect(screen.getByRole('link', { name: 'Activity' })).toHaveAttribute('data-coachmark', 'coachmark-activity-tab');
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute('data-coachmark', 'coachmark-reports-tab');
    expect(screen.getByRole('link', { name: 'Cattle' })).not.toHaveAttribute('data-coachmark');
  });

  it.each(['/cattle', '/cattle/group-1'])('marks Cattle active on %s', (path) => {
    farmState.runsCattle = true;
    render(<MemoryRouter initialEntries={[path]}><Sidebar /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Cattle' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Fields' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Activity' })).not.toHaveAttribute('aria-current');
  });

  it('keeps other tabs on an exact path match', () => {
    farmState.runsCattle = true;
    render(<MemoryRouter initialEntries={['/activity']}><Sidebar /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Cattle' })).not.toHaveAttribute('aria-current');
  });
});

describe('Ask the book farm access', () => {
  it.each([
    ['d4124658-d3dc-41e8-9792-b3327954c5c5', false],
    ['28e107ba-3384-4b6e-9917-8a694803cb82', true],
    ['cc3280e8-8fe3-49a8-9020-7132a7e8241c', false],
  ])('checks entry visibility for %s', (farmId, enabled) => {
    farmState.farm_id = farmId;
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Ask the book' }) !== null).toBe(enabled);
  });
});
