import { EditorView } from '@codemirror/view';
import { undoDepth } from '@codemirror/commands';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AxiosAdapter, CreateAxiosDefaults } from 'axios';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmationModal } from '@/components/common/ConfirmationModal';
import {
  PageTransitionLayerContext,
  PAGE_TRANSITION_LAYER_CONTEXT_VALUES,
} from '@/components/common/PageTransitionLayer';
import { hasPendingEdits } from '@/hooks/useUnsavedChangesGuard';
import i18n from '@/i18n';
import { ConfigPage } from '@/pages/ConfigPage';
import { ProtectedRoute } from '@/router/ProtectedRoute';
import { apiClient } from '@/services/api/client';
import { SERVER_ID_HEADER, SERVER_ID_MISMATCH } from '@/services/api/serverIdentity';
import { useAuthStore, useNotificationStore } from '@/stores';

// Use the real CodeMirror history, navigation guard, sign-in and HTTP interceptors.
vi.mock('@/components/config/VisualConfigEditor', () => ({ VisualConfigEditor: () => null }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
const adapter = vi.hoisted(() => vi.fn<AxiosAdapter>());
vi.mock('axios', async (original) => {
  const actual = await original<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: CreateAxiosDefaults) => actual.default.create({ ...config, adapter }),
    },
  };
});

const first = {
  apiBase: 'https://first.invalid',
  managementKey: 'fictional-first',
  rememberPassword: false,
};
const second = { ...first, apiBase: 'https://second.invalid', managementKey: 'fictional-second' };
const idA = 'cfdba273-668f-4b9d-b88b-28ad0bcf4d74';
const idB = 'c705fcf1-0935-4fe1-b52c-0e24a1b007c1';
const fileA = 'port: 8123\napi-keys: [fixture-A]\n---\nnotes: from-A\n';
const fileB = 'port: 8444\napi-keys: [fixture-B]\n---\nnotes: from-B\n';
let router: ReturnType<typeof createMemoryRouter>;
let version: string;
let currentFile: string;
let reportedId: string;
let failSecondRead: boolean;

function editor() {
  const root = document.querySelector<HTMLElement>('[contenteditable]');
  return root && EditorView.findFromDOM(root);
}
async function loaded(text: string) {
  await waitFor(() => expect(editor()?.state.doc.toString()).toBe(text));
}
const click = (key: string) => fireEvent.click(screen.getByRole('button', { name: i18n.t(key) }));
function edit() {
  act(() => editor()!.dispatch({ changes: { from: 6, to: 10, insert: '9999' } }));
  expect(hasPendingEdits()).toBe(true);
}
function assertCleanHistory(text: string) {
  const view = editor()!;
  fireEvent.keyDown(view.contentDOM, { key: 'z', code: 'KeyZ', ctrlKey: true, keyCode: 90 });
  expect(view.state.doc.toString()).toEqual(text);
  expect(undoDepth(view.state)).toBe(0);
  expect(hasPendingEdits()).toBe(false);
  expect(adapter.mock.calls.some(([request]) => request.method !== 'get')).toBe(false);
}

beforeEach(async () => {
  // CodeMirror asks for selection geometry during its animation frame.
  Object.assign(Range.prototype, {
    getClientRects: () => [],
    getBoundingClientRect: () => new DOMRect(),
  });
  useAuthStore.getState().logout();
  useNotificationStore.getState().clearAll();
  localStorage.clear();
  await i18n.changeLanguage('en');
  localStorage.setItem('config-management:tab', 'source');
  currentFile = fileA;
  version = 'v1';
  reportedId = idA;
  failSecondRead = false;
  adapter.mockReset().mockImplementation(async (config) => {
    const other = config.baseURL?.includes('second.invalid');
    const yaml = config.url === '/config.yaml';
    if (config.method !== 'get' || (!yaml && config.url !== '/config'))
      throw new Error('Unexpected request');
    if (other && yaml && failSecondRead) throw new Error('Cannot read second configuration');
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {
        [SERVER_ID_HEADER]: other ? idB : reportedId,
        'X-CPA-VERSION': version,
        etag: other ? '"second"' : currentFile === fileA ? '"first"' : '"external"',
      },
      data: yaml
        ? new Uint8Array(new TextEncoder().encode(other ? fileB : currentFile)).buffer
        : { 'management-ui': {}, 'yaml-multi-document-supported': true },
    };
  });
  await useAuthStore.getState().login(first);
  router = createMemoryRouter(
    [
      {
        path: '/config',
        element: (
          <ProtectedRoute>
            <PageTransitionLayerContext.Provider
              value={PAGE_TRANSITION_LAYER_CONTEXT_VALUES.current}
            >
              <ConfigPage />
            </PageTransitionLayerContext.Provider>
          </ProtectedRoute>
        ),
      },
      { path: '/login', element: <p>Signed out</p> },
    ],
    { initialEntries: ['/config'] }
  );
  render(
    <>
      <RouterProvider router={router} />
      <ConfirmationModal />
    </>
  );
  await loaded(fileA);
});
afterEach(() => {
  cleanup();
  router.dispose();
  useAuthStore.getState().logout();
  localStorage.clear();
});

