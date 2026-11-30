import { ApiRequest, QuotaConfiguration, QuotaUsageEvent } from '../types';
import { calculateMeanRequestRate } from './statistics';
import { poissonAtLeast, generatePoissonCurve, PoissonDistributionPoint } from './poisson';
import {
  expectedInterArrivalTime,
  exponentialCdf,
  generateExponentialCurve,
  ExponentialCurvePoint,
} from './exponential';

export interface ForecastProjectionPoint {
  minuteOffset: number;
  label: string;
  historicalConsumed?: number;
  projectedConsumed?: number;
  maxQuota: number;
}

export interface QuotaForecastResult {
  maxQuota: number;
  consumedQuota: number;
  remainingQuota: number;
  utilizationPct: number;
  observationWindowMinutes: number;
  horizonMinutes: number;
  requestRatePerMin: number; // lambda
  avgQuotaCostPerRequest: number;
  recentBurnRatePerMin: number; // Consumed Quota Units in window / Observation Time
  rateBasedBurnRatePerMin: number; // lambda * avgQuotaCostPerRequest
  estimatedExhaustionMinutesByBurnRate: number | null;
  estimatedExhaustionMinutesByRateModel: number | null;
  predictedExhaustionTimestamp: number | null;
  expectedRequestsInHorizon: number;
  expectedQuotaConsumptionInHorizon: number;
  requestsNeededToExhaust: number;
  exhaustionProbabilityInHorizon: number; // P(X >= requestsNeededToExhaust) under Poisson approximation
  expectedInterArrivalMinutes: number | null;
  nextRequestWithin1MinProb: number;
  poissonCurve: PoissonDistributionPoint[];
  exponentialCurve: ExponentialCurvePoint[];
  projectionSeries: ForecastProjectionPoint[];
  assumptions: string[];
  approximationNote: string;
}

export function calculateRemainingQuota(maxQuota: number, consumedQuota: number): number {
  return Math.max(0, maxQuota - consumedQuota);
}

export function calculateUtilizationPct(maxQuota: number, consumedQuota: number): number {
  if (maxQuota <= 0) return 0;
  return Math.min(100, Math.max(0, (consumedQuota / maxQuota) * 100));
}

export function calculateExhaustionTimeMinutes(
  remainingQuota: number,
  burnRatePerMin: number
): number | null {
  if (remainingQuota <= 0) return 0;
  if (burnRatePerMin <= 0) return null;
  return remainingQuota / burnRatePerMin;
}

