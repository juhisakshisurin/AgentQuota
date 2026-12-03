import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  AgentWithStats,
  AlertRecord,
  BootstrapData,
  OverviewData,
  RuntimeMode,
  SimulationStatus,
} from '@/types';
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
  const [socketConnected, setSocketConnected] = useState(false);
  const [apiConnected, setApiConnected] = useState(false);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode | null>(null);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [agents, setAgents] = useState<AgentWithStats[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [errorBanner, setErrorBanner] = useState('');

  const isMountedRef = useRef(true);
  const refreshDebounceRef = useRef<number | null>(null);
  const simTimerRef = useRef<number | null>(null);
  const simTickInFlightRef = useRef(false);
  const stateEpochRef = useRef(0);
  const loadSeqRef = useRef(0);

  const simState = overview?.simulation?.state ?? 'stopped';
  const simSpeed = overview?.simulation?.speed ?? 1;

  const simStateRef = useRef<SimulationStatus['state']>(simState);
  const simSpeedRef = useRef<number>(simSpeed);
  const runtimeModeRef = useRef<RuntimeMode | null>(runtimeMode);

  simStateRef.current = simState;
  simSpeedRef.current = simSpeed;
  runtimeModeRef.current = runtimeMode;

  const clearSimulationTimer = useCallback(() => {
    if (simTimerRef.current !== null) {
      window.clearTimeout(simTimerRef.current);
      simTimerRef.current = null;
    }
  }, []);

  const applyBootstrap = useCallback((payload: BootstrapData) => {
    if (!isMountedRef.current) return;
    if (!payload?.overview || !payload.overview.kpis) {
      throw new Error('Backend API returned an invalid overview payload');
    }
    setOverview(payload.overview);
    setAgents(Array.isArray(payload.agents) ? payload.agents : []);
    setAlerts(Array.isArray(payload.alerts) ? payload.alerts : []);
    if (payload.runtimeMode === 'serverless' || payload.runtimeMode === 'persistent') {
      setRuntimeMode(payload.runtimeMode);
    }
    setRefreshTrigger((t) => t + 1);
    setApiConnected(true);
    setErrorBanner('');
  }, []);

  const applySimulationStatus = useCallback((sim: SimulationStatus | undefined) => {
    if (!isMountedRef.current || !sim) return;
    simStateRef.current = sim.state;
    simSpeedRef.current = sim.speed;
    setOverview((prev) => (prev ? { ...prev, simulation: sim } : prev));
  }, []);

  const loadCoreState = useCallback(async () => {
    const reqEpoch = stateEpochRef.current;
    const reqSeq = ++loadSeqRef.current;
    try {
      const payload = await api.getBootstrap();
      // Ignore stale responses if a newer refresh or explicit user simulation action occurred
      if (!isMountedRef.current || reqEpoch !== stateEpochRef.current || reqSeq !== loadSeqRef.current) {
        return;
      }
      applyBootstrap(payload);
    } catch (err) {
      if (!isMountedRef.current || reqEpoch !== stateEpochRef.current || reqSeq !== loadSeqRef.current) {
        return;
      }
      setApiConnected(false);
      setErrorBanner((err as Error).message || 'Unable to reach backend API');
    }
  }, [applyBootstrap]);

  const scheduleRefresh = useCallback(() => {
    if (refreshDebounceRef.current !== null) {
      window.clearTimeout(refreshDebounceRef.current);
    }
    refreshDebounceRef.current = window.setTimeout(() => {
      refreshDebounceRef.current = null;
      void loadCoreState();
    }, 180);
  }, [loadCoreState]);

  // Initial load and unmount cleanup
  useEffect(() => {
    isMountedRef.current = true;
    void loadCoreState();

    return () => {
      isMountedRef.current = false;
      clearSimulationTimer();
      if (refreshDebounceRef.current !== null) {
        window.clearTimeout(refreshDebounceRef.current);
        refreshDebounceRef.current = null;
      }
    };
  }, [loadCoreState, clearSimulationTimer]);

  // Connect Socket.IO only in persistent backend mode (never on serverless Vercel deployments)
  useEffect(() => {
    if (runtimeMode !== 'persistent') return;

    const socket = getSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onStateUpdate = () => scheduleRefresh();
    const onSimStatus = (sim: SimulationStatus) => {
      applySimulationStatus(sim);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state:initial', onStateUpdate);
    socket.on('state:update', onStateUpdate);
    socket.on('request:created', onStateUpdate);
    socket.on('simulation:status', onSimStatus);

    if (socket.connected) setSocketConnected(true);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state:initial', onStateUpdate);
      socket.off('state:update', onStateUpdate);
      socket.off('request:created', onStateUpdate);
      socket.off('simulation:status', onSimStatus);
    };
  }, [runtimeMode, scheduleRefresh, applySimulationStatus]);

  // Sequential HTTP polling fallback ONLY in persistent mode when Socket.IO is disconnected
  // AND the simulator is actively RUNNING. When STOPPED or PAUSED, zero background polls run
  // so dashboard metrics remain completely stable.
  useEffect(() => {
    if (runtimeMode !== 'persistent' || socketConnected || simState !== 'running') return;

    let cancelled = false;
    let pollTimeout: number | null = null;

    const schedulePoll = () => {
      pollTimeout = window.setTimeout(async () => {
        pollTimeout = null;
        if (cancelled || !isMountedRef.current || simStateRef.current !== 'running') return;
        await loadCoreState();
        if (!cancelled && isMountedRef.current && simStateRef.current === 'running') {
          schedulePoll();
        }
      }, 2500);
    };

    schedulePoll();
    return () => {
      cancelled = true;
      if (pollTimeout !== null) {
        window.clearTimeout(pollTimeout);
      }
    };
  }, [runtimeMode, socketConnected, simState, loadCoreState]);

  // Single-interval client-driven simulation loop for serverless deployments.
  // Runs strictly while simState === 'running' (entered only via explicit Start Sim / Resume clicks)
  // and is immediately cleared on Pause, Stop, Reset Demo, or unmount.
  useEffect(() => {
    clearSimulationTimer();

    if (runtimeMode !== 'serverless' || simState !== 'running') {
      return;
    }

    const loopEpoch = stateEpochRef.current;

    const scheduleNextTick = () => {
      clearSimulationTimer();
      if (
        !isMountedRef.current ||
        runtimeModeRef.current !== 'serverless' ||
        simStateRef.current !== 'running' ||
        stateEpochRef.current !== loopEpoch
      ) {
        return;
      }

      const speed = Math.max(0.25, simSpeedRef.current);
      const delayMs = Math.max(300, Math.round(1800 / speed));

      simTimerRef.current = window.setTimeout(async () => {
        simTimerRef.current = null;
        if (
          !isMountedRef.current ||
          runtimeModeRef.current !== 'serverless' ||
          simStateRef.current !== 'running' ||
          stateEpochRef.current !== loopEpoch
        ) {
          return;
        }
        if (simTickInFlightRef.current) {
          scheduleNextTick();
          return;
        }

        simTickInFlightRef.current = true;
        try {
          const payload = await api.simTick(1);
          if (
            !isMountedRef.current ||
            stateEpochRef.current !== loopEpoch ||
            simStateRef.current !== 'running'
          ) {
            return;
          }
          applyBootstrap(payload);
        } catch (err) {
          if (isMountedRef.current && stateEpochRef.current === loopEpoch) {
            setErrorBanner((err as Error).message || 'Simulation tick failed');
          }
        } finally {
          simTickInFlightRef.current = false;
        }

        if (
          isMountedRef.current &&
          runtimeModeRef.current === 'serverless' &&
          simStateRef.current === 'running' &&
          stateEpochRef.current === loopEpoch
        ) {
          scheduleNextTick();
        }
      }, delayMs);
    };

    scheduleNextTick();

    return () => {
      clearSimulationTimer();
    };
  }, [runtimeMode, simState, simSpeed, clearSimulationTimer, applyBootstrap]);

  // Explicit user-triggered simulation controls (only invoked on button click / select change)
  const handleSimStart = useCallback(async () => {
    const actionEpoch = ++stateEpochRef.current;
    clearSimulationTimer();
    try {
      const res = await api.simStart();
      if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
      applySimulationStatus(res.simulation);
      setErrorBanner('');
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to start simulator');
      }
    }
  }, [clearSimulationTimer, applySimulationStatus]);

  const handleSimPause = useCallback(async () => {
    const actionEpoch = ++stateEpochRef.current;
    clearSimulationTimer();
    try {
      const res = await api.simPause();
      if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
      applySimulationStatus(res.simulation);
      setErrorBanner('');
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to pause simulator');
      }
    }
  }, [clearSimulationTimer, applySimulationStatus]);

  const handleSimResume = useCallback(async () => {
    const actionEpoch = ++stateEpochRef.current;
    clearSimulationTimer();
    try {
      const res = await api.simResume();
      if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
      applySimulationStatus(res.simulation);
      setErrorBanner('');
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to resume simulator');
      }
    }
  }, [clearSimulationTimer, applySimulationStatus]);

  const handleSimStop = useCallback(async () => {
    const actionEpoch = ++stateEpochRef.current;
    clearSimulationTimer();
    try {
      const res = await api.simStop();
      if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
      applySimulationStatus(res.simulation);
      setErrorBanner('');
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to stop simulator');
      }
    }
  }, [clearSimulationTimer, applySimulationStatus]);

  const handleSimSpeedChange = useCallback(
    async (speed: number) => {
      const actionEpoch = ++stateEpochRef.current;
      clearSimulationTimer();
      try {
        const res = await api.simSpeed(speed);
        if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
        applySimulationStatus(res.simulation);
        setErrorBanner('');
      } catch (err) {
        if (isMountedRef.current) {
          setErrorBanner((err as Error).message || 'Failed to update simulation speed');
        }
      }
    },
    [clearSimulationTimer, applySimulationStatus]
  );

  const handleSimGenerateOne = useCallback(async () => {
    try {
      const payload = await api.simGenerateOne();
      if (!isMountedRef.current) return;
      applyBootstrap(payload);
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to generate request');
      }
    }
  }, [applyBootstrap]);

  const handleSimGenerateBatch = useCallback(
    async (count: number) => {
      try {
        const payload = await api.simGenerateBatch(count);
        if (!isMountedRef.current) return;
        applyBootstrap(payload);
      } catch (err) {
        if (isMountedRef.current) {
          setErrorBanner((err as Error).message || 'Failed to generate batch');
        }
      }
    },
    [applyBootstrap]
  );

  const handleSimResetDemo = useCallback(async () => {
    const actionEpoch = ++stateEpochRef.current;
    clearSimulationTimer();
    try {
      const payload = await api.simResetDemo();
      if (!isMountedRef.current || actionEpoch !== stateEpochRef.current) return;
      applyBootstrap(payload);
    } catch (err) {
      if (isMountedRef.current) {
        setErrorBanner((err as Error).message || 'Failed to reset demo');
      }
    }
  }, [clearSimulationTimer, applyBootstrap]);

  const handleAckAlert = async (id: string) => {
    await api.acknowledgeAlert(id);
    await loadCoreState();
  };

  const unreadAlertsCount = alerts.filter((a) => !a.acknowledged).length;
  const connectionMode = socketConnected ? 'socket' : apiConnected ? 'polling' : 'disconnected';

  return (
    <div className="flex min-h-screen bg-navy-950 text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        queuedCount={overview?.kpis?.queuedRequests ?? 0}
        unreadAlertsCount={unreadAlertsCount}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          connected={socketConnected || apiConnected}
          connectionMode={connectionMode}
          alertLevel={overview?.kpis?.alertLevel ?? 'Normal'}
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

          <SimulationControlBar
            simulation={overview?.simulation}
            onStart={handleSimStart}
            onPause={handleSimPause}
            onResume={handleSimResume}
            onStop={handleSimStop}
            onSpeedChange={handleSimSpeedChange}
            onGenerateOne={handleSimGenerateOne}
            onGenerateBatch={handleSimGenerateBatch}
            onResetDemo={handleSimResetDemo}
          />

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
