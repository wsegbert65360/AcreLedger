// All free-tier / upgrade wording lives here so it can be reviewed and changed in one place.
// Approved by William 2026-11-16. Changes to these strings need his sign-off.
// iOS note: the native app links to the website only on the US App Store storefront
// (planUpgradeLinkWebsite); everywhere else use `nativeManageOnWeb` and no link. See
// docs/ios-storefront-link.md and confirm the exact wording before an iOS release.

import { FREE_LIMITS, type EntitlementPlan } from '@/lib/entitlements';

export const ENTITLEMENT_COPY = {
  // Reports
  reportLockedToast: 'This report is included with Pro.',
  reportLockedTitle: 'This report is part of Pro.',
  reportLockedBody: 'You can still see your records, print a single record, and export what you logged.',
  reportCheckFailedToast: 'Couldn\'t check your plan. Connect to the internet and try again.',
  reportPreviewLabel: 'Preview',
  reportPlanLoading: 'Checking your plan…',

  // Harvest bin
  binLockedNote: 'Tracking what goes into each bin is part of Pro. You can still log this harvest as Town.',
  binLockedLabel: 'Pro',

  // Rainfall
  rainfallLocked: 'Automatic rainfall for this field is part of Pro.',

  // Cattle (approved by William 2026-11-15; plan-list lines added 2026-11-22, review #44). Groups, pasture moves and editing head count stay free.
  cattleEventsLockedTitle: 'Cattle events are part of Pro.',
  cattleCsvLocked: 'The cattle CSV export is part of Pro.',
  cattleEventsLockedBody: 'You can still keep your groups, move them between pastures, and change a head count by editing the group. Events you already logged stay here.',

  // Equipment and grain bins (server-gated Pro). Approved by William 2026-11-22 (review #27).
  equipmentLockedTitle: 'Equipment and maintenance tracking is part of Pro.',
  binsLockedTitle: 'Grain bins and bin inventory are part of Pro.',
  proExistingRecordsBody: 'Anything you already saved stays here, and you can always export it.',

  // Read-only API keys (server-gated Pro). Reworded in PR #124 review; awaiting William's approval.
  apiKeysLocked: 'API keys are part of Pro.',

  // Sync queue (change refused for plan reasons, parked on the device)
  syncParkedTitle: 'Saved on this device. You need Pro to sync this change.',
  syncParkedBody: 'Open Settings to export or discard it. Nothing was deleted.',

  // Settings plan card
  planCardTitle: 'Your plan',
  planFreeName: 'Free plan',
  planPaidName: 'Pro',
  planComplimentaryName: 'Complimentary access',
  planFreeSummary: 'The free record book keeps your field records, including FSA and CLU details. Pro adds prepared reports, rainfall on all remaining fields, and the business tools.',
  planUpgradeLink: 'See Pro',
  planUpgradeLinkWebsite: 'See Pro on our website',
  nativeManageOnWeb: 'Plans are managed on the AcreLedger website.',
  planNothingDeleted: 'Nothing you have entered is ever deleted if your plan changes, and you can always export your data.',
} as const;

export function planDisplayName(plan: EntitlementPlan): string {
  switch (plan) {
    case 'paid': return ENTITLEMENT_COPY.planPaidName;
    case 'complimentary': return ENTITLEMENT_COPY.planComplimentaryName;
    default: return ENTITLEMENT_COPY.planFreeName;
  }
}

/** What the free plan includes. The field cap comes from FREE_LIMITS. "Two" matches rainfallSlotCap (locked at 2). */
export function freePlanIncluded(): string[] {
  return [
    `Up to ${FREE_LIMITS.fieldCap} active fields`,
    'Daily rainfall on your two oldest fields in the contiguous US. Those two are locked, and you can\u2019t change them.',
    'Planting, spraying, fertilizing, harvest and hay records',
    'Cattle groups and pasture moves',
    'FSA tract import, CLU assignment, and FSA farm, tract and field numbers',
    'Export what you logged',
  ];
}

/** What Pro adds. */
export function paidPlanAdds(): string[] {
  return [
    'Prepared reports: FSA-578, crop insurance production, spray log, fertilizer, Hay Summary, and landlord summaries',
    'Grain bins and grain movement',
    'Equipment and maintenance',
    'Cattle events, head transfers and the cattle CSV',
    'Landlord splits',
    'Rainfall on all remaining fields, hourly',
    'Backup restore',
  ];
}
