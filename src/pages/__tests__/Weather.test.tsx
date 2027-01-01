/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ENTITLEMENT_COPY } from '@/copy/entitlements';

const fetchExtendedWeather = vi.hoisted(() => vi.fn());
const fetchComprehensiveRainfall = vi.hoisted(() => vi.fn());
const getFreeSlotFieldIds = vi.hoisted(() => vi.fn());
const fetchRainfallFromDaily = vi.hoisted(() => vi.fn());
const getCurrentPosition = vi.hoisted(() => vi.fn());

const farmState = vi.hoisted(() => ({
  fields: [] as { id: string; lat: number | null; lng: number | null }[],
  initialFetchComplete: true,
  farm_id: 'farm-1' as string | null,
  session: null as { user: { id: string } } | null,
}));

const entState = vi.hoisted(() => ({
  entitlement: null as null | { enforced: boolean; plan: string },
}));

const weatherHelpersMock = vi.hoisted(() => ({
  loadZip: vi.fn<(userId?: string) => string>(() => ''),
  loadCachedWeatherCoords: vi.fn((): { lat: number; lon: number; ts: number } | null => null),
  resolveCoords: vi.fn<(
    fields: { lat: number | null; lng: number | null }[],
    savedZip: string,
    options?: { forceRefresh?: boolean; passive?: boolean },
  ) => Promise<{ lat: number; lng: number; locationString: string }>>(
    async () => ({ lat: 0, lng: 0, locationString: '' }),
  ),
}));

const nativeState = vi.hoisted(() => ({ isNative: false }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

vi.mock('@/store/farmStore', () => ({
  useFarm: () => ({
    session: farmState.session,
    fields: farmState.fields,
    initialFetchComplete: farmState.initialFetchComplete,
    farm_id: farmState.farm_id,
  }),
}));

vi.mock('@/hooks/useEntitlement', () => ({
  useEntitlement: () => ({ entitlement: entState.entitlement, loading: false, cachedEntitlement: null, failed: false }),
}));

vi.mock('@/lib/native', () => ({
  isNativePlatform: () => nativeState.isNative,
  native: { geolocation: { getCurrentPosition } },
}));

vi.mock('@/lib/weatherHelpers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/weatherHelpers')>('@/lib/weatherHelpers');
  return {
    ...actual,
    loadZip: (userId?: string) => weatherHelpersMock.loadZip(userId),
    loadCachedWeatherCoords: () => weatherHelpersMock.loadCachedWeatherCoords(),
    resolveCoords: (...args: Parameters<typeof actual.resolveCoords>) => weatherHelpersMock.resolveCoords(...args),
  };
});

vi.mock('@/services/WeatherService', () => ({
  WeatherService: { fetchExtendedWeather },
}));

vi.mock('@/services/RainService', () => ({
  RainService: { fetchComprehensiveRainfall },
}));

vi.mock('@/services/RainfallDailyService', () => ({
  RainfallDailyService: {
    getFreeSlotFieldIds: (...args: unknown[]) => getFreeSlotFieldIds(...args),
    fetchRainfallFromDaily: (...args: unknown[]) => fetchRainfallFromDaily(...args),
  },
}));

vi.mock('@/components/weather/ForecastGrid', () => ({ default: () => null }));
vi.mock('@/components/weather/RadarEmbed', () => ({ default: () => null }));
vi.mock('@/components/weather/SprayDecisionMatrix', () => ({ SprayDecisionMatrix: () => null }));
vi.mock('@/components/SyncStatusIndicator', () => ({ default: () => null }));

import Weather, { CurrentConditionsCard } from '../Weather';
import type { ExtendedWeatherData } from '@/types/weather';

const loadedWeather: ExtendedWeatherData = {
  temp: 68,
  feelsLike: 68,
  humidity: 40,
  wind: 4,
  gusts: 6,
  windDirection: 'N',
  dewPoint: 45,
  precipProb: 10,
  precip24h: 0,
  precip72h: 0,
  precip168h: 0,
  isRainingNow: false,
  locationName: "Lee's Summit",
  cloudCover: 10,
  conditions: 'Clear',
  icon: 'clear-day',
  sunrise: '6:30 AM',
  sunset: '7:30 PM',
  isError: false,
  forecastDays: [],
};

