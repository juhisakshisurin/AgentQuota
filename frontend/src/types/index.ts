export type AgentStatus = 'active' | 'inactive';
export type PriorityLevel = 'High' | 'Medium' | 'Low';
export type RequestStatus = 'Pending' | 'Queued' | 'Processing' | 'Completed' | 'Failed' | 'Deferred';
export type AlertLevel = 'Normal' | 'Warning' | 'Critical' | 'Near Exhaustion';

export interface AgentWithStats {
  id: string;
  name: string;
  description: string;
  importance_score: number;
  status: AgentStatus;
  default_request_rate: number;
  default_urgency: number;
  default_quota_cost: number;
  created_at: number;
  updated_at: number;
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  deferred_requests: number;
  queued_requests: number;
  consumed_quota: number;
  average_request_rate: number;
  last_activity_at: number | null;
}

export interface ApiRequest {
  id: string;
  agent_id: string;
  agent_name?: string;
  timestamp: number;
  request_type: string;
  urgency_score: number;
  agent_importance: number;
  quota_cost: number;
  priority_score: number;
  assigned_priority: PriorityLevel;
  processing_status: RequestStatus;
  queued_at: number;
  started_at: number | null;
  completed_at: number | null;
  waiting_time_ms: number | null;
  processing_duration_ms: number | null;
  result: string | null;
  is_simulated: number;
}

export interface SimulationStatus {
  mode: 'SIMULATION MODE';
  state: 'stopped' | 'running' | 'paused';
  speed: number;
  generatedCount: number;
}

export interface SchedulerStatus {
  isRunning: boolean;
  isPaused: boolean;
  mode: 'automatic' | 'manual';
  processingSpeedMs: number;
}

export interface QuotaConfig {
  id: number;
  max_quota: number;
  consumed_quota: number;
  reset_period_minutes: number;
  last_reset_at: number;
  updated_at: number;
}

export interface SystemSettings {
  id: number;
  warning_threshold_pct: number;
  critical_threshold_pct: number;
  near_exhaustion_threshold_pct: number;
  observation_window_minutes: number;
  forecasting_horizon_minutes: number;
  scheduler_mode: 'automatic' | 'manual';
  urgency_weight: number;
  importance_weight: number;
  processing_speed_ms: number;
  simulation_speed: number;
  updated_at: number;
}

export interface AlertRecord {
  id: string;
  level: AlertLevel;
  utilization_pct: number;
  message: string;
  acknowledged: number;
  created_at: number;
}

export type RuntimeMode = 'persistent' | 'serverless';

export interface OverviewData {
  kpis: {
    totalQuota: number;
    consumedQuota: number;
    remainingQuota: number;
    utilizationPct: number;
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    deferredRequests: number;
    queuedRequests: number;
    averageRequestRatePerMin: number;
    predictedExhaustionMinutes: number | null;
    predictedExhaustionTimestamp: number | null;
    alertLevel: AlertLevel;
  };
  charts: {
    timeSeries: Array<{
      time: string;
      requests: number;
      quotaConsumed: number;
      quotaUnitsInBucket: number;
    }>;
    agentConsumption: Array<{
      name: string;
      consumedQuota: number;
      totalRequests: number;
      importance: number;
    }>;
    outcomeDistribution: Array<{ name: string; value: number; color: string }>;
    priorityDistribution: Array<{ name: string; value: number; color: string }>;
    projectionSeries: Array<{
      minuteOffset: number;
      label: string;
      historicalConsumed?: number;
      projectedConsumed?: number;
      maxQuota: number;
    }>;
  };
  recentActivity: ApiRequest[];
  simulation: SimulationStatus;
  scheduler: SchedulerStatus;
  providerMode: string;
  runtimeMode?: RuntimeMode;
}

export interface BootstrapData {
  overview: OverviewData;
  agents: AgentWithStats[];
  alerts: AlertRecord[];
  simulation: SimulationStatus;
  scheduler: SchedulerStatus;
  providerMode: string;
  runtimeMode: RuntimeMode;
  generatedDelta?: number;
}
