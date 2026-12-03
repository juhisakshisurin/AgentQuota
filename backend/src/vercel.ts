import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { DbClient, getDb } from './db/database';
import { seedDatabase } from './db/seed';
import {
  bumpStateVersion,
  exportDbSnapshot,
  getRuntimeState,
  importDbSnapshot,
  isValidDbSnapshot,
  updateRuntimeState,
} from './db/snapshot';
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

const ALLOWED_EXEC_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);

export function createServerlessApp(customDb?: DbClient) {
  const app = express();
  const CLIENT_ORIGIN = parseAllowedOrigins(process.env.CLIENT_ORIGIN);

  app.use(
    cors({
      origin: CLIENT_ORIGIN,
      exposedHeaders: ['X-AgentQuota-Mode', 'X-AgentQuota-Session', 'X-AgentQuota-Version'],
    })
  );
  app.use(express.json({ limit: '4mb' }));

  const db = customDb ?? getDb();
  seedDatabase(db, false);

  const noopBroadcast = (_event: string, _payload?: unknown) => {
    // Serverless mode uses explicit client-driven requests instead of persistent WebSockets
  };

  const scheduler = new SchedulerEngine(db, undefined, { disableTimers: true });
  const simulator = new TrafficSimulator(db, scheduler, noopBroadcast, { disableTimers: true });
  scheduler.start();

  const apiRouter = createApiRouter(db, scheduler, simulator, noopBroadcast, {
    runtimeMode: 'serverless',
  });

  // Ensure API responses are never cached and keep multi-instance Vercel containers synchronized
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-AgentQuota-Mode', 'serverless');

    const syncEnabled = req.header('x-agentquota-sync') === '1';
    const reqSession = (req.header('x-agentquota-session') ?? '').trim();
    const rawVersion = req.header('x-agentquota-version');
    const reqVersion = rawVersion !== undefined ? Number(rawVersion) : NaN;

    // Atomic hydrate-and-execute endpoint for seamless cross-container synchronization
    if (req.method === 'POST' && req.path === '/serverless/exec') {
      const { snapshot, method, path: targetPath, body } = (req.body ?? {}) as {
        snapshot?: unknown;
        method?: unknown;
        path?: unknown;
        body?: unknown;
      };

      const normalizedMethod = typeof method === 'string' ? method.toUpperCase() : '';
      if (
        !isValidDbSnapshot(snapshot) ||
        !ALLOWED_EXEC_METHODS.has(normalizedMethod) ||
        typeof targetPath !== 'string' ||
        !targetPath.startsWith('/') ||
        targetPath.startsWith('/serverless/')
      ) {
        res.status(400).json({ error: 'Invalid serverless sync execution payload' });
        return;
      }

      const currentRuntime = getRuntimeState(db);
      if (
        currentRuntime.session_id !== snapshot.sessionId ||
        currentRuntime.state_version !== snapshot.version
      ) {
        importDbSnapshot(db, snapshot);
        simulator.reloadFromDb();
        scheduler.reloadFromDb();
      }

      req.method = normalizedMethod;
      req.url = targetPath;
      const parsedUrl = new URL(targetPath, 'http://localhost');
      const parsedQuery: Record<string, string> = {};
      parsedUrl.searchParams.forEach((value, key) => {
        parsedQuery[key] = value;
      });
      req.query = parsedQuery;
      req.body = body ?? {};
      res.locals.isServerlessExec = true;
      res.locals.syncSession = snapshot.sessionId;
    } else if (syncEnabled && reqSession && Number.isFinite(reqVersion)) {
      res.locals.syncSession = reqSession;
      const runtime = getRuntimeState(db);

      if (reqVersion === 0) {
        // Brand-new browser session: start cleanly in STOPPED state without inheriting another session
        if (runtime.session_id !== reqSession) {
          simulator.stop();
          seedDatabase(db, true);
          scheduler.start();
          updateRuntimeState(db, {
            session_id: reqSession,
            state_version: 1,
            simulation_state: 'stopped',
            generated_count: 0,
            scheduler_running: 1,
            scheduler_paused: 0,
          });
          simulator.reloadFromDb();
          scheduler.reloadFromDb();
        } else if (runtime.state_version === 0) {
          updateRuntimeState(db, {
            session_id: reqSession,
            state_version: 1,
          });
        }
        res.locals.includeSnapshot = true;
      } else if (runtime.session_id !== reqSession || runtime.state_version !== reqVersion) {
        res.status(409).json({
          code: 'STATE_SYNC_REQUIRED',
          error: 'Serverless container state mismatch; client will hydrate and replay automatically.',
          serverSession: runtime.session_id,
          serverVersion: runtime.state_version,
        });
        return;
      }
    }

    // Intercept JSON responses to version mutations and return updated snapshot when sync is enabled
    const originalJson = res.json.bind(res);
    res.json = ((payload: unknown) => {
      const shouldSync = syncEnabled || Boolean(res.locals.isServerlessExec);
      const isSuccess = res.statusCode >= 200 && res.statusCode < 300;
      const isMutation = req.method !== 'GET' && req.method !== 'HEAD';

      if (shouldSync && isSuccess) {
        const sessionId =
          typeof res.locals.syncSession === 'string' && res.locals.syncSession.length > 0
            ? res.locals.syncSession
            : reqSession;

        const runtime = isMutation
          ? bumpStateVersion(db, sessionId || undefined)
          : getRuntimeState(db);

        res.setHeader('X-AgentQuota-Session', runtime.session_id);
        res.setHeader('X-AgentQuota-Version', String(runtime.state_version));

        if (
          (isMutation || res.locals.includeSnapshot) &&
          payload &&
          typeof payload === 'object' &&
          !Array.isArray(payload)
        ) {
          return originalJson({
            ...(payload as Record<string, unknown>),
            _serverlessSnapshot: exportDbSnapshot(db),
          });
        }
      }

      return originalJson(payload);
    }) as Response['json'];

    next();
  });

  app.get('/', (_req, res) => {
    res.json({
      service: 'AgentQuota Backend',
      status: 'ok',
      health: '/api/health',
      runtimeMode: 'serverless',
    });
  });

  app.use('/api', apiRouter);

  return { app, db, scheduler, simulator };
}

const defaultApp = process.env.VITEST ? express() : createServerlessApp().app;
export default defaultApp;
