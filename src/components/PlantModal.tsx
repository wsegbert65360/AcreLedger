import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AlertTriangle, Loader2, Sprout } from 'lucide-react';
import { toast } from 'sonner';
import { plannedCropMismatch } from '@/lib/cropColors';
import { getLatestForField } from '@/lib/utils';
import { getDisplayFieldAcres } from '@/lib/fieldAcreage';
import { formatCarryForwardTime, getCarryForwardSource } from '@/lib/carryForward';
import { SprayWizardCarryChip } from '@/components/spray/SprayWizardCarryChip';

import { native } from '@/lib/native';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFarm } from '@/store/farmStore';
import { FSA_STATUS_CODES, Field, PlantRecord } from '@/types/farm';
import type { FsaStatusCode } from '@/types/farm';
import { derivedFsaStatusCode } from '@/lib/complianceReports/fsa578FormLayout';
import { compareWorkDateDesc, formatIsoDate, toLocalIsoDate } from '@/utils/dates';

/** FSA-578 footnote 2/ labels for the box 16 override picker. */
const FSA_STATUS_CODE_LABELS: Record<FsaStatusCode, string> = {
  I: 'Initial',
  P: 'Prevented',
  F: 'Failed',
  S: 'Subsequent crop',
  D: 'Double crop',
  R: 'Repeat',
  V: 'Volunteer',
  E: 'Experimental',
  IF: 'Initial failed',
  IP: 'Initial prevented',
  SF: 'Subsequent failed',
  DF: 'Double-cropped failed',
  DP: 'Double-cropped prevented',
};

type FsaStatusChoice = FsaStatusCode | 'auto';

const CROP_STATUS_OPTIONS: NonNullable<PlantRecord['cropStatus']>[] = [
  'Planted',
  'Prevented Planting',
  'Failed',
  'Volunteer',
  'Cover Crop',
];

const CROP_SEQUENCE_OPTIONS: NonNullable<PlantRecord['cropSequence']>[] = [
  'First Crop',
  'Second Crop',
];

interface PlantModalProps {
  field: Field;
  open: boolean;
  onClose: () => void;
  initialData?: PlantRecord;
  mode?: 'edit' | 'duplicate';
}

