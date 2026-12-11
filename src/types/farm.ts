/** Minimal shared fields used by ActivityFeed to render any record type without `any` casts. */
export interface ActivityRecordBase {
  id: string;
  timestamp?: number;
  date?: string;
  plantDate?: string;
  sprayDate?: string;
  harvestDate?: string;
}

/**
 * Property identifier abstraction (Australia pilot, Phase 2a).
 *
 * Canonical in-app representation for property IDs, replacing the embedded
 * US-only FSA fields. Schemes:
 *   'us-fsa' — USDA Farm Service Agency numbers (kinds: farm, tract, field)
 *   'au-pic' — Australian Property Identification Code (kind: property)
 *
 * The legacy fsa* fields stay on Field/PlantRecord as a read-compat shim
 * for one release; the mappers keep both directions in sync so existing
 * US consumers see zero change.
 */
export type PropertyIdScheme = 'us-fsa' | 'au-pic';
export type PropertyIdKind = 'farm' | 'tract' | 'field' | 'property';

export interface PropertyIdentifier {
  scheme: PropertyIdScheme;
  kind: PropertyIdKind;
  value: string;
  status?: string;
}

export interface Field {
  id: string;
  name: string;
  acreage: number;
  /** Stable boundary/manual acreage; stored in the legacy operational_acreage DB column. */
  boundaryAcreage?: number;
  lat: number | null;
  lng: number | null;
  fsaFarmNumber?: string;
  fsaTractNumber?: string;
  fsaFieldNumber?: string;
  /**
   * Canonical property identifiers (Phase 2a). The fsa* fields above are a
   * read-compat shim; new code should read/write through propertyIdentifiers.
   */
  propertyIdentifiers?: PropertyIdentifier[];
  producerShare?: number; // 0 to 100 (%)
  landlordName?: string; // field-level owner/landlord for landlord summary reporting
  irrigationPractice?: 'Irrigated' | 'Non-Irrigated';
  intendedUse?: string; // e.g. Grain, Forage, Seed
  farm_id: string;
  cluNumbers?: string[];
  boundary?: {
    type: 'Polygon';
    coordinates: number[][][];
  } | {
    type: 'MultiPolygon';
    coordinates: number[][][][];
  } | null;
  deleted_at: string | null;
  activitySummary?: {
    planted: boolean;
    crop?: string;
    sprayed: number;
    fertilized: number;
  };
  notes?: string;
  plannedCrops?: Record<string, string>;
}

export interface CropPlanEdit {
  crop: string;
  previousCrop: string | null;
}

export type CropPlanSaveResult =
  | { status: 'saved' | 'failed' }
  | { status: 'review'; savedCrops: Record<string, string | null>; unavailableFieldIds: string[] };

export interface PlantRecord {
  id: string;
  fieldId: string;
  fieldName: string;
  seedVariety: string;
  acreage: number;
  timestamp: number;
  // FSA compliance fields
  crop?: string;
  fsaFarmNumber?: string;
  fsaTractNumber?: string;
  fsaFieldNumber?: string;
  /** Canonical property identifiers (Phase 2a); fsa* fields are a read-compat shim. */
  propertyIdentifiers?: PropertyIdentifier[];
  intendedUse?: string;
  plantDate?: string;
  producerShare?: number; // FSA 578 mandatory: 0 to 100 (%)
  irrigationPractice?: 'Irrigated' | 'Non-Irrigated'; // FSA 578 mandatory: IR or NI
  cropStatus?: 'Planted' | 'Prevented Planting' | 'Failed' | 'Volunteer' | 'Cover Crop';
  cropSequence?: 'First Crop' | 'Second Crop';
  /** Manual FSA-578 box 16 status code; overrides the code derived from cropStatus/cropSequence. */
  fsaStatusCode?: FsaStatusCode;
  plantingPattern?: string;
  seasonYear: number;
  farm_id: string;
  deleted_at: string | null;
  memo?: string;
}

/** FSA-578 box 16 crop status codes (FSA-578 Manual 08-22-19, footnote 2/). */
export const FSA_STATUS_CODES = ['I', 'P', 'F', 'S', 'D', 'R', 'V', 'E', 'IF', 'IP', 'SF', 'DF', 'DP'] as const;
export type FsaStatusCode = typeof FSA_STATUS_CODES[number];

export function parseFsaStatusCode(value: unknown): FsaStatusCode | undefined {
  return typeof value === 'string' && (FSA_STATUS_CODES as readonly string[]).includes(value)
    ? value as FsaStatusCode
    : undefined;
}

