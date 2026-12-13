import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Beef, MessageCircle, Settings, Sprout, Tractor, Search, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import SeasonSelect from '@/components/SeasonSelect';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';

import { isAskBookEnabled } from '@/lib/askBookAccess';
import { useAskAcreLedger } from '@/context/AskAcreLedgerContext';
import { useFarm } from '@/store/farmStore';
import FieldList from '@/components/FieldList';
import WeatherBar from '@/components/WeatherWidget';
import FieldManager from '@/components/FieldManager';
import FieldManageModal from '@/components/FieldManageModal';
import CropPlanDialog from '@/components/CropPlanDialog';
import Logo from '@/components/Logo';
import ErrorBoundary from '@/components/ErrorBoundary';
import { canonicalPlannedCrop, getCropColorStyles, getFieldPlantedCrop } from '@/lib/cropColors';
import { buildDisplayFieldAcreMap } from '@/lib/fieldAcreage';
import {
  buildFieldActivityStatusMap,
  parseSearchQuery,
  fieldMatchesQuery,
} from '@/lib/fieldSearch';
import { cn } from '@/lib/utils';
import { term } from '@/lib/locale/terms';
import { useAppPreferences } from '@/store/useAppPreferences';
import { formatMeasurement, roundTo } from '@/utils/numbers';
import type { Field, PlantRecord } from '@/types/farm';
import { isEquipmentUiEnabled } from '@/lib/equipment/feature';
import { localTodayIso, summarizeEquipmentStatus } from '@/lib/equipment';