export default function PlantModal({ field, open, onClose, initialData, mode = 'edit' }: PlantModalProps) {
  const isDuplicate = mode === 'duplicate' && !!initialData;
  const { addPlantRecord, updatePlantRecord, plantRecords, savedSeeds, cluAssignments, viewingSeason } = useFarm();
  const plannedCrop = field.plannedCrops?.[viewingSeason] ?? '';
  const displayFieldAcres = getDisplayFieldAcres(field, cluAssignments);
  const fieldIntendedUse = field.intendedUse || '';
  const fieldProducerShare = field.producerShare != null ? field.producerShare.toString() : '100';
  const fieldIrrigationPractice = field.irrigationPractice || 'Non-Irrigated';
  const [seedVariety, setSeedVariety] = useState(initialData?.seedVariety || '');
  const [crop, setCrop] = useState(initialData?.crop || '');
  const [intendedUse, setIntendedUse] = useState(initialData?.intendedUse || fieldIntendedUse);
  const [producerShare, setProducerShare] = useState(initialData?.producerShare != null ? initialData.producerShare.toString() : fieldProducerShare);
  const [irrigationPractice, setIrrigationPractice] = useState<'Irrigated' | 'Non-Irrigated'>(initialData?.irrigationPractice || fieldIrrigationPractice);
  const [cropStatus, setCropStatus] = useState<NonNullable<PlantRecord['cropStatus']>>(initialData?.cropStatus || 'Planted');
  const [cropSequence, setCropSequence] = useState<NonNullable<PlantRecord['cropSequence']>>(initialData?.cropSequence || 'First Crop');
  const [plantingPattern, setPlantingPattern] = useState(initialData?.plantingPattern || '');
  const [fsaStatusChoice, setFsaStatusChoice] = useState<FsaStatusChoice>(initialData?.fsaStatusCode || 'auto');
  const [plantDate, setPlantDate] = useState(initialData?.plantDate || toLocalIsoDate(Date.now()));
  const [acreage, setAcreageState] = useState((initialData?.acreage ?? displayFieldAcres).toString());
  const acreageEditedRef = useRef(false);
  const setAcreage = useCallback((value: string) => {
    acreageEditedRef.current = true;
    setAcreageState(value);
  }, []);
  const [memo, setMemo] = useState(initialData?.memo || '');
  const [isSaving, setIsSaving] = useState(false);
  const [carryStatus, setCarryStatus] = useState<'hidden' | 'offered' | 'carried'>('hidden');
  const requiresSeedVariety = cropStatus !== 'Prevented Planting';
  const autoFsaStatusCode = derivedFsaStatusCode({
    cropStatus,
    cropSequence: cropStatus === 'Planted' ? cropSequence : undefined,
    date: plantDate,
    crop,
    intendedUse,
  });
  const duplicatePlanting = useMemo(() => {
    const targetSeason = initialData && !isDuplicate ? initialData.seasonYear : viewingSeason;

    return (plantRecords || [])
      .filter(record =>
        record.fieldId === field.id
        && record.seasonYear === targetSeason
        && record.id !== (isDuplicate ? undefined : initialData?.id)
        && !record.deleted_at
        && (record.cropStatus ?? 'Planted') === 'Planted'
        && (record.cropSequence ?? 'First Crop') === cropSequence
      )
      .sort(compareWorkDateDesc)[0];
  }, [cropSequence, field.id, initialData, isDuplicate, plantRecords, viewingSeason]);
  const duplicatePlantingDate = duplicatePlanting
    ? formatIsoDate(duplicatePlanting.plantDate)
        || (Number.isFinite(new Date(duplicatePlanting.timestamp).getTime())
            ? new Date(duplicatePlanting.timestamp).toLocaleDateString()
            : '')
    : '';

  const todayLocalIso = toLocalIsoDate(Date.now());
  const carryForwardSource = useMemo(() => {
    if (initialData) return null;
    return getCarryForwardSource(plantRecords, field.id, viewingSeason, {
      dateKey: 'plantDate',
      todayLocalIso,
    });
  }, [field.id, initialData, plantRecords, todayLocalIso, viewingSeason]);

  const suggestedPlanting = useMemo(() => {
    if (initialData) return null;
    if (carryForwardSource) return null;
    return getLatestForField(
      plantRecords,
      field.id,
      'plantDate',
      record => (record.cropStatus ?? 'Planted') === 'Planted' && record.seasonYear === viewingSeason
        && (!plannedCrop || record.crop?.trim().toLowerCase() === plannedCrop.toLowerCase())
    );
  }, [carryForwardSource, field.id, initialData, plannedCrop, plantRecords, viewingSeason]);

  useEffect(() => {
    if (!open) return;
    acreageEditedRef.current = false;
    setCarryStatus(carryForwardSource ? 'offered' : 'hidden');
    if (initialData) {
      setSeedVariety(initialData.seedVariety || '');
      setCrop(initialData.crop || '');
      setIntendedUse(initialData.intendedUse || fieldIntendedUse);
      setProducerShare(initialData.producerShare != null ? initialData.producerShare.toString() : fieldProducerShare);
      setIrrigationPractice(initialData.irrigationPractice || fieldIrrigationPractice);
      setCropStatus(initialData.cropStatus || 'Planted');
      setCropSequence(initialData.cropSequence || 'First Crop');
      setPlantingPattern(initialData.plantingPattern || '');
      setFsaStatusChoice(initialData.fsaStatusCode || 'auto');
      setPlantDate(isDuplicate ? toLocalIsoDate(Date.now()) : (initialData.plantDate || toLocalIsoDate(Date.now())));
      setAcreageState((initialData.acreage ?? displayFieldAcres).toString());
      setMemo(initialData.memo || '');
    } else {
      setSeedVariety(carryForwardSource ? '' : (suggestedPlanting?.seedVariety || ''));
      setCrop(plannedCrop || (carryForwardSource ? '' : suggestedPlanting?.crop || ''));
      setIntendedUse(fieldIntendedUse);
      setProducerShare(fieldProducerShare);
      setIrrigationPractice(fieldIrrigationPractice);
      setCropStatus('Planted');
      setCropSequence('First Crop');
      setPlantingPattern('');
      setFsaStatusChoice('auto');
      setPlantDate(toLocalIsoDate(Date.now()));
      setAcreageState(displayFieldAcres.toString());
      setMemo('');
    }
    // Depend only on open/initialData primitives per AGENTS.md (do not depend on `field` object reference).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData?.id, field.id, fieldIntendedUse, fieldIrrigationPractice, fieldProducerShare, open, isDuplicate, carryForwardSource?.id, viewingSeason]);

  const carryForwardDetails = useCallback(() => {
    if (!carryForwardSource) return;
    setSeedVariety(carryForwardSource.seedVariety || '');
    setCrop(carryForwardSource.crop || '');
    setCarryStatus('carried');
    toast.success(`Details carried from ${carryForwardSource.fieldName}`);
  }, [carryForwardSource]);

  const clearCarryDetails = useCallback(() => {
    setSeedVariety('');
    setCrop(plannedCrop);
    setCarryStatus('hidden');
  }, [plannedCrop]);

  // CLU assignments can finish hydrating after a new-record modal opens. Refresh
  // the default only until the farmer edits it; existing and duplicated records
  // must preserve their explicitly stored planted acreage.
  useEffect(() => {
    if (!open || initialData || acreageEditedRef.current) return;
    setAcreageState(displayFieldAcres.toString());
  }, [open, initialData, displayFieldAcres]);

  const handleSubmit = async (keepOpen = false) => {
    if (requiresSeedVariety && !seedVariety.trim()) {
      native.haptic.error();
      return;
    }

    const plantedAcres = parseFloat(acreage);
    if (!Number.isFinite(plantedAcres) || plantedAcres <= 0) {
      toast.error('Enter planted acres greater than 0.');
      native.haptic.error();
      return;
    }

    // 0 is a valid producer share (e.g. 100% landlord); only an empty or
    // non-numeric entry falls back to the field default.
    const parsedProducerShare = parseFloat(producerShare);
    const producerShareValue = Number.isFinite(parsedProducerShare) ? parsedProducerShare : parseFloat(fieldProducerShare);

    setIsSaving(true);
    try {
      let success = false;
      const savedSeedVariety = seedVariety.trim() || (cropStatus === 'Prevented Planting' ? 'N/A' : '');
      if (initialData && !isDuplicate) {
        success = await updatePlantRecord({
          ...initialData,
          seedVariety: savedSeedVariety,
          acreage: plantedAcres,
          crop: crop.trim() || undefined,
          intendedUse: intendedUse.trim() || undefined,
          plantDate: plantDate || undefined,
          producerShare: producerShareValue,
          irrigationPractice,
          cropStatus,
          cropSequence: cropStatus === 'Planted' ? cropSequence : undefined,
          fsaStatusCode: fsaStatusChoice === 'auto' ? undefined : fsaStatusChoice,
          plantingPattern: plantingPattern.trim() || undefined,
          memo: memo.trim() || undefined,
        });
      } else {
        success = await addPlantRecord({
          fieldId: field.id,
          fieldName: field.name,
          seedVariety: savedSeedVariety,
          acreage: plantedAcres,
          crop: crop.trim() || undefined,
          intendedUse: intendedUse.trim() || undefined,
          plantDate: plantDate || undefined,
          producerShare: producerShareValue,
          irrigationPractice,
          cropStatus,
          cropSequence: cropStatus === 'Planted' ? cropSequence : undefined,
          fsaStatusCode: fsaStatusChoice === 'auto' ? undefined : fsaStatusChoice,
          plantingPattern: plantingPattern.trim() || undefined,
          memo: memo.trim() || undefined,
        });
      }

      if (success) {
        native.haptic.success();
        if (keepOpen) {
          setSeedVariety('');
          setMemo('');
          toast.success('Record saved. Ready for next entry.');
        } else {
          if (!initialData || isDuplicate) {
            setSeedVariety('');
            setCrop('');
            setIntendedUse('');
          }
          onClose();
        }
      } else {
        native.haptic.error();
      }
    } catch (err) {
      console.error('Submission error:', err);
      toast.error('An unexpected error occurred while saving.');
      native.haptic.error();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()} className="bg-card border-plant/30 max-w-sm max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center flex-wrap gap-2 text-plant">
            <div className="flex items-center gap-2">
              <Sprout size={20} />
              <span>{isDuplicate ? 'Duplicate' : initialData ? 'Edit' : 'Plant'} — {field.name}</span>
            </div>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-lg bg-plant/10 text-plant border border-plant/20">
              {initialData && !isDuplicate ? initialData.seasonYear : viewingSeason} Season
            </span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Log a new planting record or edit an existing one.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {carryForwardSource && carryStatus !== 'hidden' && (
            <SprayWizardCarryChip
              recordType="plant"
              sourceFieldName={carryForwardSource.fieldName}
              sourceTime={formatCarryForwardTime(carryForwardSource.timestamp)}
              carryDescription="Applies crop and seed variety. Date, acres, and field details stay specific to this field."
              carried={carryStatus === 'carried'}
              onCarry={carryForwardDetails}
              onDecline={clearCarryDetails}
              onRemove={clearCarryDetails}
            />
          )}
          {suggestedPlanting && !initialData && (
            <div className="bg-plant/5 border border-plant/20 rounded-lg p-2.5 flex items-start gap-2 text-xs text-foreground">
              <div className="flex-grow">
                Prefilled from last entry on this field: <span className="font-bold">{suggestedPlanting.seedVariety}</span>.
              </div>
              <button
                type="button"
                onClick={() => {
                  setSeedVariety('');
                  setCrop(plannedCrop);
                }}
                className="text-plant hover:underline font-bold"
              >
                Clear
              </button>
            </div>
          )}

          {cropStatus === 'Planted' && duplicatePlanting && (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-foreground [&>svg]:text-amber-600">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                Already marked planted
              </AlertTitle>
              <AlertDescription className="text-sm text-muted-foreground">
                {field.name} already has a {cropSequence.toLowerCase()} planting{duplicatePlantingDate ? ` on ${duplicatePlantingDate}` : ' this season'}.
              </AlertDescription>
            </Alert>
          )}
          <div>
            <Label htmlFor="seedVariety" className="text-muted-foreground font-mono text-xs">
              SEED VARIETY {requiresSeedVariety ? '*' : ''}
            </Label>
            {savedSeeds.length > 0 ? (
              <Select value={seedVariety} onValueChange={setSeedVariety}>
                <SelectTrigger className="mt-1 bg-muted border-border text-foreground">
                  <SelectValue placeholder="Select a seed variety" />
                </SelectTrigger>
                <SelectContent>
                  {savedSeeds.map(s => (
                    <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id="seedVariety"
                name="seedVariety"
                value={seedVariety}
                onChange={e => setSeedVariety(e.target.value)}
                placeholder="e.g. DKC 64-35 (add seeds in Setup)"
                className="mt-1 bg-muted border-border text-foreground"
                autoFocus
              />
            )}
          </div>
          <div>
            <Label htmlFor="cropType" className="text-muted-foreground font-mono text-xs">CROP TYPE</Label>
            {(!initialData || isDuplicate) && plannedCrop && (
              <p className="text-xs text-muted-foreground">Planned crop for {viewingSeason} · {plannedCrop}</p>
            )}
            <Input
              id="cropType"
              name="cropType"
              value={crop}
              onChange={e => setCrop(e.target.value)}
              placeholder="e.g. Corn, Soybeans"
              className="mt-1 bg-muted border-border text-foreground"
            />
            {(!initialData || isDuplicate) && plannedCropMismatch(crop, plannedCrop) && (
              <p role="status" data-testid="planned-crop-mismatch" className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                This differs from the planned crop for {viewingSeason}: {plannedCrop}.
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="plantDate" className="text-muted-foreground font-mono text-xs">PLANT DATE</Label>
            <Input
              id="plantDate"
              name="plantDate"
              type="date"
              value={plantDate}
              onChange={e => setPlantDate(e.target.value)}
              className="mt-1 bg-muted border-border text-foreground"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="intendedUse" className="text-muted-foreground font-mono text-xs">INTENDED USE</Label>
              <Input
                id="intendedUse"
                name="intendedUse"
                value={intendedUse}
                onChange={e => setIntendedUse(e.target.value)}
                placeholder="e.g. Grain"
                className="mt-1 bg-muted border-border text-foreground"
              />
            </div>
            <div>
              <Label htmlFor="plantedAcres" className="text-muted-foreground font-mono text-xs">PLANTED ACRES</Label>
              <Input
                id="plantedAcres"
                name="plantedAcres"
                type="number"
                min="0"
                step="0.01"
                value={acreage}
                onChange={e => setAcreage(e.target.value)}
                className="mt-1 bg-muted border-border text-foreground font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/20">
            <div>
              <Label htmlFor="irrigationPracticeSelect" className="text-muted-foreground font-mono text-xs">IRRIGATION Practice *</Label>
              <Select value={irrigationPractice} onValueChange={(v: any) => setIrrigationPractice(v)}>
                <SelectTrigger id="irrigationPracticeSelect" className="mt-1 bg-muted border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Non-Irrigated">Non-Irrigated (NI)</SelectItem>
                  <SelectItem value="Irrigated">Irrigated (IR)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="producerShare" className="text-muted-foreground font-mono text-xs">PRODUCER SHARE % *</Label>
              <Input
                id="producerShare"
                name="producerShare"
                type="number"
                step="1"
                min="0"
                max="100"
                value={producerShare}
                onChange={e => setProducerShare(e.target.value)}
                className="mt-1 bg-muted border-border text-foreground font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/20">
            <div>
              <Label htmlFor="cropStatusSelect" className="text-muted-foreground font-mono text-xs">FSA STATUS</Label>
              <Select value={cropStatus} onValueChange={(v: NonNullable<PlantRecord['cropStatus']>) => setCropStatus(v)}>
                <SelectTrigger id="cropStatusSelect" className="mt-1 bg-muted border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CROP_STATUS_OPTIONS.map(status => (
                    <SelectItem key={status} value={status}>{status}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {cropStatus === 'Planted' && (
              <div>
                <Label htmlFor="cropSequenceSelect" className="text-muted-foreground font-mono text-xs">CROP SEQUENCE</Label>
                <Select value={cropSequence} onValueChange={(v: NonNullable<PlantRecord['cropSequence']>) => setCropSequence(v)}>
                  <SelectTrigger id="cropSequenceSelect" className="mt-1 bg-muted border-border text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CROP_SEQUENCE_OPTIONS.map(sequence => (
                      <SelectItem key={sequence} value={sequence}>{sequence}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label htmlFor="plantingPattern" className="text-muted-foreground font-mono text-xs">PATTERN</Label>
              <Input
                id="plantingPattern"
                name="plantingPattern"
                value={plantingPattern}
                onChange={e => setPlantingPattern(e.target.value)}
                placeholder="Optional"
                className="mt-1 bg-muted border-border text-foreground"
              />
            </div>
            <div>
              <Label htmlFor="fsaStatusCodeSelect" className="text-muted-foreground font-mono text-xs">578 STATUS CODE</Label>
              <Select value={fsaStatusChoice} onValueChange={(v: FsaStatusChoice) => setFsaStatusChoice(v)}>
                <SelectTrigger id="fsaStatusCodeSelect" className="mt-1 bg-muted border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto ({autoFsaStatusCode || 'blank'})</SelectItem>
                  {FSA_STATUS_CODES.map(code => (
                    <SelectItem key={code} value={code}>{code} - {FSA_STATUS_CODE_LABELS[code]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="pt-2 border-t border-border/20">
            <Label htmlFor="plantMemo" className="text-muted-foreground font-mono text-xs">MEMO</Label>
            <Textarea
              id="plantMemo"
              name="plantMemo"
              value={memo}
              onChange={e => setMemo(e.target.value)}
              placeholder="Optional notes about this planting..."
              className="mt-1 bg-muted border-border text-foreground resize-none"
              rows={2}
            />
          </div>
        </div>
        <DialogFooter className="flex flex-col sm:flex-row gap-2">
          {(!initialData || isDuplicate) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSubmit(true)}
              disabled={(requiresSeedVariety && !seedVariety.trim()) || isSaving}
              className="touch-target flex-grow sm:flex-initial border-plant/30 text-plant hover:bg-plant/10 font-bold h-11 text-xs"
            >
              Save & Log Another
            </Button>
          )}
          <Button
            onClick={() => handleSubmit(false)}
            disabled={(requiresSeedVariety && !seedVariety.trim()) || isSaving}
            className="touch-target flex-grow sm:flex-initial bg-plant text-plant-foreground hover:bg-plant/90 glow-plant font-bold h-11 text-xs"
          >
            {isSaving ? (
              <div className="flex items-center gap-2">
                <Loader2 className="animate-spin" size={16} />
                <span>Saving...</span>
              </div>
            ) : (
              isDuplicate ? 'Log Duplicate' : initialData ? 'Update Record' : 'Log Planting'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