it('retains a draft and ordinary undo across metadata updates on the same instance', async () => {
  assertCleanHistory(fileA);
  edit();
  version = 'v2';
  await act(async () => {
    await apiClient.get('/config');
  });
  expect(useAuthStore.getState().serverVersion).toBe('v2');
  expect(adapter.mock.calls.filter(([config]) => config.url === '/config.yaml')).toHaveLength(1);
  expect(hasPendingEdits()).toBe(true);
  expect(editor()!.state.doc.toString()).toEqual(fileA.replace('8123', '9999'));
  assertCleanHistory(fileA);
});

it('starts a new editor history on the next login while still mounted', async () => {
  edit();
  await act(async () => {
    await useAuthStore.getState().login(second);
  });
  await loaded(fileB);
  expect(useAuthStore.getState().serverId).toBe(idB);
  assertCleanHistory(fileB);
});

it('drops the source and open diff even when the next instance cannot load YAML', async () => {
  edit();
  click('config_management.save');
  await screen.findByRole('dialog');
  failSecondRead = true;
  await act(async () => {
    await useAuthStore.getState().login(second);
  });
  await screen.findByText('Cannot read second configuration');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(editor()).toBeNull();
  expect(document.body.textContent).not.toContain('fixture-A');
  expect(hasPendingEdits()).toBe(false);
  failSecondRead = false;
  click('config_management.reload');
  await loaded(fileB);
  assertCleanHistory(fileB);
});

it('cannot undo an explicit reload back to the previous server revision', async () => {
  currentFile = fileB;
  click('config_management.reload');
  await loaded(fileB);
  assertCleanHistory(fileB);
});

it('keeps a UTF-8 signature out of CodeMirror edits and restores the exact clean state on undo', async () => {
  currentFile = '\uFEFFport: 8654\r\n---\ntext: "a\uFEFFb"\r\n';
  click('config_management.reload');
  const visible = 'port: 8654\n---\ntext: "a\uFEFFb"\n';
  await loaded(visible);
  const view = editor()!;
  act(() => view.dispatch({ changes: { from: 0, insert: '# first line\n' } }));
  expect(view.state.doc.toString()).toBe('# first line\n' + visible);
  expect(hasPendingEdits()).toBe(true);
  fireEvent.keyDown(view.contentDOM, { key: 'z', code: 'KeyZ', ctrlKey: true, keyCode: 90 });
  await loaded(visible);
  expect(hasPendingEdits()).toBe(false);
  expect(undoDepth(view.state)).toBe(0);
});

it.each(['', '\uFEFF'])(
  'normalizes a pasted signature immediately before another edit (%j)',
  async (bom) => {
    currentFile = bom + 'port: 8654\r\ndebug: false\r\n';
    click('config_management.reload');
    await loaded('port: 8654\ndebug: false\n');
    const view = editor()!;
    const pasted = 'port: 8655\ndebug: false\n';
    act(() => {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '\uFEFF' + pasted },
        userEvent: 'input.paste',
      });
      expect(view.state.doc.toString()).toBe(pasted);
      view.dispatch({
        changes: { from: view.state.doc.line(2).from, insert: '# next\n' },
        userEvent: 'input.type',
      });
    });
    expect(view.state.doc.toString()).toBe('port: 8655\n# next\ndebug: false\n');
    for (let i = 0; i < 2 && undoDepth(view.state); i++) {
      fireEvent.keyDown(view.contentDOM, { key: 'z', code: 'KeyZ', ctrlKey: true, keyCode: 90 });
    }
    await loaded('port: 8654\ndebug: false\n');
    expect(undoDepth(view.state)).toBe(0);
    expect(hasPendingEdits()).toBe(false);
  }
);

it('shows one inline instance warning instead of blocking the header while reviewing a draft', async () => {
  edit();
  reportedId = idB;
  click('config_management.save');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(i18n.t('server_identity.changed'));
  expect(useNotificationStore.getState().notifications).toHaveLength(0);
  expect(hasPendingEdits()).toBe(true);
  expect(editor()!.state.doc.toString()).toContain('9999');
  expect(adapter.mock.calls.every(([request]) => request.method === 'get')).toBe(true);
});

it('reinstates the instance warning when the inline editor leaves and the session is still paused', async () => {
  reportedId = idB;
  await act(async () => {
    await expect(apiClient.get('/config')).rejects.toMatchObject({ code: SERVER_ID_MISMATCH });
  });
  expect(screen.getByRole('alert').textContent).toBe(i18n.t('server_identity.changed'));
  expect(useNotificationStore.getState().notifications).toHaveLength(0);
  cleanup();
  expect(useNotificationStore.getState().notifications).toMatchObject([
    { message: i18n.t('server_identity.changed'), duration: 0 },
  ]);
  useAuthStore.getState().logout();
  expect(useNotificationStore.getState().notifications).toHaveLength(0);
});

it('keeps a mismatched instance draft available to copy without allowing writes', async () => {
  edit();
  reportedId = idB;
  await act(async () => {
    await expect(apiClient.get('/config')).rejects.toMatchObject({ code: SERVER_ID_MISMATCH });
  });
  expect(useAuthStore.getState().serverIdMismatch).toBe(true);
  expect(editor()!.state.doc.toString()).toContain('9999');
  expect(hasPendingEdits()).toBe(true);
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: i18n.t('config_management.save') })
      .disabled
  ).toBe(true);
  expect(adapter.mock.calls.some(([request]) => request.method !== 'get')).toBe(false);
});
