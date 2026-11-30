"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.poissonPmf = poissonPmf;
exports.poissonCdf = poissonCdf;
exports.poissonExceedance = poissonExceedance;
exports.poissonAtLeast = poissonAtLeast;
exports.generatePoissonCurve = generatePoissonCurve;
/**
 * Log-factorial using Stirling/exact sum to avoid floating point overflow for large k.
 */
function logFactorial(k) {
    if (k <= 1)
        return 0;
    let sum = 0;
    for (let i = 2; i <= k; i++) {
        sum += Math.log(i);
    }
    return sum;
}
/**
 * Poisson Probability Mass Function:
 * P(X = k) = (e^(-lambda*t) * (lambda*t)^k) / k!
 */
function poissonPmf(lambdaPerMin, timeMinutes, k) {
    if (k < 0 || !Number.isInteger(k))
        return 0;
    const mu = lambdaPerMin * timeMinutes;
    if (mu <= 0)
        return k === 0 ? 1 : 0;
    const logP = -mu + k * Math.log(mu) - logFactorial(k);
    const p = Math.exp(logP);
    return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
}
/**
 * Poisson Cumulative Distribution Function: P(X <= k)
 */
function poissonCdf(lambdaPerMin, timeMinutes, k) {
    if (k < 0)
        return 0;
    const maxK = Math.floor(k);
    const mu = lambdaPerMin * timeMinutes;
    if (mu <= 0)
        return 1;
    // Sum PMF from 0..maxK; cap iteration for extreme mu to normal approx if > 2000
    if (maxK > 2000) {
        return normalApproxCdf(maxK + 0.5, mu, Math.sqrt(mu));
    }
    let sum = 0;
    for (let i = 0; i <= maxK; i++) {
        sum += poissonPmf(lambdaPerMin, timeMinutes, i);
    }
    return Math.min(1, Math.max(0, sum));
}
/**
 * Probability of exceeding a threshold: P(X > k) = 1 - P(X <= k)
 */
function poissonExceedance(lambdaPerMin, timeMinutes, k) {
    return Math.max(0, Math.min(1, 1 - poissonCdf(lambdaPerMin, timeMinutes, k)));
}
/**
 * Probability of reaching or exceeding k: P(X >= k) = 1 - P(X <= k - 1)
 */
function poissonAtLeast(lambdaPerMin, timeMinutes, k) {
    if (k <= 0)
        return 1;
    return Math.max(0, Math.min(1, 1 - poissonCdf(lambdaPerMin, timeMinutes, k - 1)));
}
function normalApproxCdf(x, mean, stdDev) {
    if (stdDev <= 0)
        return x >= mean ? 1 : 0;
    const z = (x - mean) / (stdDev * Math.SQRT2);
    // Abramowitz & Stegun erf approximation
    const t = 1 / (1 + 0.3275911 * Math.abs(z));
    const poly = t *
        (0.254829592 +
            t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    const erf = 1 - poly * Math.exp(-z * z);
    return 0.5 * (1 + (z >= 0 ? erf : -erf));
}
function generatePoissonCurve(lambdaPerMin, timeMinutes, maxPoints = 35) {
    const mu = lambdaPerMin * timeMinutes;
    const center = Math.max(5, Math.round(mu));
    const spread = Math.max(10, Math.ceil(4 * Math.sqrt(Math.max(1, mu))));
    const startK = Math.max(0, center - spread);
    const endK = Math.max(startK + 15, center + spread);
    const step = Math.max(1, Math.ceil((endK - startK) / maxPoints));
    const points = [];
    for (let k = startK; k <= endK; k += step) {
        points.push({
            k,
            pmf: poissonPmf(lambdaPerMin, timeMinutes, k),
            cdf: poissonCdf(lambdaPerMin, timeMinutes, k),
        });
    }
    return points;
}
