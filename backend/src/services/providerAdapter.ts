/**
 * Provider Adapter Interface for AgentQuota.
 * Allows plugging in genuine external API providers (e.g., OpenAI, Anthropic, Google Gemini)
 * without changing the monitoring, forecasting, or scheduling pipeline.
 */
export interface ExternalQuotaSnapshot {
  providerName: string;
  mode: 'SIMULATION' | 'LIVE_PROVIDER';
  maxQuota: number;
  consumedQuota: number;
  remainingQuota: number;
  lastSyncedAt: number;
}

export interface QuotaProviderAdapter {
  readonly providerName: string;
  readonly mode: 'SIMULATION' | 'LIVE_PROVIDER';
  isConfigured(): boolean;
  fetchQuotaSnapshot(currentMax: number, currentConsumed: number): Promise<ExternalQuotaSnapshot>;
  executeApiRequest(payload: {
    requestId: string;
    agentId: string;
    requestType: string;
    quotaCost: number;
  }): Promise<{ ok: boolean; latencyMs: number; detail: string }>;
}

/**
 * Default Simulation Adapter.
 * Clearly labeled SIMULATION MODE; never claims live external API traffic.
 */
export class SimulatedProviderAdapter implements QuotaProviderAdapter {
  public readonly providerName = 'AgentQuota Local Simulator (SIMULATION MODE)';
  public readonly mode = 'SIMULATION' as const;

  public isConfigured(): boolean {
    return true;
  }

  public async fetchQuotaSnapshot(
    currentMax: number,
    currentConsumed: number
  ): Promise<ExternalQuotaSnapshot> {
    return {
      providerName: this.providerName,
      mode: this.mode,
      maxQuota: currentMax,
      consumedQuota: currentConsumed,
      remainingQuota: Math.max(0, currentMax - currentConsumed),
      lastSyncedAt: Date.now(),
    };
  }

  public async executeApiRequest(payload: {
    requestId: string;
    agentId: string;
    requestType: string;
    quotaCost: number;
  }): Promise<{ ok: boolean; latencyMs: number; detail: string }> {
    return {
      ok: true,
      latencyMs: Math.round(60 + payload.quotaCost * 8),
      detail: `Simulated execution for ${payload.requestType} (${payload.quotaCost} units)`,
    };
  }
}
