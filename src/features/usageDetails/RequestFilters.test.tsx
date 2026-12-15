import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/services/api/client';
import { usageApi } from '@/services/api/usage';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import { RequestEventsDetailsCard } from './RequestHistory';
import type { RequestEventsDetailsCardProps } from './rows';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const props: RequestEventsDetailsCardProps = {
  active: true,
  availabilityStatus: 'ready',
  loading: false,
  range: {},
  availableModels: [],
  availableSources: [],
  authSummaries: [],
  geminiKeys: [],
  interactionsKeys: [],
  claudeConfigs: [],
  codexConfigs: [],
  vertexConfigs: [],
  openaiProviders: [],
};
const supported = {
  execution_filters_supported: true,
  items: [{ model: 'verified', session_id: '合成会话', execution: { attempts: 2 } }],
};
const unverified = { items: [{ model: 'unverified', session_id: 'unrelated' }] };
const restored = { items: [{ model: 'restored' }] };
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const flush = () => act(async () => {});

beforeEach(() => {
  useUsageStatsStore.getState().clearUsageStats();
  vi.spyOn(usageApi, 'getUsageFacets').mockResolvedValue({ items: [] });
});

const credentialFilter = 'usage_stats.request_events_filter_auth_index';
const sourceFilter = 'usage_stats.request_events_filter_source';
const search = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'usage_stats.' + name }), { target: { value } });

it('filters same-name credentials by account, file and old ID and sends only the selected index', async () => {
  const first = '0123456789ab1234';
  const second = '0123456789ab5678';
  const auths = vi.spyOn(usageApi, 'getUsageAuths').mockResolvedValue({ auths: [] });
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
  render(
    <RequestEventsDetailsCard
      {...props}
      authSummaries={[
        { auth_index: first, label: 'Shared', email: 'team@example.invalid', name: 'first.json' },
        { authIndex: second, label: 'Shared', name: 'second.json' },
      ]}
    />
  );
  await flush();
  click(credentialFilter);
  expect(screen.getByRole('option', { name: 'Shared · …1234' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Shared · …5678' })).toBeTruthy();
  expect(screen.getByRole('listbox').textContent).not.toContain(first);
  click(credentialFilter);
  for (const [term, suffix] of [['TEAM@', '1234'], ['second.json', '5678'], [first, '1234']]) {
    search('request_events_credential_search', term);
    click(credentialFilter);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { name: 'Shared · …' + suffix })).toBeTruthy();
    click(credentialFilter);
  }
  expect(read).toHaveBeenCalledOnce();
  expect(auths).not.toHaveBeenCalled();
  click(credentialFilter);
  fireEvent.click(screen.getByRole('option', { name: 'Shared · …1234' }));
  await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ auth_index: first });
  expect(read.mock.lastCall?.[0]).not.toHaveProperty('source');
  click('usage_stats.clear_filters');
  await flush();
  expect(read.mock.lastCall?.[0]).not.toHaveProperty('auth_index');
});

it('matches channel names by source, preserving the original source even for identical masks', async () => {
  const first = '0123456789ab1234';
  const second = '0123456789ab5678';
  const key = 'sk-only-a-test-fixture';
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    items: [
      { source: 'ab***cd', auth_index: first },
      { source: 'ab...cd', auth_index: second },
    ],
  });
  render(
    <RequestEventsDetailsCard
      {...props}
      availableSources={[key, 'ab***cd', 'ab...cd']}
      codexConfigs={[{ apiKey: key, channelName: 'West', prefix: 'legacy' }]}
      authSummaries={[{ auth_index: first, label: 'First' }, { auth_index: second, label: 'Second' }]}
    />
  );
  await flush();
  search('request_events_source_search', 'west');
  click(sourceFilter);
  expect(screen.getAllByRole('option')).toHaveLength(2);
  expect(screen.getByRole('option', { name: 'West' })).toBeTruthy();
  expect(screen.getByRole('listbox').innerHTML).not.toContain(key);
  click(sourceFilter);
  search('request_events_source_search', '');
  for (const [name, source] of [['First', 'ab***cd'], ['Second', 'ab...cd'], ['West', key]]) {
    click(sourceFilter);
    fireEvent.click(screen.getByRole('option', { name }));
    await flush();
    expect(read.mock.lastCall?.[0]?.source).toBe(source);
    expect(read.mock.lastCall?.[0]).not.toHaveProperty('auth_index');
  }
});

it('looks beyond the current page with one bounded search and retains the selected label', async () => {
  const id = '1234567890abcdef';
  const auths = vi.spyOn(usageApi, 'getUsageAuths').mockResolvedValue({
    auths: [{ auth_index: id, label: id, name: 'remote.json' }],
  });
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [{ model: 'one' }] });
  render(<RequestEventsDetailsCard {...props} />);
  await flush();
  search('request_events_credential_search', 'remote');
  click(credentialFilter);
  fireEvent.click(await screen.findByRole('option', { name: 'remote.json' }));
  await flush();
  expect(auths).toHaveBeenCalledOnce();
  expect(auths.mock.calls[0][0]).toMatchObject({ q: 'remote', paged: true, page: 1, page_size: 50 });
  expect(read.mock.lastCall?.[0]?.auth_index).toBe(id);
  search('request_events_credential_search', '');
  expect(button(credentialFilter).textContent).toBe('remote.json');
  expect(read).toHaveBeenCalledTimes(2);
});

