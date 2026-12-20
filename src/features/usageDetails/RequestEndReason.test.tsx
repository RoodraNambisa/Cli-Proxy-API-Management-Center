import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import i18n from '@/i18n';
import { usageApi } from '@/services/api/usage';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { downloadBlob } from '@/utils/download';
import { RequestEventsDetailsCard } from './RequestHistory';

vi.mock('@/utils/download', () => ({ downloadBlob: vi.fn() }));

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
  vi.spyOn(usageApi, 'getUsageAuths').mockResolvedValue({ auths: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useConfigStore.setState({ config: null });
});

const cases = [
  ['steered', '收到新输入'],
  ['interrupted', '响应被中断'],
  ['max_messages', '达到消息数上限'],
  ['max_output_tokens', '达到输出上限'],
  ['content_filter', '内容过滤'],
  ['reasoning_deadline_exceeded', '持续工作已到时限'],
  ['other', '原因未知'],
  [undefined, '原因未知'],
  ['untrusted-provider-value', '原因未知'],
] as const;

async function renderRows(separate: boolean) {
  const columns = ['model', 'result'];
  if (separate) columns.push('incomplete_reason');
  useConfigStore.setState({
    config: {
      raw: {
        'config-fields-supported': true,
        'usage-detail-columns-supported': true,
        'management-ui': { 'usage-detail-columns': columns },
      },
    },
  });
  const items = cases.map(([reason], i) => ({
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, 59 - i)).toISOString(),
    model: 'fixture-' + i,
    failed: false,
    execution: { status: 'incomplete', incomplete_reason: reason, client_transport: 'websocket' },
  }));
  vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    items,
    total: items.length,
    execution_filters_supported: true,
  });
  render(
    <RequestEventsDetailsCard
      active
      loading={false}
      availabilityStatus="ready"
      range={{}}
      availableModels={[]}
      availableSources={[]}
      authSummaries={[]}
      geminiKeys={[]}
      interactionsKeys={[]}
      claudeConfigs={[]}
      codexConfigs={[]}
      vertexConfigs={[]}
      openaiProviders={[]}
    />
  );
  return within(await screen.findByRole('table'));
}

test.each([false, true])(
  'shows one reason per incomplete response with separate column %s',
  async (separate) => {
    const table = await renderRows(separate);
    for (const [i, [, label]] of cases.entries()) {
      const row = table.getByText('fixture-' + i).closest('tr')!;
      const reason = within(row).getByText(label);
      expect(reason.closest('td')?.dataset.field).toBe(separate ? 'incomplete_reason' : 'result');
      expect(within(row).getByText('未完成').dataset.tone).toBe('warning');
    }
    fireEvent.click(table.getByText('fixture-0'));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('上游收到新输入，提前结束了这次响应。')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: '下一条请求' }));
    expect(dialog.getByText('响应被中断')).toBeTruthy();
  }
);

test('exports the reported reason but never infers one or exposes an unknown value', async () => {
  await renderRows(false);
  const read = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    const calls = vi.mocked(downloadBlob).mock.calls;
    const file = calls[calls.length - 1][0].blob;
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(file);
    });
  };
  const raw = await read('导出 JSON');
  const csv = await read('导出 CSV');
  expect(raw + csv).not.toContain('untrusted-provider-value');
  const json = JSON.parse(raw);
  const [header, ...lines] = csv.split('\n').map((line) => line.split(','));
  const idx = header.indexOf('execution_incomplete_reason');
  for (const [i, [reason]] of cases.entries()) {
    const value = reason === 'untrusted-provider-value' ? undefined : reason;
    expect(json[i].execution.status).toBe('incomplete');
    expect(json[i].execution.incomplete_reason).toBe(value);
    expect(lines[i][idx]).toBe('"' + (value ?? '') + '"');
  }
});

test.each(['zh-CN', 'zh-TW', 'en', 'ru'])('translates incomplete responses in %s', (lang) => {
  for (const suffix of [
    'reason_steered',
    'reason_interrupted',
    'reason_max_messages',
    'reason_other',
    'steered_detail',
  ]) {
    expect(i18n.getResource(lang, 'translation', 'detail_desk.' + suffix)).toBeTruthy();
  }
});
