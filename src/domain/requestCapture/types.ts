export const directions = [
  'client.request',
  'upstream.request',
  'upstream.response',
  'client.response',
] as const;
export type Direction = (typeof directions)[number];
export type Section = 'headers' | 'body';
export type Kind = `${Direction}.${Section}`;
export type Mode = 'next' | 'continuous';
export type Outcome = 'any' | 'failed' | 'retried';
export type Filters = {
  client_models: string[];
  upstream_models: string[];
  credential_refs: string[];
  key_refs: string[];
  paths: string[];
  outcome: Outcome;
};
export type Limits = {
  memory_mib: number;
  records: number;
  record_kib: number;
  in_flight: number;
};
export type Maxima = {
  max_duration_seconds: number;
  max_retention_seconds: number;
  max_records: number;
  max_memory_mib: number;
  max_record_kib: number;
  max_in_flight: number;
};
export type Start = {
  mode: Mode;
  duration_seconds: number;
  retention_seconds: number;
  filters: Filters;
  parts: Kind[];
  stream_events: boolean;
  limits: Limits;
};
export type Session = {
  memory_mib: number;
  records: number;
  max_record_kib: number;
  max_in_flight: number;
  id: string;
  running: boolean;
  owned: boolean;
  started_at: string;
  expires_at: string;
  stopped_at?: string;
  mode: Mode;
  retention_seconds: number;
  retained_bytes: number;
  active: number;
  completed: number;
  dropped: number;
  truncated: number;
  version: number;
};
export type Current = {
  allowed: boolean;
  instance_id: string;
  limits: Maxima;
  session?: Session | null;
};
export type Summary = {
  id: string;
  request_id: string;
  started_at: string;
  method: string;
  path: string;
  model: string;
  protocol: 'HTTP' | 'SSE' | 'WS' | 'Realtime';
  turn?: number;
  status: number;
  state: 'pending' | 'streaming' | 'completed' | 'incomplete' | 'failed' | 'cancelled' | 'stopped';
  duration_ms: number;
  auth_index?: string;
  attempts: number;
  sends: number;
  bytes: number;
  truncated: boolean;
  processing: boolean;
  omitted_reason?: string;
  error?: string;
};
export type Attempt = {
  control?: boolean;
  number: number;
  send: number;
  model: string;
  auth_index: string;
  provider: string;
  transport: string;
  status: number;
  duration_ms: number;
  error?: string;
  error_code?: string;
  upstream_request_id?: string;
  first_byte_ms?: number;
  outcome?: string;
};
export type Part = {
  id: string;
  kind: Kind;
  send: number;
  content_type: string;
  observed_bytes: number;
  retained_bytes: number;
  truncated: boolean;
  omitted_reason?: string;
  processing: boolean;
};
export type CaptureEvent = {
  part_id: string;
  kind: Kind;
  send: number;
  seq: number;
  at_ms: number;
  type: string;
  bytes: number;
  offset: number;
};
export type Directory = {
  record: Summary;
  attempts: Attempt[];
  parts: Part[];
  events: CaptureEvent[];
};
export type Chunk = {
  text: string;
  next_offset?: number;
  truncated: boolean;
  omitted_reason?: string;
};
export type RecordPage = { items: Summary[]; total: number; version: number };
export type Query = { offset: number; requestId: string; failed: boolean };
export type Command = 'stop' | 'clear' | 'destroy';
