import { RequestBodyAuditCard } from '@/components/config/RequestBodyAuditCard';
import { RequestBodyReleaseCard } from '@/components/config/RequestBodyReleaseCard';
import { ChatGptWebAccountInfoPanel } from '@/features/chatgptWeb/components/ChatGptWebAccountInfoPanel';
import { ChatGptWebImportPanel } from '@/features/chatgptWeb/components/ChatGptWebImportPanel';
import { ChatGptWebSentinelPanel } from '@/features/chatgptWeb/components/ChatGptWebSentinelPanel';
import { ChatGptWebLoginProxyPanel } from '@/features/chatgptWeb/components/ChatGptWebLoginProxyPanel';
import { ChatGptWebBrowserRegionPanel } from '@/features/chatgptWeb/components/ChatGptWebBrowserRegionPanel';
import { ChatGptWebUsageCachePanel } from '@/features/chatgptWeb/components/ChatGptWebUsageCachePanel';

import type { VisualConfigEditorProps } from './settingsTypes';
import type { useConfigPanels } from './useConfigPanels';

type PanelProps = {
  bindings: ReturnType<typeof useConfigPanels>['bindings'];
  active: boolean;
  disabled: boolean;
  externalSaving: boolean;
  focusTarget?: string;
};

export function RequestPanels({ bindings, ...shared }: PanelProps) {
  return (
    <>
      <RequestBodyReleaseCard {...bindings.release} {...shared} embedded />
      <RequestBodyAuditCard {...bindings.audit} {...shared} embedded />
    </>
  );
}

type WebProps = PanelProps &
  Pick<VisualConfigEditorProps, 'values' | 'onChange'> & {
    dirtyFields: string[];
    connectionGenerationKey: string;
  };

export function ChatGptWebPanels({
  bindings,
  connectionGenerationKey,
  values,
  dirtyFields,
  onChange,
  ...shared
}: WebProps) {
  const scoped = { ...shared, connectionGenerationKey };
  return (
    <>
      <ChatGptWebImportPanel {...bindings.importSettings} {...scoped} />
      <ChatGptWebAccountInfoPanel {...bindings.accountInfo} {...scoped} />
      <ChatGptWebLoginProxyPanel {...bindings.loginProxy} {...scoped} />
      <ChatGptWebBrowserRegionPanel {...bindings.browserRegion} {...scoped} />
      <ChatGptWebUsageCachePanel
        {...bindings.usageCache}
        {...scoped}
        imageProfiles={{
          mode: values.chatgptWebImageUsageProfile,
          overrides: values.chatgptWebImageUsageModelProfiles,
          models: values.chatgptWebImageModels,
          legacyModel: values.images.imageModel,
          dirty:
            dirtyFields.includes('chatgptWebImageUsageProfile') ||
            dirtyFields.includes('chatgptWebImageUsageModelProfiles'),
          onChange,
        }}
      />
      <ChatGptWebSentinelPanel {...bindings.sentinel} {...shared} embedded />
    </>
  );
}
