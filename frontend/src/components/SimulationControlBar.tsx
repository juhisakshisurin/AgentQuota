import React, { useState } from 'react';
import { Play, Pause, Square, RotateCcw, Plus, Layers, Gauge } from 'lucide-react';
import { SimulationStatus } from '@/types';
import { api } from '@/lib/api';
import { Badge, Button, Select } from '@/components/ui/primitives';

export function SimulationControlBar({
  simulation,
  onRefresh,
}: {
  simulation?: SimulationStatus;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<any>) => {
    setBusy(true);
    try {
      await fn();
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const state = simulation?.state ?? 'stopped';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-navy-900/95 px-4 py-3 shadow-md">
      <div className="flex items-center gap-2.5">
        <Badge
          variant={state === 'running' ? 'success' : state === 'paused' ? 'warning' : 'muted'}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              state === 'running'
                ? 'bg-emerald-400 animate-pulse'
                : state === 'paused'
                  ? 'bg-amber-400'
                  : 'bg-slate-400'
            }`}
          />
          Simulator: {state.toUpperCase()}
        </Badge>
        <span className="text-xs text-slate-400 hidden sm:inline">
          Generated this session:{' '}
          <strong className="text-slate-200">{simulation?.generatedCount ?? 0}</strong>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {state === 'stopped' && (
          <Button variant="success" size="sm" disabled={busy} onClick={() => run(api.simStart)}>
            <Play className="h-3.5 w-3.5" /> Start Sim
          </Button>
        )}
        {state === 'running' && (
          <Button variant="warning" size="sm" disabled={busy} onClick={() => run(api.simPause)}>
            <Pause className="h-3.5 w-3.5" /> Pause
          </Button>
        )}
        {state === 'paused' && (
          <Button variant="success" size="sm" disabled={busy} onClick={() => run(api.simResume)}>
            <Play className="h-3.5 w-3.5" /> Resume
          </Button>
        )}
        {state !== 'stopped' && (
          <Button variant="danger" size="sm" disabled={busy} onClick={() => run(api.simStop)}>
            <Square className="h-3.5 w-3.5" /> Stop
          </Button>
        )}

        <div className="flex items-center gap-1.5 border-l border-slate-800 pl-2">
          <Gauge className="h-3.5 w-3.5 text-slate-400" />
          <Select
            className="py-1 px-2 text-xs"
            value={simulation?.speed ?? 1}
            onChange={(e) => run(() => api.simSpeed(Number(e.target.value)))}
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={4}>4x</option>
            <option value={8}>8x</option>
          </Select>
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => run(() => api.simGenerateOne())}
        >
          <Plus className="h-3.5 w-3.5" /> +1 Request
        </Button>

        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => run(() => api.simGenerateBatch(10))}
        >
          <Layers className="h-3.5 w-3.5" /> +10 Batch
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => run(api.simResetDemo)}
          title="Reset demo data to clean initial state"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
        </Button>
      </div>
    </div>
  );
}
