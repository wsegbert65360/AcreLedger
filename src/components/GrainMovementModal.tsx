import { useState, useEffect } from 'react';

import { Warehouse, ArrowUpRight, ArrowDownLeft, Calendar, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { parseLocalizedNumber } from '@/lib/locale/numbers';
import { native } from '@/lib/native';
import { useFarm } from '@/store/farmStore';
import { useAppPreferences } from '@/store/useAppPreferences';
import { GrainMovement } from '@/types/farm';
import { getSignedBushels } from '@/utils/numbers';

interface GrainMovementModalProps {
  open: boolean;
  onClose: () => void;
  /** Must be a fully-formed GrainMovement — this modal is edit-only, unless mode is 'duplicate'. */
  initialData: GrainMovement;
  mode?: 'edit' | 'duplicate';
}

export default function GrainMovementModal({ open, onClose, initialData, mode = 'edit' }: GrainMovementModalProps) {
  const isDuplicate = mode === 'duplicate' && !!initialData;
  const { addGrainMovement, updateGrainMovement, bins, fields, getBinTotal, session, viewingSeason } = useFarm();
  const { preferences } = useAppPreferences(session?.user?.id ?? null);
  const isLinkedHarvest = !!initialData.harvestRecordId;
  const [binId, setBinId] = useState(initialData.binId);
  const [bushels, setBushels] = useState(initialData.bushels.toString());
  const [moisture, setMoisture] = useState(initialData.moisturePercent?.toString() ?? '');
  const [price, setPrice] = useState(initialData.price?.toString() || '');
  const [destination, setDestination] = useState(initialData.destination || '');
  const [sourceField, setSourceField] = useState(initialData.sourceFieldName || '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialData) {
      setBinId(initialData.binId);
      setBushels(initialData.bushels.toString());
      setMoisture(initialData.moisturePercent?.toString() ?? '');
      setPrice(initialData.price?.toString() || '');
      setDestination(initialData.destination || '');
      setSourceField(initialData.sourceFieldName || '');
      setErrors({});
    }
  }, [open, initialData]);

  const bu = (parseLocalizedNumber(bushels, preferences.locale) ?? NaN);
  const optionalMoisture = initialData.type === 'out';
  const m = optionalMoisture && !moisture.trim() ? null : parseLocalizedNumber(moisture, preferences.locale) ?? NaN;
  const isNegativeBushels = !isNaN(bu) && bu < 0;

  const validate = (): boolean => {
    const next: Record<string, string> = {};

    if (!binId) next.binId = 'Select a storage bin.';
    if (!Number.isFinite(bu)) next.bushels = 'Enter a valid number.';
    if (m !== null && (!Number.isFinite(m) || m < 0 || m > 100)) next.moisture = 'Enter a value between 0 and 100.';
    if (price && !Number.isFinite(parseLocalizedNumber(price, preferences.locale) ?? NaN)) next.price = 'Enter a valid price.';

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (isLinkedHarvest) {
      toast.error('This load came from a harvest record. Edit or delete the harvest instead.');
      return;
    }
    if (!validate()) {
      native.haptic.error();
      return;
    }

    const bin = bins.find(b => b.id === binId);
    if (!bin) {
      setErrors({ binId: 'Selected bin no longer exists. Please choose another.' });
      native.haptic.error();
      return;
    }

    const affectedBins = new Set([binId, ...(!isDuplicate ? [initialData.binId] : [])]);
    for (const affectedId of affectedBins) {
      const affectedBin = bins.find(b => b.id === affectedId);
      const projected = getBinTotal(affectedId)
        - (!isDuplicate && initialData.binId === affectedId ? getSignedBushels(initialData) : 0)
        + (binId === affectedId ? getSignedBushels({ type: initialData.type, bushels: bu }) : 0);
      if (projected < 0) toast.warning('This change would leave negative bin inventory.', { description: affectedBin?.name });
      else if (affectedBin && projected > affectedBin.capacity) toast.warning('This change would exceed bin capacity.', { description: affectedBin.name });
    }

    setIsSaving(true);
    try {
      const data = {
        ...initialData,
        binId,
        binName: bin.name,
        bushels: bu,
        moisturePercent: m,
        price: price ? (parseLocalizedNumber(price, preferences.locale) ?? NaN) : undefined,
        destination: destination || undefined,
        sourceFieldName: sourceField || undefined,
      };

      let success = false;
      if (initialData && !isDuplicate) {
        success = await updateGrainMovement(data);
      } else {
        success = await addGrainMovement({
          type: data.type,
          binId: data.binId,
          binName: data.binName,
          bushels: data.bushels,
          moisturePercent: data.moisturePercent,
          price: data.price,
          destination: data.destination,
          sourceFieldName: data.sourceFieldName,
          timestamp: Date.now()
        });
      }

      if (success) {
        native.haptic.success();
        onClose();
      } else {
        native.haptic.error();
      }
    } catch (err) {
      console.error('Update error:', err);
      native.haptic.error();
    } finally {
      setIsSaving(false);
    }
  };

  const fieldClass = (key: string) =>
    `mt-1 bg-muted border-border font-mono text-sm ${errors[key] ? 'border-destructive focus-visible:ring-destructive' : ''}`;

  return (
    <Dialog open={open} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="bg-card border-harvest/30 max-w-sm max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center flex-wrap gap-2 text-harvest font-bold">
            <div className="flex items-center gap-2">
              <Warehouse size={20} />
              <span>{isDuplicate ? 'Duplicate' : 'Edit'} Grain Movement</span>
            </div>
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-lg bg-harvest/10 text-harvest border border-harvest/20">
              {initialData && !isDuplicate ? initialData.seasonYear : viewingSeason} Season
            </span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Edit grain movement record details.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {isLinkedHarvest && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
              This load came from a harvest record. Edit or delete the harvest instead.
            </p>
          )}
          {/* Type Indicator */}
          <div className={`p-3 rounded-lg border flex items-center justify-between ${
            initialData.type === 'in'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400'
          }`}>
            <div className="flex items-center gap-2">
              {initialData.type === 'in' ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
              <span className="font-mono text-sm font-bold uppercase">
                {initialData.type === 'in' ? 'Inventory In' : 'Sale / Out'}
              </span>
            </div>
            <span className="text-xs font-mono opacity-70 italic">
              ID: {initialData.id?.slice(0, 8) ?? '—'}
            </span>
          </div>

          {/* Storage Bin */}
          <div>
            <Label htmlFor="grainStorageBinSelect" className="text-muted-foreground font-mono text-xs font-bold">STORAGE BIN *</Label>
            <Select disabled={isLinkedHarvest} value={binId} onValueChange={(val) => { setBinId(val); setErrors(e => ({ ...e, binId: '' })); }}>
              <SelectTrigger id="grainStorageBinSelect" className={`mt-1 bg-muted border-border font-mono text-xs ${errors.binId ? 'border-destructive' : ''}`}>
                <SelectValue placeholder="Choose bin..." />
              </SelectTrigger>
              <SelectContent>
                {bins.length === 0
                  ? <SelectItem value="__none__" disabled>No bins configured</SelectItem>
                  : bins.map(b => (
                    <SelectItem key={b.id} value={b.id} className="font-mono text-xs">{b.name}</SelectItem>
                  ))
                }
              </SelectContent>
            </Select>
            {errors.binId && <p className="text-xs text-destructive font-mono mt-1">{errors.binId}</p>}
          </div>

          {/* Bushels + Moisture */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="bushels" className="text-muted-foreground font-mono text-xs font-bold">BUSHELS *</Label>
              <Input
                id="bushels"
                name="bushels"
                readOnly={isLinkedHarvest}
                type="text"
                inputMode="decimal"
                value={bushels}
                onChange={e => { setBushels(e.target.value); setErrors(ex => ({ ...ex, bushels: '' })); }}
                className={fieldClass('bushels')}
              />
              {errors.bushels && <p className="text-xs text-destructive font-mono mt-1">{errors.bushels}</p>}
              {/* Negative bushel warning — allowed but flag it clearly */}
              {isNegativeBushels && !errors.bushels && (
                <div className="flex items-center gap-1 mt-1 text-amber-500 dark:text-amber-400">
                  <AlertTriangle size={12} />
                  <p className="text-xs font-mono">Negative — adjustment recorded</p>
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="moisture" className="text-muted-foreground font-mono text-xs font-bold">MOISTURE %{!optionalMoisture && ' *'}</Label>
              <Input
                id="moisture"
                name="moisture"
                readOnly={isLinkedHarvest}
                type="text"
                inputMode="decimal"
                value={moisture}
                onChange={e => { setMoisture(e.target.value); setErrors(ex => ({ ...ex, moisture: '' })); }}
                className={fieldClass('moisture')}
              />
              {errors.moisture && <p className="text-xs text-destructive font-mono mt-1">{errors.moisture}</p>}
            </div>
          </div>

          {/* Type-specific fields */}
          {initialData.type === 'in' ? (
            <div>
              <Label htmlFor="grainSourceFieldSelect" className="text-muted-foreground font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                SOURCE FIELD
              </Label>
              <Select value={sourceField} onValueChange={(val) => setSourceField(val)}>
                <SelectTrigger id="grainSourceFieldSelect" className="mt-1 bg-muted border-border font-mono text-sm">
                  <SelectValue placeholder="Select field name..." />
                </SelectTrigger>
                <SelectContent>
                  {fields.filter(f => !f.deleted_at).map(f => (
                    <SelectItem key={f.id} value={f.name} className="font-mono text-xs">{f.name}</SelectItem>
                  ))}
                  {sourceField && !fields.find(f => f.name === sourceField) && (
                    <SelectItem value={sourceField} className="font-mono text-xs">{sourceField} (Current)</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label htmlFor="destination" className="text-muted-foreground font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                  DESTINATION / BUYER
                </Label>
                <Input
                  id="destination"
                  value={destination}
                  onChange={e => setDestination(e.target.value)}
                  placeholder="e.g. ADM, Cargill"
                  className="mt-1 bg-muted border-border font-mono text-sm"
                />
              </div>
              <div>
                <Label htmlFor="price" className="text-muted-foreground font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                  PRICE PER BUSHEL ($)
                </Label>
                <Input
                  id="price"
                  name="price"
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={e => { setPrice(e.target.value); setErrors(ex => ({ ...ex, price: '' })); }}
                  placeholder="0.00"
                  className={fieldClass('price')}
                />
                {errors.price && <p className="text-xs text-destructive font-mono mt-1">{errors.price}</p>}
              </div>
            </div>
          )}

          {/* Timestamp */}
          {!isDuplicate && (
            <div className="pt-2 border-t border-border/50">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Calendar size={14} />
                <span className="text-xs font-mono uppercase">
                  Recorded: {new Date(initialData.timestamp).toLocaleString()}
                </span>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="pt-2">
          <Button
            onClick={handleSubmit}
            disabled={isLinkedHarvest || isSaving || bins.length === 0}
            className="w-full bg-harvest text-white hover:bg-harvest/90 font-bold glow-harvest"
          >
            {isSaving ? 'Updating...' : (isDuplicate ? 'Log Duplicate' : 'Update Movement Record')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}