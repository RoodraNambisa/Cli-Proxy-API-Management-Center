import type { GrokModelRoutingDraft } from '@/utils/grokModelRouting';
import type { HeaderEntry } from '@/utils/headers';

export const GROK_DEFAULT_KEYS = [
  'max_output_tokens',
  'reasoning.effort',
  'temperature',
  'top_p',
  'service_tier',
  'tool_choice',
  'parallel_tool_calls',
  'stream_tool_calls',
] as const;
export type GrokDefaultKey = (typeof GROK_DEFAULT_KEYS)[number];
export interface GrokVisualConfig {
  chatMode: string;
  imageToolPolicy: string;
  dynamicHeaders: boolean;
  officialBuild: boolean;
  clientMode: string;
  requestCompression: string;
  upstreamMode: string;
  routing: GrokModelRoutingDraft;
  userAgent: string;
  clientVersion: string;
  clientIdentifier: string;
  headers: HeaderEntry[];
  passthrough: boolean;
  spoof: boolean;
  convergence: boolean;
  poolSize: string;
  confuse: boolean;
  webSearch: boolean;
  xSearch: boolean;
  defaults: Record<GrokDefaultKey, string>;
}
