import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { canonicalPlannedCrop } from '@/lib/cropColors';
import { buildDisplayFieldAcreMap } from '@/lib/fieldAcreage';
import { useFarm } from '@/store/farmStore';
import type { CropPlanEdit } from '@/types/farm';
import { compareWorkDateDesc } from '@/utils/dates';
import { formatMeasurement } from '@/utils/numbers';

interface CropPlanDialogProps {
  onClose: () => void;
}

export default function CropPlanDialog({ onClose }: CropPlanDialogProps) {
  const { farm_id, viewingSeason, seasonOptions, setViewingSeason, isOnline } = useFarm();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const seasonId = useId();

  return (
    <Dialog open onOpenChange={open => {
      if (open || busy) return;
      if (dirty) setConfirmDiscard(true);
      else onClose();
    }}>
      {/* z-[60]: on phones the z-50 BottomNav is rendered after the app content and
          would otherwise sit on top of the overlay. Opaque backdrop so that bar
          does not show through the scrim on a short viewport. */}
      <DialogContent
        overlayZIndex="z-[60]"
        overlayClassName="bg-black"
        className="flex max-h-[90dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 border-b pr-14 pt-6 pl-6">
          <DialogTitle>Crop Plan · {viewingSeason}</DialogTitle>
          <DialogDescription>Plan crops by field before planting.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <div className="flex items-center gap-3">
            <Label htmlFor={seasonId}>Season</Label>
            <select
              id={seasonId}
              name="crop-plan-season"
              value={viewingSeason}
              disabled={busy || dirty}
              onChange={event => setViewingSeason(Number(event.target.value))}
              className="h-11 rounded-md border border-input bg-background px-3 text-sm"
            >
              {seasonOptions.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </div>
          {!isOnline && <p role="status" className="text-sm text-muted-foreground">Connect to the internet to save crop plan changes.</p>}
          <CropPlanFields
            key={`${farm_id}-${viewingSeason}`}
            busy={busy}
            onBusyChange={setBusy}
            onDirtyChange={setDirty}
            onClose={onClose}
          />
        </div>
        <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
          {/* z-[70]: above this dialog's z-[60] overlay/content. */}
          <AlertDialogContent overlayZIndex="z-[70]" className="z-[70]">
            <AlertDialogHeader>
              <AlertDialogTitle>Discard changes?</AlertDialogTitle>
              <AlertDialogDescription>Your unsaved crop plan edits will be lost.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <AlertDialogAction onClick={onClose}>Discard and close</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

interface CropPlanFieldsProps {
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
}

function CropPlanFields({ busy, onBusyChange, onDirtyChange, onClose }: CropPlanFieldsProps) {
  const { fields, cluAssignments, viewingSeason, plantRecords, saveCropPlan, isOnline } = useFarm();
  const [draft, setDraft] = useState<Record<string, CropPlanEdit & { fieldName: string }>>({});
  const [savedCropsForReview, setSavedCropsForReview] = useState<Record<string, string | null>>({});
  const [unavailableFieldIds, setUnavailableFieldIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkCrop, setBulkCrop] = useState('');
  const [search, setSearch] = useState('');
  const inputId = useId();
  const dirty = Object.keys(draft).length > 0;
  const unavailableEdits = unavailableFieldIds.filter(id => draft[id]);
  const conflicts = Object.entries(savedCropsForReview).filter(([id]) => draft[id]);

  const acres = useMemo(() => buildDisplayFieldAcreMap(fields, cluAssignments), [fields, cluAssignments]);
  const priorCrops = useMemo(() => {
    const crops = new Map<string, { crop: string; seasonYear: number }>();
    const previousPlantings = plantRecords.filter(record =>
      record.seasonYear < viewingSeason && !record.deleted_at
      && record.crop && (record.cropStatus ?? 'Planted') === 'Planted',
    ).sort((a, b) => b.seasonYear - a.seasonYear || compareWorkDateDesc(a, b));
    for (const { fieldId, crop, seasonYear } of previousPlantings) {
      if (crop && !crops.has(fieldId)) crops.set(fieldId, { crop, seasonYear });
    }
    return crops;
  }, [plantRecords, viewingSeason]);

  const rows = fields.filter(field => field.deleted_at === null && !unavailableFieldIds.includes(field.id)).map(field => ({
    field,
    crop: draft[field.id]?.crop ?? field.plannedCrops?.[viewingSeason] ?? '',
    acres: acres.get(field.id) ?? 0,
  })).sort((a, b) => a.field.name.localeCompare(b.field.name));
  const totals = new Map<string, { label: string; acres: number }>();
  let unassignedAcres = 0;
  for (const row of rows) {
    const label = canonicalPlannedCrop(row.crop);
    if (label) {
      const key = label.toLowerCase();
      const total = totals.get(key);
      totals.set(key, { label: total?.label ?? label, acres: (total?.acres ?? 0) + row.acres });
    } else {
      unassignedAcres += row.acres;
    }
  }
  const visibleRows = rows.filter(({ field }) => field.name.toLowerCase().includes(search.trim().toLowerCase()));
  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every(({ field }) => selected.includes(field.id));

  function updateDraft(ids: string[], value: string) {
    const next = { ...draft };
    for (const { field } of rows) {
      if (!ids.includes(field.id)) continue;
      const existingEdit = next[field.id];
      const previousCrop = existingEdit ? existingEdit.previousCrop : field.plannedCrops?.[viewingSeason] ?? null;
      if (value === (previousCrop ?? '')) delete next[field.id];
      else next[field.id] = { crop: value, previousCrop, fieldName: field.name };
    }
    setDraft(next);
    onDirtyChange(Object.keys(next).length > 0);
  }

  function resetDraft() {
    setDraft({});
    setSavedCropsForReview({});
    onDirtyChange(false);
  }

  function discardUnavailableEdits() {
    const next = Object.fromEntries(Object.entries(draft).filter(([id]) => !unavailableFieldIds.includes(id)));
    setDraft(next);
    onDirtyChange(Object.keys(next).length > 0);
  }

  async function save() {
    onBusyChange(true);
    try {
      const edits = Object.fromEntries(Object.entries(draft).map(([id, { crop, previousCrop }]) => [
        id, { crop, previousCrop },
      ]));
      const result = await saveCropPlan(edits);
      if (result.status === 'saved') {
        // Clear dirty before close so the dialog's dismiss handler does not
        // open "Discard changes?" on the way out. Failed and review stay open.
        resetDraft();
        // The store also toasts on its RPC path; the shared id makes Sonner show one
        // toast (the second call updates the first). Never toast for failed/review.
        toast.success(`Crop plan saved for ${viewingSeason}.`, { id: 'crop-plan-saved' });
        onClose();
      }
      if (result.status === 'review') {
        setSavedCropsForReview(result.savedCrops);
        setUnavailableFieldIds(current => [...new Set([...current, ...result.unavailableFieldIds])]);
        setSelected(current => current.filter(id => !result.unavailableFieldIds.includes(id)));
        setSearch('');
        setDraft(current => Object.fromEntries(Object.entries(current).map(([id, edit]) => [
          id,
          Object.prototype.hasOwnProperty.call(result.savedCrops, id) ? { ...edit, previousCrop: result.savedCrops[id] } : edit,
        ])));
      }
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <>
      <dl aria-label="Planned acreage" className="flex flex-wrap gap-2 text-sm">
        {[...totals.values(), { label: 'Unassigned', acres: unassignedAcres }].map(({ label, acres }, index) => (
          <div key={index} className="rounded-md bg-muted px-3 py-1.5">
            <dt className="inline text-muted-foreground">{label} </dt>
            <dd className="inline font-semibold">{formatMeasurement(acres, 'acres')}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Label htmlFor={`${inputId}-search`}>Find a field</Label>
        <Input id={`${inputId}-search`} name="crop-plan-search" type="search" value={search}
          onChange={event => setSearch(event.target.value)} className="mt-1" />
      </div>
      <fieldset disabled={busy} className="space-y-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Bulk update</legend>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" disabled={visibleRows.length === 0} onClick={() => {
            const visibleIds = visibleRows.map(({ field }) => field.id);
            setSelected(allVisibleSelected
              ? selected.filter(id => !visibleIds.includes(id))
              : [...new Set([...selected, ...visibleIds])]);
          }}>
            {allVisibleSelected ? 'Deselect visible fields' : 'Select visible fields'}
          </Button>
          <span className="text-sm text-muted-foreground">{selected.length} selected</span>
        </div>
        <Label htmlFor={`${inputId}-bulk`}>Crop for selected fields</Label>
        <div className="flex flex-wrap gap-2">
          <Input id={`${inputId}-bulk`} name="bulk-planned-crop" value={bulkCrop} maxLength={100}
            className="min-w-32 flex-1" onChange={event => setBulkCrop(event.target.value)} />
          <Button type="button" variant="secondary" disabled={!selected.length || !bulkCrop.trim()}
            onClick={() => updateDraft(selected, canonicalPlannedCrop(bulkCrop))}>Apply crop</Button>
          <Button type="button" variant="outline" disabled={!selected.length}
            onClick={() => updateDraft(selected, '')}>Clear crop</Button>
        </div>
      </fieldset>
      <fieldset disabled={busy} className="divide-y divide-border rounded-lg border">
        <legend className="sr-only">Planned crops by field</legend>
        {visibleRows.map(({ field, crop, acres }) => {
          const cropId = `${inputId}-crop-${field.id}`;
          const checkboxId = `${inputId}-select-${field.id}`;
          const priorCrop = priorCrops.get(field.id);
          const savedCrop = field.plannedCrops?.[viewingSeason] ?? '';
          return (
            <div key={field.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
              <label htmlFor={checkboxId} className="flex min-h-11 min-w-11 items-center justify-center">
                <input type="checkbox" id={checkboxId} name={checkboxId} className="size-4 accent-primary"
                  checked={selected.includes(field.id)}
                  onChange={event => setSelected(event.target.checked
                    ? [...selected, field.id] : selected.filter(id => id !== field.id))} />
                <span className="sr-only">Select {field.name} for bulk update</span>
              </label>
              <div className="min-w-0">
                <Label htmlFor={cropId} className="break-words">{field.name}<span className="sr-only"> planned crop</span></Label>
                <p className="text-xs text-muted-foreground">
                  {formatMeasurement(acres, 'acres')}{priorCrop && ` · Last planted ${priorCrop.seasonYear} ${priorCrop.crop}`}
                </p>
                {draft[field.id] !== undefined && crop !== savedCrop && (
                  <p className="text-xs text-muted-foreground">Saved plan · {savedCrop || 'Unassigned'}</p>
                )}
              </div>
              <Input id={cropId} name={cropId} value={crop} placeholder="Unassigned" maxLength={100}
                className="col-start-2 sm:col-start-auto"
                onChange={event => updateDraft([field.id], event.target.value)}
                onBlur={event => {
                  const canonical = canonicalPlannedCrop(event.target.value);
                  if (canonical !== event.target.value) updateDraft([field.id], canonical);
                }} />
            </div>
          );
        })}
        {visibleRows.length === 0 && <p className="p-3 text-sm text-muted-foreground">No fields match your search.</p>}
      </fieldset>
      {conflicts.length > 0 && (
        <div role="status" className="space-y-1 rounded-lg border p-3 text-sm">
          <p className="font-semibold">Review changes from another device before saving again.</p>
          <ul className="list-disc pl-5">
            {conflicts.map(([id, crop]) => (
              <li key={id}>{draft[id].fieldName} · Saved plan {crop || 'Unassigned'} · Your edit {draft[id].crop || 'Unassigned'}</li>
            ))}
          </ul>
        </div>
      )}
      {unavailableEdits.length > 0 && (
        <div role="status" className="space-y-2 rounded-lg border p-3 text-sm">
          <p>These fields are no longer available. Remove their edits to save the rest of your plan.</p>
          <ul className="list-disc pl-5">
            {unavailableEdits.map(id => <li key={id}>{draft[id].fieldName}</li>)}
          </ul>
          <Button type="button" variant="outline" disabled={busy} onClick={discardUnavailableEdits}>
            Remove unavailable edits
          </Button>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {dirty && <Button type="button" variant="outline" disabled={busy} onClick={resetDraft}>Discard changes</Button>}
        <Button type="button" disabled={!dirty || busy || !isOnline || unavailableEdits.length > 0} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save crop plan'}
        </Button>
      </div>
    </>
  );
}
