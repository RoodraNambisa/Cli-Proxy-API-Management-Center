import { act, renderHook } from '@testing-library/react';
import { parse } from 'yaml';
import { expect, it, vi } from 'vitest';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import { configFileApi } from './configFile';

const client = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'fixture', managementKey: 'fixture', timeout: 1000 }),
  getAtConnection: vi.fn(),
  putAtConnection: vi.fn(),
  put: vi.fn(),
}));
vi.mock('./client', () => ({ apiClient: client }));
vi.mock('./routingCredentials', () => ({ requireRoutingCredentialSupport: vi.fn() }));
vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));

it('keeps the legacy YAML untouched until the ID setting changes', () => {
  const { result } = renderHook(() => useVisualConfig());
  const yaml = 'usage-statistics-enabled: true\nother: keep\n';
  act(() => {
    result.current.loadVisualValuesFromYaml(yaml);
  });
  expect(result.current.visualValues.usageCorrelationIdMode).toBe('masked');
  expect(parse(result.current.applyVisualChangesToYaml(yaml))).not.toHaveProperty(
    'usage-correlation-id-mode'
  );
  for (const mode of ['raw', 'off', 'masked'] as const) {
    act(() => result.current.setVisualValues({ usageCorrelationIdMode: mode }));
    const next = result.current.applyVisualChangesToYaml(yaml);
    expect(parse(next).other).toBe('keep');
    expect(parse(next)['usage-correlation-id-mode'] ?? 'masked').toBe(mode);
    act(() => {
      result.current.loadVisualValuesFromYaml(next);
    });
    expect(result.current.visualValues.usageCorrelationIdMode).toBe(mode);
  }
});

it.each(['raw', 'off'] as const)('loads inherited %s and saves an explicit masked override', (mode) => {
  const { result } = renderHook(() => useVisualConfig());
  const yaml = `shared: &base {usage-correlation-id-mode: ${mode}}\n<<: *base\nusage-statistics-enabled: true\n`;
  act(() => {
    result.current.loadVisualValuesFromYaml(yaml);
  });
  expect(result.current.visualValues.usageCorrelationIdMode).toBe(mode);
  act(() => result.current.setVisualValues({ requestRetry: '7' }));
  const unrelated = result.current.applyVisualChangesToYaml(yaml);
  expect(parse(unrelated)).not.toHaveProperty('usage-correlation-id-mode');
  expect(parse(unrelated, { merge: true })['usage-correlation-id-mode']).toBe(mode);

  act(() => result.current.setVisualValues({ usageCorrelationIdMode: 'masked' }));
  const saved = result.current.applyVisualChangesToYaml(yaml);
  expect(parse(saved, { merge: true })['usage-correlation-id-mode']).toBe('masked');
  expect(parse(saved).shared['usage-correlation-id-mode']).toBe(mode);
  act(() => {
    result.current.loadVisualValuesFromYaml(saved);
  });
  expect(result.current.visualValues.usageCorrelationIdMode).toBe('masked');
});

it('probes the same server before writing an explicit mode, including YAML merge keys', async () => {
  const yaml = 'shared: &base {usage-correlation-id-mode: off}\n<<: *base\n';
  client.getAtConnection.mockResolvedValueOnce({});
  await expect(configFileApi.saveConfigYaml(yaml)).rejects.toThrow('usage_id_upgrade');
  expect(client.putAtConnection).not.toHaveBeenCalled();
  client.getAtConnection.mockResolvedValueOnce({ 'usage-correlation-id-mode': 'masked' });
  await configFileApi.saveConfigYaml(yaml);
  expect(client.putAtConnection).toHaveBeenCalledWith(
    client.captureConnection(),
    '/config.yaml',
    yaml,
    expect.anything()
  );
  await configFileApi.saveConfigYaml('port: 1122\n');
  expect(client.getAtConnection).toHaveBeenCalledTimes(2);
});

it('shares the capability probe for window rules and correlation IDs', async () => {
  vi.clearAllMocks();
  const content =
    'usage-correlation-id-mode: masked\noauth-settings:\n  codex: [{name: source, alias: public, max-context-length: 8192}]\n';
  client.getAtConnection.mockResolvedValueOnce({ 'usage-correlation-id-mode': 'masked' });
  await expect(configFileApi.saveConfigYaml(content)).rejects.toThrow('windows_upgrade');
  expect(client.putAtConnection).not.toHaveBeenCalled();
  client.getAtConnection.mockResolvedValueOnce({
    'usage-correlation-id-mode': 'masked',
    'oauth-settings-supported': true,
  });
  await configFileApi.saveConfigYaml(content);
  expect(client.getAtConnection).toHaveBeenCalledTimes(2);
  expect(client.putAtConnection).toHaveBeenCalledWith(
    client.captureConnection(),
    '/config.yaml',
    content,
    expect.anything()
  );
});
