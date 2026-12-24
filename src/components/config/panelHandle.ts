import type { ConfigWriteVersion } from '@/services/api/configVersion';

// Only a user-confirmed reload may replace pending edits. Background refreshes
// always preserve the draft and its conflict status.
export type PanelReloadIntent = 'preserve' | 'discard';

export type ConfigPanelHandle = {
  save: (version?: ConfigWriteVersion) => Promise<boolean>;
  reload: (intent?: PanelReloadIntent) => Promise<void>;
  reset: () => void;
  validate: () => boolean;
};
