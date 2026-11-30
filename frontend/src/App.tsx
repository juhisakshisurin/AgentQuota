import React, { useEffect, useState, useCallback, useRef } from 'react';
import { AgentWithStats, AlertRecord, OverviewData } from '@/types';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Sidebar, NavTab } from '@/components/layout/Sidebar';
import { Topbar } from '@/components/layout/Topbar';
import { SimulationControlBar } from '@/components/SimulationControlBar';
import { OverviewPage } from '@/pages/OverviewPage';
import { LiveMonitoringPage } from '@/pages/LiveMonitoringPage';
import { AgentManagementPage } from '@/pages/AgentManagementPage';
import { RequestQueuePage } from '@/pages/RequestQueuePage';
import { QuotaForecastingPage } from '@/pages/QuotaForecastingPage';
import { StatisticalAnalyticsPage } from '@/pages/StatisticalAnalyticsPage';
import { SchedulingAnalyticsPage } from '@/pages/SchedulingAnalyticsPage';
import { ActivityLogsPage } from '@/pages/ActivityLogsPage';
import { SettingsPage } from '@/pages/SettingsPage';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [agents, setAgents] = useState<AgentWithStats[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [errorBanner, setErrorBanner] = useState('');

  const refreshDebounceRef = useRef<number | null>(null);

  const loadCoreState = useCallback(async () => {
    try {
      const [ov, ag, al] = await Promise.all([
        api.getOverview(),
        api.getAgents(),
        api.getAlerts(),
      ]);
      setOverview(ov);
      setAgents(ag.agents);
      setAlerts(al.alerts);
      setRefreshTrigger((t) => t + 1);
      setErrorBanner('');
    } catch (err) {
      setErrorBanner((err as Error).message || 'Unable to reach backend API');
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshDebounceRef.current) {
      window.clearTimeout(refreshDebounceRef.current);
    }
    refreshDebounceRef.current = window.setTimeout(() => {
      loadCoreState();
    }, 180);
  }, [loadCoreState]);

  useEffect(() => {
    loadCoreState();
    const socket = getSocket();

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onStateUpdate = () => scheduleRefresh();
    const onSimStatus = (sim: any) => {
      setOverview((prev) => (prev ? { ...prev, simulation: sim } : prev));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state:initial', onStateUpdate);
    socket.on('state:update', onStateUpdate);
    socket.on('request:created', onStateUpdate);
    socket.on('simulation:status', onSimStatus);

    if (socket.connected) setConnected(true);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state:initial', onStateUpdate);
      socket.off('state:update', onStateUpdate);
      socket.off('request:created', onStateUpdate);
      socket.off('simulation:status', onSimStatus);
    };
  }, [loadCoreState, scheduleRefresh]);

  const handleAckAlert = async (id: string) => {
    await api.acknowledgeAlert(id);
    loadCoreState();
  };

  const unreadAlertsCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="flex min-h-screen bg-navy-950 text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        queuedCount={overview?.kpis.queuedRequests ?? 0}
        unreadAlertsCount={unreadAlertsCount}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          connected={connected}
          alertLevel={overview?.kpis.alertLevel ?? 'Normal'}
          simulation={overview?.simulation}
          alerts={alerts}
          onAcknowledgeAlert={handleAckAlert}
          onNavigateLogs={() => setActiveTab('logs')}
        />

        <main className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1600px] w-full mx-auto">
          {errorBanner && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
              Backend Connection Notice: {errorBanner}
            </div>
          )}

          <SimulationControlBar simulation={overview?.simulation} onRefresh={loadCoreState} />

          {activeTab === 'overview' && <OverviewPage data={overview} />}
          {activeTab === 'live-monitoring' && (
            <LiveMonitoringPage agents={agents} refreshTrigger={refreshTrigger} />
          )}
          {activeTab === 'agents' && (
            <AgentManagementPage agents={agents} onRefresh={loadCoreState} />
          )}
          {activeTab === 'queue' && <RequestQueuePage refreshTrigger={refreshTrigger} />}
          {activeTab === 'forecasting' && (
            <QuotaForecastingPage refreshTrigger={refreshTrigger} />
          )}
          {activeTab === 'statistical-analytics' && (
            <StatisticalAnalyticsPage refreshTrigger={refreshTrigger} />
          )}
          {activeTab === 'scheduling-analytics' && (
            <SchedulingAnalyticsPage refreshTrigger={refreshTrigger} />
          )}
          {activeTab === 'logs' && (
            <ActivityLogsPage
              refreshTrigger={refreshTrigger}
              onRefreshGlobal={loadCoreState}
            />
          )}
          {activeTab === 'settings' && <SettingsPage onRefresh={loadCoreState} />}
        </main>
      </div>
    </div>
  );
}

export default App;
