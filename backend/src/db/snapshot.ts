import type { DbClient } from './database';

export type PersistedSimulationState = 'stopped' | 'running' | 'paused';

export interface RuntimeStateRecord {
  id: number;
  session_id: string;
  state_version: number;
  simulation_state: PersistedSimulationState;
  generated_count: number;
  scheduler_running: number;
  scheduler_paused: number;
  updated_at: number;
}

export interface DbSnapshot {
  sessionId: string;
  version: number;
  agents: Record<string, unknown>[];
  quota_configurations: Record<string, unknown>[];
  system_settings: Record<string, unknown>[];
  api_requests: Record<string, unknown>[];
  quota_usage_events: Record<string, unknown>[];
  scheduling_history: Record<string, unknown>[];
  alerts: Record<string, unknown>[];
  runtime_state: RuntimeStateRecord[];
}

export function getRuntimeState(db: DbClient): RuntimeStateRecord {
  const existing = db
    .prepare('SELECT * FROM runtime_state WHERE id = 1')
    .get() as RuntimeStateRecord | undefined;
  if (existing) {
    return existing;
  }

  const now = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO runtime_state (
      id, session_id, state_version, simulation_state, generated_count,
      scheduler_running, scheduler_paused, updated_at
    ) VALUES (1, '', 0, 'stopped', 0, 1, 0, ?)`
  ).run(now);

  return db.prepare('SELECT * FROM runtime_state WHERE id = 1').get() as RuntimeStateRecord;
}

export function updateRuntimeState(
  db: DbClient,
  patch: Partial<{
    session_id: string;
    state_version: number;
    simulation_state: PersistedSimulationState;
    generated_count: number;
    scheduler_running: number;
    scheduler_paused: number;
  }>
): RuntimeStateRecord {
  const current = getRuntimeState(db);
  const next: RuntimeStateRecord = {
    id: 1,
    session_id: patch.session_id ?? current.session_id,
    state_version: patch.state_version ?? current.state_version,
    simulation_state: patch.simulation_state ?? current.simulation_state,
    generated_count: patch.generated_count ?? current.generated_count,
    scheduler_running: patch.scheduler_running ?? current.scheduler_running,
    scheduler_paused: patch.scheduler_paused ?? current.scheduler_paused,
    updated_at: Date.now(),
  };

  db.prepare(
    `UPDATE runtime_state
     SET session_id = ?,
         state_version = ?,
         simulation_state = ?,
         generated_count = ?,
         scheduler_running = ?,
         scheduler_paused = ?,
         updated_at = ?
     WHERE id = 1`
  ).run(
    next.session_id,
    next.state_version,
    next.simulation_state,
    next.generated_count,
    next.scheduler_running,
    next.scheduler_paused,
    next.updated_at
  );

  return next;
}

export function bumpStateVersion(db: DbClient, sessionId?: string): RuntimeStateRecord {
  const current = getRuntimeState(db);
  return updateRuntimeState(db, {
    session_id: sessionId && sessionId.length > 0 ? sessionId : current.session_id,
    state_version: current.state_version + 1,
  });
}

export function exportDbSnapshot(db: DbClient): DbSnapshot {
  const runtime = getRuntimeState(db);
  return {
    sessionId: runtime.session_id,
    version: runtime.state_version,
    agents: db.prepare('SELECT * FROM agents').all() as Record<string, unknown>[],
    quota_configurations: db
      .prepare('SELECT * FROM quota_configurations')
      .all() as Record<string, unknown>[],
    system_settings: db
      .prepare('SELECT * FROM system_settings')
      .all() as Record<string, unknown>[],
    api_requests: db.prepare('SELECT * FROM api_requests').all() as Record<string, unknown>[],
    quota_usage_events: db
      .prepare('SELECT * FROM quota_usage_events')
      .all() as Record<string, unknown>[],
    scheduling_history: db
      .prepare('SELECT * FROM scheduling_history')
      .all() as Record<string, unknown>[],
    alerts: db.prepare('SELECT * FROM alerts').all() as Record<string, unknown>[],
    runtime_state: [runtime],
  };
}

export function isValidDbSnapshot(value: unknown): value is DbSnapshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.sessionId === 'string' &&
    typeof s.version === 'number' &&
    Number.isFinite(s.version) &&
    Array.isArray(s.agents) &&
    Array.isArray(s.quota_configurations) &&
    Array.isArray(s.system_settings) &&
    Array.isArray(s.api_requests) &&
    Array.isArray(s.quota_usage_events) &&
    Array.isArray(s.scheduling_history) &&
    Array.isArray(s.alerts) &&
    Array.isArray(s.runtime_state)
  );
}

export function importDbSnapshot(db: DbClient, snapshot: DbSnapshot): void {
  const tx = db.transaction(() => {
    // Clear in foreign-key-safe child-to-parent order
    db.exec(`
      DELETE FROM scheduling_history;
      DELETE FROM quota_usage_events;
      DELETE FROM api_requests;
      DELETE FROM alerts;
      DELETE FROM agents;
      DELETE FROM quota_configurations;
      DELETE FROM system_settings;
      DELETE FROM runtime_state;
    `);

    const insertSettings = db.prepare(
      `INSERT INTO system_settings (
        id, warning_threshold_pct, critical_threshold_pct, near_exhaustion_threshold_pct,
        observation_window_minutes, forecasting_horizon_minutes, scheduler_mode,
        urgency_weight, importance_weight, processing_speed_ms, simulation_speed, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.system_settings) {
      insertSettings.run(
        row.id ?? 1,
        row.warning_threshold_pct,
        row.critical_threshold_pct,
        row.near_exhaustion_threshold_pct,
        row.observation_window_minutes,
        row.forecasting_horizon_minutes,
        row.scheduler_mode,
        row.urgency_weight,
        row.importance_weight,
        row.processing_speed_ms,
        row.simulation_speed,
        row.updated_at
      );
    }

    const insertQuota = db.prepare(
      `INSERT INTO quota_configurations (
        id, max_quota, consumed_quota, reset_period_minutes, last_reset_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.quota_configurations) {
      insertQuota.run(
        row.id ?? 1,
        row.max_quota,
        row.consumed_quota,
        row.reset_period_minutes,
        row.last_reset_at,
        row.updated_at
      );
    }

    const insertAgent = db.prepare(
      `INSERT INTO agents (
        id, name, description, importance_score, status,
        default_request_rate, default_urgency, default_quota_cost, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.agents) {
      insertAgent.run(
        row.id,
        row.name,
        row.description,
        row.importance_score,
        row.status,
        row.default_request_rate,
        row.default_urgency,
        row.default_quota_cost,
        row.created_at,
        row.updated_at
      );
    }

    const insertReq = db.prepare(
      `INSERT INTO api_requests (
        id, agent_id, timestamp, request_type, urgency_score, agent_importance,
        quota_cost, priority_score, assigned_priority, processing_status,
        queued_at, started_at, completed_at, waiting_time_ms, processing_duration_ms, result, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.api_requests) {
      insertReq.run(
        row.id,
        row.agent_id,
        row.timestamp,
        row.request_type,
        row.urgency_score,
        row.agent_importance,
        row.quota_cost,
        row.priority_score,
        row.assigned_priority,
        row.processing_status,
        row.queued_at,
        row.started_at ?? null,
        row.completed_at ?? null,
        row.waiting_time_ms ?? null,
        row.processing_duration_ms ?? null,
        row.result ?? null,
        row.is_simulated ?? 1
      );
    }

    const insertUsage = db.prepare(
      `INSERT INTO quota_usage_events (
        id, request_id, agent_id, quota_units, remaining_after, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.quota_usage_events) {
      insertUsage.run(
        row.id,
        row.request_id,
        row.agent_id,
        row.quota_units,
        row.remaining_after,
        row.timestamp
      );
    }

    const insertHistory = db.prepare(
      `INSERT INTO scheduling_history (
        id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.scheduling_history) {
      insertHistory.run(
        row.id,
        row.request_id,
        row.agent_id,
        row.action,
        row.priority_score,
        row.assigned_priority,
        row.quota_remaining,
        row.reason,
        row.timestamp
      );
    }

    const insertAlert = db.prepare(
      `INSERT INTO alerts (
        id, level, utilization_pct, message, acknowledged, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const row of snapshot.alerts) {
      insertAlert.run(
        row.id,
        row.level,
        row.utilization_pct,
        row.message,
        row.acknowledged ?? 0,
        row.created_at
      );
    }

    const insertRuntime = db.prepare(
      `INSERT INTO runtime_state (
        id, session_id, state_version, simulation_state, generated_count,
        scheduler_running, scheduler_paused, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`
    );
    const rt = snapshot.runtime_state[0];
    insertRuntime.run(
      rt?.session_id ?? snapshot.sessionId,
      rt?.state_version ?? snapshot.version,
      rt?.simulation_state ?? 'stopped',
      rt?.generated_count ?? 0,
      rt?.scheduler_running ?? 1,
      rt?.scheduler_paused ?? 0,
      rt?.updated_at ?? Date.now()
    );
  });

  tx.immediate();
}
