/**
 * @vitest-environment jsdom
 */
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ENTITLEMENT_COPY } from '@/copy/entitlements';

const navigate = vi.fn();
const fetchCurrentWeather = vi.fn();
const fetchComprehensiveRainfall = vi.fn();
const getFreeSlotFieldIds = vi.fn();
const fetchRainfallFromDaily = vi.fn();

const zipState = vi.hoisted(() => ({
  saved: '64093',
  native: false,
  saveZip: vi.fn(),
  resolveCoords: vi.fn(),
  cached: null as { lat: number; lon: number; ts: number } | null,
}));
vi.mock('@/lib/native', () => ({ isNativePlatform: () => zipState.native }));

const farmState = vi.hoisted(() => ({
  initialFetchComplete: true,
  farm_id: 'farm-1' as string | null,
  fields: [{ id: 'f1', lat: 39.1234, lng: -93.5678 }] as { id: string; lat: number | null; lng: number | null }[],
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

vi.mock('@/store/farmStore', () => ({
  useFarm: () => ({
    session: { user: { id: 'user-1' } },
    fields: farmState.fields,
    initialFetchComplete: farmState.initialFetchComplete,
    farm_id: farmState.farm_id,
  }),
}));

vi.mock('@/lib/weatherHelpers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/weatherHelpers')>('@/lib/weatherHelpers');
  return {
    ...actual,
    loadZip: () => zipState.saved,
    saveZip: zipState.saveZip,
    loadCachedWeatherCoords: () => zipState.cached,
    resolveCoords: zipState.resolveCoords,
  };
});

vi.mock('@/services/WeatherService', () => ({
  WeatherService: {
    fetchCurrentWeather: (...args: unknown[]) => fetchCurrentWeather(...args),
  },
}));

vi.mock('@/services/RainService', () => ({
  RainService: {
    fetchComprehensiveRainfall: (...args: unknown[]) => fetchComprehensiveRainfall(...args),
  },
}));

vi.mock('@/services/RainfallDailyService', () => ({
  RainfallDailyService: {
    getFreeSlotFieldIds: (...args: unknown[]) => getFreeSlotFieldIds(...args),
    fetchRainfallFromDaily: (...args: unknown[]) => fetchRainfallFromDaily(...args),
  },
}));

const entState = vi.hoisted(() => ({ entitlement: null as null | { enforced: boolean; plan: string } }));
vi.mock('@/hooks/useEntitlement', () => ({
  useEntitlement: () => ({ entitlement: entState.entitlement, loading: false }),
}));

import WeatherBar from '../WeatherWidget';

const dailyRain = {
  '24h': 0.55,
  '72h': 1.2,
  '168h': 2.4,
  '7d': 2.4,
  sincePlanting: 0,
  sinceLastSpray: 0,
  periodEndUtc: '2026-07-15T15:00:00.000Z',
};

function fieldWeather(precip24h = 0.33, precip72h = 0.4) {
  return {
    wind: 8,
    temp: 72,
    humidity: 55,
    windDirection: 'S',
    locationName: 'Warrensburg',
    isError: false,
    latitude: 39.1234,
    longitude: -93.5678,
    precip24h,
    precip72h,
  };
}

describe('WeatherBar', () => {
  beforeEach(() => {
    entState.entitlement = null;
    zipState.saved = '64093';
    zipState.native = false;
    zipState.cached = null;
    zipState.saveZip.mockReset();
    zipState.resolveCoords.mockResolvedValue({ lat: 0, lng: 0, locationString: '' });
    farmState.initialFetchComplete = true;
    farmState.farm_id = 'farm-1';
    navigate.mockReset();
    fetchCurrentWeather.mockReset();
    fetchComprehensiveRainfall.mockReset();
    fetchComprehensiveRainfall.mockResolvedValue({ '24h': 0, '72h': 0, '168h': 0, '7d': 0, sincePlanting: 0, sinceLastSpray: 0, periodEndUtc: '2026-09-02T00:00:00Z' });
    getFreeSlotFieldIds.mockReset();
    fetchRainfallFromDaily.mockReset();
    getFreeSlotFieldIds.mockResolvedValue([]);
    fetchRainfallFromDaily.mockResolvedValue(dailyRain);
    farmState.fields = [{ id: 'f1', lat: 39.1234, lng: -93.5678 }];
  });

  it('shows a muted retry state instead of Offline when weather fails', async () => {
    fetchCurrentWeather.mockResolvedValue({
      wind: 0,
      temp: 0,
      humidity: 0,
      windDirection: '—',
      locationName: 'Unknown',
      isError: true,
    });

    render(<WeatherBar />);

    expect(await screen.findByText(/No weather\. Tap to retry\./i)).toBeTruthy();
    expect(screen.queryByText(/Offline/i)).toBeNull();

    const callsBeforeRetry = fetchCurrentWeather.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Weather unavailable, tap to retry/i }));

    await waitFor(() => expect(fetchCurrentWeather.mock.calls.length).toBeGreaterThan(callsBeforeRetry));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not activate the weather card when Space is typed in the location input', async () => {
    fetchCurrentWeather.mockResolvedValue({
      wind: 4,
      temp: 72,
      humidity: 55,
      windDirection: 'S',
      locationName: 'Warrensburg',
      isError: false,
    });

    render(<WeatherBar />);
    await screen.findByText('72°F');

    const callsBeforeSpace = fetchCurrentWeather.mock.calls.length;
    const locationInput = screen.getByLabelText(/Zip code or coordinates/i);
    fireEvent.keyDown(locationInput, { key: ' ' });

    expect(navigate).not.toHaveBeenCalled();
    expect(fetchCurrentWeather).toHaveBeenCalledTimes(callsBeforeSpace);
  });

  it('keeps weather precipitation when the location is not a farm field', async () => {
    farmState.fields = [];
    fetchCurrentWeather.mockResolvedValue({
      wind: 8,
      temp: 72,
      humidity: 55,
      windDirection: 'S',
      locationName: 'Warrensburg',
      isError: false,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.33,
      precip72h: 0.4,
    });

    const { rerender } = render(<WeatherBar />);
    await screen.findByText(/72\u00b0F/);
    expect(await screen.findByText('0.33"')).toBeTruthy();
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();

    farmState.fields = [{ id: 'f1', lat: 39.1234, lng: -93.5678 }];
    rerender(<WeatherBar />);

    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(screen.getByText('0.33"')).toBeTruthy();
  });

  it('requests rainfall for the field that matches the location', async () => {
    farmState.fields = [{ id: 'f1', lat: 39.1234, lng: -93.5678 }];
    fetchCurrentWeather.mockResolvedValue({
      wind: 8,
      temp: 72,
      humidity: 55,
      windDirection: 'S',
      locationName: 'Warrensburg',
      isError: false,
      latitude: 39.1234,
      longitude: -93.5678,
      precip24h: 0.1,
      precip72h: 0.2,
    });
    fetchComprehensiveRainfall.mockResolvedValue({
      '24h': 0.42,
      '72h': 1.1,
      '168h': 1.1,
      '7d': 1.1,
      sincePlanting: 0,
      sinceLastSpray: 0,
      periodEndUtc: '2026-09-02T00:00:00Z',
    });

    render(<WeatherBar />);

    expect(await screen.findByText('0.42"')).toBeTruthy();
    expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'f1',
      lat: 39.1234,
      lng: -93.5678,
    }));
    expect(getFreeSlotFieldIds).not.toHaveBeenCalled();
    expect(fetchRainfallFromDaily).not.toHaveBeenCalled();
  });

  function expectCalmRainNotice() {
    const notice = screen.getByTestId('rainfall-pro-notice');
    expect(notice).toHaveTextContent(ENTITLEMENT_COPY.rainfallLocked);
    expect(notice.className).toContain('bg-primary/5');
    expect(notice.className).not.toContain('destructive');
    expect(screen.queryByText('Rain 24h')).toBeNull();
    expect(screen.queryByText('0.33"')).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    expect(document.querySelector('#coachmark-weather [role="alert"]')).toBeNull();
  }

  it.each([
    ['P0402', { code: 'P0402', message: 'premium_required:rainfall', status: 500 }],
    ['PT402', { code: 'PT402', message: 'premium_required:rainfall', status: 402 }],
    ['a bare HTTP 402', { message: 'Payment Required', status: 402 }],
  ])('shows the calm Pro notice when a free farm field is not a rainfall slot (%s)', async (_label, refusal) => {
    entState.entitlement = { enforced: true, plan: 'free' };
    let releaseSlots: (ids: string[]) => void = () => {};
    const slots = new Promise<string[]>((resolve) => { releaseSlots = resolve; });
    getFreeSlotFieldIds.mockReturnValue(slots);
    fetchRainfallFromDaily.mockRejectedValue(refusal);
    fetchCurrentWeather.mockResolvedValue(fieldWeather());
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<WeatherBar />);

    expect(await screen.findByText('72°F')).toBeTruthy();
    await waitFor(() => expect(getFreeSlotFieldIds).toHaveBeenCalledWith('farm-1'));
    releaseSlots(['other-field']);
    await act(async () => { await slots; });
    await waitFor(() => expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'f1' }));

    expect(await screen.findByTestId('rainfall-pro-notice')).toBeTruthy();
    expectCalmRainNotice();
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open weather' })).toBeTruthy();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows the calm Pro notice when a listed field is still refused with P0402', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['f1']);
    fetchRainfallFromDaily.mockRejectedValue({ code: 'P0402', message: 'premium_required:rainfall' });
    fetchCurrentWeather.mockResolvedValue(fieldWeather());
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<WeatherBar />);

    expect(await screen.findByTestId('rainfall-pro-notice')).toBeTruthy();
    expectCalmRainNotice();
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'f1' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('keeps weather precipitation when daily rainfall fails for a reason other than Pro', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['f1']);
    fetchRainfallFromDaily.mockRejectedValue(Object.assign(new Error('Radar is unavailable.'), { status: 500, code: 'XX000' }));
    fetchCurrentWeather.mockResolvedValue(fieldWeather());
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<WeatherBar />);

    expect(await screen.findByText('0.33"')).toBeTruthy();
    expect(screen.queryByTestId('rainfall-pro-notice')).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows daily rainfall totals when the slot list omits a slot field (cleared coordinates)', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['other-field']);
    fetchCurrentWeather.mockResolvedValue(fieldWeather(0.1, 0.2));

    render(<WeatherBar />);

    expect(await screen.findByText('0.55"')).toBeTruthy();
    expect(getFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'f1' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
  });

  it('shows daily rainfall totals for a free farm slot field', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['f1']);
    fetchCurrentWeather.mockResolvedValue(fieldWeather(0.1, 0.2));

    render(<WeatherBar />);

    expect(await screen.findByText('0.55"')).toBeTruthy();
    expect(getFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'f1' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
  });

  it('still reads daily rainfall when the slot lookup fails', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockRejectedValue(new Error('slots down'));
    fetchCurrentWeather.mockResolvedValue(fieldWeather(0.1, 0.2));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<WeatherBar />);

    expect(await screen.findByText('0.55"')).toBeTruthy();
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'f1' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it.each([
    ['paid', { enforced: true, plan: 'paid' }],
    ['complimentary', { enforced: true, plan: 'complimentary' }],
    ['free while not enforced', { enforced: false, plan: 'free' }],
  ])('uses the live rain path for a %s farm and does not look up slots', async (_label, entitlement) => {
    entState.entitlement = entitlement;
    fetchCurrentWeather.mockResolvedValue(fieldWeather(0.1, 0.2));
    fetchComprehensiveRainfall.mockResolvedValue({
      '24h': 0.42, '72h': 1.1, '168h': 1.1, '7d': 1.1, sincePlanting: 0, sinceLastSpray: 0, periodEndUtc: '2026-09-02T00:00:00Z',
    });

    render(<WeatherBar />);

    expect(await screen.findByText('0.42"')).toBeTruthy();
    expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'f1' }));
    expect(getFreeSlotFieldIds).not.toHaveBeenCalled();
    expect(fetchRainfallFromDaily).not.toHaveBeenCalled();
  });

  it('reloads once when the plan resolves as free after a live-path load', async () => {
    fetchCurrentWeather.mockResolvedValue({
      wind: 4, temp: 72, humidity: 55, windDirection: 'S', locationName: 'Warrensburg', isError: false,
      latitude: 40.7128, longitude: -74.006, precip24h: 0, precip72h: 0,
    });

    const { rerender } = render(<WeatherBar />);
    await screen.findByText(/72\u00b0F/);
    const callsBefore = fetchCurrentWeather.mock.calls.length;

    entState.entitlement = { enforced: true, plan: 'free' };
    rerender(<WeatherBar />);

    await waitFor(() => expect(fetchCurrentWeather.mock.calls.length).toBe(callsBefore + 1));
    rerender(<WeatherBar />);
    expect(fetchCurrentWeather.mock.calls.length).toBe(callsBefore + 1);
  });

  it('does not commit aborted radar rain as 0.00 success', async () => {
    farmState.fields = [{ id: 'f1', lat: 40.7128, lng: -74.006 }];
    fetchCurrentWeather.mockResolvedValue({
      wind: 8,
      temp: 72,
      humidity: 55,
      windDirection: 'S',
      locationName: 'Warrensburg',
      isError: false,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.25,
      precip72h: 0.4,
    });
    const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
    fetchComprehensiveRainfall.mockRejectedValue(abortErr);

    render(<WeatherBar />);
    await screen.findByText(/72\u00b0F/);
    expect(await screen.findByText('0.25"')).toBeTruthy();
    expect(screen.queryByText('0.00"')).toBeNull();
    expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'f1' }));
  });
});

