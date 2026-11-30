import React, { useEffect, useState, useCallback } from 'react';
import { Play, Pause, StepForward, RefreshCw, AlertTriangle } from 'lucide-react';
import { ApiRequest, QuotaConfig, SchedulerStatus } from '@/types';
import { api } from '@/lib/api';
import { Badge, Button, Card, CardContent, CardHeader, statusBadgeVariant } from '@/components/ui/primitives';
import { formatTime } from '@/lib/utils';

export function RequestQueuePage({ refreshTrigger }: { refreshTrigger: number }) {
  const [queue, setQueue] = useState<ApiRequest[]>([]);
  const [deferred, setDeferred] = useState<ApiRequest[]>([]);
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null);
  const [quota, setQuota] = useState<QuotaConfig | null>(null);
  const [lastActionMsg, setLastActionMsg] = useState('');

  const load = useCallback(async () => {
    const res = await api.getQueue();
    setQueue(res.queue);
    setDeferred(res.deferred);
    setScheduler(res.scheduler);
    setQuota(res.quota);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const remaining = quota ? Math.max(0, quota.max_quota - quota.consumed_quota) : 0;

  const runAction = async (fn: () => Promise<any>, label?: string) => {
    const res = await fn();
    if (res?.result?.reason) {
      setLastActionMsg(res.result.reason);
    } else if (label) {
      setLastActionMsg(label);
    }
    await load();
  };

  return (
    <div className="space-y-5">
      {/* Scheduler Controls Bar */}
      <Card>
        <CardHeader
          title="Module 3 — Priority-Aware Request Scheduler"
          subtitle="High-priority requests dispatch first (60% Urgency + 40% Importance); equal scores use FIFO; insufficient quota defers safely"
          action={
            <div className="flex items-center gap-2">
              <Badge variant={scheduler?.isPaused ? 'warning' : scheduler?.isRunning ? 'success' : 'muted'}>
                {scheduler?.isPaused ? 'PAUSED' : scheduler?.isRunning ? 'ACTIVE' : 'STOPPED'}
              </Badge>
              <Badge variant="info">Mode: {scheduler?.mode ?? 'automatic'}</Badge>
            </div>
          }
        />
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {scheduler?.isPaused ? (
              <Button variant="success" size="sm" onClick={() => runAction(api.schedulerResume, 'Scheduler resumed')}>
                <Play className="h-3.5 w-3.5" /> Resume Scheduler
              </Button>
            ) : (
              <Button variant="warning" size="sm" onClick={() => runAction(api.schedulerPause, 'Scheduler paused')}>
                <Pause className="h-3.5 w-3.5" /> Pause Scheduler
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => runAction(api.schedulerProcessNext)}>
              <StepForward className="h-3.5 w-3.5" /> Process Next Request
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                runAction(
                  () => api.schedulerSetMode(scheduler?.mode === 'automatic' ? 'manual' : 'automatic'),
                  'Switched scheduler mode'
                )
              }
            >
              Switch to {scheduler?.mode === 'automatic' ? 'Manual' : 'Automatic'} Mode
            </Button>
            <Button variant="ghost" size="sm" onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>

          <div className="text-xs text-slate-300">
            Remaining Quota:{' '}
            <strong className={remaining <= 20 ? 'text-rose-400' : 'text-emerald-400'}>
              {remaining.toFixed(1)} / {quota?.max_quota ?? 0} units
            </strong>
          </div>
        </CardContent>
        {lastActionMsg && (
          <div className="border-t border-slate-800/70 px-5 py-2 text-xs text-electric-400">
            Scheduler Event: {lastActionMsg}
          </div>
        )}
      </Card>

      {/* Active Priority Queue */}
      <Card>
        <CardHeader
          title={`Active Priority Queue (${queue.length})`}
          subtitle="Ordered strictly by Priority Tier (High > Medium > Low), Priority Score DESC, and FIFO timestamp ASC"
        />
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <th className="py-2.5 px-4">Rank</th>
                <th className="py-2.5 px-4">Request ID</th>
                <th className="py-2.5 px-4">Agent</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Urgency</th>
                <th className="py-2.5 px-4">Importance</th>
                <th className="py-2.5 px-4">Priority Score</th>
                <th className="py-2.5 px-4">Quota Cost</th>
                <th className="py-2.5 px-4">Queued At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Queue is empty. Generate requests from the simulator or switch to Manual mode to inspect queuing.
                  </td>
                </tr>
              ) : (
                queue.map((r, idx) => (
                  <tr key={r.id} className="hover:bg-navy-850/60">
                    <td className="py-2.5 px-4 font-bold text-slate-300">#{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">{r.id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4 font-medium text-white">{r.agent_name ?? r.agent_id}</td>
                    <td className="py-2.5 px-4 font-mono text-sky-300">{r.request_type}</td>
                    <td className="py-2.5 px-4">{r.urgency_score}</td>
                    <td className="py-2.5 px-4">{r.agent_importance}</td>
                    <td className="py-2.5 px-4">
                      <Badge variant={statusBadgeVariant(r.assigned_priority)}>
                        {r.assigned_priority} ({r.priority_score.toFixed(1)})
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 text-amber-300 font-semibold">{r.quota_cost}u</td>
                    <td className="py-2.5 px-4 text-slate-400">{formatTime(r.queued_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Deferred Requests */}
      <Card>
        <CardHeader
          title={`Deferred Requests (${deferred.length})`}
          subtitle="Preserved safely when remaining quota was insufficient; automatically re-queued when quota is reset or increased"
        />
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <th className="py-2.5 px-4">Request ID</th>
                <th className="py-2.5 px-4">Agent</th>
                <th className="py-2.5 px-4">Priority</th>
                <th className="py-2.5 px-4">Cost</th>
                <th className="py-2.5 px-4">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {deferred.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No deferred requests.
                  </td>
                </tr>
              ) : (
                deferred.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono">{r.id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4 text-white">{r.agent_name ?? r.agent_id}</td>
                    <td className="py-2.5 px-4">
                      <Badge variant={statusBadgeVariant(r.assigned_priority)}>
                        {r.assigned_priority} ({r.priority_score.toFixed(1)})
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 text-amber-300">{r.quota_cost}u</td>
                    <td className="py-2.5 px-4 text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {r.result}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
