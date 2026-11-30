"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApiRouter = createApiRouter;
const express_1 = require("express");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const monitoringService_1 = require("../services/monitoringService");
const statistics_1 = require("../math/statistics");
const forecasting_1 = require("../math/forecasting");
const policyComparison_1 = require("../scheduler/policyComparison");
const priority_1 = require("../scheduler/priority");
const providerAdapter_1 = require("../services/providerAdapter");
function paramStr(val) {
    return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}
const agentCreateSchema = zod_1.z.object({
    name: zod_1.z.string().min(2).max(80),
    description: zod_1.z.string().max(240).optional().default(''),
    importance_score: zod_1.z.number().min(0).max(100),
    status: zod_1.z.enum(['active', 'inactive']).optional().default('active'),
    default_request_rate: zod_1.z.number().min(0).max(120).optional().default(2.5),
    default_urgency: zod_1.z.number().min(0).max(100).optional().default(50),
    default_quota_cost: zod_1.z.number().min(0.5).max(500).optional().default(5),
});
const agentUpdateSchema = agentCreateSchema.partial();
const manualRequestSchema = zod_1.z.object({
    agentId: zod_1.z.string().min(1),
    requestType: zod_1.z.string().min(1).max(60).optional().default('api.inference'),
    urgencyScore: zod_1.z.number().min(0).max(100),
    quotaCost: zod_1.z.number().min(0.5).max(500),
});
const settingsSchema = zod_1.z
    .object({
    max_quota: zod_1.z.number().min(10).max(10_000_000).optional(),
    reset_period_minutes: zod_1.z.number().int().min(1).max(10080).optional(),
    warning_threshold_pct: zod_1.z.number().min(1).max(99).optional(),
    critical_threshold_pct: zod_1.z.number().min(1).max(99).optional(),
    near_exhaustion_threshold_pct: zod_1.z.number().min(1).max(100).optional(),
    observation_window_minutes: zod_1.z.number().int().min(1).max(1440).optional(),
    forecasting_horizon_minutes: zod_1.z.number().int().min(1).max(1440).optional(),
    scheduler_mode: zod_1.z.enum(['automatic', 'manual']).optional(),
    urgency_weight: zod_1.z.number().min(0).max(1).optional(),
    importance_weight: zod_1.z.number().min(0).max(1).optional(),
    processing_speed_ms: zod_1.z.number().int().min(50).max(10000).optional(),
    simulation_speed: zod_1.z.number().min(0.25).max(10).optional(),
})
    .refine((d) => {
    if (d.urgency_weight !== undefined && d.importance_weight !== undefined) {
        return Math.abs(d.urgency_weight + d.importance_weight - 1) < 0.001;
    }
    return true;
}, { message: 'Urgency weight and Agent Importance weight must sum to 1.0' })
    .refine((d) => {
    if (d.warning_threshold_pct !== undefined &&
        d.critical_threshold_pct !== undefined &&
        d.warning_threshold_pct >= d.critical_threshold_pct) {
        return false;
    }
    if (d.critical_threshold_pct !== undefined &&
        d.near_exhaustion_threshold_pct !== undefined &&
        d.critical_threshold_pct >= d.near_exhaustion_threshold_pct) {
        return false;
    }
    return true;
}, { message: 'Alert thresholds must satisfy Warning < Critical < Near Exhaustion' });
function createApiRouter(db, scheduler, simulator, broadcast) {
    const router = (0, express_1.Router)();
    const providerAdapter = new providerAdapter_1.SimulatedProviderAdapter();
    router.get('/health', (_req, res) => {
        res.json({
            status: 'ok',
            timestamp: Date.now(),
            provider: {
                name: providerAdapter.providerName,
                mode: providerAdapter.mode,
            },
            simulation: simulator.getStatus(),
            scheduler: scheduler.getStatus(),
        });
    });
    // Overview Dashboard
    router.get('/overview', (_req, res) => {
        const data = (0, monitoringService_1.getOverviewDashboardData)(db);
        res.json({
            ...data,
            simulation: simulator.getStatus(),
            scheduler: scheduler.getStatus(),
            providerMode: providerAdapter.mode,
        });
    });
    // Agents CRUD
    router.get('/agents', (_req, res) => {
        res.json({ agents: (0, monitoringService_1.listAgentsWithStats)(db) });
    });
    router.get('/agents/:id/requests', (req, res) => {
        const requests = (0, monitoringService_1.queryRequests)(db, { agentId: paramStr(req.params.id), limit: 100 });
        res.json({ requests });
    });
    router.post('/agents', (req, res) => {
        const parsed = agentCreateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid agent data' });
            return;
        }
        const now = Date.now();
        const id = `agent-${(0, uuid_1.v4)().slice(0, 8)}`;
        const d = parsed.data;
        db.prepare(`INSERT INTO agents (
        id, name, description, importance_score, status,
        default_request_rate, default_urgency, default_quota_cost, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, d.name, d.description, d.importance_score, d.status, d.default_request_rate, d.default_urgency, d.default_quota_cost, now, now);
        broadcast('state:update', { reason: 'agent_created', agentId: id });
        res.status(201).json({ id });
    });
    router.patch('/agents/:id', (req, res) => {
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
        const fields = [];
        const values = [];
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
    router.delete('/agents/:id', (req, res) => {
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
    router.get('/requests', (req, res) => {
        const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : undefined;
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;
        const priority = typeof req.query.priority === 'string' ? req.query.priority : undefined;
        const timePeriodMinutes = req.query.timePeriodMinutes ? Number(req.query.timePeriodMinutes) : undefined;
        const limit = req.query.limit ? Number(req.query.limit) : 150;
        const requests = (0, monitoringService_1.queryRequests)(db, {
            agentId,
            status,
            priority,
            timePeriodMinutes,
            limit,
        });
        res.json({ requests });
    });
    router.post('/requests', (req, res) => {
        const parsed = manualRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' });
            return;
        }
        try {
            const created = (0, monitoringService_1.recordIncomingRequest)(db, {
                ...parsed.data,
                isSimulated: true,
            });
            scheduler.scheduleNextTick();
            broadcast('request:created', created);
            broadcast('state:update', { reason: 'manual_request_created' });
            res.status(201).json({ request: created });
        }
        catch (err) {
            res.status(400).json({ error: err.message });
        }
    });
    // Queue & Scheduler
    router.get('/queue', (_req, res) => {
        const queued = db
            .prepare(`SELECT r.*, a.name as agent_name FROM api_requests r
         JOIN agents a ON a.id = r.agent_id
         WHERE r.processing_status IN ('Queued', 'Pending', 'Processing')`)
            .all();
        queued.sort(priority_1.compareRequestsForScheduling);
        const deferred = db
            .prepare(`SELECT r.*, a.name as agent_name FROM api_requests r
         JOIN agents a ON a.id = r.agent_id
         WHERE r.processing_status = 'Deferred'
         ORDER BY r.priority_score DESC, r.queued_at ASC`)
            .all();
        res.json({
            queue: queued,
            deferred,
            scheduler: scheduler.getStatus(),
            quota: (0, monitoringService_1.getQuotaConfig)(db),
        });
    });
    router.post('/scheduler/start', (_req, res) => {
        scheduler.start();
        res.json({ scheduler: scheduler.getStatus() });
    });
    router.post('/scheduler/pause', (_req, res) => {
        scheduler.pause();
        res.json({ scheduler: scheduler.getStatus() });
    });
    router.post('/scheduler/resume', (_req, res) => {
        scheduler.resume();
        res.json({ scheduler: scheduler.getStatus() });
    });
    router.post('/scheduler/process-next', (_req, res) => {
        const result = scheduler.processNextRequest();
        res.json({ result, scheduler: scheduler.getStatus() });
    });
    router.post('/scheduler/mode', (req, res) => {
        const mode = req.body?.mode;
        if (mode !== 'automatic' && mode !== 'manual') {
            res.status(400).json({ error: 'Mode must be automatic or manual' });
            return;
        }
        db.prepare('UPDATE system_settings SET scheduler_mode = ?, updated_at = ? WHERE id = 1').run(mode, Date.now());
        if (mode === 'automatic') {
            scheduler.scheduleNextTick();
        }
        broadcast('state:update', { reason: 'scheduler_mode_changed' });
        res.json({ scheduler: scheduler.getStatus() });
    });
    // Forecasting (Module 2)
    router.get('/forecasting', (req, res) => {
        const settings = (0, monitoringService_1.getSettings)(db);
        const quota = (0, monitoringService_1.getQuotaConfig)(db);
        const horizonMinutes = req.query.horizonMinutes
            ? Math.max(1, Number(req.query.horizonMinutes))
            : settings.forecasting_horizon_minutes;
        const windowMinutes = req.query.windowMinutes
            ? Math.max(1, Number(req.query.windowMinutes))
            : settings.observation_window_minutes;
        const allRequests = db.prepare('SELECT * FROM api_requests ORDER BY timestamp ASC').all();
        const usageEvents = db
            .prepare('SELECT * FROM quota_usage_events ORDER BY timestamp ASC')
            .all();
        const forecast = (0, forecasting_1.computeQuotaForecast)(quota, allRequests, usageEvents, windowMinutes, horizonMinutes);
        res.json({ forecast });
    });
    // Statistical Analytics (Module 1 + Interactive)
    router.get('/analytics/statistics', (req, res) => {
        const settings = (0, monitoringService_1.getSettings)(db);
        const windowMinutes = req.query.windowMinutes
            ? Math.max(1, Number(req.query.windowMinutes))
            : settings.observation_window_minutes;
        const horizonMinutes = req.query.horizonMinutes
            ? Math.max(1, Number(req.query.horizonMinutes))
            : settings.forecasting_horizon_minutes;
        const allRequests = db.prepare('SELECT * FROM api_requests ORDER BY timestamp ASC').all();
        const summary = (0, statistics_1.computeStatisticalSummary)(allRequests, windowMinutes, Date.now(), horizonMinutes);
        const agents = (0, monitoringService_1.listAgentsWithStats)(db, windowMinutes);
        res.json({ summary, agents });
    });
    // Scheduling Analytics & FIFO vs Priority Comparison (Module 3)
    router.get('/analytics/scheduling', (req, res) => {
        const quota = (0, monitoringService_1.getQuotaConfig)(db);
        const performance = (0, monitoringService_1.getSchedulingAnalytics)(db);
        const allRequests = db
            .prepare('SELECT * FROM api_requests ORDER BY queued_at ASC')
            .all();
        // Allow custom counterfactual budget or default to 75% of workload cost to highlight contention if current budget > workload
        const totalWorkloadCost = allRequests.reduce((s, r) => s + r.quota_cost, 0);
        const requestedBudget = req.query.budget ? Number(req.query.budget) : undefined;
        const comparisonBudget = requestedBudget && requestedBudget > 0
            ? requestedBudget
            : Math.min(quota.max_quota, Math.max(50, Math.round(totalWorkloadCost * 0.72)));
        const comparison = (0, policyComparison_1.compareSchedulingPolicies)(allRequests, comparisonBudget);
        res.json({
            performance,
            comparison,
            totalWorkloadCost: Number(totalWorkloadCost.toFixed(2)),
        });
    });
    // Alerts & Logs
    router.get('/alerts', (_req, res) => {
        const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100').all();
        res.json({ alerts });
    });
    router.post('/alerts/:id/acknowledge', (req, res) => {
        db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?').run(paramStr(req.params.id));
        broadcast('state:update', { reason: 'alert_acknowledged' });
        res.json({ ok: true });
    });
    router.get('/logs', (_req, res) => {
        const schedulingHistory = db
            .prepare(`SELECT h.*, a.name as agent_name FROM scheduling_history h
         LEFT JOIN agents a ON a.id = h.agent_id
         ORDER BY h.timestamp DESC LIMIT 150`)
            .all();
        const usageEvents = db
            .prepare(`SELECT u.*, a.name as agent_name FROM quota_usage_events u
         LEFT JOIN agents a ON a.id = u.agent_id
         ORDER BY u.timestamp DESC LIMIT 150`)
            .all();
        const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100').all();
        res.json({ schedulingHistory, usageEvents, alerts });
    });
    // Settings & Quota Config
    router.get('/settings', (_req, res) => {
        res.json({
            settings: (0, monitoringService_1.getSettings)(db),
            quota: (0, monitoringService_1.getQuotaConfig)(db),
        });
    });
    router.patch('/settings', (req, res) => {
        const parsed = settingsSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' });
            return;
        }
        const d = parsed.data;
        const now = Date.now();
        const tx = db.transaction(() => {
            if (d.max_quota !== undefined || d.reset_period_minutes !== undefined) {
                const currentQuota = (0, monitoringService_1.getQuotaConfig)(db);
                const newMax = d.max_quota ?? currentQuota.max_quota;
                const newPeriod = d.reset_period_minutes ?? currentQuota.reset_period_minutes;
                db.prepare(`UPDATE quota_configurations SET max_quota = ?, reset_period_minutes = ?, updated_at = ? WHERE id = 1`).run(newMax, newPeriod, now);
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
            ];
            const updates = [];
            const values = [];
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
        broadcast('state:update', { reason: 'settings_updated' });
        res.json({ settings: (0, monitoringService_1.getSettings)(db), quota: (0, monitoringService_1.getQuotaConfig)(db) });
    });
    router.post('/quota/reset', (_req, res) => {
        const now = Date.now();
        db.prepare(`UPDATE quota_configurations SET consumed_quota = 0, last_reset_at = ?, updated_at = ? WHERE id = 1`).run(now, now);
        scheduler.resumeDeferredIfQuotaAvailable();
        broadcast('state:update', { reason: 'quota_reset' });
        res.json({ quota: (0, monitoringService_1.getQuotaConfig)(db) });
    });
    // Simulation Controls
    router.get('/simulation/status', (_req, res) => {
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/start', (_req, res) => {
        simulator.start();
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/pause', (_req, res) => {
        simulator.pause();
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/resume', (_req, res) => {
        simulator.resume();
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/stop', (_req, res) => {
        simulator.stop();
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/speed', (req, res) => {
        const speed = Number(req.body?.speed ?? 1);
        if (!Number.isFinite(speed) || speed < 0.25 || speed > 10) {
            res.status(400).json({ error: 'Speed must be between 0.25 and 10' });
            return;
        }
        simulator.setSpeed(speed);
        res.json({ simulation: simulator.getStatus() });
    });
    router.post('/simulation/generate-one', (req, res) => {
        try {
            const agentId = typeof req.body?.agentId === 'string' ? req.body.agentId : undefined;
            const created = simulator.generateSingleRequest(agentId);
            res.status(201).json({ request: created, simulation: simulator.getStatus() });
        }
        catch (err) {
            res.status(400).json({ error: err.message });
        }
    });
    router.post('/simulation/generate-batch', (req, res) => {
        try {
            const count = Number(req.body?.count ?? 10);
            const created = simulator.generateBatchRequests(count);
            res.status(201).json({ count: created.length, simulation: simulator.getStatus() });
        }
        catch (err) {
            res.status(400).json({ error: err.message });
        }
    });
    router.post('/simulation/reset-demo', (_req, res) => {
        simulator.resetDemoData();
        res.json({ ok: true, simulation: simulator.getStatus() });
    });
    return router;
}
