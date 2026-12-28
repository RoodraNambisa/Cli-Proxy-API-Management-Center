import { useMemo } from 'react';
import { useConfigStore } from '@/stores/useConfigStore';
import { asRecord } from './document/yaml';

const modelName = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

// Protocol support is read-only metadata, independent of the project API settings.
export function useCodexRealtimeModels() {
  const raw = useConfigStore((s) => s.config?.raw?.['codex-realtime-models']);
  return useMemo(() => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    return raw.flatMap((entry) => {
      const row = asRecord(entry);
      const id = modelName(row?.id);
      if (!id || seen.has(id)) return [];
      if (typeof row?.webrtc !== 'boolean' || typeof row.websocket !== 'boolean') return [];
      seen.add(id);
      return {
        id,
        webrtc: row.webrtc,
        websocket: row.websocket,
        protocol:
          row.protocol === 'transcription' || row.protocol === 'translation'
            ? row.protocol
            : undefined,
        webrtcModel: modelName(row.webrtc_model),
        websocketModel: modelName(row.websocket_model),
      };
    });
  }, [raw]);
}
