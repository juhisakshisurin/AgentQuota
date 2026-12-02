import React, { useEffect, useState } from 'react';
import { Bell, Menu, Radio, ShieldCheck, User, Wifi, WifiOff } from 'lucide-react';
import { AlertLevel, AlertRecord, SimulationStatus } from '@/types';
import { Badge, statusBadgeVariant } from '@/components/ui/primitives';
import { formatTime } from '@/lib/utils';

export function Topbar({
  onOpenMobileMenu,
  connected,
  connectionMode = connected ? 'socket' : 'disconnected',
  alertLevel,
  simulation,
  alerts,
  onAcknowledgeAlert,
  onNavigateLogs,
}: {
  onOpenMobileMenu: () => void;
  connected: boolean;
  connectionMode?: 'socket' | 'polling' | 'disconnected';
  alertLevel: AlertLevel;
  simulation?: SimulationStatus;
  alerts: AlertRecord[];
  onAcknowledgeAlert: (id: string) => void;
  onNavigateLogs: () => void;
}) {
  const [now, setNow] = useState(new Date());
  const [showAlerts, setShowAlerts] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const unreadAlerts = alerts.filter((a) => !a.acknowledged);

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-800/80 bg-navy-900/95 px-4 py-3 backdrop-blur-md sm:px-6">
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden rounded-lg border border-slate-700 bg-navy-800 p-2 text-slate-300 hover:text-white"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm sm:text-base font-semibold text-white">
              AgentQuota Control Plane
            </h1>
            <Badge variant="info" className="hidden sm:inline-flex">
              <Radio className="h-3 w-3" />
              {simulation?.mode ?? 'SIMULATION MODE'}
            </Badge>
          </div>
          <p className="hidden md:block text-[11px] text-slate-400">
            Multi-Agent API Quota Forecasting &amp; Priority-Aware Scheduling
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* Live System Status */}
        <Badge variant={statusBadgeVariant(alertLevel)} className="hidden sm:inline-flex">
          <ShieldCheck className="h-3 w-3" />
          Quota: {alertLevel}
        </Badge>

        {/* Real-time connection indicator */}
        <Badge variant={connected ? 'success' : 'danger'}>
          {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          <span className="hidden sm:inline">
            {connectionMode === 'socket'
              ? 'Live Socket'
              : connectionMode === 'polling'
                ? 'Live API'
                : 'Disconnected'}
          </span>
        </Badge>

        {/* Current Date & Time */}
        <div className="hidden xl:flex flex-col items-end text-[11px] leading-tight text-slate-300 border-l border-slate-800 pl-3">
          <span className="font-mono font-medium">{now.toLocaleTimeString()}</span>
          <span className="text-[10px] text-slate-400">{now.toLocaleDateString()}</span>
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setShowAlerts((s) => !s)}
            className="relative rounded-lg border border-slate-800 bg-navy-850 p-2 text-slate-300 hover:bg-navy-800 hover:text-white transition-colors"
            title="Quota Alerts"
          >
            <Bell className="h-4 w-4" />
            {unreadAlerts.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white">
                {unreadAlerts.length > 9 ? '9+' : unreadAlerts.length}
              </span>
            )}
          </button>

          {showAlerts && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-700 bg-navy-900 shadow-2xl z-50">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                <span className="text-xs font-semibold text-white">
                  Quota Alerts ({unreadAlerts.length} unread)
                </span>
                <button
                  onClick={() => {
                    setShowAlerts(false);
                    onNavigateLogs();
                  }}
                  className="text-[11px] text-electric-400 hover:underline"
                >
                  View all logs
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
                {alerts.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">
                    No quota alerts triggered yet.
                  </div>
                ) : (
                  alerts.slice(0, 8).map((a) => (
                    <div key={a.id} className="p-3 text-xs flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={statusBadgeVariant(a.level)}>{a.level}</Badge>
                          <span className="text-[10px] text-slate-400">
                            {formatTime(a.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-200 leading-snug">{a.message}</p>
                      </div>
                      {!a.acknowledged && (
                        <button
                          onClick={() => onAcknowledgeAlert(a.id)}
                          className="shrink-0 rounded px-2 py-1 text-[10px] bg-navy-800 text-electric-400 hover:bg-navy-700"
                        >
                          Ack
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User / Profile */}
        <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-800 bg-navy-850 px-2.5 py-1.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-electric-600/20 text-electric-400">
            <User className="h-3.5 w-3.5" />
          </div>
          <div className="text-left leading-tight">
            <div className="text-[11px] font-medium text-slate-200">Capstone Admin</div>
            <div className="text-[10px] text-slate-400">SIMATS Eng.</div>
          </div>
        </div>
      </div>
    </header>
  );
}
