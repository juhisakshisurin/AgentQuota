import { ApiRequest } from '../types';
import { compareRequestsForScheduling } from './priority';

export interface PolicyMetrics {
  policyName: 'FIFO' | 'Priority-Aware';
  totalWorkloadRequests: number;
  completedCount: number;
  deferredCount: number;
  highPriorityTotal: number;
  highPriorityCompleted: number;
  highPrioritySuccessRatePct: number;
  overallSuccessRatePct: number;
  quotaConsumed: number;
  quotaUtilizationPct: number;
  avgSimulatedWaitMs: number;
  highPriorityAvgWaitMs: number;
}

export interface PolicyComparisonResult {
  isSimulationNote: string;
  budgetUsed: number;
  workloadSize: number;
  fifo: PolicyMetrics;
  priorityAware: PolicyMetrics;
  deltas: {
    highPrioritySuccessGainPct: number;
    highPriorityWaitReductionMs: number;
    quotaUtilizationDiffPct: number;
  };
}

/**
 * Replays the exact same recorded workload under both FIFO and Priority-Aware scheduling
 * against the configured quota budget so both policies can be fairly compared.
 */
export function compareSchedulingPolicies(
  requests: ApiRequest[],
  maxQuota: number
): PolicyComparisonResult {
  const orderedArrival = [...requests].sort(
    (a, b) => a.queued_at - b.queued_at || a.timestamp - b.timestamp
  );

  const fifo = simulatePolicy('FIFO', orderedArrival, maxQuota);

  // For Priority-Aware, requests are ranked by priority tier/score with FIFO tie-breaking
  const priorityOrder = [...orderedArrival].sort(compareRequestsForScheduling);
  const priorityAware = simulatePolicy('Priority-Aware', priorityOrder, maxQuota);

  return {
    isSimulationNote:
      'Counterfactual Policy Simulation: Both FIFO and Priority-Aware policies are evaluated deterministically against the exact same recorded workload and quota budget.',
    budgetUsed: maxQuota,
    workloadSize: orderedArrival.length,
    fifo,
    priorityAware,
    deltas: {
      highPrioritySuccessGainPct: Number(
        (priorityAware.highPrioritySuccessRatePct - fifo.highPrioritySuccessRatePct).toFixed(2)
      ),
      highPriorityWaitReductionMs: Number(
        (fifo.highPriorityAvgWaitMs - priorityAware.highPriorityAvgWaitMs).toFixed(2)
      ),
      quotaUtilizationDiffPct: Number(
        (priorityAware.quotaUtilizationPct - fifo.quotaUtilizationPct).toFixed(2)
      ),
    },
  };
}

function simulatePolicy(
  policyName: 'FIFO' | 'Priority-Aware',
  orderedRequests: ApiRequest[],
  maxQuota: number
): PolicyMetrics {
  let remaining = maxQuota;
  let completedCount = 0;
  let deferredCount = 0;
  let highPriorityTotal = 0;
  let highPriorityCompleted = 0;
  let totalWaitMs = 0;
  let highPriorityWaitMs = 0;
  let cumulativeClock = 0;
  const serviceTimePerReqMs = 120;

  for (const req of orderedRequests) {
    if (req.assigned_priority === 'High') {
      highPriorityTotal += 1;
    }

    if (remaining >= req.quota_cost) {
      remaining -= req.quota_cost;
      completedCount += 1;
      const waitMs = cumulativeClock;
      cumulativeClock += serviceTimePerReqMs;
      totalWaitMs += waitMs;

      if (req.assigned_priority === 'High') {
        highPriorityCompleted += 1;
        highPriorityWaitMs += waitMs;
      }
    } else {
      deferredCount += 1;
    }
  }

  const total = orderedRequests.length;
  const quotaConsumed = maxQuota - remaining;

  return {
    policyName,
    totalWorkloadRequests: total,
    completedCount,
    deferredCount,
    highPriorityTotal,
    highPriorityCompleted,
    highPrioritySuccessRatePct:
      highPriorityTotal > 0 ? Number(((highPriorityCompleted / highPriorityTotal) * 100).toFixed(2)) : 100,
    overallSuccessRatePct: total > 0 ? Number(((completedCount / total) * 100).toFixed(2)) : 100,
    quotaConsumed: Number(quotaConsumed.toFixed(2)),
    quotaUtilizationPct: maxQuota > 0 ? Number(((quotaConsumed / maxQuota) * 100).toFixed(2)) : 0,
    avgSimulatedWaitMs: completedCount > 0 ? Number((totalWaitMs / completedCount).toFixed(1)) : 0,
    highPriorityAvgWaitMs:
      highPriorityCompleted > 0
        ? Number((highPriorityWaitMs / highPriorityCompleted).toFixed(1))
        : 0,
  };
}
