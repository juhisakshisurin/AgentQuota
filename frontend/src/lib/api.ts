import { BootstrapData } from '@/types';

function resolveApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) return '/api';
  return raw.endsWith('/api') ? raw : `${raw}/api`;
}

const BASE_URL = resolveApiBaseUrl();

interface ServerlessSnapshot {
  sessionId: string;
  version: number;
  [key: string]: unknown;
}

const clientSessionId = `aq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
let knownVersion = 0;
let cachedSnapshot: ServerlessSnapshot | null = null;
let serverlessSyncActive = false;
let requestQueue: Promise<void> = Promise.resolve();

function extractAndStoreSnapshot(data: unknown, res: Response): void {
  const modeHeader = res.headers.get('x-agentquota-mode');
  if (modeHeader === 'serverless') {
    serverlessSyncActive = true;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return;
  }
  const obj = data as Record<string, unknown>;
  if (obj.runtimeMode === 'serverless') {
    serverlessSyncActive = true;
  }
  const snap = obj._serverlessSnapshot;
  if (
    snap &&
    typeof snap === 'object' &&
    typeof (snap as ServerlessSnapshot).sessionId === 'string' &&
    typeof (snap as ServerlessSnapshot).version === 'number'
  ) {
    serverlessSyncActive = true;
    const typedSnap = snap as ServerlessSnapshot;
    if (typedSnap.version >= knownVersion || typedSnap.sessionId !== cachedSnapshot?.sessionId) {
      cachedSnapshot = typedSnap;
      knownVersion = typedSnap.version;
    }
    delete obj._serverlessSnapshot;
  }
}

async function executeFetch<T>(
  path: string,
  options?: RequestInit,
  allowHydrateRetry: boolean = true
): Promise<T> {
  const method = (options?.method ?? 'GET').toUpperCase();
  const res = await fetch(`${BASE_URL}${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-AgentQuota-Sync': '1',
      'X-AgentQuota-Session': clientSessionId,
      'X-AgentQuota-Version': String(knownVersion),
      ...(options?.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;

  // Transparently hydrate a different serverless container and execute atomically on state mismatch
  if (
    res.status === 409 &&
    allowHydrateRetry &&
    data &&
    typeof data === 'object' &&
    (data as Record<string, unknown>).code === 'STATE_SYNC_REQUIRED' &&
    cachedSnapshot !== null
  ) {
    let parsedBody: unknown = undefined;
    if (typeof options?.body === 'string' && options.body.length > 0) {
      try {
        parsedBody = JSON.parse(options.body);
      } catch {
        parsedBody = undefined;
      }
    }

    const execRes = await fetch(`${BASE_URL}/serverless/exec`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-AgentQuota-Sync': '1',
        'X-AgentQuota-Session': clientSessionId,
        'X-AgentQuota-Version': String(knownVersion),
      },
      body: JSON.stringify({
        snapshot: cachedSnapshot,
        method,
        path,
        body: parsedBody,
      }),
    });

    const execContentType = execRes.headers.get('content-type') ?? '';
    const execIsJson = execContentType.includes('application/json');
    const execData = execIsJson ? await execRes.json().catch(() => null) : null;

    if (!execRes.ok) {
      throw new Error((execData && execData.error) || `Request failed (${execRes.status})`);
    }
    if (!execIsJson || execData === null) {
      throw new Error(
        `Expected JSON from ${BASE_URL}/serverless/exec, received "${execContentType || 'unknown'}". Verify the backend API is reachable.`
      );
    }

    extractAndStoreSnapshot(execData, execRes);
    return execData as T;
  }

  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  if (!isJson || data === null) {
    throw new Error(
      `Expected JSON from ${BASE_URL}${path}, received "${contentType || 'unknown'}". Verify the backend API is reachable.`
    );
  }

  extractAndStoreSnapshot(data, res);
  return data as T;
}

