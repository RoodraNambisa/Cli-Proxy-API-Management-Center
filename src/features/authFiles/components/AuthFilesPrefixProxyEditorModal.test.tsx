import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import * as serviceTier from '@/components/providers/ServiceTierPolicy';
import { authFilesApi } from '@/services/api/authFiles';
import { useAuthFilesPrefixProxyEditor } from '../hooks/useAuthFilesPrefixProxyEditor';
import { AuthFilesPrefixProxyEditorModal } from './AuthFilesPrefixProxyEditorModal';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: { captureConnection: () => ({ apiBase: 'fixture' }) },
}));
vi.mock('@/hooks/useChannelProviders', () => ({ useChannelProviders: () => ({ oauth: [] }) }));
vi.mock('@/hooks/useTierSupport', () => ({ useTierSupport: () => true }));
vi.mock('@/features/proxyIp/useRegionCapability', () => ({
  useRegionCapability: () => false,
  useProxyRegionCapability: () => false,
}));

const copy = vi.fn();
const original = { type: 'codex', priority: 7, note: 'sample' };
const section = (key: string) =>
  screen.getByText('credential_editor.' + key).closest('details') as HTMLDetailsElement;
const button = (name: string) => screen.getByRole('button', { name });
function Harness({ readOnly = false, locked = false }: { readOnly?: boolean; locked?: boolean }) {
  const state = useAuthFilesPrefixProxyEditor({ disableControls: false, loadFiles: vi.fn() });
  return (
    <>
      <button
        onClick={() =>
          void state.openPrefixProxyEditor({
            name: 'fixture.json',
            type: readOnly ? 'gemini-cli' : 'codex',
            disabled: true,
          })
        }
      >
        Open
      </button>
      <AuthFilesPrefixProxyEditorModal
        disableControls={locked}
        editor={state.prefixProxyEditor}
        updatedText={state.prefixProxyUpdatedText}
        dirty={state.prefixProxyDirty}
        onClose={state.closePrefixProxyEditor}
        onChange={state.handlePrefixProxyChange}
        onCopyText={copy}
        onSave={state.handlePrefixProxySave}
      />
    </>
  );
}

beforeEach(() => {
  copy.mockClear();
  vi.spyOn(authFilesApi, 'downloadText').mockResolvedValue(JSON.stringify(original));
});

it('keeps status, priority, weight, note and file tiers in view and collapses source by default', async () => {
  const tier = vi.spyOn(serviceTier, 'TierEditor');
  render(<Harness />);
  fireEvent.click(button('Open'));
  const priority = await screen.findByLabelText('auth_files.priority_label');
  expect(screen.getByText('auth_files.health_status_disabled')).toBeTruthy();
  for (const control of [
    priority,
    screen.getByLabelText('ai_providers.weight_label'),
    screen.getByDisplayValue('sample'),
    button('tier_policy.title'),
  ])
    expect(control.closest('details')).toBeNull();
  expect(tier.mock.lastCall?.[0]).toMatchObject({ authName: 'fixture.json', priority: 7 });
  expect(tier.mock.lastCall?.[0]).not.toHaveProperty('configId');
  for (const key of ['routing', 'advanced', 'source']) expect(section(key).open).toBe(false);
  fireEvent.change(priority, { target: { value: '8' } });
  expect(section('source').open).toBe(false);
  fireEvent.click(button('common.copy'));
  expect(JSON.parse(copy.mock.calls[0][0]).priority).toBe(8);
  fireEvent.click(screen.getByText('credential_editor.source'));
  const source = screen.getByLabelText(
    'auth_files.prefix_proxy_source_label'
  ) as HTMLTextAreaElement;
  expect(section('source').open).toBe(true);
  expect(JSON.parse(source.value).priority).toBe(8);
  const info = screen.getByLabelText('auth_files.prefix_proxy_info_label') as HTMLTextAreaElement;
  expect(info.readOnly).toBe(true);
  expect(info.closest('details')?.open).toBe(false);
});

it('keeps incomplete JSON on collapse and shows which section blocks saving', async () => {
  render(<Harness />);
  fireEvent.click(button('Open'));
  await screen.findByText('credential_editor.source');
  fireEvent.click(screen.getByText('credential_editor.source'));
  const source = screen.getByLabelText(
    'auth_files.prefix_proxy_source_label'
  ) as HTMLTextAreaElement;
  fireEvent.change(source, { target: { value: '{"priority":' } });
  expect(section('source').open).toBe(true);
  expect(screen.getByLabelText('auth_files.priority_label').closest('fieldset')?.disabled).toBe(
    true
  );
  fireEvent.click(screen.getByText('credential_editor.source'));
  expect(section('source').open).toBe(false);
  expect(within(section('source')).getByText('credential_editor.invalid')).toBeTruthy();
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('credential_editor.source'));
  expect(source.value).toBe('{"priority":');
  fireEvent.change(source, { target: { value: JSON.stringify({ ...original, priority: 9 }) } });
  expect((screen.getByLabelText('auth_files.priority_label') as HTMLInputElement).value).toBe('9');
  expect(button('common.save').hasAttribute('disabled')).toBe(false);
  fireEvent.click(screen.getByText('credential_editor.advanced'));
  fireEvent.change(screen.getByLabelText('auth_files.headers_label'), { target: { value: '{' } });
  fireEvent.click(screen.getByText('credential_editor.advanced'));
  expect(within(section('advanced')).getByText('credential_editor.invalid')).toBeTruthy();
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
});

it('allows inspecting the source on a retired credential without exposing save or writable fields', async () => {
  render(<Harness readOnly />);
  fireEvent.click(button('Open'));
  await screen.findByText('credential_editor.source');
  expect(section('source').open).toBe(false);
  fireEvent.click(screen.getByText('credential_editor.source'));
  const source = screen.getByLabelText('JSON') as HTMLTextAreaElement;
  expect(source.readOnly).toBe(true);
  expect(screen.queryByRole('button', { name: 'common.save' })).toBeNull();
  expect(screen.queryByLabelText('auth_files.priority_label')).toBeNull();
  expect(screen.queryByText('credential_editor.routing')).toBeNull();
});

it('preserves disabled fields, source and save permissions after the connection is lost', async () => {
  const { rerender } = render(<Harness />);
  fireEvent.click(button('Open'));
  const priority = await screen.findByLabelText('auth_files.priority_label');
  fireEvent.change(priority, { target: { value: '1' } });
  rerender(<Harness locked />);
  for (const key of [
    'priority_label',
    'proxy_url_label',
    'headers_label',
    'prefix_proxy_source_label',
  ])
    expect(screen.getByLabelText('auth_files.' + key).hasAttribute('disabled')).toBe(true);
  expect(button('common.save').hasAttribute('disabled')).toBe(true);
});
