import { type ReactNode } from 'react';
import type { useNavigate } from 'react-router-dom';
import { type ConfigPageId } from '@/components/config/configCatalog';
import type { VisualConfigValues } from '@/types/visualConfig';
import type { useChannelProviders } from '@/hooks/useChannelProviders';
import type { useSettingsCapabilities } from '@/features/config/useSettingsCapabilities';
import type { VisualDocumentValues } from './document/read';
import type { SettingsIssueInputs, useSettingsIssues } from '@/features/config/useSettingsIssues';

export interface VisualConfigEditorProps extends SettingsIssueInputs {
  sourceYaml?: string;
  openVisual?: () => boolean;
  currentLayer?: boolean;
  visualActive?: boolean;
  values: VisualConfigValues;
  baselineValues: VisualDocumentValues;
  disabled?: boolean;
  dirtyFields?: string[];
  requestBodyDirty?: boolean;
  chatGptWebSentinelDirty?: boolean;
  chatGptWebConnectionGenerationKey?: string;
  renderRequestBodyPanels?: (options: { focusTarget?: string }) => ReactNode;
  renderChatGptWebSentinel?: (options: { active: boolean; focusTarget?: string }) => ReactNode;
  onChange: (values: Partial<VisualConfigValues>) => void;
}

export type SettingsSectionProps = Required<
  Pick<VisualConfigEditorProps, 'disabled' | 'dirtyFields' | 'chatGptWebConnectionGenerationKey'>
> &
  Pick<
    VisualConfigEditorProps,
    | 'sourceYaml'
    | 'values'
    | 'baselineValues'
    | 'validationErrors'
    | 'codexCustomModelValidationErrors'
    | 'onChange'
  > & {
    focusTarget?: string;
    focusRequest: number;
    selectedPriority?: string;
    priorityFocus?: string;
    selectedSubscription?: number;
    jumpTo: (dest: import('./findSettings').JumpTarget) => void;
    activePageId: ConfigPageId;
    providerOptions: ReturnType<typeof useChannelProviders>['runtime'];
    navigate: ReturnType<typeof useNavigate>;
  } & ReturnType<typeof useSettingsCapabilities> &
  ReturnType<typeof useSettingsIssues>;
