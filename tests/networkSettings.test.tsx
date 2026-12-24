import { act, renderHook, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { parse } from 'yaml';
import { expect, it, vi } from 'vitest';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { useConfigStore } from '@/stores/useConfigStore';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { PoolEditor } from '@/features/network/PoolEditor';
import { networkErrors, defaultNetwork, validPool } from '@/domain/network/settings';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import cn from '@/i18n/locales/zh-CN.json';
import tw from '@/i18n/locales/zh-TW.json';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

it('edits only changed network fields, preserves YAML extensions and clears the WS override', () => {
  const raw =
    'port: 8317 # keep\ncodex: {websocket-compression: false, extension: 7}\nresponse-compression: {custom: true}\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(raw);
  });
  expect(result.current.visualValues.network.sockets).toBe('disabled');
  act(() =>
    result.current.setVisualValues({
      network: {
        ...defaultNetwork,
        compression: true,
        responseMin: '0',
        requestMin: '100',
        body: '40',
        proxies: '127.0.0.1, 2001:db8::/64',
      },
    })
  );
  expect(result.current.visualDirtyFields).toEqual(['network']);
  const yaml = result.current.applyVisualChangesToYaml(raw);
  expect(yaml).toContain('# keep');
  expect(parse(yaml)).toEqual({
    port: 8317,
    codex: { extension: 7, 'upstream-request-compression-min-bytes': 100 },
    'response-compression': { enabled: true, custom: true, 'min-bytes': 0 },
    'max-request-body-bytes': 40,
    'trusted-proxies': ['127.0.0.1', '2001:db8::/64'],
  });
  act(() => result.current.setVisualValues({ network: result.current.baselineValues.network }));
  expect(result.current.visualDirty).toBe(false);
});

it('gates the network disclosure on explicit backend support', () => {
  const config = useConfigStore.getState().config;
  useConfigStore.setState({ config: { raw: {} } });
  const view = render(
    <MemoryRouter initialEntries={['/config?section=config-network-settings']}>
      <VisualConfigEditor
        values={DEFAULT_VISUAL_VALUES}
        baselineValues={DEFAULT_VISUAL_VALUES}
        onChange={vi.fn()}
        renderRequestBodyPanels={() => null}
      />
    </MemoryRouter>
  );
  expect(document.getElementById('config-network-settings')).toBeNull();
  act(() => useConfigStore.setState({ config: { raw: { 'network-settings-supported': true } } }));
  expect(document.getElementById('config-network-settings')).not.toBeNull();
  view.unmount();
  useConfigStore.setState({ config });
});

it('keeps a zero idle limit and validates ranges and IP addresses', () => {
  const change = vi.fn();
  render(<PoolEditor inherited disabled={false} value={{ enabled: true }} onChange={change} />);
  fireEvent.change(screen.getByLabelText('network_settings.count'), { target: { value: '0' } });
  expect(change).toHaveBeenCalledWith({ enabled: true, 'max-idle-conns-per-host': 0 });
  expect(validPool({ 'idle-conn-timeout': '15m30s' })).toBe(true);
  expect(validPool({ 'idle-conn-timeout': '1h1s' })).toBe(false);
  expect(validPool({ 'max-idle-conns-per-host': 101 })).toBe(false);
  expect(
    networkErrors({
      ...defaultNetwork,
      handshake: '3601',
      proxies: '192.0.2.1/33',
      responseMin: '-1',
    })
  ).toEqual(new Set(['handshake', 'responseMin', 'proxies']));
  for (const locale of [cn, tw, ru])
    expect(Object.keys(locale.network_settings)).toEqual(Object.keys(en.network_settings));
});

it('loads and saves the video credential lifetime independently of Grok settings', () => {
  const raw = 'xai: {extension: true}\n';
  const { result } = renderHook(() => useVisualConfig());
  act(() => {
    result.current.loadVisualValuesFromYaml(raw);
  });
  expect(result.current.visualValues.videoBindingTTL).toBe('3h');
  for (const value of [
    '0s',
    '-3h',
    'invalid',
    '',
    '9223372036854775808ns',
    '0.01ns',
    'x'.repeat(129),
  ]) {
    act(() => result.current.setVisualValues({ videoBindingTTL: value }));
    expect(result.current.visualValidationErrors.videoBindingTTL).toBe('video_binding_ttl');
  }
  act(() => result.current.setVisualValues({ videoBindingTTL: '1h30m' }));
  expect(result.current.visualValidationErrors.videoBindingTTL).toBeUndefined();
  expect(parse(result.current.applyVisualChangesToYaml(raw))).toEqual({
    xai: { extension: true },
    'video-result-auth-cache-ttl': '1h30m',
  });
});
