import express from 'express';
import cors from 'cors';
import { getDb } from './db/database';
import { seedDatabase } from './db/seed';
import { SchedulerEngine } from './scheduler/engine';
import { TrafficSimulator } from './simulation/simulator';
import { createApiRouter } from './routes/api';

function parseAllowedOrigins(raw: string | undefined): string | string[] {
  const value = (raw ?? '*').trim();
  if (!value || value === '*') return '*';
  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return origins.length === 1 ? origins[0] : origins.length > 1 ? origins : '*';
}

const app = express();
const CLIENT_ORIGIN = parseAllowedOrigins(process.env.CLIENT_ORIGIN);

app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());

const db = getDb();
seedDatabase(db, false);

const noopBroadcast = (_event: string, _payload?: unknown) => {
  // Serverless mode uses HTTP polling instead of persistent WebSockets
};

const scheduler = new SchedulerEngine(db);
const simulator = new TrafficSimulator(db, scheduler, noopBroadcast);
scheduler.start();

// Advance simulation and automatic scheduler ticks on telemetry polls in serverless mode
let lastPulseAt = Date.now();
app.use('/api', (req, _res, next) => {
  if (req.method === 'GET' && (req.path === '/overview' || req.path === '/queue')) {
    const now = Date.now();
    if (now - lastPulseAt >= 1200) {
      lastPulseAt = now;
      const simStatus = simulator.getStatus();
      if (simStatus.state === 'running') {
        const toGenerate = Math.max(1, Math.min(4, Math.round(simStatus.speed)));
        for (let i = 0; i < toGenerate; i++) {
          try {
            simulator.generateSingleRequest();
          } catch {
            break;
          }
        }
      }
      const schedStatus = scheduler.getStatus();
      if (schedStatus.isRunning && !schedStatus.isPaused && schedStatus.mode === 'automatic') {
        for (let i = 0; i < 3; i++) {
          const res = scheduler.processNextRequest();
          if (!res.processed) break;
        }
      }
    }
  }
  next();
});

app.get('/', (_req, res) => {
  res.json({
    service: 'AgentQuota Backend',
    status: 'ok',
    health: '/api/health',
  });
});

app.use('/api', createApiRouter(db, scheduler, simulator, noopBroadcast));

export default app;
