import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n';
import { usageApi } from '@/services/api/usage';
import { useConfigStore } from '@/stores/useConfigStore';
import { buildDetailsPage, canAppendDetails } from '@/stores/usageDetailsPage';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { copyToClipboard } from '@/utils/clipboard';
import { downloadBlob } from '@/utils/download';
import { isLocalClientIp, normalizeClientIp } from '@/utils/usage/clientIp';
import { RequestEventsDetailsCard } from './RequestHistory';
import type { RequestEventsDetailsCardProps } from './rows';

vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn().mockResolvedValue(true) }));
vi.mock('@/utils/download', () => ({ downloadBlob: vi.fn() }));

const props: RequestEventsDetailsCardProps = {
  active: true,
  loading: false,
  range: {},
  availabilityStatus: 'ready',
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
  authSummaries: [],
  availableModels: [],
  availableSources: [],
};
const client_ip = '2001:db8:1234:5678:9abc:def0:1234:5678';
const items = [
  { model: 'sample', client_ip },
  { model: 'older' },
  { model: 'invalid', client_ip: 'unknown address' },
];
const draw = async (columns: string[] = [], network = false) => {
  useConfigStore.setState({
    config: {
      raw: {
        'config-fields-supported': true,
        'network-settings-supported': network,
        'usage-detail-columns-supported': true,
        'management-ui': { 'usage-detail-columns': columns },
      },
    },
  });
  render(
    <MemoryRouter>
      <RequestEventsDetailsCard {...props} />
    </MemoryRouter>
  );
  return within(await screen.findByRole('table'));
};
const download = (kind: 'CSV' | 'JSON') => {
  fireEvent.click(screen.getByRole('button', { name: '导出 ' + kind }));
  const file = vi.mocked(downloadBlob).mock.lastCall![0].blob;
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });
};

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    items,
    execution_filters_supported: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test('uses canonical addresses only, never URLs, ports, zones, arbitrary text or abbreviated IPv4', () => {
  for (const invalid of [
    undefined,
    null,
    123,
    {},
    '',
    '127.1',
    '012.0.0.1',
    '192.0.2.1:443',
    '2001:::2',
    'fe80::1%en0',
    'https://[::1]',
    '::1]@example.org',
    '192.0.2.1, 192.0.2.2',
    '::ffff:192.0.2.999',
  ]) {
    expect(normalizeClientIp(invalid)).toBeUndefined();
  }
  expect(normalizeClientIp(' ::1 ')).toBe('::1');
  expect(normalizeClientIp('::FFFF:c000:0201')).toBe('192.0.2.1');
  expect(normalizeClientIp('2001:0db8:0:0::1')).toBe('2001:db8::1');
});

test('checks every fragment and never combines IP filters across pages', () => {
  const query = { client_ip };
  const first = buildDetailsPage({ items: [items[0]], snapshot: '1.2.3' }, query);
  expect(first.details[0].client_ip).toBe(client_ip);
  const next = { ...query, snapshot: first.snapshot, offset: 1 };
  expect(canAppendDetails(first, next, query)).toBe(true);
  expect(canAppendDetails(first, { ...next, client_ip: '192.0.2.9' }, query)).toBe(false);
  expect(buildDetailsPage({ items: [items[0]] }, next, first).details).toHaveLength(2);
  expect(buildDetailsPage({}, next, first).clientIpVerified).toBe(false);
  const wrong = buildDetailsPage({ items, total: 100, next_offset: 5 }, next, first);
  expect(wrong).toMatchObject({
    clientIpVerified: false,
    details: [],
    totalMatched: null,
    nextOffset: null,
  });
});

test('keeps the column hidden by default and lets the inspector copy the full address', async () => {
  const table = await draw();
  expect(table.queryByText(client_ip)).toBeNull();
  fireEvent.click(table.getByText('sample'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(client_ip)).toBeTruthy();
  expect(dialog.getByText(client_ip).querySelector('wbr')).toBeTruthy();
  expect(dialog.queryByText(i18n.t('detail_desk.local_ip_hint'))).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: '复制客户端 IP' }));
  await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(client_ip));
});

