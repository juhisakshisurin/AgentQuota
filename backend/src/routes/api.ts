import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { DbClient } from '../db/database';
import {
  getOverviewDashboardData,
  getQuotaConfig,
  getSchedulingAnalytics,
  getSettings,
  listAgentsWithStats,
  queryRequests,
  recordIncomingRequest,
} from '../services/monitoringService';
import { computeStatisticalSummary } from '../math/statistics';
import { computeQuotaForecast } from '../math/forecasting';
import { compareSchedulingPolicies } from '../scheduler/policyComparison';
import { compareRequestsForScheduling } from '../scheduler/priority';
import { SchedulerEngine } from '../scheduler/engine';
import { TrafficSimulator } from '../simulation/simulator';
import { SimulatedProviderAdapter } from '../services/providerAdapter';
import { ApiRequest, PriorityLevel, QuotaUsageEvent, RequestStatus } from '../types';

function paramStr(val: string | string[] | undefined): string {
  return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}

const agentCreateSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(240).optional().default(''),
  importance_score: z.number().min(0).max(100),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  default_request_rate: z.number().min(0).max(120).optional().default(2.5),
  default_urgency: z.number().min(0).max(100).optional().default(50),
  default_quota_cost: z.number().min(0.5).max(500).optional().default(5),
});

const agentUpdateSchema = agentCreateSchema.partial();

const manualRequestSchema = z.object({
  agentId: z.string().min(1),
  requestType: z.string().min(1).max(60).optional().default('api.inference'),
  urgencyScore: z.number().min(0).max(100),
  quotaCost: z.number().min(0.5).max(500),
});

const settingsSchema = z
  .object({
    max_quota: z.number().min(10).max(10_000_000).optional(),
    reset_period_minutes: z.number().int().min(1).max(10080).optional(),
    warning_threshold_pct: z.number().min(1).max(99).optional(),
    critical_threshold_pct: z.number().min(1).max(99).optional(),
    near_exhaustion_threshold_pct: z.number().min(1).max(100).optional(),
    observation_window_minutes: z.number().int().min(1).max(1440).optional(),
    forecasting_horizon_minutes: z.number().int().min(1).max(1440).optional(),
    scheduler_mode: z.enum(['automatic', 'manual']).optional(),
    urgency_weight: z.number().min(0).max(1).optional(),
    importance_weight: z.number().min(0).max(1).optional(),
    processing_speed_ms: z.number().int().min(50).max(10000).optional(),
    simulation_speed: z.number().min(0.25).max(10).optional(),
  })
  .refine(
    (d) => {
      if (d.urgency_weight !== undefined && d.importance_weight !== undefined) {
        return Math.abs(d.urgency_weight + d.importance_weight - 1) < 0.001;
      }
      return true;
    },
    { message: 'Urgency weight and Agent Importance weight must sum to 1.0' }
  )
  .refine(
    (d) => {
      if (
        d.warning_threshold_pct !== undefined &&
        d.critical_threshold_pct !== undefined &&
        d.warning_threshold_pct >= d.critical_threshold_pct
      ) {
        return false;
      }
      if (
        d.critical_threshold_pct !== undefined &&
        d.near_exhaustion_threshold_pct !== undefined &&
        d.critical_threshold_pct >= d.near_exhaustion_threshold_pct
      ) {
        return false;
      }
      return true;
    },
    { message: 'Alert thresholds must satisfy Warning < Critical < Near Exhaustion' }
  );

export interface ApiRouterOptions {
  runtimeMode?: 'persistent' | 'serverless';
}

