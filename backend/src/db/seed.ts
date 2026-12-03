import type { DbClient } from './database';
import { v4 as uuidv4 } from 'uuid';
import { calculatePriorityScore, classifyPriority } from '../scheduler/priority';

export interface SeedAgentSpec {
  id: string;
  name: string;
  description: string;
  importance_score: number;
  default_request_rate: number;
  default_urgency: number;
  default_quota_cost: number;
  request_types: string[];
}

export const DEFAULT_SEED_AGENTS: SeedAgentSpec[] = [
  {
    id: 'agent-triage',
    name: 'Clinical Triage Agent',
    description: 'Real-time emergency inference and patient prioritization pipeline',
    importance_score: 95,
    default_request_rate: 4.5,
    default_urgency: 88,
    default_quota_cost: 6,
    request_types: ['triage.infer', 'symptom.classify', 'alert.dispatch'],
  },
  {
    id: 'agent-fraud',
    name: 'Fraud Sentinel Agent',
    description: 'High-priority transaction anomaly detection and risk scoring',
    importance_score: 85,
    default_request_rate: 3.8,
    default_urgency: 80,
    default_quota_cost: 5,
    request_types: ['risk.score', 'tx.verify', 'pattern.scan'],
  },
  {
    id: 'agent-support',
    name: 'Customer Copilot Agent',
    description: 'Interactive chat assistant handling live user queries',
    importance_score: 65,
    default_request_rate: 5.2,
    default_urgency: 58,
    default_quota_cost: 4,
    request_types: ['chat.reply', 'kb.search', 'ticket.summarize'],
  },
  {
    id: 'agent-analytics',
    name: 'BI Forecasting Agent',
    description: 'Periodic KPI aggregation and trend synthesis',
    importance_score: 45,
    default_request_rate: 2.4,
    default_urgency: 38,
    default_quota_cost: 8,
    request_types: ['report.generate', 'sql.synthesize', 'trend.analyze'],
  },
  {
    id: 'agent-archiver',
    name: 'Batch Indexer Agent',
    description: 'Background document embedding and cold-storage indexing',
    importance_score: 25,
    default_request_rate: 3.0,
    default_urgency: 20,
    default_quota_cost: 10,
    request_types: ['doc.embed', 'archive.sync', 'index.rebuild'],
  },
];

