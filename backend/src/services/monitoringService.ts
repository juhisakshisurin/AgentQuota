import type { DbClient } from '../db/database';
import { v4 as uuidv4 } from 'uuid';
import {
  Agent,
  AgentWithStats,
  ApiRequest,
  PriorityLevel,
  QuotaConfiguration,
  QuotaUsageEvent,
  RequestStatus,
  SystemSettings,
} from '../types';
import { calculatePriorityScore, classifyPriority } from '../scheduler/priority';
import { computeStatisticalSummary } from '../math/statistics';
import { computeQuotaForecast } from '../math/forecasting';
import { determineAlertLevel } from './alertService';

export interface CreateRequestInput {
  agentId: string;
  requestType: string;
  urgencyScore: number;
  quotaCost: number;
  isSimulated?: boolean;
  timestamp?: number;
}

export function getSettings(db: DbClient): SystemSettings {
  return db.prepare('SELECT * FROM system_settings WHERE id = 1').get() as SystemSettings;
}

export function getQuotaConfig(db: DbClient): QuotaConfiguration {
  return db.prepare('SELECT * FROM quota_configurations WHERE id = 1').get() as QuotaConfiguration;
}

export function listAgentsWithStats(
  db: DbClient,
  observationWindowMinutes?: number
): AgentWithStats[] {
  const settings = getSettings(db);
  const windowMin = Math.max(1, observationWindowMinutes ?? settings.observation_window_minutes);
  const cutoff = Date.now() - windowMin * 60_000;

  const agents = db.prepare('SELECT * FROM agents ORDER BY importance_score DESC, name ASC').all() as Agent[];

  const reqAggStmt = db.prepare(`
    SELECT
      COUNT(*) as total_requests,
      SUM(CASE WHEN processing_status = 'Completed' THEN 1 ELSE 0 END) as successful_requests,
      SUM(CASE WHEN processing_status = 'Failed' THEN 1 ELSE 0 END) as failed_requests,
      SUM(CASE WHEN processing_status = 'Deferred' THEN 1 ELSE 0 END) as deferred_requests,
      SUM(CASE WHEN processing_status IN ('Queued', 'Pending') THEN 1 ELSE 0 END) as queued_requests,
      SUM(CASE WHEN timestamp >= ? THEN 1 ELSE 0 END) as window_requests,
      MAX(timestamp) as last_activity_at
    FROM api_requests
    WHERE agent_id = ?
  `);

  const usageAggStmt = db.prepare(`
    SELECT COALESCE(SUM(quota_units), 0) as consumed_quota
    FROM quota_usage_events
    WHERE agent_id = ?
  `);

  return agents.map((agent) => {
    const reqAgg = reqAggStmt.get(cutoff, agent.id) as {
      total_requests: number;
      successful_requests: number | null;
      failed_requests: number | null;
      deferred_requests: number | null;
      queued_requests: number | null;
      window_requests: number | null;
      last_activity_at: number | null;
    };
    const usageAgg = usageAggStmt.get(agent.id) as { consumed_quota: number };

    const windowReqs = reqAgg.window_requests ?? 0;

    return {
      ...agent,
      total_requests: reqAgg.total_requests ?? 0,
      successful_requests: reqAgg.successful_requests ?? 0,
      failed_requests: reqAgg.failed_requests ?? 0,
      deferred_requests: reqAgg.deferred_requests ?? 0,
      queued_requests: reqAgg.queued_requests ?? 0,
      consumed_quota: Number((usageAgg.consumed_quota ?? 0).toFixed(2)),
      average_request_rate: Number((windowReqs / windowMin).toFixed(3)),
      last_activity_at: reqAgg.last_activity_at ?? null,
    };
  });
}

