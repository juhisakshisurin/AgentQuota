function resolveApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) return '/api';
  return raw.endsWith('/api') ? raw : `${raw}/api`;
}

const BASE_URL = resolveApiBaseUrl();

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  if (!isJson || data === null) {
    throw new Error(
      `Expected JSON from ${BASE_URL}${path}, received "${contentType || 'unknown'}". Verify the backend API is reachable.`
    );
  }
  return data as T;
}

export const api = {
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
  simGenerateOne: (agentId?: string) =>
    request<any>('/simulation/generate-one', {
      method: 'POST',
      body: JSON.stringify(agentId ? { agentId } : {}),
    }),
  simGenerateBatch: (count: number) =>
    request<any>('/simulation/generate-batch', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),
  simResetDemo: () => request<any>('/simulation/reset-demo', { method: 'POST' }),
};