export function createApiRouter(
  db: DbClient,
  scheduler: SchedulerEngine,
  simulator: TrafficSimulator,
  broadcast: (event: string, payload?: unknown) => void,
  options: ApiRouterOptions = {}
): Router {
  const router = Router();
  const providerAdapter = new SimulatedProviderAdapter();
  const runtimeMode: 'persistent' | 'serverless' =
    options.runtimeMode ?? (process.env.VERCEL ? 'serverless' : 'persistent');

  const processAutomaticSchedulerIfServerless = (maxSteps: number = 3) => {
    if (runtimeMode !== 'serverless') return;
    const schedStatus = scheduler.getStatus();
    if (!schedStatus.isRunning || schedStatus.isPaused || schedStatus.mode !== 'automatic') return;
    for (let i = 0; i < maxSteps; i++) {
      const result = scheduler.processNextRequest();
      if (!result.processed) break;
    }
  };

  const buildBootstrapPayload = () => {
    const overviewData = getOverviewDashboardData(db);
    const simulation = simulator.getStatus();
    const schedulerStatus = scheduler.getStatus();
    const agents = listAgentsWithStats(db);
    const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100').all();

    return {
      overview: {
        ...overviewData,
        simulation,
        scheduler: schedulerStatus,
        providerMode: providerAdapter.mode,
        runtimeMode,
      },
      agents,
      alerts,
      simulation,
      scheduler: schedulerStatus,
      providerMode: providerAdapter.mode,
      runtimeMode,
    };
  };

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: Date.now(),
      runtimeMode,
      provider: {
        name: providerAdapter.providerName,
        mode: providerAdapter.mode,
      },
      simulation: simulator.getStatus(),
      scheduler: scheduler.getStatus(),
    });
  });

  // Combined bootstrap payload (overview + agents + alerts in a single request)
  router.get('/bootstrap', (_req: Request, res: Response) => {
    res.json(buildBootstrapPayload());
  });

  // Overview Dashboard
  router.get('/overview', (_req: Request, res: Response) => {
    const data = getOverviewDashboardData(db);
    res.json({
      ...data,
      simulation: simulator.getStatus(),
      scheduler: scheduler.getStatus(),
      providerMode: providerAdapter.mode,
      runtimeMode,
    });
  });

  // Agents CRUD
  router.get('/agents', (_req: Request, res: Response) => {
    res.json({ agents: listAgentsWithStats(db) });
  });

  router.get('/agents/:id/requests', (req: Request, res: Response) => {
    const requests = queryRequests(db, { agentId: paramStr(req.params.id), limit: 100 });
    res.json({ requests });
  });

  router.post('/agents', (req: Request, res: Response) => {
    const parsed = agentCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid agent data' });
      return;
    }
    const now = Date.now();
    const id = `agent-${uuidv4().slice(0, 8)}`;
    const d = parsed.data;
    db.prepare(
      `INSERT INTO agents (
        id, name, description, importance_score, status,
        default_request_rate, default_urgency, default_quota_cost, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      d.name,
      d.description,
      d.importance_score,
      d.status,
      d.default_request_rate,
      d.default_urgency,
      d.default_quota_cost,
      now,
      now
    );
    broadcast('state:update', { reason: 'agent_created', agentId: id });
    res.status(201).json({ id });
  });

  router.patch('/agents/:id', (req: Request, res: Response) => {
    const agentId = paramStr(req.params.id);
    const parsed = agentUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid agent update' });
      return;
    }
    const existing = db.prepare('SELECT * FROM agents WHERE id = ?').get(agentId);
    if (!existing) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }

    const d = parsed.data;
    const fields: string[] = [];
    const values: unknown[] = [];
    for (const [k, v] of Object.entries(d)) {
      if (v !== undefined) {
        fields.push(`${k} = ?`);
        values.push(v);
      }
    }
    if (fields.length > 0) {
      fields.push('updated_at = ?');
      values.push(Date.now(), agentId);
      db.prepare(`UPDATE agents SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      broadcast('state:update', { reason: 'agent_updated', agentId });
    }
    res.json({ ok: true });
  });

  router.delete('/agents/:id', (req: Request, res: Response) => {
    const agentId = paramStr(req.params.id);
    const result = db.prepare('DELETE FROM agents WHERE id = ?').run(agentId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    broadcast('state:update', { reason: 'agent_deleted', agentId });
    res.json({ ok: true });
  });

  // Requests Monitoring
  router.get('/requests', (req: Request, res: Response) => {
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : undefined;
    const status = typeof req.query.status === 'string' ? (req.query.status as RequestStatus | 'ALL') : undefined;
    const priority = typeof req.query.priority === 'string' ? (req.query.priority as PriorityLevel | 'ALL') : undefined;
    const timePeriodMinutes = req.query.timePeriodMinutes ? Number(req.query.timePeriodMinutes) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 150;

    const requests = queryRequests(db, {
      agentId,
      status,
      priority,
      timePeriodMinutes,
      limit,
    });
    res.json({ requests });
  });

  router.post('/requests', (req: Request, res: Response) => {
    const parsed = manualRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' });
      return;
    }
    try {
      const created = recordIncomingRequest(db, {
        ...parsed.data,
        isSimulated: true,
      });
      scheduler.scheduleNextTick();
      processAutomaticSchedulerIfServerless(2);
      broadcast('request:created', created);
      broadcast('state:update', { reason: 'manual_request_created' });
      res.status(201).json({ request: created });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Queue & Scheduler
  router.get('/queue', (_req: Request, res: Response) => {
    const queued = db
      .prepare(
        `SELECT r.*, a.name as agent_name FROM api_requests r
         JOIN agents a ON a.id = r.agent_id
         WHERE r.processing_status IN ('Queued', 'Pending', 'Processing')`
      )
      .all() as ApiRequest[];
    queued.sort(compareRequestsForScheduling);

    const deferred = db
      .prepare(
        `SELECT r.*, a.name as agent_name FROM api_requests r
         JOIN agents a ON a.id = r.agent_id
         WHERE r.processing_status = 'Deferred'
         ORDER BY r.priority_score DESC, r.queued_at ASC`
      )
      .all() as ApiRequest[];

    res.json({
      queue: queued,
      deferred,
      scheduler: scheduler.getStatus(),
      quota: getQuotaConfig(db),
    });
  });

  router.post('/scheduler/start', (_req: Request, res: Response) => {
    scheduler.start();
    processAutomaticSchedulerIfServerless(3);
    res.json({ scheduler: scheduler.getStatus() });
  });

  router.post('/scheduler/pause', (_req: Request, res: Response) => {
    scheduler.pause();
    res.json({ scheduler: scheduler.getStatus() });
  });

  router.post('/scheduler/resume', (_req: Request, res: Response) => {
    scheduler.resume();
    processAutomaticSchedulerIfServerless(3);
    res.json({ scheduler: scheduler.getStatus() });
  });

  router.post('/scheduler/process-next', (_req: Request, res: Response) => {
    const result = scheduler.processNextRequest();
    res.json({ result, scheduler: scheduler.getStatus() });
  });

  router.post('/scheduler/mode', (req: Request, res: Response) => {
    const mode = req.body?.mode;
    if (mode !== 'automatic' && mode !== 'manual') {
      res.status(400).json({ error: 'Mode must be automatic or manual' });
      return;
    }
    db.prepare('UPDATE system_settings SET scheduler_mode = ?, updated_at = ? WHERE id = 1').run(
      mode,
      Date.now()
    );
    if (mode === 'automatic') {
      scheduler.scheduleNextTick();
    }
    broadcast('state:update', { reason: 'scheduler_mode_changed' });
    res.json({ scheduler: scheduler.getStatus() });
  });

  // Forecasting (Module 2)
  router.get('/forecasting', (req: Request, res: Response) => {
    const settings = getSettings(db);
    const quota = getQuotaConfig(db);
    const horizonMinutes = req.query.horizonMinutes
      ? Math.max(1, Number(req.query.horizonMinutes))
      : settings.forecasting_horizon_minutes;
    const windowMinutes = req.query.windowMinutes
      ? Math.max(1, Number(req.query.windowMinutes))
      : settings.observation_window_minutes;

    const allRequests = db.prepare('SELECT * FROM api_requests ORDER BY timestamp ASC').all() as ApiRequest[];
    const usageEvents = db
      .prepare('SELECT * FROM quota_usage_events ORDER BY timestamp ASC')
      .all() as QuotaUsageEvent[];

    const forecast = computeQuotaForecast(
      quota,
      allRequests,
      usageEvents,
      windowMinutes,
      horizonMinutes
    );

    res.json({ forecast });
  });

  // Statistical Analytics (Module 1 + Interactive)
  router.get('/analytics/statistics', (req: Request, res: Response) => {
    const settings = getSettings(db);
    const windowMinutes = req.query.windowMinutes
      ? Math.max(1, Number(req.query.windowMinutes))
      : settings.observation_window_minutes;
    const horizonMinutes = req.query.horizonMinutes
      ? Math.max(1, Number(req.query.horizonMinutes))
      : settings.forecasting_horizon_minutes;

    const allRequests = db.prepare('SELECT * FROM api_requests ORDER BY timestamp ASC').all() as ApiRequest[];
    const summary = computeStatisticalSummary(
      allRequests,
      windowMinutes,
      Date.now(),
      horizonMinutes
    );
    const agents = listAgentsWithStats(db, windowMinutes);

    res.json({ summary, agents });
  });

  // Scheduling Analytics & FIFO vs Priority Comparison (Module 3)
  router.get('/analytics/scheduling', (req: Request, res: Response) => {
    const quota = getQuotaConfig(db);
    const performance = getSchedulingAnalytics(db);
    const allRequests = db
      .prepare('SELECT * FROM api_requests ORDER BY queued_at ASC')
      .all() as ApiRequest[];

    // Allow custom counterfactual budget or default to 75% of workload cost to highlight contention if current budget > workload
    const totalWorkloadCost = allRequests.reduce((s, r) => s + r.quota_cost, 0);
    const requestedBudget = req.query.budget ? Number(req.query.budget) : undefined;
    const comparisonBudget =
      requestedBudget && requestedBudget > 0
        ? requestedBudget
        : Math.min(quota.max_quota, Math.max(50, Math.round(totalWorkloadCost * 0.72)));

    const comparison = compareSchedulingPolicies(allRequests, comparisonBudget);

    res.json({
      performance,
      comparison,
      totalWorkloadCost: Number(totalWorkloadCost.toFixed(2)),
    });
  });

  // Alerts & Logs
  router.get('/alerts', (_req: Request, res: Response) => {
    const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100').all();
    res.json({ alerts });
  });

  router.post('/alerts/:id/acknowledge', (req: Request, res: Response) => {
    db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?').run(paramStr(req.params.id));
    broadcast('state:update', { reason: 'alert_acknowledged' });
    res.json({ ok: true });
  });

  router.get('/logs', (_req: Request, res: Response) => {
    const schedulingHistory = db
      .prepare(
        `SELECT h.*, a.name as agent_name FROM scheduling_history h
         LEFT JOIN agents a ON a.id = h.agent_id
         ORDER BY h.timestamp DESC LIMIT 150`
      )
      .all();
    const usageEvents = db
      .prepare(
        `SELECT u.*, a.name as agent_name FROM quota_usage_events u
         LEFT JOIN agents a ON a.id = u.agent_id
         ORDER BY u.timestamp DESC LIMIT 150`
      )
      .all();
    const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100').all();
    res.json({ schedulingHistory, usageEvents, alerts });
  });

  // Settings & Quota Config
  router.get('/settings', (_req: Request, res: Response) => {
    res.json({
      settings: getSettings(db),
      quota: getQuotaConfig(db),
    });
  });

  router.patch('/settings', (req: Request, res: Response) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' });
      return;
    }

    const d = parsed.data;
    const now = Date.now();

    const tx = db.transaction(() => {
      if (d.max_quota !== undefined || d.reset_period_minutes !== undefined) {
        const currentQuota = getQuotaConfig(db);
        const newMax = d.max_quota ?? currentQuota.max_quota;
        const newPeriod = d.reset_period_minutes ?? currentQuota.reset_period_minutes;
        db.prepare(
          `UPDATE quota_configurations SET max_quota = ?, reset_period_minutes = ?, updated_at = ? WHERE id = 1`
        ).run(newMax, newPeriod, now);
      }

      const settingKeys = [
        'warning_threshold_pct',
        'critical_threshold_pct',
        'near_exhaustion_threshold_pct',
        'observation_window_minutes',
        'forecasting_horizon_minutes',
        'scheduler_mode',
        'urgency_weight',
        'importance_weight',
        'processing_speed_ms',
        'simulation_speed',
      ] as const;

      const updates: string[] = [];
      const values: unknown[] = [];
      for (const key of settingKeys) {
        if (d[key] !== undefined) {
          updates.push(`${key} = ?`);
          values.push(d[key]);
        }
      }
      if (updates.length > 0) {
        updates.push('updated_at = ?');
        values.push(now);
        db.prepare(`UPDATE system_settings SET ${updates.join(', ')} WHERE id = 1`).run(...values);
      }
    });

    tx();
    scheduler.resumeDeferredIfQuotaAvailable();
    scheduler.scheduleNextTick();
    processAutomaticSchedulerIfServerless(3);
    broadcast('state:update', { reason: 'settings_updated' });
    res.json({ settings: getSettings(db), quota: getQuotaConfig(db) });
  });

  router.post('/quota/reset', (_req: Request, res: Response) => {
    const now = Date.now();
    db.prepare(
      `UPDATE quota_configurations SET consumed_quota = 0, last_reset_at = ?, updated_at = ? WHERE id = 1`
    ).run(now, now);
    scheduler.resumeDeferredIfQuotaAvailable();
    processAutomaticSchedulerIfServerless(5);
    broadcast('state:update', { reason: 'quota_reset' });
    res.json({ quota: getQuotaConfig(db) });
  });

  // Simulation Controls
  router.get('/simulation/status', (_req: Request, res: Response) => {
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  router.post('/simulation/start', (_req: Request, res: Response) => {
    simulator.start();
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  router.post('/simulation/pause', (_req: Request, res: Response) => {
    simulator.pause();
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  router.post('/simulation/resume', (_req: Request, res: Response) => {
    simulator.resume();
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  router.post('/simulation/stop', (_req: Request, res: Response) => {
    simulator.stop();
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  router.post('/simulation/speed', (req: Request, res: Response) => {
    const speed = Number(req.body?.speed ?? 1);
    if (!Number.isFinite(speed) || speed < 0.25 || speed > 10) {
      res.status(400).json({ error: 'Speed must be between 0.25 and 10' });
      return;
    }
    simulator.setSpeed(speed);
    res.json({ simulation: simulator.getStatus(), runtimeMode });
  });

  // Explicit single-step simulation tick used by client-driven loop in serverless mode
  router.post('/simulation/tick', (req: Request, res: Response) => {
    try {
      if (simulator.getStatus().state !== 'running') {
        res.json({
          generatedDelta: 0,
          ...buildBootstrapPayload(),
        });
        return;
      }

      const requestedCount = Number(req.body?.count ?? 1);
      const safeCount = Number.isFinite(requestedCount)
        ? Math.max(1, Math.min(4, Math.round(requestedCount)))
        : 1;
      let generatedDelta = 0;
      for (let i = 0; i < safeCount; i++) {
        try {
          simulator.generateSingleRequest();
          generatedDelta += 1;
        } catch {
          break;
        }
      }
      processAutomaticSchedulerIfServerless(Math.max(3, safeCount + 1));
      res.json({
        generatedDelta,
        ...buildBootstrapPayload(),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/simulation/generate-one', (req: Request, res: Response) => {
    try {
      const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId : undefined;
      const created = simulator.generateSingleRequest(agentId);
      processAutomaticSchedulerIfServerless(2);
      res.status(201).json({
        request: created,
        generatedDelta: 1,
        ...buildBootstrapPayload(),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/simulation/generate-batch', (req: Request, res: Response) => {
    try {
      const count = Number(req.body?.count ?? 10);
      const created = simulator.generateBatchRequests(count);
      processAutomaticSchedulerIfServerless(Math.min(12, created.length + 2));
      res.status(201).json({
        count: created.length,
        generatedDelta: created.length,
        ...buildBootstrapPayload(),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/simulation/reset-demo', (_req: Request, res: Response) => {
    simulator.resetDemoData();
    res.json({
      ok: true,
      ...buildBootstrapPayload(),
    });
  });

  return router;
}