const Index = () => {
  const {
    farm_id,
    farmName,
    fields: allFields,
    cluAssignments,
    plantRecords,
    sprayRecords,
    fertilizerApplications,
    harvestRecords,
    hayHarvestRecords,
    viewingSeason,
    equipment,
    maintenanceSchedules,
    runsCattle,
    cattleGroups,
    session,
  } = useFarm();
  // Australia pilot: "paddocks" where US screens say "fields".
  const { preferences } = useAppPreferences(session?.user?.id ?? null);
  const { openAsk } = useAskAcreLedger();

  const { rowCrops, pastureHay, totalAcres, cropTotals, cropsByField } = useMemo(() => {
    let total = 0;
    const totals = new Map<string, { label: string; acres: number }>();
    const cropsByField = new Map<string, Set<string>>();
    const displayAcreMap = buildDisplayFieldAcreMap(allFields, cluAssignments);
    const plantingsByField = new Map<string, PlantRecord[]>();
    for (const record of plantRecords) {
      if (record.seasonYear !== viewingSeason || record.deleted_at
        || (record.cropStatus ?? 'Planted') !== 'Planted' || !record.crop?.trim()) continue;
      const plantings = plantingsByField.get(record.fieldId) ?? [];
      plantings.push(record);
      plantingsByField.set(record.fieldId, plantings);
    }

    const rowCrops: Field[] = [];
    const pastureHay: Field[] = [];

    for (const field of allFields) {
      const use = field.intendedUse?.trim() ?? '';
      const useLower = use.toLowerCase();
      const isPastureHay = useLower.includes('pasture') || useLower.includes('hay');
      const displayAcres = displayAcreMap.get(field.id) ?? field.acreage;
      const plannedCrop = canonicalPlannedCrop(field.plannedCrops?.[viewingSeason] ?? '');
      const fallback = plannedCrop || (isPastureHay ? use : 'Unassigned');
      const plantings = plantingsByField.get(field.id) ?? [];
      const cropKeys = new Set<string>();

      const addAcres = (label: string, acres: number) => {
        const key = label.toLowerCase();
        const previous = totals.get(key);
        cropKeys.add(key);
        totals.set(key, { label: previous?.label ?? label, acres: (previous?.acres ?? 0) + acres });
      };

      let firstCropAcres = 0;
      let secondCropAcres = 0;
      for (const record of plantings) {
        if (!Number.isFinite(record.acreage) || record.acreage <= 0) continue;
        addAcres(canonicalPlannedCrop(record.crop ?? ''), record.acreage);
        if (record.cropSequence === 'Second Crop') secondCropAcres += record.acreage;
        else firstCropAcres += record.acreage;
      }

      if (cropKeys.size === 0) {
        const legacyCrop = getFieldPlantedCrop(plantings, field.id, viewingSeason);
        addAcres(canonicalPlannedCrop(legacyCrop ?? '') || fallback, displayAcres);
      } else {
        // A second crop can use the same ground as the first crop.
        const remaining = displayAcres - Math.max(firstCropAcres, secondCropAcres);
        if (roundTo(remaining, 2) > 0) addAcres(fallback, remaining);
      }

      cropsByField.set(field.id, cropKeys);
      total += displayAcres;
      (isPastureHay ? pastureHay : rowCrops).push(field);
    }

    return {
      rowCrops,
      pastureHay,
      totalAcres: roundTo(total, 0),
      cropTotals: [...totals].sort(([, a], [, b]) => b.acres - a.acres),
      cropsByField,
    };
  }, [allFields, cluAssignments, plantRecords, viewingSeason]);

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [cropPlanOpen, setCropPlanOpen] = useState(false);
  const [cropFilter, setCropFilter] = useState<{ season: number; crops: string[] }>({
    season: viewingSeason,
    crops: [],
  });
  const selectedCrops = useMemo(() => {
    if (cropFilter.season !== viewingSeason) return [];
    return cropFilter.crops.filter(crop => cropTotals.some(([available]) => available === crop));
  }, [cropFilter, cropTotals, viewingSeason]);
  if (cropFilter.season !== viewingSeason || selectedCrops.length !== cropFilter.crops.length) {
    setCropFilter({ season: viewingSeason, crops: selectedCrops });
  }
  const [keyboardPadding, setKeyboardPadding] = useState(0);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const scrollSearchIntoView = useCallback(() => {
    requestAnimationFrame(() => {
      searchContainerRef.current?.scrollIntoView({ block: 'end', inline: 'nearest' });
    });
  }, []);

  useEffect(() => {
    if (!searchOpen) {
      setKeyboardPadding(0);
      return;
    }

    const viewport = window.visualViewport;
    if (!viewport) return;

    const update = () => {
      const covered = Math.round(window.innerHeight - viewport.height - viewport.offsetTop);
      setKeyboardPadding(Math.max(0, covered));
    };
    const handleResize = () => {
      update();
      if (searchContainerRef.current?.contains(document.activeElement)) {
        scrollSearchIntoView();
      }
    };

    update();
    viewport.addEventListener('resize', handleResize);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', handleResize);
      viewport.removeEventListener('scroll', update);
    };
  }, [searchOpen, scrollSearchIntoView]);

  useEffect(() => {
    if (keyboardPadding > 0 && searchContainerRef.current?.contains(document.activeElement)) {
      scrollSearchIntoView();
    }
  }, [keyboardPadding, scrollSearchIntoView]);

  const activityMap = useMemo(
    () => buildFieldActivityStatusMap(
      allFields,
      {
        plantRecords,
        sprayRecords,
        fertilizerApplications,
        harvestRecords,
        hayHarvestRecords,
      },
      viewingSeason,
    ),
    [allFields, plantRecords, sprayRecords, fertilizerApplications, harvestRecords, hayHarvestRecords, viewingSeason],
  );

  const parsedQuery = useMemo(() => parseSearchQuery(search), [search]);
  const hasSearch = parsedQuery.nameTerms.length > 0 || parsedQuery.statuses.length > 0;
  const dueEquipmentCount = useMemo(() => equipment.filter(machine =>
    summarizeEquipmentStatus(maintenanceSchedules, machine, localTodayIso()).status !== 'ok'
  ).length, [equipment, maintenanceSchedules]);
  const showEquipmentCard = isEquipmentUiEnabled() && equipment.length > 0;
  const showCattleCard = runsCattle;
  const cattleSummary = useMemo(() => {
    if (!runsCattle) return { groups: 0, head: 0 };
    const live = cattleGroups.filter(group => !group.deleted_at);
    return { groups: live.length, head: live.reduce((sum, group) => sum + group.headCount, 0) };
  }, [cattleGroups, runsCattle]);

  const { filteredRowCrops, filteredPastureHay } = useMemo(() => {
    let rc = rowCrops;
    let ph = pastureHay;

    if (selectedCrops.length > 0) {
      const matchesCrop = (field: Field) => selectedCrops.some(crop => cropsByField.get(field.id)?.has(crop));
      rc = rowCrops.filter(matchesCrop);
      ph = pastureHay.filter(matchesCrop);
    }

    if (hasSearch) {
      rc = rc.filter(f => fieldMatchesQuery(f.name, activityMap.get(f.id), parsedQuery));
      ph = ph.filter(f => fieldMatchesQuery(f.name, activityMap.get(f.id), parsedQuery));
    }

    return {
      filteredRowCrops: rc,
      filteredPastureHay: ph
    };
  }, [rowCrops, pastureHay, selectedCrops, cropsByField, hasSearch, activityMap, parsedQuery]);

  const toggleCrop = (crop: string) => {
    setCropFilter(({ season, crops }) => ({
      season,
      crops: crops.includes(crop) ? crops.filter(selected => selected !== crop) : [...crops, crop],
    }));
  };

  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearch('');
    } else {
      setSearchOpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 shadow-sm backdrop-blur-xl print:hidden">
        <div className="mx-auto grid min-w-0 max-w-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-2.5 sm:flex sm:max-w-3xl sm:flex-row sm:items-center sm:justify-between lg:max-w-6xl lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Logo className="lg:hidden" />
            <div className="hidden min-w-0 flex-col sm:flex">
              <h1 className="truncate text-sm font-bold tracking-tight text-foreground lg:text-xl">{farmName || 'Farm Overview'}</h1>
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <span className="shrink-0 whitespace-nowrap">{allFields.length} {term('fields', preferences.locale)}</span>
                <SeasonSelect className="max-w-[6.5rem] shrink border-none bg-muted/60 px-2 text-xs shadow-none focus:ring-1 focus:ring-primary/30" />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              id="coachmark-add-field"
              onClick={() => setAddOpen(true)}
              aria-label="Add new field"
              className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/10 text-xs font-semibold text-primary shadow-sm transition-all hover:bg-primary/15 active:scale-95 sm:w-auto sm:px-3"
            >
              <Plus size={16} className="text-primary" />
              <span className="hidden sm:inline">Add field</span>
            </button>
            {isAskBookEnabled(farm_id) && <button
              type="button"
              onClick={() => openAsk()}
              aria-label="Ask the book"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-card/70 text-muted-foreground shadow-sm transition-all hover:bg-card hover:text-foreground active:scale-95"
            >
              <MessageCircle size={16} />
            </button>}
            <button
              onClick={() => setManageOpen(true)}
              aria-label="Manage fields"
              className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-card/70 text-xs font-semibold text-muted-foreground shadow-sm transition-all hover:bg-card hover:text-foreground active:scale-95 sm:w-auto sm:px-3"
            >
              <Settings size={16} />
              <span className="hidden sm:inline">Manage</span>
            </button>
          </div>
          <div className="col-span-2 flex min-w-0 items-center justify-between gap-3 text-xs text-muted-foreground sm:hidden">
            <span className="shrink-0 whitespace-nowrap">{allFields.length} {term('fields', preferences.locale)}</span>
            <SeasonSelect className="max-w-[6.5rem] shrink border-none bg-muted/60 px-2 text-xs shadow-none focus:ring-1 focus:ring-primary/30" />
          </div>
        </div>

      </header>
      <main
        className="max-w-lg mx-auto px-4 py-4 space-y-4 sm:max-w-3xl lg:max-w-6xl lg:px-8 lg:py-6"
        style={keyboardPadding > 0 ? { paddingBottom: keyboardPadding } : undefined}
      >
        <div className={cn('grid min-w-0 gap-3', (showEquipmentCard || showCattleCard) && 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]')}>
        <ErrorBoundary>
          <WeatherBar />
        </ErrorBoundary>
        {showCattleCard ? (
          // Two tiles share a row; a lone Cattle tile takes the full width.
          <div className={showEquipmentCard ? 'grid grid-cols-2 gap-2 sm:gap-x-4 xl:gap-x-3' : ''}>
            {showEquipmentCard && (
              <Link
                to="/equipment"
                className="flex min-h-[4.5rem] min-w-0 flex-col justify-center gap-1.5 rounded-2xl border border-border/70 bg-card/75 px-3 py-3 shadow-sm transition hover:border-primary/30"
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-9 w-9 max-[359px]:hidden shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Tractor size={20} /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-bold">Equipment</span><span className="block truncate text-xs text-muted-foreground">{equipment.length} machine{equipment.length === 1 ? '' : 's'}</span></span>
                </span>
                <span className={dueEquipmentCount ? 'text-xs font-bold text-amber-700 dark:text-amber-300' : 'text-xs font-semibold text-emerald-700 dark:text-emerald-300'}>
                  {dueEquipmentCount ? `${dueEquipmentCount} due` : 'All current'}
                </span>
              </Link>
            )}
            <Link
              to="/cattle"
              className={showEquipmentCard
                ? 'flex min-h-[4.5rem] min-w-0 flex-col justify-center gap-1.5 rounded-2xl border border-border/70 bg-card/75 px-3 py-3 shadow-sm transition hover:border-primary/30'
                : 'flex min-h-14 items-center justify-between rounded-2xl border border-border/70 bg-card/75 px-4 py-3 shadow-sm transition hover:border-primary/30'}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="flex h-9 w-9 max-[359px]:hidden shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Beef size={20} /></span>
                <span className="min-w-0"><span className="block truncate text-sm font-bold">Cattle</span><span className="block truncate text-xs text-muted-foreground">{cattleSummary.groups} group{cattleSummary.groups === 1 ? '' : 's'}</span></span>
              </span>
              <span className="text-xs font-semibold text-muted-foreground">{cattleSummary.head} head</span>
            </Link>
          </div>
        ) : showEquipmentCard ? (
            <Link
              to="/equipment"
              className="flex min-h-14 items-center justify-between rounded-2xl border border-border/70 bg-card/75 px-4 py-3 shadow-sm transition hover:border-primary/30"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Tractor size={21} /></span>
                <span><span className="block text-sm font-bold">Equipment</span><span className="block text-xs text-muted-foreground">{equipment.length} machine{equipment.length === 1 ? '' : 's'}</span></span>
              </span>
              <span className={dueEquipmentCount ? 'text-sm font-bold text-amber-700 dark:text-amber-300' : 'text-sm font-semibold text-emerald-700 dark:text-emerald-300'}>
                {dueEquipmentCount ? `${dueEquipmentCount} due` : 'All current'}
              </span>
            </Link>
        ) : null}
        </div>
          <>
            {allFields.length > 0 && (
              <section className="rounded-2xl border border-border/70 bg-card p-3.5 shadow-sm space-y-3 sm:p-5">
                <div className="flex items-center justify-between gap-3 px-0.5">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Your operation · {viewingSeason} · {allFields.length} field{allFields.length === 1 ? '' : 's'}
                    </p>
                    <p className="font-mono text-xl sm:text-2xl font-bold tracking-tight text-foreground">{formatMeasurement(totalAcres, 'Acres')}</p>
                  </div>
                  <button type="button" onClick={() => setCropPlanOpen(true)}
                    className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-3 text-sm font-semibold text-primary hover:bg-primary/15">
                    <Sprout size={16} />
                    Crop Plan
                  </button>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <div className="no-scrollbar flex w-full items-center gap-2 overflow-x-auto py-0.5 pr-6 lg:flex-wrap lg:pr-0">
                      {cropTotals.map(([crop, { label, acres }]) => {
                        const isActive = selectedCrops.includes(crop);
                        const cropStyles = getCropColorStyles(label);
                        return (
                          <button
                            key={crop}
                            type="button"
                            data-crop={cropStyles?.key}
                            aria-pressed={isActive}
                            onClick={() => toggleCrop(crop)}
                            className={cn(
                              'flex h-11 flex-none items-center justify-center whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-all active:scale-95',
                              cropStyles
                                ? (isActive ? cropStyles.chipActive : cropStyles.chip)
                                : isActive
                                  ? 'ring-2 ring-primary bg-primary/10 border-primary/20 text-primary font-black shadow-sm'
                                  : 'bg-background border-border/50 text-muted-foreground hover:bg-muted/50',
                            )}
                          >
                            {label}: {formatMeasurement(acres, 'AC')}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 lg:hidden z-10 w-8 bg-gradient-to-l from-card via-card/60 to-transparent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={toggleSearch}
                    aria-label={searchOpen ? 'Close search' : 'Open search'}
                    aria-pressed={searchOpen}
                    className={`flex h-11 flex-none items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-all active:scale-95 ${searchOpen || hasSearch
                      ? 'ring-2 ring-primary bg-primary/10 border-primary/20 text-primary font-black shadow-sm'
                      : 'bg-background border-border/50 text-muted-foreground hover:bg-muted/50'
                      }`}
                  >
                    <Search size={14} />
                    <span>Search</span>
                  </button>
                </div>
                {searchOpen && (
                  <div ref={searchContainerRef} className="relative mt-1">
                    <Label htmlFor="field-search" className="sr-only">Search fields</Label>
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <Input
                      id="field-search"
                      name="field-search"
                      type="search"
                      inputMode="search"
                      autoComplete="off"
                      placeholder="field name, planted, not sprayed, fertilized…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onFocus={scrollSearchIntoView}
                      className="h-11 pl-9 pr-9"
                      autoFocus
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                        className="absolute right-0 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
            {(hasSearch || selectedCrops.length > 0) && (
              <div className="flex items-center justify-between gap-3">
                <p role="status" className="text-sm font-medium text-muted-foreground">
                  Showing {filteredRowCrops.length + filteredPastureHay.length} of {allFields.length} {term('fields', preferences.locale)}
                </p>
                <button type="button" className="flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-primary hover:bg-primary/10"
                  onClick={() => { setSearch(''); setCropFilter({ season: viewingSeason, crops: [] }); }}>
                  <X size={16} /> Clear filters
                </button>
              </div>
            )}
            {filteredRowCrops.length > 0 && (
              <section className="space-y-2">
                {filteredPastureHay.length > 0 && (
                  <h2 className="px-1 text-sm font-bold tracking-tight text-foreground">Row crops</h2>
                )}
                <ErrorBoundary>
                  <FieldList fields={filteredRowCrops} />
                </ErrorBoundary>
              </section>
            )}

            {filteredPastureHay.length > 0 && (
              <section className="space-y-2 pt-1">
                <h2 className="px-1 text-sm font-bold tracking-tight text-foreground">Pasture & hay</h2>
                <ErrorBoundary>
                  <FieldList fields={filteredPastureHay} />
                </ErrorBoundary>
              </section>
            )}
            {allFields.length === 0 && (
              <div className="text-center py-12 px-4 border-2 border-dashed border-border rounded-xl bg-muted/30">
                <Tractor size={48} className="mx-auto text-muted-foreground/30 mb-4" />
                <h3 className="text-lg font-bold text-foreground mb-1">No fields yet</h3>
                <p className="text-xs text-muted-foreground leading-relaxed max-w-[200px] mx-auto">
                  Tap <Plus size={12} className="inline mx-0.5" /> Add field above to create your first field.
                </p>
              </div>
            )}

            {allFields.length > 0 && filteredRowCrops.length === 0 && filteredPastureHay.length === 0 && (
              <div className="text-center py-12 px-4 border-2 border-dashed border-border rounded-xl bg-muted/30">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {hasSearch ? `No fields match "${search.trim()}".` : 'No fields match the selected crops.'}
                </p>
              </div>
            )}

          </>
      </main>

      <FieldManageModal open={addOpen} onClose={() => setAddOpen(false)} />
      {cropPlanOpen && <CropPlanDialog onClose={() => setCropPlanOpen(false)} />}
      <Sheet open={manageOpen} onOpenChange={(o) => setManageOpen(o)}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Manage Fields</SheetTitle>
            <SheetDescription className="sr-only">
              Add, edit, or delete fields. Deletions can be undone from the toast.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4">
            <FieldManager />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default Index;
