import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { AlertTriangle, Clock, Flame, TrendingUp, Info } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Card, CardContent, CardHeader, Select } from '@/components/ui/primitives';
import { formatDateTime, formatDurationMinutes } from '@/lib/utils';

const TOOLTIP_STYLE = {
  backgroundColor: '#0a1222',
  borderColor: '#1e293b',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#ffffff',
};

const TOOLTIP_ITEM_STYLE = { color: '#ffffff' };
const TOOLTIP_LABEL_STYLE = { color: '#ffffff' };

const HORIZONS = [
  { label: '5 minutes', value: 5 },
  { label: '15 minutes', value: 15 },
  { label: '30 minutes', value: 30 },
  { label: '1 hour', value: 60 },
  { label: '6 hours', value: 360 },
  { label: '24 hours', value: 1440 },
];

export function QuotaForecastingPage({ refreshTrigger }: { refreshTrigger: number }) {
  const [horizon, setHorizon] = useState(30);
  const [forecast, setForecast] = useState<any>(null);

  const load = useCallback(async () => {
    const res = await api.getForecasting(horizon);
    setForecast(res.forecast);
  }, [horizon]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  if (!forecast) {
    return <div className="p-8 text-center text-sm text-slate-400">Computing statistical forecast...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Header & Horizon Selector */}
      <Card>
        <CardHeader
          title="Module 2 — API Quota Exhaustion Forecasting"
          subtitle="Poisson request count modeling + Exponential inter-arrival analysis + Observed quota burn-rate ETA"
          action={
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Forecasting Horizon:</span>
              <Select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
                {HORIZONS.map((h) => (
                  <option key={h.value} value={h.value}>
                    {h.label}
                  </option>
                ))}
              </Select>
            </div>
          }
        />
        <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-navy-950/80 border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400">Remaining / Max Quota</div>
            <div className="mt-1 text-lg font-bold text-emerald-400">
              {forecast.remainingQuota.toFixed(1)}{' '}
              <span className="text-xs font-normal text-slate-400">/ {forecast.maxQuota}</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Utilization: {forecast.utilizationPct.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-lg bg-navy-950/80 border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400 flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-amber-400" /> Recent Burn Rate
            </div>
            <div className="mt-1 text-lg font-bold text-amber-400">
              {forecast.recentBurnRatePerMin.toFixed(2)} <span className="text-xs font-normal">u/min</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              λ×AvgCost: {forecast.rateBasedBurnRatePerMin.toFixed(2)} u/min (Avg {forecast.avgQuotaCostPerRequest.toFixed(1)}u)
            </div>
          </div>

          <div className="rounded-lg bg-navy-950/80 border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400 flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-electric-400" /> Predicted Exhaustion ETA
            </div>
            <div className="mt-1 text-lg font-bold text-white">
              {formatDurationMinutes(
                forecast.estimatedExhaustionMinutesByBurnRate ??
                  forecast.estimatedExhaustionMinutesByRateModel
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {forecast.predictedExhaustionTimestamp
                ? formatDateTime(forecast.predictedExhaustionTimestamp)
                : 'No active burn'}
            </div>
          </div>

          <div className="rounded-lg bg-navy-950/80 border border-slate-800 p-3.5">
            <div className="text-[11px] text-slate-400 flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5 text-rose-400" /> P(Exhaustion in {horizon}m)
            </div>
            <div className="mt-1 text-lg font-bold text-rose-400">
              {(forecast.exhaustionProbabilityInHorizon * 100).toFixed(2)}%
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              P(X ≥ {forecast.requestsNeededToExhaust} reqs) · E[N]={forecast.expectedRequestsInHorizon.toFixed(1)}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Historical vs Projected Usage Chart */}
      <Card>
        <CardHeader
          title={`Historical vs Projected Quota Usage (Horizon: ${horizon} min)`}
          subtitle="Solid green = actual recorded quota events; dashed amber = projected burn trajectory"
        />
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={forecast.projectionSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" stroke="#64748b" fontSize={10} />
              <YAxis stroke="#64748b" fontSize={11} />
              <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <ReferenceLine
                y={forecast.maxQuota}
                stroke="#ef4444"
                strokeDasharray="4 4"
                label={{ value: 'Max Quota Limit', fill: '#ef4444', fontSize: 10 }}
              />
              <Line
                type="monotone"
                dataKey="historicalConsumed"
                name="Historical Consumed"
                stroke="#22c55e"
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
              <Line
                type="monotone"
                dataKey="projectedConsumed"
                name="Projected Consumed"
                stroke="#f59e0b"
                strokeDasharray="5 5"
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Poisson & Exponential Curves */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={`Poisson Request Count Distribution (λt = ${(forecast.requestRatePerMin * horizon).toFixed(2)})`}
            subtitle={`P(X = k) for incoming API requests in the next ${horizon} minutes`}
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forecast.poissonCurve}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="k" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Bar dataKey="pmf" name="P(X = k)" fill="#3b82f6" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Exponential Inter-Arrival Time Distribution"
            subtitle={`E[T] = 1/λ = ${
              forecast.expectedInterArrivalMinutes
                ? `${(forecast.expectedInterArrivalMinutes * 60).toFixed(1)}s`
                : '—'
            } · P(next req ≤ 1m) = ${(forecast.nextRequestWithin1MinProb * 100).toFixed(1)}%`}
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecast.exponentialCurve}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="t" stroke="#64748b" fontSize={11} unit="m" />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Area
                  type="monotone"
                  dataKey="cdf"
                  name="CDF F(t) = 1 - e^(-λt)"
                  stroke="#22c55e"
                  fill="#22c55e"
                  fillOpacity={0.15}
                />
                <Area
                  type="monotone"
                  dataKey="pdf"
                  name="PDF f(t) = λe^(-λt)"
                  stroke="#60a5fa"
                  fill="#60a5fa"
                  fillOpacity={0.15}
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Model Assumptions & Approximation Note */}
      <Card>
        <CardHeader title="Forecasting Assumptions & Approximation Notes" />
        <CardContent className="space-y-2.5 text-xs text-slate-300">
          <div className="flex items-start gap-2 rounded-lg bg-electric-500/10 border border-electric-500/30 p-3">
            <Info className="h-4 w-4 text-electric-400 shrink-0 mt-0.5" />
            <p>{forecast.approximationNote}</p>
          </div>
          <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 p-3">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong>Memoryless Property (Exponential Inter-Arrivals):</strong>{' '}
              P(T &gt; s + t | T &gt; s) = P(T &gt; t). The waiting time until the next API request
              depends only on λ and not on how long it has been since the previous request. The
              Exponential distribution models inter-arrival times, while total quota exhaustion uses
              Poisson request counts and observed quota-unit burn rates.
            </div>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-slate-400">
            {forecast.assumptions.map((a: string, i: number) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
