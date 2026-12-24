import { assertNotAborted } from '@/services/api/requestSignal';
import { createRef, useCallback, useState, type RefObject } from 'react';
import type { ConfigPanelHandle, PanelReloadIntent } from '@/components/config/panelHandle';
import type { ConfigWriteVersion } from '@/services/api/configVersion';

// Entries are saved sequentially in this order. Each successful write
// advances the configuration version for the next independent panel.
const panels = {
  release: 'request-body-release',
  audit: 'request-body-audit',
  importSettings: 'config-chatgpt-web-import',
  accountInfo: 'config-chatgpt-web-account-info',
  loginProxy: 'config-chatgpt-web-login-proxy',
  browserRegion: 'config-chatgpt-web-browser-region',
  sentinel: 'config-chatgpt-web-sentinel',
  usageCache: 'config-chatgpt-web-usage-cache',
} as const;
type Name = keyof typeof panels;
type PanelId = (typeof panels)[Name];
type Binding = {
  ref: RefObject<ConfigPanelHandle | null>;
  onDirtyChange: (dirty: boolean) => void;
  onErrorCountChange: (errors: number) => void;
};
type Panel = { id: PanelId; ref: Binding['ref'] };
type State = { dirty?: boolean; errors?: number };
const names = Object.keys(panels) as Name[];

export type PanelSaveResult = { succeeded: PanelId[]; failed: PanelId[] };
export async function saveChangedPanels(
  changed: Panel[],
  version: ConfigWriteVersion | undefined,
  signal: AbortSignal,
  beforeLegacyWrite?: (previousWrite: boolean) => Promise<void>
): Promise<PanelSaveResult> {
  const result: PanelSaveResult = { succeeded: [], failed: [] };
  for (const { id, ref } of changed) {
    assertNotAborted(signal);
    if (!version && beforeLegacyWrite) {
      await beforeLegacyWrite(result.succeeded.length > 0);
      assertNotAborted(signal);
    }
    const panel = ref.current;
    const ok = panel && (version ? await panel.save(version) : await panel.save());
    assertNotAborted(signal);
    if (version?.conflict) throw Object.assign(new Error('config_changed'), { status: 412 });
    result[ok ? 'succeeded' : 'failed'].push(id);
  }
  return result;
}

export function useConfigPanels() {
  const [state, setState] = useState<Partial<Record<Name, State>>>({});
  // Stable callbacks let a panel report changes without re-running its
  // load and validation effects each time another form input changes.
  const [bindings] = useState(() => {
    const controls = {} as Record<Name, Binding>;
    for (const name of names) {
      const patch = (key: keyof State, value: boolean | number) => {
        setState((previous) =>
          previous[name]?.[key] === value
            ? previous
            : { ...previous, [name]: { ...previous[name], [key]: value } }
        );
      };
      controls[name] = {
        ref: createRef<ConfigPanelHandle>(),
        onDirtyChange: (dirty) => patch('dirty', dirty),
        onErrorCountChange: (errors) => patch('errors', errors),
      };
    }
    return controls;
  });
  const reload = useCallback(
    async (exclude: Panel[] = [], intent: PanelReloadIntent = 'preserve') => {
      await Promise.all(
        names.map((name) => {
          if (exclude.some((panel) => panel.id === panels[name])) return;
          return bindings[name].ref.current?.reload(intent);
        })
      );
    },
    [bindings]
  );

  const changed: Panel[] = [];
  const request = { dirty: false, errors: 0 };
  const web = { dirty: false, errors: 0 };
  for (const name of names) {
    const active = state[name];
    if (!active?.dirty) continue;
    changed.push({ id: panels[name], ref: bindings[name].ref });
    const group = name === 'release' || name === 'audit' ? request : web;
    group.dirty = true;
    group.errors += active.errors ?? 0;
  }
  return { bindings, changed, reload, request, web };
}