it('retains resolved facets after remote name misses and discards a late credential search', async () => {
  const id = '00ca12345678beef';
  const key = 'sk-fixture-channel-secret';
  const facets = vi.mocked(usageApi.getUsageFacets).mockResolvedValueOnce({ items: [{ value: key }] });
  let finish!: () => void;
  const auths = vi.spyOn(usageApi, 'getUsageAuths').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ auths: [{ auth_index: id, label: 'Obsolete' }] });
      })
  );
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({ items: [] });
  vi.useFakeTimers();
  try {
    render(
      <RequestEventsDetailsCard
        {...props}
        geminiKeys={[{ apiKey: key, channelName: 'Nearby', authIndex: id }]}
      />
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(310); });
    search('request_events_source_search', 'Nearby');
    search('request_events_credential_search', 'Nearby');
    await act(async () => { await vi.advanceTimersByTimeAsync(310); });
    expect(facets.mock.lastCall?.[0]?.q).toBe('Nearby');
    click(sourceFilter);
    expect(screen.getByRole('option', { name: 'Nearby' })).toBeTruthy();
    click(sourceFilter);
    click(credentialFilter);
    fireEvent.click(screen.getByRole('option', { name: 'Nearby' }));
    await flush();
    search('request_events_credential_search', '');
    expect(auths.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    await act(async () => finish());
    expect(button(credentialFilter).textContent).toBe('Nearby');
    expect(read.mock.lastCall?.[0]?.auth_index).toBe(id);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps oversized IDs from imported snapshots readable without offering an invalid filter', async () => {
  const historic = '測'.repeat(86);
  const read = vi.spyOn(usageApi, 'getUsageDetails').mockResolvedValue({
    ...supported,
    items: [{ model: 'import', session_id: historic }],
  });
  render(<RequestEventsDetailsCard {...props} />);
  await flush();
  click('usage_stats.execution_details');
  expect(screen.getByText(historic)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'detail_desk.show_session' })).toBeNull();
  expect(read).toHaveBeenCalledOnce();
});

describe('request filters after a capability downgrade', () => {
  it('hides an unverified session, blocks retries, and reloads once without a session header', async () => {
    const get = vi
      .spyOn(apiClient, 'get')
      .mockRejectedValue(new Error('unexpected read'))
      .mockResolvedValueOnce(supported)
      .mockResolvedValueOnce(unverified)
      .mockResolvedValueOnce(restored);
    const onRefresh = vi.fn();
    const { rerender } = render(<RequestEventsDetailsCard {...props} onRefresh={onRefresh} />, {
      wrapper: StrictMode,
    });
    await flush();
    click('usage_stats.execution_details');
    click('detail_desk.show_session');
    await flush();
    expect(get.mock.calls[1][1]?.headers?.['X-CPA-Usage-Session']).toBe('5ZCI5oiQ5Lya6K-d');
    expect(get.mock.calls[1][1]?.params).not.toHaveProperty('session_id');
    expect(screen.getByRole('alert').textContent).toBe('detail_desk.filters_unavailable');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('unverified')).toBeNull();
    expect(button('usage_stats.export_json').disabled).toBe(true);
    expect(button('usage_stats.export_csv').disabled).toBe(true);
    expect(screen.getByText('detail_desk.this_session')).toBeTruthy();
    click('usage_stats.refresh');
    rerender(<RequestEventsDetailsCard {...props} active={false} />);
    rerender(<RequestEventsDetailsCard {...props} range={{}} />);
    await flush();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(2);
    click('detail_desk.stop_session');
    await flush();
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls[2][1]?.headers).toBeUndefined();
    expect(screen.getByText('restored')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('group', { name: 'detail_desk.quick' })).toBeNull();
  });

  it.each(['session', 'execution'])(
    'can remove %s first without replaying the other filter',
    async (first) => {
      const read = vi
        .spyOn(usageApi, 'getUsageDetails')
        .mockRejectedValue(new Error('unexpected read'))
        .mockResolvedValueOnce(supported)
        .mockResolvedValueOnce(supported)
        .mockResolvedValueOnce({ ...unverified, execution_filters_supported: false })
        .mockResolvedValueOnce(restored);
      render(<RequestEventsDetailsCard {...props} />, { wrapper: StrictMode });
      await flush();
      click('detail_desk.filter_retried');
      await flush();
      click('usage_stats.execution_details');
      click('detail_desk.show_session');
      await flush();
      expect(read.mock.calls[2][0]).toMatchObject({
        session_id: '合成会话',
        execution_filter: 'retried',
      });
      expect(screen.queryByRole('table')).toBeNull();
      expect(button('detail_desk.filter_retried').getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('detail_desk.filter_issues')).toBeNull();
      const session = 'detail_desk.stop_session';
      const execution = 'detail_desk.filter_all';
      click(first === 'session' ? session : execution);
      await flush();
      expect(read).toHaveBeenCalledTimes(3);
      expect(screen.getByRole('alert').textContent).toBe('detail_desk.filters_unavailable');
      expect(screen.queryByRole('table')).toBeNull();
      click(first === 'session' ? execution : session);
      await flush();
      expect(read).toHaveBeenCalledTimes(4);
      expect(read.mock.calls[3][0]).not.toHaveProperty('session_id');
      expect(read.mock.calls[3][0]).not.toHaveProperty('execution_filter');
      expect(read.mock.calls[3][0]?.offset).toBe(0);
      expect(screen.getByText('restored')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    }
  );
});
