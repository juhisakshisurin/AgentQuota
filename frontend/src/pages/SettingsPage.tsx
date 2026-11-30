import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, CardContent, CardHeader, Input, Select } from '@/components/ui/primitives';

export function SettingsPage({ onRefresh }: { onRefresh: () => void }) {
  const [form, setForm] = useState({
    max_quota: 1000,
    reset_period_minutes: 60,
    warning_threshold_pct: 70,
    critical_threshold_pct: 85,
    near_exhaustion_threshold_pct: 95,
    observation_window_minutes: 30,
    forecasting_horizon_minutes: 30,
    scheduler_mode: 'automatic' as 'automatic' | 'manual',
    urgency_weight: 0.6,
    importance_weight: 0.4,
    processing_speed_ms: 350,
    simulation_speed: 1,
  });
  const [consumed, setConsumed] = useState(0);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const load = async () => {
    const res = await api.getSettings();
    setForm({
      max_quota: res.quota.max_quota,
      reset_period_minutes: res.quota.reset_period_minutes,
      warning_threshold_pct: res.settings.warning_threshold_pct,
      critical_threshold_pct: res.settings.critical_threshold_pct,
      near_exhaustion_threshold_pct: res.settings.near_exhaustion_threshold_pct,
      observation_window_minutes: res.settings.observation_window_minutes,
      forecasting_horizon_minutes: res.settings.forecasting_horizon_minutes,
      scheduler_mode: res.settings.scheduler_mode,
      urgency_weight: res.settings.urgency_weight,
      importance_weight: res.settings.importance_weight,
      processing_speed_ms: res.settings.processing_speed_ms,
      simulation_speed: res.settings.simulation_speed,
    });
    setConsumed(res.quota.consumed_quota);
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    if (Math.abs(Number(form.urgency_weight) + Number(form.importance_weight) - 1) > 0.001) {
      setError('Urgency weight and Agent Importance weight must sum to 1.0 (e.g., 0.60 + 0.40).');
      return;
    }
    if (
      !(
        form.warning_threshold_pct < form.critical_threshold_pct &&
        form.critical_threshold_pct < form.near_exhaustion_threshold_pct
      )
    ) {
      setError('Alert thresholds must satisfy: Warning < Critical < Near Exhaustion.');
      return;
    }

    try {
      await api.updateSettings({
        ...form,
        max_quota: Number(form.max_quota),
        reset_period_minutes: Number(form.reset_period_minutes),
        warning_threshold_pct: Number(form.warning_threshold_pct),
        critical_threshold_pct: Number(form.critical_threshold_pct),
        near_exhaustion_threshold_pct: Number(form.near_exhaustion_threshold_pct),
        observation_window_minutes: Number(form.observation_window_minutes),
        forecasting_horizon_minutes: Number(form.forecasting_horizon_minutes),
        urgency_weight: Number(form.urgency_weight),
        importance_weight: Number(form.importance_weight),
        processing_speed_ms: Number(form.processing_speed_ms),
        simulation_speed: Number(form.simulation_speed),
      });
      setSavedMsg('Settings saved and applied across all modules.');
      onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleResetQuota = async () => {
    await api.resetQuota();
    await load();
    setSavedMsg('Consumed quota reset to 0; deferred requests automatically re-queued.');
    onRefresh();
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <Card>
        <CardHeader
          title="System Configuration & Statistical Parameters"
          subtitle={`Current consumed quota: ${consumed.toFixed(1)} / ${form.max_quota} units`}
          action={
            <Button variant="secondary" size="sm" onClick={handleResetQuota}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset Quota Counter
            </Button>
          }
        />
        <CardContent>
          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Maximum API Quota (units)
                </label>
                <Input
                  type="number"
                  min={10}
                  value={form.max_quota}
                  onChange={(e) => setForm({ ...form, max_quota: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Quota Reset Period (minutes)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={form.reset_period_minutes}
                  onChange={(e) => setForm({ ...form, reset_period_minutes: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Early-Warning Alert Thresholds (%)
              </h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs text-amber-400 mb-1">Warning (%)</label>
                  <Input
                    type="number"
                    min={1}
                    max={98}
                    value={form.warning_threshold_pct}
                    onChange={(e) =>
                      setForm({ ...form, warning_threshold_pct: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-orange-400 mb-1">Critical (%)</label>
                  <Input
                    type="number"
                    min={2}
                    max={99}
                    value={form.critical_threshold_pct}
                    onChange={(e) =>
                      setForm({ ...form, critical_threshold_pct: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-rose-400 mb-1">Near Exhaustion (%)</label>
                  <Input
                    type="number"
                    min={3}
                    max={100}
                    value={form.near_exhaustion_threshold_pct}
                    onChange={(e) =>
                      setForm({ ...form, near_exhaustion_threshold_pct: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Statistical Window &amp; Priority Weights
              </h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Observation Window (minutes)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={form.observation_window_minutes}
                    onChange={(e) =>
                      setForm({ ...form, observation_window_minutes: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Default Forecasting Horizon (minutes)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={form.forecasting_horizon_minutes}
                    onChange={(e) =>
                      setForm({ ...form, forecasting_horizon_minutes: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Urgency Weight (0–1)
                  </label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={form.urgency_weight}
                    onChange={(e) => {
                      const uw = Number(e.target.value);
                      setForm({
                        ...form,
                        urgency_weight: uw,
                        importance_weight: Number((1 - uw).toFixed(2)),
                      });
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Agent Importance Weight (0–1)
                  </label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0}
                    max={1}
                    value={form.importance_weight}
                    onChange={(e) => {
                      const iw = Number(e.target.value);
                      setForm({
                        ...form,
                        importance_weight: iw,
                        urgency_weight: Number((1 - iw).toFixed(2)),
                      });
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Scheduler &amp; Simulation Speed
              </h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Scheduler Mode</label>
                  <Select
                    className="w-full"
                    value={form.scheduler_mode}
                    onChange={(e) =>
                      setForm({ ...form, scheduler_mode: e.target.value as 'automatic' | 'manual' })
                    }
                  >
                    <option value="automatic">Automatic</option>
                    <option value="manual">Manual</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Processing Interval (ms)
                  </label>
                  <Input
                    type="number"
                    min={50}
                    max={10000}
                    value={form.processing_speed_ms}
                    onChange={(e) =>
                      setForm({ ...form, processing_speed_ms: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Simulation Speed (0.25x–10x)
                  </label>
                  <Input
                    type="number"
                    step="0.25"
                    min={0.25}
                    max={10}
                    value={form.simulation_speed}
                    onChange={(e) =>
                      setForm({ ...form, simulation_speed: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </div>

            {error && <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 p-3 text-xs text-rose-300">{error}</div>}
            {savedMsg && <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/40 p-3 text-xs text-emerald-300">{savedMsg}</div>}

            <div className="flex justify-end">
              <Button type="submit" variant="primary">
                <Save className="h-4 w-4" /> Save Configuration
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
