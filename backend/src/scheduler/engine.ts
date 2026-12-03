import type { DbClient } from '../db/database';
import { getRuntimeState, updateRuntimeState } from '../db/snapshot';
import { v4 as uuidv4 } from 'uuid';
import { ApiRequest, QuotaConfiguration, SystemSettings } from '../types';
import { compareRequestsForScheduling } from './priority';
import { evaluateQuotaAlerts } from '../services/alertService';

export interface ProcessResult {
  processed: boolean;
  action: 'Completed' | 'Deferred' | 'Failed' | 'NoOp';
  requestId?: string;
  reason: string;
  remainingQuota: number;
}

export class SchedulerEngine {
  private isRunning: boolean = true;
  private isPaused: boolean = false;
  private timer: NodeJS.Timeout | null = null;
  private onStateChange?: () => void;
  private disableTimers: boolean = false;

  constructor(
    private db: DbClient,
    onStateChange?: () => void,
    options: { disableTimers?: boolean } = {}
  ) {
    this.onStateChange = onStateChange;
    this.disableTimers = Boolean(options.disableTimers || process.env.VERCEL);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public reloadFromDb(): void {
    this.clearTimer();
    const runtime = getRuntimeState(this.db);
    this.isRunning = runtime.scheduler_running === 1;
    this.isPaused = runtime.scheduler_paused === 1;
    if (this.isRunning && !this.isPaused && !this.disableTimers && !process.env.VERCEL) {
      this.scheduleNextTick();
    }
  }

  public getStatus() {
    const settings = this.getSettings();
    return {
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      mode: settings.scheduler_mode,
      processingSpeedMs: settings.processing_speed_ms,
    };
  }

  public start(): void {
    this.isRunning = true;
    this.isPaused = false;
    updateRuntimeState(this.db, { scheduler_running: 1, scheduler_paused: 0 });
    this.scheduleNextTick();
    this.onStateChange?.();
  }

  public pause(): void {
    this.isPaused = true;
    this.clearTimer();
    updateRuntimeState(this.db, { scheduler_paused: 1 });
    this.onStateChange?.();
  }

  public resume(): void {
    this.isRunning = true;
    this.isPaused = false;
    updateRuntimeState(this.db, { scheduler_running: 1, scheduler_paused: 0 });
    this.resumeDeferredIfQuotaAvailable();
    this.scheduleNextTick();
    this.onStateChange?.();
  }

  public stop(): void {
    this.isRunning = false;
    this.isPaused = false;
    this.clearTimer();
    updateRuntimeState(this.db, { scheduler_running: 0, scheduler_paused: 0 });
  }

  public drainAutomaticQueue(maxSteps: number = 5): number {
    if (!this.isRunning || this.isPaused) return 0;
    const settings = this.getSettings();
    if (settings.scheduler_mode !== 'automatic') return 0;

    let processed = 0;
    for (let i = 0; i < maxSteps; i++) {
      const result = this.processNextRequest();
      if (!result.processed) break;
      processed += 1;
    }
    return processed;
  }

  public scheduleNextTick(): void {
    this.clearTimer();
    if (!this.isRunning || this.isPaused) return;
    if (this.disableTimers || process.env.VERCEL) return;
    const settings = this.getSettings();
    if (settings.scheduler_mode !== 'automatic') return;

    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.isRunning || this.isPaused) return;
      this.processNextRequest();
      if (this.isRunning && !this.isPaused) {
        this.scheduleNextTick();
      }
    }, settings.processing_speed_ms);
  }

  private getSettings(): SystemSettings {
    return this.db
      .prepare('SELECT * FROM system_settings WHERE id = 1')
      .get() as SystemSettings;
  }

  /**
   * Moves Deferred requests back to Queued when sufficient quota becomes available
   * (e.g., after a quota reset or max_quota increase).
   */
  public resumeDeferredIfQuotaAvailable(): number {
    const now = Date.now();
    const tx = this.db.transaction(() => {
      const quota = this.db
        .prepare('SELECT * FROM quota_configurations WHERE id = 1')
        .get() as QuotaConfiguration;
      const remaining = Math.max(0, quota.max_quota - quota.consumed_quota);
      if (remaining <= 0) return 0;

      const deferred = this.db
        .prepare(
          `SELECT * FROM api_requests WHERE processing_status = 'Deferred' AND quota_cost <= ?`
        )
        .all(remaining) as ApiRequest[];

      for (const req of deferred) {
        this.db
          .prepare(`UPDATE api_requests SET processing_status = 'Queued' WHERE id = ?`)
          .run(req.id);
        this.db
          .prepare(
            `INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
             VALUES (?, ?, ?, 'Resumed', ?, ?, ?, ?, ?)`
          )
          .run(
            uuidv4(),
            req.id,
            req.agent_id,
            req.priority_score,
            req.assigned_priority,
            remaining,
            `Quota became available (${remaining.toFixed(2)} remaining); deferred request re-queued.`,
            now
          );
      }
      return deferred.length;
    });

    const resumedCount = tx();
    if (resumedCount > 0) {
      this.onStateChange?.();
    }
    return resumedCount;
  }

  /**
   * Atomically selects the highest-priority queued request (with FIFO tie-breaking),
   * checks remaining quota, and either allocates quota + completes it, or defers it.
   * Uses a single SQLite IMMEDIATE transaction to prevent race conditions and duplicate deductions.
   */
  public processNextRequest(specificRequestId?: string): ProcessResult {
    const tx = this.db.transaction((): ProcessResult => {
      const now = Date.now();
      const quota = this.db
        .prepare('SELECT * FROM quota_configurations WHERE id = 1')
        .get() as QuotaConfiguration;

      const remaining = Math.max(0, quota.max_quota - quota.consumed_quota);

      let candidates: ApiRequest[];
      if (specificRequestId) {
        const req = this.db
          .prepare(
            `SELECT * FROM api_requests WHERE id = ? AND processing_status IN ('Queued', 'Pending', 'Deferred')`
          )
          .get(specificRequestId) as ApiRequest | undefined;
        candidates = req ? [req] : [];
      } else {
        candidates = this.db
          .prepare(
            `SELECT * FROM api_requests WHERE processing_status IN ('Queued', 'Pending')`
          )
          .all() as ApiRequest[];
      }

      if (candidates.length === 0) {
        return {
          processed: false,
          action: 'NoOp',
          reason: 'No queued requests available.',
          remainingQuota: remaining,
        };
      }

      candidates.sort(compareRequestsForScheduling);
      const target = candidates[0];

      // Prevent duplicate quota deduction if this request already has a usage event
      const existingUsage = this.db
        .prepare('SELECT id FROM quota_usage_events WHERE request_id = ?')
        .get(target.id);
      if (existingUsage) {
        this.db
          .prepare(
            `UPDATE api_requests SET processing_status = 'Completed', result = COALESCE(result, 'Already processed (duplicate deduction prevented)') WHERE id = ?`
          )
          .run(target.id);
        return {
          processed: false,
          action: 'NoOp',
          requestId: target.id,
          reason: 'Duplicate quota deduction prevented: request already consumed quota.',
          remainingQuota: remaining,
        };
      }

      // Check quota availability
      if (remaining < target.quota_cost) {
        this.db
          .prepare(
            `UPDATE api_requests SET processing_status = 'Deferred', result = ? WHERE id = ?`
          )
          .run(
            `Deferred: requires ${target.quota_cost} units, only ${remaining.toFixed(2)} available`,
            target.id
          );

        this.db
          .prepare(
            `INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
             VALUES (?, ?, ?, 'Deferred', ?, ?, ?, ?, ?)`
          )
          .run(
            uuidv4(),
            target.id,
            target.agent_id,
            target.priority_score,
            target.assigned_priority,
            remaining,
            `Insufficient quota (needed ${target.quota_cost}, available ${remaining.toFixed(2)})`,
            now
          );

        return {
          processed: true,
          action: 'Deferred',
          requestId: target.id,
          reason: `Insufficient quota: needed ${target.quota_cost}, available ${remaining.toFixed(2)}`,
          remainingQuota: remaining,
        };
      }

      // Allocate quota atomically
      const newConsumed = quota.consumed_quota + target.quota_cost;
      const newRemaining = Math.max(0, quota.max_quota - newConsumed);

      this.db
        .prepare(
          `UPDATE quota_configurations SET consumed_quota = ?, updated_at = ? WHERE id = 1`
        )
        .run(newConsumed, now);

      this.db
        .prepare(
          `INSERT INTO quota_usage_events (id, request_id, agent_id, quota_units, remaining_after, timestamp)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(uuidv4(), target.id, target.agent_id, target.quota_cost, newRemaining, now);

      const waitingTimeMs = Math.max(0, now - target.queued_at);
      const processingDurationMs = Math.max(
        40,
        Math.round(80 + (target.quota_cost / 10) * 60)
      );
      const completedAt = now + processingDurationMs;

      this.db
        .prepare(
          `UPDATE api_requests
           SET processing_status = 'Completed',
               started_at = ?,
               completed_at = ?,
               waiting_time_ms = ?,
               processing_duration_ms = ?,
               result = ?
           WHERE id = ?`
        )
        .run(
          now,
          completedAt,
          waitingTimeMs,
          processingDurationMs,
          `200 OK (allocated ${target.quota_cost} quota units via ${target.assigned_priority} priority)`,
          target.id
        );

      this.db
        .prepare(
          `INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
           VALUES (?, ?, ?, 'Completed', ?, ?, ?, ?, ?)`
        )
        .run(
          uuidv4(),
          target.id,
          target.agent_id,
          target.priority_score,
          target.assigned_priority,
          newRemaining,
          `Dispatched & completed (${target.assigned_priority} score ${target.priority_score.toFixed(1)}, cost ${target.quota_cost})`,
          now
        );

      // Evaluate threshold alerts
      evaluateQuotaAlerts(this.db, quota.max_quota, newConsumed, now);

      return {
        processed: true,
        action: 'Completed',
        requestId: target.id,
        reason: `Completed request ${target.id.slice(0, 8)} (${target.assigned_priority}, score ${target.priority_score.toFixed(1)})`,
        remainingQuota: newRemaining,
      };
    });

    const result = tx.immediate();
    if (result.processed) {
      this.onStateChange?.();
    }
    return result;
  }
}
