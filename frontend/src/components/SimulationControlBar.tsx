import React, { useState } from 'react';
import { Play, Pause, Square, RotateCcw, Plus, Layers, Gauge } from 'lucide-react';
import { SimulationStatus } from '@/types';
import { Badge, Button, Select } from '@/components/ui/primitives';

export interface SimulationControlBarProps {
  simulation?: SimulationStatus;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onStop: () => Promise<void>;
  onSpeedChange: (speed: number) => Promise<void>;
  onGenerateOne: () => Promise<void>;
  onGenerateBatch: (count: number) => Promise<void>;
  onResetDemo: () => Promise<void>;
}

export function SimulationControlBar({
  simulation,
  onStart,
  onPause,
  onResume,
  onStop,
  onSpeedChange,
  onGenerateOne,
  onGenerateBatch,
  onResetDemo,
}: SimulationControlBarProps) {
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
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
          <Button
            type="button"
            variant="success"
            size="sm"
            disabled={busy}
            onClick={() => run(onStart)}
          >
            <Play className="h-3.5 w-3.5" /> Start Sim
          </Button>
        )}
        {state === 'running' && (
          <Button
            type="button"
            variant="warning"
            size="sm"
            disabled={busy}
            onClick={() => run(onPause)}
          >
            <Pause className="h-3.5 w-3.5" /> Pause
          </Button>
        )}
        {state === 'paused' && (
          <Button
            type="button"
            variant="success"
            size="sm"
            disabled={busy}
            onClick={() => run(onResume)}
          >
            <Play className="h-3.5 w-3.5" /> Resume
          </Button>
        )}
        {state !== 'stopped' && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => run(onStop)}
          >
            <Square className="h-3.5 w-3.5" /> Stop
          </Button>
        )}

        <div className="flex items-center gap-1.5 border-l border-slate-800 pl-2">
          <Gauge className="h-3.5 w-3.5 text-slate-400" />
          <Select
            className="py-1 px-2 text-xs"
            value={simulation?.speed ?? 1}
            disabled={busy}
            onChange={(e) => run(() => onSpeedChange(Number(e.target.value)))}
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={4}>4x</option>
            <option value={8}>8x</option>
          </Select>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => run(onGenerateOne)}
        >
          <Plus className="h-3.5 w-3.5" /> +1 Request
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => run(() => onGenerateBatch(10))}
        >
          <Layers className="h-3.5 w-3.5" /> +10 Batch
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => run(onResetDemo)}
          title="Reset demo data to clean initial state"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
        </Button>
      </div>
    </div>
  );
}
