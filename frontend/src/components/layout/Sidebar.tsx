import React from 'react';
import {
  LayoutDashboard,
  Activity,
  Bot,
  ListOrdered,
  TrendingUp,
  Sigma,
  GitCompare,
  ScrollText,
  Settings,
  X,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type NavTab =
  | 'overview'
  | 'live-monitoring'
  | 'agents'
  | 'queue'
  | 'forecasting'
  | 'statistical-analytics'
  | 'scheduling-analytics'
  | 'logs'
  | 'settings';

export const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<any>; badge?: string }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live-monitoring', label: 'Live Monitoring', icon: Activity },
  { id: 'agents', label: 'Agent Management', icon: Bot },
  { id: 'queue', label: 'Request Queue', icon: ListOrdered },
  { id: 'forecasting', label: 'Quota Forecasting', icon: TrendingUp },
  { id: 'statistical-analytics', label: 'Statistical Analytics', icon: Sigma },
  { id: 'scheduling-analytics', label: 'Scheduling Analytics', icon: GitCompare },
  { id: 'logs', label: 'Activity Logs', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelect,
  mobileOpen,
  onCloseMobile,
  queuedCount,
  unreadAlertsCount,
}: {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  queuedCount: number;
  unreadAlertsCount: number;
}) {
  const navContent = (
    <div className="flex h-full flex-col bg-navy-900 border-r border-slate-800/80 w-64">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-electric-600 shadow-lg shadow-electric-600/30">
            <Zap className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">AgentQuota</div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-electric-400">
              Statistical Engine
            </div>
          </div>
        </div>
        <button
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1 text-slate-400 hover:bg-navy-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs sm:text-sm font-medium transition-all',
                isActive
                  ? 'bg-electric-600/15 text-electric-400 border border-electric-500/30 shadow-sm'
                  : 'text-slate-400 hover:bg-navy-800/70 hover:text-slate-100 border border-transparent'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={cn('h-4 w-4', isActive ? 'text-electric-400' : 'text-slate-400')} />
                {item.label}
              </span>
              {item.id === 'queue' && queuedCount > 0 && (
                <span className="rounded-full bg-electric-500/20 px-2 py-0.5 text-[10px] font-semibold text-electric-400">
                  {queuedCount}
                </span>
              )}
              {item.id === 'logs' && unreadAlertsCount > 0 && (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-400">
                  {unreadAlertsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800/80 p-4">
        <div className="rounded-lg bg-navy-950/90 border border-slate-800 p-3">
          <div className="text-[11px] font-semibold text-slate-300">Capstone Framework</div>
          <div className="mt-1 text-[10px] leading-relaxed text-slate-400">
            Poisson &amp; Exponential Forecasting + Priority-Aware Quota Scheduling
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative z-10">{navContent}</div>
        </div>
      )}
    </>
  );
}
