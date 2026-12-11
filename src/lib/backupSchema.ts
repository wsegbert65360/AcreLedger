import { z } from 'zod';
import { FSA_STATUS_CODES } from '../types/farm';

const geoJsonPolygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z.array(z.array(z.array(z.number()))),
});

const geoJsonMultiPolygonSchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z.array(z.array(z.array(z.array(z.number())))),
});

const geoJsonGeometrySchema = z.union([geoJsonPolygonSchema, geoJsonMultiPolygonSchema]);

// Zod strips unknown keys by default. Use .passthrough() so FSA GeoJSON vendor
// properties on features and feature collections are retained, not dropped.
const tractFeatureSchema = z.object({
  type: z.literal('Feature'),
  geometry: geoJsonGeometrySchema,
  properties: z.object({
    cluNumber: z.string(),
    acres: z.number().positive(),
  }).passthrough(),
}).passthrough();

const tractFeatureCollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(tractFeatureSchema),
}).passthrough();

const sprayProductSchema = z.object({
  id: z.string().optional(),
  ui_id: z.string().optional(),
  product: z.string(),
  rate: z.string(),
  rateUnit: z.string(),
  epaRegNumber: z.string().optional(),
  activeIngredients: z.string().optional(),
  totalProductAmount: z.string().optional(),
  totalProductUnit: z.string().optional(),
});

/** Property identifier (Phase 2a): us-fsa farm/tract/field or au-pic property. */
export const propertyIdentifierSchema = z.object({
  scheme: z.enum(['us-fsa', 'au-pic']),
  kind: z.enum(['farm', 'tract', 'field', 'property']),
  value: z.string(),
  status: z.string().optional(),
}).strict();

export const fieldSchema = z.object({
  id: z.string(),
  name: z.string(),
  acreage: z.number().nonnegative(),
  boundaryAcreage: z.number().positive().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  fsaFarmNumber: z.string().optional(),
  fsaTractNumber: z.string().optional(),
  fsaFieldNumber: z.string().optional(),
  propertyIdentifiers: z.array(propertyIdentifierSchema).optional(),
  producerShare: z.number().optional(),
  landlordName: z.string().optional(),
  irrigationPractice: z.string().optional(),
  intendedUse: z.string().optional(),
  boundary: geoJsonGeometrySchema.nullable().optional(),
  cluNumbers: z.array(z.string()).optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
  notes: z.string().optional(),
  plannedCrops: z.record(
    z.string().regex(/^[2-9]\d{3}$/),
    z.string().trim().min(1).max(100),
  ).optional(),
}).strict();