export function computeQuotaForecast(
  quotaConfig: QuotaConfiguration,
  requests: ApiRequest[],
  usageEvents: QuotaUsageEvent[],
  observationWindowMinutes: number,
  horizonMinutes: number,
  nowMs: number = Date.now()
): QuotaForecastResult {
  const windowMinutes = Math.max(1, observationWindowMinutes);
  const horizon = Math.max(1, horizonMinutes);
  const windowStart = nowMs - windowMinutes * 60_000;

  const maxQuota = quotaConfig.max_quota;
  const consumedQuota = quotaConfig.consumed_quota;
  const remainingQuota = calculateRemainingQuota(maxQuota, consumedQuota);
  const utilizationPct = calculateUtilizationPct(maxQuota, consumedQuota);

  const recentRequests = requests.filter((r) => r.timestamp >= windowStart && r.timestamp <= nowMs);
  const recentUsageEvents = usageEvents.filter(
    (e) => e.timestamp >= windowStart && e.timestamp <= nowMs
  );

  const lambda = calculateMeanRequestRate(recentRequests.length, windowMinutes);

  // Average quota cost per request (from recent requests, or all requests, or fallback 5)
  const costSource = recentRequests.length > 0 ? recentRequests : requests;
  const avgQuotaCostPerRequest =
    costSource.length > 0
      ? costSource.reduce((sum, r) => sum + r.quota_cost, 0) / costSource.length
      : 5;

  // Burn rate from actual quota_usage_events in the observation window
  const recentConsumedUnits = recentUsageEvents.reduce((sum, e) => sum + e.quota_units, 0);
  const recentBurnRatePerMin = recentConsumedUnits / windowMinutes;
  const rateBasedBurnRatePerMin = lambda * avgQuotaCostPerRequest;

  // Prefer observed burn rate when usage events exist, else rate-based burn rate
  const effectiveBurnRate =
    recentBurnRatePerMin > 0 ? recentBurnRatePerMin : rateBasedBurnRatePerMin;

  const estimatedExhaustionMinutesByBurnRate = calculateExhaustionTimeMinutes(
    remainingQuota,
    recentBurnRatePerMin
  );
  const estimatedExhaustionMinutesByRateModel = calculateExhaustionTimeMinutes(
    remainingQuota,
    rateBasedBurnRatePerMin
  );

  const effectiveEtaMinutes = calculateExhaustionTimeMinutes(remainingQuota, effectiveBurnRate);
  const predictedExhaustionTimestamp =
    effectiveEtaMinutes !== null ? nowMs + Math.round(effectiveEtaMinutes * 60_000) : null;

  const expectedRequestsInHorizon = lambda * horizon;
  const expectedQuotaConsumptionInHorizon = expectedRequestsInHorizon * avgQuotaCostPerRequest;

  // Poisson approximation for exhaustion probability:
  // Number of average-cost requests needed to exhaust remaining quota
  const requestsNeededToExhaust =
    remainingQuota <= 0
      ? 0
      : Math.max(1, Math.ceil(remainingQuota / Math.max(0.01, avgQuotaCostPerRequest)));

  const exhaustionProbabilityInHorizon =
    remainingQuota <= 0 ? 1 : poissonAtLeast(lambda, horizon, requestsNeededToExhaust);

  const expectedInterArrivalMinutes = expectedInterArrivalTime(lambda);
  const nextRequestWithin1MinProb = exponentialCdf(lambda, 1);

  const poissonCurve = generatePoissonCurve(lambda, horizon);
  const exponentialCurve = generateExponentialCurve(lambda);

  // Build historical vs projected usage series
  const projectionSeries: ForecastProjectionPoint[] = [];
  const histSteps = 6;
  const histStepMin = Math.max(1, Math.floor(windowMinutes / histSteps));
  for (let i = histSteps; i >= 1; i--) {
    const tEnd = nowMs - i * histStepMin * 60_000;
    const consumedAfter = usageEvents
      .filter((e) => e.timestamp > tEnd && e.timestamp <= nowMs)
      .reduce((sum, e) => sum + e.quota_units, 0);
    const histVal = Math.max(0, consumedQuota - consumedAfter);
    const d = new Date(tEnd);
    projectionSeries.push({
      minuteOffset: -i * histStepMin,
      label: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
      historicalConsumed: Number(histVal.toFixed(2)),
      maxQuota,
    });
  }

  // Current point ("Now")
  const nowDate = new Date(nowMs);
  projectionSeries.push({
    minuteOffset: 0,
    label: `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')} (Now)`,
    historicalConsumed: Number(consumedQuota.toFixed(2)),
    projectedConsumed: Number(consumedQuota.toFixed(2)),
    maxQuota,
  });

  // Future horizon points
  const futSteps = 6;
  const futStepMin = horizon / futSteps;
  for (let i = 1; i <= futSteps; i++) {
    const offset = i * futStepMin;
    const tFut = nowMs + offset * 60_000;
    const d = new Date(tFut);
    const projected = Math.min(maxQuota * 1.15, consumedQuota + effectiveBurnRate * offset);
    projectionSeries.push({
      minuteOffset: Number(offset.toFixed(1)),
      label: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
      projectedConsumed: Number(projected.toFixed(2)),
      maxQuota,
    });
  }

  return {
    maxQuota,
    consumedQuota,
    remainingQuota,
    utilizationPct,
    observationWindowMinutes: windowMinutes,
    horizonMinutes: horizon,
    requestRatePerMin: lambda,
    avgQuotaCostPerRequest,
    recentBurnRatePerMin,
    rateBasedBurnRatePerMin,
    estimatedExhaustionMinutesByBurnRate,
    estimatedExhaustionMinutesByRateModel,
    predictedExhaustionTimestamp,
    expectedRequestsInHorizon,
    expectedQuotaConsumptionInHorizon,
    requestsNeededToExhaust,
    exhaustionProbabilityInHorizon,
    expectedInterArrivalMinutes,
    nextRequestWithin1MinProb,
    poissonCurve,
    exponentialCurve,
    projectionSeries,
    assumptions: [
      `Stationary arrival rate λ = ${lambda.toFixed(3)} req/min estimated over the last ${windowMinutes} minutes.`,
      'API request arrivals follow a homogeneous Poisson process with independent, memoryless Exponential inter-arrival times.',
      `Exhaustion-time ETA uses observed quota burn rate (${recentBurnRatePerMin.toFixed(2)} units/min) and rate × avg cost (${rateBasedBurnRatePerMin.toFixed(2)} units/min).`,
    ],
    approximationNote:
      'Because individual requests carry variable quota costs, the Poisson count model approximates quota exhaustion by converting remaining quota into equivalent average-cost requests k* = ⌈Remaining Quota / Avg Quota Cost⌉, while ETA uses the exact observed quota-unit burn rate.',
  };
}
