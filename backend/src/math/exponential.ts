/**
 * Exponential Probability Density Function:
 * f(t) = lambda * e^(-lambda * t), for t >= 0
 */
export function exponentialPdf(lambdaPerMin: number, tMinutes: number): number {
  if (lambdaPerMin <= 0 || tMinutes < 0) return 0;
  return lambdaPerMin * Math.exp(-lambdaPerMin * tMinutes);
}

/**
 * Exponential Cumulative Distribution Function:
 * F(t) = P(T <= t) = 1 - e^(-lambda * t), for t >= 0
 */
export function exponentialCdf(lambdaPerMin: number, tMinutes: number): number {
  if (lambdaPerMin <= 0 || tMinutes < 0) return 0;
  return 1 - Math.exp(-lambdaPerMin * tMinutes);
}

/**
 * Expected inter-arrival waiting time:
 * E[T] = 1 / lambda (in minutes)
 */
export function expectedInterArrivalTime(lambdaPerMin: number): number | null {
  if (lambdaPerMin <= 0) return null;
  return 1 / lambdaPerMin;
}

export interface ExponentialCurvePoint {
  t: number; // minutes
  pdf: number;
  cdf: number;
}

export function generateExponentialCurve(
  lambdaPerMin: number,
  maxPoints: number = 30
): ExponentialCurvePoint[] {
  const meanWait = lambdaPerMin > 0 ? 1 / lambdaPerMin : 1;
  const maxT = Math.max(0.5, meanWait * 4);
  const step = maxT / maxPoints;
  const points: ExponentialCurvePoint[] = [];

  for (let i = 0; i <= maxPoints; i++) {
    const t = Number((i * step).toFixed(4));
    points.push({
      t,
      pdf: exponentialPdf(lambdaPerMin, t),
      cdf: exponentialCdf(lambdaPerMin, t),
    });
  }
  return points;
}
