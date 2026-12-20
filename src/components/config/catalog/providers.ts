import serverDefaults from '@/contracts/server-defaults.json';
import type { ConfigSearchDefinition } from './types';
export const imageSearchNames = serverDefaults.images.webModels.map(({id})=>id);
export const nativeImageSearchNames = serverDefaults.images.nativeModels;
export const antigravitySettings: ConfigSearchDefinition[] = [
  {
    id: 'config-antigravity-credits',
    pageId: 'provider-antigravity',
    labelKey: 'config_management.visual.sections.quota.antigravity_credits',
    yamlKeys: ['quota-exceeded.antigravity-credits'],
  },
];

export const grokSettings: ConfigSearchDefinition[] = [
  {
    id: 'config-grok-upstream',
    pageId: 'provider-grok',
    labelKey: 'grok_upstream.title',
    yamlKeys: ['xai.default-base-url-mode', 'base_url'],
    aliases: ['grok', 'upstream', '上游', '区域节点'],
  },
  {
    id: 'config-grok-chat-mode',
    pageId: 'provider-grok',
    labelKey: 'config_management.grok.chat_mode',
    yamlKeys: ['xai.chat-completions-mode'],
    aliases: ['grok', 'chat', 'direct', '直连', '转换', 'responses'],
  },
  {
    id: 'config-grok-model-routing',
    pageId: 'provider-grok',
    labelKey: 'grok_routing.title',
    yamlKeys: ['xai.model-catalog-sources', 'xai.model-routes'],
    aliases: ['grok', '模型路由', '合并模型目录', 'model routing', 'catalog sources'],
  },
  {
    id: 'config-grok-headers',
    pageId: 'provider-grok',
    labelKey: 'config_management.grok.headers',
    yamlKeys: [
      'xai.headers',
      'xai.header-defaults',
      'xai.user-agent',
      'xai.client-version',
      'xai.client-identifier',
    ],
    aliases: ['grok'],
  },
  {
    id: 'config-grok-identity',
    pageId: 'provider-grok',
    labelKey: 'config_management.grok.identity',
    yamlKeys: [
      'xai.passthrough-client-identity',
      'xai.spoof-session-identity',
      'xai.session-identity-convergence',
      'xai.session-identity-pool-size',
      'xai.identity-confuse',
    ],
    aliases: ['grok'],
  },
  {
    id: 'config-grok-parameters',
    pageId: 'provider-grok',
    labelKey: 'config_management.grok.parameters',
    yamlKeys: ['xai.request-defaults', 'xai.inject-web-search', 'xai.inject-x-search'],
    aliases: ['grok'],
  },
  {
    id: 'config-grok-videos',
    capability: 'videosSupported',
    pageId: 'provider-grok',
    labelKey: 'openai_videos.title',
    yamlKeys: ['video-result-auth-cache-ttl'],
    aliases: ['/openai/v1/videos', 'xai', 'sora-2'],
  },
  {
    id: 'config-grok-auth',
    pageId: 'provider-grok',
    labelKey: 'config_management.settings_center.grok.auth_files',
    yamlKeys: ['xai', 'grok', 'using_api', 'websockets'],
  },
];
