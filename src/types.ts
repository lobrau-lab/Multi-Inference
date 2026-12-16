export interface Thread {
  id: string;
  title: string;
  created_at: string;
  last_active_at: string;
}

export interface Message {
  id: string;
  thread_id: string;
  sender_type: 'human' | 'model';
  sender_id: string;
  content: string;
  timestamp: string;
  is_autonomous: boolean;
}

export interface ModelConfig {
  id: string;
  model_name: string;
  provider: 'google' | 'local';
  endpoint: string;
  system_prompt: string;
  temperature: number;
  max_tokens: number;
  autonomous_interval_seconds: number;
  is_autonomous_enabled: boolean;
  is_enabled: boolean;
  keep_alive?: number;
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
  exported_at?: string;
}
