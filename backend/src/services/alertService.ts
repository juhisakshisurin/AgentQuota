import type { DbClient } from '../db/database';
import { v4 as uuidv4 } from 'uuid';
import { AlertLevel, AlertRecord, SystemSettings } from '../types';

export function determineAlertLevel(
  utilizationPct: number,
  settings: SystemSettings
): AlertLevel {
  if (utilizationPct >= settings.near_exhaustion_threshold_pct) {
    return 'Near Exhaustion';
  }
  if (utilizationPct >= settings.critical_threshold_pct) {
    return 'Critical';
  }
  if (utilizationPct >= settings.warning_threshold_pct) {
    return 'Warning';
  }
  return 'Normal';
}

/**
 * Checks current quota utilization against editable thresholds and inserts an alert
 * whenever a non-Normal threshold is crossed or escalated.
 */
export function evaluateQuotaAlerts(
  db: DbClient,
  maxQuota: number,
  consumedQuota: number,
  nowMs: number = Date.now()
): AlertRecord | null {
  const settings = db
    .prepare('SELECT * FROM system_settings WHERE id = 1')
    .get() as SystemSettings | undefined;
  if (!settings || maxQuota <= 0) return null;

  const utilizationPct = (consumedQuota / maxQuota) * 100;
  const level = determineAlertLevel(utilizationPct, settings);
  if (level === 'Normal') return null;

  const latestAlert = db
    .prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 1')
    .get() as AlertRecord | undefined;

  // Avoid spamming identical level alerts within 30 seconds unless utilization jumped >= 5%
  if (
    latestAlert &&
    latestAlert.level === level &&
    nowMs - latestAlert.created_at < 30_000 &&
    Math.abs(utilizationPct - latestAlert.utilization_pct) < 5
  ) {
    return null;
  }

  const remaining = Math.max(0, maxQuota - consumedQuota);
  const message =
    level === 'Near Exhaustion'
      ? `NEAR EXHAUSTION: Quota utilization reached ${utilizationPct.toFixed(1)}% (${remaining.toFixed(1)} units left). Deferring low-priority traffic.`
      : level === 'Critical'
        ? `CRITICAL: Quota utilization at ${utilizationPct.toFixed(1)}% (${remaining.toFixed(1)} units remaining).`
        : `WARNING: Quota utilization crossed ${settings.warning_threshold_pct}% (currently ${utilizationPct.toFixed(1)}%).`;

  const alert: AlertRecord = {
    id: uuidv4(),
    level,
    utilization_pct: Number(utilizationPct.toFixed(2)),
    message,
    acknowledged: 0,
    created_at: nowMs,
  };

  db.prepare(
    `INSERT INTO alerts (id, level, utilization_pct, message, acknowledged, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`
  ).run(alert.id, alert.level, alert.utilization_pct, alert.message, alert.created_at);

  return alert;
}
