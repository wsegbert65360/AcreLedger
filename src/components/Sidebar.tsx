import { useFarm } from '@/store/farmStore';
import { Link, useLocation } from 'react-router-dom';
import { getNavTabs, isNavTabActive } from './navConfig';
import SeasonSelect from '@/components/SeasonSelect';
import { CalendarDays, MessageCircle, Sprout, Plus } from 'lucide-react';
import { isAskBookEnabled } from '@/lib/askBookAccess';
import { useAskAcreLedger } from '@/context/AskAcreLedgerContext';
import { useQuickAdd } from '@/context/QuickAddContext';
import { native } from '@/lib/native';

export default function Sidebar() {
  const { farm_id, runsCattle } = useFarm();
  const { pathname } = useLocation();
  const tabs = getNavTabs(runsCattle);

  const { openQuickAdd } = useQuickAdd();
  const { openAsk } = useAskAcreLedger();

  return (
    <nav aria-label="Primary" className="fixed left-0 top-0 bottom-0 w-60 z-30 bg-sidebar border-r border-sidebar-border flex-col overflow-y-auto hidden lg:flex print:hidden">
      <div className="px-5 py-4 border-b border-sidebar-border">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <Sprout size={18} className="text-sidebar-primary" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-sidebar-primary tracking-wide">AcreLedger</h1>
            <p className="text-xs text-sidebar-foreground/75">Farm Management</p>
          </div>
        </div>
      </div>

      <div className="flex-1 px-3 py-4 space-y-4">
        <button
          data-coachmark="coachmark-quick-add"
          onClick={() => {
            native.haptic.light();
            openQuickAdd();
          }}
          className="quick-add-trigger min-h-11 w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm font-bold shadow-md active:scale-95 transition-transform"
        >
          <Plus size={16} strokeWidth={2.5} />
          <span>Quick Add Record</span>
        </button>

        {isAskBookEnabled(farm_id) && <button
          type="button"
          onClick={() => {
            native.haptic.light();
            openAsk();
          }}
          className="w-full h-11 flex items-center justify-center gap-2 px-3 rounded-lg border border-sidebar-border bg-sidebar-accent/40 text-sidebar-foreground hover:bg-sidebar-accent/70 transition-colors text-sm font-medium"
        >
          <MessageCircle size={16} strokeWidth={2} />
          <span>Ask the book</span>
        </button>}

        <div className="space-y-1">
          {tabs.map(({ path, icon: Icon, label }) => {
            const active = isNavTabActive(pathname, path);
            return (
              <Link
                key={path}
                to={path}
                data-coachmark={path === '/activity' ? 'coachmark-activity-tab' : path === '/reports' ? 'coachmark-reports-tab' : undefined}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm font-medium ${
                  active
                    ? 'bg-sidebar-accent text-sidebar-primary border-l-2 border-sidebar-primary'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.5 : 1.5} />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="px-5 py-3 border-t border-sidebar-border space-y-3">
        <div className="flex items-center gap-2">
          <CalendarDays size={14} className="text-sidebar-foreground/75" />
          <span className="text-xs font-semibold text-sidebar-foreground/75">Crop season</span>
        </div>
        <SeasonSelect variant="sidebar" />
        <p className="text-xs font-mono text-sidebar-foreground/70">v{__APP_VERSION__}</p>
      </div>
    </nav>
  );
}
