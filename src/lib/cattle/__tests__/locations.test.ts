import { describe, expect, it } from 'vitest';

import { buildLocationOptions, currentLocationKind, fieldHasMapData, isStalkSeason, locationKind, locationOptionLabel, type LocationContext } from '../locations';

const fields = [
  { id: 'p', name: 'North pasture', intendedUse: 'Pasture' },
  { id: 'h', name: 'Hay 40', intendedUse: 'Hay' },
  { id: 'c', name: 'Corn 80', intendedUse: 'Row crop' },
  { id: 's', name: 'Bean 60', intendedUse: 'Row crop' },
];

const base = (today: string): LocationContext => ({
  plantings: [
    { fieldId: 'c', crop: 'Corn', seasonYear: 2026 },
    { fieldId: 's', crop: 'Soybeans', seasonYear: 2026 },
  ],
  harvests: [{ fieldId: 'c', crop: 'Corn', harvestDate: '2026-10-20', seasonYear: 2026 }],
  hay: [{ fieldId: 'h', date: '2026-06-15', cuttingNumber: 1, seasonYear: 2026 }],
  moves: [],
  today,
  season: 2026,
});

describe('cattle locations', () => {
  it('classifies fields by intended use', () => {
    expect(locationKind({ intendedUse: 'Pasture' })).toBe('pasture');
    expect(locationKind({ intendedUse: 'Hay' })).toBe('hay');
    expect(locationKind({ intendedUse: 'Row crop' })).toBe('crop');
    expect(locationKind({})).toBe('crop');
  });

  it('offers stalks from September through March', () => {
    expect(isStalkSeason('2026-08-31')).toBe(false);
    expect(isStalkSeason('2026-09-01')).toBe(true);
    expect(isStalkSeason('2027-03-31')).toBe(true);
    expect(isStalkSeason('2027-04-01')).toBe(false);
  });

  it('orders pasture, hay, then crop and describes each', () => {
    const options = buildLocationOptions(fields, base('2026-11-26'));
    expect(options.map(item => item.id)).toEqual(['p', 'h', 's', 'c']);
    expect(options[1].detail).toBe('cut Jun 15 (cutting 1)');
    expect(options[3].detail).toBe('Corn stalks · harvested Oct 20');
    expect(options[2].detail).toBe('Soybeans stubble · not harvested yet');
    expect(locationOptionLabel(options[3])).toBe('Corn 80 — Crop field · Corn stalks · harvested Oct 20');
  });

  it('flags unharvested crop fields and offers crop fields in fall', () => {
    const fall = buildLocationOptions(fields, base('2026-11-26'));
    expect(fall.find(item => item.id === 's')).toMatchObject({ unharvested: true, suggested: true });
    expect(fall.find(item => item.id === 'c')).toMatchObject({ unharvested: false, suggested: true });
  });

  it('hides unharvested crop fields in summer, but not harvested ones', () => {
    const summer = buildLocationOptions(fields, base('2026-07-10'));
    expect(summer.find(item => item.id === 's')?.suggested).toBe(false);
    expect(summer.find(item => item.id === 'c')?.suggested).toBe(true);
  });

  it('shows the viewing-season plan when nothing is planted, and a planting wins', () => {
    const planned = { id: 'w', name: 'West 40', intendedUse: 'Row crop', plannedCrops: { 2026: 'Soybeans', 2027: 'Wheat' } };
    const season = base('2026-11-26');
    const planOnly = buildLocationOptions([planned], {
      ...season,
      plantings: [{ fieldId: 'w', crop: 'Wheat', seasonYear: 2026, deleted_at: '2026-05-01T00:00:00Z' }],
      harvests: [],
    });
    expect(planOnly[0].detail).toBe('Soybean · Planned for 2026');
    expect(planOnly[0]).toMatchObject({ unharvested: false, suggested: false });

    const planted = buildLocationOptions([planned], {
      ...season,
      plantings: [{ fieldId: 'w', crop: 'Corn', seasonYear: 2026 }],
      harvests: [],
    });
    expect(planted[0].detail).toBe('Corn stalks · not harvested yet');

    const otherYear = buildLocationOptions(
      [{ ...planned, plannedCrops: { 2027: 'Corn' } }],
      { ...season, plantings: [], harvests: [] },
    );
    expect(otherYear[0].detail).toBe('No crop recorded');
  });

  it('reports the kind of a herd’s current field', () => {
    expect(currentLocationKind('c', fields)).toBe('crop');
    expect(currentLocationKind(undefined, fields)).toBeNull();
    expect(currentLocationKind('missing', fields)).toBeNull();
  });

  it('appends No map only when the picker asks for it', () => {
    const option = { id: 'u', name: 'QA Unmapped 20', kind: 'crop' as const, detail: 'No crop recorded', unharvested: false, suggested: false };
    expect(locationOptionLabel(option)).toBe('QA Unmapped 20 — Crop field · No crop recorded');
    expect(locationOptionLabel(option, true)).toBe('QA Unmapped 20 — Crop field · No crop recorded · No map');
  });
});

describe('fieldHasMapData', () => {
  const field = { id: 'f1', lat: null, lng: null, boundary: null, fsaFarmNumber: null, fsaTractNumber: null };

  it('is false when the field has no coordinates, boundary, live CLU, or FSA tract', () => {
    expect(fieldHasMapData(field, [])).toBe(false);
    expect(fieldHasMapData({ ...field, lat: 38.4 }, [])).toBe(false);
    expect(fieldHasMapData({ ...field, lng: -93.5 }, [])).toBe(false);
    expect(fieldHasMapData({ ...field, fsaFarmNumber: '1234' }, [])).toBe(false);
    expect(fieldHasMapData({ ...field, fsaTractNumber: '56' }, [])).toBe(false);
    expect(fieldHasMapData(field, [{ fieldId: 'f1', deletedAt: '2026-01-01T00:00:00Z' }])).toBe(false);
    expect(fieldHasMapData(field, [{ fieldId: 'other', deletedAt: null }])).toBe(false);
  });

  it('is true for GPS, a boundary, a live CLU, or an FSA tract reference', () => {
    expect(fieldHasMapData({ ...field, lat: 38.4, lng: -93.5 }, [])).toBe(true);
    expect(fieldHasMapData({ ...field, lat: 0, lng: 0 }, [])).toBe(true);
    expect(fieldHasMapData({ ...field, boundary: { type: 'Polygon', coordinates: [] } }, [])).toBe(true);
    expect(fieldHasMapData(field, [{ fieldId: 'f1', deletedAt: null }])).toBe(true);
    expect(fieldHasMapData({ ...field, fsaFarmNumber: '1234', fsaTractNumber: '56' }, [])).toBe(true);
    expect(fieldHasMapData({ ...field, fsaFarmNumber: '1234-56' }, [])).toBe(true);
  });
});
