/**
 * Manual type definitions for Supabase table rows.
 * In a production app, these would be generated via 'supabase gen types typescript'.
 * 
 * Note on Timestamps: DB stores as ISO string (timestamptz), mappers convert 
 * to/from Unix ms numbers for app-level standard.
 */

export interface FieldRow {
    id: string;
    farm_id: string;
    name: string;
    acreage: number;
    operational_acreage?: number | null;
    lat: number | null;
    lng: number | null;
    fsa_farm_number?: string | null;
    fsa_tract_number?: string | null;
    fsa_field_number?: string | null;
    /** Australia pilot: Property Identification Code (au-pic scheme). */
    pic?: string | null;
    producer_share?: number | null;
    landlord_name?: string | null;
    irrigation_practice?: string | null;
    intended_use?: string | null;
    boundary?: { type: string; coordinates: number[][][] } | null;
    clu_numbers?: string[] | null;
    deleted_at?: string | null;
    notes?: string | null;
    planned_crops?: Record<string, string> | null;
}

export interface ProductEntry {
    product: string;
    rate: string;
    rateUnit: string;
    epaRegNumber?: string | null;
    activeIngredients?: string | null;
    totalProductAmount?: string | null;
    totalProductUnit?: string | null;
}

export interface BinRow {
    id: string;
    farm_id: string;
    name: string;
    capacity: number;
    deleted_at?: string | null;
}

export interface PlantRecordRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name: string;
    seed_variety: string;
    acreage: number;
    crop: string;
    plant_date: string;
    fsa_farm_number?: string | null;
    fsa_tract_number?: string | null;
    fsa_field_number?: string | null;
    intended_use?: string | null;
    producer_share?: number | null;
    irrigation_practice?: string | null;
    crop_status?: string | null;
    crop_sequence?: string | null;
    fsa_status_code?: string | null;
    planting_pattern?: string | null;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
    memo?: string | null;
}

export interface SprayRecordRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name: string;
    products?: ProductEntry[] | null;
    wind_speed: number;
    temperature: number | null;
    spray_date: string | null;
    start_time: string | null;
    end_time: string | null;
    equipment_id: string;
    applicator_name: string;
    license_number: string;
    epa_reg_number: string;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
    target_pest?: string | null;
    wind_direction?: string | null;
    relative_humidity?: number | null;
    treated_area_size?: number | null;
    treated_area_unit?: string | null;
    total_amount_applied?: number | null;
    involved_technicians?: string | null;
    mixture_rate?: string | null;
    total_mixture_volume?: string | null;
    site_address?: string | null;
    crop_or_site_treated?: string | null;
    application_method?: string | null;
    rei?: string | null;
    notes?: string | null;
    compliance_profile?: string | null;
    is_premixed?: boolean | null;
    non_compliant?: boolean | null;
    nozzle_type?: string | null;
    nozzle_size?: string | null;
    pressure_psi?: number | null;
    boom_height?: number | null;
    actual_speed?: number | null;
    wind_speed_end?: number | null;
    wind_direction_end?: string | null;
    temp_end?: number | null;
    sensitive_area_check?: boolean | null;
    sensitive_area_notes?: string | null;
    /** Australia pilot: carrier water rate. */
    water_rate?: string | null;
    water_rate_unit?: string | null;
    /** Australia pilot: Property Identification Code (denormalized from field). */
    pic?: string | null;
}

export interface HarvestRecordRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name: string;
    destination: string;
    bin_id?: string | null;
    bushels: number;
    moisture_percent: number;
    landlord_split_percent: number;
    harvest_date: string;
    fsa_farm_number?: string | null;
    fsa_tract_number?: string | null;
    season_year: number;
    timestamp: string;
    crop: string;
    landlord_name?: string | null;
    scale_ticket_number?: string | null;
    deleted_at?: string | null;
}

export interface HayHarvestRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name: string;
    date: string;
    bale_count: number;
    cutting_number: number;
    bale_type: string;
    temperature: number | null;
    conditions: string | null;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
}

export interface CustomSprayRecordRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name: string;
    date: string;
    application_time?: string | null;
    applicator: string;
    recipe?: string | null;
    wind_speed?: number | null;
    wind_direction?: string | null;
    temperature?: number | null;
    notes?: string | null;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
}

export interface GrainMovementRow {
    id: string;
    farm_id: string;
    bin_id: string;
    bin_name: string;
    type: 'in' | 'out';
    bushels: number;
    moisture_percent: number | null;
    source_field_name?: string | null;
    destination?: string | null;
    price?: number | null;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
    harvest_record_id?: string | null;
    version?: number;
}

export interface SavedSeedRow {
    id: string;
    name: string;
    crop?: string | null;
    variety?: string | null;
    supplier?: string | null;
    lot_number?: string | null;
    year?: number | null;
    notes?: string | null;
    farm_id: string;
    deleted_at?: string | null;
}

export interface SprayRecipeRow {
    id: string;
    farm_id: string;
    name: string;
    products: ProductEntry[];
    applicator_name: string;
    license_number: string;
    target_pest: string;
    epa_reg_number: string;
    crop_or_site_treated?: string | null;
    deleted_at?: string | null;
}

