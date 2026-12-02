import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Calculator, Sigma } from 'lucide-react';
import { api } from '@/lib/api';
import { AgentWithStats } from '@/types';
import { Badge, Card, CardContent, CardHeader, Input } from '@/components/ui/primitives';

const TOOLTIP_STYLE = {
  backgroundColor: '#0a1222',
  borderColor: '#1e293b',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#ffffff',
};

const TOOLTIP_ITEM_STYLE = { color: '#ffffff' };
const TOOLTIP_LABEL_STYLE = { color: '#ffffff' };

function logFactorial(k: number): number {
  let s = 0;
  for (let i = 2; i <= k; i++) s += Math.log(i);
  return s;
}

function calcPoissonPmf(lambda: number, t: number, k: number): number {
  const mu = lambda * t;
  if (k < 0 || !Number.isInteger(k)) return 0;
  if (mu <= 0) return k === 0 ? 1 : 0;
  return Math.exp(-mu + k * Math.log(mu) - logFactorial(k));
}

export function StatisticalAnalyticsPage({ refreshTrigger }: { refreshTrigger: number }) {
  const [summary, setSummary] = useState<any>(null);
  const [agents, setAgents] = useState<AgentWithStats[]>([]);

  // Interactive Calculator Inputs
  const [calcTotalReqs, setCalcTotalReqs] = useState(45);
  const [calcObsTime, setCalcObsTime] = useState(15);
  const [calcHorizonT, setCalcHorizonT] = useState(10);
  const [calcK, setCalcK] = useState(30);
  const [calcExpT, setCalcExpT] = useState(0.5);
  const [calcVarianceSeries, setCalcVarianceSeries] = useState('2, 4, 3, 5, 1, 3, 6, 2');

  const load = useCallback(async () => {
    const res = await api.getStatistics();
    setSummary(res.summary);
    setAgents(res.agents);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  // Interactive calculations
  const calcLambda = calcObsTime > 0 ? calcTotalReqs / calcObsTime : 0;
  const calcExpected = calcLambda * calcHorizonT;
  const calcPoissonVar = calcLambda * calcHorizonT;
  const calcPmfVal = calcPoissonPmf(calcLambda, calcHorizonT, Math.max(0, Math.floor(calcK)));
  let calcCdfVal = 0;
  for (let i = 0; i <= Math.min(500, Math.max(0, Math.floor(calcK))); i++) {
    calcCdfVal += calcPoissonPmf(calcLambda, calcHorizonT, i);
  }
  calcCdfVal = Math.min(1, calcCdfVal);
  const calcExceedVal = Math.max(0, 1 - calcCdfVal);

  const expPdfVal = calcLambda > 0 && calcExpT >= 0 ? calcLambda * Math.exp(-calcLambda * calcExpT) : 0;
  const expCdfVal = calcLambda > 0 && calcExpT >= 0 ? 1 - Math.exp(-calcLambda * calcExpT) : 0;
  const expMeanWait = calcLambda > 0 ? 1 / calcLambda : null;

  const parsedSeries = useMemo(() => {
    return calcVarianceSeries
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
  }, [calcVarianceSeries]);

  const seriesMean =
    parsedSeries.length > 0 ? parsedSeries.reduce((a, b) => a + b, 0) / parsedSeries.length : 0;
  const seriesVariance =
    parsedSeries.length > 0
      ? parsedSeries.reduce((a, b) => a + Math.pow(b - seriesMean, 2), 0) / parsedSeries.length
      : 0;

  const interactivePoissonChart = useMemo(() => {
    const mu = calcLambda * calcHorizonT;
    const center = Math.max(5, Math.round(mu));
    const spread = Math.max(8, Math.ceil(3.5 * Math.sqrt(Math.max(1, mu))));
    const start = Math.max(0, center - spread);
    const end = center + spread;
    const step = Math.max(1, Math.ceil((end - start) / 28));
    const pts = [];
    for (let k = start; k <= end; k += step) {
      pts.push({ k, pmf: Number(calcPoissonPmf(calcLambda, calcHorizonT, k).toFixed(5)) });
    }
    return pts;
  }, [calcLambda, calcHorizonT]);

  const interactiveExpChart = useMemo(() => {
    const maxT = Math.max(1, (expMeanWait ?? 1) * 4);
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = Number(((i / 24) * maxT).toFixed(3));
      pts.push({
        t,
        pdf: Number((calcLambda * Math.exp(-calcLambda * t)).toFixed(4)),
        cdf: Number((1 - Math.exp(-calcLambda * t)).toFixed(4)),
      });
    }
    return pts;
  }, [calcLambda, expMeanWait]);

  return (
    <div className="space-y-6">
      {/* Measured Live System Statistics (Module 1) */}
      {summary && (
        <Card>
          <CardHeader
            title="Measured System Statistics (From Stored Database Events)"
            subtitle={`Observation window: ${summary.observationWindowMinutes} minutes · Observed requests: ${summary.observedRequestCount}`}
            action={<Badge variant="success">Live DB Telemetry</Badge>}
          />
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {Object.values(summary.explanations).map((exp: any, idx: number) => (
                <div key={idx} className="rounded-lg border border-slate-800 bg-navy-950/80 p-3.5 space-y-1.5">
                  <div className="text-[11px] font-mono text-electric-400">{exp.formula}</div>
                  <div className="text-[11px] text-slate-400">{exp.substituted}</div>
                  <div className="text-xl font-bold text-white">
                    {Number(exp.value).toFixed(4)}{' '}
                    <span className="text-xs font-normal text-slate-400">{exp.unit}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-navy-950/60 p-4">
                <div className="text-xs font-semibold text-white mb-2">
                  Observed Variance vs Theoretical Poisson Variance (Per 1-Min Bucket)
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-400">Observed Var(X)</div>
                    <div className="text-base font-bold text-amber-400">
                      {summary.observedVariance.toFixed(4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Theoretical λ·1</div>
                    <div className="text-base font-bold text-electric-400">
                      {summary.theoreticalPerBucketPoissonVariance.toFixed(4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Dispersion Index</div>
                    <div className="text-base font-bold text-slate-200">
                      {summary.dispersionIndex.toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-navy-950/60 p-4">
                <div className="text-xs font-semibold text-white mb-2">Peak Request Periods</div>
                <div className="flex flex-wrap gap-2">
                  {summary.peakPeriods.length === 0 ? (
                    <span className="text-xs text-slate-400">No peak buckets recorded yet.</span>
                  ) : (
                    summary.peakPeriods.map((p: any) => (
                      <Badge key={p.bucketStart} variant="warning">
                        {p.bucketLabel}: {p.count} reqs ({p.quotaUnits}u)
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Interactive Mathematical Calculators */}
      <Card>
        <CardHeader
          title="Interactive Statistical & Probability Distribution Calculators"
          subtitle="Modify parameters below to inspect exact formulas, substituted values, step-by-step derivations & plots"
          action={
            <Badge variant="info">
              <Calculator className="h-3 w-3" /> Parameter Sandbox
            </Badge>
          }
        />
        <CardContent className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Total Requests (N)</label>
              <Input
                type="number"
                min={0}
                value={calcTotalReqs}
                onChange={(e) => setCalcTotalReqs(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Observation Time (T min)</label>
              <Input
                type="number"
                min={1}
                value={calcObsTime}
                onChange={(e) => setCalcObsTime(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Forecast Interval (t min)</label>
              <Input
                type="number"
                min={1}
                value={calcHorizonT}
                onChange={(e) => setCalcHorizonT(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Target Count (k)</label>
              <Input
                type="number"
                min={0}
                value={calcK}
                onChange={(e) => setCalcK(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Wait Time (t_wait min)</label>
              <Input
                type="number"
                step="0.1"
                min={0}
                value={calcExpT}
                onChange={(e) => setCalcExpT(Number(e.target.value))}
              />
            </div>
          </div>

          {/* Step-by-step derivation cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-navy-950/80 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-electric-400">
                <Sigma className="h-4 w-4" /> Poisson Distribution Derivation
              </div>
              <div className="font-mono text-slate-300">
                1. Mean Rate: λ = N / T = {calcTotalReqs} / {calcObsTime} ={' '}
                <strong className="text-white">{calcLambda.toFixed(4)} req/min</strong>
              </div>
              <div className="font-mono text-slate-300">
                2. Expected Count: E[N(t)] = λt = {calcLambda.toFixed(4)} × {calcHorizonT} ={' '}
                <strong className="text-white">{calcExpected.toFixed(4)}</strong>
              </div>
              <div className="font-mono text-slate-300">
                3. Poisson Variance: Var[N(t)] = λt ={' '}
                <strong className="text-white">{calcPoissonVar.toFixed(4)}</strong>
              </div>
              <div className="font-mono text-slate-300">
                4. PMF P(X = {calcK}) = (e^(-{calcExpected.toFixed(2)}) × {calcExpected.toFixed(2)}^{calcK}) / {calcK}! ={' '}
                <strong className="text-emerald-400">{(calcPmfVal * 100).toFixed(4)}%</strong>
              </div>
              <div className="font-mono text-slate-300">
                5. Exceedance P(X &gt; {calcK}) = 1 − P(X ≤ {calcK}) ={' '}
                <strong className="text-amber-400">{(calcExceedVal * 100).toFixed(4)}%</strong>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-navy-950/80 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <Sigma className="h-4 w-4" /> Exponential Inter-Arrival &amp; Custom Variance
              </div>
              <div className="font-mono text-slate-300">
                1. Expected Wait: E[T] = 1/λ ={' '}
                <strong className="text-white">
                  {expMeanWait !== null ? `${expMeanWait.toFixed(4)} min (${(expMeanWait * 60).toFixed(1)}s)` : '∞'}
                </strong>
              </div>
              <div className="font-mono text-slate-300">
                2. PDF f({calcExpT}) = λe^(-λt) ={' '}
                <strong className="text-white">{expPdfVal.toFixed(4)}</strong>
              </div>
              <div className="font-mono text-slate-300">
                3. CDF P(T ≤ {calcExpT}) = 1 − e^(-λt) ={' '}
                <strong className="text-emerald-400">{(expCdfVal * 100).toFixed(2)}%</strong>
              </div>
              <div className="pt-2 border-t border-slate-800">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Sample Bucket Counts for Variance Var(X) = E[(X − μ)²]:
                </label>
                <Input
                  value={calcVarianceSeries}
                  onChange={(e) => setCalcVarianceSeries(e.target.value)}
                />
                <div className="mt-1.5 font-mono text-slate-300">
                  μ = {seriesMean.toFixed(3)} · Var(X) ={' '}
                  <strong className="text-amber-400">{seriesVariance.toFixed(4)}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Distribution Charts */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="h-60 rounded-lg border border-slate-800 bg-navy-950/60 p-3">
              <div className="text-xs font-medium text-slate-300 mb-2">
                Interactive Poisson PMF (λt = {calcExpected.toFixed(2)})
              </div>
              <ResponsiveContainer width="100%" height="88%">
                <BarChart data={interactivePoissonChart}>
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
            </div>

            <div className="h-60 rounded-lg border border-slate-800 bg-navy-950/60 p-3">
              <div className="text-xs font-medium text-slate-300 mb-2">
                Interactive Exponential PDF &amp; CDF (λ = {calcLambda.toFixed(3)}/min)
              </div>
              <ResponsiveContainer width="100%" height="88%">
                <AreaChart data={interactiveExpChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="t" stroke="#64748b" fontSize={11} unit="m" />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area type="monotone" dataKey="pdf" name="f(t)" stroke="#60a5fa" fill="#60a5fa" fillOpacity={0.2} />
                  <Area type="monotone" dataKey="cdf" name="F(t)" stroke="#22c55e" fill="#22c55e" fillOpacity={0.15} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Agent-wise Request Statistics Table */}
      <Card>
        <CardHeader title="Agent-Wise Statistical Breakdown" />
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <th className="py-2.5 px-4">Agent</th>
                <th className="py-2.5 px-4">Importance</th>
                <th className="py-2.5 px-4">Total Reqs</th>
                <th className="py-2.5 px-4">Completed</th>
                <th className="py-2.5 px-4">Deferred</th>
                <th className="py-2.5 px-4">Consumed Quota</th>
                <th className="py-2.5 px-4">Rate (λ_i req/min)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {agents.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-medium text-white">{a.name}</td>
                  <td className="py-2.5 px-4">{a.importance_score}</td>
                  <td className="py-2.5 px-4">{a.total_requests}</td>
                  <td className="py-2.5 px-4 text-emerald-400">{a.successful_requests}</td>
                  <td className="py-2.5 px-4 text-amber-400">{a.deferred_requests}</td>
                  <td className="py-2.5 px-4 text-sky-300">{a.consumed_quota}u</td>
                  <td className="py-2.5 px-4 font-mono">{a.average_request_rate.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