function resolvedLocation(
  fields: { lat: number | null; lng: number | null }[],
  savedZip: string,
): { lat: number; lng: number; locationString: string } {
  const trimmed = savedZip.trim();
  const match = trimmed.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
  if (match) {
    return { lat: parseFloat(match[1]), lng: parseFloat(match[2]), locationString: trimmed };
  }
  if (trimmed) return { lat: 0, lng: 0, locationString: trimmed };
  const field = fields.find(f => f.lat != null && f.lng != null);
  if (field && field.lat != null && field.lng != null) {
    const lat = Math.round(field.lat * 10000) / 10000;
    const lng = Math.round(field.lng * 10000) / 10000;
    return { lat, lng, locationString: `${lat},${lng}` };
  }
  const cached = weatherHelpersMock.loadCachedWeatherCoords();
  if (cached) return { lat: cached.lat, lng: cached.lon, locationString: `${cached.lat},${cached.lon}` };
  return { lat: 0, lng: 0, locationString: '' };
}

const DASH = '—';

const errorWeather: ExtendedWeatherData = {
  temp: 0,
  feelsLike: 0,
  humidity: 40,
  wind: 0,
  gusts: 0,
  windDirection: DASH,
  dewPoint: 32,
  precipProb: 10,
  precip24h: 0,
  precip72h: 0,
  precip168h: 0,
  isRainingNow: false,
  locationName: 'Unknown',
  cloudCover: 0,
  conditions: '',
  icon: 'clear-day',
  sunrise: '',
  sunset: '',
  isError: true,
  forecastDays: [],
};

function statText(container: HTMLElement, stat: 'wind' | 'gust'): string {
  return container.querySelector(`[data-stat="${stat}"]`)?.textContent ?? '';
}

describe('CurrentConditionsCard', () => {
  it('shows wind and gust placeholders instead of 0 when isError', () => {
    const { container } = render(<CurrentConditionsCard weather={errorWeather} />);

    const windText = statText(container, 'wind');
    const gustText = statText(container, 'gust');

    expect(windText).toContain(DASH);
    expect(windText).not.toMatch(/0/);
    expect(gustText).toContain(DASH);
    expect(gustText).not.toMatch(/0/);
  });
  it('labels calendar fallback and displays unavailable totals without inventing zero', () => {
    const { rerender } = render(<CurrentConditionsCard weather={{ ...errorWeather, isError: false, rainfallBasis: 'calendar', precip24h: 0.4, precip72h: null, precip168h: null }} />);
    expect(screen.getByText('Yesterday').parentElement?.textContent).toContain('0.4');
    expect(screen.getByText('Last 3 days').parentElement?.textContent).toContain(DASH);
    expect(screen.queryByText('24h')).toBeNull();
    rerender(<CurrentConditionsCard weather={{ ...errorWeather, isError: false, rainfallBasis: 'rolling' }} />);
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0');
    expect(screen.queryByText('Yesterday')).toBeNull();
  });
});

