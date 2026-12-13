import { useState, useMemo, useRef, useEffect, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { FileText, Printer, History as HistoryIcon, Send } from 'lucide-react';
import { toast } from 'sonner';

import { usePendingDeletes } from '@/context/useDeletions';
import { useFarm } from '@/store/farmStore';
import { useEntitlement } from '@/hooks/useEntitlement';
import { useFsaOperator } from '@/hooks/useFsaOperator';
import { isFreeTierLocked, isPaidReport, type Entitlement } from '@/lib/entitlements';
import { withAuthorizedReportExport } from '@/lib/authorizeReportExport';
import { supabase } from '@/lib/supabase';
import SeasonSelect from '@/components/SeasonSelect';
import FsaPlantReport from '@/components/reports/FsaPlantReport';
import SprayAuditReport from '@/components/reports/SprayAuditReport';
import FertilizerReport from '@/components/reports/FertilizerReport';
import InsuranceProductionReport from '@/components/reports/InsuranceProductionReport';
import { buildCountyReportContext } from '@/lib/county/reportContext';
import HaySummaryReport from '@/components/reports/HaySummaryReport';
import LandlordSummaryReport from '@/components/reports/LandlordSummaryReport';
import { ReportPlanLoading, ReportPreview, type ReportPreviewRow } from '@/components/reports/ReportPreview';
import WorkRequestsTab from './workRequests/WorkRequestsTab';
import { loadBundledFsaTracts, mergeBundledFsaTracts } from '@/lib/bundledFsaTracts';
import { LANDLORD_ACTIVITY_LABELS, isBaleOnly, buildFsa578Rows, buildInsuranceProductionReport, calculateFsa578PlantedAcreTotals, generateMissouriLog, exportFsa578Data, exportInsuranceProductionCsv, exportInsuranceProductionPdf, exportFertilizerData, generateLandlordSummary, generateLandlordSummaryCSV, getFieldLandlordNames, exportToPdf, exportOwnerSummaryPdf, exportFsa578WorksheetPdf, validateFsa578Rows } from '@/lib/complianceReports';
import { downloadFile } from '@/lib/downloadFile';
import { sanitizeNativeFileName } from '@/lib/native';
import { exportCustomSpray } from '@/lib/customSprayReport';
import CalendarYearReport from '@/components/reports/CalendarYearReport';
import { generateSprayPDF } from '@/lib/sprayExport';
import SyncStatusIndicator from '@/components/SyncStatusIndicator';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ACTIVITY_ICONS, ACTIVITY_TEXT_COLORS } from '@/lib/activityIcons';
import { formatIsoDate, getWorkDateMs, toLocalIsoDate } from '@/utils/dates';
import { roundTo } from '@/utils/numbers';
import { formatSprayProductTotal } from '@/utils/unitConversion';
import { knownFarmName } from '@/lib/farmDisplayName';
import { getEffectiveSprayTreatedAcres } from '@/lib/fieldAcreage';
import { areaForProductTotal, effectiveTreatedAreaUnit } from '@/lib/sprayExportFormatters';
import { Field } from '@/types/farm';
import {
  buildFertilizerReadiness,
  buildFsa578Readiness,
  buildInsuranceProductionReadiness,
  buildHayReadiness,
  buildLandlordReadiness,
  buildSprayReadiness,
} from '@/lib/reportReadiness';
import type { ReportReadinessIssue } from '@/lib/reportReadiness';
import { WIND_ALERT_MPH } from '@/lib/weatherHelpers';
import {
  buildReportFingerprint,
  getReportExportStatus,
  recordReportExport,
  type ReportExportType,
} from '@/lib/reportExportHistory';
import { useAppPreferences } from '@/store/useAppPreferences';
import { defaultProfileForCountry } from '@/lib/compliance/profiles';

// ─── Constants ────────────────────────────────────────────────────────────────

type ReportTab = 'calendar-year' | 'custom-spray' | 'fsa-plant' | 'spray-audit' | 'fertilizer-summary' | 'insurance-production' | 'hay-summary' | 'landlord-statement' | 'work-requests';

const TABS: { key: ReportTab; icon: typeof ACTIVITY_ICONS.plant; label: string; color: string }[] = [
  { key: 'fsa-plant',          icon: ACTIVITY_ICONS.plant,      label: 'FSA-578',     color: ACTIVITY_TEXT_COLORS.plant },
  { key: 'spray-audit',        icon: ACTIVITY_ICONS.spray,      label: 'Spray Audit', color: ACTIVITY_TEXT_COLORS.spray },
  { key: 'custom-spray', icon: ACTIVITY_ICONS.customSpray, label: 'Custom Spray', color: ACTIVITY_TEXT_COLORS.customSpray },
  { key: 'calendar-year', icon: HistoryIcon, label: 'Calendar Year', color: 'text-primary' },
  { key: 'fertilizer-summary', icon: ACTIVITY_ICONS.fertilizer, label: 'Fertilizer',  color: ACTIVITY_TEXT_COLORS.fertilizer },
  { key: 'insurance-production',        icon: ACTIVITY_ICONS.harvest,    label: 'Insurance',   color: ACTIVITY_TEXT_COLORS.harvest },
  { key: 'hay-summary',        icon: ACTIVITY_ICONS.hay,        label: 'Hay Summary', color: ACTIVITY_TEXT_COLORS.hay },
  { key: 'landlord-statement', icon: FileText,                  label: 'Landlord',    color: 'text-blue-600' },
  { key: 'work-requests',      icon: Send,                      label: 'Work Reqs',   color: 'text-primary' },
];