export function recordIncomingRequest(
  db: DbClient,
  input: CreateRequestInput
): ApiRequest {
  const agent = db.prepare('SELECT * FROM agents WHERE id = ?').get(input.agentId) as Agent | undefined;
  if (!agent) {
    throw new Error(`Agent not found: ${input.agentId}`);
  }
  if (agent.status !== 'active') {
    throw new Error(`Agent "${agent.name}" is inactive and cannot submit requests.`);
  }

  const settings = getSettings(db);
  const quota = getQuotaConfig(db);
  const now = input.timestamp ?? Date.now();
  const urgency = Math.max(0, Math.min(100, input.urgencyScore));
  const quotaCost = Math.max(0.1, input.quotaCost);
  const priorityScore = calculatePriorityScore(
    urgency,
    agent.importance_score,
    settings.urgency_weight,
    settings.importance_weight
  );
  const assignedPriority = classifyPriority(priorityScore);

  const req: ApiRequest = {
    id: uuidv4(),
    agent_id: agent.id,
    agent_name: agent.name,
    timestamp: now,
    request_type: input.requestType,
    urgency_score: urgency,
    agent_importance: agent.importance_score,
    quota_cost: quotaCost,
    priority_score: priorityScore,
    assigned_priority: assignedPriority,
    processing_status: 'Queued',
    queued_at: now,
    started_at: null,
    completed_at: null,
    waiting_time_ms: null,
    processing_duration_ms: null,
    result: null,
    is_simulated: input.isSimulated === false ? 0 : 1,
  };

  const remaining = Math.max(0, quota.max_quota - quota.consumed_quota);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO api_requests (
        id, agent_id, timestamp, request_type, urgency_score, agent_importance,
        quota_cost, priority_score, assigned_priority, processing_status, queued_at, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      req.id,
      req.agent_id,
      req.timestamp,
      req.request_type,
      req.urgency_score,
      req.agent_importance,
      req.quota_cost,
      req.priority_score,
      req.assigned_priority,
      req.processing_status,
      req.queued_at,
      req.is_simulated
    );

    db.prepare(
      `INSERT INTO scheduling_history (
        id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp
      ) VALUES (?, ?, ?, 'Queued', ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      req.id,
      req.agent_id,
      req.priority_score,
      req.assigned_priority,
      remaining,
      `Enqueued ${req.request_type} (Urgency ${urgency}, Importance ${agent.importance_score}, Score ${priorityScore.toFixed(1)})`,
      now
    );
  });

  tx();
  return req;
}

export function queryRequests(
  db: DbClient,
  filters: {
    agentId?: string;
    status?: RequestStatus | 'ALL';
    priority?: PriorityLevel | 'ALL';
    timePeriodMinutes?: number;
    limit?: number;
  } = {}
): ApiRequest[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.agentId && filters.agentId !== 'ALL') {
    conditions.push('r.agent_id = ?');
    params.push(filters.agentId);
  }
  if (filters.status && filters.status !== 'ALL') {
    conditions.push('r.processing_status = ?');
    params.push(filters.status);
  }
  if (filters.priority && filters.priority !== 'ALL') {
    conditions.push('r.assigned_priority = ?');
    params.push(filters.priority);
  }
  if (filters.timePeriodMinutes && filters.timePeriodMinutes > 0) {
    conditions.push('r.timestamp >= ?');
    params.push(Date.now() - filters.timePeriodMinutes * 60_000);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(500, Math.max(1, filters.limit ?? 150));

  return db
    .prepare(
      `SELECT r.*, a.name as agent_name
       FROM api_requests r
       JOIN agents a ON a.id = r.agent_id
       ${where}
       ORDER BY r.timestamp DESC
       LIMIT ?`
    )
    .all(...params, limit) as ApiRequest[];
}

export function getOverviewDashboardData(db: DbClient) {
  const now = Date.now();
  const settings = getSettings(db);
  const quota = getQuotaConfig(db);
  const allRequests = db
    .prepare(
      `SELECT r.*, a.name as agent_name FROM api_requests r JOIN agents a ON a.id = r.agent_id ORDER BY r.timestamp ASC`
    )
    .all() as ApiRequest[];
  const usageEvents = db
    .prepare('SELECT * FROM quota_usage_events ORDER BY timestamp ASC')
    .all() as QuotaUsageEvent[];

  const agents = listAgentsWithStats(db, settings.observation_window_minutes);
  const stats = computeStatisticalSummary(
    allRequests,
    settings.observation_window_minutes,
    now,
    settings.forecasting_horizon_minutes
  );
  const forecast = computeQuotaForecast(
    quota,
    allRequests,
    usageEvents,
    settings.observation_window_minutes,
    settings.forecasting_horizon_minutes,
    now
  );

  const totalRequests = allRequests.length;
  const successfulRequests = allRequests.filter((r) => r.processing_status === 'Completed').length;
  const failedRequests = allRequests.filter((r) => r.processing_status === 'Failed').length;
  const deferredRequests = allRequests.filter((r) => r.processing_status === 'Deferred').length;
  const queuedRequests = allRequests.filter(
    (r) => r.processing_status === 'Queued' || r.processing_status === 'Pending'
  ).length;

  const alertLevel = determineAlertLevel(forecast.utilizationPct, settings);

  // Chart 1 & 2: Quota consumption over time & Request volume over time (from stats.buckets)
  let cumulative = Math.max(
    0,
    quota.consumed_quota - stats.buckets.reduce((s, b) => s + b.quotaUnits, 0)
  );
  const timeSeries = stats.buckets.map((b) => {
    cumulative += b.quotaUnits;
    return {
      time: b.bucketLabel,
      requests: b.count,
      quotaConsumed: Number(cumulative.toFixed(2)),
      quotaUnitsInBucket: Number(b.quotaUnits.toFixed(2)),
    };
  });

  // Chart 3: Agent-wise API consumption
  const agentConsumption = agents.map((a) => ({
    name: a.name,
    consumedQuota: a.consumed_quota,
    totalRequests: a.total_requests,
    importance: a.importance_score,
  }));

  // Chart 4: Successful vs Failed (plus Deferred/Queued)
  const outcomeDistribution = [
    { name: 'Completed', value: successfulRequests, color: '#22c55e' },
    { name: 'Queued', value: queuedRequests, color: '#3b82f6' },
    { name: 'Deferred', value: deferredRequests, color: '#f59e0b' },
    { name: 'Failed', value: failedRequests, color: '#ef4444' },
  ];

  // Chart 5: Priority distribution
  const priorityDistribution = [
    {
      name: 'High',
      value: allRequests.filter((r) => r.assigned_priority === 'High').length,
      color: '#ef4444',
    },
    {
      name: 'Medium',
      value: allRequests.filter((r) => r.assigned_priority === 'Medium').length,
      color: '#f59e0b',
    },
    {
      name: 'Low',
      value: allRequests.filter((r) => r.assigned_priority === 'Low').length,
      color: '#3b82f6',
    },
  ];

  // Recent activity feed
  const recentActivity = [...allRequests]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 18);

  return {
    kpis: {
      totalQuota: quota.max_quota,
      consumedQuota: Number(quota.consumed_quota.toFixed(2)),
      remainingQuota: Number(forecast.remainingQuota.toFixed(2)),
      utilizationPct: Number(forecast.utilizationPct.toFixed(2)),
      totalRequests,
      successfulRequests,
      failedRequests,
      deferredRequests,
      queuedRequests,
      averageRequestRatePerMin: Number(stats.meanRequestRatePerMin.toFixed(3)),
      predictedExhaustionMinutes:
        forecast.estimatedExhaustionMinutesByBurnRate ??
        forecast.estimatedExhaustionMinutesByRateModel,
      predictedExhaustionTimestamp: forecast.predictedExhaustionTimestamp,
      alertLevel,
    },
    charts: {
      timeSeries,
      agentConsumption,
      outcomeDistribution,
      priorityDistribution,
      projectionSeries: forecast.projectionSeries,
    },
    recentActivity,
  };
}

export function getSchedulingAnalytics(db: DbClient) {
  const quota = getQuotaConfig(db);
  const allRequests = db
    .prepare(
      `SELECT r.*, a.name as agent_name FROM api_requests r JOIN agents a ON a.id = r.agent_id ORDER BY r.timestamp ASC`
    )
    .all() as ApiRequest[];

  const completed = allRequests.filter((r) => r.processing_status === 'Completed');
  const failed = allRequests.filter((r) => r.processing_status === 'Failed');
  const deferred = allRequests.filter((r) => r.processing_status === 'Deferred');
  const queued = allRequests.filter(
    (r) => r.processing_status === 'Queued' || r.processing_status === 'Pending'
  );

  const waitTimes = completed
    .map((r) => r.waiting_time_ms)
    .filter((v): v is number => v !== null && v >= 0);
  const procTimes = completed
    .map((r) => r.processing_duration_ms)
    .filter((v): v is number => v !== null && v >= 0);

  const avgWaitingTimeMs =
    waitTimes.length > 0 ? waitTimes.reduce((a, b) => a + b, 0) / waitTimes.length : 0;
  const avgProcessingTimeMs =
    procTimes.length > 0 ? procTimes.reduce((a, b) => a + b, 0) / procTimes.length : 0;

  const totalProcessedOrDeferred = completed.length + failed.length + deferred.length;
  const successRatePct =
    totalProcessedOrDeferred > 0 ? (completed.length / totalProcessedOrDeferred) * 100 : 100;

  const quotaUtilizationEfficiencyPct =
    quota.max_quota > 0 ? Math.min(100, (quota.consumed_quota / quota.max_quota) * 100) : 0;

  const priorityBreakdown = (['High', 'Medium', 'Low'] as PriorityLevel[]).map((tier) => {
    const tierReqs = allRequests.filter((r) => r.assigned_priority === tier);
    return {
      priority: tier,
      total: tierReqs.length,
      completed: tierReqs.filter((r) => r.processing_status === 'Completed').length,
      deferred: tierReqs.filter((r) => r.processing_status === 'Deferred').length,
      queued: tierReqs.filter((r) => r.processing_status === 'Queued').length,
      failed: tierReqs.filter((r) => r.processing_status === 'Failed').length,
    };
  });

  return {
    totalScheduled: allRequests.length,
    successfulRequests: completed.length,
    failedRequests: failed.length,
    deferredRequests: deferred.length,
    queuedRequests: queued.length,
    avgWaitingTimeMs: Number(avgWaitingTimeMs.toFixed(1)),
    avgProcessingTimeMs: Number(avgProcessingTimeMs.toFixed(1)),
    successRatePct: Number(successRatePct.toFixed(2)),
    quotaUtilizationEfficiencyPct: Number(quotaUtilizationEfficiencyPct.toFixed(2)),
    priorityBreakdown,
  };
}
