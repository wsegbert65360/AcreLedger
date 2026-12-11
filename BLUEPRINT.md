# BLUEPRINT.md — AcreLedger

> **Purpose:** Architecture reference for AcreLedger, including detailed patterns, design values, and rationale.
> Read [AGENTS.md](./AGENTS.md) first, then consult only the sections relevant to the task.
> Essential safety rules and the working process live in AGENTS; inspect source and tests for implementation details.
> **Last updated:** 2026-11-15 (Cattle is on main behind `farms.runs_cattle`; year-end report and harvest scale-ticket rules stand).
> **Verification scope:** This is not a whole-document code audit. Most sections have **not** been
> verified against code; only a section carrying a **Verified against code** note has been, and only
> for the scope that note states. Use `git log -- BLUEPRINT.md` for edit history.
> **Canonical detail:** Where AGENTS summarizes a rule and links here, this file holds the full version.
> Update both in the same change.

---

### External Resources
- **Testing & Credentials**: [TESTING.md](./TESTING.md)
- **Owner Disaster Recovery Plan**: [docs/plans/2026-09-10-owner-disaster-recovery-google-drive.md](./docs/plans/2026-09-10-owner-disaster-recovery-google-drive.md) — implemented tooling; deployment and live drills pending
- **iOS Release Runbook**: [IOS_RELEASE.md](./IOS_RELEASE.md)

---

## Recent Changes

Keep substantive entries, newest first; Git holds the full history. Reasons are in [docs/decisions.md](./docs/decisions.md).
Update **Last updated** when editing guidance. Update a section’s **Verified against code** note
only after checking that section’s implementation, recording the date, commit, and files inspected.
Navigation checks and editorial changes do not constitute verification of architectural claims.

