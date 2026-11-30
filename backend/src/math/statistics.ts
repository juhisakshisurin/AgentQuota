import { ApiRequest } from '../types';

export interface BucketStats {
  bucketStart: number;
  bucketLabel: string;
  count: number;
  quotaUnits: number;
}

export interface StatisticalSummary {
  totalRequests: number;
  observationWindowMinutes: number;
  meanRequestRatePerMin: number; // lambda = N / T
  expectedRequestCount: number; // E[N(t)] = lambda * t
  observedRequestCount: number;
  meanBucketCount: number; // mu per 1-minute bucket
  observedVariance: number; // Var(X) = E[(X - mu)^2]
  observedStdDev: number;
  theoreticalPoissonVariance: number; // Var[N(t)] = lambda * t (for t = observationWindowMinutes)
  theoreticalPerBucketPoissonVariance: number; // lambda * 1 min
  dispersionIndex: number; // observedVariance / theoreticalPerBucketPoissonVariance
  peakPeriods: BucketStats[];
  buckets: BucketStats[];
  explanations: {
    meanRate: { formula: string; substituted: string; value: number; unit: string };
    expectedCount: { formula: string; substituted: string; value: number; unit: string };
    observedVariance: { formula: string; substituted: string; value: number; unit: string };
    poissonVariance: { formula: string; substituted: string; value: number; unit: string };
  };
}

export function calculateMeanRequestRate(
  totalRequests: number,
  observationTimeMinutes: number
): number {
  if (observationTimeMinutes <= 0 || totalRequests <= 0) return 0;
  return totalRequests / observationTimeMinutes;
}

export function calculateExpectedRequestCount(lambdaPerMin: number, timeMinutes: number): number {
  if (lambdaPerMin <= 0 || timeMinutes <= 0) return 0;
  return lambdaPerMin * timeMinutes;
}

export function calculateVariance(values: number[]): { mean: number; variance: number; stdDev: number } {
  if (values.length === 0) {
    return { mean: 0, variance: 0, stdDev: 0 };
  }
  const n = values.length;
  const mean = values.reduce((acc, v) => acc + v, 0) / n;
  const squaredDiffs = values.map((v) => Math.pow(v - mean, 2));
  const variance = squaredDiffs.reduce((acc, v) => acc + v, 0) / n;
  return {
    mean,
    variance,
    stdDev: Math.sqrt(variance),
  };
}

export function computeStatisticalSummary(
  requests: ApiRequest[],
  observationWindowMinutes: number,
  nowMs: number = Date.now(),
  forecastHorizonMinutes: number = observationWindowMinutes
): StatisticalSummary {
  const windowMinutes = Math.max(1, observationWindowMinutes);
  const windowStart = nowMs - windowMinutes * 60_000;
  const inWindow = requests.filter((r) => r.timestamp >= windowStart && r.timestamp <= nowMs);

  const totalRequests = inWindow.length;
  const lambda = calculateMeanRequestRate(totalRequests, windowMinutes);
  const expectedForHorizon = calculateExpectedRequestCount(lambda, forecastHorizonMinutes);

  // Build 1-minute buckets across the observation window
  const bucketMap = new Map<number, { count: number; quotaUnits: number }>();
  const startMinute = Math.floor(windowStart / 60_000) * 60_000;
  for (let i = 0; i < windowMinutes; i++) {
    const bStart = startMinute + i * 60_000;
    bucketMap.set(bStart, { count: 0, quotaUnits: 0 });
  }

  for (const req of inWindow) {
    const bStart = Math.floor(req.timestamp / 60_000) * 60_000;
    const existing = bucketMap.get(bStart);
    if (existing) {
      existing.count += 1;
      existing.quotaUnits += req.quota_cost;
    } else {
      bucketMap.set(bStart, { count: 1, quotaUnits: req.quota_cost });
    }
  }

  const buckets: BucketStats[] = Array.from(bucketMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([bucketStart, data]) => {
      const d = new Date(bucketStart);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return {
        bucketStart,
        bucketLabel: `${hh}:${mm}`,
        count: data.count,
        quotaUnits: data.quotaUnits,
      };
    });

  const counts = buckets.map((b) => b.count);
  const { mean: meanBucketCount, variance: observedVariance, stdDev: observedStdDev } =
    calculateVariance(counts);

  const theoreticalPerBucketPoissonVariance = lambda * 1; // 1-minute bucket
  const theoreticalPoissonVariance = lambda * forecastHorizonMinutes;
  const dispersionIndex =
    theoreticalPerBucketPoissonVariance > 0
      ? observedVariance / theoreticalPerBucketPoissonVariance
      : 0;

  const peakPeriods = [...buckets]
    .filter((b) => b.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    totalRequests,
    observationWindowMinutes: windowMinutes,
    meanRequestRatePerMin: lambda,
    expectedRequestCount: expectedForHorizon,
    observedRequestCount: totalRequests,
    meanBucketCount,
    observedVariance,
    observedStdDev,
    theoreticalPoissonVariance,
    theoreticalPerBucketPoissonVariance,
    dispersionIndex,
    peakPeriods,
    buckets,
    explanations: {
      meanRate: {
        formula: 'λ = Total Requests / Total Observation Time',
        substituted: `λ = ${totalRequests} / ${windowMinutes} min`,
        value: lambda,
        unit: 'req/min',
      },
      expectedCount: {
        formula: 'E[N(t)] = λ × t',
        substituted: `E[N(${forecastHorizonMinutes})] = ${lambda.toFixed(4)} × ${forecastHorizonMinutes}`,
        value: expectedForHorizon,
        unit: 'requests',
      },
      observedVariance: {
        formula: 'Var(X) = E[(X − μ)²] = (1/n) Σ (xᵢ − μ)²',
        substituted: `Var(X) across ${buckets.length} 1-min buckets (μ = ${meanBucketCount.toFixed(3)})`,
        value: observedVariance,
        unit: 'req²/min²',
      },
      poissonVariance: {
        formula: 'Var[N(t)] = λ × t',
        substituted: `Var[N(${forecastHorizonMinutes})] = ${lambda.toFixed(4)} × ${forecastHorizonMinutes}`,
        value: theoreticalPoissonVariance,
        unit: 'requests²',
      },
    },
  };
}
