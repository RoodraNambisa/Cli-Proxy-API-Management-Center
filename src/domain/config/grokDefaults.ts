import type { GrokVisualConfig } from '@/types/grok';
import { emptyGrokModelRouting } from '@/utils/grokModelRouting';

export const DEFAULT_GROK_CONFIG: GrokVisualConfig = {
  chatMode: 'responses',
  imageToolPolicy: 'remove',
  dynamicHeaders: false,
  officialBuild: false,
  clientMode: 'headless',
  requestCompression: 'none',
  upstreamMode: 'cli',
  routing: emptyGrokModelRouting(),
  userAgent: '',
  clientVersion: '',
  clientIdentifier: '',
  headers: [],
  passthrough: false,
  spoof: false,
  convergence: false,
  poolSize: '4',
  confuse: false,
  webSearch: false,
  xSearch: false,
  defaults: {
    max_output_tokens: '',
    'reasoning.effort': '',
    temperature: '',
    top_p: '',
    service_tier: '',
    tool_choice: '',
    parallel_tool_calls: '',
    stream_tool_calls: '',
  },
};
