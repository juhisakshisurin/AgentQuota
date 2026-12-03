import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'http';
import { AddressInfo } from 'net';
import { createTestDb, DbClient } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { SchedulerEngine } from '../src/scheduler/engine';
import { TrafficSimulator } from '../src/simulation/simulator';
import { createServerlessApp } from '../src/vercel';
import { DbSnapshot } from '../src/db/snapshot';

async function startTestServer(app: ReturnType<typeof createServerlessApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe('TrafficSimulator Lifecycle & Interval Safety', () => {
  let db: DbClient;
  let scheduler: SchedulerEngine;
  let simulator: TrafficSimulator;

  beforeEach(() => {
    vi.useFakeTimers();
    db = createTestDb();
    seedDatabase(db, true);
    scheduler = new SchedulerEngine(db);
    simulator = new TrafficSimulator(db, scheduler, () => {});
  });

  afterEach(() => {
    simulator.stop();
    scheduler.stop();
    db.close();
    vi.useRealTimers();
  });

  it('starts in stopped state and generates nothing until start() is explicitly called', () => {
    expect(simulator.getStatus().state).toBe('stopped');
    expect(simulator.getStatus().generatedCount).toBe(0);

    vi.advanceTimersByTime(10_000);
    expect(simulator.getStatus().state).toBe('stopped');
    expect(simulator.getStatus().generatedCount).toBe(0);
  });

  it('preserves generatedCount and request history across pause/resume and clears timers on stop', () => {
    simulator.start();
    expect(simulator.getStatus().state).toBe('running');

    vi.advanceTimersByTime(5_000);
    const countBeforePause = simulator.getStatus().generatedCount;
    expect(countBeforePause).toBeGreaterThan(0);

    const totalReqsBeforePause = (
      db.prepare('SELECT COUNT(*) as cnt FROM api_requests').get() as { cnt: number }
    ).cnt;

    // Pause must immediately stop generating while preserving counts and history
    simulator.pause();
    expect(simulator.getStatus().state).toBe('paused');
    vi.advanceTimersByTime(10_000);
    expect(simulator.getStatus().generatedCount).toBe(countBeforePause);
    expect(
      (db.prepare('SELECT COUNT(*) as cnt FROM api_requests').get() as { cnt: number }).cnt
    ).toBe(totalReqsBeforePause);

    // Resume continues from preserved count
    simulator.resume();
    expect(simulator.getStatus().state).toBe('running');
    vi.advanceTimersByTime(5_000);
    const countAfterResume = simulator.getStatus().generatedCount;
    expect(countAfterResume).toBeGreaterThan(countBeforePause);

    // Stop clears timer and preserves count until resetDemoData()
    simulator.stop();
    expect(simulator.getStatus().state).toBe('stopped');
    vi.advanceTimersByTime(10_000);
    expect(simulator.getStatus().generatedCount).toBe(countAfterResume);
  });
});

describe('Serverless Multi-Container Snapshot Synchronization', () => {
  it('keeps simulator state and database consistent across two separate serverless containers', async () => {
    const dbA = createTestDb();
    const dbB = createTestDb();
    const containerA = createServerlessApp(dbA);
    const containerB = createServerlessApp(dbB);

    const serverA = await startTestServer(containerA.app);
    const serverB = await startTestServer(containerB.app);

    const sessionId = 'test-session-1';
    let version = 0;
    let snapshot: DbSnapshot | null = null;

    const callContainer = async (
      baseUrl: string,
      method: string,
      path: string,
      body?: Record<string, unknown>
    ) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-AgentQuota-Sync': '1',
        'X-AgentQuota-Session': sessionId,
        'X-AgentQuota-Version': String(version),
      };

      let res = await fetch(`${baseUrl}/api${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      let data = (await res.json()) as Record<string, any>;

      if (res.status === 409 && data.code === 'STATE_SYNC_REQUIRED' && snapshot) {
        res = await fetch(`${baseUrl}/api/serverless/exec`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ snapshot, method, path, body }),
        });
        data = (await res.json()) as Record<string, any>;
      }

      expect(res.status).toBeLessThan(300);
      if (data._serverlessSnapshot) {
        snapshot = data._serverlessSnapshot as DbSnapshot;
        version = snapshot.version;
      }
      return data;
    };

    try {
      // 1. Initial load on Container A starts cleanly in STOPPED state
      const boot = await callContainer(serverA.baseUrl, 'GET', '/bootstrap');
      expect(boot.runtimeMode).toBe('serverless');
      expect(boot.simulation.state).toBe('stopped');
      expect(boot.simulation.generatedCount).toBe(0);
      expect(version).toBe(1);
      expect(snapshot).not.toBeNull();
      const initialTotalRequests = boot.overview.kpis.totalRequests;

      // 2. Polling GET /overview on Container B does NOT start the simulator or generate requests
      const pollB = await callContainer(serverB.baseUrl, 'GET', '/overview');
      expect(pollB.simulation.state).toBe('stopped');
      expect(pollB.kpis.totalRequests).toBe(initialTotalRequests);

      // 3. Stray POST /simulation/tick while STOPPED generates 0 requests
      const strayTick = await callContainer(serverB.baseUrl, 'POST', '/simulation/tick', { count: 1 });
      expect(strayTick.generatedDelta).toBe(0);
      expect(strayTick.simulation.state).toBe('stopped');
      expect(strayTick.simulation.generatedCount).toBe(0);

      // 4. Explicit Start Sim on Container A transitions state to RUNNING
      const started = await callContainer(serverA.baseUrl, 'POST', '/simulation/start');
      expect(started.simulation.state).toBe('running');

      // 5. Simulation tick routed to Container B hydrates from snapshot and advances consistently
      const tick1 = await callContainer(serverB.baseUrl, 'POST', '/simulation/tick', { count: 1 });
      expect(tick1.generatedDelta).toBe(1);
      expect(tick1.simulation.state).toBe('running');
      expect(tick1.simulation.generatedCount).toBe(1);
      expect(tick1.overview.kpis.totalRequests).toBe(initialTotalRequests + 1);

      const consumedAfterTick1 = tick1.overview.kpis.consumedQuota;

      // 6. Pause routed back to Container A preserves generatedCount, quota, and history
      const paused = await callContainer(serverA.baseUrl, 'POST', '/simulation/pause');
      expect(paused.simulation.state).toBe('paused');
      expect(paused.simulation.generatedCount).toBe(1);

      // 7. Querying GET /requests?limit=10 on Container B hydrates and preserves query params + data
      const versionBeforeGet = version;
      const reqList = await callContainer(serverB.baseUrl, 'GET', '/requests?limit=10');
      expect(reqList.requests.length).toBe(10);
      expect(version).toBe(versionBeforeGet); // GET does not mutate version

      // 8. Polling Container B while paused stays paused and preserves quota/counts
      const overviewAfterPause = await callContainer(serverB.baseUrl, 'GET', '/overview');
      expect(overviewAfterPause.simulation.state).toBe('paused');
      expect(overviewAfterPause.simulation.generatedCount).toBe(1);
      expect(overviewAfterPause.kpis.consumedQuota).toBe(consumedAfterTick1);

      // 9. Explicit Stop on Container A keeps BOTH containers STOPPED
      const stopped = await callContainer(serverA.baseUrl, 'POST', '/simulation/stop');
      expect(stopped.simulation.state).toBe('stopped');
      expect(stopped.simulation.generatedCount).toBe(1);

      const pollAfterStopB = await callContainer(serverB.baseUrl, 'GET', '/overview');
      expect(pollAfterStopB.simulation.state).toBe('stopped');
      expect(pollAfterStopB.simulation.generatedCount).toBe(1);

      // 10. Brand-new session landing on Container A (even if previously running) starts STOPPED
      await callContainer(serverA.baseUrl, 'POST', '/simulation/start');
      const freshSessionRes = await fetch(`${serverA.baseUrl}/api/bootstrap`, {
        headers: {
          'Content-Type': 'application/json',
          'X-AgentQuota-Sync': '1',
          'X-AgentQuota-Session': 'fresh-session-2',
          'X-AgentQuota-Version': '0',
        },
      });
      const freshBoot = (await freshSessionRes.json()) as Record<string, any>;
      expect(freshSessionRes.status).toBe(200);
      expect(freshBoot.simulation.state).toBe('stopped');
      expect(freshBoot.simulation.generatedCount).toBe(0);
    } finally {
      await serverA.close();
      await serverB.close();
      containerA.simulator.stop();
      containerA.scheduler.stop();
      containerB.simulator.stop();
      containerB.scheduler.stop();
      dbA.close();
      dbB.close();
    }
  });
});
