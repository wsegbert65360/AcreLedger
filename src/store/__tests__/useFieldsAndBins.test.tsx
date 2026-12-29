/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bin, Field, FertilizerRecipe, SavedSeed, SprayRecipe } from '@/types/farm';
import type { FieldCluAssignment } from '@/types/fsaTract';
import { useStatefulArray } from '@/test/hookTestHarness';
import { createSupabaseMock } from '@/test/supabaseMock';

const fieldService = {
  createField: vi.fn(), updateField: vi.fn(), softDeleteField: vi.fn(),
};
const binService = {
  createBin: vi.fn(), updateBin: vi.fn(), softDeleteBin: vi.fn(),
};
const enqueueMutation = vi.fn();
const enqueueMutations = vi.fn();
const invalidateFreeSlotFieldIds = vi.fn();
const cloud = createSupabaseMock();

vi.doMock('@/services/fieldService', () => ({ fieldService }));
vi.doMock('@/services/binService', () => ({ binService }));
vi.doMock('@/services/RainfallDailyService', () => ({
  RainfallDailyService: { invalidateFreeSlotFieldIds },
}));
vi.doMock('@/lib/syncQueue', () => ({ syncQueue: { enqueueMutation, enqueueMutations, shouldQueueWrite: vi.fn(async (online: boolean) => !online), kickReplay: vi.fn() } }));
vi.doMock('@/lib/supabase', () => ({ supabase: cloud.client }));
vi.doMock('@/lib/mappers', () => ({
  mapFieldToDb: vi.fn((value: Field) => ({ ...value, planned_crops: value.plannedCrops })),
  mapBinToDb: vi.fn((value: Bin) => ({ ...value })),
  mapSeedToDb: vi.fn((value: unknown) => value),
  mapRecipeToDb: vi.fn((value: unknown) => value),
  mapFertilizerRecipeToDb: vi.fn((value: unknown) => value),
}));
vi.doMock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let useFieldsAndBins: (typeof import('../useFieldsAndBins'))['useFieldsAndBins'];
beforeAll(async () => ({ useFieldsAndBins } = await import('../useFieldsAndBins')));

const field = (overrides: Partial<Field> = {}): Field => ({
  id: 'field-1', farm_id: 'farm-1', name: 'North 40', acreage: 40,
  crop: 'Corn', deleted_at: null, ...overrides,
} as Field);
const bin = (overrides: Partial<Bin> = {}): Bin => ({
  id: 'bin-1', farm_id: 'farm-1', name: 'Bin 1', capacity: 10000,
  deleted_at: null, ...overrides,
} as Bin);
const assignment = (): FieldCluAssignment => ({
  id: 'clu-1', farmId: 'farm-1', fieldId: 'field-1', tractKey: 'T1',
  cluNumber: '1', acres: 40, landUse: 'cropland', assignedAt: '2026-01-01', deletedAt: null,
});

const seed = (overrides: Partial<SavedSeed> = {}): SavedSeed => ({
  id: 'seed-1', name: 'Pioneer 1197', crop: 'Corn', variety: 'P1197',
  supplier: '', lotNumber: '', year: 2026, notes: '', farm_id: 'farm-1', deleted_at: null,
  ...overrides,
});

const sprayRecipe = (overrides: Partial<SprayRecipe> = {}): SprayRecipe => ({
  id: 'recipe-1', name: 'Burndown', products: [], farm_id: 'farm-1', deleted_at: null,
  ...overrides,
});

function renderStore(options: {
  online?: boolean;
  total?: number;
  fields?: Field[];
  bins?: Bin[];
  assignments?: FieldCluAssignment[];
  seeds?: SavedSeed[];
  sprayRecipes?: SprayRecipe[];
} = {}) {
  return renderHook(() => {
    const fields = useStatefulArray(options.fields ?? [field()]);
    const bins = useStatefulArray(options.bins ?? [bin()]);
    const assignments = useStatefulArray(options.assignments ?? [assignment()]);
    const seeds = useStatefulArray<SavedSeed>(options.seeds ?? []);
    const sprayRecipes = useStatefulArray<SprayRecipe>(options.sprayRecipes ?? []);
    const fertilizerRecipes = useStatefulArray<FertilizerRecipe>([]);
    const ops = useFieldsAndBins({
      getBinTotal: () => options.total ?? 0,
      farm_id: 'farm-1', activeSeason: 2026, viewingSeason: 2027, fields: fields.value, bins: bins.value,
      savedSeeds: seeds.value, sprayRecipes: sprayRecipes.value,
      fertilizerRecipes: fertilizerRecipes.value, cluAssignments: assignments.value,
      setFields: fields.setValue, setBins: bins.setValue, setSavedSeeds: seeds.setValue,
      setSprayRecipes: sprayRecipes.setValue,
      setFertilizerRecipes: fertilizerRecipes.setValue,
      setCluAssignments: assignments.setValue,
      isOnline: options.online ?? true, onMutation: vi.fn(),
    });
    return { ops, fields, bins, assignments, seeds, sprayRecipes };
  });
}

