import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { GitCompare, Info } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge, Card, CardContent, CardHeader, Input, Button } from '@/components/ui/primitives';

const TOOLTIP_STYLE = {
  backgroundColor: '#0a1222',
  borderColor: '#1e293b',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#ffffff',
};

const TOOLTIP_ITEM_STYLE = { color: '#ffffff' };
const TOOLTIP_LABEL_STYLE = { color: '#ffffff' };

export function SchedulingAnalyticsPage({ refreshTrigger }: { refreshTrigger: number }) {
  const [data, setData] = useState<any>(null);
  const [customBudget, setCustomBudget] = useState<string>('');

  const load = useCallback(async () => {
    const budget = customBudget ? Number(customBudget) : undefined;
    const res = await api.getSchedulingAnalytics(budget);
    setData(res);
  }, [customBudget]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  if (!data) {
    return <div className="p-8 text-center text-sm text-slate-400">Loading scheduling analytics...</div>;
  }

  const { performance, comparison, totalWorkloadCost } = data;
  const { fifo, priorityAware, deltas } = comparison;

  const comparisonChart = [
    {
      metric: 'High-Priority Success (%)',
      FIFO: fifo.highPrioritySuccessRatePct,
      PriorityAware: priorityAware.highPrioritySuccessRatePct,
    },
    {
      metric: 'Overall Success (%)',
      FIFO: fifo.overallSuccessRatePct,
      PriorityAware: priorityAware.overallSuccessRatePct,
    },
    {
      metric: 'Quota Utilization (%)',
      FIFO: fifo.quotaUtilizationPct,
      PriorityAware: priorityAware.quotaUtilizationPct,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Live Scheduling Performance KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        <Card className="p-4">
          <div className="text-[11px] text-slate-400">Total Scheduled</div>
          <div className="mt-1 text-2xl font-bold text-white">{performance.totalScheduled}</div>
          <div className="text-[11px] text-slate-400">{performance.queuedRequests} currently queued</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] text-slate-400">Success Rate</div>
          <div className="mt-1 text-2xl font-bold text-emerald-400">{performance.successRatePct}%</div>
          <div className="text-[11px] text-slate-400">
            {performance.successfulRequests} completed / {performance.deferredRequests} deferred
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] text-slate-400">Avg Waiting Time</div>
          <div className="mt-1 text-2xl font-bold text-sky-400">{performance.avgWaitingTimeMs} ms</div>
          <div className="text-[11px] text-slate-400">Queue-to-dispatch</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] text-slate-400">Avg Processing Time</div>
          <div className="mt-1 text-2xl font-bold text-white">{performance.avgProcessingTimeMs} ms</div>
          <div className="text-[11px] text-slate-400">Execution latency</div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] text-slate-400">Quota Efficiency</div>
          <div className="mt-1 text-2xl font-bold text-amber-400">
            {performance.quotaUtilizationEfficiencyPct}%
          </div>
          <div className="text-[11px] text-slate-400">Of configured max quota</div>
        </Card>
      </div>

      {/* Priority-wise Processing Distribution */}
      <Card>
        <CardHeader
          title="Priority-Wise Processing Distribution"
          subtitle="Breakdown of live stored requests across High, Medium, and Low priority tiers"
        />
        <CardContent className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={performance.priorityBreakdown}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="priority" stroke="#94a3b8" fontSize={12} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="completed" name="Completed" stackId="a" fill="#22c55e" />
              <Bar dataKey="queued" name="Queued" stackId="a" fill="#3b82f6" />
              <Bar dataKey="deferred" name="Deferred" stackId="a" fill="#f59e0b" />
              <Bar dataKey="failed" name="Failed" stackId="a" fill="#ef4444" />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* FIFO vs Priority-Aware Policy Comparison */}
      <Card>
        <CardHeader
          title="FIFO vs Priority-Aware Scheduling Comparison"
          subtitle="Policy Simulation — both scheduling policies evaluated against the exact same recorded workload"
          action={
            <div className="flex items-center gap-2">
              <Badge variant="info">
                <GitCompare className="h-3 w-3" /> Policy Simulation
              </Badge>
              <Input
                type="number"
                placeholder={`Budget (${comparison.budgetUsed}u)`}
                className="w-32 py-1 text-xs"
                value={customBudget}
                onChange={(e) => setCustomBudget(e.target.value)}
              />
              <Button variant="secondary" size="sm" onClick={load}>
                Re-evaluate
              </Button>
            </div>
          }
        />
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 rounded-lg border border-electric-500/30 bg-electric-500/10 p-3 text-xs text-slate-200">
            <Info className="h-4 w-4 text-electric-400 shrink-0 mt-0.5" />
            <div>
              {comparison.isSimulationNote} Total recorded workload cost:{' '}
              <strong>{totalWorkloadCost} units</strong> across{' '}
              <strong>{comparison.workloadSize} requests</strong>; evaluated under a constrained
              quota budget of <strong>{comparison.budgetUsed} units</strong>.
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-navy-950/70 p-4 space-y-2 text-xs">
              <div className="font-semibold text-slate-200">FIFO Scheduling (Baseline)</div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Completed:</span>
                <span className="font-bold text-white">
                  {fifo.highPriorityCompleted} / {fifo.highPriorityTotal} ({fifo.highPrioritySuccessRatePct}%)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Avg Wait:</span>
                <span className="font-bold text-amber-400">{fifo.highPriorityAvgWaitMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Completed / Deferred:</span>
                <span>
                  {fifo.completedCount} / {fifo.deferredCount}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Quota Utilized:</span>
                <span>
                  {fifo.quotaConsumed}u ({fifo.quotaUtilizationPct}%)
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2 text-xs">
              <div className="font-semibold text-emerald-400">Priority-Aware Scheduling (AgentQuota)</div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Completed:</span>
                <span className="font-bold text-emerald-400">
                  {priorityAware.highPriorityCompleted} / {priorityAware.highPriorityTotal} (
                  {priorityAware.highPrioritySuccessRatePct}%)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Avg Wait:</span>
                <span className="font-bold text-emerald-400">{priorityAware.highPriorityAvgWaitMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Completed / Deferred:</span>
                <span>
                  {priorityAware.completedCount} / {priorityAware.deferredCount}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Quota Utilized:</span>
                <span>
                  {priorityAware.quotaConsumed}u ({priorityAware.quotaUtilizationPct}%)
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-navy-950/70 p-4 space-y-2 text-xs">
              <div className="font-semibold text-electric-400">Optimization Gain (Priority vs FIFO)</div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Success Gain:</span>
                <span className="font-bold text-emerald-400">
                  {deltas.highPrioritySuccessGainPct >= 0 ? '+' : ''}
                  {deltas.highPrioritySuccessGainPct}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">High-Priority Wait Reduction:</span>
                <span className="font-bold text-emerald-400">
                  {deltas.highPriorityWaitReductionMs >= 0 ? '-' : '+'}
                  {Math.abs(deltas.highPriorityWaitReductionMs)} ms
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Quota Utilization Delta:</span>
                <span className="font-bold text-sky-400">
                  {deltas.quotaUtilizationDiffPct >= 0 ? '+' : ''}
                  {deltas.quotaUtilizationDiffPct}%
                </span>
              </div>
            </div>
          </div>

          <div className="h-64 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="metric" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="FIFO" name="FIFO Policy" fill="#64748b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="PriorityAware" name="Priority-Aware Policy" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
