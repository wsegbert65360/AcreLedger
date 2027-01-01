import CountyPanel from '@/components/county/CountyPanel';
import { fieldCountySubject } from '@/lib/county/plan';
import { buildCountyIndex, resolveFieldCountyShares } from '@/lib/county/resolve';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Sprout, Leaf, Tractor, ArrowLeft,
  Cloud, MapPin, Droplets, RefreshCw,
  AlertCircle, AlertTriangle, History as HistoryIcon, Wheat, Package,
  FileText, ExternalLink, Info, CheckCircle2, Map as MapIcon
} from 'lucide-react';

import { useFarm } from '@/store/farmStore';
import { useAppPreferences } from '@/store/useAppPreferences';
import { defaultProfileForCountry } from '@/lib/compliance/profiles';
import { PlantRecord, SprayRecord, HarvestRecord, HayHarvestRecord, CustomSprayRecord, FertilizerApplication, TillageRecord } from '@/types/farm';
import { RainService, type RainfallResult } from '@/services/RainService';
import { RainfallDailyService } from '@/services/RainfallDailyService';
import { useEntitlement } from '@/hooks/useEntitlement';
import { isFreeTierLocked, isRainfallPremiumRequiredError } from '@/lib/entitlements';
import { ENTITLEMENT_COPY } from '@/copy/entitlements';
import { fieldHasMapData } from '@/lib/cattle/locations';
import { canonicalPlannedCrop, getPlantedCropColorStyles } from '@/lib/cropColors';
import { getDisplayFieldAcres } from '@/lib/fieldAcreage';
import { resolveFieldRainfallLocation } from '@/lib/fieldLocation';
import { cn } from '@/lib/utils';
import { sprayRecordNeedsReview } from '@/lib/sprayCompliance';
import { generateSprayPDF } from '@/lib/sprayExport';
import { compareWorkDateDesc, formatIsoDate, parseLocalDate } from '@/utils/dates';
import { roundTo } from '@/utils/numbers';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import TractAssignmentFlow from '@/components/TractAssignmentFlow';

import PlantModal from '@/components/PlantModal';
import SprayModal from '@/components/SprayModal';
import HarvestModal from '@/components/HarvestModal';
import HayModal from '@/components/HayModal';
import FertilizerModal from '@/components/FertilizerModal';
import TillageModal from '@/components/TillageModal';
import CustomSprayModal from '@/components/CustomSprayModal';
import SprayTypeChooser from '@/components/SprayTypeChooser';
import Logo from '@/components/Logo';
import ActivityFeed from '@/components/ActivityFeed';
import FieldNotes from '@/components/FieldNotes';
import FieldCattleSummary from '@/components/cattle/FieldCattleSummary';
import FieldBoundaryMap from '@/components/FieldBoundaryMap';
import { ProFeatureNote } from '@/components/settings/ProFeatureNote';

export type ModalType = 'plant' | 'spray' | 'customSpray' | 'harvest' | 'hay' | 'fertilizer' | 'tillage' | null;

type EditingRecordType = PlantRecord | SprayRecord | HarvestRecord | HayHarvestRecord | CustomSprayRecord | FertilizerApplication | TillageRecord | null;

const FIELD_ACTIONS = [
  { id: 'spray', label: 'Log Spray', icon: Cloud, color: 'text-spray', bg: 'bg-spray/10', border: 'border-spray/20' },
  { id: 'plant', label: 'Log Plant', icon: Leaf, color: 'text-plant', bg: 'bg-plant/10', border: 'border-plant/20' },
  { id: 'fertilizer', label: 'Log Fert', icon: Sprout, color: 'text-lime-500', bg: 'bg-lime-500/10', border: 'border-lime-500/20' },
  { id: 'tillage', label: 'Log Till', icon: Tractor, color: 'text-orange-600', bg: 'bg-orange-600/10', border: 'border-orange-600/20' },
  { id: 'harvest', label: 'Log Harvest', icon: Wheat, color: 'text-harvest', bg: 'bg-harvest/10', border: 'border-harvest/20' },
  { id: 'hay', label: 'Log Hay', icon: Package, color: 'text-orange-500', bg: 'bg-orange-500/10', border: 'border-orange-500/20' },
] as const;