export function seedDatabase(db: DbClient, forceReset: boolean = false): void {
  const existingAgents = db.prepare('SELECT COUNT(*) as cnt FROM agents').get() as { cnt: number };
  if (!forceReset && existingAgents.cnt > 0) {
    return;
  }

  const now = Date.now();
  const maxQuota = 1000;

  const tx = db.transaction(() => {
    if (forceReset) {
      db.exec(`
        DELETE FROM scheduling_history;
        DELETE FROM quota_usage_events;
        DELETE FROM api_requests;
        DELETE FROM alerts;
        DELETE FROM agents;
        DELETE FROM quota_configurations;
        DELETE FROM system_settings;
      `);
    }

    db.prepare(
      `INSERT OR REPLACE INTO system_settings (
        id, warning_threshold_pct, critical_threshold_pct, near_exhaustion_threshold_pct,
        observation_window_minutes, forecasting_horizon_minutes, scheduler_mode,
        urgency_weight, importance_weight, processing_speed_ms, simulation_speed, updated_at
      ) VALUES (1, 70, 85, 95, 30, 30, 'automatic', 0.6, 0.4, 350, 1.0, ?)`
    ).run(now);

    db.prepare(
      `INSERT OR REPLACE INTO quota_configurations (
        id, max_quota, consumed_quota, reset_period_minutes, last_reset_at, updated_at
      ) VALUES (1, ?, 0, 60, ?, ?)`
    ).run(maxQuota, now - 30 * 60_000, now);

    const insertAgent = db.prepare(
      `INSERT INTO agents (
        id, name, description, importance_score, status,
        default_request_rate, default_urgency, default_quota_cost, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    );

    for (const spec of DEFAULT_SEED_AGENTS) {
      insertAgent.run(
        spec.id,
        spec.name,
        spec.description,
        spec.importance_score,
        spec.default_request_rate,
        spec.default_urgency,
        spec.default_quota_cost,
        now - 35 * 60_000,
        now
      );
    }

    // Generate 65 realistic historical requests spread over the last 25 minutes
    // so statistical variance, Poisson, Exponential, and burn rate are immediately meaningful
    // and quota utilization starts around ~38% (leaving room for live demo & threshold crossing)
    const insertReq = db.prepare(
      `INSERT INTO api_requests (
        id, agent_id, timestamp, request_type, urgency_score, agent_importance,
        quota_cost, priority_score, assigned_priority, processing_status,
        queued_at, started_at, completed_at, waiting_time_ms, processing_duration_ms, result, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const insertUsage = db.prepare(
      `INSERT INTO quota_usage_events (
        id, request_id, agent_id, quota_units, remaining_after, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );

    const insertHistory = db.prepare(
      `INSERT INTO scheduling_history (
        id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let consumed = 0;
    const totalHistorical = 65;

    for (let i = 0; i < totalHistorical; i++) {
      // Deterministic pseudo-random spread for reproducible demo seeding
      const spec = DEFAULT_SEED_AGENTS[i % DEFAULT_SEED_AGENTS.length];
      const minutesAgo = 25 - (i / totalHistorical) * 24.5;
      const jitterMs = ((i * 7919) % 19000) - 9500;
      const ts = Math.round(now - minutesAgo * 60_000 + jitterMs);

      const urgencyOffset = ((i * 17) % 21) - 10;
      const urgency = Math.max(5, Math.min(99, spec.default_urgency + urgencyOffset));
      const cost = spec.default_quota_cost;
      const pScore = calculatePriorityScore(urgency, spec.importance_score, 0.6, 0.4);
      const pLevel = classifyPriority(pScore);
      const reqType = spec.request_types[i % spec.request_types.length];
      const reqId = uuidv4();

      // Keep last 4 requests in Queued state so queue has live items on startup
      const isQueued = i >= totalHistorical - 4;
      const status = isQueued ? 'Queued' : 'Completed';
      const waitMs = isQueued ? null : 45 + ((i * 23) % 180);
      const procMs = isQueued ? null : 65 + Math.round(cost * 7);
      const startedAt = isQueued ? null : ts + (waitMs ?? 0);
      const completedAt = isQueued ? null : (startedAt ?? ts) + (procMs ?? 0);

      insertReq.run(
        reqId,
        spec.id,
        ts,
        reqType,
        urgency,
        spec.importance_score,
        cost,
        pScore,
        pLevel,
        status,
        ts,
        startedAt,
        completedAt,
        waitMs,
        procMs,
        isQueued ? null : `200 OK (allocated ${cost} quota units via ${pLevel} priority)`
      );

      if (!isQueued) {
        consumed += cost;
        const rem = Math.max(0, maxQuota - consumed);
        insertUsage.run(uuidv4(), reqId, spec.id, cost, rem, completedAt ?? ts);
        insertHistory.run(
          uuidv4(),
          reqId,
          spec.id,
          'Completed',
          pScore,
          pLevel,
          rem,
          `Dispatched & completed (${pLevel} score ${pScore.toFixed(1)}, cost ${cost})`,
          completedAt ?? ts
        );
      } else {
        const rem = Math.max(0, maxQuota - consumed);
        insertHistory.run(
          uuidv4(),
          reqId,
          spec.id,
          'Queued',
          pScore,
          pLevel,
          rem,
          `Enqueued ${reqType} (${pLevel} score ${pScore.toFixed(1)})`,
          ts
        );
      }
    }

    db.prepare('UPDATE quota_configurations SET consumed_quota = ?, updated_at = ? WHERE id = 1').run(
      consumed,
      now
    );

    const existingRuntime = db
      .prepare('SELECT session_id, state_version FROM runtime_state WHERE id = 1')
      .get() as { session_id: string; state_version: number } | undefined;

    db.prepare(
      `INSERT OR REPLACE INTO runtime_state (
        id, session_id, state_version, simulation_state, generated_count,
        scheduler_running, scheduler_paused, updated_at
      ) VALUES (1, ?, ?, 'stopped', 0, 1, 0, ?)`
    ).run(
      existingRuntime?.session_id ?? '',
      forceReset ? (existingRuntime?.state_version ?? 0) + 1 : existingRuntime?.state_version ?? 0,
      now
    );
  });

  tx();
}
