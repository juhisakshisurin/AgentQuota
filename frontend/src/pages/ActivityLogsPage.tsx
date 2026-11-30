import React, { useEffect, useState, useCallback } from 'react';
import { api } from '@/lib/api';
import { Badge, Button, Card, CardContent, CardHeader, statusBadgeVariant } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/utils';

export function ActivityLogsPage({
  refreshTrigger,
  onRefreshGlobal,
}: {
  refreshTrigger: number;
  onRefreshGlobal: () => void;
}) {
  const [tab, setTab] = useState<'alerts' | 'scheduling' | 'usage'>('alerts');
  const [logs, setLogs] = useState<{ alerts: any[]; schedulingHistory: any[]; usageEvents: any[] }>({
    alerts: [],
    schedulingHistory: [],
    usageEvents: [],
  });

  const load = useCallback(async () => {
    const res = await api.getLogs();
    setLogs(res);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const ack = async (id: string) => {
    await api.acknowledgeAlert(id);
    await load();
    onRefreshGlobal();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={tab === 'alerts' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('alerts')}>
          Alert History ({logs.alerts.length})
        </Button>
        <Button
          variant={tab === 'scheduling' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setTab('scheduling')}
        >
          Scheduling History ({logs.schedulingHistory.length})
        </Button>
        <Button variant={tab === 'usage' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('usage')}>
          Quota Usage Audit ({logs.usageEvents.length})
        </Button>
      </div>

      {tab === 'alerts' && (
        <Card>
          <CardHeader title="Early-Warning Quota Alerts" subtitle="Generated automatically when utilization crosses configured thresholds" />
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Level</th>
                  <th className="py-2.5 px-4">Utilization</th>
                  <th className="py-2.5 px-4">Message</th>
                  <th className="py-2.5 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.alerts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No alerts recorded.
                    </td>
                  </tr>
                ) : (
                  logs.alerts.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                      <td className="py-2.5 px-4">
                        <Badge variant={statusBadgeVariant(a.level)}>{a.level}</Badge>
                      </td>
                      <td className="py-2.5 px-4 font-bold">{a.utilization_pct.toFixed(1)}%</td>
                      <td className="py-2.5 px-4 text-slate-200">{a.message}</td>
                      <td className="py-2.5 px-4">
                        {a.acknowledged ? (
                          <Badge variant="muted">Acknowledged</Badge>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => ack(a.id)}>
                            Acknowledge
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {tab === 'scheduling' && (
        <Card>
          <CardHeader title="Scheduling Decision History" subtitle="Every queue, dispatch, completion, deferral, and resume event" />
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Agent</th>
                  <th className="py-2.5 px-4">Priority</th>
                  <th className="py-2.5 px-4">Quota Left</th>
                  <th className="py-2.5 px-4">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.schedulingHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">{formatDateTime(h.timestamp)}</td>
                    <td className="py-2.5 px-4">
                      <Badge variant={statusBadgeVariant(h.action)}>{h.action}</Badge>
                    </td>
                    <td className="py-2.5 px-4 text-white">{h.agent_name ?? h.agent_id}</td>
                    <td className="py-2.5 px-4">
                      {h.assigned_priority} ({Number(h.priority_score).toFixed(1)})
                    </td>
                    <td className="py-2.5 px-4 text-emerald-400">{Number(h.quota_remaining).toFixed(1)}u</td>
                    <td className="py-2.5 px-4 text-slate-300">{h.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {tab === 'usage' && (
        <Card>
          <CardHeader
            title="Quota Usage Audit Trail"
            subtitle="Transactional, deduplicated quota-unit deductions (enforced by UNIQUE request_id)"
          />
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Request ID</th>
                  <th className="py-2.5 px-4">Agent</th>
                  <th className="py-2.5 px-4">Units Deducted</th>
                  <th className="py-2.5 px-4">Remaining After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.usageEvents.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">{formatDateTime(u.timestamp)}</td>
                    <td className="py-2.5 px-4 font-mono">{u.request_id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4 text-white">{u.agent_name ?? u.agent_id}</td>
                    <td className="py-2.5 px-4 font-bold text-amber-400">-{u.quota_units}u</td>
                    <td className="py-2.5 px-4 text-emerald-400">{Number(u.remaining_after).toFixed(1)}u</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