export interface SprayRecord {
  id: string;
  fieldId: string;
  fieldName: string;
  products?: SprayRecipeProduct[];
  windSpeed: number;
  temperature?: number;
  timestamp: number;
  seasonYear: number;
  farm_id: string;
  deleted_at: string | null;
  // Applicator Identity
  applicatorName?: string;
  licenseNumber?: string;
  // Application Details
  sprayDate?: string;
  startTime?: string;
  endTime?: string;
  siteAddress?: string;
  cropOrSiteTreated?: string;
  targetPest?: string;
  applicationMethod?: string;
  // Use / Area
  treatedAreaSize?: number;
  treatedAreaUnit?: string; // Default 'ac'
  // Weather (Extended)
  windDirection?: string;
  relativeHumidity?: number;
  // Other Compliance
  rei?: string;
  equipmentId?: string;
  notes?: string;
  complianceProfile?: string; // e.g. 'universal'
  nonCompliant?: boolean;
  // Australia pilot: Property Identification Code (denormalized from the field
  // at spray time; part of the NSW EPA record).
  pic?: string;
  // Australia pilot: carrier water rate.
  waterRate?: string;
  waterRateUnit?: string;
  // Advanced Compliance (2026 Standards)
  nozzleType?: string;
  nozzleSize?: string;
  pressurePsi?: number;
  boomHeight?: number;
  actualSpeed?: number;
  windSpeedEnd?: number;
  windDirectionEnd?: string;
  tempEnd?: number;
  sensitiveAreaCheck?: boolean;
  sensitiveAreaNotes?: string;
  // Legacy support
  involvedTechnicians?: string;
  epaRegNumber?: string;
  applicationRate?: string;
  rateUnit?: string;
  mixtureRate?: string;
  totalMixtureVolume?: string;
  totalAmountApplied?: number;
  isPremixed?: boolean;
}

export interface HarvestRecord {
  id: string;
  fieldId: string;
  fieldName: string;
  destination: 'bin' | 'town';
  binId?: string;
  moisturePercent: number;
  landlordSplitPercent: number;
  bushels: number;
  timestamp: number;
  seasonYear: number;
  // FSA compliance fields
  crop?: string;
  fsaFarmNumber?: string;
  fsaTractNumber?: string;
  harvestDate?: string;
  landlordName?: string;
  scaleTicketNumber?: string;
  farm_id: string;
  deleted_at: string | null;
}

export interface HayHarvestRecord {
  id: string;
  fieldId: string;
  fieldName: string;
  date: string;
  baleCount: number;
  cuttingNumber: number;
  baleType: 'Round' | 'Square';
  temperature?: number;
  conditions?: string;
  seasonYear: number;
  timestamp: number;
  farm_id: string;
  deleted_at: string | null;
}

export interface Bin {
  id: string;
  name: string;
  capacity: number;
  farm_id: string;
  deleted_at: string | null;
}

export interface GrainMovement {
  id: string;
  binId: string;
  binName: string;
  type: 'in' | 'out';
  bushels: number;
  moisturePercent: number | null; // null: not recorded (e.g. a sale with no moisture reading)
  sourceFieldName?: string;
  timestamp: number;
  seasonYear: number;
  price?: number; // Price per bushel
  destination?: string; // Buyer or location
  farm_id: string;
  deleted_at: string | null;
  harvestRecordId?: string;
  /** Database-managed optimistic-concurrency version; absent only in legacy local caches. */
  version?: number;
}

export interface SavedSeed {
  id: string;
  name: string; // Display name
  crop: string;
  variety: string;
  supplier: string;
  lotNumber: string;
  year: number;
  notes: string;
  farm_id: string;
  deleted_at: string | null;
}

export interface SprayRecipeProduct {
  id?: string;
  ui_id?: string;
  product: string;
  rate: string;
  rateUnit: string;
  epaRegNumber?: string;
  activeIngredients?: string;
  totalProductAmount?: string;
  totalProductUnit?: string;
}

export interface SprayRecipe {
  id: string;
  name: string;
  products: SprayRecipeProduct[];
  applicatorName?: string;
  licenseNumber?: string;
  targetPest?: string;
  epaRegNumber?: string; // Kept for backward compatibility/summary
  cropOrSiteTreated?: string;
  farm_id: string;
  deleted_at: string | null;
}

export interface FertilizerRecipe {
  id: string;
  name: string;
  npkRatio: string;
  farm_id: string;
  deleted_at: string | null;
}

export interface FertilizerApplication {
  id: string;
  farm_id: string;
  fieldId: string;
  fieldName: string; // From join
  date: string;
  acres: number;
  fertilizer_formula: string;
  /** Unix ms timestamp representing when this application record was created */
  timestamp: number;
  deleted_at: string | null;
  seasonYear: number;
}

export interface TillageRecord {
  id: string;
  farm_id: string;
  fieldId: string;
  fieldName: string;
  date: string;
  implementType: string;
  notes?: string;
  seasonYear: number;
  timestamp: number;
  deleted_at: string | null;
}

export interface CustomSprayRecord {
  id: string;
  farm_id: string;
  fieldId: string;
  fieldName: string;
  /** ISO date the application was performed. */
  date: string;
  /** Local time the application was performed (HH:mm). */
  applicationTime?: string;
  /** Who performed the application — outside-party company or person. */
  applicator: string;
  /** Free-text tank mix / recipe (e.g. "Roundup 32oz/ac + AMS"). */
  recipe?: string;
  windSpeed?: number;
  windDirection?: string;
  temperature?: number;
  notes?: string;
  seasonYear: number;
  timestamp: number;
  deleted_at: string | null;
}

