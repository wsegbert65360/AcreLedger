import { useEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeftRight, Calendar, Hash, Plus, Warehouse, Wheat } from 'lucide-react';
import { toast } from 'sonner';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getLandlordSplitPercent } from '@/lib/cropShare';
import { parseLocalizedNumber } from '@/lib/locale/numbers';
import { native } from '@/lib/native';
import { getLatestForField } from '@/lib/utils';
import { useFarm } from '@/store/farmStore';
import { useAppPreferences } from '@/store/useAppPreferences';
import { Bin } from '@/types/farm';
import { localDateTimeMs, toLocalIsoDate, toLocalTime } from '@/utils/dates';

interface AddGrainModalProps {
    bin: Bin;
    open: boolean;
    onClose: () => void;
}

type AddPath = 'harvest' | 'adjust';

export default function AddGrainModal({ bin, open, onClose }: AddGrainModalProps) {
    const { addGrainMovement, addHarvestWithGrain, fields, harvestRecords, viewingSeason, getBinTotal, session } = useFarm();
    const { preferences } = useAppPreferences(session?.user?.id ?? null);
    const [path, setPath] = useState<AddPath | null>(null);
    const [bushels, setBushels] = useState('');
    const [moisture, setMoisture] = useState('15.0');
    const [date, setDate] = useState(() => toLocalIsoDate(Date.now()));

    const [time, setTime] = useState(() => toLocalTime(Date.now()));

    // Harvest path state
    const [fieldId, setFieldId] = useState('');
    const [crop, setCrop] = useState('');
    const [landlordName, setLandlordName] = useState('');
    const cropEditedRef = useRef(false);
    const landlordNameEditedRef = useRef(false);

    // Adjustment path state (plain inventory movement — not tied to a field harvest)
    const [source, setSource] = useState('');

    // Retry-stable IDs so a failed atomic create can be retried with the same
    // idempotency key instead of orphaning the first attempt (HarvestModal pattern).
    const createIdsRef = useRef<{ harvestId: string; grainMovementId: string } | null>(null);
    const getCreateIds = () => {
        if (!createIdsRef.current) {
            createIdsRef.current = {
                harvestId: crypto.randomUUID(),
                grainMovementId: crypto.randomUUID(),
            };
        }
        return createIdsRef.current;
    };

    const activeFields = useMemo(() => fields.filter(f => !f.deleted_at), [fields]);

    useEffect(() => {
        if (!open) return;
        const now = Date.now();
        setDate(toLocalIsoDate(now));
        setTime(toLocalTime(now));
    }, [open]);

    // Clearing the landlord-name edited flag on selection — not in the prefill
    // effect — lets a typed name survive Back, while picking a field (even the
    // same one again) re-applies that field's landlord.
    const handleFieldSelect = (value: string) => {
        landlordNameEditedRef.current = false;
        setFieldId(value);
    };

    // Prefill crop/landlord from the field until edited.
    useEffect(() => {
        if (!open || path !== 'harvest' || !fieldId) return;
        const field = activeFields.find(f => f.id === fieldId);
        if (!field) return;
        if (!cropEditedRef.current) {
            const suggestedHarvest = getLatestForField(harvestRecords, field.id, 'harvestDate', record => record.seasonYear === viewingSeason);
            setCrop(suggestedHarvest?.crop || field.intendedUse || '');
        }
        if (!landlordNameEditedRef.current) {
            setLandlordName(field.landlordName || '');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, path, fieldId]);

    const reset = () => {
        setPath(null);
        setBushels('');
        setMoisture('15.0');
        setSource('');
        setFieldId('');
        setCrop('');
        setLandlordName('');
        cropEditedRef.current = false;
        landlordNameEditedRef.current = false;
        createIdsRef.current = null;
    };

    const handleClose = () => {
        reset();
        onClose();
    };

    const [isSaving, setIsSaving] = useState(false);

    const parsedBushels = parseLocalizedNumber(bushels, preferences.locale);
    const parsedMoisture = parseLocalizedNumber(moisture, preferences.locale);
    const selectedField = activeFields.find(f => f.id === fieldId);
    const landlordSplit = getLandlordSplitPercent(selectedField) ?? 0;
    // All-season total: an inbound load is checked against physical bin contents.
    const projectedTotal = parsedBushels == null ? null : getBinTotal(bin.id) + parsedBushels;
    const inventoryWarning =
        projectedTotal == null || parsedBushels == null || !(parsedBushels > 0)
            ? null
            : projectedTotal < 0
                ? 'This change would leave negative bin inventory.'
                : projectedTotal > bin.capacity
                    ? 'This change would exceed bin capacity.'
                    : null;

    const invalidMoisture = moisture.trim() !== '' && (parsedMoisture == null || parsedMoisture < 0 || parsedMoisture > 100);
    const sharedNumbersValid = parsedBushels != null
        && parsedBushels > 0
        && parsedMoisture != null && parsedMoisture >= 0 && parsedMoisture <= 100
        && Number.isFinite(localDateTimeMs(date, time));

    const harvestValid = sharedNumbersValid
        && !!fieldId
        && !!crop.trim()
        && Number.isFinite(landlordSplit) && landlordSplit >= 0 && landlordSplit <= 100;

    const adjustValid = sharedNumbersValid;

    const handleSave = async () => {
        const amount = parsedBushels;
        const m = parsedMoisture;
        const ts = localDateTimeMs(date, time);
        if (amount == null || m == null || !sharedNumbersValid || !Number.isFinite(ts)) {
            native.haptic.error();
            return;
        }
        if (inventoryWarning) toast.warning(inventoryWarning);

        if (path === 'harvest') {
            const ls = landlordSplit;
            const field = activeFields.find(f => f.id === fieldId);
            if (!field || !Number.isFinite(ls) || ls < 0 || ls > 100 || !crop.trim()) {
                native.haptic.error();
                return;
            }

            const ids = getCreateIds();
            setIsSaving(true);
            try {
                const success = await addHarvestWithGrain({
                    harvest: {
                        id: ids.harvestId,
                        fieldId: field.id,
                        fieldName: field.name,
                        destination: 'bin',
                        binId: bin.id,
                        bushels: amount,
                        moisturePercent: m,
                        landlordSplitPercent: ls,
                        crop: crop.trim(),
                        landlordName: landlordName.trim() || undefined,
                        harvestDate: date || undefined,
                        timestamp: ts,
                    },
                    grainMovement: {
                        id: ids.grainMovementId,
                        binId: bin.id,
                        binName: bin.name,
                        type: 'in',
                        bushels: amount,
                        moisturePercent: m,
                        sourceFieldName: field.name,
                        timestamp: ts,
                        harvestRecordId: ids.harvestId,
                    },
                });
                if (success) {
                    native.haptic.success();
                    createIdsRef.current = null;
                    handleClose();
                } else {
                    native.haptic.error();
                }
            } catch (_error) {
                native.haptic.error();
            } finally {
                setIsSaving(false);
            }
            return;
        }

        setIsSaving(true);
        try {
            const success = await addGrainMovement({
                binId: bin.id,
                binName: bin.name,
                type: 'in',
                bushels: amount,
                moisturePercent: m,
                timestamp: ts,
                sourceFieldName: source.trim() || undefined,
            });
            if (success) {
                native.haptic.success();
                handleClose();
            } else {
                native.haptic.error();
            }
        } catch (_error) {
            native.haptic.error();
        } finally {
            setIsSaving(false);
        }
    };

    const saveDisabled = isSaving || (path === 'harvest' ? !harvestValid : !adjustValid);

    return (
        <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) handleClose(); }}>
            <DialogContent className="bg-card border-harvest/30 max-w-sm max-h-[90vh] flex flex-col overflow-hidden">
                <DialogHeader className="shrink-0">
                    <DialogTitle className="flex items-center flex-wrap gap-2 text-harvest font-bold text-lg">
                        <div className="flex items-center gap-2">
                            <Plus size={24} className="bg-harvest/20 rounded p-1" />
                            <span>Add Grain — {bin.name}</span>
                        </div>
                        <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-lg bg-harvest/10 text-harvest border border-harvest/20">
                            {viewingSeason} Season
                        </span>
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        Record grain entering a bin as a field harvest or as a plain inventory adjustment.
                    </DialogDescription>
                </DialogHeader>

                {!path ? (
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-4">
                        <p className="text-muted-foreground font-mono text-xs text-center">WHAT IS ENTERING THIS BIN?</p>
                        <div className="grid grid-cols-1 gap-3">
                            <Button
                                onClick={() => setPath('harvest')}
                                className="touch-target h-20 flex-col gap-1.5 bg-muted hover:bg-harvest/20 text-foreground border border-border hover:border-harvest/50"
                                variant="outline"
                            >
                                <Wheat size={22} />
                                <span className="font-mono text-sm">Harvest from field</span>
                                <span className="text-xs text-muted-foreground">Crop is tracked for FSA reports</span>
                            </Button>
                            <Button
                                onClick={() => setPath('adjust')}
                                className="touch-target h-16 flex-col gap-1 bg-muted hover:bg-harvest/20 text-foreground border border-border hover:border-harvest/50"
                                variant="outline"
                            >
                                <ArrowLeftRight size={20} />
                                <span className="font-mono text-sm">Other / inventory adjustment</span>
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-2">
                        {path === 'harvest' && (
                            <>
                                <div>
                                    <Label htmlFor="addHarvestField" className="text-muted-foreground font-mono text-xs">SOURCE FIELD</Label>
                                    <Select value={fieldId} onValueChange={handleFieldSelect}>
                                        <SelectTrigger id="addHarvestField" name="addHarvestField" className="mt-1 bg-muted border-border" autoFocus={!fieldId}>
                                            <SelectValue placeholder="Choose field..." />
                                        </SelectTrigger>
                                        <SelectContent className="bg-popover border-border">
                                            {activeFields.map(f => (
                                                <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <Label htmlFor="addHarvestCrop" className="text-muted-foreground font-mono text-xs">CROP TYPE *</Label>
                                    <Input
                                        id="addHarvestCrop"
                                        name="addHarvestCrop"
                                        value={crop}
                                        onChange={e => { cropEditedRef.current = true; setCrop(e.target.value); }}
                                        placeholder="e.g. Corn, Soybeans"
                                        className="mt-1 bg-muted border-border text-foreground"
                                    />
                                </div>
                            </>
                        )}

                        <div>
                            <Label htmlFor="addBushels" className="text-muted-foreground font-mono text-xs font-bold flex items-center gap-1.5">
                                <Hash size={12} /> BUSHELS *
                            </Label>
                            <Input
                                id="addBushels"
                                name="addBushels"
                                inputMode="decimal"
                                value={bushels}
                                onChange={e => setBushels(e.target.value)}
                                placeholder="e.g. 1000"
                                className="mt-1 bg-muted border-border font-mono focus:ring-harvest"
                                autoFocus={path === 'adjust' || (path === 'harvest' && !!fieldId)}
                            />
                            {inventoryWarning && (
                                <p className="text-xs text-destructive mt-1 font-mono font-bold" role="status">
                                    {inventoryWarning}
                                </p>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <Label htmlFor="addMoisture" className="text-muted-foreground font-mono text-xs font-bold">MOISTURE % *</Label>
                                    <Input
                                        id="addMoisture"
                                        aria-invalid={invalidMoisture}
                                        aria-describedby={invalidMoisture ? 'moisture-error' : undefined}
                                        name="addMoisture"
                                        inputMode="decimal"
                                        value={moisture}
                                        onChange={e => setMoisture(e.target.value)}
                                    className="mt-1 bg-muted border-border font-mono"
                                />
                                {invalidMoisture && <p id="moisture-error" role="alert" className="mt-1 text-xs text-destructive">Enter 0 to 100%.</p>}
                            </div>
                            <div>
                                <Label htmlFor="addDate" className="text-muted-foreground font-mono text-xs font-bold flex items-center gap-1.5">
                                    <Calendar size={12} /> DATE
                                </Label>
                                <Input
                                    id="addDate"
                                    name="addDate"
                                    type="date"
                                    value={date}
                                    onChange={e => setDate(e.target.value)}
                                    className="mt-1 bg-muted border-border font-mono"
                                />
                            </div>
                        </div>

                        <div>
                            <Label htmlFor="addTime" className="text-muted-foreground font-mono text-xs font-bold">TIME</Label>
                            <Input id="addTime" name="addTime" type="time" value={time} onChange={e => setTime(e.target.value)} className="mt-1 bg-muted border-border font-mono" />
                        </div>

                        {path === 'harvest' ? (
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <Label htmlFor="addHarvestLandlordName" className="text-muted-foreground font-mono text-xs">LANDLORD NAME</Label>
                                    <Input
                                        id="addHarvestLandlordName"
                                        name="addHarvestLandlordName"
                                        value={landlordName}
                                        onChange={e => { landlordNameEditedRef.current = true; setLandlordName(e.target.value); }}
                                        placeholder="Optional"
                                        className="mt-1 bg-muted border-border text-foreground"
                                    />
                                </div>
                                <div>
                                    <Label htmlFor="addHarvestLandlordSplit" className="text-muted-foreground font-mono text-xs">LANDLORD %</Label>
                                    <Input
                                        id="addHarvestLandlordSplit"
                                        name="addHarvestLandlordSplit"
                                        inputMode="decimal"
                                        value={landlordSplit}
                                        readOnly
                                        aria-describedby="addHarvestShareHelp"
                                        placeholder="0"
                                        className="mt-1 bg-muted border-border text-foreground"
                                    />
                                    <p id="addHarvestShareHelp" className="text-xs text-muted-foreground">Derived from field producer share.</p>
                                </div>
                            </div>
                        ) : (
                            <div>
                                <Label htmlFor="source" className="text-muted-foreground font-mono text-xs font-bold flex items-center gap-1.5">
                                    <Warehouse size={12} /> SOURCE / FIELD NAME
                                </Label>
                                <Input
                                    id="source"
                                    name="source"
                                    value={source}
                                    onChange={e => setSource(e.target.value)}
                                    placeholder="e.g. Home Place, Storage Unit"
                                    className="mt-1 bg-muted border-border text-foreground"
                                />
                            </div>
                        )}
                    </div>
                )}

                {path && (
                    <DialogFooter className="flex shrink-0 flex-col gap-2 sm:flex-row">
                        <div className="flex w-full gap-2">
                            <Button type="button" variant="outline" onClick={() => setPath(null)} className="touch-target flex-1 border-border text-muted-foreground h-11 text-xs">
                                Back
                            </Button>
                            <Button
                                onClick={handleSave}
                                disabled={saveDisabled}
                                className="touch-target flex-[2] bg-harvest text-white hover:bg-harvest/90 glow-harvest font-bold h-11 text-xs"
                            >
                                {isSaving ? 'Saving...' : path === 'harvest' ? 'Save Harvest' : 'Save Inventory'}
                            </Button>
                        </div>
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}