export const binSchema = z.object({
  id: z.string(),
  name: z.string(),
  capacity: z.number(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const plantRecordSchema = z.object({
  id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  seedVariety: z.string().optional(),
  acreage: z.number().positive(),
  crop: z.string().optional(),
  plantDate: z.string().optional(),
  fsaFarmNumber: z.string().optional(),
  fsaTractNumber: z.string().optional(),
  fsaFieldNumber: z.string().optional(),
  propertyIdentifiers: z.array(propertyIdentifierSchema).optional(),
  intendedUse: z.string().optional(),
  producerShare: z.number().optional(),
  irrigationPractice: z.string().optional(),
  cropStatus: z.string().optional(),
  cropSequence: z.string().optional(),
  fsaStatusCode: z.enum(FSA_STATUS_CODES).nullable().optional(),
  plantingPattern: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
  memo: z.string().optional(),
}).strict();

export const sprayRecordSchema = z.object({
  id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  products: z.array(sprayProductSchema).optional(),
  windSpeed: z.number().optional(),
  temperature: z.number().optional(),
  sprayDate: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  equipmentId: z.string().optional(),
  applicatorName: z.string().optional(),
  licenseNumber: z.string().optional(),
  epaRegNumber: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
  targetPest: z.string().optional(),
  windDirection: z.string().optional(),
  relativeHumidity: z.number().optional(),
  treatedAreaSize: z.number().positive().optional(),
  treatedAreaUnit: z.string().optional(),
  totalAmountApplied: z.number().optional(),
  involvedTechnicians: z.string().optional(),
  mixtureRate: z.string().optional(),
  totalMixtureVolume: z.string().optional(),
  waterRate: z.string().optional(),
  waterRateUnit: z.string().optional(),
  pic: z.string().optional(),
  siteAddress: z.string().optional(),
  cropOrSiteTreated: z.string().optional(),
  applicationMethod: z.string().optional(),
  rei: z.string().optional(),
  notes: z.string().optional(),
  complianceProfile: z.string().optional(),
  isPremixed: z.boolean().optional(),
  nonCompliant: z.boolean().optional(),
  nozzleType: z.string().optional(),
  nozzleSize: z.string().optional(),
  pressurePsi: z.number().optional(),
  boomHeight: z.number().optional(),
  actualSpeed: z.number().optional(),
  windSpeedEnd: z.number().optional(),
  windDirectionEnd: z.string().optional(),
  tempEnd: z.number().optional(),
  sensitiveAreaCheck: z.boolean().optional(),
  sensitiveAreaNotes: z.string().optional(),
}).strict();

export const harvestRecordSchema = z.object({
  id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  destination: z.string().optional(),
  binId: z.string().optional(),
  bushels: z.number(),
  moisturePercent: z.number().optional(),
  landlordSplitPercent: z.number().optional(),
  harvestDate: z.string().optional(),
  fsaFarmNumber: z.string().optional(),
  fsaTractNumber: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  crop: z.string().optional(),
  landlordName: z.string().optional(),
  scaleTicketNumber: z.string().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const hayHarvestRecordSchema = z.object({
  id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  date: z.string().optional(),
  baleCount: z.number(),
  cuttingNumber: z.number().optional(),
  baleType: z.string().optional(),
  temperature: z.number().optional(),
  conditions: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const customSprayRecordSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  date: z.string().optional(),
  applicationTime: z.string().optional(),
  applicator: z.string().optional(),
  recipe: z.string().optional(),
  windSpeed: z.number().optional(),
  windDirection: z.string().optional(),
  temperature: z.number().optional(),
  notes: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const grainMovementSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  binId: z.string(),
  binName: z.string().optional(),
  type: z.string().optional(),
  bushels: z.number(),
  moisturePercent: z.number().nullable().optional(), // null: no moisture on the ticket
  sourceFieldName: z.string().optional(),
  destination: z.string().optional(),
  price: z.number().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  deleted_at: z.string().nullable().optional(),
  harvestRecordId: z.string().optional(),
  version: z.number().int().positive().optional(),
}).strict();

export const savedSeedSchema = z.object({
  id: z.string(),
  name: z.string(),
  crop: z.string().optional(),
  variety: z.string().optional(),
  supplier: z.string().optional(),
  lotNumber: z.string().optional(),
  year: z.number().optional(),
  notes: z.string().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const fertilizerRecipeSchema = z.object({
  id: z.string(),
  name: z.string(),
  npkRatio: z.string().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const sprayRecipeSchema = z.object({
  id: z.string(),
  name: z.string(),
  products: z.array(sprayProductSchema).optional(),
  applicatorName: z.string().optional(),
  licenseNumber: z.string().optional(),
  targetPest: z.string().optional(),
  epaRegNumber: z.string().optional(),
  cropOrSiteTreated: z.string().optional(),
  farm_id: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const fertilizerApplicationSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  date: z.string().optional(),
  acres: z.number().positive(),
  fertilizer_formula: z.string().optional(),
  timestamp: z.number().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  deleted_at: z.string().nullable().optional(),
  seasonYear: z.number(),
}).strict();

export const tillageRecordSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  fieldId: z.string(),
  fieldName: z.string().optional(),
  date: z.string().optional(),
  implementType: z.string().optional(),
  notes: z.string().optional(),
  seasonYear: z.number(),
  timestamp: z.number().optional(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const fsaTractImportSchema = z.object({
  id: z.string(),
  farmId: z.string(),
  tractKey: z.string(),
  filename: z.string(),
  featureCount: z.number(),
  geojson: tractFeatureCollectionSchema,
  importedAt: z.string(),
  deletedAt: z.string().nullable().optional(),
}).strict();

export const fieldCluAssignmentSchema = z.object({
  id: z.string(),
  farmId: z.string(),
  fieldId: z.string(),
  tractKey: z.string(),
  cluNumber: z.string(),
  acres: z.number().positive(),
  landUse: z.enum(['cropland', 'non_cropland']),
  assignedAt: z.string(),
  deletedAt: z.string().nullable().optional(),
}).strict();

export const countyAssignmentSchema = z.object({
  id: z.string().min(1),
  farmId: z.string().min(1),
  subjectType: z.enum(['clu', 'field']),
  subjectKey: z.string().min(1),
  fieldId: z.string().nullable(),
  tractKey: z.string().nullable(),
  cluNumber: z.string().nullable(),
  countyFips: z.string().regex(/^\d{5}$/).nullable(),
  countyName: z.string().nullable(),
  stateAbbr: z.string().nullable(),
  mappedAcres: z.number().nonnegative().nullable(),
  proportion: z.number().min(0).max(1).nullable(),
  manualAcres: z.number().nonnegative().nullable(),
  method: z.enum(['geometry', 'centroid', 'manual', 'unresolved']),
  reviewStatus: z.enum(['ok', 'needs_review', 'reviewed']),
  reviewReason: z.string().nullable(),
  geometryHash: z.string().nullable(),
  datasetSource: z.string().nullable(),
  datasetVersion: z.string().nullable(),
  calculatedAt: z.string(),
  deletedAt: z.string().nullable().optional(),
}).strict();

const workRequestProductSchema = z.object({
  productName: z.string(),
  applicationRate: z.string().optional(),
  rateUnit: z.string().optional(),
  carrierVolume: z.string().optional(),
  carrierVolumeUnit: z.string().optional(),
  applicationMethod: z.string().optional(),
  supplier: z.enum(['farmer', 'applicator']).optional(),
});

const workRequestFieldEntrySchema = z.object({
  fieldId: z.string(),
  farmName: z.string(),
  fieldName: z.string(),
  acreage: z.number().nonnegative(),
  crop: z.string().optional(),
  gpsLat: z.number().optional(),
  gpsLng: z.number().optional(),
  navigationLat: z.number().optional(),
  navigationLng: z.number().optional(),
  nearbyRoad: z.string().optional(),
  roadSource: z.enum(['nominatim', 'manual']).optional(),
  overrides: z.object({
    crop: z.string().optional(),
    products: z.array(workRequestProductSchema).optional(),
    notes: z.string().optional(),
  }).optional(),
});

export const equipmentSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  kind: z.enum(['tractor', 'combine', 'sprayer', 'planter', 'tillage', 'truck', 'implement', 'other']),
  year: z.number().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  serialNumber: z.string().optional(),
  meterUnit: z.enum(['hours', 'miles', 'km']),
  currentReading: z.number(),
  readingUpdatedAt: z.string().optional(),
  status: z.enum(['active', 'sold', 'retired']),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const maintenanceScheduleSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  equipmentId: z.string(),
  taskName: z.string(),
  intervalValue: z.number().optional(),
  intervalDays: z.number().optional(),
  lastDoneReading: z.number().optional(),
  lastDoneAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const maintenanceLogSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  equipmentId: z.string(),
  scheduleId: z.string().optional(),
  kind: z.enum(['service', 'repair']),
  performedOn: z.string(),
  readingAtService: z.number().optional(),
  description: z.string().optional(),
  performedBy: z.string().optional(),
  vendor: z.string().optional(),
  costParts: z.number().optional(),
  costLabor: z.number().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const cattleGroupSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  name: z.string(),
  class: z.enum(['cows', 'bulls', 'calves', 'replacement_heifers', 'stockers', 'mixed']),
  headCount: z.number().int().nonnegative(),
  // Optional so a backup made before mixed herds still loads; its head count
  // then belongs to the herd type's class.
  counts: z.object({
    cows: z.number().int().nonnegative(),
    heifers: z.number().int().nonnegative(),
    bulls: z.number().int().nonnegative(),
    calves: z.number().int().nonnegative(),
    steers: z.number().int().nonnegative(),
    stockers: z.number().int().nonnegative(),
  }).strict().optional(),
  currentFieldId: z.string().optional(),
  currentSince: z.string().optional(),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const cattleMoveSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  groupId: z.string(),
  fieldId: z.string().optional(),
  movedOn: z.string(),
  headCount: z.number().int().nonnegative(),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const cattleEventSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  groupId: z.string(),
  eventType: z.enum(['calving', 'weaning', 'working', 'preg_check', 'death', 'head_added', 'head_removed', 'reclass', 'bull_in', 'bull_out']),
  eventDate: z.string(),
  headDelta: z.number().int(),
  reason: z.enum(['shipped', 'moved_to_another_group', 'illness', 'calving', 'weather', 'predator', 'unknown', 'other']).optional(),
  transferId: z.string().optional(),
  cattleClass: z.enum(['cows', 'heifers', 'bulls', 'calves', 'steers', 'stockers']).optional(),
  toClass: z.enum(['cows', 'heifers', 'bulls', 'calves', 'steers', 'stockers']).optional(),
  classHead: z.number().int().positive().optional(),
  calfSex: z.enum(['heifer', 'steer', 'bull']).optional(),
  bredCount: z.number().int().nonnegative().optional(),
  openCount: z.number().int().nonnegative().optional(),
  notCheckedCount: z.number().int().nonnegative().optional(),
  exposedCount: z.number().int().positive().optional(),
  headWeaned: z.number().int().positive().optional(),
  avgWeight: z.number().positive().optional(),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const cattleTreatmentSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  groupId: z.string(),
  treatedOn: z.string(),
  product: z.string().min(1).max(120),
  kind: z.enum(['vaccine', 'dewormer', 'antibiotic', 'other']),
  cattleClass: z.enum(['cows', 'heifers', 'bulls', 'calves', 'steers', 'stockers']).optional(),
  headTreated: z.number().int().positive(),
  dose: z.number().positive(),
  doseUnit: z.enum(['mL', 'cc', 'mg', 'g', 'oz', 'tablet', 'bolus']),
  doseBasis: z.enum(['per_head', 'per_100_lb']),
  route: z.enum(['SQ', 'IM', 'IV', 'oral', 'pour_on', 'intranasal', 'topical', 'implant']),
  withdrawalDays: z.number().int().min(0).max(365),
  withdrawalUntil: z.string().optional(),
  lotNumber: z.string().optional(),
  givenBy: z.string().optional(),
  notes: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const workRequestSchema = z.object({
  id: z.string(),
  farm_id: z.string(),
  requestNumber: z.string(),
  status: z.enum(['Draft', 'Sent', 'Completed', 'Canceled']),
  createdAt: z.string(),
  updatedAt: z.string(),
  customerName: z.string(),
  customerPhone: z.string().optional(),
  customerBillingAddress: z.string().optional(),
  providerName: z.string().optional(),
  providerEmail: z.string().optional(),
  workType: z.enum(['spraying', 'fertilizer', 'lime', 'planting', 'harvesting', 'other']),
  requestedCompletionDate: z.string().optional(),
  crop: z.string().optional(),
  cropYear: z.number(),
  currentCropStage: z.string().optional(),
  previousCrop: z.string().optional(),
  nextPlannedCrop: z.string().optional(),
  notes: z.string().optional(),
  products: z.array(workRequestProductSchema),
  fields: z.array(workRequestFieldEntrySchema),
  timestamp: z.number().optional(),
  deleted_at: z.string().nullable().optional(),
}).strict();

export const BACKUP_COLLECTION_LABELS = [
  ['fields', 'Fields'],
  ['bins', 'Bins'],
  ['plantRecords', 'Plant records'],
  ['sprayRecords', 'Spray records'],
  ['harvestRecords', 'Harvest records'],
  ['hayHarvestRecords', 'Hay records'],
  ['customSprayRecords', 'Custom spray records'],
  ['fertilizerApplications', 'Fertilizer applications'],
  ['tillageRecords', 'Tillage records'],
  ['grainMovements', 'Grain movements'],
  ['savedSeeds', 'Saved seeds'],
  ['fertilizerRecipes', 'Fertilizer recipes'],
  ['sprayRecipes', 'Spray recipes'],
  ['fsaTracts', 'FSA tracts'],
  ['cluAssignments', 'CLU assignments'],
  ['countyAssignments', 'County assignments'],
  ['workRequests', 'Work requests'],
  ['equipment', 'Equipment'],
  ['maintenanceSchedules', 'Maintenance tasks'],
  ['maintenanceLogs', 'Service & repairs'],
  ['cattleGroups', 'Cattle groups'],
  ['cattleMoves', 'Cattle moves'],
  ['cattleEvents', 'Cattle events'],
  ['cattleTreatments', 'Cattle treatments'],
] as const;

export const backupSchema = z.object({
  backupVersion: z.number().int().positive().optional(),
  fields: z.array(fieldSchema).optional(),
  bins: z.array(binSchema).optional(),
  plantRecords: z.array(plantRecordSchema).optional(),
  sprayRecords: z.array(sprayRecordSchema).optional(),
  harvestRecords: z.array(harvestRecordSchema).optional(),
  hayHarvestRecords: z.array(hayHarvestRecordSchema).optional(),
  customSprayRecords: z.array(customSprayRecordSchema).optional(),
  fertilizerApplications: z.array(fertilizerApplicationSchema).optional(),
  tillageRecords: z.array(tillageRecordSchema).optional(),
  grainMovements: z.array(grainMovementSchema).optional(),
  savedSeeds: z.array(savedSeedSchema).optional(),
  fertilizerRecipes: z.array(fertilizerRecipeSchema).optional(),
  sprayRecipes: z.array(sprayRecipeSchema).optional(),
  fsaTracts: z.array(fsaTractImportSchema).optional(),
  cluAssignments: z.array(fieldCluAssignmentSchema).optional(),
  countyAssignments: z.array(countyAssignmentSchema).optional(),
  workRequests: z.array(workRequestSchema).optional(),
  equipment: z.array(equipmentSchema).optional(),
  maintenanceSchedules: z.array(maintenanceScheduleSchema).optional(),
  maintenanceLogs: z.array(maintenanceLogSchema).optional(),
  cattleGroups: z.array(cattleGroupSchema).optional(),
  cattleMoves: z.array(cattleMoveSchema).optional(),
  cattleEvents: z.array(cattleEventSchema).optional(),
  cattleTreatments: z.array(cattleTreatmentSchema).optional(),
  activeSeason: z.number().optional(),
  backupDate: z.string().optional(),
  rolloverDate: z.string().optional(),
  source: z.enum(['cloud', 'cache']).optional(),
  loadedAt: z.string().optional(),
}).strict();

export type BackupCollectionKey = (typeof BACKUP_COLLECTION_LABELS)[number][0];

export function backupCollectionCounts(data: BackupData): Array<{ key: BackupCollectionKey; label: string; count: number }> {
  return BACKUP_COLLECTION_LABELS.map(([key, label]) => ({
    key,
    label,
    count: Array.isArray(data[key]) ? data[key]!.length : 0,
  }));
}

export type BackupData = z.infer<typeof backupSchema>;