- **2026-11-15** — Cattle is on main behind `farms.runs_cattle` (default off). Free: groups, pasture moves, and a group's head count. Pro: events and head transfers (`assert_premium(..., 'cattle_events')`); the cattle CSV is a client lock. The migrations must be live before a build that contains cattle is deployed. See [Cattle](#cattle).
- **2026-11-14** — Harvest scale ticket is asked only for town loads and a blank ticket is never a fall-worksheet warning. See [HarvestRecord](#harvestrecord).
- **2026-11-13** — Version 3.6.3: Landlord and Farm Owner Summary are per field per crop with per-crop totals; report PDFs are US Letter with shared AcreLedger branding; the FSA-578 PDF adds Type/Variety; the fall production PDF is landscape with per-crop totals; the spray log PDF names missing details; new tank-mix products default to `fl oz/ac`. See [Landlord Summary Report](#landlord-summary-report) and [SprayRecord](#sprayrecord-2026-standards).
- **2026-11-13** - Ask the Book stays in the app only for the owner's own farm, stays out of marketing, and is not deleted. Removal inventory is under Ask the Book Read Registry.
- **2026-11-09** - Free and Pro are on main. Leave `ENTITLEMENTS_MODE` off. Permanent free record book plus **Pro** ($299/farm/year). Code plans are `free | paid | complimentary` (complimentary is the owner farm only). There is no trial. Spray photo capture is removed. See "Free tier and Pro" in the Stripe billing section.
- **2026-11-01** — `billing_audit_log` records service-role farm_comps insert/update/soft-delete; no client policies and no DELETE trigger.
- **2026-11-01** — Added service-managed farm comps and membership-checked status RPC. The trial start/end line from this change was removed with the trial. Enforcement remains OFF.
- **2026-10-25** — Added approved Privacy, Terms and Refund pages dated November 1, 2026. The checkout trial pass-through described here was removed on 2026-11-09 (Checkout never sets `trial_end`). Allowlist, native purchase suppression, and access enforcement staying off are unchanged.
- **2026-10-19** — Billing rollout allowlist is server-only (`BILLING_ALLOWLIST` via `GET /api/billing-eligibility`). `VITE_BILLING_ALLOWLIST` is unused; empty or unset fails closed to "Billing coming soon".
- **2026-10-17** — Documented compliance profiles (`us-epa` / `au-apvma`), region preferences, the `auPilot` allowlist gate, locale terminology, and the area-unit boundary in a new [Compliance Profiles and Regional Settings](#compliance-profiles-and-regional-settings-australia-pilot) section; `SprayRecord` now shows the real `complianceProfile` union plus `pic` / `waterRate` / `waterRateUnit`. **Corrected:** the equipment UI is live for every user (`VITE_EQUIPMENT_UI_ENABLED` is not a gate), and the service worker uses a network-first navigation route with a 3 s timeout, a precache fallback, and a single retry.
- **2026-10-16** — AU pilot card gated by `VITE_AU_PILOT_ENABLED` / `VITE_AU_PILOT_ALLOWLIST`; failed-sync export routed through `native.shareFile` on iOS and Android; the spray AU migration committed as `20261005162141_add_spray_water_rate_unit_pic.sql`; root clutter gitignored; parked equipment mutations overlaid onto the retained cache on a fail-soft fetch.
- **2026-10-15** — Backup restore is gated to farm owner and admin (the database function is the real gate), `restore_farm_backup` sets a 120 s `statement_timeout`, and a pre-season reset file is treated as an explicit rollover undo. *(Body edited 2026-10-15 in `ddd7261`; logged here 2026-10-17.)*
- **2026-10-13** — Weather proxy quota is 30 requests per minute and 500 per rolling 24 hours. Capacitor/native builds require `VITE_WEATHER_PROXY_URL` and must not ship `VITE_VISUALCROSSING_KEY`.
- **2026-10-07** — Added the pilot-gated equipment and maintenance model. Meter writes, unit conversion, maintenance logging, and cascade soft-delete are tenant-checked atomic RPCs with one-envelope offline replay; companion backup, recovery, AI, and test-data registries include all three tables.
- **2026-10-02** — Web password recovery turns `detectSessionInUrl` off only on `/auth?mode=recovery`, so the one-time PKCE code is exchanged once by the recovery handler. A failed exchange is rejected even when a session already exists. A missing verifier tells the user to use the same browser or app that requested the reset. Sign-in and sign-up keep auto-detect.
- **2026-09-29** — Billing reads period end from subscription items, refuses checkout for a live subscription, and reuses the customer; the trial pass-through in this entry was removed on 2026-11-09. Recovery is PKCE-code-only, and sync replay treats an expired session as an auth problem.
- **2026-09-28** — Became the canonical home for detail AGENTS now summarizes (FSA-578 row construction, grain versioning, DR archive rules, AI retention); rewrote the new-table template to the strict pattern and corrected which tables hide soft-deleted rows (verified against migrations); tech stack updated to Vite 7 / React Router 7; weather roadmap moved to [ROADMAP.md](./ROADMAP.md).
- **2026-09-21** — Aligned reading instructions, clarified verification scope, added generated contents and link checks, and consolidated design guidance. Earlier today: corrected FAB visibility and renumbered the tail sections (old 11→7, 12→8).

---

## Contents

<!-- contents:start -->
- [Recent Changes](#recent-changes)
- [1. Application Overview](#1-application-overview)
- [2. Tech Stack](#2-tech-stack)
- [2b. Visual Design System](#2b-visual-design-system)
  - [Typography Split](#typography-split)
  - [Accessibility (Mandatory Standards)](#accessibility-mandatory-standards)
  - [Text Case & Tracking](#text-case--tracking)
  - [Dark Mode Palette](#dark-mode-palette)
  - [Light Mode Palette](#light-mode-palette)
  - [Color Mode Palette](#color-mode-palette)
  - [Border Radius Standard](#border-radius-standard)
  - [Page Header Pattern](#page-header-pattern)
  - [Field Card Status Pills](#field-card-status-pills)
  - [Bin Capacity Bar Colors](#bin-capacity-bar-colors)
  - [Bottom Navigation](#bottom-navigation)
  - [Auth Screen](#auth-screen)
- [3. Data Architecture](#3-data-architecture)
  - [Field](#field)
  - [Bin](#bin)
  - [PlantRecord](#plantrecord)
  - [SprayRecord (2026 Standards)](#sprayrecord-2026-standards)
  - [Compliance Profiles and Regional Settings (Australia Pilot)](#compliance-profiles-and-regional-settings-australia-pilot)
  - [HarvestRecord](#harvestrecord)
  - [HayHarvestRecord](#hayharvestrecord)
  - [CustomSprayRecord](#customsprayrecord)
  - [TillageRecord](#tillagerecord)
  - [FertilizerApplication](#fertilizerapplication)
  - [GrainMovement](#grainmovement)
  - [Equipment and Maintenance](#equipment-and-maintenance)
  - [Cattle](#cattle)
  - [SavedSeed](#savedseed)
  - [SprayRecipe](#sprayrecipe)
  - [FertilizerRecipe](#fertilizerrecipe)
  - [FsaTractImport](#fsatractimport)
  - [FieldCluAssignment](#fieldcluassignment)
  - [CountyAssignment](#countyassignment)
  - [Rainfall](#rainfall)
  - [Weather Proxy (`api/weather-proxy.ts`)](#weather-proxy-apiweather-proxyts)
  - [Weather Page (`/weather`)](#weather-page-weather)
- [4. State Management Rules](#4-state-management-rules)
  - [farmStore (React Context)](#farmstore-react-context)
  - [Optimistic Update Pattern](#optimistic-update-pattern)
  - [OpResult Convention](#opresult-convention)
  - [farm_id Scoping](#farm_id-scoping)
  - [Backup / Restore Farm Ownership](#backup--restore-farm-ownership)
  - [Owner Whole-Project Disaster Recovery (Implemented Tooling; Deployment/Drills Pending)](#owner-whole-project-disaster-recovery-implemented-tooling-deploymentdrills-pending)
- [5. Database Conventions](#5-database-conventions)
  - [Migration Strategy (Mandatory)](#migration-strategy-mandatory)
  - [Data API Access (Mandatory)](#data-api-access-mandatory)
  - [Tenant Isolation (RLS)](#tenant-isolation-rls)
  - [Profile Membership Protection](#profile-membership-protection)
  - [Stripe Billing (Web Only)](#stripe-billing-web-only)
  - [Account Lifecycle and Native Credential Safety](#account-lifecycle-and-native-credential-safety)
  - [Ask the Book Read Registry](#ask-the-book-read-registry)
  - [Mapper Pattern](#mapper-pattern)
  - [farm_id Rule](#farm_id-rule)
  - [FSA / CLU Upsert Exception](#fsa--clu-upsert-exception)
  - [Soft Delete](#soft-delete)
- [6. Component Patterns](#6-component-patterns)
  - [Icon Shadowing Prevention (Critical)](#icon-shadowing-prevention-critical)
  - [useMemo Rules](#usememo-rules)
  - [fieldMap Pattern](#fieldmap-pattern)
  - [Module-Level Pure Helpers](#module-level-pure-helpers)
  - [Universal Spray Log Export](#universal-spray-log-export)
  - [Spray Entry Chooser (`SprayTypeChooser.tsx`)](#spray-entry-chooser-spraytypechoosertsx)
  - [Field Dashboard (Mobile-First)](#field-dashboard-mobile-first)
  - [Dashboard Crop-Filter Bar (`Index.tsx`)](#dashboard-crop-filter-bar-indextsx)
  - [Season Selector (`SeasonSelect.tsx`)](#season-selector-seasonselecttsx)
  - [Bottom Padding & FAB Visibility](#bottom-padding--fab-visibility)
  - [ReportTable (Responsive Preview Fallback)](#reporttable-responsive-preview-fallback)
  - [Report Readiness and Mobile Export Workspace](#report-readiness-and-mobile-export-workspace)
  - [FSA-578 Acreage Reporting Worksheet](#fsa-578-acreage-reporting-worksheet)
  - [Crop Insurance Production Worksheet](#crop-insurance-production-worksheet)
  - [Landlord Summary Report](#landlord-summary-report)
  - [FieldNotes Component (Auto-Save)](#fieldnotes-component-auto-save)
  - [PWA & Bundling](#pwa--bundling)
- [7. Error Handling Standards](#7-error-handling-standards)
  - [Detailed Error Logging](#detailed-error-logging)
  - [Content Security Policy (CSP)](#content-security-policy-csp)
- [8. Coding Rules & Conventions](#8-coding-rules--conventions)
  - [Verification](#verification)
<!-- contents:end -->

---

## 1. Application Overview

AcreLedger is a mobile-first, PWA-ready agricultural record-keeping and compliance reporting
application for individual farmers and small operations. It solves the problem of
tracking complex, multi-year farm operations — planting, spraying, fertilizing, harvesting, and
grain movement — while generating strict regulatory compliance logs including FSA 578 Acreage
Reports and MDA/state private applicator audit trails. Data is stored per-farm in Supabase with
optimistic UI, offline-capable client-side backup/restore, and printable FSA-compliant reports.
The target user is an individual farmer or small operation, not an enterprise.

The repository includes owner disaster-recovery tooling for a
nightly encrypted whole-project archive in the project owner's personal Google Drive, with full
database/Auth/Storage recovery and an isolated, tenant-aware single-farm extraction workflow.
This operational archive is separate from the signed-in farmer's Settings JSON backup. It must not
be described as operationally proven until deployment verification and both recovery drills pass.

---

## 2. Tech Stack

| Layer | Library / Service | Role |
|---|---|---|
| Framework | React 18 + TypeScript (strict) | UI, hooks, JSX transform |
| Build | Vite 7 + Vite PWA Plugin | Bundler, dev server, service worker |
| Routing | React Router v7 | Page navigation |
| Database | Supabase (Postgres + RLS) | Persistent storage, Row Level Security |
| Auth | Supabase Auth | Session, JWT, user identity |
| Realtime | Supabase Realtime channels | Connection health probe (sync status) and cross-device `profiles.active_season` sync |
| State | React Context (`farmStore.tsx`) | Global client state + CRUD actions |
| UI Components | shadcn/ui (Radix primitives) | Dialog, Select, Alert, Button, Card, etc. |
| Styling | Tailwind CSS v3 | Utility classes, CSS variables for theming |
| Icons | Lucide React | All iconography — no other icon lib |
| Toasts | Sonner | User feedback — success / error / warning / info |
| Validation | Zod (`@/lib/backupSchema`) | Backup file schema validation on restore |
| Weather | Visual Crossing API via authenticated Vercel Function | Current conditions, extended data (gusts, dew point, feels-like), 10-day forecast |
| Rainfall | IEM Stage IV + Supabase RPC | Dual-source precipitation tracking (Radar + DB) |
| Utilities | `@/utils/dates`, `@/utils/numbers`, `@/utils/text` | Pure formatting helpers |
| Mappers | `@/lib/mappers` | Entity ↔ DB row transformation |
| Reports | `@/lib/complianceReports` | CSV & PDF export generators (FSA, spray log, etc.) |
| Native security | Capacitor secure storage + iOS Keychain | Credential/encryption-material storage on native devices |
| Billing | Stripe test or live + Vercel Functions | Web-only Checkout/Portal and signed webhook entitlement mirror; live charges only when BILLING_LIVE_CHARGES=true and the key is sk_live_ |
| Owner DR tooling | Cloud Run Job + Cloud Scheduler + Google Drive + age | Nightly encrypted whole-project off-site backup and isolated recovery; deployment/drills pending |

---

## 2b. Visual Design System

### Typography Split
- **Inter (sans-serif)** — default `font-sans`: all labels, headings, body text, subtitles, buttons, empty states, descriptions, navigation labels.
- **JetBrains Mono (`font-mono`)** — data values only: numbers (bushels, acreage, percentages, prices), dates, timestamps, GPS coordinates, table cells, form field inputs, FSA/EPA/license numbers, scale ticket numbers, version strings.
- **Brand logo** — `font-mono` + `tracking-tighter` on the AcreLedger text is an intentional identity element.
- Form labels inside modals use `font-mono` — acceptable because they annotate data-entry fields.

### Accessibility (Mandatory Standards)
- **Modal Descriptions**: Every `DialogContent` MUST include a `DialogDescription` (can be `sr-only` for visual cleanliness) to satisfy Radix UI accessibility requirements.
- **Label Association**: Every form input MUST have a unique `id` and `name`. The corresponding `Label` MUST use the `htmlFor` attribute to link to that ID.
- **Touch Targets**: Buttons and interactive elements follow a 44px minimum height standard for mobile usability.

### Text Case & Tracking
- **Default**: sentence-case ("Farm overview", "No fields detected").
- **Avoid**: `uppercase` + `tracking-widest` on labels, buttons, or body text — fatiguing on mobile.
- **Acceptable uppercase**: tiny badge pills, table column headers (report context only), legal/regulatory footers.

### Dark Mode Palette
Dark mode uses near-black with a subtle blue undertone — never pure `#000000`. This provides better surface hierarchy and reduces eye strain:
```
--background:  240 6% 4%    (not 0 0% 0%)
--card:         240 5% 8%
--popover:      240 5% 9%
--muted:        240 5% 15%
--border:       240 4% 16%
--sidebar-bg:   240 6% 3%
```

### Light Mode Palette

- The light mode theme is a high-contrast, vibrant palette.
- Background uses a soft pastel denim-blue (`212 40% 91%`).
- Cards and popover elements use pure white (`0 0% 100%`) for crisp visual elevation.
- Typography foreground color uses deep navy-black (`212 80% 6%`) to guarantee high readability.
- Brand colors are highly saturated: Plant/primary green (`142 90% 28%`), Spray/secondary blue (`212 100% 36%`), and Harvest/accent amber (`36 95% 44%`).
- Outlines and borders use defined slate-denim gray (`212 25% 78%`).
- Muted helper/secondary text uses a darker slate-denim gray (`212 25% 30%`) to meet WCAG AA contrast guidelines.

### Color Mode Palette

- Color mode is a bright rainbow/neon alternative to light and dark. The stored theme key is `color` (html class `.color`).
- Do not use pink or magenta as the dominant wash. Background is a warm cream (`48 55% 96%`) plus lime, cyan, sky, violet, gold, and orange page gradients.
- Cards stay white. Foreground is deep navy (`222 47% 11%`) for contrast.
- Chrome accents are lime primary (`142 90% 34%`), cyan secondary (`188 100% 36%`), and gold accent (`38 100% 46%`). Extra hues live on `--hue-lime`, `--hue-cyan`, `--hue-sky`, `--hue-violet`, `--hue-gold`, and `--hue-orange`.
- Color-mode CSS paints nav tabs, field cards, stat cards, crop chips, settings accordions, and headers with those distinct hues. Keep that variety; do not collapse back to one accent.
- Primary action buttons stay high-contrast in color mode: dark forest fill (`#14261a`), white label/icon, white outline. Do not put rainbow or neon fills on text-bearing buttons.
- Farm tokens stay recognizable but neon: plant lime (`142 100% 36%`), spray sky (`210 100% 44%`), harvest orange (`32 100% 48%`).
- Muted helper text uses `222 20% 32%` to stay WCAG AA.
- Color mode is light-based: do not add `.dark` or rely on `dark:` variants. Status bar uses dark icons.

### Border Radius Standard
One consistent radius per element type — no mixing on the same page:
| Element | Radius |
|---|---|
| Inline items, badges, small buttons | `rounded-lg` |
| Cards, sections, containers | `rounded-2xl` |
| Pills, avatar circles | `rounded-full` |
| Progress bars | `rounded-full` |

### Page Header Pattern
Every page follows the same sticky header structure:
```
<header className="sticky top-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border">
  <div className="max-w-lg mx-auto px-4 py-4 flex items-center justify-between lg:max-w-5xl lg:px-8">
    [icon + title + subtitle]  ...  [action button]
  </div>
</header>
```

### Field Card Status Pills
Field cards render a **high-contrast inline labeled pill** next to the field name — not an absolute-positioned corner dot (the old dot pattern was retired because it overlapped thumbnails and failed contrast). The pill maps the field's seasonal activity summary to a label and theme color via `ACTIVITY_TEXT_COLORS`:
- **Planted** (`bg-plant/10 text-plant border-plant/20`): field has a planting record.
- **Activity logged** (`bg-spray/10 text-spray border-spray/20`): field has spray/fertilizer activity but no planting record.
- **No activity** (`bg-muted text-muted-foreground border-border`): no activity this season.

To the right of the card, seasonal activity icons show count-badged sprays (`x<count>`) plus plant/fertilizer markers, colored through the centralized `activityIcons` maps rather than inline classes.

### Bin Capacity Bar Colors
Bin fill bars change color by percentage:
- `bg-harvest` (gold): ≤ 60%
- `bg-amber-500`: > 60%
- `bg-destructive` (red): > 85%

### Bottom Navigation
- Active tab: `text-primary`, bold label, `strokeWidth={2.5}`, an absolute-positioned `bg-primary/10 border-primary/20` pill behind the icon (`-z-10`, `animate-in fade-in`), and a small dot indicator below the label.
- Inactive tab: `text-muted-foreground`, normal weight, `strokeWidth={1.5}`.
- Bar uses `bg-card/90 backdrop-blur-lg`. The activity and reports tabs carry stable coachmark `id`s (`coachmark-activity-tab`, `coachmark-reports-tab`).

### Auth Screen
Dark background matching the app's default theme. Uses a `Sprout` icon hero with the AcreLedger brand name and tagline. The auth card is `rounded-2xl` with `bg-card border border-border`. Inputs use `bg-background` to stand out from the card surface.

---

## 3. Data Architecture

All entities are strictly typed in `@/types/farm.ts`. Every season-specific record carries
`seasonYear: number`. Every record supports soft-delete via `deleted_at: string | null`
(ISO timestamp). Active records always have `deleted_at === null`. Soft-deleted records are
hidden by `deleted_at IS NULL` SELECT policies server-side and by `.filter(r => !r.deleted_at)`
client-side. Exception: `fsa_tract_imports` and `field_clu_assignments` tombstones stay visible to
their farm so conflict-key upserts can resurrect them; client code must filter them. See
[Tenant Isolation (RLS)](#tenant-isolation-rls).

### Field
Physical farm field. Referenced by `fieldId` on all activity records.
```ts
{ id, name, acreage, boundaryAcreage?, lat, lng, intendedUse, fsaFarmNumber, fsaTractNumber,
  fsaFieldNumber, producerShare, landlordName, irrigationPractice, cluNumbers,
  notes, deleted_at, boundary: { type, coordinates } }
```
`acreage` is the field's stored acreage. When CLU assignments exist, display/report code derives the FSA cropland total via `getDisplayFieldAcres` rather than reading this directly.
`boundaryAcreage` (optional, stored in the legacy `fields.operational_acreage` column) is the stable boundary/manual measurement, never overwritten by CLU assignment sync. `getBoundaryFieldAcres` resolves it from this value, else the `boundary` geometry, else (only when no CLU assignments exist) `acreage`. `getDisplayFieldAcres` prefers cropland CLU sum, then boundary, then `acreage` as the final fallback. Unknown boundary acreage is omitted from ordinary updates rather than written as zero; legacy backup restore preserves the existing database value before considering geometry or an unassigned raw-acreage fallback.
`notes` is a TEXT field used for informal scratchpad entries, persisted with auto-save.
`plannedCrops` maps season years to crop names in `fields.planned_crops`. Crop Plan saves field changes together through `save_field_crop_plan`, with a compare against the previous crop for that season. Ordinary field edits leave the column alone. The farm JSON backup includes the plan, and restoring an older backup without the column preserves the existing plan.
`lat`/`lng` may be null if geocoding was skipped — always guard before calling `.toFixed()`.
`boundary` is a GeoJSON Polygon for field geometry.
`producerShare` (0–100%) is the farmer/producer's own share; the harvest modal uses it to pre-suggest the landlord split as `100 - producerShare`.
`landlordName` is the field-level owner/landlord used by the Landlord Summary report; new harvest records prefill it from the field.

### Bin
Grain storage bin. Tracks capacity and identity.
```ts
{ id, farm_id, name, capacity, deleted_at }
```
- **Inventory**: `currentBushels` is a derived value calculated via `getBinTotal()` in the store.

### PlantRecord
Single planting event on a field. Core FSA 578 source record.
```ts
{ id, farm_id, fieldId, fieldName, crop, seedVariety, seedingRate, population,
  acreage, plantDate, timestamp, seasonYear, intendedUse, irrigationPractice,
  producerShare, fsaFarmNumber, fsaTractNumber, fsaFieldNumber,
  cropStatus, cropSequence, fsaStatusCode, plantingPattern, deleted_at }
```
`cropStatus` supports `Planted`, `Prevented Planting`, `Failed`, `Volunteer`, and
`Cover Crop`. `cropSequence` distinguishes first and second crop. `plantingPattern`
stores optional FSA practice/pattern notes. `fsaStatusCode` (`plant_records.fsa_status_code`,
migration `20261120015634`) is an optional manual FSA-578 box 16 code (`FSA_STATUS_CODES`:
I, P, F, S, D, R, V, E, IF, IP, SF, DF, DP; DB CHECK enforces the list). Null means "Auto":
the worksheet derives the code from `cropStatus`/`cropSequence`. `PlantModal` shows it as
"578 STATUS CODE" with an "Auto (X)" default.

The FSA-578 operator name and mailing address (worksheet box 5) are optional
`farms.fsa_operator_name` / `farms.fsa_operator_address`, written only through the
`set_farm_fsa_operator(p_farm_id, p_name, p_address)` RPC (blank clears). Settings → Farm Data
→ "FSA-578 operator" edits them (hidden for AU); `useFsaOperator` reads them fail-soft and
caches them per farm. Saving needs a connection, like renaming the farm. Not in the customer
backup.
- **Acreage default**: `PlantModal`'s "Planted Acres" new-record default and its edit/duplicate fallback use `getDisplayFieldAcres(field, cluAssignments)` — the FSA crop acreage — never a raw `field.acreage` read, mirroring the spray treated-area default below. An edited-ref + CLU-hydration refresh effect preserves manual edits and stored values on edit/duplicate. Historical records were backfilled by migration `20260715130000_backfill_plant_acreage_to_fsa_acreage.sql`. The FSA-578 worksheet apportions this stored acreage across assigned CLUs for split/variety plantings; second-crop and failed/replant rows may repeat the full CLU acreage.

### SprayRecord (2026 Standards)
Pesticide/herbicide application. Refactored for universal private-applicator compliance (45+ states).
Supports multiple products per application (tank-mix) and advanced environmental tracking.
```ts
{ id, farm_id, fieldId, fieldName, sprayDate, startTime, endTime, timestamp, seasonYear,
  products: { product, epaRegNumber, activeIngredients, rate, rateUnit, totalProductAmount, totalProductUnit }[],
  treatedAreaSize, treatedAreaUnit, totalAmountApplied,
  windSpeed, windDirection, temperature, relativeHumidity,
  targetPest, applicatorName, licenseNumber, equipmentId,
  siteAddress, involvedTechnicians, mixtureRate, totalMixtureVolume,
  rei, notes, complianceProfile: 'us-epa' | 'au-apvma', isPremixed, nonCompliant, 
  nozzleType, nozzleSize, pressurePsi, boomHeight, actualSpeed, 
  windSpeedEnd, windDirectionEnd, tempEnd, sensitiveAreaCheck, sensitiveAreaNotes,
  pic, waterRate, waterRateUnit,
  deleted_at }
```
- **End Time Estimation**: Application duration is auto-calculated at a default rate of **60.6 acres/hour** (representing a 100' wide sprayer at 5 mph) with manual override.
- **Treated Area Default**: the "Treated Area Size" pre-fill and every report/export fallback (`useSprayForm`, `Reports.tsx` spray rows, `generateMissouriLog`, `sprayExport.ts`) resolve to the FSA crop acreage shown on the field, never a raw `field.acreage` read. Read-time resolution goes through the shared `getEffectiveSprayTreatedAcres(record, field, cluAssignments)` helper: stored `treatedAreaSize` when present and positive, else `getDisplayFieldAcres(field, cluAssignments)` (CLU cropland wins, then boundary, then `field.acreage`). Current form edits preserve an explicitly stored `treatedAreaSize` (e.g. a partial-field spot-spray). The one-time migration `20260713120000_backfill_spray_treated_area_to_fsa_acreage.sql` intentionally normalized every active historical treated-area value because legacy automatic defaults could not be distinguished from manual entries. It changes only `treated_area_size` and leaves products, stored totals, weather, wind, temperature, humidity, application times, and notes untouched. This historical one-shot is now retired: guarded history plus `acreage_backfill_private.historical_backfills_retired()` prevents reruns after application, including restores without the migration ledger. It must never be used as data repair; recovery of lost partial areas remains an owner decision. Report/export product totals convert the effective treated area to the rate unit for every profile (including square feet), without mutating stored records.
- **Total Product Auto-summing**: The system automatically calculates and persists `totalProductAmount` and `totalProductUnit` for **all** products in the tank mix based on their application rate and the field's treated acreage.
- **Wind Alert**: `WIND_ALERT_MPH = 10` (named constant).
- **Rate unit default**: a new product starts on `DEFAULT_SPRAY_RATE_UNIT` (`fl oz/ac`). `oz/ac` and `lb/ac` are dry weight units and total in pounds; pickers label each unit as liquid or dry weight, the mix step previews the total as the rate is typed, and a dry weight unit shows an amber note. Stored records keep their unit, and prefill from the last spray copies it forward.
- **Non-Compliant / Review Status**: Profile-driven — see [Compliance Profiles and Regional Settings](#compliance-profiles-and-regional-settings-australia-pilot). Under `us-epa`, triggered if any product is missing an `epaRegNumber` or lacks a positive application rate and rate unit; under `au-apvma` the registration-number check is off and PIC / water rate / treated-area-in-hectares are required instead. Legacy records derive this review status in the UI without a database rewrite. Per-product totals are canonical and are recalculated synchronously from rate × treated acres before saving; the top-level `totalAmountApplied` remains only a legacy first-product numeric compatibility value and must never sum unlike units.
- **Active Ingredients**: Documented per-product for compliance; populated automatically from recipes.
- **Universal Standard**: Replaced Missouri-specific labeling with state-neutral agricultural terminology.
- **Weather Recovery**: "Recover Past Weather" feature pulls historical conditions from Visual Crossing based on field location and start time.

### Compliance Profiles and Regional Settings (Australia Pilot)

Spray compliance is **profile-driven**, not US-only. `@/lib/compliance/profiles.ts` is the single source of truth for which fields a record must carry and which product checks apply.

- **Profile IDs** are `'us-epa' | 'au-apvma'`. Stored records may carry legacy placeholders (`'universal'`, `''`, null); `resolveComplianceProfileId()` maps every unknown value to `'us-epa'`. **US behavior is frozen** — never change the `us-epa` field set or its product checks to accommodate a new region; add a profile instead.
- **`us-epa`** requires product names, start/end time, weather, certified applicator, license number, wind direction, crop/site, application method, equipment ID, EPA reg numbers, and rates. All three product checks (name, registration number, rate) are on.
- **`au-apvma`** requires date, start/finish time, applicator, **PIC (property identification code)**, paddock, treated area in hectares, crop/situation, target pest, label product names, rate/dose, **water rate**, equipment type, wind speed, wind direction, and sensitive areas/buffers. `requireRegistrationNumber` is **off** — APVMA approval/permit numbers are captured but only required "when relevant" (NSW EPA), so a missing one must not flag review.
- **Never read `complianceProfile` directly.** Go through `resolveComplianceProfileId()` / `getComplianceProfileFor()`; `getMissingComplianceFields(record, profileId)` and step validation are profile-aware and must stay that way.

**Region preferences** live in `@/store/useAppPreferences.ts`: `{ country: 'US' | 'AU', locale: 'en-US' | 'en-AU', unitSystem: 'imperial' | 'metric' }`, defaulting to US/imperial.

- Preferences are **device-local and scoped by user id** (`${uid}_al_app_prefs`). Every caller must pass the signed-in user id — `useAppPreferences(session?.user?.id)`. Calling it with no id writes the unscoped `al_app_prefs` key that the spray form never reads, which is exactly the 10-05 defect. Hook instances do not share state, so a change only lands on the next remount.
- `RegionManager` (Settings → Account & Display) writes country, locale, and unit system together. `country` selects the default compliance profile via `defaultProfileForCountry()`.
- **The card is gated.** `@/lib/auPilot.ts` `isAuPilotEnabled(identity, env)` shows it only when `VITE_AU_PILOT_ENABLED === 'true'`, or when the signed-in email (case-insensitive) or user id (exact) appears in the comma-separated `VITE_AU_PILOT_ALLOWLIST`. Hiding the card never changes a region the user already chose, so an existing AU user keeps working. Do not mount `RegionManager` unconditionally.
- **Terminology** goes through `@/lib/locale/terms.ts` `term(key, locale)` — AU renders "paddock"/"paddocks" where US renders "field"/"fields". This is a deliberately tiny helper, not a string catalog; full i18n extraction is out of pilot scope. Number formatting goes through `@/lib/locale/numbers.ts` `formatNumber()`, which takes the locale explicitly.

**Area units are converted at the boundary, never stored twice.** `treatedAreaSize` is stored in the unit named by `treatedAreaUnit` (`'ac'`, `'ha'`, `'sqft'`). Rate math goes through `normalizeAreaForRate(value, areaUnit, rateUnit)` and duration math through `normalizeTreatedArea(value, unit, target)`, both in `@/lib/sprayExportFormatters.ts`. Never hand a raw acre figure to an `L/ha` or `kg/ha` calculation — that is the 2.47× error from the 10-05 review. `acresToHectares()` in `@/utils/unitConversion.ts` is the only approved conversion helper.

`pic`, `water_rate`, and `water_rate_unit` are written by `mapSprayToDb` on **every** spray save, US included, so `20261005162141_add_spray_water_rate_unit_pic.sql` is load-bearing for all users. `fields.pic` (`20261005013057`) is likewise sent on every field write.

### HarvestRecord
Grain harvest event.
```ts
{ id, farm_id, fieldId, fieldName, crop, bushels, moisturePercent, harvestDate,
  timestamp, seasonYear, destination: 'bin' | 'town', landlordSplitPercent,
  landlordName, scaleTicketNumber, deleted_at }
```
`landlordSplitPercent` is the landlord's crop-share % for this load (pre-suggested from the field's `producerShare` as `100 - producerShare`). `landlordName` here is a harvest-time override of the field-level `Field.landlordName`; new harvests prefill it from the field but the value is editable per record.
`scaleTicketNumber` is optional. The harvest form asks for it only when `destination` is `'town'`; a bin harvest shows the field only if a ticket is already stored, so it is never dropped silently. Reports never flag a blank ticket.

### HayHarvestRecord
Hay cutting event. Tracked by cutting number per field per season.
```ts
{ id, farm_id, fieldId, fieldName, baleCount, baleType, cuttingNumber,
  timestamp, seasonYear, deleted_at }
```

### CustomSprayRecord
Lightweight log of a spray application performed by an **outside applicator** (co-op / custom
sprayer). Modeled on the hay record — NOT a compliance `SprayRecord` — so the universal spray-log
PDF and the non-compliant review queue stay driven by full `SprayRecord`s. Reached from the Spray
button via `SprayTypeChooser`, not a top-level activity button.
```ts
{ id, farm_id, fieldId, fieldName, date, applicationTime, applicator, recipe?,
  windSpeed?, windDirection?, temperature?, notes?,
  seasonYear, timestamp, deleted_at }
```
- **Required**: `applicator`, `date`, and `applicationTime` (`HH:mm`, local application time).
- **Optional**: `recipe` (free text), weather (`windSpeed`/`windDirection`/`temperature`), and
  `notes`. Weather remains manually editable, but the user can explicitly tap **Pull historical
  weather** after selecting the application date/time. `CustomSprayModal` calls
  `WeatherService.fetchHistoricalConditions` with the field coordinates and does not auto-fetch or
  overwrite manual values when the lookup fails or returns no data.
- **`customSpray`** is a member of `ActivityType` and the `ActivityRecord` union (reuses the spray
  icon/colors). Records render in the Spray tab via `CustomSprayTab` (under the regular `SprayTab`)
  and in All / field history, but are excluded from `sprayExport.ts` and the non-compliant review
  queue.
- **Persistence**: `custom_spray_records` table, CRUD via `useCustomSprayRecords.ts` following the
  same farm-scope, season-stamp, soft-delete, and optimistic-update rules as the other activity
  hooks. In the sync queue `ALLOWED_TABLES` set and in the backup/restore payload +
  `restore_farm_backup` RPC. Mappers: `mapCustomSprayFromDb` / `mapCustomSprayToDb`.

### TillageRecord
Track tillage events (Disk, Cultivation, etc.) per field per season.
```ts
{ id, farm_id, fieldId, fieldName, date, implementType, notes,
  timestamp, seasonYear, deleted_at }
```

### FertilizerApplication
```ts
{ id, farm_id, fieldId, fieldName, fertilizer_formula, acres, date,
  timestamp, seasonYear, created_at, updated_at, deleted_at }
```
Note: `date` is an ISO date string; `timestamp` is Unix ms. Both exist on the same record.
`created_at`/`updated_at` are managed by DB triggers.
- **Acres default**: `FertilizerModal`'s "Acres Applied" new-record default uses `getDisplayFieldAcres(field, cluAssignments)` — the FSA crop acreage — never a raw `field.acreage` read, mirroring the spray treated-area and plant acreage defaults. An edited-ref + CLU-hydration refresh effect preserves manual edits and stored values on edit/duplicate. Historical records were backfilled by migration `20260715120000_backfill_fertilizer_acres_to_fsa_acreage.sql`.

### GrainMovement
Grain in/out of a bin, including sales and contracts.
```ts
{ id, farm_id, binId, binName, type: 'in' | 'out', bushels, moisturePercent,
  price?, destination?, sourceFieldName?, harvestRecordId?, timestamp, seasonYear,
  version, deleted_at }
```
**`bushels` may be negative.** Negative values represent an estimate-vs-actual correction
(more grain removed than estimated). This is intentional business logic — do not block or clamp.
Display with an amber `AlertTriangle` warning only.

#### The "Ghost Row" Prevention Rule
To prevent inventory drift if two sessions edit the same bin simultaneously, all Grain Movement edits must include a **Concurrency Guard**:
- `grain_movements.version` is database-managed and increments on every update. Capture the expected version from the render closure and include it in online and replayed update/delete predicates; never use the activity timestamp as the concurrency token.
- `useGrainMovements` requires the version for online and replayed updates/deletes and optimistically advances the local version only after mapping. Legacy cached rows without a version use `1`, matching the migration default. Never capture the token by mutating a ref or a state-updater outer variable.
- If the count of updated rows is 0, reconcile an already-applied operation, otherwise retain the mutation and notify the user that the record has changed.
- Reconciliation compares strictly validated ISO timestamp strings by their parsed instant, so PostgreSQL `+00:00` serialization matches an equivalent queued `.000Z` value. Other payload values retain recursive exact comparison.

#### Linked Harvest Lifecycle
A bin-destination harvest and its incoming grain movement form one logical operation. Online creation uses `create_harvest_with_grain` with retry-stable IDs. Offline creation stores one harvest queue envelope containing the mapped grain payload; replay sends that envelope, and legacy two-row pairs, through the same atomic RPC. Harvest soft deletion uses `soft_delete_harvests_with_grain`, and a database trigger cascades the same `deleted_at` value to the linked active movement so generic offline replay cannot leave inventory behind. Client optimistic updates and rollback always cover both records.

### Equipment and Maintenance

Equipment is continuous physical state and is never season-scoped. `equipment` owns the machine and meter; `maintenance_schedules` owns recurring reading/day intervals; `maintenance_logs` stores service and repair history. Every child has a composite `(farm_id, equipment_id)` relationship so a cross-farm link cannot exist. Active maintenance task names are unique per machine, case-insensitively.

Meter state is concurrency-sensitive and must never use a client read-then-compare write:

- `update_equipment_reading` locks the machine and keeps the higher reading unless the user explicitly confirms a lower replacement reading.
- `set_equipment_meter_unit` changes the unit, current reading, and every reading-based schedule in one transaction. Miles/kilometres convert together; a change involving hours requires a replacement reading and all affected intervals.
- `log_maintenance` inserts by a retry-stable log ID, updates the meter by the same higher-wins rule, and advances a schedule baseline only when the service date is not older than the stored baseline. A missing service reading never clears a prior reading baseline.
- `soft_delete_equipment_cascade` soft-deletes logs, schedules, and the machine atomically.

Offline calls store one allowlisted RPC envelope. Replay re-stamps `p_farm_id` from the active queue scope, parks missing/deleted targets immediately, and preserves failed equipment work over the next cloud snapshot. Parked work from unrelated tables must not freeze all cloud refreshes. New reading-based schedules snapshot the machine's current reading on creation. Due-day calculations use the user's local calendar date, not UTC midnight.

The `/equipment` route, dashboard card, and Settings link are **live for every user** (enabled in `65bcda4`). No flag gates them; `VITE_EQUIPMENT_UI_ENABLED` survives only as an unread declaration in `src/vite-env.d.ts` and must not be treated as a kill switch. Because `fetchData` loads `equipment`, `maintenance_schedules`, and `maintenance_logs` in the same pass as every other table, the three equipment migrations (`20261006214500`, `20261006233000`, `20261007090000`) must be applied in production before a build ships. Those three fetches are fail-soft, so a missing table keeps the cached equipment copy instead of failing the whole load. The tables participate in strict customer backup/restore, owner recovery, test data, and the read-only Ask the Book registry.

### Cattle

Optional, off by default. `farms.runs_cattle` (set by the Settings "I run cattle" switch through the `set_runs_cattle` RPC and the offline queue) turns on the Cattle home tile, the `/cattle` and `/cattle/:groupId` routes and the "Cattle here now / Last grazed" lines on a field. With it off the app behaves as before and `fetchData` does not query the cattle tables. The setting is read in its own fail-soft query (a database without the column leaves cattle as it was and never fails the load), a switch still waiting in the offline queue wins over the server value, a load that started before a switch cannot overwrite it, and switching on while online reloads so existing cattle rows appear. Not season-scoped. Single account. No dollar fields, no hay tracking, no individual animals, and the AI / Ask the Book tools cannot read these tables.

Tables (all `farm_id`-scoped with RLS, soft delete via `deleted_at`): `cattle_groups` (name unique among live groups per farm, class, `head_count`, current field and date), `cattle_moves` (group, optional field, `moved_on`, head at the time) and `cattle_events` (type, date, `head_delta`, `reason`, `transfer_id`).

```ts
CattleGroup { id, farm_id, name, class: 'cows'|'bulls'|'calves'|'replacement_heifers'|'stockers'|'mixed', headCount, currentFieldId?, currentSince?, notes?, deleted_at }
CattleMove  { id, farm_id, groupId, fieldId?, movedOn, headCount, notes?, deleted_at }
CattleEvent { id, farm_id, groupId, eventType: 'calving'|'weaning'|'working'|'preg_check'|'death'|'head_added'|'head_removed', eventDate, headDelta, reason?: 'shipped'|'moved_to_another_group', transferId?, notes?, deleted_at }
```

Head-change rules (also a table CHECK): calving and head_added are positive, death and head_removed negative, weaning, working and preg_check zero. `head_removed` needs a reason; a death is logged as a death event, never as a removal reason. Dates may be at most one day ahead of the database date (time-zone slack); the UI blocks any date after the device's today.

Writes that touch more than one row are SECURITY DEFINER RPCs (`search_path = ''`, explicit REVOKE/GRANT, farm check through `profiles`):

- `move_cattle_group` writes the move and updates the group's current pasture only when the move is not back-dated.
- `log_cattle_event` writes the event and applies the head delta under a group lock; a retry-stable id makes replay idempotent. **Pro**: calls `assert_premium(farm, 'cattle_events')` after the already-applied return.
- `transfer_cattle_head` writes both halves of a head transfer (a `head_removed` / `moved_to_another_group` and a `head_added`, sharing `transfer_id`) and both counts in one transaction, groups locked in id order. **Pro**, same gate. Weaning's "move N head" uses it.
- `soft_delete_cattle_row` removes a group (cascade), move or event. Deleting an event reverses its head delta but floors the count at zero and never refuses; deleting either half of a transfer reverses both. Not gated: delete stays allowed on a free farm.
- `set_runs_cattle` flips the farm setting.

Free versus Pro: a free farm can add and edit groups (including the head count) and move groups between pastures. Logging events and transfers needs Pro, and so does the cattle CSV export (gated on the client with `isFreeTierLocked`, like the other reports; the locked card uses `cattleCsvLocked`). On a free, enforced farm the Events section shows the upgrade prompt (strings in `src/copy/entitlements.ts`, approved 2026-11-15) and no entry controls; existing events stay visible and deletable. A gated write that reaches the offline queue is parked with the existing "Pro needed to sync this change" outcome. A live save the server refuses with `P0402` shows the Pro wording in the event dialog (`CattleSaveOptions.onPremiumRequired`).

Offline: every write goes through `syncQueue` as an RPC envelope (`__cattle_rpc`). Replay re-stamps `p_farm_id`; group edits and the RPCs for the same group share record keys so they replay in order; P0002 ("group not found") is retried while that group's insert is still queued and parked otherwise. A plain `farms` mutation without a cattle envelope is discarded on replay. Optimistic updates use functional setters and roll back only the ids and fields they touched. A group edit sends `head_count` only when the user changed it, so a stale offline rename cannot overwrite a count an event changed.

Backup and restore include the three tables. A restored active group whose name collides with a live group that is not in the backup is restored renamed (`name (restored)`, then `(restored 2)`...), and the count is reported as `cattle_group_name_conflicts`. Before the upsert the restore parks the name of every live group that is in the backup, so a name that moved from one backed-up group to another since the backup cannot hit the live-name unique index and abort the whole restore (`20261115130000`). Account deletion and the recovery tenant registry include the three tables.

Derived values (`src/lib/cattle/derived.ts`): days on the current pasture, grazing days and head-days per field, and rest days since a field was last grazed. Moves dated after the as-of day are ignored.

CSV: one "Export cattle CSV" action on the Cattle screen writes groups, moves and events with the shared formula-safe quoting (`src/lib/cattle/report.ts`). `src/lib/cattle/export.ts` holds the raw per-table builder (including `transfer_id`); it and `grazingTotalsByField` are plan items that no screen uses yet.

Migrations (apply in order): `20261114120000_cattle_schema_and_rpcs`, `20261114130000_cattle_restore_and_reconciliation`, `20261114140000_cattle_db_fixes`, `20261114150000_cattle_restore_rename_conflicts`, `20261115120000_cattle_events_pro_gate`, `20261115130000_cattle_restore_name_reuse`. They must be live in production before a build that contains cattle is deployed.

### SavedSeed
Seed inventory reference. Not season-scoped.
```ts
{ id, farm_id, crop, variety, supplier, lotNumber, year, notes, deleted_at }
```

### SprayRecipe
Saved tank-mix recipe for reuse on spray records. Not season-scoped.
```ts
{ id, farm_id, name, products: { product, epaRegNumber, activeIngredients, rate, rateUnit }[],
  applicatorName, licenseNumber, targetPest, deleted_at }
```

#### Tank-Mix Product Identity
For the `products` array in SprayRecords, generate a temporary `ui_id` (e.g., `crypto.randomUUID()`) when adding a row in the modal. Use this for React key props instead of array index to prevent input focus loss during reorders.

### FertilizerRecipe
Saved fertilizer formulas for reuse on fertilizer application records.
```ts
{ id, farm_id, name, npkRatio, deleted_at }
```
- **Management**: Users can create, edit, and delete fertilizer recipes directly in the **Settings** page or save a new formula as a recipe while recording an application.
- **Usage**: Saved recipes appear as a dropdown in the Fertilizer Modal for quick data entry.

### FsaTractImport
Imported FSA tract/CLU boundary data owned by a farm and stored canonically as GeoJSON. Not season-scoped.
```ts
{ id, farmId, tractKey, filename, featureCount, geojson, importedAt, deletedAt }
```
- **DB table**: `fsa_tract_imports` stores `farm_id`, `tract_key`, `filename`, `feature_count`, `geojson`, `imported_at`, and `deleted_at`.
- **Conflict key**: One active/restoreable import per farm/tract key. Inserts and backup restore replays use upsert conflict `farm_id,tract_key` so a re-import restores a soft-deleted tract instead of violating the unique constraint.
- **Mappers**: Use `mapFsaTractFromDb` and `mapFsaTractToDb` from `@/lib/mappers.ts`.
- **Input formats**: `parseCluFile` is the shared entry point for GeoJSON (`.json`/`.geojson`)
  and ESRI shapefile ZIP (`.zip`). ZIP conversion runs locally through `shpjs`; a complete
  shapefile needs usable geometry/DBF attributes and identifiable projection information.
- **Tract grouping**: A single source file may yield multiple farm/tract collections. Farm and
  tract attributes take priority; a filename such as `4251-9747.zip` is the fallback when the
  features lack those identifiers. Generic unidentified files fail with corrective guidance.
- **Acreage parsing**: CLU acres must parse as positive finite numbers (comma-formatted strings
  allowed). When the source property is missing or invalid, fall back to Polygon/MultiPolygon
  geometry; reject assignment persistence when acres are not greater than zero.
- **Bundled data**: imported tracts may replace bundled tract data with the same tract key in
  assignment flows. Use `loadKeyedTractCollections` when tract keys must stay attached to GeoJSON.
- **Office request workflow**: `FsaRequestSheetDialog.tsx` uses `fsaOfficeRequestSheet.ts` to
  generate a worksheet requesting digital CLU boundaries from FSA. The user guidance links to
  farmers.gov and the service-center locator and states that both GeoJSON and shapefile ZIPs load
  directly. The worksheet is a data request, not an official USDA form.

### FieldCluAssignment
Farm-owned assignment from one CLU inside a tract to one AcreLedger field. Not season-scoped.
```ts
{ id, farmId, fieldId, tractKey, cluNumber, acres,
  landUse: 'cropland' | 'non_cropland', assignedAt, deletedAt }
```
- **DB table**: `field_clu_assignments` stores `farm_id`, `field_id`, `tract_key`, `clu_number`, `acres`, `land_use`, `assigned_at`, and `deleted_at`.
- **Conflict key**: One active/restoreable assignment per farm/tract/CLU. Inserts and backup restore replays use upsert conflict `farm_id,tract_key,clu_number` so reassignment restores soft-deleted rows safely.
- **Mappers**: Use `mapFieldCluAssignmentFromDb` and `mapFieldCluAssignmentToDb` from `@/lib/mappers.ts`.
- **Counts**: Assigned/unassigned totals must compare assignments against the same CLU universe being displayed, and must exclude soft-deleted assignments.
- **Acreage**: Persisted field acreage may be rounded for display/state, but the source CLU feature acres must not be mutated.
- **Positive acreage**: `backupSchema.ts` requires positive CLU feature acres, CLU assignment acres, plant `acreage`, spray `treatedAreaSize`, and fertilizer `acres` (field `acreage` is non-negative because a new unmeasured field may be 0). The database enforces `field_clu_assignments.acres` as `NOT NULL CHECK (acres > 0)`; that migration raises on historical non-positive rows so they get manual review instead of a silent rewrite.
- **Field sync**: each assignment toggle calls `syncFieldAcreageAndClus` (`TractAssignmentFlow.tsx`), which updates only the field's `cluNumbers`. It reads `displayAssignments` (persisted + legacy) through `getFieldAssignmentsWithDelta`, and an order-independent no-op guard skips redundant writes.

### CountyAssignment
Farm-owned physical county of one field or one CLU. Derived from boundary geometry; the farmer's manual corrections persist. Not season-scoped. Rules: [docs/agents/county.md](./docs/agents/county.md).
```ts
{ id, farmId, subjectType: 'field' | 'clu', subjectKey, fieldId, tractKey, cluNumber,
  countyFips | null, countyName, stateAbbr, mappedAcres, proportion, manualAcres,
  method: 'geometry' | 'centroid' | 'manual' | 'unresolved',
  reviewStatus: 'ok' | 'needs_review' | 'reviewed', reviewReason,
  geometryHash, datasetSource, datasetVersion, calculatedAt, deletedAt }
```
- **DB table**: `county_assignments`, one live row per `(farm_id, subject_type, subject_key, county_fips)` (partial unique index, so no tombstone is resurrected). Reference data lives in `county_boundaries` (Census TIGER/Line, versioned, read through `get_county_boundaries`).
- **Soft delete**: through `soft_delete_county_assignment`, because the SELECT policy hides deleted rows. Sync replay routes `soft_delete` on this table to the RPC.
- **Mappers**: `mapCountyAssignmentFromDb` and `mapCountyAssignmentToDb` (Zod `countyAssignmentSchema`).
- **Reports**: read through `buildCountyReportContext`; production for a field in several counties is allocated by mapped share and labeled estimated.

### Rainfall
High-resolution precipitation tracking using the **Rain API** (IEM Stage IV radar + field-based historical lookups).
The system uses a **Dual-Source Lookup** strategy to ensure data reliability and range coverage.

#### Rain API Core Logic
- **Primary Source (Radar + DB merge)**: Rain API returns fixed windows (`rain.24h`, `rain.72h`, `rain.168h`) via `GET /rain?lat=X&lon=Y&field_id=Z`. The API merges IEM Stage IV (CONUS radar) with Supabase RPC server-side, taking the MAX of both sources per window.
- **Custom Ranges**: Since-planting and since-spray rainfall are fetched via Rain API `GET /rain?lat=X&lon=Y&field_id=Z&start_date=A&end_date=B`. Returns `{ rain: { total: number }, rainMm: { total: number } }`. Including coordinates ensures the hybrid IEM radar merge is active for historical periods.
- **Coordinate Precision**: Lat/Lng are rounded to **4 decimal places** for consistent matching with the 4km radar grid.
- **Centroid Logic**: Polygon boundaries automatically fall back to centroids if explicit field coordinates are null or invalid.

#### Service Reliability
- **Service Cache**: `RainService` implements a 30-second `promiseCache` to deduplicate concurrent requests (e.g., when switching between tabs or fields rapidly).
- **Data Warning**: The API includes `dataWarning` when >10% of hourly data is missing or when Supabase merge adds rain beyond IEM. Passed through to UI.
- **API Fallback**: Custom range calls return `0` gracefully on failure to prevent UI crashes.

Weather rainfall fallbacks use completed calendar days in the provider location's timezone (Yesterday / Last 3 days / Last 7 days), excluding today's mixed observation/forecast total. `rainfallBasis` switches labels to rolling hours only after a successful radar lookup. Missing fallback days and failed historical range lookups remain unavailable (`null`), not zero; range failures include `dataWarning`. WeatherBar uses the weather response's resolved coordinates for radar rainfall, never an unrelated first field. Explicit saved ZIP/coordinates take priority over field defaults on the weather page.

### Weather Proxy (`api/weather-proxy.ts`)
Every weather build, including local `npm run dev`, Capacitor, and production web, uses an authenticated Vercel Function so the Visual Crossing key never reaches the client. Capacitor and other native builds require `VITE_WEATHER_PROXY_URL`. The client does not read `VITE_VISUALCROSSING_KEY`; local dev needs `vercel dev` or `VITE_WEATHER_PROXY_URL` pointing at a deployed proxy. `WeatherService` sends the current Supabase access token; the function validates it with `auth.getUser`, validates the requested timeline endpoint, location, and query allowlist, then safely builds the upstream request. Only `GET` and `OPTIONS` are supported, and the upstream request times out after 10 seconds. Upstream non-2xx responses are returned as `502` without the provider body.

The function requires the server-only Vercel variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VISUALCROSSING_API_KEY`, and `ALLOWED_ORIGINS`. CORS uses exact comma-separated origins and fails closed for requests carrying an unknown origin; deployed web aliases and `capacitor://localhost` must be listed explicitly. Environment changes require a new Vercel deployment.

Per-user quotas are enforced by `consume_weather_proxy_request()` from migration `20260928120000_add_weather_proxy_daily_rate_limit.sql` (it replaced the minute-only counter in `20260721211903_add_weather_proxy_rate_limit.sql`): 30 calls per authenticated user per fixed one-minute window, and at most 500 calls per rolling 24 hours. The counter table is isolated in the non-exposed `weather_proxy_private` schema. The public wrapper is `SECURITY DEFINER`, has an empty `search_path`, derives the user from `auth.uid()`, and is executable only by `authenticated` and `service_role`. Quota exhaustion returns `429`; database/RPC failure fails closed with `503`. A missing server `VISUALCROSSING_API_KEY` returns `500` before the quota RPC runs.

A second, global UTC-day spend cap covers every weather-proxy caller together: `usage_private.provider_daily_usage` incremented by `increment_provider_daily_usage('weather', cap)`, executable only by `service_role`. The cap is `WEATHER_DAILY_CAP` (default 2000). Exhaustion or RPC failure returns HTTP `503`. Ask the Book uses the same table with provider `'ai'` and `AI_DAILY_CAP` (default 500). Weather and Ask the Book responses set `Cache-Control: no-store`.

### Weather Page (`/weather`)
Full-page weather dashboard accessible by tapping the WeatherBar on the Index page. Provides agricultural weather intelligence beyond the summary bar.

#### Route & Navigation
- **Path**: `/weather` — registered in `App.tsx` alongside other page routes.
- **WeatherBar contents**: temperature, wind (arrow points downwind), rain total, and today's rain chance, in one row at the original 96px minimum height (no extra provider call; no spray verdict here by owner decision 2026-11-13). Humidity shows from the `sm` breakpoint up; the rain total hides below 360px.
- **Entry**: WeatherBar (Index page) is wrapped as a clickable element with `useNavigate('/weather')`. The zip-code form inside uses `stopPropagation` so editing still works.
- **Location sharing**: Reads from the same `localStorage` key (`${userId}_al_zip`) as WeatherBar. Uses saved coordinate strings or first field coordinates before requesting browser GPS; saved zip codes are used directly for weather without prompting for GPS.

#### Data Flow
- `WeatherService.fetchExtendedWeather(location)` - single Visual Crossing call requesting `/last7days/next10days` with elements: `datetime`, `tempmax`, `tempmin`, `temp`, `feelslike`, `humidity`, `dew`, `windspeed`, `windgusts`, `winddir`, `precip`, `precipprob`, `cloudcover`. Returns current conditions, 7-day rainfall history, and 10-day forecast.
- Auto-refreshes every 15 minutes, and only while the page is visible (`AUTO_REFRESH_MS` in `Weather.tsx`); a tab that was hidden longer than that reloads when shown again. The WeatherBar does not poll.
- `precipProb` is the higher of the provider's current-conditions chance and today's forecast chance (`rainChanceToday` in `WeatherService`), because the current-conditions value describes observed weather.
- Section order: current conditions (temperature, wind dial, rainfall totals), spray conditions, radar preview, 10-day forecast. The location search is hidden behind the header's Change location button once weather is showing. The radar preview ignores touches so the page scrolls; tapping it opens the full-screen radar. Wind arrows point where the wind is blowing to (`getDownwindRotation`).
- Uses its own `extendedCache` promise cache, separate from the WeatherBar's `promiseCache`.
- Aborts in-flight weather requests on unmount so leaving `/weather` does not update state after navigation.

#### Weather Types (`@/types/weather.ts`)
- **`ForecastDay`**: `{ date, tempHighF, tempLowF, rainChance, precipIn }` — one row in the 10-day forecast.
- **`ExtendedWeatherData`**: Current conditions plus forecast array, rainfall history (24h/72h/168h), `isRainingNow`, `gusts`, `dewPoint`, `feelsLike`. Radar coordinates are resolved separately from saved coordinates, field coordinates, or browser GPS.

#### Weather Components (`@/components/weather/`)
- **`RadarEmbed`**: Windy.com radar iframe with fullscreen expand via `createPortal` to document body. Includes loading spinner (15s timeout), error fallback, body scroll lock when expanded, restoration of the prior body overflow value on close, and a single AcreLedger close bar above the interactive map.
- **CSP requirement**: Windy radar embeds require `https://www.windy.com` in both `child-src` and `frame-src` in `index.html`. Without this, the browser blocks the iframe even though the React component renders correctly.
- **`ForecastGrid`**: 2×5 grid of `ForecastDay` cells with weather emojis, rain-chance progress bars, high/low temps. Today cell highlighted with blue border.
- **`SprayDecisionMatrix`**: Renders a GO / CAUTION / WAIT verdict from `evaluateSprayConditions` in `@/lib/weatherHelpers.ts` using current temp, humidity, wind, wind direction, and precip probability. Rendered on `/weather` alongside the radar and forecast.

Planned decision-support cards (field workability, frost and freeze, rain window, atmosphere) are tracked in [ROADMAP.md](./ROADMAP.md). They are not built; do not treat them as architecture.

---

## 4. State Management Rules

### farmStore (React Context)
Single global store in `farmStore.tsx`. Exposes all entity arrays, their setters, `session`,
`farm_id`, `farmName`, `activeSeason`, `viewingSeason`, and all CRUD action methods. Accessed everywhere
via `useFarm()`.

### Optimistic Update Pattern
Every mutation follows this exact sequence — no exceptions:
1. Guard: `if (!farm_id) → toast.error('No farm selected.'), return false` (always the first line)
2. Validate inputs → return false on invalid
3. Call mapper (`mapXToDb`) — **BEFORE** touching state. Ensuring all optional fields default to **`null`** (not `undefined`).
   → mapper throws: toast.error, return false, do NOT touch state or DB
4. **Capture the rollback snapshot from the render closure *before* the optimistic setter.** Each hook receives its current entity array as an argument and resolves `previous = collection.find(item => item.id === id)` before calling `setState`. Do not mutate an outer variable inside the state updater to capture the snapshot — that depends on React's eager-update timing and is the pattern the grain hook was refactored away from. See `useGrainMovements` / `useFieldsAndBins` for the reference form.
5. Apply optimistic state update via functional setter
6. Await the Supabase operation inside `try...catch`; assign a thrown exception to `error` so rollback still runs
7a. Success (`error` is null and the `{ count: 'exact' }` result matches the expected row count): toast.success, return true
7b. Error: roll back state to the closure-captured snapshot, toast.error (with detailed Postgres message), return false

Offline bulk/cascade operations use one `syncQueue.enqueueMutations` batch or one atomic RPC envelope — never a per-record `enqueueMutation` loop. Web persists the whole batch in one encrypted localStorage update; native uses transactional SQLite `executeSet`. This is required for bulk activity deletes and offline field/tract deletion cascades so local rollback cannot disagree with a partially persisted queue. Equipment cascade deletion and meter-unit changes use one RPC envelope because their database functions own the whole transaction. Field-delete batches place assignments before the field, and the `fields_cascade_soft_delete_to_clu_assignments` trigger makes direct field replay transactionally cascade any remaining assignments. Online field deletion uses the `SECURITY INVOKER` `soft_delete_field_with_clu_assignments` RPC. Sign-out fails closed unless cache cleanup removes the current farm's pending queue before ending the auth session. If the native SQLite store cannot be opened, a confirmed emergency sign-out may end the session without clearing that unreadable store; the file remains on the device and is not treated as a successful queue clear. Account deletion stays blocked while the store is unreadable. Native iOS builds must keep `CapacitorSQLite.iosIsEncryption: true` in `capacitor.config.ts` (the plugin treats a missing key as encryption off, which prevents opening the store and previously blocked Sign Out).

Replay reconciliation (all tables, not only grain) compares queued values with the row Postgres
already stored. ISO timestamps are compared as instants after strict validation, because PostgreSQL
may return `+00:00` where the client queued the equivalent `.000Z`; raw string equality would
falsely retain an already-applied mutation. All other payload values use exact recursive equality.

Expired sessions are handled separately from mutation failures. A device that was offline long
enough for its access token to lapse gets HTTP 401 / `PGRST301` / "JWT expired" on replay. Replay
refreshes the session once per drain (`supabase.auth.refreshSession()`) and restarts from the
remaining queue; if the refresh fails it pauses, shows a "session expired" warning, returns `false`
(so the store does not overwrite local state with a cloud snapshot), and leaves every `retry_count`
untouched. Only genuinely permanent errors (constraint, RLS) increment retries.

### OpResult Convention
All add / update / delete operations on every hook return `Promise<boolean>`:
- `true` = record committed to DB
- `false` = blocked (validation, no farm) or rolled back (DB error)
- **Never returns `undefined`.** Callers (e.g. modals deciding whether to close) rely on this.

### farm_id Scoping
Every Supabase write is scoped to `farm_id`. The null guard is always the **first line** of
every mutation function — before validation, mapping, or any state change.

### Backup / Restore Farm Ownership
Backup files may contain stale, missing, or foreign `farm_id` values because users can restore
older exports or pre-fix local cache data. Restore must always treat the currently selected
`farm_id` as authoritative:
- Before calling any `mapXToDb` mapper in `restoreFromBackup`, merge `{ ...record, farm_id }`
  into every restored farm entity record.
- FSA tract imports and CLU assignments use camelCase `farmId` in app state, so merge
  `{ ...record, farmId: farm_id }` before calling `mapFsaTractToDb` or
  `mapFieldCluAssignmentToDb`.
- Backup files must preserve CLU setup with `fsaTracts` and `cluAssignments`; the schema also
  accepts the Settings export metadata field `backupDate`. New exports carry `backupVersion`;
  unversioned legacy exports are normalized before strict validation.
- Settings and pre-rollover exports explicitly include every supported collection, including equipment, maintenance schedules, and maintenance logs, and including empty
  arrays, and must pass `backupSchema` before the file is downloaded. A schema-validation failure
  stops season rollover before `profiles.active_season` or local season state changes.
- The Supabase `restore_farm_backup` RPC payload must send normalized database rows, including
  `fsa_tract_imports` and `field_clu_assignments`, using the same current `farm_id`.
- Restore SQL must replay `fsa_tract_imports` by `farm_id,tract_key` and
  `field_clu_assignments` by `farm_id,tract_key,clu_number`, while rejecting conflicting row IDs
  that already belong to another farm.
- Generic restore helpers operate one payload row at a time and include only JSON-present
  columns in each insert/update. Missing legacy properties therefore use database defaults on
  new rows and preserve existing values on matching rows instead of becoming `NULL`.
- Known legacy zero acreage is repaired only from matching backup field/CLU/tract data. Negative
  or unrecoverable acreage remains a validation error. Spray recipe crop/site is preserved as
  `cropOrSiteTreated` / `crop_or_site_treated`.
- Never hydrate React state directly from raw backup arrays after a restore. Normalize records
  first so localStorage, in-memory state, and Supabase stay aligned.
- Restore must fail without mutating state if the RPC returns an error.
- Season rollover requires a completed cloud load and no pending sync mutations. It downloads
  the pre-season JSON backup, then calls `start_pre_season_reset`. The new season is shown
  immediately and rolled back if that call fails. The server compare-and-sets `profiles.active_season`.
- Manual rollover advances exactly one year from the active season, up to the allowed
  `currentYear + 1` ceiling. The store rejects no-op and backwards requests before backup creation.
- `profiles.active_season` is constrained in Postgres to `[2000, currentYear + 1]`, and the
  `restore_farm_backup` RPC validates the same range before replaying any entity rows.
- Active-season changes propagate across devices through a user-filtered Supabase Realtime
  subscription on `profiles` (which must stay in the `supabase_realtime` publication); focus,
  visibility, and online refreshes recover after socket suspension.
  A device viewing the previous active season advances to the new active season; an intentionally
  different historical selection is preserved when valid and otherwise clamped.
- Only the farm owner or an admin may restore a backup. Workers may still download backups. The database function is the real gate. Until the role column exists, the app treats a missing role as allowed so profile load and restore stay usable, and the migration must be deployed before relying on the button gate.
- The restore confirmation says records deleted after the backup come back, newer edits to those same records are replaced, and records that are not in the file stay in the book.
- `restore_farm_backup` sets `statement_timeout` to 120 seconds for that call.
- A pre-season reset file (name starting with `Pre_Season_Reset_`, or a non-empty `rolloverDate`) is an explicit undo of season rollover. The warning says everything entered since gets rolled back. Only when that undo flag is sent, rows in collections present in the file and absent from the snapshot are soft-deleted. An ordinary restore still leaves rows that are not in the file in place. Uploading that file still uses `restore_farm_backup`, which stays Pro.
- The latest server pre-season snapshot can be undone with `undo_pre_season_reset` without a Pro plan. That RPC restores only the caller's newest snapshot from the last 30 days and does not call `assert_premium`. On a free farm in enforce mode the undo does not rewrite Pro-only tables or gated field and harvest columns.
- Owner snapshot recovery requires the farm name and then the word `RESTORE`. Merge still uses one confirmation, `MERGE-MISSING-DATA`.

### Owner Whole-Project Disaster Recovery (Implemented Tooling; Deployment/Drills Pending)

> **Status: not yet deployed.** The tooling is implemented; scheduling, Drive uploads, and both live
> recovery drills are unproven. Do not describe this as operational.

The customer-facing JSON backup above is a portable active-record snapshot for one signed-in farm.
It is not the system disaster-recovery archive. The authoritative implementation plan is
`docs/plans/2026-09-10-owner-disaster-recovery-google-drive.md`; operational procedures live in
`docs/runbooks/full-project-recovery.md` and `docs/runbooks/single-farm-recovery.md`.

Implemented design:

- One owner-controlled personal Google Drive connection, not one connection per farm.
- A containerized Google Cloud Run Job runs nightly at 02:00 `America/Chicago` through Cloud
  Scheduler. Retention is 30 successful daily archives plus 12 successful monthly archives.
- The package covers roles, schema, all application and private data (including soft-deleted
  rows), Supabase Auth, Storage metadata, actual Storage object bytes, and a non-secret project
  configuration inventory. Database backups alone do not contain Storage object bytes.
- Legacy spray notes may still hold one `[ATTACHMENT:data:image/…;base64,…]` token. New capture
  is gone. Those tokens must remain intact in the owner archive; AI-boundary data minimization
  does not apply to disaster recovery.
- The complete package is checksummed, compressed, and public-key encrypted before Drive upload.
  Runtime credentials stay in Google Secret Manager; the worker receives only the encryption
  public key, while the owner keeps the private recovery key offline in two locations.
- A run succeeds only after dump, Storage export, manifest/checksum generation, encryption, Drive
  upload, and remote size/integrity verification. Monitoring must alert on a failed run, revoked
  Drive authorization, or the absence of a verified archive for 30 hours.
- Drive retention runs only after the current archive is verified. It may delete expired verified
  app-created archives and fully identified same-folder encrypted archives left unverified by an
  interrupted worker. It must never delete unrelated or merely malformed files or the last
  known-good archive.
- A same-day archive suppresses another run only when ledger, status, archive verification marker,
  manifest ID, and SHA-256 all agree. Unverified uploads never participate in retention; a failed
  verification deletes its upload immediately.
- Bump the manifest version whenever archive layout or recovery semantics change.

Single-farm recovery is deliberately indirect. Restore the whole encrypted archive into a
temporary isolated Supabase project, disable Cron/webhooks/email/`pg_net` and other outbound side
effects, verify the source manifest, and then extract exactly one `farm_id` through a checked-in
tenant ownership registry. The registry classifies direct `farm_id` tables, user-owned rows,
indirect relationships, global infrastructure, and derived data; an `information_schema` test must
fail when a new farm-owned table is unclassified.

Storage ownership remains deliberately fail-closed during selective recovery. The current extractor
attributes no object automatically and places every Storage key from the restored project—including
other farms' keys—into `manualReview`. An operator may copy only a key that can be tied to the selected
farm with certainty.

The owner recovery CLI must dry-run first, create a fresh verified pre-recovery backup, reject
cross-farm rows/ID collisions, and scope all production writes to the selected farm and exact user
IDs. Default merge mode inserts missing data and reports conflicts. Snapshot mode may upsert the
selected snapshot and soft-delete target-farm rows absent from it, but it never hard-deletes farm
records or changes another farm. Existing Auth users are preserved; selectively deleted users are
recreated through `scripts/recovery/recreate-auth-user.ts`, which requires a verified pre-recovery backup and exact typed confirmation, invites through the Auth Admin API,
accepts only an empty trigger-created farm for reassignment, atomically remounts a surviving old
profile onto the new Auth ID, compensates a failed attach by deleting the new Auth user, and remaps
only registry-declared user columns in a newly checksummed bundle. They receive fresh sessions rather
than copied historical sessions. Full-project and isolated SQL restores must use
`npm run restore-isolated --prefix scripts/recovery -- --plaintext-dir <verified-decrypted-directory> --confirm-isolated-ref <isolated-project-ref>`;
do not replace it with a hand-written `psql` sequence. `restore-isolated.ts` is authoritative for the
declared order, including `auth-schema.sql`, `storage-schema.sql`, required `privileges.sql` after
schema files and before data, and optional migration schema/data files. It fails on missing required
artifacts, then executes `RECOVERY_SIDE_EFFECT_DISABLE_SQL` after
schema load to unschedule Cron jobs, disable outbound webhook triggers, and remove application
Realtime publications. It verifies they are neutralized before enabling replica mode and loading
data. A complete-project disaster uses
the full Auth restore path.

---

## 5. Database Conventions

### Migration Strategy (Mandatory)
- **Unique Timestamps**: Every migration filename MUST start with a unique **14-digit timestamp** (`YYYYMMDDHHMMSS_name.sql`). This prevents collisions in the Supabase CLI.
- **Example**: `20260514100000_fix_security.sql`.
- **Filename references are historical anchors**: migrations cited by name in these docs (acreage backfills, preserved grant/protection and quota migrations) document provenance. If a cited migration is ever renamed or squashed, the stated rule — not the filename — remains authoritative; update the citation instead of re-deriving the rule from the file.

### Data API Access (Mandatory)

Migration `20261102020303_db_hardening_maintain_search_path.sql` revokes only PG17
MAINTAIN from anon, authenticated and PUBLIC on every public table, partitioned
table, view and materialized view. It revokes schema-local postgres default
MAINTAIN grants to API roles where authorized. Global default grants are additive:
schema-local revokes do not cancel global grants. postgres cannot change
supabase_admin defaults; new public relations must explicitly revoke MAINTAIN
from these roles (no event trigger is installed). Service-role privileges remain intact.
The migration pins only the object-free retired-backfill function to an empty
search path and reports other unpinned non-extension functions without changing them.
The paired SQL in `supabase/rollbacks/` restores authenticated MAINTAIN only on
the 22 observed tables and resets that function's search path; it does not restore
unsafe defaults or anon/PUBLIC grants. Run `npm run test:db-hardening` and
`npm run rehearse:db-hardening` for disposable PGlite evidence.

Starting May 2026, Supabase requires explicit `GRANT` statements for all tables exposed via the Data API (`supabase-js`). Every new **farm-owned** table uses this strict template (the `custom_spray_records` / `work_requests` pattern):
```sql
-- Grants: no DELETE (soft delete only) and no anon access
GRANT SELECT, INSERT, UPDATE ON public.your_table TO authenticated;
GRANT ALL ON public.your_table TO service_role;

ALTER TABLE public.your_table ENABLE ROW LEVEL SECURITY;

-- Soft-deleted rows stay unreadable even if a client query forgets the filter
CREATE POLICY your_table_select ON public.your_table
  FOR SELECT TO authenticated
  USING (farm_id = (SELECT farm_id FROM public.profiles WHERE id = auth.uid())
         AND deleted_at IS NULL);

CREATE POLICY your_table_insert ON public.your_table
  FOR INSERT TO authenticated
  WITH CHECK (farm_id = (SELECT farm_id FROM public.profiles WHERE id = auth.uid()));

CREATE POLICY your_table_update ON public.your_table
  FOR UPDATE TO authenticated
  USING (farm_id = (SELECT farm_id FROM public.profiles WHERE id = auth.uid()))
  WITH CHECK (farm_id = (SELECT farm_id FROM public.profiles WHERE id = auth.uid()));

-- Block edits to already-deleted rows; still allows the soft-delete transition itself
CREATE POLICY "Restrict updates on deleted rows" ON public.your_table
  AS RESTRICTIVE FOR UPDATE USING (deleted_at IS NULL) WITH CHECK (true);

CREATE INDEX ON public.your_table (farm_id, deleted_at);
```
Also add the table to the sync queue `ALLOWED_TABLES`, backup schema and `restore_farm_backup` (if it belongs in the customer backup), the AI read registry, and `scripts/recovery/tenant-registry.ts`. Non-farm infrastructure tables (billing, quotas) use their own reviewed grants and usually no client write access.

### Tenant Isolation (RLS)

> **Verified against code:** 2026-09-28 against migrations only (commit not recorded):
> `20260628100000_revoke_core_hard_deletes`, `20260629110000_update_policies`,
> `20260709120000_custom_spray_records`, `20260723140134_work_requests`, and
> `20260905092000_soft_delete_parity_fsa_clu`. Later migrations were not audited for policy changes.
> Scope: farm-table grants and soft-delete policies.

Every farm-owned table has RLS enabled with policies that restrict access to the caller's `farm_id` through `public.profiles`. Current state:

- **Core tables** (`fields`, `bins`, `plant_records`, `spray_records`, `harvest_records`, `hay_harvest_records`, `fertilizer_applications`, `tillage_records`, `grain_movements`, `saved_seeds`, `fertilizer_recipes`, `spray_recipes`), plus `custom_spray_records` and `work_requests`: no `DELETE` grant for `authenticated`, a SELECT policy with `deleted_at IS NULL`, and the restrictive "Restrict updates on deleted rows" policy. Soft-deleted rows are therefore invisible and immutable to clients; restores go through `restore_farm_backup`.
- **`fsa_tract_imports` and `field_clu_assignments`**: no `DELETE` grant, but the SELECT policy intentionally omits `deleted_at IS NULL` and there is no restrictive update policy, so their conflict-key upserts can resurrect tombstones. Client code must filter soft-deleted rows for these two tables. A new table must not copy that omission: `npm run verify:migrations` (`scripts/farm-table-migration-guard.mjs`) requires `deleted_at IS NULL` on a client SELECT policy.
- **Legacy grant:** the core tables still carry a `GRANT SELECT ... TO anon` from `20260628100000`. It exposes no rows because every policy targets `authenticated`, but new tables must not copy it. Pending production apply (owner approval): `20261017041928_apply_missing_safeguards.sql` revokes those grants and applies the unique-active-grain and tenant-FK guards.

Restore works through the authenticated `restore_farm_backup` `SECURITY DEFINER` wrapper; its internal restore helpers must not be granted to `anon` or `authenticated`.

### Profile Membership Protection
`public.profiles` is the farm-membership security boundary used by RLS. Authenticated clients may select only their own profile and directly update only `active_season` and `onboarding_complete`. They must not be granted direct authority to change `id` or `farm_id`, insert a profile, or delete one; trusted farm assignment remains behind the `ensure_user_farm` security-definer flow. Migration `20260720165352_protect_profile_farm_membership.sql` owns these column grants and policies.

The live auth integration suite verifies forbidden operations by asserting PostgreSQL code `42501`. Its probes must be harmless: same-value protected-column updates, duplicate-ID insert attempts, and delete queries with contradictory filters. Successful preference checks also use same-value writes so verification cannot alter the QA account.

### Stripe Billing (Web Only)

`farm_comps` is service-managed billing infrastructure, soft-deleted through `deleted_at`, with no client table grants. `get_farm_comp_status` exposes only live status/expiry to the caller's current farm membership. No comp IDs are seeded. `billing_audit_log` is a service-role-only append table (RLS enabled, no client policies, grants match `farm_comps`) with an AFTER INSERT OR UPDATE trigger on `farm_comps`: action `insert` on insert, `soft_delete` when `deleted_at` first becomes set, otherwise `update`. There is no DELETE trigger. Comps and the audit log are excluded from customer backup/restore and Ask the Book (private billing metadata), and classified separately in owner recovery. This status changes display only: a live comp is complimentary access for the owner farm. Settings does not show a trial. Do not turn on access enforcement. There is no in-app purchase. The US-storefront website link is separate and must stay.

The Stripe Settings card is web-only, requires `VITE_BILLING_UI_ENABLED === 'true'`, and stays hidden on Capacitor
(`isBillingUiAvailable`). The US-storefront website link in `PlanUpgradeLink` is deliberate and
must stay; the plan card renders only when entitlements are enforced. Production `ENTITLEMENTS_MODE` is `enforce` since 2026-11-16 (a fresh database defaults to `off`); do not change it without the owner. Internal
rollout in test mode is gated by the server-only `BILLING_ALLOWLIST` (comma-separated emails or user IDs).
`BILLING_ALLOWLIST` is required in Vercel production (the bundle check fails if unset) and
optional with a warning elsewhere; empty or unset fails closed in test mode. Live mode
(`BILLING_LIVE_CHARGES=true` plus an `sk_live_` key and a `price_...` ID) opens checkout to every
authenticated web owner without blanking `BILLING_ALLOWLIST`. The
client asks `GET /api/billing-eligibility` with the caller's bearer token and never reads
`VITE_BILLING_ALLOWLIST`. Live charges are allowed only when `BILLING_LIVE_CHARGES` is exactly
`true` and the secret is an `sk_live_` key; otherwise the flag stays absent or `false` and the
server accepts only `sk_test_` keys.

Production `ENTITLEMENTS_MODE` is `enforce` since 2026-11-16 (a fresh database defaults to `off`); do not change it without the owner. In `off`, a missing or soft-deleted subscription row is
`unmanaged` and retains full access. Absence of billing data must not become a paywall.

#### Free tier and Pro

Customer tiers are Free and Pro. The app is a permanent free record book; Pro is **$299 per farm per year**,
bought on the web. The iOS US-storefront website link fails closed and must not change. One account per farm. No ads.
Production `ENTITLEMENTS_MODE` is `enforce` since 2026-11-16 (a fresh database defaults to `off`); do not change it without the owner. (`off | shadow | enforce` live in `entitlement_config`.)
The server is the source of truth: `_farm_entitlement` resolves `free | paid | complimentary`
(comp row wins). `active` is `paid` until `current_period_end`. A failed renewal is `paid` for
14 days from `farm_subscriptions.past_due_since` (`20261110160000_billing_past_due_since.sql`),
then `free`, whether the row is `past_due`, `unpaid`, or `canceled`. `current_period_end` does
not extend that grace. A normal cancel (`past_due_since` null) stays `paid` through
`current_period_end`. `trialing`, `incomplete`, and a failure with no anchor are `free`.
`farm_entitlement` returns the plan to farm members with `enforced`,
and `assert_premium(farm, feature)` raises `P0402 premium_required:<feature>` (a no-op in `off`,
logged to `entitlement_shadow_log` in `shadow`). The client `useEntitlement()` only displays
(`isFreeTierLocked` = enforced and plan `free`) and never decides access.

Free limits: 50 fields; rainfall as daily totals on the farm's two oldest fields
(`20261107040000_rainfall_tiering.sql`), with `rainfall_field_hourly_allowed(field_id)`
(service role only) gating explicit-field `mrms-backfill` (409). Deploy that migration before the
edge function. FSA/CLU data entry (tract import, CLU assignment, FSA farm/tract/field numbers) is free
(`20261116120000_fsa_entry_free.sql`). Pro: all-field hourly rainfall, grain bins and movement,
equipment, landlord splits, backup restore, prepared reports (FSA-578, crop insurance production, spray,
fertilizer, Hay Summary, landlord summaries). Complimentary is the owner farm only, not a sold tier. SQL returns `photo_cap` NULL (`20261110190000_entitlements_hardening.sql` replaced 20), `history_seasons` 2, and `device_cap` 1. Those are not live limits.
Nothing is deleted on downgrade. Export of the farm's own logged data stays available. Prepared Pro report save, share, print, and CSV/PDF export call `assert_premium` and fail closed. Photo capture is not in this build (a later Pro photo feature is only a possibility). Legacy spray-note attachment tokens are still parsed on edit and in the spray PDF, as described in AGENTS under Spray Wizard Pattern. The iOS camera and photo-library usage strings stay.

There is no trial: `ensure_user_farm()` stamps no trial dates (`20261109210000_remove_trial.sql`),
the trial columns and `trial_claims` table remain unused, and a stale `trial_ends_at` grants
nothing. The free-farm report preview is client-only (the full report component is not mounted). The app sends a Supabase bearer token to the Rain API (`RainService`). `RAIN_API_AUTH` is not enforcing; do not set it to `enforce`. Not built yet: server-rendered reports, the 60-day unused-farm
rainfall pause, the US-only July 15 reminder, the over-50-field chooser, and the one-device limit. Hand-off:
`docs/free-tier-handoff.md`.

SUPERSEDED 2026-11-09 on `feat/free-tier`: there is no trial. New farms never get trial dates, the `legacy_trial` plan is gone, and Checkout never passes `trial_end`. The paragraph below is history.

Trial PR 1 prepares a 3-month free trial, no card needed, stamped once by the server
with `now() + interval '3 months'`. Each farm and normalized email identity gets one claim in service-only
`trial_claims`; members inherit the farm deadline. Claims use a unique SHA-256 hash of a
private installation salt plus a domain-separated, trimmed/lowercase Auth email. The salt
lives in `trial_private.identity_salt` with RLS and no client/service-role read grants; only
the postgres-owned `ensure_user_farm` reads it. Claims retain their hash after Auth deletion
(`user_id ON DELETE SET NULL`), preventing another trial for the same email. A different
email is a different identity; this is not real-person identity verification. Preserve the
salt and claims together in full-project recovery, never tenant/customer exports. Existing farms are not stamped by
onboarding and were never backfilled. Trial metadata and
claims stay out of customer backup and restore. Checkout no longer reads a farm trial date; see the checkout rules below.
The 14-day `past_due` access rule is separate from this removed trial.
`farm_subscriptions` is the authoritative local entitlement mirror; the client never treats query
parameters or client-reported Stripe state as authoritative. Farm members may select their
farm's active row, but only service-role server paths write it. The eligibility, checkout, and
portal endpoints authenticate the caller's Supabase bearer token. Eligibility decides from the
verified user identity only (query/body claims are ignored) and returns `{ allowlisted: boolean }`.
Checkout and portal resolve the authoritative profile/farm, apply the subscription-owner gate, and
accept only HTTPS Stripe URLs.

Checkout rules (`server/billing.ts`, `api/create-checkout-session.ts`): a live subscription
(`trialing`, `active`, `past_due`, `unpaid`) returns 409 and the owner manages payment in the
Customer Portal, because a second Checkout would create a parallel subscription; only a `canceled`
or `incomplete` row may start a new Checkout. As of 2026-11-09 Checkout never reads the farm's
trial date and never sets Stripe `trial_end` (there is no trial). An existing `stripe_customer_id` is reused
(`buildCheckoutCustomerParams`), otherwise the customer is seeded from the caller's email. The
idempotency key is state-derived and also carries a fingerprint of the request origin and email,
since Stripe rejects a reused key whose parameters differ. The Settings card offers Checkout only
for no row, `canceled`, or `incomplete`; `past_due`/`unpaid` owners see Manage billing.

Under the installed Stripe SDK (API `2025-08-27.basil`) `current_period_end` is a property of each
subscription item, not the Subscription. `resolveCurrentPeriodEnd` uses the latest item end and
falls back to the legacy top-level field. A normal cancel still ends Pro at that instant.
Pro after a failed payment ends 14 days after `past_due_since`, so webhook tests should use
the basil payload shape and must not treat an advanced `current_period_end` as grace.

`api/stripe-webhook.ts` verifies the Stripe raw-body signature, claims `billing_webhook_events` as
an idempotency ledger, fetches complete subscription state when needed, ignores stale replacement
subscriptions, and mirrors handled events into `farm_subscriptions`. `billing_webhook_events` has
RLS enabled with no client policies or grants. Billing infrastructure is excluded from the
customer JSON backup/`restore_farm_backup`, but included and classified in owner disaster recovery.

### Account Lifecycle and Native Credential Safety

Account deletion is request-based. `AccountManager` requires the exact `DELETE` confirmation,
refuses while the selected farm has pending offline mutations, inserts a pending
`account_deletion_requests` row, treats the per-user unique conflict as already pending, and signs
out after success. Authenticated clients may only select their own request and insert a constrained
pending request for the farm resolved by their profile. Completion/cancellation remains an
operator/service-role action; the client never directly deletes Auth or farm data.

`src/lib/secureStorage.ts` centralizes credentials and encryption material. Native builds use the
secure-storage plugin backed by iOS Keychain/Android Keystore, migrate legacy Capacitor Preferences
values on first read, and remove the Preferences copy after a successful secure write. Browser
builds continue to use Preferences because they have no OS keychain surface.

Password recovery uses `src/lib/authDeepLinks.ts`. Web callbacks use `/auth?mode=recovery`; native
callbacks must match the exact `com.wsegbert.acreledger://auth/recovery` scheme/host/path. The native
listener redeems a PKCE authorization `code` with `exchangeCodeForSession` (the code is bound to a
verifier stored on the device, so a link crafted by another app cannot sign the user into a foreign
session) or a recovery-only email `token_hash` with `verifyOtp({ token_hash, type: 'recovery' })`.
The web recovery route explicitly redeems either the PKCE `code` or recovery token hash: installed
`gotrue-js` URL detection does not recognize the token hash. The browser client also turns
`detectSessionInUrl` off when the page is exactly `/auth?mode=recovery`, so client startup does not
spend that one-time code before `establishWebPasswordRecoverySession` exchanges it. Sign-in, sign-up,
and every other URL keep auto-detect. If the web code exchange fails or returns no session, the
handler rejects the link even when `getSession()` already holds a session. An ordinary sign-in must
not be treated as this reset. Duplicate attempts on the same URL are ignored by the in-memory guard
instead. A missing PKCE verifier is a different failure: the link was opened in a different browser
or app than the one that requested the reset, and the message says to open the newest link there or
request a new email in that same place. Raw `access_token`/`refresh_token` values in the URL, including the former
legacy fragment, are rejected and tell the user to request a new email. The listener deduplicates
repeated launch/open events and only then opens
the reset UI. Keep
the Supabase redirect allowlist, `Info.plist` URL registration, app listener, and tests synchronized.

### Ask the Book Read Registry

**Status (owner, 2026-10-31, PR #81):** Ask the Book stays in the repo and stays on only for the owner's own farm. `isAskBookEnabled` (`src/lib/askBookAccess.ts`) allowlists one farm id. `src/App.tsx`, `src/components/Sidebar.tsx`, `src/pages/Index.tsx`, and `src/context/AskAcreLedgerContext.tsx` hide the drawer unless that check passes. `api/ai-assistant.ts` returns 403 for every other farm. Do not add farms, do not remove the gate, and do not copy that farm id into docs or marketing. It is not a marketed feature. Do not delete the code unless the owner says to remove it. The privacy policy still discloses the assistant, because the allowlisted farm can still send a question.

**Full removal would touch (do not do this unless the owner asks):**

Code: `src/lib/askBookAccess.ts`, `src/lib/askBookAccess.test.ts`, `src/lib/askSuggestions.ts`, `src/lib/askSuggestions.test.ts`, `src/lib/speech.ts`, `src/lib/__tests__/speech.test.ts`, `src/hooks/useAskVoice.ts`, `src/context/AskAcreLedgerContext.tsx`, `src/context/__tests__/AskAcreLedgerContext.test.tsx`, `src/components/AskAcreLedger.tsx`, `src/components/__tests__/AskAcreLedger.test.tsx`, `src/services/aiAssistantService.ts`, `src/services/__tests__/aiAssistantService.test.ts`, `src/test/aiAssistant.test.ts`, `src/test/aiAssistantTools.test.ts`, `api/ai-assistant.ts`, `server/ai-assistant-tools.ts`, the Ask mounts in `src/App.tsx`, `src/components/Sidebar.tsx`, and `src/pages/Index.tsx`, plus Ask mocks in `src/components/__tests__/Sidebar.test.tsx` and `src/pages/Index.test.tsx`, and the Ask read in `src/lib/__tests__/auth.integration.test.ts`. Voice packages used only here: `@capacitor-community/speech-recognition` and `@capacitor-community/text-to-speech`.

Shared with weather — do not delete the weather half: `server/providerDailyUsage.ts`, `src/test/providerDailyUsage.test.ts`, `usage_private.provider_daily_usage`, and `supabase/migrations/20261015180814_review_09_provider_caps_and_finalize.sql`.

Tables and functions: schema `ai_assistant_private`; tables `ai_assistant_private.rate_limits` and `ai_assistant_private.turns` (also `scripts/recovery/tenant-registry.ts`); `public.consume_ai_assistant_request`; `public.finalize_ai_assistant_turn`; `ai_assistant_private.purge_old_turns`; cron job `ai-assistant-turns-retention`. Migrations: `supabase/migrations/20260827002849_ai_assistant_quota.sql` and the grant list in `supabase/migrations/20261013035852_db_access_review_02_m3_m4.sql`.

Env vars: `OPENROUTER_API_KEY`, `AI_MODEL`, `AI_DAILY_CAP`, `VITE_AI_ASSISTANT_URL` (also `codemagic.yaml` and `vercel.json` `api/ai-assistant.ts`).

Doc sections: this section, [AGENTS.md](./AGENTS.md) AI Assistant / Ask the Book, `README.md` (the `/api/ai-assistant` paragraph), `docs/plans/2026-08-26-ai-assistant.md`, `IOS_RELEASE.md`, `docs/app-store/2026-10-01-submission-package.md`, `docs/plans/2026-10-08-android-capacitor-play-store.md`, `docs/plans/2026-10-09-capacitor-8-upgrade.md`, `docs/plans/2026-09-10-owner-disaster-recovery-google-drive.md`, `src/pages/Privacy.tsx`, and `docs/free-tier-release-checklist.md` (that checklist currently names the farm id; do not copy the id).

Owner decision (2026-11-15): keep this one-farm gate. Do not remove Ask the Book.

`server/ai-assistant-tools.ts` is the only database read catalog exposed to the AI assistant. It uses the authenticated caller's JWT and publishable/anon key, keeps RLS as the primary tenant boundary, and adds the authoritative current `farm_id` to every direct or joined query. It must never use a service-role/secret key, raw SQL, caller-provided table names, or mutation methods.

The registry covers all active user-facing farm records across every season: farm/profile context, fields, bins, planting, spray/custom spray, fertilizer, tillage, harvest, hay, grain movements, saved seeds, spray/fertilizer recipes, FSA tracts, CLU assignments, work requests, and stored rainfall. Soft-deleted records, other farms, `auth`, and private operational schemas are excluded. Binary image payloads and raw geometry coordinate arrays are summarized before model exposure; the rest of each permitted record remains readable.

Whenever a new user-facing farm table is added, update the assistant registry and its catalog-isolation test in the same change, or document why the table is intentionally excluded. Generic query filters, aggregate fields, and grouping fields remain hardcoded per entity and fail closed when unsupported.

The public tool surface consists of flexible full-farm tools (`farm_overview`, `query_farm_records`, `get_record_details`, `search_farm_records`, `aggregate_farm_records`, and `activity_timeline`) plus optimized helpers for common planting, spray, bin, and seed questions. The flexible tools may read any valid historical season; omitting a season means all seasons where that operation supports it. All arguments are validated again before a Supabase query runs, LIKE wildcards are escaped, and unsupported entities, fields, filters, or unexpected keys fail closed.

The assistant remains read-only at every layer. It has no mutation tool, no restore path, no arbitrary RPC execution, and no client capable of bypassing RLS. `api/ai-assistant.ts` runs a bounded named-tool loop through OpenRouter: at most four tool-capable rounds, eight tool executions, 1,000 rows per database page, ten pages, 12,000 serialized tool-result characters, a 45-second handler abort, and one answer-only synthesis round after tool access ends. These limits prevent open-ended model-driven queries and partial aggregate answers.

Ask the Book uses the database-backed `ai_assistant_private` quota/audit flow; local operational rows are retained for 30 days. Prior turns are loaded server-side from `ai_assistant_private.turns` for the current user and farm; the handler ignores any `history` array the client sends. `finalize_ai_assistant_turn` is executable only by `service_role` and is invoked with the service-role client. The public wrappers use an empty `search_path` and deny `PUBLIC`/`anon`; private operational data is not part of the farm read catalog or backup/restore. OpenRouter requests must keep `data_collection: "deny"` and `require_parameters: true`, and account-level prompt logging must stay disabled.

Model routing: each request names a primary model and sends OpenRouter's `models` fallback list containing the fallback model, so one request can continue when the primary is unavailable or rate-limited. If the response is still unavailable or rate-limited (HTTP 429, 502, 503, or matching error text), the same tool round retries once with the fallback model alone and no `models` array, without consuming another quota token. `AI_MODEL` overrides the primary only and does not remove the fallback unless the primary already is the fallback. The current model IDs are the `DEFAULT_PRIMARY_MODEL` and `FALLBACK_MODEL` constants in `api/ai-assistant.ts`; that file is authoritative, and these docs intentionally do not repeat the IDs.

The web client calls the same-origin `/api/ai-assistant` endpoint. Capacitor builds cannot rely on that relative Vercel route and require the public HTTPS deployment base in `VITE_AI_ASSISTANT_URL`; CodeMagic validates that the production bundle contains the configured endpoint. `OPENROUTER_API_KEY` remains server-only and must never appear in a `VITE_*` variable or compiled client asset.

Voice ask-and-answer is on-device/OS speech: `src/lib/speech.ts` adapts the Capacitor community speech-recognition/text-to-speech plugins on iOS and the browser Web Speech API on the web (production UI never calls those plugins or the Web Speech API directly), and `src/hooks/useAskVoice.ts` drives the drawer mic. The phone or browser transcribes speech into text; only that text is sent through the same read-only endpoint, quota, farm scope, and 500-character limit as a typed question, and audio bytes are never uploaded. Tap-to-start/tap-to-stop auto-sends on stop with a 30-second safety cap, spoken answers play only for voice-originated questions, and any answer can be replayed or stopped from its bubble. Typing, sending another question, or closing the drawer interrupts listening/speech, and the assistant remains read-only.

**Intentional product decision:** the Ask the Book interface does not display a persistent AI disclaimer, compliance warning, verification reminder, or retention footer beneath its answers. Do not reintroduce recurring disclaimer text during future reviews unless the product owner explicitly reverses this decision. Keep factual provider and data-handling disclosures in the privacy policy and project documentation. This decision applies to Ask the Book only and does not remove required wording from compliance reports or work-request exports.

### Mapper Pattern
Every entity has a dedicated mapper in `@/lib/mappers.ts`.
- **CamelCase to SnakeCase**: Mappers handle all translation.
- **Payload Sanitization**: Mappers MUST ensure optional fields are sent as `null` to the DB to prevent serialization issues.
- **Safety**: Use `safeNum` and `safeStr` helpers to prevent type errors.
- **Identity Preservation**: Mappers for user-managed reference data, including `saved_seeds`, `fsa_tract_imports`, and `field_clu_assignments`, MUST preserve `id`, `farm_id`, and `deleted_at` so optimistic local IDs, backup restores, and persisted DB rows remain aligned.
- **CLU mappers**: Use `mapFsaTractFromDb`, `mapFsaTractToDb`, `mapFieldCluAssignmentFromDb`, and `mapFieldCluAssignmentToDb` for every FSA tract import and CLU assignment read/write/restore path.
- **Boundary acreage safety**: `Field.boundaryAcreage` is the stable boundary/manual measurement stored in the legacy `fields.operational_acreage` column. CLU assignment toggles synchronize `cluNumbers` only and must never replace boundary acreage with a CLU sum. Display/report acreage still comes from `getDisplayFieldAcres`: active cropland CLUs win, then boundary acreage, then the legacy `field.acreage` fallback.

### farm_id Rule
`farm_id` is a relational partition key. Inserts and restore payloads MUST include the current
`farm_id`. Update operations MUST use `farm_id` only in `.eq('farm_id', farm_id)` filter clauses;
strip `farm_id` out of `.update()` payloads after mapping. Service-layer update helpers should
inject the authoritative current `farmId` before mapper validation, then omit it from the update
payload.

### FSA / CLU Upsert Exception
`npm run lint` (`scripts/check-farm-writes.mjs`) rejects `.upsert()` in `src/` and `supabase/functions/` except these two tables. `src/lib/syncQueue.ts` is `farm-write-allowlist: upsert` for the same pair. The rainfall upserts in `supabase/functions/mrms-backfill`, `mrms-daily`, and `mrms-hourly` are allowlisted the same way. Insert, replay, and backup restore still use:
- `fsa_tract_imports`: upsert on `farm_id,tract_key`.
- `field_clu_assignments`: upsert on `farm_id,tract_key,clu_number`.
- Normal update and soft-delete paths still use `.update().eq('id', id).eq('farm_id', farm_id)`.
- Offline sync and `restore_farm_backup` must preserve these conflict keys so soft-deleted rows can be restored safely.

### Soft Delete
`.update({ deleted_at: new Date().toISOString() }, { count: 'exact' }).in('id', ids).eq('farm_id', farm_id)`
`npm run lint` (`scripts/check-farm-writes.mjs`) rejects Supabase `.delete()` on farm-owned tables in `src/` and `supabase/functions/`, and rejects `.select()` chained after `.update()` in both trees. Check the exact count instead (`count === ids.length`).

---

## 6. Component Patterns

### Icon Shadowing Prevention (Critical)
**NEVER** import a Lucide icon with a name that conflicts with a global browser object (e.g., `Map`, `History`).
- **Always alias**: `import { Map as MapIcon, History as HistoryIcon } from 'lucide-react'`.
- This prevents `TypeError: Illegal constructor` errors in production bundles.

### useMemo Rules
Wrap in `useMemo` any value derived from large arrays. Do **not** compute these inline in JSX.

### fieldMap Pattern
Never call `fields.find(f => f.id === r.fieldId)` per row inside a `.map()`. Build once via `useMemo` with `new Map()`.

### Module-Level Pure Helpers
Functions that don't depend on component state or props belong **outside** the component at
module level.

### Universal Spray Log Export
The `generateSprayPDF` utility (`@/lib/sprayExport.ts`) provides a production-grade, state-neutral
PDF export for spray records. It handles both single-record and multi-record exports. It is driven
exclusively by full `SprayRecord`s — `CustomSprayRecord`s are intentionally excluded.
The app's heuristic review prompts ("Check:" lines) are off by default because the log is an
official record; they print only with `includeReviewFlags: true`.

### Spray Entry Chooser (`SprayTypeChooser.tsx`)
Tapping **Spray** does not open `SprayModal` directly. It opens `SprayTypeChooser`
(`src/components/SprayTypeChooser.tsx`), a two-option prompt: full compliance spray entry vs. a
lightweight custom (outside-party) spray. It remembers the last choice in per-user localStorage
(`al_spray_entry_choice_<userId>`, scoped via `userPrefix = session?.user?.id`) so the common path
stays a single tap. The chooser intercepts the spray click in **both** entry points:
`FieldDetailScreen.tsx` (`FIELD_ACTIONS`) and `QuickAddDialog.tsx` — keep both interception points
in sync when changing spray entry wiring. The chosen type flows into `App.tsx`'s `ModalMap`, which
must keep `customSpray: CustomSprayModal` registered so the Quick Add → custom spray path renders.

### Field Dashboard (Mobile-First)
The `FieldDetailScreen` follows a "Daily Status Board" pattern ordered by farmer usage
frequency. Canonical section order:

1. Field header (name, acres, crop pill, FSA numbers)
2. Boundary map (kept near top for field orientation)
3. Quick Actions (six log buttons + View Full History shortcut)
4. Today at a Glance (4 status cards: rainfall, spray, latest activity, crop)
5. Latest Spray (conditional — compliance detail)
6. Field History (ActivityFeed, last 8 records)
7. Rainfall Summary (detailed rain grid with refresh)
8. CLU Summary (compact one-liner: count + cropland/non-cropland totals + Manage/Assign button)
9. Field Details & Notes (reference metadata + auto-saving notes)

Action-oriented sections (3–6) come first because logging and status checks are the
daily-use flows. Reference info (rainfall detail, CLU, field meta) sits at the bottom.
The CLU section is intentionally compressed to a single row — the full per-CLU list
(with tract keys, per-CLU acres, and land-use badges) lives in the management dialog
opened via the Manage/Assign button, not on the page. Do not re-expand the CLU section
inline; that pattern was retired because it pushed actionable content below the fold.

### Dashboard Crop-Filter Bar (`Index.tsx`)
The operation-total summary and per-crop filter pills live in a static `rounded-2xl`
container in the scrollable dashboard body, directly below the `WeatherBar`. They are
**not** a floating/sticky footer — an earlier floating footer overlapped field cards and
the OS home indicator and was removed.

### Season Selector (`SeasonSelect.tsx`)
The viewing-season dropdown is centralized in `src/components/SeasonSelect.tsx` and consumed by
the Sidebar, Index, Activity, and Reports pages. It reads `activeSeason`, `viewingSeason`,
`setViewingSeason`, and `seasonOptions` directly from `useFarm()` — **do not** redeclare a local
`Select` + `seasonOptions.map` inline. It exposes a `variant="sidebar"` mode (full-width, sidebar
theme) and accepts a `className`/`contentClassName` for per-page sizing. Callers must not hardcode
season options; they come from the `seasonOptions` computed in `farmStore.tsx`.
Season arithmetic is centralized in `src/lib/seasonYears.ts`. The viewing window is
`[activeSeason - 10, min(activeSeason + 1, currentYear + 1)]`; `seasonOptions` seeds that allowed
next season so farmers can enter pre-season plans before rollover, while never exposing a year
beyond `currentYear + 1`.

### Bottom Padding & FAB Visibility

> **Verified against code:** 2026-09-21 at `551c694`; `src/App.tsx` and the Index, Weather,
> Reports, Settings, and FieldDetailScreen pages. Scope: FAB route allowlist and page bottom padding.

Page container bottom padding must clear the fixed `BottomNav` (`.touch-target` ≈ `4rem` +
`pb-[env(safe-area-inset-bottom)]`). The exact value depends on whether the global Quick Add FAB is
shown on that route (`App.tsx` → `showQuickAddFab`, a route allowlist):
- **FAB shown** (`/` Index and `/weather` only): the FAB floats at
  `bottom-[calc(4.5rem+...)]`, so the page container uses
  `pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8` so the last card clears both the nav
  and the FAB.
- **FAB hidden** (everywhere else — `/activity`, `/logistics`, `/reports`, `/settings`,
  `/onboarding`, `/privacy`, `/support`, `/field/*`, and unknown routes): use
  `pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8` (nav only). `FieldDetailScreen` uses
  `6rem` because it renders its own in-flow Quick Actions grid and needs a little extra clearance.

Never set page-container bottom padding below the nav height, or the last cards scroll under the
tab bar. When adding a new top-level route, pick the value that matches whether the FAB renders on
that route.

### ReportTable (Responsive Preview Fallback)
`ReportTable` (`src/components/ReportTable.tsx`) wraps every report table and applies the
`mobile-cards` class. On screens ≤ 768px a CSS block in `src/index.css` (`@layer utilities`)
restructures the `<table>` into stacked cards:
- the `<thead>` is hidden off-screen; each `<tr>` becomes a bordered, rounded card;
- each data `<td>` shows its column header as a left-side label via
  `td::before { content: attr(data-label) }`;
- `<td colSpan>` rows (banners, readiness checks, empty states) are reset to full-width by
  the `td[colspan]` rules and render no label.

Consequently every data `<td>` passed to `ReportTable` must include a `data-label` attribute
matching its header (enforced in `AGENTS.md` → Responsive Tables). On the Reports page, the
full FSA, spray, fertilizer, hay, and landlord previews are wrapped in
`hidden lg:block print:block`; mobile users receive the export-first workspace described below.
The card transformation remains available for other `ReportTable` consumers that are rendered
below the desktop breakpoint. The Landlord desktop/print preview keeps both its Fields and
Activity Timeline cells `data-label`-attributed.

### Report Readiness and Mobile Export Workspace

Reports are designed around two different use cases:

- **Mobile (`< lg`)** — validate the selected season, review exceptions, and generate a PDF or
  CSV for sharing/office use. `MobileReportExportPanel` presents report identity, readiness,
  grouped issues, large export actions, and last-export/change status. It intentionally does not
  render the full report document or table.
- **Desktop and print (`lg` / print)** — show the complete existing report preview and export
  actions. Printing always includes the full preview, never the mobile workspace.

Shared readiness modeling lives in `src/lib/reportReadiness.ts`. `ReportReadinessPanel` displays
`ready`, `review`, or `empty` status plus progress and severity counts. `ReportIssueList` groups
issues by category. Readiness is advisory and exports remain available even when errors exist.
The FSA-578 adapter consumes `validateFsa578Rows` and the insurance adapter consumes the
builder's own `issues` (`buildInsuranceProductionReadiness`), so the presentation layer cannot
drift from the authoritative worksheet validation. Spray readiness counts one item
per application even when a tank mix produces multiple product issues. Fertilizer, hay, and
landlord adapters describe record completeness rather than inventing new legal requirements.

Issue actions are actionable rather than passive. Field-level issues navigate to
`/field/:fieldId`; record-level issues navigate to `/activity` with `tab`, `record`, and `type`
query parameters. `Activity.tsx` reads those parameters, selects the correct tab, and opens the
matching editor once. `Reports.tsx` also reads `?tab=` so report deep links select the requested
report.

Successful exports are fingerprinted by `src/lib/reportExportHistory.ts`. The local-storage key
is scoped to user, farm, viewing season, and report type
(`al_report_export_<user>_<farm>_<season>_<report>`). The fingerprint is deterministic and
uses normalized report source data (not generated timestamps), allowing the mobile panel to show
"Never exported," the last export date, or "data changed since last export." Export-history
storage is best-effort local metadata: a storage failure must not fail or block the actual export,
and the status is device-local rather than cross-device state.

### FSA-578 Acreage Reporting Worksheet

The FSA-578 export is a supporting worksheet intended to be handed to an FSA employee for
crop-acreage entry and reconciliation. It is not an official USDA form. Row construction and
validation live in `src/lib/complianceReports/fsaReports.ts`; the dedicated PDF layout lives in
`src/lib/complianceReports/fsa578PdfExport.ts` and is invoked from `Reports.tsx` through
`exportFsa578WorksheetPdf`. Do not route this export back through the generic `exportToPdf`
footer flow.

The PDF has four canonical sections:

1. **Report of Acreage** — laid out like the manual FSA-578 (08-22-19), one sheet per FSA farm
   number in numeric order, then a final "No FSA farm / tract assigned" sheet for fields with no
   farm number. View-model: `buildFsa578FormSheets` in `fsa578FormLayout.ts` (pure). Each sheet
   has boxes 1-4 (farm no., farmland and cropland as unique-CLU totals, program year), 5
   (operator name and address from `farms.fsa_operator_*`, else blank lines; County/State lists
   the farm's physical counties from saved `county_assignments` through the same
   `buildCountyReportContext` the Fall report uses, most acres first, blank when unknown; the CSV
   adds a per-row Physical County column with split shares), 6 (other farms in the
   report), 7-10 (other producers: one key per landlord name on that farm; ID number is always
   blank and is never stored or printed), 11 (blank), then the line table: 12 tract, 13 CLU,
   14 crop + type/variety + intended-use code with field name and planting date (MM-DD-YYYY), 15 practice
   (I/N), 16 status code, 17 one column per crop (max 8, extra crops fold into OTHER), 18 key,
   19 share. A CLU with an operator share under 100 gets a second line for the other producer's
   key and share with no acres, so box 20 totals per crop column count acres once. Row 21
   (determined acreage) is printed shaded and blank for FSA. Box 22 is a worksheet-only
   certification note with three signature/date slots and the 1/ and 2/ code legends; box 23
   lists planting patterns, notes and assignment warnings. "FARM n - SHEET X OF Y" is numbered
   per farm. Codes: a planting's manual `fsaStatusCode` wins; otherwise status `I` (planted /
   cover / established hay or pasture), `D` (second crop), `P`/`DP` prevented, `F`/`DF`
   failed, `V` volunteer (S, R, E and IF/IP/SF only by manual choice). Intended use: GR, SL, FG (hay/forage), GZ (pasture/grazing), SD, GM, LS. The
   CSV carries the same codes and the other producer's name and share in trailing columns.
   Non-cropland rows do not appear here. Do not copy USDA agency header styling, Privacy Act or
   non-discrimination text.
2. **Reconciliation totals** — totals by crop/intended use and by farm/tract, plus total
   cropland reported. Hay and pasture without planting events are acreage/use, not “planted
   acreage.”
3. **Items to review** — all readiness errors/warnings followed by FSA office correction lines,
   reviewer/date fields, and producer initials. Export remains non-blocking.
4. **All CLU Reference** — cropland and non-cropland boundary reconciliation. Non-cropland is
   explicitly marked reference-only and must never appear as a planted crop. This is a text
   reference, not a map appendix.

Every page repeats farm name, crop year, producer and county/state values or writable blanks,
the current section, and `Page X of Y`. Continuation tables use explicit widths so identifiers
cannot clip. Visually render the complete PDF after layout changes; checking only extracted text
does not catch continuation-page clipping.

Status rules are reporting-specific: a dated crop row without an explicit status prints status
`I`; undated hay/pasture cropland prints `I` (established stand); all other undated cropland
requires an explicit FSA status, prints a blank status, and produces a readiness error. A clean report
still states that county FSA review is required. Type/variety appears in the PDF's Section 1
as well as in the preview and CSV. The document is titled "FSA-578 Acreage Reporting Worksheet"
everywhere. CSV and PDF may differ in layout and sectioning, but must describe the same underlying
farm/tract/CLU acreage and reporting facts. The FSA-578 output includes the farm name in its
header subtitles, in the on-screen preview and the PDF. Fall FSA reporting uses the same
FSA-578, so there is no separate fall FSA report (the old Fall FSA production worksheet was
retired 2026-11-19 in favor of the crop insurance production worksheet below).

### Crop Insurance Production Worksheet

Supports the crop insurance production report (APH) the farmer gives the agent after harvest.
Builder: `buildInsuranceProductionReport` (`src/lib/complianceReports/insuranceProduction.ts`,
pure); exports: `insuranceProductionExport.ts` (CSV, landscape Letter PDF); screen:
`InsuranceProductionReport.tsx`; Reports tab `insurance-production` (Pro; `?tab=fsa-harvest`
links open it). Rules:

- Enterprise units (owner decision): one unit per crop per county. Counties come from
  `buildCountyReportContext`; a field in several counties has its planted acres and bushels
  divided by mapped share (largest remainder for bushels) and marked estimated. No county =
  "County unknown" unit plus a warning.
- Production is 100% of all shares (landlord share is not taken out). Bushels are used as
  entered (field-entered, not harvested wet, owner decision); moisture is shown, never shrunk.
- Planted acres = `PlantRecord.acreage` of Planted and Failed plantings (Failed adds an
  appraisal warning). Prevented planting is listed as prevented acres, not planted. Cover and
  volunteer are excluded. Harvested acres = planted acres of field+crop pairs that have loads.
  Yield = production / planted acres.
- A load with no crop takes the field's only planted crop; otherwise it is reported and left
  out. Practice (irrigated / non-irrigated) comes from the planting and is shown as subtotals
  inside a unit. Inside each unit: yield by FSA farm number (tracts listed) and every load
  (date, field, farm/tract, sold vs stored, ticket or bin, moisture, bushels).
- Warnings: harvest with no planting, load with no crop, planted not harvested, failed
  (appraisal), county unknown, and a bin that received loads from more than one unit.
- No hay. Not an official insurance form; the agent sets units and certifies.

Row construction rules (`buildFsa578Rows`):

- Same-sequence split/variety plantings use stored `PlantRecord.acreage`, capped to the field's
  assigned cropland acres and apportioned across its CLUs in proportion to `assignment.acres`.
  Second crops and explicit double-crop/replant rows may repeat full CLU acres. Failed rows
  retain their stored partial acres and never expand other plantings. Cover and volunteer crops
  retain separate status rows and are excluded from the CLU cap and planted totals. Validation
  flags other same-sequence rows whose sum exceeds the CLU boundary.
  Boundary reconciliation retains each CLU's full acres once. Unmatched legacy CLUs produce one
  review row per CLU, rather than being paired with every tract.
- Multiple planting records for the same field/CLU remain separate rows; never collapse to latest-only.
- Assigned cropland CLUs with no planting record appear as review rows so missing reporting is visible.
- When an assigned cropland field's `intendedUse` is hay or pasture, that label is the FSA crop
  rather than a missing-crop error.

### Landlord Summary Report

The **Landlord** tab in Reports (`src/components/reports/LandlordSummaryReport.tsx`) offers
**Landlord Summary** and **Farm Owner Summary**. The per-landlord overview uses field-level
`Field.landlordName` (not the legacy harvest-only `HarvestRecord.landlordName`).

Farm Owner Summary requires no landlord selection and covers every active field in the
current farm, including owned land and fields without a landlord assignment. Its activity
records are restricted to the current `farm_id`, selected `viewingSeason`, and non-deleted
records. It shares the Fields overview and Activity Timeline below, retaining separate grain
and bale totals and the existing landlord crop-share calculation across those fields.
Both modes offer CSV and Detailed PDF exports; farm-wide exports use the Farm Owner Summary
title and `Farm_Owner_Summary_<season>` filename prefix. Both farm-wide export handlers stop
with a clear message if no current farm is selected, before generating a file. Export history
uses a separate `farm-owner-summary` report type, scoped by user, farm, and season.

Field `producerShare` is authoritative: landlord split is `100 - producerShare`. New harvests
store that derived split; reports fall back to stored harvest splits only for legacy fields
without a producer share. Update crop share in the field editor.

Selecting a landlord, or choosing Farm Owner Summary for the entire farm, shows:

- **Fields overview** — one row per field **per crop** with acres (CLU-aware via
  `getDisplayFieldAcres`), crop, total bushels, bu/acre, total bales, and landlord crop-share
  bushels. A double-cropped field, or a field with grain and hay, gets one row per crop. Totals
  are **per crop** (`LandlordSummary.cropTotals`); bushels of different crops are never added
  together, and `totals.acres` counts each field once. Harvests with no crop-share percent are
  counted in `missingShareHarvests` and called out on screen and in the PDF.
- **Activity Timeline** — all season-scoped activity (plant, spray, custom spray, fertilizer,
  tillage, grain harvest, hay harvest) across the selected scope's fields, sorted by date, with colored
  activity pills. Hay entries show bale count/type and cutting number.
- **Exports** — CSV (`generateLandlordSummaryCSV`, per-field-per-crop summary + per-crop totals) and a **Detailed
  PDF** via `exportToPdf` (landscape US Letter, fields table with per-crop totals rows, then the
  activity timeline as a second table, a tenant signature line, and the AcreLedger note). The PDF
  subtitle includes the farm name, and long footer lines wrap through `doc.splitTextToSize`.
- **Report PDF branding** — `src/lib/complianceReports/pdfBranding.ts` draws the shared footer
  ("Made with AcreLedger · acreledger.app", Page X of Y) on every page and the boxed last-page
  note. By product decision, the note intentionally carries the "Start your own at acreledger.app" line, with no price or trial wording.
  All report PDFs, including the spray log, use US Letter (`REPORT_PAGE_FORMAT`).
- **Spray log PDF status line** — `sprayExport.ts` uses the same checks as the in-app review queue
  (`missingComplianceFields`, `sprayProductsNeedReview`) and names what is missing, so it never
  prints "Complete" for a record the app flags. Detail values wrap instead of being clipped.

Generation lives in `src/lib/complianceReports/generateLandlordSummary.ts` (pure data builder,
no React). A landlord appears in the selector only if they own at least one non-deleted field
(`getFieldLandlordNames` filters on `deleted_at`). The older `LandlordStatementReport` /
`generateLandlordStatement` (harvest-only crop-share math) is retained for its tests but no
longer rendered.

**Scope note — grain delivered vs owed:** the **owed** side (landlord crop-share bushels from
harvest records) is computed and shown. The **delivered** side is **not** modeled because
`GrainMovement` carries no `fieldId` or landlord link (only an optional `harvestRecordId` that
`SellModal` doesn't populate). Adding delivered reconciliation would require a schema change to
grain movements.

### FieldNotes Component (Auto-Save)
Persistent scratchpad for field-specific notes. Uses a **2000ms debounce** on the `onChange`
event to automatically sync content to Supabase.

### PWA & Bundling
- **Vite Configuration**: `manualChunks` should be avoided for UI libraries (Lucide, Radix, Framer Motion) to prevent initialization order artifacts. Use Vite's default strategy for these.
- **Service Worker**: `src/sw.js` registers a **network-first** `NavigationRoute`, built from `@/lib/swNavigation.ts`. A navigation fetch is raced against `NAVIGATION_TIMEOUT_MS` (3 s); a hang, a network failure, or a non-OK response falls back to the current precached `/index.html`, whose hashed assets are still in that precache. There is **no runtime HTML cache** — a stale shell paired with evicted hashed assets is what produced the white-screen reports, so do not add one. The navigate fetch must be issued without a `RequestInit` (passing one re-arms the timer race).
- **Reload guard**: `@/lib/swReload.ts` allows a **single** retry after a reload. If a navigation still fails once the page has already reloaded for this reason, the app stops reloading and surfaces the failure rather than entering a reload loop. `src/test/swSource.test.ts` asserts the compiled worker source keeps these properties; keep it green.
- **Weather deployment order**: Apply `20260721211903_add_weather_proxy_rate_limit.sql`, configure the four server-only proxy variables in Vercel, then create a new deployment. Updating Vercel variables alone does not modify an existing deployment.

---

## 7. Error Handling Standards

### Detailed Error Logging
`useXRecords` hooks MUST log the full error object from Supabase (Message, Details, Hint) to the console to assist in remote debugging.

### Content Security Policy (CSP)
The `index.html` meta CSP tag is the only CSP (`vercel.json` sends none since 2026-11-22). It currently allows `unsafe-eval` and `unsafe-inline` in `script-src` and restricts origins to `self`, Supabase, Visual Crossing, Vercel, Windy.com, iTunes and Nominatim. Tightening `unsafe-eval` needs a production build check first; `src/test/cspFetchOrigins.test.ts` pins the fetch origins.
Windy.com must be allowed through both `child-src` and `frame-src` because the weather radar is an external iframe.

---

## 8. Coding Rules & Conventions

Coding rules, file naming, import order, and the change workflow are maintained in
[docs/agents/coding-style.md](./docs/agents/coding-style.md). The change workflow stays in [AGENTS.md](./AGENTS.md#change-workflow). Rationale for the component rules is in
[§6 Component Patterns](#6-component-patterns).

### Verification

Documentation navigation is checked by `npm run verify:docs` as part of `npm test`. It validates
generated contents and local inline Markdown links in AGENTS, BLUEPRINT, and docs/agents, including linked
reference files. After changing headings, run `npm run docs:toc` and review the generated diff.
This check does not verify external URLs or the accuracy of architecture claims.

Test-suite rules (unit vs. integration split, the shared Supabase mock lifecycle, hook harness,
query-contract suites, and Vercel Function test placement) are maintained in
[docs/agents/testing.md](./docs/agents/testing.md).

See [TESTING.md](./TESTING.md) for commands, current coverage measurements, detailed verification protocols, and bot credentials.
