import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CalendarYearReport from '../CalendarYearReport';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/fetchAllPages', () => ({ fetchAllPages: async () => ({ rows: [], error: null }) }));
vi.mock('@/store/farmStore', () => ({ useFarm: () => ({
  farm_id: 'farm', viewingSeason: 2028, fields: [], runsCattle: true, cattleGroups: [], cattleEvents: [], cattleMoves: [],
  cattleTreatments: [{ id: 't', treatedOn: '2025-12-31', product: 'Treatment sample', headTreated: 2 }],
  equipment: [], maintenanceLogs: [{ id: 'l', performedOn: '2026-01-01', kind: 'Oil change' }],
}) }));

it('separates December and January regardless of the selected crop season', async () => {
  render(<QueryClientProvider client={new QueryClient()}><CalendarYearReport /></QueryClientProvider>);
  const picker = screen.getByLabelText('Calendar year');
  fireEvent.change(picker, { target: { value: '2025' } });
  expect(await screen.findByText(/Treatment sample/)).toBeVisible();
  expect(screen.queryByText('Oil change')).toBeNull();
  fireEvent.change(picker, { target: { value: '2026' } });
  expect(await screen.findByText('Oil change')).toBeVisible();
  expect(screen.queryByText(/Treatment sample/)).toBeNull();
});
