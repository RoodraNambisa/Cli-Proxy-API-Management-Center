import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ConfigPage } from '@/pages/ConfigPage';
import { useStartupStatusStore } from '@/stores/useStartupStatusStore';
import { apiClient } from '@/services/api/client';
import { apiKeysApi } from '@/services/api/apiKeys';
import type { ConfigWriteVersion } from '@/services/api/configVersion';
import { AxiosHeaders } from 'axios';

const harness = vi.hoisted(() => ({
  connectionGeneration: 0,
  visualDirty: false,
  releaseDirty: false,
  auditDirty: false,
  importDirty: false,
  accountInfoDirty: false,
  loginProxyDirty: false,
  browserRegionDirty: false,
  sentinelDirty: false,
  usageCacheDirty: false,
  mergedYaml: 'request-retry: 1\n',
  fetchYaml: vi.fn(),
  saveYaml: vi.fn(),
  applyVisualChanges: vi.fn(),
  loadVisualValues: vi.fn(),
  releaseSave: vi.fn(),
  releaseReload: vi.fn(),
  auditSave: vi.fn(),
  auditReload: vi.fn(),
  importSave: vi.fn(),
  importReload: vi.fn(),
  accountInfoSave: vi.fn(),
  accountInfoReload: vi.fn(),
  loginProxySave: vi.fn(),
  browserRegionSave: vi.fn(),
  loginProxyReload: vi.fn(),
  browserRegionReload: vi.fn(),
  sentinelSave: vi.fn(),
  sentinelReload: vi.fn(),
  usageCacheSave: vi.fn(),
  usageCacheReload: vi.fn(),
  showNotification: vi.fn(),
  showConfirmation: vi.fn(),
  clearConfigCache: vi.fn(),
  fetchSharedConfig: vi.fn(),
  translate: vi.fn(),
  pageTransitionLayer: null as { isCurrentLayer: boolean } | null,
}));

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({ t: harness.translate }),
  };
});

vi.mock('@/components/common/PageTransitionLayer', () => ({
  usePageTransitionLayer: () => harness.pageTransitionLayer,
}));

vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: () => false,
}));

vi.mock('@/hooks/useVisualConfig', () => ({
  useVisualConfig: () => ({
    visualValues: {images: {imageModel: 'gpt-image-2'}, chatgptWebImageModels: [], chatgptWebImageUsageProfile: 'by-model', chatgptWebImageUsageModelProfiles: {}},
    baselineValues: {},
    visualDirty: harness.visualDirty,
    visualDirtyFields: [],
    visualParseError: '',
    visualValidationErrors: {},
    visualCodexCustomModelValidationErrors: [],
    visualHasCodexCustomModelValidationErrors: false,
    visualHasPayloadValidationErrors: false,
    loadVisualValuesFromYaml: harness.loadVisualValues,
    applyVisualChangesToYaml: harness.applyVisualChanges,
    setVisualValues: vi.fn(),
  }),
}));

vi.mock('@/services/api/configFile', () => ({
  configFileApi: {
    fetchConfigYaml: harness.fetchYaml,
    saveConfigYaml: harness.saveYaml,
  },
}));

vi.mock('@/stores', () => {
  const useConfigStore = Object.assign(() => undefined, {
    getState: () => ({
      clearCache: harness.clearConfigCache,
      fetchConfig: harness.fetchSharedConfig,
    }),
  });

  return {
    useNotificationStore: (selector: (state: Record<string, unknown>) => unknown) =>
      selector({
        showNotification: harness.showNotification,
        showConfirmation: harness.showConfirmation,
      }),
    useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
      selector({ connectionStatus: 'connected', connectionGeneration: harness.connectionGeneration }),
    useThemeStore: (selector: (state: Record<string, unknown>) => unknown) =>
      selector({ resolvedTheme: 'light' }),
    useConfigStore,
  };
});

vi.mock('@/components/config/VisualConfigEditor', () => {
  return {
    VisualConfigEditor: ({
      renderRequestBodyPanels,
      renderChatGptWebSentinel,
    }: {
      renderRequestBodyPanels?: (options: { focusTarget?: string }) => React.ReactNode;
      renderChatGptWebSentinel?: (options: {
        active: boolean;
        focusTarget?: string;
      }) => React.ReactNode;
    }) => (
      <div>
        {renderRequestBodyPanels?.({})}
        {renderChatGptWebSentinel?.({ active: true })}
      </div>
    ),
  };
});

