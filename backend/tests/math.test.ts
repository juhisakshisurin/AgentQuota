import { describe, it, expect } from 'vitest';
import {
  calculateMeanRequestRate,
  calculateExpectedRequestCount,
  calculateVariance,
} from '../src/math/statistics';
import { poissonPmf, poissonCdf, poissonExceedance } from '../src/math/poisson';
import {
  exponentialPdf,
  exponentialCdf,
  expectedInterArrivalTime,
} from '../src/math/exponential';
import {
  calculateRemainingQuota,
  calculateUtilizationPct,
  calculateExhaustionTimeMinutes,
} from '../src/math/forecasting';

describe('Module 1 & 2 Mathematical Calculations', () => {
  it('1. calculates mean request rate accurately (lambda = N / T)', () => {
    expect(calculateMeanRequestRate(60, 15)).toBeCloseTo(4.0, 6);
    expect(calculateMeanRequestRate(0, 15)).toBe(0);
    expect(calculateMeanRequestRate(10, 0)).toBe(0);
  });

  it('2. calculates expected request count accurately (E[N(t)] = lambda * t)', () => {
    const lambda = calculateMeanRequestRate(30, 10); // 3 req/min
    expect(calculateExpectedRequestCount(lambda, 20)).toBeCloseTo(60, 6);
    expect(calculateExpectedRequestCount(0, 20)).toBe(0);
  });

  it('3. calculates observed variance accurately (Var(X) = E[(X - mu)^2])', () => {
    const { mean, variance, stdDev } = calculateVariance([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(mean).toBeCloseTo(5.0, 6);
    expect(variance).toBeCloseTo(4.0, 6);
    expect(stdDev).toBeCloseTo(2.0, 6);
    expect(calculateVariance([]).variance).toBe(0);
  });

  it('4. calculates Poisson PMF, CDF, and exceedance accurately', () => {
    // lambda = 2 req/min, t = 1 min => mu = 2
    // P(X = 3) = e^-2 * 2^3 / 3! = 0.135335 * 8 / 6 = 0.180447
    const pmf3 = poissonPmf(2, 1, 3);
    expect(pmf3).toBeCloseTo(0.180447, 5);

    const cdf2 = poissonCdf(2, 1, 2); // P(X<=2) = e^-2 * (1 + 2 + 2) = 5 * e^-2 = 0.676676
    expect(cdf2).toBeCloseTo(0.676676, 5);

    const exceed2 = poissonExceedance(2, 1, 2);
    expect(exceed2).toBeCloseTo(1 - 0.676676, 5);
  });

  it('5. calculates Exponential PDF, CDF, and expected waiting time accurately', () => {
    const lambda = 2; // 2 req/min
    expect(expectedInterArrivalTime(lambda)).toBeCloseTo(0.5, 6);
    // f(0.5) = 2 * e^(-1) = 0.73575888
    expect(exponentialPdf(lambda, 0.5)).toBeCloseTo(0.73575888, 5);
    // F(0.5) = 1 - e^(-1) = 0.63212056
    expect(exponentialCdf(lambda, 0.5)).toBeCloseTo(0.63212056, 5);
    expect(expectedInterArrivalTime(0)).toBeNull();
  });

  it('6. calculates remaining quota and utilization percentage without negative values', () => {
    expect(calculateRemainingQuota(1000, 350)).toBe(650);
    expect(calculateRemainingQuota(1000, 1200)).toBe(0);
    expect(calculateUtilizationPct(1000, 250)).toBeCloseTo(25, 6);
  });

  it('7. calculates quota exhaustion time accurately', () => {
    // 300 units remaining at 15 units/min => 20 minutes
    expect(calculateExhaustionTimeMinutes(300, 15)).toBeCloseTo(20, 6);
    expect(calculateExhaustionTimeMinutes(0, 15)).toBe(0);
    expect(calculateExhaustionTimeMinutes(300, 0)).toBeNull();
  });
});
