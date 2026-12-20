import { useConfigStore } from '@/stores/useConfigStore';
import { asRecord } from './document/yaml';

function modelList(preset: unknown): string[] {
  return Array.isArray(preset) && preset.every((name) => typeof name === 'string' && name.trim())
    ? preset
    : [];
}

// Older servers expose only the configured values. Leave their implicit
// allowlists empty rather than guessing which model IDs they support.
export function useCodexImageDefaults() {
  const catalog = useConfigStore((s) => asRecord(s.config?.raw?.['codex-image-model-defaults']));
  const model = catalog?.default;
  return {
    defaultModel: typeof model === 'string' && model.trim() ? model.trim() : 'gpt-image-2',
    tools: modelList(catalog?.tools),
    native: modelList(catalog?.native),
  };
}