describe('WeatherBar without a location', () => {
  beforeEach(() => {
    entState.entitlement = null;
    farmState.farm_id = 'farm-1';
    zipState.saved = '';
    zipState.cached = null;
    farmState.fields = [];
    farmState.initialFetchComplete = true;
    zipState.native = true;
    zipState.saveZip.mockClear();
    navigate.mockClear();
    fetchCurrentWeather.mockReset();
    fetchCurrentWeather.mockResolvedValue({ temp: 72, wind: 4, humidity: 55, windDirection: 'S', locationName: 'Field', isError: false });
    zipState.resolveCoords.mockReset();
    zipState.resolveCoords.mockResolvedValue({ lat: 0, lng: 0, locationString: '' });
  });
  it('shows a set-zip prompt on native without fetching or navigating', async () => {
    render(<WeatherBar />);
    const prompt = await screen.findByRole('heading', { name: 'Set your zip code to see weather' });
    fireEvent.click(prompt);
    expect(screen.getByLabelText('Zip code or coordinates')).toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(screen.queryByText('No location')).toBeNull();
    expect(screen.queryByText('No Location')).toBeNull();
    expect(fetchCurrentWeather).not.toHaveBeenCalled();
    expect(zipState.resolveCoords).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Open weather' })).toBeNull();
  });
  it('shows a set-zip prompt when web resolution returns empty', async () => {
    zipState.native = false;
    render(<WeatherBar />);
    expect(await screen.findByRole('heading', { name: 'Set your zip code to see weather' })).toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(fetchCurrentWeather).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
  it('shows a set-zip prompt when location resolution rejects and nothing is saved', async () => {
    zipState.native = false;
    zipState.resolveCoords.mockRejectedValue(new Error('denied'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<WeatherBar />);

    expect(await screen.findByRole('heading', { name: 'Set your zip code to see weather' })).toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(fetchCurrentWeather).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
  it('waits for field hydration', () => {
    farmState.initialFetchComplete = false;
    render(<WeatherBar />);
    expect(screen.getByText(/Loading/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText('No Location')).toBeNull();
    expect(zipState.resolveCoords).not.toHaveBeenCalled();
  });
  it('loads weather for a saved zip', async () => {
    zipState.saved = '64093';
    zipState.native = false;
    fetchCurrentWeather.mockResolvedValue({
      wind: 4,
      temp: 68,
      humidity: 40,
      windDirection: 'N',
      locationName: "Lee's Summit",
      isError: false,
    });

    render(<WeatherBar />);

    expect(await screen.findByText('68°F')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(fetchCurrentWeather).toHaveBeenCalledWith('64093', expect.any(AbortSignal));
  });
  it('loads weather from field coordinates when no zip is saved', async () => {
    zipState.native = false;
    farmState.fields = [{ id: 'f1', lat: 39.1234, lng: -93.5678 }];
    fetchCurrentWeather.mockResolvedValue({
      wind: 3,
      temp: 70,
      humidity: 50,
      windDirection: 'E',
      locationName: 'Field',
      isError: false,
    });

    render(<WeatherBar />);

    expect(await screen.findByText('70°F')).toBeTruthy();
    expect(fetchCurrentWeather).toHaveBeenCalledWith('39.1234,-93.5678', expect.any(AbortSignal));
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(zipState.resolveCoords).not.toHaveBeenCalled();
  });
  it('loads weather from cached coordinates when no zip or field is saved', async () => {
    zipState.native = false;
    zipState.cached = { lat: 38.5, lon: -90.25, ts: Date.now() };
    fetchCurrentWeather.mockResolvedValue({
      wind: 6,
      temp: 71,
      humidity: 48,
      windDirection: 'W',
      locationName: 'Cached',
      isError: false,
    });

    render(<WeatherBar />);

    expect(await screen.findByText('71°F')).toBeTruthy();
    expect(fetchCurrentWeather).toHaveBeenCalledWith('38.5,-90.25', expect.any(AbortSignal));
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText(/Loading/)).toBeNull();
  });
  it('saves a submitted ZIP and loads the normal card', async () => {
    render(<WeatherBar />);
    fireEvent.change(await screen.findByLabelText('Zip code or coordinates'), { target: { value: '72301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(zipState.saveZip).toHaveBeenCalledWith('72301', 'user-1');
    await waitFor(() => expect(fetchCurrentWeather).toHaveBeenCalledWith('72301', expect.any(AbortSignal)));
    expect(screen.getByRole('button', { name: 'Open weather' })).toBeInTheDocument();
  });
  it('shows invalid input without fetching', async () => {
    render(<WeatherBar />);
    fireEvent.change(await screen.findByLabelText('Zip code or coordinates'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByText('Enter a valid 5/9-digit zip or lat,lng')).toBeInTheDocument();
    expect(fetchCurrentWeather).not.toHaveBeenCalled();
  });
});