vi.mock('@/components/config/RequestBodyReleaseCard', async () => {
  const React = await import('react');
  type Props = {
    active?: boolean;
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    RequestBodyReleaseCard: React.forwardRef<Handle, Props>(function MockReleaseCard(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.releaseDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async (version?: ConfigWriteVersion) => {
            const success = (await harness.releaseSave(version)) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.releaseReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>release-panel</div>;
    }),
  };
});

vi.mock('@/components/config/RequestBodyAuditCard', async () => {
  const React = await import('react');
  type Props = {
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    RequestBodyAuditCard: React.forwardRef<Handle, Props>(function MockAuditCard(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.auditDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async (version?: ConfigWriteVersion) => {
            const success = (await harness.auditSave(version)) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.auditReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>audit-panel</div>;
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebSentinelPanel', async () => {
  const React = await import('react');
  type Props = {
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebSentinelPanel: React.forwardRef<Handle, Props>(function MockSentinelPanel(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.sentinelDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.sentinelSave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.sentinelReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>sentinel-panel</div>;
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebImportPanel', async () => {
  const React = await import('react');
  type Props = {
    active?: boolean;
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebImportPanel: React.forwardRef<Handle, Props>(function MockImportPanel(
      { active, onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.importDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.importSave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.importReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return (
        <div data-testid="import-panel" data-active={String(active)}>
          import-panel
        </div>
      );
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebAccountInfoPanel', async () => {
  const React = await import('react');
  type Props = {
    active: boolean;
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebAccountInfoPanel: React.forwardRef<Handle, Props>(function MockAccountInfoPanel(
      { active, onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.accountInfoDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.accountInfoSave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.accountInfoReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return (
        <div data-testid="account-info-panel" data-active={String(active)}>
          account-info-panel
        </div>
      );
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebUsageCachePanel', async () => {
  const React = await import('react');
  type Props = {
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebUsageCachePanel: React.forwardRef<Handle, Props>(function MockUsageCachePanel(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.usageCacheDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.usageCacheSave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.usageCacheReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>usage-cache-panel</div>;
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebLoginProxyPanel', async () => {
  const React = await import('react');
  type Props = {
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebLoginProxyPanel: React.forwardRef<Handle, Props>(function MockLoginProxyPanel(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.loginProxyDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.loginProxySave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.loginProxyReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>login-proxy-panel</div>;
    }),
  };
});

vi.mock('@/features/chatgptWeb/components/ChatGptWebBrowserRegionPanel', async () => {
  const React = await import('react');
  type Props = {
    onDirtyChange?: (dirty: boolean) => void;
    onErrorCountChange?: (count: number) => void;
  };
  type Handle = {
    save: () => Promise<boolean>;
    reload: () => Promise<void>;
    reset: () => void;
    validate: () => boolean;
  };

  return {
    ChatGptWebBrowserRegionPanel: React.forwardRef<Handle, Props>(function MockBrowserRegionPanel(
      { onDirtyChange, onErrorCountChange },
      ref
    ) {
      React.useEffect(() => {
        onDirtyChange?.(harness.browserRegionDirty);
        onErrorCountChange?.(0);
      }, [onDirtyChange, onErrorCountChange]);
      React.useImperativeHandle(
        ref,
        () => ({
          save: async () => {
            const success = (await harness.browserRegionSave()) !== false;
            if (success) onDirtyChange?.(false);
            return success;
          },
          reload: async () => {
            await harness.browserRegionReload();
          },
          reset: vi.fn(),
          validate: () => true,
        }),
        [onDirtyChange]
      );
      return <div>browser-region-panel</div>;
    }),
  };
});

vi.mock('@/components/config/DiffModal', () => ({
  DiffModal: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? (
      <button type="button" onClick={onConfirm}>
        confirm-diff
      </button>
    ) : null,
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/config']}>
      <ConfigPage />
    </MemoryRouter>
  );
}

async function clickSave() {
  const saveButton = screen.getByRole('button', { name: 'config_management.save' });
  await waitFor(() => expect(saveButton.hasAttribute('disabled')).toBe(false));
  fireEvent.click(saveButton);
}

describe('ConfigPage save coordination', () => {
  beforeEach(() => {
    localStorage.clear();
    useStartupStatusStore.getState().reset();
    harness.connectionGeneration = 0;
    harness.visualDirty = false;
    harness.releaseDirty = false;
    harness.auditDirty = false;
    harness.importDirty = false;
    harness.accountInfoDirty = false;
    harness.loginProxyDirty = false;
    harness.browserRegionDirty = false;
    harness.sentinelDirty = false;
    harness.usageCacheDirty = false;
    harness.pageTransitionLayer = null;
    harness.mergedYaml = 'request-retry: 1\n';
    for (const mock of Object.values(harness)) {
      if (typeof mock === 'function' && 'mockReset' in mock) mock.mockReset();
    }
    harness.fetchYaml.mockResolvedValue('request-retry: 0\n');
    harness.saveYaml.mockResolvedValue(undefined);
    harness.applyVisualChanges.mockImplementation(() => harness.mergedYaml);
    harness.loadVisualValues.mockReturnValue({ ok: true });
    harness.releaseSave.mockResolvedValue(true);
    harness.releaseReload.mockResolvedValue(undefined);
    harness.auditSave.mockResolvedValue(true);
    harness.auditReload.mockResolvedValue(undefined);
    harness.importSave.mockResolvedValue(true);
    harness.importReload.mockResolvedValue(undefined);
    harness.accountInfoSave.mockResolvedValue(true);
    harness.accountInfoReload.mockResolvedValue(undefined);
    harness.loginProxySave.mockResolvedValue(true);
    harness.browserRegionSave.mockResolvedValue(true);
    harness.loginProxyReload.mockResolvedValue(undefined);
    harness.browserRegionReload.mockResolvedValue(undefined);
    harness.sentinelSave.mockResolvedValue(true);
    harness.sentinelReload.mockResolvedValue(undefined);
    harness.usageCacheSave.mockResolvedValue(true);
    harness.usageCacheReload.mockResolvedValue(undefined);
    harness.fetchSharedConfig.mockResolvedValue(undefined);
    harness.translate.mockImplementation((key: string) => key);
  });

  test('keeps local edits when another editor saved before diff preparation', async () => {
    harness.visualDirty = true;
    let version = '"before"';
    harness.fetchYaml.mockImplementation(async (_connection, _signal, onVersion) => {
      onVersion(version);
      return 'request-retry: 0\n';
    });
    renderPage();
    await waitFor(() => expect(harness.loadVisualValues).toHaveBeenCalledOnce());
    version = '"other-window"';
    await clickSave();
    expect((await screen.findByRole('alert')).textContent).toContain('config_management.version_conflict');
    expect(harness.applyVisualChanges).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenCalledOnce();
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(screen.queryByText('confirm-diff')).toBeNull();
  });

  test('fails closed on a version change during confirmation and skips dirty panels', async () => {
    harness.visualDirty = true;
    harness.releaseDirty = true;
    harness.fetchYaml.mockImplementation(async (_connection, _signal, onVersion) => {
      onVersion('"before"');
      return 'request-retry: 0\n';
    });
    harness.saveYaml.mockRejectedValueOnce({status:412});
    renderPage();
    await clickSave();
    fireEvent.click(await screen.findByRole('button', {name:'confirm-diff'}));
    await screen.findByRole('alert');
    expect(harness.saveYaml).toHaveBeenCalledOnce();
    expect(harness.saveYaml.mock.calls[0][1].version).toBeTruthy();
    expect(harness.loadVisualValues).toHaveBeenCalledOnce();
    expect(harness.releaseSave).not.toHaveBeenCalled();
    expect(screen.queryByText('confirm-diff')).toBeNull();
    expect(screen.getByRole('button', {name:'config_management.save'}).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', {name:'config_management.reload'}));
    expect(harness.showConfirmation).toHaveBeenCalledOnce();
  });

  test.each(['allowedPriorities', 'excludedPriorities', 'providers'] as const)(
    'waits for an in-flight %s update before preparing the global YAML save',
    async (field) => {
      harness.visualDirty = true;
      renderPage();
      await waitFor(() => expect(harness.loadVisualValues).toHaveBeenCalled());
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => { finish = resolve; });
      const patch = vi.spyOn(apiClient, 'patch').mockReturnValue(pending);
      const update = field === 'providers'
        ? apiKeysApi.updateGroup('fixture', ['codex'])
        : apiKeysApi.updatePriorities('fixture', field, [1]);
      try {
        await clickSave();
        await act(async () => {});
        expect(harness.fetchYaml).toHaveBeenCalledTimes(1);
        expect(harness.applyVisualChanges).not.toHaveBeenCalled();
        const latest = 'request-retry: 0\napi-key-groups: [{api-key: fixture, allowed-priorities: [1]}]\n';
        harness.fetchYaml.mockResolvedValue(latest);
        harness.applyVisualChanges.mockImplementation((yaml: string) => yaml.replace('request-retry: 0', 'request-retry: 1'));
        await act(async () => { finish(); await update; });
        fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));
        await waitFor(() => expect(harness.saveYaml).toHaveBeenCalledWith(latest.replace('request-retry: 0', 'request-retry: 1'), expect.objectContaining({ previousContent: expect.any(String), signal: expect.any(AbortSignal), connection: expect.any(Object) })));
      } finally {
        finish();
        await update;
        patch.mockRestore();
      }
    }
  );

  test('a rejected priority write does not block saving unrelated configuration', async () => {
    harness.visualDirty = true;
    renderPage();
    await waitFor(() => expect(harness.loadVisualValues).toHaveBeenCalled());
    let reject!: (reason: Error) => void;
    const pending = new Promise<void>((_, fail) => { reject = fail; });
    const patch = vi.spyOn(apiClient, 'patch').mockReturnValue(pending);
    const failure = new Error('fixture rejected');
    const update = apiKeysApi.updatePriorities('fixture', 'allowedPriorities', [1]).catch((error) => error);
    try {
      await clickSave();
      await act(async () => {});
      expect(harness.fetchYaml).toHaveBeenCalledTimes(1);
      await act(async () => { reject(failure); expect(await update).toBe(failure); });
      fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));
      await waitFor(() => expect(harness.saveYaml).toHaveBeenCalledWith(harness.mergedYaml, expect.objectContaining({ previousContent: expect.any(String), signal: expect.any(AbortSignal), connection: expect.any(Object) })));
    } finally {
      reject(failure);
      await update;
      patch.mockRestore();
    }
  });

  test.each([false, true])('keeps failed audit edits on their own version (YAML save=%s)', async (yaml) => {
    harness.visualDirty = yaml;
    harness.releaseDirty = !yaml;
    harness.auditDirty = true;
    let tag = '"A"';
    harness.fetchYaml.mockImplementation(async (_connection, _signal, onVersion) => {
      onVersion(tag);
      return tag === '"C"' ? 'request-body-audit: {keywords: [other]}\n' : 'request-retry: 0\n';
    });
    const write = vi
      .spyOn(apiClient, 'requestRawAtConnection')
      .mockResolvedValueOnce({
        headers: { etag: '"B"' },
        status: 200,
        statusText: 'OK',
        data: { status: 'ok', applied: true },
        config: { headers: new AxiosHeaders() },
      })
      .mockRejectedValueOnce({ status: 500 });
    harness.saveYaml.mockImplementation(async (text, { version }) => {
      await version.write('PUT', '/config.yaml', text);
    });
    harness.releaseSave.mockImplementation(async (version: ConfigWriteVersion) => {
      await version.write('PUT', '/request-body-release', {});
      return true;
    });
    harness.auditSave.mockImplementation(async (version: ConfigWriteVersion) => {
      await expect(version.write('PUT', '/request-body-audit', {})).rejects.toMatchObject({ status: 500 });
      tag = '"C"';
      return false;
    });
    try {
      renderPage();
      await clickSave();
      if (yaml) fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));
      await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(yaml ? 3 : 2));
      expect(screen.getByRole('alert').textContent).toContain('config_management.version_conflict');
      expect(harness.auditReload).not.toHaveBeenCalled();
      expect(write.mock.calls.map(([, opts]) => opts.headers?.['If-Match'])).toEqual(['"A"', '"B"']);
      const save = screen.getByRole('button', { name: 'config_management.save' });
      expect(save.hasAttribute('disabled')).toBe(true);
      fireEvent.click(save);
      expect(harness.auditSave).toHaveBeenCalledOnce();
    } finally {
      write.mockRestore();
    }
  });

  test.each([false, true])(
    'stops before an unversioned panel could drop a new document (between panels=%s)',
    async (betweenPanels) => {
      harness.releaseDirty = true;
      harness.auditDirty = true;
      const original = 'request-retry: 0\n';
      harness.fetchYaml.mockResolvedValueOnce(original);
      if (betweenPanels) harness.fetchYaml.mockResolvedValueOnce(original);
      harness.fetchYaml.mockResolvedValue(original + '---\nnotes: concurrent\n');
      renderPage();
      await clickSave();
      expect((await screen.findByRole('alert')).textContent).toContain(
        'config_management.version_conflict'
      );
      expect(harness.releaseSave).toHaveBeenCalledTimes(betweenPanels ? 1 : 0);
      expect(harness.auditSave).not.toHaveBeenCalled();
      expect(harness.saveYaml).not.toHaveBeenCalled();
    }
  );

  test('refreshes the YAML snapshot after a sidecar-only save', async () => {
    harness.releaseDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-body-release:\n  enable: true\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(3));
    expect(harness.fetchYaml.mock.invocationCallOrder[1]).toBeLessThan(
      harness.releaseSave.mock.invocationCallOrder[0]
    );
    expect(harness.fetchYaml.mock.invocationCallOrder[2]).toBeGreaterThan(
      harness.releaseSave.mock.invocationCallOrder[0]
    );
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'request-body-release:\n  enable: true\n'
    );
  });

  test('keeps configuration writes disabled while startup is initializing', async () => {
    harness.visualDirty = true;
    useStartupStatusStore.setState({
      snapshot: {
        phase: 'auth_loading',
        status: 'initializing',
        ready: false,
        degraded: false,
        started_at: '2026-08-18T00:00:00Z',
        updated_at: '2026-08-18T00:00:01Z',
        issues: [],
        stages: [],
      },
      support: 'supported',
    });

    renderPage();
    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalled());
    const saveButton = screen.getByRole('button', { name: 'config_management.save' });
    expect(saveButton.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getAllByText('config_management.status_startup_read_only').length
    ).toBeGreaterThan(0);
    expect(harness.saveYaml).not.toHaveBeenCalled();
  });

  test('saves Sentinel through the unified sidecar flow and refreshes YAML', async () => {
    harness.sentinelDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  sentinel:\n    sdk-workers: 4\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.sentinelSave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  sentinel:\n    sdk-workers: 4\n'
    );
  });

  test('saves ChatGPT Web import settings through the unified sidecar flow', async () => {
    harness.importDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  import:\n    workers: 8\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.importSave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  import:\n    workers: 8\n'
    );
  });

  test('saves ChatGPT Web account info through the unified sidecar flow', async () => {
    harness.accountInfoDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  account-info:\n    refresh-workers: 6\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.accountInfoSave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  account-info:\n    refresh-workers: 6\n'
    );
  });

  test('deactivates account-info polling outside the visible current visual layer', async () => {
    const firstRender = renderPage();
    const accountInfoPanel = await screen.findByTestId('account-info-panel');
    expect(accountInfoPanel.getAttribute('data-active')).toBe('true');

    const sourceTab = screen.getByRole('button', { name: 'config_management.tabs.source' });
    await waitFor(() => expect(sourceTab.hasAttribute('disabled')).toBe(false));
    fireEvent.click(sourceTab);
    await waitFor(() => expect(accountInfoPanel.getAttribute('data-active')).toBe('false'));
    firstRender.unmount();

    localStorage.setItem('config-management:tab', 'visual');
    harness.pageTransitionLayer = { isCurrentLayer: false };
    renderPage();
    expect((await screen.findByTestId('account-info-panel')).getAttribute('data-active')).toBe(
      'false'
    );
  });

  test('saves ChatGPT Web usage cache through the unified sidecar flow', async () => {
    harness.usageCacheDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  estimate-token-usage: true\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.usageCacheSave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  estimate-token-usage: true\n'
    );
  });

  test('saves the ChatGPT Web login proxy through the unified sidecar flow', async () => {
    harness.loginProxyDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  login-proxy:\n    enabled: true\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.loginProxySave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  login-proxy:\n    enabled: true\n'
    );
  });

  test('saves the ChatGPT Web browser region through the unified sidecar flow', async () => {
    harness.browserRegionDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web: {}\n')
      .mockResolvedValueOnce('chatgpt-web:\n  browser-region:\n    auto-timezone: true\n');

    renderPage();
    await clickSave();

    await waitFor(() => expect(harness.browserRegionSave).toHaveBeenCalledTimes(1));
    expect(harness.saveYaml).not.toHaveBeenCalled();
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(
      'chatgpt-web:\n  browser-region:\n    auto-timezone: true\n'
    );
  });

  test.each([
    { section: 'chatgpt-web', field: 'tls-trust-anchors-enabled' },
    { section: 'codex', field: 'passthrough-prompt-cache-key' },
    { section: 'codex', field: 'optimize-multi-agent-v2' },
    { section: 'codex', field: 'estimate-claude-input-tokens' },
    { section: 'codex', field: 'observe-quota' },
    { section: 'codex', field: 'live-enabled' },
    { section: 'routing', field: 'session-affinity-across-priorities' },
    { section: 'routing', field: 'session-affinity-subagents' },
    { section: 'routing', field: 'session-affinity-lcp' },
  ].map(({ section, field }) => ({ section, field,
    before: section + ':\n  ' + field + ': false\n',
    after: section + ':\n  ' + field + ': true\n',
  })).concat([{ section: 'oauth-request-scoped-errors', field: 'codex',
    before: 'oauth-request-scoped-errors: {}\n',
    after: 'oauth-request-scoped-errors:\n  codex: [{status: 500, match-regexr: ["(?i)busy"], action: stop}]\n',
  }, { section: 'codex-api-key', field: 'models.display-name',
    before: 'codex-api-key: [{api-key: fixture, models: [{name: upstream}]}]\n',
    after: 'codex-api-key: [{api-key: fixture, models: [{name: upstream, display-name: "Readable label"}]}]\n',
  }, { section: 'codex-api-key', field: 'models.max-context-length',
    before: 'codex-api-key: [{api-key: fixture, models: [{name: upstream}]}]\n',
    after: 'codex-api-key: [{api-key: fixture, models: [{name: upstream, max-context-length: 131072}]}]\n',
  }, { section: 'codex-api-key', field: 'alpha-search',
    before: 'codex-api-key: [{api-key: fixture, base-url: "https://example.invalid"}]\n',
    after: 'codex-api-key: [{api-key: fixture, base-url: "https://example.invalid", alpha-search: true}]\n',
  }, { section: 'codex', field: 'live-media-relay',
    before: 'codex: {live-media-relay: {enabled: false}}\n',
    after: 'codex: {live-media-relay: {enabled: true, max-sessions: 32}}\n',
  }]))('keeps a rejected $section.$field draft and accepts it only after a successful retry', async ({ before, after }) => {
    harness.visualDirty = true;
    harness.mergedYaml = after;
    harness.fetchYaml.mockResolvedValue(before);
    harness.saveYaml.mockRejectedValueOnce(new Error('configuration rejected'));

    renderPage();
    await clickSave();
    const confirm = await screen.findByRole('button', { name: 'confirm-diff' });
    const loadedBeforeSave = harness.loadVisualValues.mock.calls.length;
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(harness.showNotification).toHaveBeenCalledWith(
        'notification.save_failed: configuration rejected', 'error'
      )
    );
    expect(harness.saveYaml).toHaveBeenLastCalledWith(harness.mergedYaml, expect.objectContaining({ previousContent: expect.any(String), signal: expect.any(AbortSignal), connection: expect.any(Object) }));
    expect(harness.loadVisualValues).toHaveBeenCalledTimes(loadedBeforeSave);
    expect(harness.showNotification).not.toHaveBeenCalledWith(
      'config_management.save_success', 'success'
    );
    expect(screen.getByRole('button', { name: 'confirm-diff' })).toBeTruthy();

    harness.fetchYaml.mockResolvedValue(harness.mergedYaml);
    fireEvent.click(screen.getByRole('button', { name: 'confirm-diff' }));
    await waitFor(() =>
      expect(harness.showNotification).toHaveBeenCalledWith(
        'config_management.save_success', 'success'
      )
    );
    expect(harness.saveYaml).toHaveBeenCalledTimes(2);
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith(harness.mergedYaml);
  });

  test('cancels old configuration reads after switching connection', async () => {
    let finish!: (value: string) => void;
    harness.fetchYaml.mockReturnValueOnce(new Promise<string>((resolve) => { finish = resolve; }));
    const page = renderPage();
    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledOnce());
    const signal = harness.fetchYaml.mock.calls[0][1] as AbortSignal;
    harness.connectionGeneration++;
    page.rerender(<MemoryRouter><ConfigPage /></MemoryRouter>);
    await waitFor(() => expect(harness.loadVisualValues).toHaveBeenCalledWith('request-retry: 0\n'));
    expect(signal.aborted).toBe(true);
    await act(async () => finish('chatgpt-web:\n  tls-trust-anchors-enabled: false\n'));
    expect(harness.loadVisualValues).not.toHaveBeenCalledWith('chatgpt-web:\n  tls-trust-anchors-enabled: false\n');
  });

  test('does not publish a late save result to the new connection', async () => {
    harness.visualDirty = true;
    let finish!: () => void;
    harness.saveYaml.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const page = renderPage();
    await clickSave();
    fireEvent.click(await screen.findByRole('button', {name: 'confirm-diff'}));
    await waitFor(() => expect(harness.saveYaml).toHaveBeenCalledOnce());
    const signal = harness.saveYaml.mock.calls[0][1].signal as AbortSignal;
    harness.connectionGeneration++;
    page.rerender(<MemoryRouter><ConfigPage /></MemoryRouter>);
    await waitFor(() => expect(signal.aborted).toBe(true));
    const loaded = harness.loadVisualValues.mock.calls.length;
    await act(async () => finish());
    expect(harness.loadVisualValues).toHaveBeenCalledTimes(loaded);
    expect(harness.showNotification).not.toHaveBeenCalledWith('config_management.save_success', 'success');
  });

  test('discards a post-save refresh after switching connection', async () => {
    harness.visualDirty = true;
    let finish!: (value: string) => void;
    harness.fetchYaml
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockReturnValueOnce(new Promise<string>((resolve) => { finish = resolve; }));
    const page = renderPage();
    await clickSave();
    fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));
    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(3));
    const signal = harness.fetchYaml.mock.calls[2][1] as AbortSignal;
    harness.connectionGeneration++;
    page.rerender(<MemoryRouter><ConfigPage /></MemoryRouter>);
    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(4));
    expect(signal.aborted).toBe(true);
    await act(async () => finish('chatgpt-web:\n  tls-trust-anchors-enabled: false\n'));
    expect(harness.loadVisualValues).not.toHaveBeenCalledWith('chatgpt-web:\n  tls-trust-anchors-enabled: false\n');
    expect(harness.showNotification).not.toHaveBeenCalledWith('config_management.save_success', 'success');
  });

  test('reloads clean request-body panels after saving YAML', async () => {
    harness.visualDirty = true;
    harness.fetchYaml
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 1\n');

    renderPage();
    await clickSave();
    fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));

    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(3));
    expect(harness.releaseReload).toHaveBeenCalledTimes(1);
    expect(harness.auditReload).toHaveBeenCalledTimes(1);
    expect(harness.accountInfoReload).toHaveBeenCalledTimes(1);
    expect(harness.loginProxyReload).toHaveBeenCalledTimes(1);
    expect(harness.sentinelReload).toHaveBeenCalledTimes(1);
    expect(harness.usageCacheReload).toHaveBeenCalledTimes(1);
    expect(harness.releaseReload.mock.invocationCallOrder[0]).toBeGreaterThan(
      harness.saveYaml.mock.invocationCallOrder[0]
    );
    expect(harness.loadVisualValues).toHaveBeenLastCalledWith('request-retry: 1\n');
  });

  test('preserves a failed request-body draft while refreshing clean panels', async () => {
    harness.visualDirty = true;
    harness.releaseDirty = true;
    harness.releaseSave.mockResolvedValue(false);
    harness.fetchYaml
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 0\n')
      .mockResolvedValueOnce('request-retry: 1\n')
      .mockResolvedValueOnce('request-retry: 1\n');

    renderPage();
    await clickSave();
    fireEvent.click(await screen.findByRole('button', { name: 'confirm-diff' }));

    await waitFor(() => expect(harness.fetchYaml).toHaveBeenCalledTimes(4));
    expect(harness.releaseReload).not.toHaveBeenCalled();
    expect(harness.auditReload).toHaveBeenCalledTimes(1);
    expect(harness.showNotification).toHaveBeenCalledWith(
      'config_management.settings_center.partial_save',
      'warning'
    );
  });

  test('uses a sidecar-only partial-save message when YAML was not saved', async () => {
    harness.releaseDirty = true;
    harness.auditDirty = true;
    harness.auditSave.mockResolvedValue(false);

    renderPage();
    await clickSave();

    await waitFor(() =>
      expect(harness.showNotification).toHaveBeenCalledWith(
        'config_management.settings_center.sidecar_partial_save',
        'warning'
      )
    );
    expect(harness.showNotification).not.toHaveBeenCalledWith(
      'config_management.settings_center.partial_save',
      'warning'
    );
  });
});
