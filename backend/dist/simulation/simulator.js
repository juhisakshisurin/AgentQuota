"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TrafficSimulator = void 0;
const monitoringService_1 = require("../services/monitoringService");
const seed_1 = require("../db/seed");
const REQUEST_TYPES_BY_ROLE = {
    'agent-triage': ['triage.infer', 'symptom.classify', 'alert.dispatch'],
    'agent-fraud': ['risk.score', 'tx.verify', 'pattern.scan'],
    'agent-support': ['chat.reply', 'kb.search', 'ticket.summarize'],
    'agent-analytics': ['report.generate', 'sql.synthesize', 'trend.analyze'],
    'agent-archiver': ['doc.embed', 'archive.sync', 'index.rebuild'],
};
const GENERIC_REQUEST_TYPES = ['llm.complete', 'vector.search', 'tool.invoke', 'data.extract'];
class TrafficSimulator {
    db;
    scheduler;
    broadcast;
    state = 'stopped';
    timer = null;
    generatedCount = 0;
    constructor(db, scheduler, broadcast) {
        this.db = db;
        this.scheduler = scheduler;
        this.broadcast = broadcast;
    }
    getStatus() {
        const settings = (0, monitoringService_1.getSettings)(this.db);
        return {
            mode: 'SIMULATION MODE',
            state: this.state,
            speed: settings.simulation_speed,
            generatedCount: this.generatedCount,
        };
    }
    start() {
        if (this.state === 'running')
            return;
        this.state = 'running';
        this.scheduleNext();
        this.broadcast('simulation:status', this.getStatus());
    }
    pause() {
        if (this.state !== 'running')
            return;
        this.state = 'paused';
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.broadcast('simulation:status', this.getStatus());
    }
    resume() {
        if (this.state === 'running')
            return;
        this.state = 'running';
        this.scheduleNext();
        this.broadcast('simulation:status', this.getStatus());
    }
    stop() {
        this.state = 'stopped';
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.broadcast('simulation:status', this.getStatus());
    }
    setSpeed(speed) {
        const clamped = Math.max(0.25, Math.min(10, speed));
        this.db
            .prepare('UPDATE system_settings SET simulation_speed = ?, updated_at = ? WHERE id = 1')
            .run(clamped, Date.now());
        if (this.state === 'running') {
            this.scheduleNext();
        }
        this.broadcast('simulation:status', this.getStatus());
        this.broadcast('state:update', { reason: 'simulation_speed_changed' });
    }
    scheduleNext() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.state !== 'running')
            return;
        const settings = (0, monitoringService_1.getSettings)(this.db);
        // Base interval 1800ms divided by simulation_speed, with slight exponential-like jitter
        const baseMs = 1800 / Math.max(0.25, settings.simulation_speed);
        const jitter = baseMs * (0.6 + Math.random() * 0.8);
        this.timer = setTimeout(() => {
            try {
                this.generateSingleRequest();
            }
            catch {
                // Ignore if all agents are inactive
            }
            this.scheduleNext();
        }, Math.max(150, Math.round(jitter)));
    }
    generateSingleRequest(agentId) {
        const activeAgents = this.db
            .prepare(`SELECT * FROM agents WHERE status = 'active'`)
            .all();
        if (activeAgents.length === 0) {
            throw new Error('No active agents available to generate requests.');
        }
        let chosen;
        if (agentId) {
            const found = activeAgents.find((a) => a.id === agentId);
            if (!found) {
                throw new Error(`Agent ${agentId} is not active or does not exist.`);
            }
            chosen = found;
        }
        else {
            // Weighted random selection by default_request_rate
            const totalRate = activeAgents.reduce((s, a) => s + Math.max(0.1, a.default_request_rate), 0);
            let r = Math.random() * totalRate;
            chosen = activeAgents[0];
            for (const a of activeAgents) {
                r -= Math.max(0.1, a.default_request_rate);
                if (r <= 0) {
                    chosen = a;
                    break;
                }
            }
        }
        const types = REQUEST_TYPES_BY_ROLE[chosen.id] ?? GENERIC_REQUEST_TYPES;
        const requestType = types[Math.floor(Math.random() * types.length)];
        const urgencyJitter = Math.round((Math.random() - 0.5) * 24);
        const urgencyScore = Math.max(5, Math.min(100, chosen.default_urgency + urgencyJitter));
        const costMultiplier = 0.8 + Math.random() * 0.4;
        const quotaCost = Math.max(1, Math.round(chosen.default_quota_cost * costMultiplier));
        const req = (0, monitoringService_1.recordIncomingRequest)(this.db, {
            agentId: chosen.id,
            requestType,
            urgencyScore,
            quotaCost,
            isSimulated: true,
        });
        this.generatedCount += 1;
        // Ensure automatic scheduler picks it up
        this.scheduler.scheduleNextTick();
        this.broadcast('request:created', req);
        this.broadcast('state:update', { reason: 'request_created', requestId: req.id });
        return req;
    }
    generateBatchRequests(count = 10) {
        const safeCount = Math.max(1, Math.min(100, count));
        const created = [];
        for (let i = 0; i < safeCount; i++) {
            created.push(this.generateSingleRequest());
        }
        return created;
    }
    resetDemoData() {
        this.stop();
        this.generatedCount = 0;
        (0, seed_1.seedDatabase)(this.db, true);
        this.scheduler.start();
        this.broadcast('state:update', { reason: 'demo_reset' });
    }
}
exports.TrafficSimulator = TrafficSimulator;
