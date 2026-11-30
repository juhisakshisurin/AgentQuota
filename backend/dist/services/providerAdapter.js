"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimulatedProviderAdapter = void 0;
/**
 * Default Simulation Adapter.
 * Clearly labeled SIMULATION MODE; never claims live external API traffic.
 */
class SimulatedProviderAdapter {
    providerName = 'AgentQuota Local Simulator (SIMULATION MODE)';
    mode = 'SIMULATION';
    isConfigured() {
        return true;
    }
    async fetchQuotaSnapshot(currentMax, currentConsumed) {
        return {
            providerName: this.providerName,
            mode: this.mode,
            maxQuota: currentMax,
            consumedQuota: currentConsumed,
            remainingQuota: Math.max(0, currentMax - currentConsumed),
            lastSyncedAt: Date.now(),
        };
    }
    async executeApiRequest(payload) {
        return {
            ok: true,
            latencyMs: Math.round(60 + payload.quotaCost * 8),
            detail: `Simulated execution for ${payload.requestType} (${payload.quotaCost} units)`,
        };
    }
}
exports.SimulatedProviderAdapter = SimulatedProviderAdapter;
