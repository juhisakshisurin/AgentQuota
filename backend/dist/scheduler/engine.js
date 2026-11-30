"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SchedulerEngine = void 0;
const uuid_1 = require("uuid");
const priority_1 = require("./priority");
const alertService_1 = require("../services/alertService");
class SchedulerEngine {
    db;
    isRunning = true;
    isPaused = false;
    timer = null;
    onStateChange;
    constructor(db, onStateChange) {
        this.db = db;
        this.onStateChange = onStateChange;
    }
    getStatus() {
        const settings = this.getSettings();
        return {
            isRunning: this.isRunning,
            isPaused: this.isPaused,
            mode: settings.scheduler_mode,
            processingSpeedMs: settings.processing_speed_ms,
        };
    }
    start() {
        this.isRunning = true;
        this.isPaused = false;
        this.scheduleNextTick();
        this.onStateChange?.();
    }
    pause() {
        this.isPaused = true;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.onStateChange?.();
    }
    resume() {
        this.isRunning = true;
        this.isPaused = false;
        this.resumeDeferredIfQuotaAvailable();
        this.scheduleNextTick();
        this.onStateChange?.();
    }
    stop() {
        this.isRunning = false;
        this.isPaused = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }
    scheduleNextTick() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (!this.isRunning || this.isPaused)
            return;
        const settings = this.getSettings();
        if (settings.scheduler_mode !== 'automatic')
            return;
        this.timer = setTimeout(() => {
            this.processNextRequest();
            this.scheduleNextTick();
        }, settings.processing_speed_ms);
    }
    getSettings() {
        return this.db
            .prepare('SELECT * FROM system_settings WHERE id = 1')
            .get();
    }
    /**
     * Moves Deferred requests back to Queued when sufficient quota becomes available
     * (e.g., after a quota reset or max_quota increase).
     */
    resumeDeferredIfQuotaAvailable() {
        const now = Date.now();
        const tx = this.db.transaction(() => {
            const quota = this.db
                .prepare('SELECT * FROM quota_configurations WHERE id = 1')
                .get();
            const remaining = Math.max(0, quota.max_quota - quota.consumed_quota);
            if (remaining <= 0)
                return 0;
            const deferred = this.db
                .prepare(`SELECT * FROM api_requests WHERE processing_status = 'Deferred' AND quota_cost <= ?`)
                .all(remaining);
            for (const req of deferred) {
                this.db
                    .prepare(`UPDATE api_requests SET processing_status = 'Queued' WHERE id = ?`)
                    .run(req.id);
                this.db
                    .prepare(`INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
             VALUES (?, ?, ?, 'Resumed', ?, ?, ?, ?, ?)`)
                    .run((0, uuid_1.v4)(), req.id, req.agent_id, req.priority_score, req.assigned_priority, remaining, `Quota became available (${remaining.toFixed(2)} remaining); deferred request re-queued.`, now);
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
    processNextRequest(specificRequestId) {
        const tx = this.db.transaction(() => {
            const now = Date.now();
            const quota = this.db
                .prepare('SELECT * FROM quota_configurations WHERE id = 1')
                .get();
            const remaining = Math.max(0, quota.max_quota - quota.consumed_quota);
            let candidates;
            if (specificRequestId) {
                const req = this.db
                    .prepare(`SELECT * FROM api_requests WHERE id = ? AND processing_status IN ('Queued', 'Pending', 'Deferred')`)
                    .get(specificRequestId);
                candidates = req ? [req] : [];
            }
            else {
                candidates = this.db
                    .prepare(`SELECT * FROM api_requests WHERE processing_status IN ('Queued', 'Pending')`)
                    .all();
            }
            if (candidates.length === 0) {
                return {
                    processed: false,
                    action: 'NoOp',
                    reason: 'No queued requests available.',
                    remainingQuota: remaining,
                };
            }
            candidates.sort(priority_1.compareRequestsForScheduling);
            const target = candidates[0];
            // Prevent duplicate quota deduction if this request already has a usage event
            const existingUsage = this.db
                .prepare('SELECT id FROM quota_usage_events WHERE request_id = ?')
                .get(target.id);
            if (existingUsage) {
                this.db
                    .prepare(`UPDATE api_requests SET processing_status = 'Completed', result = COALESCE(result, 'Already processed (duplicate deduction prevented)') WHERE id = ?`)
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
                    .prepare(`UPDATE api_requests SET processing_status = 'Deferred', result = ? WHERE id = ?`)
                    .run(`Deferred: requires ${target.quota_cost} units, only ${remaining.toFixed(2)} available`, target.id);
                this.db
                    .prepare(`INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
             VALUES (?, ?, ?, 'Deferred', ?, ?, ?, ?, ?)`)
                    .run((0, uuid_1.v4)(), target.id, target.agent_id, target.priority_score, target.assigned_priority, remaining, `Insufficient quota (needed ${target.quota_cost}, available ${remaining.toFixed(2)})`, now);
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
                .prepare(`UPDATE quota_configurations SET consumed_quota = ?, updated_at = ? WHERE id = 1`)
                .run(newConsumed, now);
            this.db
                .prepare(`INSERT INTO quota_usage_events (id, request_id, agent_id, quota_units, remaining_after, timestamp)
           VALUES (?, ?, ?, ?, ?, ?)`)
                .run((0, uuid_1.v4)(), target.id, target.agent_id, target.quota_cost, newRemaining, now);
            const waitingTimeMs = Math.max(0, now - target.queued_at);
            const processingDurationMs = Math.max(40, Math.round(80 + (target.quota_cost / 10) * 60));
            const completedAt = now + processingDurationMs;
            this.db
                .prepare(`UPDATE api_requests
           SET processing_status = 'Completed',
               started_at = ?,
               completed_at = ?,
               waiting_time_ms = ?,
               processing_duration_ms = ?,
               result = ?
           WHERE id = ?`)
                .run(now, completedAt, waitingTimeMs, processingDurationMs, `200 OK (allocated ${target.quota_cost} quota units via ${target.assigned_priority} priority)`, target.id);
            this.db
                .prepare(`INSERT INTO scheduling_history (id, request_id, agent_id, action, priority_score, assigned_priority, quota_remaining, reason, timestamp)
           VALUES (?, ?, ?, 'Completed', ?, ?, ?, ?, ?)`)
                .run((0, uuid_1.v4)(), target.id, target.agent_id, target.priority_score, target.assigned_priority, newRemaining, `Dispatched & completed (${target.assigned_priority} score ${target.priority_score.toFixed(1)}, cost ${target.quota_cost})`, now);
            // Evaluate threshold alerts
            (0, alertService_1.evaluateQuotaAlerts)(this.db, quota.max_quota, newConsumed, now);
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
exports.SchedulerEngine = SchedulerEngine;