describe('bin inventory guard', () => {
  it.each([1250.125, -2])('blocks deletion for nonzero inventory %s before optimistic changes or persistence', async (total) => {
    const { result } = renderStore({ total });
    await act(async () => { expect(await result.current.ops.deleteBin('bin-1')).toBe(false); });
    expect(result.current.bins.value[0].deleted_at).toBeNull();
    expect(binService.softDeleteBin).not.toHaveBeenCalled();
    expect(enqueueMutation).not.toHaveBeenCalled();
  });
});

describe('useFieldsAndBins safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cloud.reset();
    enqueueMutation.mockResolvedValue(undefined);
    enqueueMutations.mockResolvedValue(undefined);
    fieldService.createField.mockResolvedValue({ error: null });
    fieldService.updateField.mockResolvedValue({ count: 1, error: null });
    fieldService.softDeleteField.mockResolvedValue({ count: 1, error: null });
    binService.updateBin.mockResolvedValue({ count: 1, error: null });
  });

  it('compares against the draft baseline even after a background refresh and returns the crop for review', async () => {
    const { result } = renderStore({ fields: [field({ plannedCrops: { 2027: 'Soybean' } })] });
    cloud.setRpcResult({ error: { code: '40001', message: 'Crop plan changed' } });
    cloud.setResult({ data: [{ id: 'field-1', planned_crops: { 2027: 'Soybean' } }] });

    await act(async () => {
      const outcome = await result.current.ops.saveCropPlan({ 'field-1': { crop: 'Corn', previousCrop: 'Wheat' } });
      expect(outcome).toEqual({ status: 'review', savedCrops: { 'field-1': 'Soybean' }, unavailableFieldIds: [] });
    });
    expect(cloud.fns.rpc).toHaveBeenCalledWith('save_field_crop_plan', {
      p_farm_id: 'farm-1',
      p_season_year: 2027,
      p_changes: { 'field-1': { crop: 'Corn', previous_crop: 'Wheat' } },
    });
    expect(result.current.fields.value[0].plannedCrops).toEqual({ 2027: 'Soybean' });
    expect(cloud.fns.eq).toHaveBeenCalledWith('farm_id', 'farm-1');
    expect(cloud.fns.is).toHaveBeenCalledWith('deleted_at', null);

    cloud.setRpcResult({ data: { 'field-1': { 2027: 'Corn' } }, error: null });
    await act(async () => {
      const outcome = await result.current.ops.saveCropPlan({ 'field-1': { crop: 'Corn', previousCrop: 'Soybean' } });
      expect(outcome).toEqual({ status: 'saved' });
    });
    expect(cloud.fns.rpc).toHaveBeenLastCalledWith('save_field_crop_plan', {
      p_farm_id: 'farm-1',
      p_season_year: 2027,
      p_changes: { 'field-1': { crop: 'Corn', previous_crop: 'Soybean' } },
    });
    expect(result.current.fields.value[0].plannedCrops).toEqual({ 2027: 'Corn' });
  });

  it('identifies a field removed by another device without saving a partial batch', async () => {
    const { result } = renderStore({ fields: [field(), field({ id: 'field-2' })] });
    cloud.setRpcResult({ error: { code: '42501', message: 'Crop plan field is unavailable' } });
    cloud.setResult({ data: [{ id: 'field-1', planned_crops: {} }] });
    const corn = { crop: 'Corn', previousCrop: null };

    await act(async () => {
      const outcome = await result.current.ops.saveCropPlan({ 'field-1': corn, 'field-2': corn });
      expect(outcome).toEqual({ status: 'review', savedCrops: {}, unavailableFieldIds: ['field-2'] });
    });
    expect(cloud.fns.rpc).toHaveBeenCalledTimes(1);
    expect(result.current.fields.value[0].plannedCrops).toEqual({});

    cloud.setRpcResult({ data: { 'field-1': { 2027: 'Corn' } }, error: null });
    await act(async () => {
      const outcome = await result.current.ops.saveCropPlan({ 'field-1': corn });
      expect(outcome).toEqual({ status: 'saved' });
    });
    expect(result.current.fields.value[0].plannedCrops).toEqual({ 2027: 'Corn' });
  });

  it('reports a locally missing field before sending any edits to Supabase', async () => {
    const { result } = renderStore();
    const corn = { crop: 'Corn', previousCrop: null };

    await act(async () => {
      const outcome = await result.current.ops.saveCropPlan({ 'field-1': corn, 'missing': corn });
      expect(outcome).toEqual({ status: 'review', savedCrops: {}, unavailableFieldIds: ['missing'] });
    });
    expect(cloud.fns.rpc).not.toHaveBeenCalled();
  });

  it('invalidates rainfall slots after a successful field add', async () => {
    const { result } = renderStore({ fields: [] });
    await act(async () => {
      expect(await result.current.ops.addField({
        name: 'South 20', acreage: 20, lat: 40.1, lng: -94.2, deleted_at: null,
      } as Omit<Field, 'id' | 'farm_id'>)).toBe(true);
    });
    expect(invalidateFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
  });

  it('does not invalidate rainfall slots when an online field add fails', async () => {
    fieldService.createField.mockResolvedValue({ error: { message: 'fail' } });
    const { result } = renderStore({ fields: [] });
    await act(async () => {
      expect(await result.current.ops.addField({
        name: 'South 20', acreage: 20, lat: 40.1, lng: -94.2, deleted_at: null,
      } as Omit<Field, 'id' | 'farm_id'>)).toBe(false);
    });
    expect(invalidateFreeSlotFieldIds).not.toHaveBeenCalled();
  });

  it('keeps an online field update when exactly one row changes', async () => {
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.updateField(field({ name: 'Updated' }))).toBe(true));
    expect(result.current.fields.value[0].name).toBe('Updated');
    expect(invalidateFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
  });

  it('invalidates rainfall slots after a coordinate update', async () => {
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.updateField(field({ lat: 41, lng: -95 }))).toBe(true));
    expect(invalidateFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
  });

  it('restores the closure snapshot when an online field update affects zero rows', async () => {
    fieldService.updateField.mockResolvedValue({ count: 0, error: null });
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.updateField(field({ name: 'Lost' }))).toBe(false));
    expect(result.current.fields.value[0].name).toBe('North 40');
    expect(invalidateFreeSlotFieldIds).not.toHaveBeenCalled();
  });

  it('restores a field when offline queue persistence rejects', async () => {
    enqueueMutation.mockRejectedValue(new Error('storage full'));
    const { result } = renderStore({ online: false });
    await act(async () => expect(await result.current.ops.updateField(field({ name: 'Lost' }))).toBe(false));
    expect(result.current.fields.value[0].name).toBe('North 40');
  });

  it('queues field and active CLU deletes in one batch', async () => {
    const { result } = renderStore({ online: false });
    await act(async () => expect(await result.current.ops.deleteField('field-1')).toBe(true));
    expect(enqueueMutations).toHaveBeenCalledTimes(1);
    expect(enqueueMutations.mock.calls[0][0]).toEqual(expect.arrayContaining([
      expect.objectContaining({ tableName: 'fields' }),
      expect.objectContaining({ tableName: 'field_clu_assignments' }),
    ]));
    expect(enqueueMutations.mock.calls[0][0].map((item: { tableName: string }) => item.tableName))
      .toEqual(['field_clu_assignments', 'fields']);
    expect(result.current.fields.value[0].deleted_at).not.toBeNull();
    expect(result.current.assignments.value[0].deletedAt).not.toBeNull();
  });

  it('rolls back both field and CLU state when the offline batch rejects', async () => {
    enqueueMutations.mockRejectedValue(new Error('storage full'));
    const { result } = renderStore({ online: false });
    await act(async () => expect(await result.current.ops.deleteField('field-1')).toBe(false));
    expect(result.current.fields.value[0].deleted_at).toBeNull();
    expect(result.current.assignments.value[0].deletedAt).toBeNull();
  });

  it('rolls back field and assignment state when the atomic online delete fails', async () => {
    fieldService.softDeleteField.mockResolvedValue({ count: 0, error: null });
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.deleteField('field-1')).toBe(false));
    expect(result.current.fields.value[0].deleted_at).toBeNull();
    expect(result.current.assignments.value[0].deletedAt).toBeNull();
    expect(invalidateFreeSlotFieldIds).not.toHaveBeenCalled();
  });

  it('keeps field and assignment state deleted after the atomic online RPC succeeds', async () => {
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.deleteField('field-1')).toBe(true));
    expect(result.current.fields.value[0].deleted_at).not.toBeNull();
    expect(result.current.assignments.value[0].deletedAt).not.toBeNull();
    expect(invalidateFreeSlotFieldIds).toHaveBeenCalledWith('farm-1');
  });

  it('rolls back field and assignment state when the atomic RPC rejects', async () => {
    fieldService.softDeleteField.mockRejectedValue(new Error('network'));
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.deleteField('field-1')).toBe(false));
    expect(result.current.fields.value[0].deleted_at).toBeNull();
    expect(result.current.assignments.value[0].deletedAt).toBeNull();
  });

  it('restores the prior bin when its online update fails', async () => {
    binService.updateBin.mockResolvedValue({ count: 0, error: null });
    const { result } = renderStore();
    await act(async () => expect(await result.current.ops.updateBin(bin({ name: 'Lost' }))).toBe(false));
    expect(result.current.bins.value[0].name).toBe('Bin 1');
  });

  it('restores a failed seed delete at its original index', async () => {
    enqueueMutation.mockRejectedValue(new Error('storage full'));
    const { result } = renderStore({
      online: false,
      seeds: [
        seed({ id: 's1', name: 'A' }),
        seed({ id: 's2', name: 'B' }),
        seed({ id: 's3', name: 'C' }),
      ],
    });
    await act(async () => expect(await result.current.ops.deleteSeed('s2')).toBe(false));
    expect(result.current.seeds.value.map(s => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('restores a failed spray recipe delete at its original index', async () => {
    enqueueMutation.mockRejectedValue(new Error('storage full'));
    const { result } = renderStore({
      online: false,
      sprayRecipes: [
        sprayRecipe({ id: 'r1', name: 'A' }),
        sprayRecipe({ id: 'r2', name: 'B' }),
        sprayRecipe({ id: 'r3', name: 'C' }),
      ],
    });
    await act(async () => expect(await result.current.ops.deleteSprayRecipe('r2')).toBe(false));
    expect(result.current.sprayRecipes.value.map(recipe => recipe.id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('flushFieldNotes serializes behind an in-flight autosave and saves the latest notes', async () => {
    let releaseAutosave!: () => void;
    const autosaveGate = new Promise<{ count: number; error: null }>(resolve => {
      releaseAutosave = () => resolve({ count: 1, error: null });
    });
    fieldService.updateField.mockReturnValueOnce(autosaveGate);

    const { result } = renderStore();

    let autosaveResult: boolean | undefined;
    let flushResult: boolean | undefined;
    await act(async () => {
      // Autosave for the older draft starts and blocks on the network.
      const autosave = result.current.ops.updateField(field({ notes: 'older draft' }))
        .then(r => { autosaveResult = r; });
      // Unmount flush for the newer keystrokes must wait, not get rejected.
      const flush = result.current.ops.flushFieldNotes(field({ notes: 'newer keystrokes' }))
        .then(r => { flushResult = r; });
      // While the autosave is in flight, no second service call may happen.
      await Promise.resolve();
      expect(fieldService.updateField).toHaveBeenCalledTimes(1);
      releaseAutosave();
      await autosave;
      await flush;
    });

    expect(autosaveResult).toBe(true);
    expect(flushResult).toBe(true);
    expect(fieldService.updateField).toHaveBeenCalledTimes(2);
    // The flush (second call) carries the newest notes, so last-writer-wins is correct.
    expect(fieldService.updateField.mock.calls[1][0].notes).toBe('newer keystrokes');
    expect(result.current.fields.value[0].notes).toBe('newer keystrokes');
  });
});