export default function FieldDetailScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const {
    session,
    fields,
    plantRecords,
    sprayRecords,
    harvestRecords,
    hayHarvestRecords,
    customSprayRecords,
    fertilizerApplications,
    tillageRecords,
    cluAssignments,
    countyAssignments = [],
    fsaTracts,
    viewingSeason,
    farmName,
    farm_id,
  } = useFarm();
  const { preferences } = useAppPreferences(session?.user?.id);
  const complianceProfile = defaultProfileForCountry(preferences.country);
  const field = useMemo(() => fields.find(f => f.id === id), [fields, id]);
  const displayFieldAcres = useMemo(
    () => field ? roundTo(getDisplayFieldAcres(field, cluAssignments), 0) : 0,
    [field, cluAssignments]
  );

  const [rainStats, setRainStats] = useState<RainfallResult | null>(null);

  const [rainError, setRainError] = useState<string | null>(null);
  // Pro restriction is not a failed load. It uses the calm notice, not rainError.
  const [rainRestricted, setRainRestricted] = useState(false);
  const [fetchingRain, setFetchingRain] = useState(false);
  const [modal, setModal] = useState<ModalType>(null);
  const [isCluDialogOpen, setIsCluDialogOpen] = useState(false);
  const [showSprayChooser, setShowSprayChooser] = useState(false);

  const countySubject = useMemo(() => (field ? fieldCountySubject(field) : null), [field]);
  const effectiveCounties = useMemo(
    () => (field ? resolveFieldCountyShares(field, cluAssignments, buildCountyIndex(countyAssignments)) : undefined),
    [field, cluAssignments, countyAssignments],
  );

  const fieldClus = useMemo(() => {
    return cluAssignments.filter(a => a.fieldId === id && !a.deletedAt);
  }, [cluAssignments, id]);

  const fieldCroplandAcres = useMemo(() => {
    return fieldClus.filter(a => a.landUse === 'cropland').reduce((sum, a) => sum + a.acres, 0);
  }, [fieldClus]);

  const fieldNonCroplandAcres = useMemo(() => {
    return fieldClus.filter(a => a.landUse === 'non_cropland').reduce((sum, a) => sum + a.acres, 0);
  }, [fieldClus]);
  const [editingRecord, setEditingRecord] = useState<EditingRecordType>(null);
  const [editingMode, setEditingMode] = useState<'edit' | 'duplicate'>('edit');
  const fetchingRainRef = useRef(false);
  const inFlightRainFetchKeyRef = useRef<string | null>(null);
  const lastSuccessfulRainFetchKeyRef = useRef<string | null>(null);
  const fieldRef = useRef(field);
  const fieldClusRef = useRef(fieldClus);
  const fsaTractsRef = useRef(fsaTracts);
  fieldRef.current = field;
  fieldClusRef.current = fieldClus;
  fsaTractsRef.current = fsaTracts;
  const fieldCluNumbersKey = (field?.cluNumbers ?? []).filter(Boolean).sort().join('|');
  const fieldAssignmentLocationKey = fieldClus
    .map(assignment => `${assignment.tractKey}:${assignment.cluNumber}:${assignment.deletedAt ?? ''}`)
    .sort()
    .join('|');
  const fsaTractLocationKey = fsaTracts
    .filter(tract => !tract.deletedAt)
    .map(tract => `${tract.tractKey}:${tract.featureCount}:${tract.importedAt}`)
    .sort()
    .join('|');

  const unifiedRecords = useMemo(() => {
    if (!field) return [];
    const all = [
      ...plantRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'plant' as const, data: r })),
      ...sprayRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'spray' as const, data: r })),
      ...harvestRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'harvest' as const, data: r })),
      ...hayHarvestRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'hay' as const, data: r })),
      ...customSprayRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'customSpray' as const, data: r })),
      ...fertilizerApplications.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'fertilizer' as const, data: r })),
      ...tillageRecords.filter(r => r.fieldId === field.id && r.seasonYear === viewingSeason).map(r => ({ type: 'tillage' as const, data: r })),
    ];
    return all.sort((a, b) => compareWorkDateDesc(a.data, b.data));
  }, [field, plantRecords, sprayRecords, harvestRecords, hayHarvestRecords, customSprayRecords, fertilizerApplications, tillageRecords, viewingSeason]);

  const latestActivity = unifiedRecords[0];

  const latestPlanting = useMemo(() =>
    plantRecords
      .filter(r => r.fieldId === field?.id && r.seasonYear === viewingSeason)
      .sort(compareWorkDateDesc)[0]
  , [plantRecords, field?.id, viewingSeason]);

  const latestSpray = useMemo(() =>
    sprayRecords
      .filter(r => r.fieldId === field?.id && r.seasonYear === viewingSeason)
      .sort(compareWorkDateDesc)[0]
  , [sprayRecords, field?.id, viewingSeason]);

  const crop = latestPlanting?.crop || field?.intendedUse || 'No Crop Logged';
  const plannedCrop = canonicalPlannedCrop(field?.plannedCrops?.[viewingSeason] ?? '');
  const cropStyles = getPlantedCropColorStyles(latestPlanting?.crop);

  const fmtRain = (val: number | undefined | null) =>
    val != null ? val.toFixed(2) : '—';

  const daysSinceSpray = useMemo(() => {
    if (!latestSpray?.sprayDate) return null;
    const sprayDay = parseLocalDate(String(latestSpray.sprayDate).split('T')[0]);
    if (isNaN(sprayDay.getTime())) return null;
    const diff = Date.now() - sprayDay.getTime();
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  }, [latestSpray]);

  const { entitlement } = useEntitlement();
  const rainLocked = isFreeTierLocked(entitlement);
  const rainLockedRef = useRef(rainLocked);
  rainLockedRef.current = rainLocked;
  const farmIdRef = useRef(farm_id);
  farmIdRef.current = farm_id;

  const handleFetchRain = useCallback(async (signal?: AbortSignal, force = false) => {
    const currentField = fieldRef.current;
    if (!currentField?.id || fetchingRainRef.current) return;

    fetchingRainRef.current = true;
    setFetchingRain(true);
    setRainError(null);

    let fetchKey: string | null = null;
    try {
      const location = await resolveFieldRainfallLocation(
        currentField,
        fieldClusRef.current,
        fsaTractsRef.current,
      );
      if (signal?.aborted) return;

      fetchKey = JSON.stringify({
        fieldId: currentField.id,
        lat: location.lat,
        lng: location.lng,
        boundary: location.boundary ?? null,
        locationSource: location.source,
        plantDate: latestPlanting?.plantDate || '',
        sprayDate: latestSpray?.sprayDate || '',
        daily: rainLockedRef.current,
      });
      if (!force && lastSuccessfulRainFetchKeyRef.current === fetchKey) return;
      if (inFlightRainFetchKeyRef.current === fetchKey) return;
      inFlightRainFetchKeyRef.current = fetchKey;

      // Paid / not enforced / still loading: the live Rain API, unchanged.
      // Locked free farms read daily totals via get_field_rainfall_daily.
      // farm_rainfall_field_ids is a positive hint (slots that still have
      // coordinates). A miss still calls the daily RPC: a stored slot whose
      // lat/lng were cleared is omitted from that list but still authorized.
      // PT402 / HTTP 402 from the daily RPC is the Pro restriction (calm
      // notice, not an error). Older servers still send P0402. A failed slot
      // lookup still calls the daily RPC.
      let data: RainfallResult;
      if (rainLockedRef.current) {
        const farmId = farmIdRef.current;
        if (farmId) {
          try {
            await RainfallDailyService.getFreeSlotFieldIds(farmId);
            if (signal?.aborted) return;
          } catch {
            if (signal?.aborted) return;
          }
        }
        if (signal?.aborted) return;
        try {
          data = await RainfallDailyService.fetchRainfallFromDaily({
            fieldId: currentField.id,
            sincePlantingDate: latestPlanting?.plantDate,
            sinceLastSprayDate: latestSpray?.sprayDate,
          });
        } catch (dailyErr: unknown) {
          if (signal?.aborted) return;
          if (isRainfallPremiumRequiredError(dailyErr)) {
            setRainRestricted(true);
            setRainError(null);
            setRainStats(null);
            return;
          }
          throw dailyErr;
        }
      } else {
        data = await RainService.fetchComprehensiveRainfall({
          fieldId: currentField.id,
          lat: location.lat,
          lng: location.lng,
          boundary: location.boundary,
          sincePlantingDate: latestPlanting?.plantDate,
          sinceLastSprayDate: latestSpray?.sprayDate,
          signal
        });
      }
      if (!signal?.aborted) {
        setRainStats(data);
        setRainRestricted(false);
        lastSuccessfulRainFetchKeyRef.current = fetchKey;
      }
    } catch (err: any) {
      if (err.name === 'AbortError' || signal?.aborted) return;
      if (isRainfallPremiumRequiredError(err)) {
        setRainRestricted(true);
        setRainError(null);
        setRainStats(null);
        return;
      }
      console.error('[FieldDetail] Rain fetch error:', err);
      setRainRestricted(false);
      setRainError(err.message || 'Could not load rainfall data.');
    } finally {
      if (fetchKey && inFlightRainFetchKeyRef.current === fetchKey) {
        inFlightRainFetchKeyRef.current = null;
      }
      fetchingRainRef.current = false;
      if (!signal?.aborted) {
        setFetchingRain(false);
      }
    }
  }, [
    field?.id,
    field?.lat,
    field?.lng,
    field?.boundary,
    field?.fsaFarmNumber,
    field?.fsaTractNumber,
    fieldCluNumbersKey,
    fieldAssignmentLocationKey,
    fsaTractLocationKey,
    latestPlanting?.plantDate,
    latestSpray?.sprayDate,
    rainLocked,
    farm_id,
  ]);

  useEffect(() => {
    if (!field?.id) return;
    const controller = new AbortController();
    handleFetchRain(controller.signal);
    return () => {
      controller.abort();
      fetchingRainRef.current = false;
    };
  }, [field?.id, handleFetchRain]);

  const location = useLocation();
  useEffect(() => {
    if (location.hash === '#planting') setModal('plant');
    if (location.hash === '#spraying') setModal('spray');
    if (location.hash === '#fertilizer') setModal('fertilizer');
    if (location.hash === '#tillage') setModal('tillage');
  }, [location.hash]);

  if (!field) return <div className="p-8 text-center text-muted-foreground">Field not found</div>;

  const rainFootnote = !rainStats
    ? ''
    : rainStats.dailyReadingDate !== undefined
      ? (rainStats.dailyReadingDate
          ? `Daily reading through ${rainStats.dailyReadingDate} at 8 AM CT`
          : 'No reading')
      : rainStats.periodEndUtc
        ? `Last synced: ${new Date(rainStats.periodEndUtc).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : '';

  const handleEdit = (type: ModalType, record: Exclude<EditingRecordType, null>) => {
    setEditingRecord(record);
    setEditingMode('edit');
    setModal(type);
  };

  const handleDuplicate = (type: ModalType, record: Exclude<EditingRecordType, null>) => {
    setEditingRecord(record);
    setEditingMode('duplicate');
    setModal(type);
  };

  const closeModal = () => {
    setModal(null);
    setEditingRecord(null);
    setEditingMode('edit');
  };

  const hasFieldMapData = fieldHasMapData(field, cluAssignments);

  return (
    <div className="min-h-screen bg-background pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border p-4">
        <div className="max-w-lg mx-auto flex items-center justify-between lg:max-w-5xl lg:px-8">
          <button onClick={() => navigate(-1)} aria-label="Go back" className="p-2 -ml-2 rounded-full hover:bg-muted transition-colors">
            <ArrowLeft size={24} />
          </button>
          <Logo className="h-8" />
          <div className="w-10" />
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-6 lg:max-w-5xl lg:px-8">
        <section className="space-y-1">
          <div className="flex items-baseline justify-between">
            <h1 className="text-3xl font-black text-foreground tracking-tight">{field.name}</h1>
            <span className="text-sm font-bold text-muted-foreground uppercase tracking-wider">{displayFieldAcres} ac</span>
          </div>
          <div className="flex flex-wrap gap-2 items-center text-muted-foreground">
            <div
              data-crop={cropStyles?.key}
              className={cn(
                'flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-bold uppercase tracking-tight border',
                cropStyles ? cropStyles.pill : 'bg-muted text-muted-foreground border-transparent',
              )}
            >
              <Sprout size={12} className={cropStyles ? 'text-current' : 'text-primary'} />
              {crop}
            </div>
            {(field.fsaFarmNumber || field.fsaTractNumber) && (
              <div className="text-xs text-muted-foreground">
                FSA: {field.fsaFarmNumber || '—'} / {field.fsaTractNumber || '—'} / {field.fsaFieldNumber || '—'}
              </div>
            )}
          </div>
          {rainLocked && (
            <p className="text-xs font-medium text-muted-foreground italic">
              Rainfall updated daily at 8:00 AM
            </p>
          )}
        </section>

        {hasFieldMapData && (
          <section>
            <FieldBoundaryMap fieldId={field.id} />
          </section>
        )}

        {countySubject && (
          <section className="bg-card border border-border rounded-2xl p-4 shadow-sm">
            <CountyPanel subject={countySubject} notes={field.notes} effective={effectiveCounties} />
          </section>
        )}

        <section className="space-y-3">
          <div className="grid grid-cols-3 lg:grid-cols-6 gap-2">
            {FIELD_ACTIONS.map((action) => (
              <button
                key={action.id}
                onClick={() => {
                  setEditingRecord(null);
                  if (action.id === 'spray') setShowSprayChooser(true);
                  else setModal(action.id as ModalType);
                }}
                className="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-card border border-border shadow-sm transition-transform active:scale-95"
              >
                <div className={`p-2 rounded-xl ${action.bg} ${action.color}`}>
                  <action.icon size={20} />
                </div>
                <span className="text-xs font-semibold text-muted-foreground">{action.label.replace('Log ', '')}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              const el = document.getElementById('history-section');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-muted text-muted-foreground text-sm font-semibold hover:bg-muted/80 transition-colors"
          >
            <HistoryIcon size={14} />
            View Full History
          </button>
        </section>

        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 pb-2">
          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="p-1.5 rounded-lg bg-spray/10 text-spray">
                <Droplets size={16} />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-tighter">Rainfall</span>
            </div>
            <div className="space-y-1">
              <div className="text-2xl font-black text-foreground leading-none">
                {fetchingRain && !rainStats ? (
                  <span className="text-muted-foreground animate-pulse">...</span>
                ) : (
                  `${fmtRain(rainStats?.['24h'])}"`
                )}
              </div>
              <div className="text-xs text-muted-foreground font-medium">
                7D: <span className="text-foreground font-bold">{fmtRain(rainStats?.['7d'])}"</span>
              </div>
              <div className="text-xs text-muted-foreground font-medium truncate">
                Plant: <span className="text-foreground font-bold">{fmtRain(rainStats?.sincePlanting)}"</span>
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="p-1.5 rounded-lg bg-spray/10 text-spray">
                <Cloud size={16} />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-tighter">Spray</span>
            </div>
            <div className="space-y-1">
              <div className="text-xl font-black text-foreground leading-tight">
                {daysSinceSpray === null ? 'None' : daysSinceSpray === 0 ? 'Today' : `${daysSinceSpray}d ago`}
              </div>
              <div className="text-xs text-muted-foreground font-medium truncate">
                Rain: <span className="text-foreground font-bold">{fmtRain(rainStats?.sinceLastSpray)}"</span>
              </div>
              <div className="text-xs text-muted-foreground font-medium truncate italic h-4">
                {latestSpray?.products?.[0]?.product || 'No product'}
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="p-1.5 rounded-lg bg-harvest/10 text-harvest">
                <HistoryIcon size={16} />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-tighter">Latest</span>
            </div>
            <div className="space-y-1">
              <div className="text-lg font-black text-foreground capitalize leading-tight">
                {latestActivity?.type || 'No Activity'}
              </div>
              <div className="text-xs text-muted-foreground font-medium">
                {latestActivity ? (() => {
                  const d = latestActivity.data as any;
                  const dateVal = d.date || d.plantDate || d.sprayDate || d.harvestDate || '';
                  return formatIsoDate(dateVal) || '—';
                })() : '—'}
              </div>
              <div className="text-xs text-muted-foreground font-medium truncate">
                {latestActivity ? (latestActivity.data as any).startTime ? `Started @ ${(latestActivity.data as any).startTime}` : '—' : '—'}
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Leaf size={16} />
              </div>
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-tighter">Crop</span>
            </div>
            <div className="space-y-1">
              <div className="text-lg font-black text-foreground leading-tight truncate">
                {!latestPlanting && plannedCrop ? plannedCrop : (crop || 'Fallow')}
              </div>
              <div className={cn(
                'text-xs text-muted-foreground font-medium',
                !latestPlanting && plannedCrop ? 'whitespace-normal leading-tight' : 'truncate',
              )}>
                {!latestPlanting && plannedCrop
                  ? `Planned for ${viewingSeason} · Not planted`
                  : latestPlanting?.plantDate
                    ? `Set ${formatIsoDate(latestPlanting.plantDate)}`
                    : 'Not planted'}
              </div>
              <div className="text-xs text-muted-foreground font-medium truncate italic h-4">
                {latestPlanting?.seedVariety || ''}
              </div>
            </div>
          </div>
        </section>

        {latestSpray && (
          <section className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Cloud size={16} className="text-spray" />
                Latest Spray
              </h3>
              {sprayRecordNeedsReview(latestSpray) ? (
                <div className="flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={12} />
                  Needs review
                </div>
              ) : (
                <div className="flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                  <CheckCircle2 size={12} />
                  Compliant
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Application Date</label>
                <div className="text-sm font-bold text-foreground">
                  {formatIsoDate(latestSpray.sprayDate) || '—'}
                </div>
                <div className="text-xs text-muted-foreground">{latestSpray.startTime} - {latestSpray.endTime}</div>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Rain Since Spray</label>
                <div className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <Droplets size={14} className="text-spray" />
                  {fmtRain(rainStats?.sinceLastSpray)}"
                </div>
              </div>
              <div className="col-span-2">
                <div className="flex flex-wrap gap-1.5">
                  {latestSpray.products?.map((p, idx) => (
                    <div key={idx} className="flex flex-col gap-0.5 px-2 py-1 rounded bg-muted">
                      <span className="text-xs font-bold text-foreground">
                        {p.product} ({p.rate} {p.rateUnit})
                      </span>
                      {p.activeIngredients && (
                        <span className="text-xs font-mono text-muted-foreground italic leading-none pb-0.5">
                          {p.activeIngredients}
                        </span>
                      )}
                    </div>
                  )) || <span className="text-muted-foreground text-xs">No products logged</span>}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Target Pest</label>
                <div className="text-sm font-bold text-foreground truncate">{latestSpray.targetPest || 'General'}</div>
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-border/70">
              <button
                onClick={() => handleEdit('spray', latestSpray)}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-muted text-muted-foreground text-sm font-semibold hover:bg-muted/80 transition-colors"
              >
                <FileText size={14} />
                View Record
              </button>
              <button
                onClick={() => generateSprayPDF([latestSpray], farmName, { fields: field ? [field] : [], cluAssignments, profile: complianceProfile })}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-spray/10 text-spray text-sm font-semibold hover:bg-spray/20 transition-colors"
              >
                <ExternalLink size={14} />
                Export PDF
              </button>
            </div>
          </section>
        )}

        <section id="history-section" className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <HistoryIcon size={16} className="text-muted-foreground" />
              Field History
            </h3>
            <button
              onClick={() => navigate('/activity')}
              className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
            >
              View All Activity
            </button>
          </div>

          <div className="bg-card border border-border rounded-2xl p-2 shadow-sm">
            <ActivityFeed
              records={unifiedRecords.slice(0, 8)}
              year={viewingSeason}
              onEdit={handleEdit}
              onDuplicate={handleDuplicate}
              hideHeader
            />
            {unifiedRecords.length > 8 && (
              <button
                onClick={() => navigate('/activity')}
                className="w-full py-4 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
              >
                + {unifiedRecords.length - 8} more activities
              </button>
            )}
            {unifiedRecords.length === 0 && (
              <div className="py-12 text-center space-y-2">
                <div className="p-3 rounded-full bg-muted w-fit mx-auto text-muted-foreground">
                  <HistoryIcon size={24} />
                </div>
                <p className="text-xs font-medium text-muted-foreground">No activity logged for this season</p>
              </div>
            )}
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Droplets size={16} className="text-spray" />
              Rainfall Summary
            </h3>
            <button
              onClick={() => handleFetchRain(undefined, true)}
              disabled={fetchingRain}
              className="p-2 rounded-lg hover:bg-muted transition-colors disabled:opacity-30"
            >
              <RefreshCw size={16} className={`${fetchingRain ? 'animate-spin' : ''} text-muted-foreground`} />
            </button>
          </div>

          {rainRestricted ? (
            <ProFeatureNote title={ENTITLEMENT_COPY.rainfallLocked} testId="rainfall-pro-notice" />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { label: rainStats?.dailyReadingDate !== undefined ? 'Latest day' : '24 Hours', value: fmtRain(rainStats?.['24h']), unit: '"' },
                  { label: '72 Hours', value: fmtRain(rainStats?.['72h']), unit: '"' },
                  { label: '7 Days', value: fmtRain(rainStats?.['7d']), unit: '"' },
                  { label: 'Planted', value: fmtRain(rainStats?.sincePlanting), sub: 'Since', unit: '"' },
                  { label: 'Sprayed', value: fmtRain(rainStats?.sinceLastSpray), sub: 'Since', unit: '"' },
                  { label: 'Season', value: rainStats?.periodEndUtc ? (() => {
                    const start = latestPlanting?.plantDate
                      ? parseLocalDate(String(latestPlanting.plantDate).split('T')[0])
                      : new Date(viewingSeason, 2, 1);
                    if (isNaN(start.getTime())) return '—';
                    const days = Math.floor((Date.now() - start.getTime()) / 86_400_000);
                    return `${days}d`;})() : '—', unit: '' },
                ].map((stat, i) => (
                  <div key={i} className="p-3 rounded-2xl bg-muted/50 border border-border/60">
                    <div className="text-xs font-semibold text-muted-foreground mb-1 leading-none">{stat.sub ? `${stat.sub} ${stat.label}` : stat.label}</div>
                    <div className="text-xl font-black font-mono text-foreground leading-none">
                      {stat.value}
                      {stat.value !== '—' ? stat.unit : ''}
                    </div>
                  </div>
                ))}
              </div>

              {rainError && (
                <div className="flex gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3" role="alert">
                  <AlertCircle size={14} className="shrink-0 text-destructive" />
                  <p className="text-xs font-medium leading-tight text-destructive">{rainError}</p>
                </div>
              )}

              {(rainFootnote || rainStats?.dataWarning) && (
                <div className="flex flex-col gap-2 text-xs text-muted-foreground font-medium bg-muted/50 p-2 rounded-lg">
                  {rainFootnote && (
                    <div className="flex items-center gap-2">
                      <Info size={12} />
                      {rainFootnote}
                    </div>
                  )}
                  {rainStats?.dataWarning && (
                    <div className="flex items-start gap-2 text-amber-600 dark:text-amber-400 font-bold uppercase tracking-tighter bg-amber-500/10 p-1.5 rounded border border-amber-500/20">
                      <AlertCircle size={12} className="mt-0.5 animate-pulse" />
                      <span className="leading-tight">{rainStats.dataWarning}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <section className="bg-card border border-border rounded-2xl p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary shrink-0">
                <MapIcon size={14} />
              </div>
              <div className="text-xs min-w-0">
                <div className="font-bold text-foreground truncate">
                  {fieldClus.length > 0
                    ? `${fieldClus.length} CLU${fieldClus.length === 1 ? '' : 's'} assigned`
                    : 'No CLUs assigned'}
                </div>
                {fieldClus.length > 0 ? (
                  <div className="text-muted-foreground font-medium">
                    {roundTo(fieldCroplandAcres, 1)} ac cropland · {roundTo(fieldNonCroplandAcres, 1)} ac non-crop
                  </div>
                ) : (
                  <div className="text-muted-foreground font-medium">
                    Import FSA tracts to assign boundaries
                  </div>
                )}
              </div>
            </div>
            <Button
              onClick={() => setIsCluDialogOpen(true)}
              variant="outline"
              size="sm"
              className="h-11 shrink-0 px-3 text-xs font-bold"
            >
              {fieldClus.length > 0 ? 'Manage' : 'Assign'}
            </Button>
          </div>
        </section>

        <section className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <MapPin size={16} className="text-primary" />
            Field Details
          </h3>

          <div className="grid grid-cols-2 gap-y-4 text-xs">
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Acreage</label>
              <div className="font-bold text-foreground">{displayFieldAcres} Plantable Acres</div>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Location</label>
              <div className="font-mono text-xs text-foreground">{field.lat != null ? field.lat.toFixed(4) : '—'}, {field.lng != null ? field.lng.toFixed(4) : '—'}</div>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Irrigation</label>
              <div className="font-bold text-foreground">{field.irrigationPractice || 'Non-Irrigated'}</div>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Intended Use</label>
              <div className="font-bold text-foreground">{field.intendedUse || 'Cash Grain'}</div>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-0.5">Share %</label>
              <div className="font-bold text-foreground">{field.producerShare ?? 100}% Producer</div>
            </div>
          </div>

          <FieldCattleSummary fieldId={field.id} />

          <div className="pt-4 border-t border-border/70">
            <FieldNotes key={field.id} field={field} showFsaCountyHint={complianceProfile !== 'au-apvma'} />
          </div>
        </section>

      </main>

      <SprayTypeChooser
        open={showSprayChooser}
        field={field}
        userPrefix={session?.user?.id ?? null}
        onChoose={(type) => { setShowSprayChooser(false); setModal(type); }}
        onCancel={() => setShowSprayChooser(false)}
      />

      {modal === 'plant' && (
        <PlantModal field={field} open initialData={editingRecord ? editingRecord as PlantRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'spray' && (
        <SprayModal field={field} open initialData={editingRecord ? editingRecord as SprayRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'customSpray' && (
        <CustomSprayModal field={field} open initialData={editingRecord ? editingRecord as CustomSprayRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'harvest' && (
        <HarvestModal field={field} open initialData={editingRecord ? editingRecord as HarvestRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'hay' && (
        <HayModal field={field} open initialData={editingRecord ? editingRecord as HayHarvestRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'fertilizer' && (
        <FertilizerModal field={field} open initialData={editingRecord ? editingRecord as FertilizerApplication : undefined} mode={editingMode} onClose={closeModal} />
      )}
      {modal === 'tillage' && (
        <TillageModal field={field} open initialData={editingRecord ? editingRecord as TillageRecord : undefined} mode={editingMode} onClose={closeModal} />
      )}

      <Dialog open={isCluDialogOpen} onOpenChange={setIsCluDialogOpen}>
        <DialogContent className="max-w-2xl h-[80vh] p-0 flex flex-col gap-0">
          <DialogHeader className="p-4 pb-0 shrink-0">
            <DialogTitle>FSA Tract Management</DialogTitle>
            <DialogDescription>
              Import FSA tract JSON files and assign CLU polygons to your fields.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0">
            <TractAssignmentFlow initialFieldId={field.id} onDone={() => setIsCluDialogOpen(false)} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
