import { type ReactNode } from 'react';
import type { useNavigate } from 'react-router-dom';
import { type ConfigPageId } from '@/components/config/configCatalog';
import type {
  CodexCustomModelValidationErrors,
  VisualConfigValidationErrors,
  VisualConfigValues,
} from '@/types/visualConfig';
import type { useChannelProviders } from '@/hooks/useChannelProviders';
import type { useSettingsCapabilities } from '@/features/config/useSettingsCapabilities';
import type { VisualDocumentValues } from './document/read';
import type { useSettingsIssues } from '@/features/config/useSettingsIssues';

export interface VisualConfigEditorProps {
  sourceYaml?: string;
  openVisual?: () => boolean;
  currentLayer?: boolean;
  visualActive?: boolean;
  values: VisualConfigValues;
  baselineValues: VisualDocumentValues;
  validationErrors?: VisualConfigValidationErrors;
  codexCustomModelValidationErrors?: CodexCustomModelValidationErrors;
  hasPayloadValidationErrors?: boolean;
  disabled?: boolean;
  dirtyFields?: string[];
  requestBodyDirty?: boolean;
  requestBodyErrorCount?: number;
  chatGptWebSentinelDirty?: boolean;
  chatGptWebSentinelErrorCount?: number;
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
