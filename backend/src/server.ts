import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { closeDb, getDb } from './db/database';
import { seedDatabase } from './db/seed';
import { SchedulerEngine } from './scheduler/engine';
import { TrafficSimulator } from './simulation/simulator';
import { createApiRouter } from './routes/api';
import { getOverviewDashboardData } from './services/monitoringService';

const PORT = Number(process.env.PORT ?? 4000);

function parseAllowedOrigins(raw: string | undefined): string | string[] {
  const value = (raw ?? '*').trim();
  if (!value || value === '*') return '*';
  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return origins.length === 1 ? origins[0] : origins.length > 1 ? origins : '*';
}

const CLIENT_ORIGIN = parseAllowedOrigins(process.env.CLIENT_ORIGIN);

export function createApp() {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: CLIENT_ORIGIN,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
  });

  app.use(cors({ origin: CLIENT_ORIGIN }));
  app.use(express.json());

  const db = getDb();
  seedDatabase(db, false);

  const broadcast = (event: string, payload?: unknown) => {
    io.emit(event, payload);
  };

  const scheduler = new SchedulerEngine(db, () => {
    broadcast('state:update', { reason: 'scheduler_tick' });
  });
  const simulator = new TrafficSimulator(db, scheduler, broadcast);

  // Start automatic scheduler tick
  scheduler.start();

  app.get('/', (_req, res) => {
    res.json({
      service: 'AgentQuota Backend',
      status: 'ok',
      health: '/api/health',
    });
  });

  app.use('/api', createApiRouter(db, scheduler, simulator, broadcast, { runtimeMode: 'persistent' }));

  io.on('connection', (socket) => {
    socket.emit('state:initial', {
      overview: getOverviewDashboardData(db),
      simulation: simulator.getStatus(),
      scheduler: scheduler.getStatus(),
    });
  });

  return { app, server, io, db, scheduler, simulator };
}

if (require.main === module) {
  const { server, io, scheduler, simulator } = createApp();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AgentQuota Backend listening on http://localhost:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down AgentQuota Backend...`);
    simulator.stop();
    scheduler.stop();
    io.close();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
