/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isNavTabActive } from '@/components/navConfig';

vi.mock('@/lib/native', () => ({
  native: { haptic: { light: vi.fn() } },
}));

const farm = vi.hoisted(() => ({ runsCattle: false }));
vi.mock('@/store/farmStore', () => ({ useFarm: () => farm }));

const side = vi.hoisted(() => ({ edge: null as null | 'left' | 'right' }));
vi.mock('@/hooks/useSideBarEdge', () => ({
  useSideBarEdge: () => side.edge,
}));

import BottomNav from '@/components/BottomNav';

const tabLabels = () => screen.getAllByRole('link').map((link) => link.textContent);

describe('isNavTabActive', () => {
  it('prefix-matches /cattle only', () => {
    expect(isNavTabActive('/cattle', '/cattle')).toBe(true);
    expect(isNavTabActive('/cattle/group-1', '/cattle')).toBe(true);
    expect(isNavTabActive('/cattlefoo', '/cattle')).toBe(false);
    expect(isNavTabActive('/activity', '/activity')).toBe(true);
    expect(isNavTabActive('/activity/past', '/activity')).toBe(false);
    expect(isNavTabActive('/', '/')).toBe(true);
    expect(isNavTabActive('/field/1', '/')).toBe(false);
  });
});

describe('BottomNav cattle tab', () => {
  beforeEach(() => {
    farm.runsCattle = false;
    side.edge = null;
  });

  it('hides Cattle when the farm does not run cattle', () => {
    render(<MemoryRouter><BottomNav /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Cattle' })).not.toBeInTheDocument();
    expect(tabLabels()).toEqual(['Fields', 'Storage', 'Activity', 'Reports', 'Settings']);
  });

  it('shows Cattle after Fields when the farm runs cattle', () => {
    farm.runsCattle = true;
    render(<MemoryRouter><BottomNav /></MemoryRouter>);
    expect(tabLabels()).toEqual(['Fields', 'Cattle', 'Storage', 'Activity', 'Reports', 'Settings']);
    expect(screen.getByRole('link', { name: 'Cattle' })).toHaveAttribute('href', '/cattle');

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const row = nav.firstElementChild as HTMLElement;
    expect(row).toHaveClass('flex', 'w-full', 'min-w-0');
    expect(row.className).not.toMatch(/overflow-x/);
    expect(screen.queryByRole('button', { name: /more/i })).not.toBeInTheDocument();

    for (const tab of screen.getAllByRole('link')) {
      expect(tab).toHaveClass('flex-1', 'min-w-0', 'h-16', 'min-h-16');
      const label = tab.querySelector('span');
      expect(label).toHaveClass('truncate', 'max-w-full', 'max-[359px]:text-[11px]');
    }

    expect(document.getElementById('coachmark-activity-tab')).toBe(screen.getByRole('link', { name: 'Activity' }));
    expect(document.getElementById('coachmark-reports-tab')).toBe(screen.getByRole('link', { name: 'Reports' }));
    expect(screen.getByRole('link', { name: 'Cattle' }).id).toBe('');
  });

  it.each(['/cattle', '/cattle/group-1'])('marks Cattle active on %s', (path) => {
    farm.runsCattle = true;
    render(
      <MemoryRouter initialEntries={[path]}>
        <BottomNav />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Cattle' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Fields' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Activity' })).not.toHaveAttribute('aria-current');
  });

  it('keeps other tabs on an exact path match', () => {
    farm.runsCattle = true;
    render(
      <MemoryRouter initialEntries={['/activity/past']}>
        <BottomNav />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Activity' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Cattle' })).not.toHaveAttribute('aria-current');
  });

  it('shows Cattle in the iPhone Duo side tab bar and marks the herd page active', () => {
    farm.runsCattle = true;
    side.edge = 'right';
    render(
      <MemoryRouter initialEntries={['/cattle/herd-9']}>
        <BottomNav />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(nav).toHaveAttribute('data-side-tab-bar', 'right');
    expect(tabLabels()).toEqual(['Fields', 'Cattle', 'Storage', 'Activity', 'Reports', 'Settings']);
    const cattle = screen.getByRole('link', { name: 'Cattle' });
    expect(cattle).toHaveAttribute('aria-current', 'page');
    expect(cattle).toHaveAttribute('href', '/cattle');
    expect(cattle).toHaveClass('h-12', 'w-12');
  });

  it('hides Cattle in the side tab bar when the farm does not run cattle', () => {
    side.edge = 'left';
    render(<MemoryRouter><BottomNav /></MemoryRouter>);
    expect(screen.getByRole('navigation', { name: 'Primary' })).toHaveAttribute('data-side-tab-bar', 'left');
    expect(screen.queryByRole('link', { name: 'Cattle' })).not.toBeInTheDocument();
    expect(tabLabels()).toEqual(['Fields', 'Storage', 'Activity', 'Reports', 'Settings']);
  });
});
