import { describe, expect, it } from 'vitest';

import type { PlantRecord } from '@/types/farm';
import { canonicalPlannedCrop, getCropColorKey, getFieldPlantedCrop, getPlantedCropColorStyles, normalizeCropName, plannedCropMismatch } from '../cropColors';

describe('canonicalPlannedCrop', () => {
  it('saves soybean spellings as Soybean and leaves other crops trimmed', () => {
    for (const input of ['Soybeans', 'soybean', ' SOY BEANS ', 'Soy-bean', 'soy', 'Soya', 'soya beans']) {
      expect(canonicalPlannedCrop(input)).toBe('Soybean');
    }
    expect(canonicalPlannedCrop('  Corn ')).toBe('Corn');
    expect(canonicalPlannedCrop('Dry beans')).toBe('Dry beans');
    expect(canonicalPlannedCrop('beans')).toBe('beans');
    expect(canonicalPlannedCrop('Soybean hay')).toBe('Soybean hay');
    expect(canonicalPlannedCrop('   ')).toBe('');
  });
});

function planting(overrides: Partial<PlantRecord> = {}): PlantRecord {
  return {
    id: 'plant-1',
    fieldId: 'field-1',
    fieldName: 'Home',
    seedVariety: 'DKC',
    acreage: 80,
    crop: 'Corn',
    plantDate: '2026-04-15',
    timestamp: Date.parse('2026-04-15'),
    seasonYear: 2026,
    farm_id: 'farm-1',
    deleted_at: null,
    ...overrides,
  };
}

describe('getCropColorKey', () => {
  it('maps common Midwest crop names to the expected color keys', () => {
    expect(getCropColorKey('Corn')).toBe('corn');
    expect(getCropColorKey('field corn')).toBe('corn');
    expect(getCropColorKey('Soybeans')).toBe('soybean');
    expect(getCropColorKey('double-crop soy')).toBe('soybean');
    expect(getCropColorKey('Winter Wheat')).toBe('wheat');
    expect(getCropColorKey('Milo')).toBe('sorghum');
    expect(getCropColorKey('Alfalfa')).toBe('hay');
  });

  it('returns null for unknown or empty names so intended-use chips stay uncolored', () => {
    expect(getCropColorKey('Canola')).toBeNull();
    expect(getCropColorKey('Grain')).toBeNull();
    expect(getCropColorKey('')).toBeNull();
    expect(getCropColorKey(undefined)).toBeNull();
  });

  it('falls back to the other planted style for an unrecognized crop name', () => {
    expect(getPlantedCropColorStyles('Canola')?.key).toBe('other');
    expect(getPlantedCropColorStyles('')).toBeNull();
  });
});

describe('plannedCropMismatch', () => {
  it('treats soybean spellings, case, and spacing as the same crop', () => {
    expect(plannedCropMismatch('Soybeans', 'Soybean')).toBe(false);
    expect(plannedCropMismatch('soybeans', 'Soybean')).toBe(false);
    expect(plannedCropMismatch(' soybean ', 'Soybean')).toBe(false);
    expect(plannedCropMismatch('soy beans', 'Soya')).toBe(false);
    expect(plannedCropMismatch('corn', 'Corn')).toBe(false);
    expect(plannedCropMismatch(' Wheat ', 'Wheat')).toBe(false);
  });

  it('is true only when both names are present and differ', () => {
    expect(plannedCropMismatch('Soybeans', 'Corn')).toBe(true);
    expect(plannedCropMismatch('beans', 'Soybean')).toBe(true);
    expect(plannedCropMismatch('', 'Corn')).toBe(false);
    expect(plannedCropMismatch('   ', 'Corn')).toBe(false);
    expect(plannedCropMismatch('Corn', '')).toBe(false);
    expect(plannedCropMismatch('Corn', '   ')).toBe(false);
  });
});

describe('normalizeCropName', () => {
  it('strips punctuation and case', () => {
    expect(normalizeCropName('  Soy-Beans ')).toBe('soy beans');
  });
});

describe('getFieldPlantedCrop', () => {
  it('uses the latest in-season planted crop and ignores prevented or deleted rows', () => {
    const records = [
      planting({ id: 'older', crop: 'Wheat', plantDate: '2026-03-01' }),
      planting({ id: 'latest', crop: 'Soybeans', plantDate: '2026-05-20' }),
      planting({ id: 'prevented', crop: 'Corn', plantDate: '2026-06-01', cropStatus: 'Prevented Planting' }),
      planting({ id: 'deleted', crop: 'Cotton', plantDate: '2026-07-01', deleted_at: '2026-07-02T00:00:00.000Z' }),
      planting({ id: 'last-year', crop: 'Corn', seasonYear: 2025, plantDate: '2025-04-01' }),
    ];

    expect(getFieldPlantedCrop(records, 'field-1', 2026)).toBe('Soybeans');
  });

  it('returns undefined when the field has no current planting crop', () => {
    expect(getFieldPlantedCrop([planting({ fieldId: 'other' })], 'field-1', 2026)).toBeUndefined();
  });
});
