"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exponentialPdf = exponentialPdf;
exports.exponentialCdf = exponentialCdf;
exports.expectedInterArrivalTime = expectedInterArrivalTime;
exports.generateExponentialCurve = generateExponentialCurve;
/**
 * Exponential Probability Density Function:
 * f(t) = lambda * e^(-lambda * t), for t >= 0
 */
function exponentialPdf(lambdaPerMin, tMinutes) {
    if (lambdaPerMin <= 0 || tMinutes < 0)
        return 0;
    return lambdaPerMin * Math.exp(-lambdaPerMin * tMinutes);
}
/**
 * Exponential Cumulative Distribution Function:
 * F(t) = P(T <= t) = 1 - e^(-lambda * t), for t >= 0
 */
function exponentialCdf(lambdaPerMin, tMinutes) {
    if (lambdaPerMin <= 0 || tMinutes < 0)
        return 0;
    return 1 - Math.exp(-lambdaPerMin * tMinutes);
}
/**
 * Expected inter-arrival waiting time:
 * E[T] = 1 / lambda (in minutes)
 */
function expectedInterArrivalTime(lambdaPerMin) {
    if (lambdaPerMin <= 0)
        return null;
    return 1 / lambdaPerMin;
}
function generateExponentialCurve(lambdaPerMin, maxPoints = 30) {
    const meanWait = lambdaPerMin > 0 ? 1 / lambdaPerMin : 1;
    const maxT = Math.max(0.5, meanWait * 4);
    const step = maxT / maxPoints;
    const points = [];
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