test('does not open the inspector on copy or export a visible IP without one-time consent', async () => {
  const table = await draw(['model', 'client_ip']);
  expect(table.getByRole('columnheader', { name: '客户端 IP' })).toBeTruthy();
  expect(table.queryByText('unknown address')).toBeNull();
  expect(table.getByText(client_ip).querySelector('wbr')).toBeNull();
  expect(table.getByText(client_ip).closest('[data-single-line="true"]')).toBeTruthy();
  expect(
    table.getByText('older').closest('tr')?.querySelector('[data-field="client_ip"]')?.textContent
  ).toBe('—');
  fireEvent.click(table.getByRole('button', { name: '复制客户端 IP' }));
  await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(client_ip));
  expect(screen.queryByRole('dialog')).toBeNull();
  const consent = screen.getByRole<HTMLInputElement>('checkbox', { name: '本次导出含客户端 IP' });
  expect(consent.checked).toBe(false);
  for (const kind of ['CSV', 'JSON'] as const) {
    const plain = await download(kind);
    expect(plain).not.toContain(client_ip);
    expect(plain).not.toContain('client_ip');
    fireEvent.click(consent);
    const file = await download(kind);
    expect(consent.checked).toBe(false);
    expect(file).not.toContain('unknown address');
    if (kind === 'JSON') {
      const rows = JSON.parse(file);
      expect(rows[0].client_ip).toBe(client_ip);
      expect(rows[1]).not.toHaveProperty('client_ip');
    } else {
      const [fields, first, second] = file.split('\n').map((line) => line.split(','));
      const index = fields.indexOf('client_ip');
      expect(first[index]).toBe('"' + client_ip + '"');
      expect(second[index]).toBe('""');
      expect(second.length).toBe(fields.length);
    }
  }
});

test('distinguishes local addresses from public neighbors without changing recorded values', () => {
  for (const ip of [
    '10.0.0.1',
    '127.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.0.1',
    '169.254.1.1',
    '::1',
    'fd10::2',
    'fe80::3',
  ]) {
    expect(isLocalClientIp(ip), ip).toBe(true);
  }
  for (const ip of ['172.15.255.254', '172.32.0.1', '192.0.2.7', '2001:db8::1', 'fe00::1']) {
    expect(isLocalClientIp(ip), ip).toBe(false);
  }
});

test.each([true, false])(
  'keeps a bridge address intact and links only to supported settings (network=%s)',
  async (network) => {
    const ip = '10.42.0.1';
    vi.mocked(usageApi.getUsageDetails).mockResolvedValueOnce({
      items: [{ model: 'sample', client_ip: ip }],
    });
    const table = await draw(['model', 'client_ip'], network);
    expect(table.getByText(ip).closest('[data-single-line="true"]')).toBeTruthy();
    fireEvent.click(table.getByText('sample'));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(ip)).toBeTruthy();
    expect(dialog.getByText(i18n.t('detail_desk.local_ip_hint'))).toBeTruthy();
    const link = dialog.queryByRole('link', { name: i18n.t('network_settings.proxies') });
    if (network)
      expect(link?.getAttribute('href')).toBe('#/config?section=config-network-settings');
    else expect(link).toBeNull();
  }
);

test('resets export consent on refresh and omits the option when no address is available', async () => {
  await draw();
  const name = '本次导出含客户端 IP';
  fireEvent.click(screen.getByRole('checkbox', { name }));
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  await waitFor(() =>
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name }).checked).toBe(false)
  );
  vi.mocked(usageApi.getUsageDetails).mockResolvedValueOnce({ items: [{ model: 'legacy' }] });
  fireEvent.click(screen.getByRole('button', { name: '刷新' }));
  await screen.findByText('legacy');
  expect(screen.queryByRole('checkbox', { name })).toBeNull();
});
