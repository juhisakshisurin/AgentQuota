export type AgentStatus = 'active' | 'inactive';
export type PriorityLevel = 'High' | 'Medium' | 'Low';
export type RequestStatus =
  | 'Pending'
  | 'Queued'
  | 'Processing'
  | 'Completed'
  | 'Failed'
  | 'Deferred';
export type AlertLevel = 'Normal' | 'Warning' | 'Critical' | 'Near Exhaustion';
export type SchedulerMode = 'automatic' | 'manual';

export interface Agent {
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
}

export interface AgentWithStats extends Agent {
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  deferred_requests: number;
  queued_requests: number;
  consumed_quota: number;
  average_request_rate: number; // requests per minute
  last_activity_at: number | null;
}

export interface QuotaConfiguration {
  id: number;
  max_quota: number;
  consumed_quota: number;
  reset_period_minutes: number;
  last_reset_at: number;
  updated_at: number;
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

export interface QuotaUsageEvent {
  id: string;
  request_id: string;
  agent_id: string;
  quota_units: number;
  remaining_after: number;
  timestamp: number;
}

export interface SchedulingHistoryEntry {
  id: string;
  request_id: string;
  agent_id: string;
  agent_name?: string;
  action: 'Queued' | 'Dispatched' | 'Completed' | 'Deferred' | 'Failed' | 'Resumed';
  priority_score: number;
  assigned_priority: PriorityLevel;
  quota_remaining: number;
  reason: string;
  timestamp: number;
}

export interface AlertRecord {
  id: string;
  level: AlertLevel;
  utilization_pct: number;
  message: string;
  acknowledged: number;
  created_at: number;
}

export interface SystemSettings {
  id: number;
  warning_threshold_pct: number;
  critical_threshold_pct: number;
  near_exhaustion_threshold_pct: number;
  observation_window_minutes: number;
  forecasting_horizon_minutes: number;
  scheduler_mode: SchedulerMode;
  urgency_weight: number;
  importance_weight: number;
  processing_speed_ms: number;
  simulation_speed: number;
  updated_at: number;
}