export interface FertilizerRecipeRow {
    id: string;
    farm_id: string;
    name: string;
    npk_ratio: string;
    deleted_at?: string | null;
}

export interface FertilizerApplicationRow {
    id: string;
    farm_id: string;
    field_id: string;
    date: string;
    acres: number;
    fertilizer_formula: string;
    season_year: number;
    created_at: string;
    updated_at: string;
    deleted_at?: string | null;
    fields?: { name: string };
    field_name?: string;
}

export interface TillageRecordRow {
    id: string;
    farm_id: string;
    field_id: string;
    field_name?: string;
    date: string;
    implement_type: string;
    notes?: string | null;
    season_year: number;
    timestamp: string;
    deleted_at?: string | null;
}

export interface FsaTractImportRow {
    id: string;
    farm_id: string;
    tract_key: string;
    filename: string;
    feature_count: number;
    geojson: any;
    imported_at: string;
    deleted_at?: string | null;
}

export interface FieldCluAssignmentRow {
    id: string;
    farm_id: string;
    field_id: string;
    tract_key: string;
    clu_number: string;
    acres?: number | null;
    land_use?: 'cropland' | 'non_cropland' | null;
    assigned_at: string;
    deleted_at?: string | null;
}

export interface CountyAssignmentRow {
    id: string;
    farm_id: string;
    subject_type: 'clu' | 'field';
    subject_key: string;
    field_id?: string | null;
    tract_key?: string | null;
    clu_number?: string | null;
    county_fips?: string | null;
    county_name?: string | null;
    state_abbr?: string | null;
    mapped_acres?: number | null;
    proportion?: number | null;
    manual_acres?: number | null;
    method: 'geometry' | 'centroid' | 'manual' | 'unresolved';
    review_status: 'ok' | 'needs_review' | 'reviewed';
    review_reason?: string | null;
    geometry_hash?: string | null;
    dataset_source?: string | null;
    dataset_version?: string | null;
    calculated_at: string;
    created_at?: string;
    updated_at?: string;
    deleted_at?: string | null;
}

// ─── Work Requests ────────────────────────────────────────────────────────────

export interface WorkRequestProductEntry {
    product_name: string;
    application_rate?: string | null;
    rate_unit?: string | null;
    carrier_volume?: string | null;
    carrier_volume_unit?: string | null;
    application_method?: string | null;
    supplier?: 'farmer' | 'applicator' | null;
}

export interface WorkRequestFieldEntryRow {
    field_id: string;
    farm_name: string;
    field_name: string;
    acreage: number;
    crop?: string | null;
    gps_lat?: number | null;
    gps_lng?: number | null;
    navigation_lat?: number | null;
    navigation_lng?: number | null;
    nearby_road?: string | null;
    road_source?: 'nominatim' | 'manual' | null;
    overrides?: {
        crop?: string | null;
        products?: WorkRequestProductEntry[];
        notes?: string | null;
    } | null;
}

export interface WorkRequestRow {
    id: string;
    farm_id: string;
    request_number: string;
    status: string;
    created_at: string;
    updated_at: string;
    customer_name: string;
    customer_phone?: string | null;
    customer_billing_address?: string | null;
    provider_name?: string | null;
    provider_email?: string | null;
    work_type: string;
    requested_completion_date?: string | null;
    crop?: string | null;
    crop_year: number;
    current_crop_stage?: string | null;
    previous_crop?: string | null;
    next_planned_crop?: string | null;
    notes?: string | null;
    products?: WorkRequestProductEntry[] | null;
    fields?: WorkRequestFieldEntryRow[] | null;
    timestamp: string;
    deleted_at?: string | null;
}

export interface FarmSubscriptionRow {
    id: string;
    farm_id: string;
    owner_user_id: string;
    status: string;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
    past_due_since?: string | null;
    cancel_at_period_end?: boolean | null;
    stripe_customer_id?: string | null;
    stripe_subscription_id?: string | null;
    stripe_subscription_created_at?: string | null;
    stripe_price_id?: string | null;
    created_at: string;
    updated_at: string;
    deleted_at?: string | null;
}

/** Server-owned farm metadata; excluded from client mutation payloads. */
export interface FarmRow {
    id: string;
    name: string;
    readonly trial_started_at: string | null;
    readonly trial_ends_at: string | null;
}

/** Billing infrastructure: service/definer access only; never customer restore data. */
export interface TrialClaimRow {
    readonly user_id: string;
    readonly farm_id: string;
    readonly claimed_at: string;
}

/** Service-managed billing metadata; excluded from customer backup/restore. */
export interface FarmCompRow {
    id: string;
    farm_id: string;
    reason: string;
    granted_by: string | null;
    created_at: string | null;
    expires_at: string | null;
    deleted_at: string | null;
}

export interface FarmCompStatus {
    is_comped: boolean;
    expires_at: string | null;
}

export interface GetFarmCompStatusRpc {
    Args: { p_farm_id: string };
    Returns: FarmCompStatus[];
}

/** Service-managed billing audit; excluded from customer backup/restore. */
export interface BillingAuditLogRow {
    id: string;
    farm_id: string;
    table_name: string;
    action: 'insert' | 'update' | 'soft_delete';
    old_row: Record<string, unknown> | null;
    new_row: Record<string, unknown> | null;
    actor: string | null;
    created_at: string;
}
