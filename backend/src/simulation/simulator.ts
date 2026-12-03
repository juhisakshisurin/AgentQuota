import type { DbClient } from '../db/database';
import { getRuntimeState, updateRuntimeState } from '../db/snapshot';
import { Agent, ApiRequest } from '../types';
import { getSettings, recordIncomingRequest } from '../services/monitoringService';
import { SchedulerEngine } from '../scheduler/engine';
import { seedDatabase } from '../db/seed';

export type SimulationState = 'stopped' | 'running' | 'paused';

const REQUEST_TYPES_BY_ROLE: Record<string, string[]> = {
  'agent-triage': ['triage.infer', 'symptom.classify', 'alert.dispatch'],
  'agent-fraud': ['risk.score', 'tx.verify', 'pattern.scan'],
  'agent-support': ['chat.reply', 'kb.search', 'ticket.summarize'],
  'agent-analytics': ['report.generate', 'sql.synthesize', 'trend.analyze'],
  'agent-archiver': ['doc.embed', 'archive.sync', 'index.rebuild'],
};

const GENERIC_REQUEST_TYPES = ['llm.complete', 'vector.search', 'tool.invoke', 'data.extract'];

export class TrafficSimulator {
  private state: SimulationState = 'stopped';
  private timer: NodeJS.Timeout | null = null;
  private runToken: number = 0;
  private generatedCount: number = 0;

  private disableTimers: boolean = false;

  constructor(
    private db: DbClient,
    private scheduler: SchedulerEngine,
    private broadcast: (event: string, payload?: unknown) => void,
    options: { disableTimers?: boolean } = {}
  ) {
    this.disableTimers = Boolean(options.disableTimers || process.env.VERCEL);
    // Always boot in stopped state so simulation only starts on explicit user action
    updateRuntimeState(this.db, { simulation_state: 'stopped' });
    this.generatedCount = getRuntimeState(this.db).generated_count;
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public reloadFromDb(): void {
    this.runToken += 1;
    this.clearTimer();
    const runtime = getRuntimeState(this.db);
    this.state = runtime.simulation_state;
    this.generatedCount = runtime.generated_count;
    if (this.state === 'running' && !this.disableTimers && !process.env.VERCEL) {
      this.scheduleNext();
    }
  }

  public getStatus() {
    const settings = getSettings(this.db);
    return {
      mode: 'SIMULATION MODE' as const,
      state: this.state,
      speed: settings.simulation_speed,
      generatedCount: this.generatedCount,
    };
  }

  public start(): void {
    if (this.state === 'running') return;
    this.state = 'running';
    this.runToken += 1;
    updateRuntimeState(this.db, {
      simulation_state: 'running',
      generated_count: this.generatedCount,
    });
    this.scheduleNext();
    this.broadcast('simulation:status', this.getStatus());
  }

  public pause(): void {
    if (this.state !== 'running') return;
    this.state = 'paused';
    this.runToken += 1;
    this.clearTimer();
    updateRuntimeState(this.db, {
      simulation_state: 'paused',
      generated_count: this.generatedCount,
    });
    this.broadcast('simulation:status', this.getStatus());
  }

  public resume(): void {
    if (this.state === 'running') return;
    this.state = 'running';
    this.runToken += 1;
    updateRuntimeState(this.db, {
      simulation_state: 'running',
      generated_count: this.generatedCount,
    });
    this.scheduleNext();
    this.broadcast('simulation:status', this.getStatus());
  }

  public stop(): void {
    this.state = 'stopped';
    this.runToken += 1;
    this.clearTimer();
    updateRuntimeState(this.db, {
      simulation_state: 'stopped',
      generated_count: this.generatedCount,
    });
    this.broadcast('simulation:status', this.getStatus());
  }

  public setSpeed(speed: number): void {
    const clamped = Math.max(0.25, Math.min(10, speed));
    this.db
      .prepare('UPDATE system_settings SET simulation_speed = ?, updated_at = ? WHERE id = 1')
      .run(clamped, Date.now());
    if (this.state === 'running') {
      this.runToken += 1;
      this.scheduleNext();
    }
    this.broadcast('simulation:status', this.getStatus());
    this.broadcast('state:update', { reason: 'simulation_speed_changed' });
  }

  private scheduleNext(): void {
    this.clearTimer();
    if (this.state !== 'running') return;
    if (this.disableTimers || process.env.VERCEL) return;

    const settings = getSettings(this.db);
    // Base interval 1800ms divided by simulation_speed, with slight exponential-like jitter
    const baseMs = 1800 / Math.max(0.25, settings.simulation_speed);
    const jitter = baseMs * (0.6 + Math.random() * 0.8);
    const token = this.runToken;

    this.timer = setTimeout(() => {
      this.timer = null;
      if (token !== this.runToken || this.state !== 'running') {
        return;
      }
      try {
        this.generateSingleRequest();
      } catch {
        // Ignore if all agents are inactive
      }
      if (token === this.runToken && this.state === 'running') {
        this.scheduleNext();
      }
    }, Math.max(150, Math.round(jitter)));
  }

  public generateSingleRequest(agentId?: string): ApiRequest {
    const activeAgents = this.db
      .prepare(`SELECT * FROM agents WHERE status = 'active'`)
      .all() as Agent[];

    if (activeAgents.length === 0) {
      throw new Error('No active agents available to generate requests.');
    }

    let chosen: Agent;
    if (agentId) {
      const found = activeAgents.find((a) => a.id === agentId);
      if (!found) {
        throw new Error(`Agent ${agentId} is not active or does not exist.`);
      }
      chosen = found;
    } else {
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

    const req = recordIncomingRequest(this.db, {
      agentId: chosen.id,
      requestType,
      urgencyScore,
      quotaCost,
      isSimulated: true,
    });

    this.generatedCount += 1;
    updateRuntimeState(this.db, {
      simulation_state: this.state,
      generated_count: this.generatedCount,
    });

    // Ensure automatic scheduler picks it up
    this.scheduler.scheduleNextTick();
    this.broadcast('request:created', req);
    this.broadcast('state:update', { reason: 'request_created', requestId: req.id });
    return req;
  }

  public generateBatchRequests(count: number = 10): ApiRequest[] {
    const safeCount = Math.max(1, Math.min(100, count));
    const created: ApiRequest[] = [];
    for (let i = 0; i < safeCount; i++) {
      created.push(this.generateSingleRequest());
    }
    return created;
  }

  public resetDemoData(): void {
    this.stop();
    this.generatedCount = 0;
    seedDatabase(this.db, true);
    this.scheduler.start();
    this.broadcast('simulation:status', this.getStatus());
    this.broadcast('state:update', { reason: 'demo_reset' });
  }
}
