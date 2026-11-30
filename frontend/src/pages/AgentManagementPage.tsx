import React, { useState } from 'react';
import { Bot, Edit2, Eye, Plus, Power, Trash2, X } from 'lucide-react';
import { AgentWithStats, ApiRequest } from '@/types';
import { api } from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  statusBadgeVariant,
} from '@/components/ui/primitives';
import { formatTime } from '@/lib/utils';

export function AgentManagementPage({
  agents,
  onRefresh,
}: {
  agents: AgentWithStats[];
  onRefresh: () => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<AgentWithStats | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [importance, setImportance] = useState(70);
  const [rate, setRate] = useState(3);
  const [urgency, setUrgency] = useState(60);
  const [cost, setCost] = useState(5);
  const [error, setError] = useState('');

  const [historyAgent, setHistoryAgent] = useState<AgentWithStats | null>(null);
  const [historyRows, setHistoryRows] = useState<ApiRequest[]>([]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setImportance(70);
    setRate(3);
    setUrgency(60);
    setCost(5);
    setError('');
    setShowForm(true);
  };

  const openEdit = (a: AgentWithStats) => {
    setEditing(a);
    setName(a.name);
    setDescription(a.description);
    setImportance(a.importance_score);
    setRate(a.default_request_rate);
    setUrgency(a.default_urgency);
    setCost(a.default_quota_cost);
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name,
        description,
        importance_score: Number(importance),
        default_request_rate: Number(rate),
        default_urgency: Number(urgency),
        default_quota_cost: Number(cost),
      };
      if (editing) {
        await api.updateAgent(editing.id, payload);
      } else {
        await api.createAgent(payload);
      }
      setShowForm(false);
      onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleStatus = async (a: AgentWithStats) => {
    await api.updateAgent(a.id, { status: a.status === 'active' ? 'inactive' : 'active' });
    onRefresh();
  };

  const handleDelete = async (a: AgentWithStats) => {
    if (!confirm(`Delete agent "${a.name}" and its request history?`)) return;
    await api.deleteAgent(a.id);
    onRefresh();
  };

  const openHistory = async (a: AgentWithStats) => {
    setHistoryAgent(a);
    const res = await api.getAgentRequests(a.id);
    setHistoryRows(res.requests);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Multi-Agent Registry</h2>
          <p className="text-xs text-slate-400">
            Manage AI agents, assign importance scores (0–100), and inspect per-agent quota consumption
          </p>
        </div>
        <Button variant="primary" onClick={openCreate}>
          <Plus className="h-4 w-4" /> Add New Agent
        </Button>
      </div>

      {showForm && (
        <Card className="border-electric-500/40">
          <CardHeader
            title={editing ? `Edit Agent: ${editing.name}` : 'Register New AI Agent'}
            action={
              <button onClick={() => setShowForm(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            }
          />
          <CardContent>
            <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Agent Name</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Description</label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Importance Score (0–100)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={importance}
                  onChange={(e) => setImportance(Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Sim Request Rate (req/min)
                </label>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={120}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Default Urgency (0–100)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={urgency}
                  onChange={(e) => setUrgency(Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Default Quota Cost (units)
                </label>
                <Input
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={500}
                  value={cost}
                  onChange={(e) => setCost(Number(e.target.value))}
                  required
                />
              </div>
              <div className="sm:col-span-2 flex items-end justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary">
                  {editing ? 'Save Changes' : 'Create Agent'}
                </Button>
              </div>
            </form>
            {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
          </CardContent>
        </Card>
      )}

      {/* Agent Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((a) => (
          <Card key={a.id} className="flex flex-col justify-between">
            <div className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-electric-500/15 text-electric-400">
                    <Bot className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">{a.name}</h3>
                    <div className="text-[11px] font-mono text-slate-400">{a.id}</div>
                  </div>
                </div>
                <Badge variant={statusBadgeVariant(a.status)}>{a.status}</Badge>
              </div>

              <p className="text-xs text-slate-400 min-h-[32px]">{a.description || 'No description'}</p>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-navy-950/80 border border-slate-800/80 p-3 text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Importance</div>
                  <div className="text-sm font-bold text-electric-400">{a.importance_score}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Consumed</div>
                  <div className="text-sm font-bold text-amber-400">{a.consumed_quota}u</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Avg Rate</div>
                  <div className="text-sm font-bold text-slate-200">{a.average_request_rate}/m</div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Total: <strong className="text-slate-200">{a.total_requests}</strong></span>
                <span>Success: <strong className="text-emerald-400">{a.successful_requests}</strong></span>
                <span>Deferred: <strong className="text-amber-400">{a.deferred_requests}</strong></span>
                <span>Failed: <strong className="text-rose-400">{a.failed_requests}</strong></span>
              </div>
              <div className="text-[11px] text-slate-500">
                Last activity: {formatTime(a.last_activity_at)}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-800/80 px-4 py-2.5 bg-navy-950/40 rounded-b-xl">
              <Button variant="ghost" size="sm" onClick={() => openHistory(a)}>
                <Eye className="h-3.5 w-3.5" /> History
              </Button>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => toggleStatus(a)}>
                  <Power className="h-3.5 w-3.5" /> {a.status === 'active' ? 'Deactivate' : 'Activate'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openEdit(a)}>
                  <Edit2 className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => handleDelete(a)}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Individual Agent History Modal */}
      {historyAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <Card className="w-full max-w-3xl max-h-[85vh] flex flex-col">
            <CardHeader
              title={`Request History — ${historyAgent.name}`}
              subtitle={`Importance: ${historyAgent.importance_score} · Total Consumed: ${historyAgent.consumed_quota} units`}
              action={
                <button
                  onClick={() => setHistoryAgent(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              }
            />
            <div className="overflow-y-auto p-4">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 px-2">Time</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Urgency</th>
                    <th className="py-2 px-2">Cost</th>
                    <th className="py-2 px-2">Priority</th>
                    <th className="py-2 px-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {historyRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-2 text-slate-400">{formatTime(r.timestamp)}</td>
                      <td className="py-2 px-2 font-mono text-sky-300">{r.request_type}</td>
                      <td className="py-2 px-2">{r.urgency_score}</td>
                      <td className="py-2 px-2 text-amber-300">{r.quota_cost}u</td>
                      <td className="py-2 px-2">
                        <Badge variant={statusBadgeVariant(r.assigned_priority)}>
                          {r.assigned_priority} ({r.priority_score.toFixed(1)})
                        </Badge>
                      </td>
                      <td className="py-2 px-2">
                        <Badge variant={statusBadgeVariant(r.processing_status)}>
                          {r.processing_status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
