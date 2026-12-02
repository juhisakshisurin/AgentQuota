import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  Database,
  Flame,
  BatteryCharging,
  Percent,
  Activity,
  CheckCircle2,
  XCircle,
  Clock,
  Gauge,
  Timer,
} from 'lucide-react';
import { OverviewData } from '@/types';
import { Card, CardContent, CardHeader, Badge, statusBadgeVariant } from '@/components/ui/primitives';
import { formatDurationMinutes, formatTime } from '@/lib/utils';

const TOOLTIP_STYLE = {
  backgroundColor: '#0a1222',
  borderColor: '#1e293b',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#ffffff',
};

const TOOLTIP_ITEM_STYLE = { color: '#ffffff' };
const TOOLTIP_LABEL_STYLE = { color: '#ffffff' };

export function OverviewPage({ data }: { data: OverviewData | null }) {
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        Loading real-time telemetry...
      </div>
    );
  }

  const { kpis, charts, recentActivity } = data;

  const kpiCards = [
    {
      label: 'Total API Quota',
      value: kpis.totalQuota.toLocaleString(),
      unit: 'units',
      icon: Database,
      color: 'text-electric-400',
    },
    {
      label: 'Consumed Quota',
      value: kpis.consumedQuota.toLocaleString(),
      unit: 'units',
      icon: Flame,
      color: 'text-amber-400',
    },
    {
      label: 'Remaining Quota',
      value: kpis.remainingQuota.toLocaleString(),
      unit: 'units',
      icon: BatteryCharging,
      color: kpis.remainingQuota < kpis.totalQuota * 0.15 ? 'text-rose-400' : 'text-emerald-400',
    },
    {
      label: 'Quota Utilization',
      value: `${kpis.utilizationPct.toFixed(1)}%`,
      unit: kpis.alertLevel,
      icon: Percent,
      color:
        kpis.utilizationPct >= 85
          ? 'text-rose-400'
          : kpis.utilizationPct >= 70
            ? 'text-amber-400'
            : 'text-emerald-400',
    },
    {
      label: 'Total API Requests',
      value: kpis.totalRequests.toLocaleString(),
      unit: 'recorded',
      icon: Activity,
      color: 'text-electric-400',
    },
    {
      label: 'Successful Requests',
      value: kpis.successfulRequests.toLocaleString(),
      unit: 'completed',
      icon: CheckCircle2,
      color: 'text-emerald-400',
    },
    {
      label: 'Failed Requests',
      value: kpis.failedRequests.toLocaleString(),
      unit: `${kpis.deferredRequests} deferred`,
      icon: XCircle,
      color: 'text-rose-400',
    },
    {
      label: 'Queued Requests',
      value: kpis.queuedRequests.toLocaleString(),
      unit: 'awaiting',
      icon: Clock,
      color: 'text-sky-400',
    },
    {
      label: 'Average Request Rate',
      value: kpis.averageRequestRatePerMin.toFixed(2),
      unit: 'req / min (λ)',
      icon: Gauge,
      color: 'text-electric-400',
    },
    {
      label: 'Predicted Exhaustion',
      value: formatDurationMinutes(kpis.predictedExhaustionMinutes),
      unit: kpis.predictedExhaustionTimestamp ? formatTime(kpis.predictedExhaustionTimestamp) : 'Stable',
      icon: Timer,
      color:
        kpis.predictedExhaustionMinutes !== null && kpis.predictedExhaustionMinutes < 15
          ? 'text-rose-400'
          : 'text-amber-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 10 Real-Time KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label} className="p-4 hover:border-slate-700 transition-colors">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-400">{card.label}</span>
                <Icon className={`h-4 w-4 ${card.color}`} />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold tracking-tight text-white">
                {card.value}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">{card.unit}</div>
            </Card>
          );
        })}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="API Quota Consumption Over Time"
            subtitle="Cumulative quota units consumed across observation window"
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.timeSeries}>
                <defs>
                  <linearGradient id="quotaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Area
                  type="monotone"
                  dataKey="quotaConsumed"
                  name="Consumed Quota"
                  stroke="#3b82f6"
                  fill="url(#quotaGrad)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Request Volume Over Time"
            subtitle="Observed incoming requests per 1-minute bucket"
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Bar dataKey="requests" name="Requests" fill="#60a5fa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader
            title="Agent-Wise API Consumption"
            subtitle="Quota units consumed per registered AI agent"
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.agentConsumption} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#64748b" fontSize={11} />
                <YAxis
                  type="category"
                  dataKey="name"
                  stroke="#94a3b8"
                  fontSize={10}
                  width={110}
                  tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Bar
                  dataKey="consumedQuota"
                  name="Quota Units"
                  fill="#3b82f6"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Request Outcomes"
            subtitle="Completed vs Queued vs Deferred vs Failed"
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.outcomeDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {charts.outcomeDistribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Priority Distribution"
            subtitle="High / Medium / Low priority classifications"
          />
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.priorityDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {charts.priorityDistribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row 3: Predicted Exhaustion + Live Activity Feed */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Predicted Quota Exhaustion Trajectory"
            subtitle="Historical consumption vs statistical burn-rate projection"
          />
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.projectionSeries}>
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
                  y={kpis.totalQuota}
                  stroke="#ef4444"
                  strokeDasharray="4 4"
                  label={{ value: 'Max Quota', fill: '#ef4444', fontSize: 10 }}
                />
                <Line
                  type="monotone"
                  dataKey="historicalConsumed"
                  name="Historical Usage"
                  stroke="#22c55e"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="projectedConsumed"
                  name="Projected Usage"
                  stroke="#f59e0b"
                  strokeDasharray="5 5"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Live Activity Feed"
            subtitle="Most recent API request events"
          />
          <CardContent className="max-h-72 overflow-y-auto p-0 divide-y divide-slate-800/70">
            {recentActivity.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No requests recorded yet.</div>
            ) : (
              recentActivity.map((req) => (
                <div key={req.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <div className="min-w-0 pr-2">
                    <div className="font-medium text-slate-200 truncate">
                      {req.agent_name ?? req.agent_id}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {req.request_type} · {req.quota_cost}u · {formatTime(req.timestamp)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant={statusBadgeVariant(req.assigned_priority)}>
                      {req.assigned_priority}
                    </Badge>
                    <Badge variant={statusBadgeVariant(req.processing_status)}>
                      {req.processing_status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
