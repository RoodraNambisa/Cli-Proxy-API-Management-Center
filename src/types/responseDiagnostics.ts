export type GuardVerdict = { model: string; state: string; reasons: string[] };
export type GuardRecord = {
  id: string;
  at: string;
  attempt: number;
  requested_model: string;
  upstream_model: string;
  original_model: string;
  response_model: string;
  state_present: boolean;
  state_length: number;
  verdict: GuardVerdict;
  outcome: string;
  phase: string;
  rule: number;
  rule_name?: string;
  clear_affinity: string;
  stream: boolean;
  transport: string;
  status: number;
  upstream_status: number;
  completed: boolean;
  error?: string;
  usage?: Record<string, number>;
  rewritten: boolean;
};

export interface ResponseModelRewriteSummary {
  guard_enabled?: boolean;
  blocked?: number;
  observed?: number;
  enabled: boolean;
  conditional: boolean;
  total: number;
  since: string;
  last_at?: string;
  rules: Array<{ rule: number; models: string[] | null }>;
  recent?: Array<{
    validation?: GuardRecord;
    at: string;
    requested_model: string;
    original_model: string;
    response_model: string;
    rule: number;
    stream: boolean;
  }>;
}