// ─── Work Requests ────────────────────────────────────────────────────────────
// A Work Request is an outbound service request sent to a provider/applicator
// (spraying, fertilizer, lime, planting, harvesting, or other). It is NOT a
// season-scoped activity record — it is status-driven (Draft/Sent/Completed/
// Canceled) and is intentionally excluded from the ActivityRecord union and
// season partitioning. `cropYear` is plain validated data; the saved list is
// not filtered by viewingSeason.

export type WorkRequestStatus = 'Draft' | 'Sent' | 'Completed' | 'Canceled';

export type WorkType = 'spraying' | 'fertilizer' | 'lime' | 'planting' | 'harvesting' | 'other';

/** Product applied as part of a work request (applies to all fields by default). */
export interface WorkRequestProduct {
  productName: string;
  applicationRate?: string;
  rateUnit?: string;
  carrierVolume?: string;
  carrierVolumeUnit?: string;
  applicationMethod?: string;
  /** Who provides the product to be applied. */
  supplier?: 'farmer' | 'applicator';
}

/** Per-field entry within a work request. Snapshot of field data at creation time. */
export interface WorkRequestFieldEntry {
  fieldId: string;
  /** Snapshot of farm name at creation time (for stable PDF/email output). */
  farmName: string;
  /** Snapshot of field name at creation time. */
  fieldName: string;
  /** Snapshot of display acreage (getDisplayFieldAcres) at creation time. */
  acreage: number;
  /** Snapshot of crop info at creation time. */
  crop?: string;
  /** Snapshot of field GPS coordinates at creation time. */
  gpsLat?: number;
  gpsLng?: number;
  /** Chosen navigation point (entrance / nearest boundary vertex / field coords / centroid). */
  navigationLat?: number;
  navigationLng?: number;
  /** Auto-filled via reverse geocode, user-editable. */
  nearbyRoad?: string;
  roadSource?: 'nominatim' | 'manual';
  /** Optional per-field deviation from the request defaults. */
  overrides?: {
    crop?: string;
    products?: WorkRequestProduct[];
    notes?: string;
  };
}

export interface WorkRequest {
  id: string;
  farm_id: string;
  /** Human-readable, unique-per-farm request number (e.g. WR-2026-AB12CD). */
  requestNumber: string;
  status: WorkRequestStatus;
  /** ISO date the request was created. */
  createdAt: string;
  /** ISO date of last modification. */
  updatedAt: string;
  // Customer / landowner
  customerName: string;
  customerPhone?: string;
  customerBillingAddress?: string;
  // Provider / applicator
  providerName?: string;
  providerEmail?: string;
  // Work details
  workType: WorkType;
  requestedCompletionDate?: string;
  crop?: string;
  /** Defaulted from viewingSeason on creation; validated to [2000, currentYear + 1]. */
  cropYear: number;
  currentCropStage?: string;
  previousCrop?: string;
  nextPlannedCrop?: string;
  notes?: string;
  // Sub-entities stored as JSONB columns on the row
  products: WorkRequestProduct[];
  fields: WorkRequestFieldEntry[];
  // Standard
  timestamp: number;
  deleted_at: string | null;
}

/**
 * Per-farm Stripe Billing entitlement mirror (billing infrastructure — NOT a
 * farm record: excluded from backup/restore and the AI assistant catalog).
 * Farm members may READ their own farm's row via RLS; every write is
 * service_role only (webhook / admin grants), so there is no client mapper.
 * Fields mirror the snake_case database row because the client never writes it.
 */
export type FarmSubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete';

export interface FarmSubscription {
  id: string;
  farm_id: string;
  /** Farm owner who started Checkout; only this user may start Checkout/Portal. */
  owner_user_id: string;
  status: FarmSubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  /** First renewal-payment failure. Pro grace ends 14 days later. Null when the failure is cleared. Service role writes only. */
  past_due_since: string | null;
  cancel_at_period_end: boolean;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_subscription_created_at: string | null;
  stripe_price_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  /** Stripe livemode, written by the webhook; null on rows from before 2026-11-21. */
  livemode?: boolean | null;
}

export type ActivityRecord =
  | { type: 'plant'; data: PlantRecord }
  | { type: 'spray'; data: SprayRecord }
  | { type: 'customSpray'; data: CustomSprayRecord }
  | { type: 'harvest'; data: HarvestRecord }
  | { type: 'hay'; data: HayHarvestRecord }
  | { type: 'fertilizer'; data: FertilizerApplication }
  | { type: 'tillage'; data: TillageRecord }
  | { type: 'grain'; data: GrainMovement };

/** Server-owned farm trial metadata, inherited by every member. ISO timestamps. */
export interface Farm {
  id: string;
  name: string;
  readonly trial_started_at: string | null;
  readonly trial_ends_at: string | null;
}

/** Service-only claim ledger, excluded from customer backup/restore. */
export interface TrialClaim {
  readonly user_id: string;
  readonly farm_id: string;
  readonly claimed_at: string;
}