describe('Weather page location fallback', () => {
  beforeEach(() => {
    fetchExtendedWeather.mockReset();
    fetchExtendedWeather.mockResolvedValue(loadedWeather);
    fetchComprehensiveRainfall.mockReset();
    fetchComprehensiveRainfall.mockResolvedValue({
      '24h': 0, '72h': 0, '168h': 0, '7d': 0, sincePlanting: 0, sinceLastSpray: 0, periodEndUtc: '2026-09-02T00:00:00Z',
    });
    getFreeSlotFieldIds.mockReset();
    fetchRainfallFromDaily.mockReset();
    getFreeSlotFieldIds.mockResolvedValue([]);
    fetchRainfallFromDaily.mockResolvedValue({
      '24h': 0.55, '72h': 1.2, '168h': 2.4, '7d': 2.4, sincePlanting: 0, sinceLastSpray: 0, periodEndUtc: '2026-07-15T15:00:00.000Z',
    });
    getCurrentPosition.mockReset();
    farmState.fields = [];
    farmState.initialFetchComplete = true;
    farmState.farm_id = 'farm-1';
    farmState.session = null;
    entState.entitlement = null;
    nativeState.isNative = false;
    weatherHelpersMock.loadZip.mockReset();
    weatherHelpersMock.loadZip.mockReturnValue('');
    weatherHelpersMock.loadCachedWeatherCoords.mockReset();
    weatherHelpersMock.loadCachedWeatherCoords.mockReturnValue(null);
    weatherHelpersMock.resolveCoords.mockReset();
    weatherHelpersMock.resolveCoords.mockImplementation(async (fields, saved) => resolvedLocation(fields, saved));
  });

  it('shows a set-zip prompt when location is denied and nothing is saved', async () => {
    weatherHelpersMock.resolveCoords.mockResolvedValue({ lat: 0, lng: 0, locationString: '' });

    render(<Weather />);

    expect(await screen.findByRole('heading', { name: 'Set your zip code to see weather' })).toBeTruthy();
    expect(screen.queryByText('Locating…')).toBeNull();
    expect(screen.queryByText('No location')).toBeNull();
    expect(screen.queryByText('No Location')).toBeNull();
    expect(screen.getByText('Enter a zip code in the search field above to see weather.')).toBeTruthy();
    expect(screen.getByLabelText(/Zip code or coordinates/i)).toBeTruthy();
    expect(fetchExtendedWeather).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('shows a set-zip prompt when location resolution rejects and nothing is saved', async () => {
    weatherHelpersMock.resolveCoords.mockRejectedValue(new Error('denied'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Weather />);

    expect(await screen.findByRole('heading', { name: 'Set your zip code to see weather' })).toBeTruthy();
    expect(screen.queryByText('No location')).toBeNull();
    expect(screen.queryByText('No Location')).toBeNull();
    expect(screen.getByText('Enter a zip code in the search field above to see weather.')).toBeTruthy();
    expect(fetchExtendedWeather).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows a set-zip prompt on native when nothing is saved after fields hydrate', async () => {
    nativeState.isNative = true;

    render(<Weather />);

    expect(await screen.findByRole('heading', { name: 'Set your zip code to see weather' })).toBeTruthy();
    expect(screen.queryByText('Locating…')).toBeNull();
    expect(screen.queryByText('No location')).toBeNull();
    expect(screen.queryByText('No Location')).toBeNull();
    expect(weatherHelpersMock.resolveCoords).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(fetchExtendedWeather).not.toHaveBeenCalled();
  });

  it('keeps loading until fields hydrate before asking for a zip', () => {
    farmState.initialFetchComplete = false;

    render(<Weather />);

    expect(screen.getByText('Locating…')).toBeTruthy();
    expect(screen.getByText('Loading weather data…')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(weatherHelpersMock.resolveCoords).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('loads weather for a saved zip', async () => {
    weatherHelpersMock.loadZip.mockReturnValue('64093');

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText('Set your zip code to see weather')).toBeNull();
    expect(screen.queryByText('Locating…')).toBeNull();
    expect(fetchExtendedWeather).toHaveBeenCalledWith('64093', expect.any(AbortSignal));
    // The search box stays closed once weather is showing; the header button opens it.
    expect(screen.queryByLabelText(/Zip code or coordinates/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change location' }));
    expect(screen.getByLabelText(/Zip code or coordinates/i)).toHaveValue('64093');
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('loads weather from field coordinates when no zip is saved', async () => {
    farmState.fields = [{ id: 'f1', lat: 39.1234, lng: -93.5678 }];

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(fetchExtendedWeather).toHaveBeenCalledWith('39.1234,-93.5678', expect.any(AbortSignal));
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText('Set your zip code to see weather')).toBeNull();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('loads weather from cached coordinates when no zip or field is saved', async () => {
    weatherHelpersMock.loadCachedWeatherCoords.mockReturnValue({ lat: 38.5, lon: -90.25, ts: Date.now() });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(fetchExtendedWeather).toHaveBeenCalledWith('38.5,-90.25', expect.any(AbortSignal));
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText('Set your zip code to see weather')).toBeNull();
    expect(screen.queryByText('Locating…')).toBeNull();
  });

  it('loads a cached fix before fields hydrate without asking for a zip', async () => {
    farmState.initialFetchComplete = false;
    weatherHelpersMock.loadCachedWeatherCoords.mockReturnValue({ lat: 38.5, lon: -90.25, ts: Date.now() });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(fetchExtendedWeather).toHaveBeenCalledWith('38.5,-90.25', expect.any(AbortSignal));
    expect(screen.queryByRole('heading', { name: 'Set your zip code to see weather' })).toBeNull();
    expect(screen.queryByText('Set your zip code to see weather')).toBeNull();
    expect(weatherHelpersMock.resolveCoords).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('skips the Rain API when the location is not a farm field and keeps weather precipitation', async () => {
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'f1', lat: 39.1, lng: -93.5 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.33,
      precip72h: 0.5,
      precip168h: 0.8,
    });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.33');
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
  });

  it('requests high-res rainfall with the matching field id', async () => {
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.1,
      precip72h: 0.2,
      precip168h: 0.3,
    });
    fetchComprehensiveRainfall.mockResolvedValue({
      '24h': 0.42,
      '72h': 1.1,
      '168h': 2.2,
      '7d': 2.2,
      sincePlanting: 0,
      sinceLastSpray: 0,
      periodEndUtc: '2026-09-02T00:00:00Z',
    });

    render(<Weather />);

    await waitFor(() => expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'field-9',
      lat: 40.7128,
      lng: -74.006,
    })));
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.42');
    expect(getFreeSlotFieldIds).not.toHaveBeenCalled();
    expect(fetchRainfallFromDaily).not.toHaveBeenCalled();
  });

  function rainfallBlock(): HTMLElement {
    const heading = screen.getByRole('heading', { name: 'Rainfall' });
    const block = heading.parentElement?.parentElement;
    if (!(block instanceof HTMLElement)) throw new Error('rainfall block missing');
    return block;
  }

  function expectCalmRainNotice() {
    const block = rainfallBlock();
    const notice = within(block).getByTestId('rainfall-pro-notice');
    expect(notice).toHaveTextContent(ENTITLEMENT_COPY.rainfallLocked);
    expect(notice.className).toContain('bg-primary/5');
    expect(notice.className).not.toContain('destructive');
    expect(within(block).queryByText('24h')).toBeNull();
    expect(within(block).queryByText('—')).toBeNull();
    expect(block.querySelector('.text-destructive')).toBeNull();
    expect(block.querySelector('[role="alert"]')).toBeNull();
  }

  it.each([
    ['P0402', { code: 'P0402', message: 'premium_required:rainfall', status: 500 }],
    ['PT402', { code: 'PT402', message: 'premium_required:rainfall', status: 402 }],
    ['a bare HTTP 402', { message: 'Payment Required', status: 402 }],
  ])('shows the calm Pro notice when a free farm field is not a rainfall slot (%s)', async (_label, refusal) => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['other-field']);
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.33,
      precip72h: 0.5,
      precip168h: 0.8,
    });
    fetchRainfallFromDaily.mockRejectedValue(refusal);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(await screen.findByTestId('rainfall-pro-notice')).toBeTruthy();
    expectCalmRainNotice();
    expect(screen.queryByText('0.33"')).toBeNull();
    expect(getFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'field-9' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows the calm Pro notice when a listed field is still refused with P0402', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-9']);
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.33,
      precip72h: 0.5,
      precip168h: 0.8,
    });
    fetchRainfallFromDaily.mockRejectedValue({ code: 'P0402', message: 'premium_required:rainfall' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Weather />);

    expect(await screen.findByTestId('rainfall-pro-notice')).toBeTruthy();
    expectCalmRainNotice();
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'field-9' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('keeps weather precipitation when daily rainfall fails for a reason other than Pro', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-9']);
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.33,
      precip72h: 0.5,
      precip168h: 0.8,
    });
    fetchRainfallFromDaily.mockRejectedValue(Object.assign(new Error('Radar is unavailable.'), { status: 500, code: 'XX000' }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.33');
    expect(screen.queryByTestId('rainfall-pro-notice')).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows daily rainfall totals when the slot list omits a slot field (cleared coordinates)', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['other-field']);
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.1,
      precip72h: 0.2,
      precip168h: 0.3,
    });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.55');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'field-9' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
  });

  it('shows daily rainfall totals for a free farm slot field', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockResolvedValue(['field-9']);
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.1,
      precip72h: 0.2,
      precip168h: 0.3,
    });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.55');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'field-9' });
    expect(fetchComprehensiveRainfall).not.toHaveBeenCalled();
  });

  it('still reads daily rainfall when the slot lookup fails', async () => {
    entState.entitlement = { enforced: true, plan: 'free' };
    getFreeSlotFieldIds.mockRejectedValue(new Error('slots down'));
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.1,
      precip72h: 0.2,
      precip168h: 0.3,
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.55');
    expect(fetchRainfallFromDaily).toHaveBeenCalledWith({ fieldId: 'field-9' });
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it.each([
    ['paid', { enforced: true, plan: 'paid' }],
    ['complimentary', { enforced: true, plan: 'complimentary' }],
    ['free while not enforced', { enforced: false, plan: 'free' }],
  ])('uses the live rain path for a %s farm and does not look up slots', async (_label, entitlement) => {
    entState.entitlement = entitlement;
    weatherHelpersMock.loadZip.mockReturnValue('64093');
    farmState.fields = [{ id: 'field-9', lat: 40.7128, lng: -74.006 }];
    fetchExtendedWeather.mockResolvedValue({
      ...loadedWeather,
      latitude: 40.7128,
      longitude: -74.006,
      precip24h: 0.1,
      precip72h: 0.2,
      precip168h: 0.3,
    });
    fetchComprehensiveRainfall.mockResolvedValue({
      '24h': 0.42, '72h': 1.1, '168h': 2.2, '7d': 2.2, sincePlanting: 0, sinceLastSpray: 0, periodEndUtc: '2026-09-02T00:00:00Z',
    });

    render(<Weather />);

    expect(await screen.findByText("Lee's Summit")).toBeTruthy();
    expect(screen.getByText('24h').parentElement?.textContent).toContain('0.42');
    expect(fetchComprehensiveRainfall).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'field-9' }));
    expect(getFreeSlotFieldIds).not.toHaveBeenCalled();
    expect(fetchRainfallFromDaily).not.toHaveBeenCalled();
  });
});
