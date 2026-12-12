import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { authFilesApi } from '@/services/api/authFiles';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { afterEach, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { OAuthSettingsEditor } from '@/components/config/OAuthSettingsEditor';
import {
  serializeOAuthSettings,
  validOAuthWindow,
  type OAuthWindowRule,
} from '@/utils/oauthSettings';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const initialAuth = useAuthStore.getState();
const initialConfig = useConfigStore.getState();
afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState(initialAuth, true);
  useConfigStore.setState(initialConfig, true);
});

const original = `# keep this
oauth-model-alias:
  codex:
    - name: gpt-source
      alias: coding
      fork: true
oauth-settings:
  codex:
    - name: gpt-source
      max-context-length: 4096
    - name: gpt-source
      alias: coding
      max-context-length: 8192
      future-key: keep
  claude:
    - name: other
      max-context-length: 2048
`;

it('keeps global aliases, channel isolation and unknown fields through visual settings edits', () => {
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(original);
  });
  const rows = result.current.visualValues.oauthSettings;
  expect(rows).toHaveLength(3);
  expect(rows[1]).toMatchObject({
    provider: 'codex',
    name: 'gpt-source',
    alias: 'coding',
    limit: '8192',
  });
  act(() =>
    result.current.setVisualValues({
      oauthSettings: rows.map((r, i) => (i === 1 ? { ...r, limit: '16384' } : r)),
    })
  );
  expect(result.current.visualDirtyFields).toContain('oauthSettings');
  const saved = result.current.applyVisualChangesToYaml(original);
  const expected = parse(original);
  expected['oauth-settings'].codex[1]['max-context-length'] = 16384;
  expect(parse(saved)).toMatchObject(expected);
  expect(saved).toContain('# keep this');
  act(() => result.current.setVisualValues({ oauthSettings: [] }));
  expect(parse(result.current.applyVisualChangesToYaml(original))['oauth-settings']).toEqual({});
  act(() => {
    result.current.loadVisualValuesFromYaml('port: 1234\n');
  });
  act(() => result.current.setVisualValues({ requestRetry: '3' }));
  expect(parse(result.current.applyVisualChangesToYaml('port: 1234\n'))).not.toHaveProperty(
    'oauth-settings'
  );
});

function Editor() {
  const [value, onChange] = useState<OAuthWindowRule[]>([]);
  return (
    <>
      <OAuthSettingsEditor value={value} onChange={onChange} />
      <output data-testid="windows">{JSON.stringify(serializeOAuthSettings(value))}</output>
    </>
  );
}

it('adds, validates and removes a rule with the existing portable context bound', () => {
  render(<Editor />);
  fireEvent.click(screen.getByText('oauth_model_alias.windows_add'));
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('oauth_model_alias.alias_name_placeholder'), {
    target: { value: 'gpt-source' },
  });
  fireEvent.change(screen.getByLabelText('common.model_alias_placeholder'), {
    target: { value: 'coding' },
  });
  const limit = screen.getByRole('spinbutton');
  fireEvent.change(limit, { target: { value: '2147483648' } });
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.change(limit, { target: { value: '131072' } });
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByText('common.delete'));
  expect(screen.queryByRole('table')).toBeNull();
  for (const bad of ['-1', '1.2', '1e7'])
    expect(validOAuthWindow({ provider: 'codex', name: 'a', alias: '', limit: bad })).toBe(false);
});

it('edits discovered channels and uses the Ultra support flag independently of login readiness', async () => {
  useAuthStore.setState({ connectionStatus: 'connected' });
  const definitions = vi
    .spyOn(authFilesApi, 'getModelDefinitions')
    .mockImplementation(async (provider) => [{ id: provider }]);
  render(<Editor />);
  fireEvent.click(screen.getByText('oauth_model_alias.windows_add'));
  fireEvent.change(screen.getByLabelText('oauth_model_alias.alias_name_placeholder'), {
    target: { value: 'source' },
  });
  fireEvent.change(screen.getByLabelText('common.model_alias_placeholder'), {
    target: { value: 'public' },
  });
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '32768' } });
  const open = () => fireEvent.click(screen.getByLabelText('oauth_model_alias.provider_label'));
  open();
  await screen.findByRole('option', { name: 'GitHub Copilot' });
  expect(screen.queryByRole('option', { name: 'Google AI Ultra' })).toBeNull();
  act(() =>
    useConfigStore.setState({
      config: { raw: { 'google-ultra-supported': true, 'google-ultra-configured': false } },
    })
  );
  for (const [provider, name] of [
    ['copilot', 'GitHub Copilot'],
    ['devin', 'Devin'],
    ['meta', 'Meta Muse'],
    ['google-ultra', 'Google AI Ultra'],
  ]) {
    fireEvent.click(screen.getByRole('option', { name }));
    expect(JSON.parse(screen.getByTestId('windows').textContent!)).toEqual({
      [provider]: [{ name: 'source', alias: 'public', 'max-context-length': 32768 }],
    });
    open();
  }
  expect(definitions).toHaveBeenCalledTimes(3);
  expect(definitions).not.toHaveBeenCalledWith('google-ultra');
});