function request<T>(path: string, options?: RequestInit): Promise<T> {
  const method = (options?.method ?? 'GET').toUpperCase();
  const shouldSerialize =
    knownVersion === 0 || serverlessSyncActive || method !== 'GET';

  if (!shouldSerialize) {
    return executeFetch<T>(path, options);
  }

  const run = requestQueue.then(() => executeFetch<T>(path, options));
  requestQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export const api = {
  getBootstrap: () => request<BootstrapData>('/bootstrap'),
  getOverview: () => request<any>('/overview'),
  getAgents: () => request<any>('/agents'),
  getAgentRequests: (id: string) => request<any>(`/agents/${id}/requests`),
  createAgent: (body: any) => request<any>('/agents', { method: 'POST', body: JSON.stringify(body) }),
  updateAgent: (id: string, body: any) =>
    request<any>(`/agents/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAgent: (id: string) => request<any>(`/agents/${id}`, { method: 'DELETE' }),

  getRequests: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<any>(`/requests?${qs.toString()}`);
  },
  createRequest: (body: any) =>
    request<any>('/requests', { method: 'POST', body: JSON.stringify(body) }),

  getQueue: () => request<any>('/queue'),
  schedulerStart: () => request<any>('/scheduler/start', { method: 'POST' }),
  schedulerPause: () => request<any>('/scheduler/pause', { method: 'POST' }),
  schedulerResume: () => request<any>('/scheduler/resume', { method: 'POST' }),
  schedulerProcessNext: () => request<any>('/scheduler/process-next', { method: 'POST' }),
  schedulerSetMode: (mode: 'automatic' | 'manual') =>
    request<any>('/scheduler/mode', { method: 'POST', body: JSON.stringify({ mode }) }),

  getForecasting: (horizonMinutes?: number, windowMinutes?: number) => {
    const qs = new URLSearchParams();
    if (horizonMinutes) qs.set('horizonMinutes', String(horizonMinutes));
    if (windowMinutes) qs.set('windowMinutes', String(windowMinutes));
    return request<any>(`/forecasting?${qs.toString()}`);
  },

  getStatistics: (windowMinutes?: number, horizonMinutes?: number) => {
    const qs = new URLSearchParams();
    if (windowMinutes) qs.set('windowMinutes', String(windowMinutes));
    if (horizonMinutes) qs.set('horizonMinutes', String(horizonMinutes));
    return request<any>(`/analytics/statistics?${qs.toString()}`);
  },

  getSchedulingAnalytics: (budget?: number) => {
    const qs = budget ? `?budget=${budget}` : '';
    return request<any>(`/analytics/scheduling${qs}`);
  },

  getAlerts: () => request<any>('/alerts'),
  acknowledgeAlert: (id: string) => request<any>(`/alerts/${id}/acknowledge`, { method: 'POST' }),
  getLogs: () => request<any>('/logs'),

  getSettings: () => request<any>('/settings'),
  updateSettings: (body: any) =>
    request<any>('/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  resetQuota: () => request<any>('/quota/reset', { method: 'POST' }),

  simStart: () => request<any>('/simulation/start', { method: 'POST' }),
  simPause: () => request<any>('/simulation/pause', { method: 'POST' }),
  simResume: () => request<any>('/simulation/resume', { method: 'POST' }),
  simStop: () => request<any>('/simulation/stop', { method: 'POST' }),
  simSpeed: (speed: number) =>
    request<any>('/simulation/speed', { method: 'POST', body: JSON.stringify({ speed }) }),
  simTick: (count: number = 1) =>
    request<BootstrapData>('/simulation/tick', { method: 'POST', body: JSON.stringify({ count }) }),
  simGenerateOne: (agentId?: string) =>
    request<BootstrapData>('/simulation/generate-one', {
      method: 'POST',
      body: JSON.stringify(agentId ? { agentId } : {}),
    }),
  simGenerateBatch: (count: number) =>
    request<BootstrapData>('/simulation/generate-batch', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),
  simResetDemo: () => request<BootstrapData>('/simulation/reset-demo', { method: 'POST' }),
};
