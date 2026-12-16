export type OrchestrationMode = 'broadcast' | 'debate' | 'chain';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export interface Citation {
  url: string;
  title?: string;
}

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // base64 without data: prefix
  previewUrl?: string; // data URL for images
}

export interface Thread {
  id: string;
  title: string;
  mode?: OrchestrationMode;
  created_at: string;
  last_active_at: string;
  message_count?: number;
}

export interface Message {
  id: string;
  thread_id: string;
  sender_type: 'human' | 'model';
  sender_id: string;
  model_config_id?: string | null;
  content: string;
  thought_summary?: string | null;
  citations?: Citation[];
  attachments?: Attachment[];
  latency_ms?: number | null;
  turn_group_id?: string | null;
  is_winner?: boolean;
  timestamp: string;
  is_autonomous: boolean;
}

export interface ModelConfig {
  id: string;
  display_name: string;
  model_name: string;
  role_tag: string;
  provider: 'google' | 'local';
  endpoint: string;
  system_prompt: string;
  temperature: number;
  max_tokens: number;
  thinking_level: ThinkingLevel;
  use_search: boolean;
  use_url_context: boolean;
  autonomous_interval_seconds: number;
  is_autonomous_enabled: boolean;
  is_enabled: boolean;
  keep_alive?: number;
}

export interface AiEvaluation {
  overall_score: number;
  accuracy: number;
  clarity: number;
  completeness: number;
  critique: string;
  suggested_tags: string[];
  improved_response: string;
}

export interface FineTuningEntry {
  id: string;
  message_id: string;
  response_message_id: string;
  edited_prompt: string;
  edited_response: string;
  quality_score: number;
  tags: string;
  approval_status: 'pending' | 'approved' | 'rejected';
  ai_feedback?: AiEvaluation | null;
  exported_at?: string;
}

export interface PoolMessage extends Message {
  approval_status?: 'pending' | 'approved' | 'rejected' | null;
  quality_score?: number | null;
  similarity?: number;
}

export interface PoolStats {
  total_messages: number;
  model_messages: number;
  curated_entries: number;
  approved_entries: number;
  avg_quality: number;
  leaderboard: Array<{
    sender_id: string;
    wins: number;
    responses: number;
    avg_latency_ms: number;
  }>;
}

export type PipelineTemplateId = 'plan-code-audit' | 'research-draft-verify' | 'spec-build-test';

export interface PipelineStageResult {
  stageName: string;
  modelName: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'completed';
  output: string;
  thoughtSummary?: string;
  citations?: Citation[];
  latencyMs?: number;
  attempt?: number;
}

export interface PipelineRun {
  id: string;
  template: PipelineTemplateId;
  prompt: string;
  status: 'running' | 'passed' | 'failed';
  stages: PipelineStageResult[];
  final_output: string;
  duration_ms: number;
  created_at: string;
}
