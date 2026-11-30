import React, { useEffect, useState, useCallback } from 'react';
import { Filter, PlusCircle, RefreshCw } from 'lucide-react';
import { AgentWithStats, ApiRequest } from '@/types';
import { api } from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  Select,
  statusBadgeVariant,
} from '@/components/ui/primitives';
import { formatTime } from '@/lib/utils';

export function LiveMonitoringPage({
  agents,
  refreshTrigger,
}: {
  agents: AgentWithStats[];
  refreshTrigger: number;
}) {
  const [requests, setRequests] = useState<ApiRequest[]>([]);
  const [agentFilter, setAgentFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [timePeriod, setTimePeriod] = useState('60');
  const [loading, setLoading] = useState(true);

  // Manual request form
  const [newAgentId, setNewAgentId] = useState('');
  const [newType, setNewType] = useState('api.inference');
  const [newUrgency, setNewUrgency] = useState(75);
  const [newCost, setNewCost] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!newAgentId && agents.length > 0) {
      const firstActive = agents.find((a) => a.status === 'active') ?? agents[0];
      setNewAgentId(firstActive.id);
    }
  }, [agents, newAgentId]);

  const load = useCallback(async () => {
    try {
      const res = await api.getRequests({
        agentId: agentFilter,
        status: statusFilter,
        priority: priorityFilter,
        timePeriodMinutes: timePeriod === 'ALL' ? undefined : Number(timePeriod),
        limit: 150,
      });
      setRequests(res.requests);
    } finally {
      setLoading(false);
    }
  }, [agentFilter, statusFilter, priorityFilter, timePeriod]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      await api.createRequest({
        agentId: newAgentId,
        requestType: newType,
        urgencyScore: Number(newUrgency),
        quotaCost: Number(newCost),
      });
      await load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Manual Request Injector */}
      <Card>
        <CardHeader
          title="Submit API Request (Simulation Gateway)"
          subtitle="Generate a targeted request from a specific agent to observe monitoring, forecasting & priority scheduling"
        />
        <CardContent>
          <form onSubmit={handleSubmitRequest} className="grid grid-cols-1 gap-3 sm:grid-cols-5 items-end">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Agent</label>
              <Select
                className="w-full"
                value={newAgentId}
                onChange={(e) => setNewAgentId(e.target.value)}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.status})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Request Type</label>
              <Input value={newType} onChange={(e) => setNewType(e.target.value)} required />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Urgency (0–100)
              </label>
              <Input
                type="number"
                min={0}
                max={100}
                value={newUrgency}
                onChange={(e) => setNewUrgency(Number(e.target.value))}
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Quota Cost (units)
              </label>
              <Input
                type="number"
                min={1}
                max={500}
                value={newCost}
                onChange={(e) => setNewCost(Number(e.target.value))}
                required
              />
            </div>
            <Button type="submit" variant="primary" disabled={submitting || !newAgentId}>
              <PlusCircle className="h-4 w-4" /> Submit Request
            </Button>
          </form>
          {formError && <p className="mt-2 text-xs text-rose-400">{formError}</p>}
        </CardContent>
      </Card>

      {/* Filters + Live Table */}
      <Card>
        <CardHeader
          title="Live API Request Monitoring"
          subtitle={`Showing ${requests.length} requests from SQLite event store`}
          action={
            <Button variant="ghost" size="sm" onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          }
        />
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-navy-950/70 p-3">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Filter className="h-3.5 w-3.5" /> Filters:
            </div>
            <Select value={agentFilter} onChange={(e) => setAgentFilter(e.target.value)}>
              <option value="ALL">All Agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="Queued">Queued</option>
              <option value="Completed">Completed</option>
              <option value="Deferred">Deferred</option>
              <option value="Failed">Failed</option>
            </Select>
            <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
              <option value="ALL">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </Select>
            <Select value={timePeriod} onChange={(e) => setTimePeriod(e.target.value)}>
              <option value="5">Last 5 min</option>
              <option value="15">Last 15 min</option>
              <option value="30">Last 30 min</option>
              <option value="60">Last 1 hour</option>
              <option value="ALL">All time</option>
            </Select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Request ID</th>
                  <th className="py-2.5 px-3">Agent</th>
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Urgency</th>
                  <th className="py-2.5 px-3">Cost</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Duration</th>
                  <th className="py-2.5 px-3">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      Loading requests...
                    </td>
                  </tr>
                ) : requests.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      No requests match the selected filters.
                    </td>
                  </tr>
                ) : (
                  requests.map((r) => (
                    <tr key={r.id} className="hover:bg-navy-850/60 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                        {r.id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-100">
                        {r.agent_name ?? r.agent_id}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                        {formatTime(r.timestamp)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-sky-300">
                        {r.request_type}
                      </td>
                      <td className="py-2.5 px-3">{r.urgency_score}</td>
                      <td className="py-2.5 px-3 font-semibold text-amber-300">{r.quota_cost}u</td>
                      <td className="py-2.5 px-3">
                        <Badge variant={statusBadgeVariant(r.assigned_priority)}>
                          {r.assigned_priority} ({r.priority_score.toFixed(1)})
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant={statusBadgeVariant(r.processing_status)}>
                          {r.processing_status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">
                        {r.processing_duration_ms ? `${r.processing_duration_ms}ms` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate">
                        {r.result ?? 'Pending in queue'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