// ─── Pure helpers (module-level — not recreated on every render) ──────────────

function fmtDate(d?: string): string {
  return d ? formatIsoDate(d) : '—';
}

function buildFieldMap(fields: Field[]): Map<string, Field> {
  return new Map(fields.map(f => [f.id, f]));
}

type PaidReportView = 'full' | 'preview' | 'loading';

/**
 * Paid reports stay off the full component until the farm is known not to be
 * free-tier-locked. A cached answer that is not locked may render immediately
 * (including offline). No cache, or a cached free enforced plan, stays on the
 * loading shell. A failed request with no cache fails closed to the preview so
 * the page does not spin forever. Free report types are not gated.
 */
function paidReportView(
  reportType: string,
  entitlement: Entitlement | null,
  cachedEntitlement: Entitlement | null,
  failed: boolean,
): PaidReportView {
  if (!isPaidReport(reportType)) return 'full';
  if (entitlement == null) {
    if (cachedEntitlement && !isFreeTierLocked(cachedEntitlement)) return 'full';
    return failed ? 'preview' : 'loading';
  }
  return isFreeTierLocked(entitlement) ? 'preview' : 'full';
}

function paidReportNode(
  reportType: string,
  entitlement: Entitlement | null,
  cachedEntitlement: Entitlement | null,
  failed: boolean,
  preview: ReactNode,
  full: ReactNode,
) {
  const view = paidReportView(reportType, entitlement, cachedEntitlement, failed);
  if (view === 'preview') return preview;
  if (view === 'loading') return <ReportPlanLoading />;
  return full;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function Reports() {
  const navigate = useNavigate();
  const deleting = usePendingDeletes();
  const [searchParams] = useSearchParams();
  const {
    plantRecords:         allPlant,
    sprayRecords:         allSpray,
    harvestRecords:       allHarvest,
    hayHarvestRecords:    allHay,
    customSprayRecords:   allCustomSpray,
    tillageRecords:       allTillage,

    fertilizerApplications: allFertilizer,
    fields,
    bins = [],
    cluAssignments,
    countyAssignments = [],
    fsaTracts,
    farmName,
    viewingSeason,
    session,
    farm_id,
  } = useFarm();
  const { operator: fsaOperator } = useFsaOperator();

  const { preferences } = useAppPreferences(session?.user?.id);
  const complianceProfile = defaultProfileForCountry(preferences.country);

  const requestedTabParam = searchParams.get('tab');
  const requestedTab = requestedTabParam === 'fsa-harvest' ? 'insurance-production' : requestedTabParam;
  const [tab, setTab] = useState<ReportTab>(() =>
    TABS.some(candidate => candidate.key === requestedTab) ? requestedTab as ReportTab : 'fsa-plant',
  );
  const [bundledFsaTracts, setBundledFsaTracts] = useState<Awaited<ReturnType<typeof loadBundledFsaTracts>>>([]);
  const [exportHistoryVersion, setExportHistoryVersion] = useState(0);

  // Fixed at mount — subtitle dates don't shift on re-render or after midnight
  const reportDateRef = useRef(new Date().toLocaleDateString());
  const reportDate = reportDateRef.current;

  useEffect(() => {
    if (tab !== 'fsa-plant') return;

    let cancelled = false;
    loadBundledFsaTracts()
      .then(tracts => {
        if (!cancelled) setBundledFsaTracts(tracts);
      })
      .catch(err => {
        console.error('[Reports] Failed to load bundled FSA tracts:', err);
        if (!cancelled) setBundledFsaTracts([]);
      });

    return () => { cancelled = true; };
  }, [tab]);

  useEffect(() => {
    if (TABS.some(candidate => candidate.key === requestedTab)) setTab(requestedTab as ReportTab);
  }, [requestedTab]);

  // O(1) field lookup — built once per fields change, not per row
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const activeFieldIds = useMemo(() => new Set(fields.filter(field => !field.deleted_at).map(field => field.id)), [fields]);


  // Season lists also feed the exports on this page. Drop soft-deleted rows
  // from every collection, matching Activity. Cloud reads already exclude
  // them; this covers an offline cache that still holds a deleted row.
  const plantRecords = useMemo(() =>
    [...allPlant.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => a.timestamp - b.timestamp),
  [allPlant, viewingSeason]);

  const sprayRecords = useMemo(() =>
    [...allSpray.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => a.timestamp - b.timestamp),
  [allSpray, viewingSeason]);

  const harvestRecords = useMemo(() =>
    [...allHarvest.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => a.timestamp - b.timestamp),
  [allHarvest, viewingSeason]);

  const hayRecords = useMemo(() =>
    allHay.filter(r => r.seasonYear === viewingSeason && !r.deleted_at),
  [allHay, viewingSeason]);

  const fertilizerRecords = useMemo(() =>
    [...allFertilizer.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => getWorkDateMs(a) - getWorkDateMs(b)),
  [allFertilizer, viewingSeason]);

  const tillageRecords = useMemo(() =>
    [...allTillage.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => getWorkDateMs(a) - getWorkDateMs(b)),
  [allTillage, viewingSeason]);

  const customSprayRecords = useMemo(() =>
    [...allCustomSpray.filter(r => r.seasonYear === viewingSeason && !r.deleted_at)]
      .sort((a, b) => getWorkDateMs(a) - getWorkDateMs(b)),
  [allCustomSpray, viewingSeason]);

  // Expanded spray rows — memoized, keyed by index to avoid product-name collisions
  const sprayRows = useMemo(() => sprayRecords.flatMap(r => {
    const field = fieldMap.get(r.fieldId);
    const treatedArea = getEffectiveSprayTreatedAcres(r, field, cluAssignments) ?? 0;

    if (r.products && r.products.length > 0) {
      const treatedAreaUnit = effectiveTreatedAreaUnit(r);
      return r.products.map((p, i) => ({
        ...r,
        _rowKey: `${r.id}-${i}`,                     // index-based key — no collision on duplicate product names
        product: p.product,
        epaRegNumber: p.epaRegNumber,
        applicationRate: p.rate,
        rateUnit: p.rateUnit,
        amountDisplay: formatSprayProductTotal(p, areaForProductTotal(treatedArea, treatedAreaUnit, p.rateUnit, complianceProfile)),
      }));
    }

    return [{
      ...r,
      _rowKey: r.id,
      product: '—',
      amountDisplay: r.totalAmountApplied 
        ? `${r.totalAmountApplied} ${r.rateUnit?.replace('/ac', '') || 'gal'}` 
        : '—',
    }];
  }), [sprayRecords, fieldMap, cluAssignments, complianceProfile]);
  const sprayReadinessSummary = useMemo(
    () => buildSprayReadiness(sprayRecords, WIND_ALERT_MPH, fields, cluAssignments),
    [sprayRecords, fields, cluAssignments],
  );

  // Summary totals
  const mergedFsaTracts = useMemo(
    () => mergeBundledFsaTracts(fsaTracts, bundledFsaTracts),
    [fsaTracts, bundledFsaTracts],
  );

  const fsaPlantRows = useMemo(
    () => buildFsa578Rows(plantRecords, fields, cluAssignments, mergedFsaTracts),
    [plantRecords, fields, cluAssignments, mergedFsaTracts],
  );
  const plantedAcreTotals = useMemo(() => calculateFsa578PlantedAcreTotals(fsaPlantRows), [fsaPlantRows]);
  const totalPlantAcres = plantedAcreTotals.totalAcres;
  const plantedAcresByField = plantedAcreTotals.byField;
  const fsaReadinessIssues = useMemo(() => validateFsa578Rows(fsaPlantRows), [fsaPlantRows]);
  const fsaReadinessSummary = useMemo(
    () => buildFsa578Readiness(fsaPlantRows, fsaReadinessIssues),
    [fsaPlantRows, fsaReadinessIssues],
  );
  const countyContext = useMemo(
    () => buildCountyReportContext({ farmId: farm_id, fields, cluAssignments, countyAssignments }),
    [farm_id, fields, cluAssignments, countyAssignments],
  );
  const binNames = useMemo(() => new Map(bins.map(bin => [bin.id, bin.name])), [bins]);
  const insuranceReport = useMemo(
    () => buildInsuranceProductionReport({ plantRecords, harvestRecords, fields, counties: countyContext, binNames, cropYear: viewingSeason }),
    [plantRecords, harvestRecords, fields, countyContext, binNames, viewingSeason],
  );
  const insuranceReadinessSummary = useMemo(
    () => buildInsuranceProductionReadiness(insuranceReport.units.length, insuranceReport.issues),
    [insuranceReport],
  );
  const totalFertAcres   = useMemo(() => roundTo(fertilizerRecords.reduce((s, r) => s + r.acres, 0), 2), [fertilizerRecords]);
  const totalHayBales    = useMemo(() => hayRecords.reduce((s, r) => s + r.baleCount, 0), [hayRecords]);
  const fertilizerReadinessSummary = useMemo(
    () => buildFertilizerReadiness(fertilizerRecords, activeFieldIds),
    [fertilizerRecords, activeFieldIds],
  );
  const hayReadinessSummary = useMemo(
    () => buildHayReadiness(hayRecords, activeFieldIds),
    [hayRecords, activeFieldIds],
  );

  // Landlord specific logic — driven by field-level landlord assignment
  const [wholeFarm, setWholeFarm] = useState(false);
  const summaryExportType = wholeFarm ? 'farm-owner-summary' : 'landlord-statement';
  const summaryTitle = wholeFarm ? 'Farm Owner Summary' : 'Landlord Summary';
  const [selectedLandlord, setSelectedLandlord] = useState<string>('');
  /** Farm Owner Summary PDF: full report with the activity timeline, or the 2-page summary. */
  const [includeOwnerTimeline, setIncludeOwnerTimeline] = useState(true);
  const summaryFilePrefix = wholeFarm ? 'Farm_Owner_Summary' : `${selectedLandlord}_Summary`;
  const uniqueLandlords = useMemo(() => getFieldLandlordNames(fields), [fields]);

  const landlordSummary = useMemo(() => {
    if (!wholeFarm && !selectedLandlord) return null;
    return generateLandlordSummary({
      landlordName: wholeFarm ? 'Farm Owner' : selectedLandlord,
      scope: wholeFarm ? 'farm' : 'landlord',
      farmId: farm_id ?? undefined,
      fields,
      cluAssignments,
      plantRecords,
      sprayRecords,
      customSprayRecords,
      fertilizerApplications: fertilizerRecords,
      tillageRecords,
      harvestRecords,
      hayHarvestRecords: hayRecords,
      seasonYear: viewingSeason,
    });
  }, [wholeFarm, farm_id, selectedLandlord, fields, cluAssignments, plantRecords, sprayRecords, customSprayRecords, fertilizerRecords, tillageRecords, harvestRecords, hayRecords, viewingSeason]);
  const landlordReadinessSummary = useMemo(
    () => landlordSummary ? buildLandlordReadiness(landlordSummary, harvestRecords) : null,
    [landlordSummary, harvestRecords],
  );

  const exportFingerprints = useMemo<Partial<Record<ReportTab | ReportExportType, string>>>(() => ({
    'fsa-plant': buildReportFingerprint(fsaPlantRows),
    'spray-audit': buildReportFingerprint(sprayRecords),
    'fertilizer-summary': buildReportFingerprint(fertilizerRecords),
    'insurance-production': buildReportFingerprint(insuranceReport),
    'hay-summary': buildReportFingerprint(hayRecords),
    [summaryExportType]: buildReportFingerprint(landlordSummary ? {
      scope: wholeFarm ? 'farm' : selectedLandlord,
      fields: landlordSummary.fields,
      activity: landlordSummary.activity,
      totals: landlordSummary.totals,
    } : null),
  }), [fsaPlantRows, sprayRecords, fertilizerRecords, insuranceReport, hayRecords, landlordSummary, wholeFarm, selectedLandlord, summaryExportType]);

  const getExportStatus = (reportType: ReportExportType) => {
    void exportHistoryVersion;
    if (!session?.user.id || !farm_id) return undefined;
    return getReportExportStatus(
      { userId: session.user.id, farmId: farm_id, seasonYear: viewingSeason, reportType },
      exportFingerprints[reportType] ?? '',
    );
  };

  const { entitlement, cachedEntitlement, failed } = useEntitlement();

  const runTrackedExport = (
    reportType: ReportExportType,
    fn: () => void | Promise<void>,
    label: string,
  ) => {
    void withAuthorizedReportExport(supabase, farm_id, reportType, async () => {
      try {
        await Promise.resolve(fn());
        if (session?.user.id && farm_id) {
          recordReportExport(
            { userId: session.user.id, farmId: farm_id, seasonYear: viewingSeason, reportType },
            exportFingerprints[reportType] ?? '',
          );
          setExportHistoryVersion(version => version + 1);
        }
      } catch (err) {
        console.error(`Export failed (${label}):`, err);
        toast.error(`Failed to export ${label}. Please try again.`);
      }
    });
  };

  const handleIssueAction = (issue: ReportReadinessIssue) => {
    if (issue.recordId && issue.recordType && issue.recordType !== 'plant') {
      const activityTab = issue.recordType === 'customSpray' ? 'spray' : issue.recordType;
      navigate(`/activity?tab=${encodeURIComponent(activityTab)}&record=${encodeURIComponent(issue.recordId)}&type=${encodeURIComponent(issue.recordType)}`);
      return;
    }
    if (issue.fieldId) {
      navigate(`/field/${encodeURIComponent(issue.fieldId)}`);
      return;
    }
    navigate('/activity');
  };

  const getMergedFsaTractsForExport = async () => {
    if (bundledFsaTracts.length > 0) return mergedFsaTracts;

    const loadedTracts = await loadBundledFsaTracts();
    setBundledFsaTracts(loadedTracts);
    return mergeBundledFsaTracts(fsaTracts, loadedTracts);
  };

  const handlePrint = () => {
    const reportType = tab === 'landlord-statement' ? summaryExportType : tab;
    void withAuthorizedReportExport(supabase, farm_id, reportType, () => {
      if (Capacitor.isNativePlatform()) {
        toast.info('Printing is not supported directly in the mobile app. Please export to PDF and print/share from there.');
        return;
      }
      window.print();
    });
  };

  const handleExportLandlordCSV = () => {
    if (wholeFarm && !farm_id) {
      toast.error('Select a farm before exporting the Farm Owner Summary.');
      return;
    }
    if (!landlordSummary) return;
    runTrackedExport(summaryExportType, async () => {
      const csv = generateLandlordSummaryCSV(landlordSummary);
      const fileName = sanitizeNativeFileName(`${summaryFilePrefix}_${viewingSeason}.csv`);

      await downloadFile(csv, fileName, 'text/csv');
    }, `${summaryTitle} CSV`);
  };

  const handleExportFsaPlantPdf = () => {
    runTrackedExport('fsa-plant', async () => {
      const reportTracts = await getMergedFsaTractsForExport();
      const reportRows = buildFsa578Rows(plantRecords, fields, cluAssignments, reportTracts);
      const issues = validateFsa578Rows(reportRows);

      exportFsa578WorksheetPdf({
        metadata: {
          farmName: knownFarmName(farmName),
          producerName: fsaOperator.name || undefined,
          operatorAddress: fsaOperator.address || undefined,
          cropYear: viewingSeason,
          reportDate,
        },
        rows: reportRows,
        issues,
        counties: countyContext,
        fileName: `FSA_578_Worksheet_${viewingSeason}_${toLocalIsoDate(Date.now())}.pdf`,
      });
    }, 'FSA planting PDF');
  };

  const handleExportSprayAuditPdf = () => {
    runTrackedExport('spray-audit', () => {
      generateSprayPDF(sprayRecords, farmName, { fields, cluAssignments, profile: complianceProfile });
    }, 'spray audit PDF');
  };

  const handleExportFertilizerPdf = () => {
    runTrackedExport('fertilizer-summary', () => {
      exportToPdf({
        title: 'Fertilizer Application Summary',
        subtitle: `Generated ${reportDate}.`,
        headers: ['DATE', 'FIELD', 'FORMULA', 'ACRES'],
        rows: fertilizerRecords.map(r => [
          fmtDate(r.date),
          fieldMap.get(r.fieldId)?.name || r.fieldName,
          r.fertilizer_formula,
          r.acres
        ]),
        rightAlignColumns: [3],
        fileName: `Fertilizer_Summary_${viewingSeason}_${toLocalIsoDate(Date.now())}.pdf`,
        summaryText: 'Grand Total Applied',
        summaryValue: `${totalFertAcres} AC`
      });
    }, 'fertilizer PDF');
  };

  const handleExportInsurancePdf = () => {
    runTrackedExport('insurance-production', () => {
      exportInsuranceProductionPdf({
        report: insuranceReport,
        metadata: { farmName: knownFarmName(farmName), cropYear: viewingSeason, reportDate },
        fileName: `Insurance_Production_${viewingSeason}_${toLocalIsoDate(Date.now())}.pdf`,
      });
    }, 'insurance production PDF');
  };

  const handleExportHayPdf = () => {
    runTrackedExport('hay-summary', () => {
      const records = fields
        .filter(f => hayRecords.some(r => r.fieldId === f.id))
        .map(f => {
          const fieldHay = hayRecords.filter(r => r.fieldId === f.id);
          const c1 = fieldHay.filter(r => r.cuttingNumber === 1).reduce((s, r) => s + r.baleCount, 0);
          const c2 = fieldHay.filter(r => r.cuttingNumber === 2).reduce((s, r) => s + r.baleCount, 0);
          const c3plus = fieldHay.filter(r => r.cuttingNumber >= 3).reduce((s, r) => s + r.baleCount, 0);
          const total = c1 + c2 + c3plus;
          return [f.name, c1 || '—', c2 || '—', c3plus || '—', total.toLocaleString()];
        });

      exportToPdf({
        title: 'Hay Production Summary',
        subtitle: `Total bale production across all cuttings. Generated ${reportDate}.`,
        headers: ['FIELD', 'CUTTING #1', 'CUTTING #2', 'CUTTING #3+', 'TOTAL'],
        rows: records,
        rightAlignColumns: [1, 2, 3, 4],
        fileName: `Hay_Summary_${viewingSeason}_${toLocalIsoDate(Date.now())}.pdf`,
        summaryText: 'Season Grand Total',
        summaryValue: `${totalHayBales.toLocaleString()} BALES`
      });
    }, 'hay summary PDF');
  };

  const handleExportLandlordPdf = () => {
    if (wholeFarm && !farm_id) {
      toast.error('Select a farm before exporting the Farm Owner Summary.');
      return;
    }
    if (!landlordSummary) return;
    const printableFarmName = knownFarmName(farmName);
    if (wholeFarm) {
      runTrackedExport(summaryExportType, () => {
        exportOwnerSummaryPdf({
          summary: landlordSummary,
          farmName: printableFarmName,
          seasonYear: viewingSeason,
          reportDate,
          includeTimeline: includeOwnerTimeline,
          fileName: sanitizeNativeFileName(
            `${summaryFilePrefix}_${viewingSeason}${includeOwnerTimeline ? '' : '_No_Timeline'}.pdf`,
          ),
        });
      }, `${summaryTitle} PDF`);
      return;
    }
    runTrackedExport(summaryExportType, () => {
      const fmt = (n: number) => n.toLocaleString();
      exportToPdf({
        title: summaryTitle,
        subtitle: `${printableFarmName ? printableFarmName + ' — ' : ''}Prepared for: ${wholeFarm ? 'Farm Owner' : selectedLandlord} · ${viewingSeason} crop year · Generated ${reportDate}`,
        orientation: 'landscape',
        headers: ['FIELD', 'CROP', 'ACRES', 'TOTAL BU.', 'BU/ACRE', 'BALES', 'LANDLORD SHARE'],
        rightAlignColumns: [2, 3, 4, 5, 6],
        rows: landlordSummary.fields.map(f => [
          f.fieldName,
          f.crop ?? '—',
          fmt(f.acres),
          isBaleOnly(f) ? '—' : fmt(f.totalBushels),
          f.buPerAcre != null ? fmt(f.buPerAcre) : '—',
          f.totalBales > 0 ? fmt(f.totalBales) : '—',
          isBaleOnly(f) ? '—' : fmt(f.landlordShareBushels),
        ]),
        // One totals row per crop; bushels of different crops are never summed together.
        footRows: landlordSummary.cropTotals.map(t => [
          `TOTAL - ${t.crop}`,
          '',
          fmt(t.acres),
          isBaleOnly(t) ? '—' : fmt(t.totalBushels),
          t.buPerAcre != null ? fmt(t.buPerAcre) : '—',
          t.totalBales > 0 ? fmt(t.totalBales) : '—',
          isBaleOnly(t) ? '—' : fmt(t.landlordShareBushels),
        ]),
        noticeLines: landlordSummary.missingShareHarvests > 0
          ? [`${landlordSummary.missingShareHarvests} harvest record(s) have no crop-share percent and are counted as 0 share.`]
          : undefined,
        secondaryTable: {
          title: 'Activity Timeline',
          headers: ['DATE', 'FIELD', 'TYPE', 'CROP', 'DETAIL'],
          rows: landlordSummary.activity.map(a => [
            a.date,
            a.fieldName,
            LANDLORD_ACTIVITY_LABELS[a.activityType],
            a.crop ?? '—',
            a.detail,
          ]),
        },
        footerText: [
          'Shares are computed from harvest records logged in AcreLedger; scale tickets are not shown.',
          '',
          'Tenant signature: _______________________________     Date: ___________________',
        ],
        brandNote: wholeFarm ? 'report' : 'landlord',
        fileName: sanitizeNativeFileName(`${summaryFilePrefix}_${viewingSeason}.pdf`),
      });
    }, `${summaryTitle} PDF`);
  };

  const showLandlordPreview = tab === 'landlord-statement'
    && paidReportView(summaryExportType, entitlement, cachedEntitlement, failed) === 'preview';
  const landlordPreviewRows = useMemo((): ReportPreviewRow[] => {
    if (!showLandlordPreview) return [];
    const landlordName = uniqueLandlords[0];
    const summary = generateLandlordSummary({
      landlordName: landlordName || 'Farm Owner',
      scope: landlordName ? 'landlord' : 'farm',
      farmId: farm_id ?? undefined,
      fields,
      cluAssignments,
      plantRecords,
      sprayRecords,
      customSprayRecords,
      fertilizerApplications: fertilizerRecords,
      tillageRecords,
      harvestRecords,
      hayHarvestRecords: hayRecords,
      seasonYear: viewingSeason,
    });
    return summary.fields.map((field) => ({
      id: field.fieldId,
      cells: [field.fieldName, field.crop ?? '—', field.acres.toLocaleString()],
    }));
  }, [
    showLandlordPreview,
    uniqueLandlords,
    farm_id,
    fields,
    cluAssignments,
    plantRecords,
    sprayRecords,
    customSprayRecords,
    fertilizerRecords,
    tillageRecords,
    harvestRecords,
    hayRecords,
    viewingSeason,
  ]);

  const fsaPreviewRows: ReportPreviewRow[] = fsaPlantRows.map((row) => ({
    id: row.id,
    cells: [row.fieldName, row.crop || '—', String(row.acreage)],
  }));
  const sprayPreviewRows: ReportPreviewRow[] = sprayRows.map((row) => ({
    id: row._rowKey,
    cells: [row.fieldName, row.product, row.amountDisplay],
  }));
  const fertilizerPreviewRows: ReportPreviewRow[] = fertilizerRecords.map((record) => ({
    id: record.id,
    cells: [fmtDate(record.date), fieldMap.get(record.fieldId)?.name || record.fieldName, record.fertilizer_formula, String(record.acres)],
  }));
  const insurancePreviewRows: ReportPreviewRow[] = insuranceReport.units.map(unit => ({
    id: unit.key,
    cells: [`${unit.crop} · ${unit.county}`, `${unit.production.toLocaleString()} bu`, unit.yield == null ? '-' : `${unit.yield.toFixed(1)} bu/ac`],
  }));
  const hayPreviewRows: ReportPreviewRow[] = hayRecords.map((record) => ({
    id: record.id,
    cells: [fieldMap.get(record.fieldId)?.name || '—', `#${record.cuttingNumber}`, record.baleCount.toLocaleString()],
  }));

  return (
    <div className="min-h-screen bg-background pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border pb-0 print:bg-background print:border-0">
        <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between lg:max-w-6xl lg:px-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center print:hidden">
              <FileText size={20} className="text-primary" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground tracking-tight">Reports</h1>
              <p className="text-xs text-muted-foreground">FSA & Compliance</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SyncStatusIndicator />
            {tab !== 'calendar-year' && <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={handlePrint}
              className="hidden h-11 rounded-lg bg-card px-3 text-sm lg:inline-flex print:hidden"
            >
              <Printer size={16} />
              Print
            </Button>}
          </div>
        </div>

      </header>

      <main className="max-w-2xl mx-auto px-4 py-4 lg:max-w-6xl lg:px-8">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as ReportTab)}
          className="min-w-0 max-w-full space-y-4"
        >
        <div className="flex min-w-0 items-center gap-2 print:hidden">
          <div className="min-w-0 flex-1 lg:hidden">
            <label htmlFor="report-picker" className="sr-only">Choose report</label>
            <select id="report-picker" name="report" value={tab} onChange={e => setTab(e.target.value as ReportTab)}
              className="h-11 w-full rounded-xl border bg-card px-3 text-sm font-semibold">
              {TABS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
        {tab !== 'calendar-year' && (
        <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl lg:w-full lg:border lg:bg-muted/30 lg:px-3 lg:py-2 print:hidden">
          <div className="hidden min-w-0 items-center gap-2 lg:flex">
            <HistoryIcon size={16} className="shrink-0 text-muted-foreground" />
            <span className="truncate text-xs font-semibold text-muted-foreground">Season view</span>
          </div>
          <SeasonSelect className="max-w-[6.5rem] shrink bg-background text-sm" />
        </div>

        )}
        </div>
        {/* Tab Bar — flex-1 shrink-0 allows tabs to fill screen width equally on desktop, but never shrink below content size on mobile */}
        <div className="relative hidden min-w-0 max-w-full lg:block print:hidden">
        <TabsList
          aria-label="Report type"
          className="flex h-auto w-full min-w-0 max-w-full flex-wrap justify-start gap-1 rounded-2xl border border-border bg-card p-1"
        >
          {TABS.map(t => (
            <TabsTrigger
              key={t.key}
              value={t.key}
              className={`h-11 flex-none shrink-0 gap-2 rounded-lg px-3 text-xs font-semibold shadow-none data-[state=active]:bg-muted data-[state=active]:shadow-none ${
                tab === t.key ? t.color : 'text-muted-foreground'
              }`}
            >
              <t.icon size={16} className="shrink-0" />
              <span className="whitespace-nowrap">{t.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        </div>

        {deleting && <p role="status" className="rounded-xl border bg-card p-4">Reports will refresh when pending deletions finish. Use Undo to keep those records.</p>}
        {!deleting && <>
        {/* ── FSA Planting Report ─────────────────────────────────────────────── */}
        <TabsContent value="fsa-plant" className="mt-0">
          {paidReportNode(
            'fsa-plant',
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title="FSA-578 Acreage Reporting Worksheet"
              headers={['Field', 'Crop', 'Acres']}
              rows={fsaPreviewRows}
            />,
            <FsaPlantReport
              fsaPlantRows={fsaPlantRows}
              totalPlantAcres={totalPlantAcres}
              plantedAcresByField={plantedAcresByField}
              fsaReadinessIssues={fsaReadinessIssues}
              readinessSummary={fsaReadinessSummary}
              exportStatus={getExportStatus('fsa-plant')}
              farmName={farmName}
              viewingSeason={viewingSeason}
              reportDate={reportDate}
              onExportCsv={() => runTrackedExport('fsa-plant', async () => exportFsa578Data(plantRecords, fields, cluAssignments, await getMergedFsaTractsForExport(), {
                farmName: knownFarmName(farmName),
                producerName: fsaOperator.name || undefined,
                operatorAddress: fsaOperator.address || undefined,
                cropYear: viewingSeason,
                reportDate: toLocalIsoDate(Date.now()),
              }, countyContext), 'FSA-578 worksheet data')}
              onExportPdf={handleExportFsaPlantPdf}
              onIssueAction={handleIssueAction}
            />,
          )}
        </TabsContent>

        {/* ── Spray Audit ─────────────────────────────────────────────────────── */}
        <TabsContent value="calendar-year" className="mt-0">
          {paidReportNode('calendar-year', entitlement, cachedEntitlement, failed,
            <ReportPreview title="Calendar year activity" headers={[]} rows={[]} />,
            <CalendarYearReport key={farm_id} onPrint={handlePrint} />)}
        </TabsContent>
        <TabsContent value="custom-spray" className="mt-0">
          {paidReportNode('custom-spray', entitlement, cachedEntitlement, failed,
            <ReportPreview title="Custom spray applications" headers={['Field', 'Applicator']}
              rows={customSprayRecords.map(r => ({ id: r.id, cells: [r.fieldName, r.applicator] }))} />,
            <section className="space-y-4 rounded-2xl border bg-card p-4 lg:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">Custom spray applications</h2>
                  <p className="text-sm text-muted-foreground">{viewingSeason} · {customSprayRecords.length} outside application{customSprayRecords.length === 1 ? '' : 's'} · Excluded from Spray Audit</p>
                </div>
                <div className="flex gap-2 print:hidden">
                  {(['pdf','csv'] as const).map(format => <Button key={format} className="h-11" variant={format === 'pdf' ? 'default' : 'outline'}
                    disabled={!customSprayRecords.length} onClick={() => void withAuthorizedReportExport(supabase, farm_id, 'custom-spray',
                      () => exportCustomSpray(customSprayRecords, farmName, viewingSeason, format))
                      .catch(() => toast.error('Could not export custom applications.'))}>
                    Export {format.toUpperCase()}
                  </Button>)}
                </div>
              </div>
              {!customSprayRecords.length && <p>No custom spray records in this crop season.</p>}
              {customSprayRecords.map(r => <article className="grid gap-2 break-words border-t pt-3 sm:grid-cols-3" key={r.id}>
                <div><strong>{r.fieldName}</strong><p className="text-sm">{formatIsoDate(r.date)} {r.applicationTime}</p></div>
                <div>{r.applicator}<p className="text-sm text-muted-foreground">{r.recipe}</p></div>
                <div className="text-sm">{r.windDirection} {r.windSpeed != null && r.windSpeed + ' mph'} {r.temperature != null && r.temperature + ' °F'}<p>{r.notes}</p></div>
              </article>)}
            </section>)}
        </TabsContent>
        <TabsContent value="spray-audit" className="mt-0">
          {paidReportNode(
            'spray-audit',
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title="Pesticide Application Record"
              headers={['Field', 'Product', 'Total']}
              rows={sprayPreviewRows}
            />,
            <SprayAuditReport
              sprayRows={sprayRows}
              readinessSummary={sprayReadinessSummary}
              exportStatus={getExportStatus('spray-audit')}
              reportDate={reportDate}
              complianceProfile={complianceProfile}
              onExportCsv={() => runTrackedExport('spray-audit', () => generateMissouriLog(sprayRecords, fields, cluAssignments), 'spray log')}
              onExportPdf={handleExportSprayAuditPdf}
              onIssueAction={handleIssueAction}
            />,
          )}
        </TabsContent>

        {/* ── Fertilizer Summary ──────────────────────────────────────────────── */}
        <TabsContent value="fertilizer-summary" className="mt-0">
          {paidReportNode(
            'fertilizer-summary',
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title="Fertilizer Application Summary"
              headers={['Date', 'Field', 'Formula', 'Acres']}
              rows={fertilizerPreviewRows}
            />,
            <FertilizerReport
              fertilizerRecords={fertilizerRecords}
              fieldMap={fieldMap}
              totalFertAcres={totalFertAcres}
              reportDate={reportDate}
              onExportCsv={() => runTrackedExport('fertilizer-summary', () => exportFertilizerData(fertilizerRecords, fields), 'fertilizer data')}
              onExportPdf={handleExportFertilizerPdf}
              readinessSummary={fertilizerReadinessSummary}
              exportStatus={getExportStatus('fertilizer-summary')}
              onIssueAction={handleIssueAction}
            />,
          )}
        </TabsContent>

        {/* -- Crop Insurance Production ------------------------------------------ */}
        <TabsContent value="insurance-production" className="mt-0">
          {paidReportNode(
            'insurance-production',
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title="Crop Insurance Production Worksheet"
              headers={['Unit', 'Production', 'Yield']}
              rows={insurancePreviewRows}
            />,
          <InsuranceProductionReport
            report={insuranceReport}
            readinessSummary={insuranceReadinessSummary}
            exportStatus={getExportStatus('insurance-production')}
            onIssueAction={handleIssueAction}
            farmName={farmName}
            viewingSeason={viewingSeason}
            reportDate={reportDate}
            onExportCsv={() => runTrackedExport('insurance-production', () => exportInsuranceProductionCsv(insuranceReport, {
              farmName: knownFarmName(farmName),
              reportDate: toLocalIsoDate(Date.now()),
            }), 'insurance production data')}
            onExportPdf={handleExportInsurancePdf}
          />,
          )}
        </TabsContent>

        {/* ── Hay Summary ─────────────────────────────────────────────────────── */}
        <TabsContent value="hay-summary" className="mt-0">
          {paidReportNode(
            'hay-summary',
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title="Hay Production Summary"
              headers={['Field', 'Cutting', 'Bales']}
              rows={hayPreviewRows}
            />,
          <HaySummaryReport
            hayRecords={hayRecords}
            fields={fields}
            totalHayBales={totalHayBales}
            reportDate={reportDate}
            onExportPdf={handleExportHayPdf}
            readinessSummary={hayReadinessSummary}
            exportStatus={getExportStatus('hay-summary')}
            onIssueAction={handleIssueAction}
          />,
          )}
        </TabsContent>

        {/* ── Landlord Summary ──────────────────────────────────────────────── */}
        <TabsContent value="landlord-statement" className="mt-0">
          {paidReportNode(
            summaryExportType,
            entitlement,
            cachedEntitlement,
            failed,
            <ReportPreview
              title={uniqueLandlords[0] ? 'Landlord Summary' : 'Farm Owner Summary'}
              headers={['Field', 'Crop', 'Acres']}
              rows={landlordPreviewRows}
            />,
            <LandlordSummaryReport
              wholeFarm={wholeFarm}
              onWholeFarmChange={setWholeFarm}
              selectedLandlord={selectedLandlord}
              setSelectedLandlord={setSelectedLandlord}
              uniqueLandlords={uniqueLandlords}
              landlordSummary={landlordSummary}
              reportDate={reportDate}
              onExportCsv={handleExportLandlordCSV}
              onExportPdf={handleExportLandlordPdf}
              includeTimeline={includeOwnerTimeline}
              onIncludeTimelineChange={setIncludeOwnerTimeline}
              readinessSummary={landlordReadinessSummary}
              exportStatus={getExportStatus(summaryExportType)}
              onIssueAction={handleIssueAction}
            />,
          )}
        </TabsContent>

        {/* ── Work Requests ─────────────────────────────────────────────────── */}
        <TabsContent value="work-requests" className="mt-0">
          <WorkRequestsTab />
        </TabsContent>
        </>}
        </Tabs>
      </main>

    </div>
  );
}
