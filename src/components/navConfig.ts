import { Beef, ClipboardList, FileText, type LucideIcon, Map as MapIcon, Settings, Wheat } from 'lucide-react';

export interface NavTab {
  path: string;
  icon: LucideIcon;
  label: string;
}

const fieldsTab: NavTab = { path: '/', icon: MapIcon, label: 'Fields' };
const cattleTab: NavTab = { path: '/cattle', icon: Beef, label: 'Cattle' };

/** Tabs other than Cattle, in bar order. Cattle is inserted after Fields. */
const restTabs: NavTab[] = [
  { path: '/logistics', icon: Wheat, label: 'Storage' },
  { path: '/activity', icon: ClipboardList, label: 'Activity' },
  { path: '/reports', icon: FileText, label: 'Reports' },
  { path: '/settings', icon: Settings, label: 'Settings' },
];

const tabsWithoutCattle: NavTab[] = [fieldsTab, ...restTabs];
const tabsWithCattle: NavTab[] = [fieldsTab, cattleTab, ...restTabs];

/** Primary tabs. Cattle follows Fields only when the farm runs cattle. */
export function getNavTabs(runsCattle: boolean): NavTab[] {
  return runsCattle ? tabsWithCattle : tabsWithoutCattle;
}

/**
 * Cattle stays selected on the herd page (`/cattle/:groupId`).
 * Every other tab matches its path exactly.
 */
export function isNavTabActive(pathname: string, path: string): boolean {
  if (path === '/cattle') return pathname === '/cattle' || pathname.startsWith('/cattle/');
  return pathname === path;
}
