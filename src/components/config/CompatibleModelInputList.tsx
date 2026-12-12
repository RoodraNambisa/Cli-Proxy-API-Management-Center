import type { ComponentProps } from 'react';
import { ModelInputList } from '@/components/ui/ModelInputList';
import { useConfigStore } from '@/stores/useConfigStore';

export function CompatibleModelInputList(props: ComponentProps<typeof ModelInputList>) {
  const compactionSupported = useConfigStore(
    (state) => state.config?.raw?.['codex-compat-compaction-supported'] === true
  );
  return <ModelInputList {...props} showCompatibility compactionSupported={compactionSupported} />;
}
