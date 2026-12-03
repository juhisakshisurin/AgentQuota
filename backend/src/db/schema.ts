import type { DbClient } from './database';

export function runMigrations(db: DbClient): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      importance_score REAL NOT NULL CHECK(importance_score >= 0 AND importance_score <= 100),
      status TEXT NOT NULL CHECK(status IN ('active', 'inactive')) DEFAULT 'active',
      default_request_rate REAL NOT NULL DEFAULT 2.0 CHECK(default_request_rate >= 0),
      default_urgency REAL NOT NULL DEFAULT 50 CHECK(default_urgency >= 0 AND default_urgency <= 100),
      default_quota_cost REAL NOT NULL DEFAULT 5 CHECK(default_quota_cost > 0),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quota_configurations (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      max_quota REAL NOT NULL CHECK(max_quota > 0),
      consumed_quota REAL NOT NULL DEFAULT 0 CHECK(consumed_quota >= 0),
      reset_period_minutes INTEGER NOT NULL DEFAULT 60 CHECK(reset_period_minutes > 0),
      last_reset_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_requests (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      timestamp INTEGER NOT NULL,
      request_type TEXT NOT NULL,
      urgency_score REAL NOT NULL CHECK(urgency_score >= 0 AND urgency_score <= 100),
      agent_importance REAL NOT NULL CHECK(agent_importance >= 0 AND agent_importance <= 100),
      quota_cost REAL NOT NULL CHECK(quota_cost > 0),
      priority_score REAL NOT NULL,
      assigned_priority TEXT NOT NULL CHECK(assigned_priority IN ('High', 'Medium', 'Low')),
      processing_status TEXT NOT NULL CHECK(processing_status IN ('Pending', 'Queued', 'Processing', 'Completed', 'Failed', 'Deferred')),
      queued_at INTEGER NOT NULL,
      started_at INTEGER,
      completed_at INTEGER,
      waiting_time_ms INTEGER,
      processing_duration_ms INTEGER,
      result TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS quota_usage_events (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE REFERENCES api_requests(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      quota_units REAL NOT NULL CHECK(quota_units > 0),
      remaining_after REAL NOT NULL CHECK(remaining_after >= 0),
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduling_history (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL REFERENCES api_requests(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK(action IN ('Queued', 'Dispatched', 'Completed', 'Deferred', 'Failed', 'Resumed')),
      priority_score REAL NOT NULL,
      assigned_priority TEXT NOT NULL,
      quota_remaining REAL NOT NULL,
      reason TEXT NOT NULL,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      level TEXT NOT NULL CHECK(level IN ('Normal', 'Warning', 'Critical', 'Near Exhaustion')),
      utilization_pct REAL NOT NULL,
      message TEXT NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      warning_threshold_pct REAL NOT NULL DEFAULT 70 CHECK(warning_threshold_pct > 0 AND warning_threshold_pct < 100),
      critical_threshold_pct REAL NOT NULL DEFAULT 85 CHECK(critical_threshold_pct > 0 AND critical_threshold_pct < 100),
      near_exhaustion_threshold_pct REAL NOT NULL DEFAULT 95 CHECK(near_exhaustion_threshold_pct > 0 AND near_exhaustion_threshold_pct <= 100),
      observation_window_minutes INTEGER NOT NULL DEFAULT 30 CHECK(observation_window_minutes > 0),
      forecasting_horizon_minutes INTEGER NOT NULL DEFAULT 30 CHECK(forecasting_horizon_minutes > 0),
      scheduler_mode TEXT NOT NULL CHECK(scheduler_mode IN ('automatic', 'manual')) DEFAULT 'automatic',
      urgency_weight REAL NOT NULL DEFAULT 0.6 CHECK(urgency_weight >= 0 AND urgency_weight <= 1),
      importance_weight REAL NOT NULL DEFAULT 0.4 CHECK(importance_weight >= 0 AND importance_weight <= 1),
      processing_speed_ms INTEGER NOT NULL DEFAULT 350 CHECK(processing_speed_ms >= 50),
      simulation_speed REAL NOT NULL DEFAULT 1.0 CHECK(simulation_speed > 0),
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runtime_state (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      session_id TEXT NOT NULL DEFAULT '',
      state_version INTEGER NOT NULL DEFAULT 0,
      simulation_state TEXT NOT NULL CHECK(simulation_state IN ('stopped', 'running', 'paused')) DEFAULT 'stopped',
      generated_count INTEGER NOT NULL DEFAULT 0,
      scheduler_running INTEGER NOT NULL DEFAULT 1,
      scheduler_paused INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_requests_agent_id ON api_requests(agent_id);
    CREATE INDEX IF NOT EXISTS idx_requests_timestamp ON api_requests(timestamp);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON api_requests(processing_status);
    CREATE INDEX IF NOT EXISTS idx_requests_priority_score ON api_requests(priority_score DESC, queued_at ASC);
    CREATE INDEX IF NOT EXISTS idx_usage_events_timestamp ON quota_usage_events(timestamp);
    CREATE INDEX IF NOT EXISTS idx_usage_events_agent_id ON quota_usage_events(agent_id);
    CREATE INDEX IF NOT EXISTS idx_scheduling_history_timestamp ON scheduling_history(timestamp);
    CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at DESC);
  `);
}
