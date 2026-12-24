import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import {
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
  resolveConfigSection,
} from '@/components/config/configCatalog';
import { VisualConfigEditor } from '@/components/config/VisualConfigEditor';
import { settingsSearch, type SettingsCapabilities } from '@/features/config/findSettings';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import i18n from '@/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import type { VisualConfigValues } from '@/types/visualConfig';

vi.mock('@/features/traffic/useTraffic', async (original) => ({
  ...(await original<typeof import('@/features/traffic/useTraffic')>()),
  useAdmissionOptions: () => undefined,
}));

const system = 'config_management.visual.sections.system.';
const text = (key: string) => i18n.t(system + key);
const control = (key: string) => screen.getByLabelText(text(key)) as HTMLInputElement;
const set = (key: string, value: string) => fireEvent.change(control(key), { target: { value } });
const group = 'global-observability';
const paths = {
  debug: 'config-system-mode',
  'commercial-mode': 'config-commercial-mode',
  'logging-to-file': 'config-logging-to-file',
  'remote-management.live-logs.enabled': 'config-management-live-logs',
  'remote-management.diagnostics.detail-level': 'config-management-diagnostics-detail-level',
  'request-log': 'config-request-log',
  'error-logs-max-files': 'config-error-logs-max-files',
  'logs-retention-days': 'config-logging',
  'logs-max-total-size-mb': 'config-logs-max-total-size-mb',
  'usage-statistics-enabled': 'config-usage-statistics',
  'usage-statistics-persistence-enabled': 'config-usage-persistence',
  'usage-correlation-id-mode': 'config-usage-correlation-id-mode',
  'usage-statistics-persist-interval-seconds': 'config-usage-persist-interval',
  'usage-statistics-detail-retention-days': 'config-usage-retention-days',
  'usage-statistics-max-storage-megabytes': 'config-usage-max-storage',
  'pprof.enable': 'config-pprof',
  'pprof.addr': 'config-pprof-addr',
};

function Editor({
  disabled,
  change,
  source,
}: {
  source: string;
  disabled: boolean;
  change: (patch: Partial<VisualConfigValues>) => void;
}) {
  const state = useVisualConfig();
  const { loadVisualValuesFromYaml } = state;
  useEffect(() => {
    if (source) loadVisualValuesFromYaml(source);
  }, [source, loadVisualValuesFromYaml]);
  const location = useLocation();
  return (
    <>
      <VisualConfigEditor
        disabled={disabled}
        values={state.visualValues}
        baselineValues={state.baselineValues}
        validationErrors={state.visualValidationErrors}
        dirtyFields={state.visualDirtyFields}
        onChange={(patch) => {
          change(patch);
          state.setVisualValues(patch);
        }}
      />
      <output data-testid="route">{location.search}</output>
      <pre data-testid="doc">{state.applyVisualChangesToYaml(source)}</pre>
    </>
  );
}
function mount(section = group, disabled = false, source = '') {
  const change = vi.fn();
  render(
    <MemoryRouter initialEntries={['/config?section=' + section]}>
      <Editor change={change} disabled={disabled} source={source} />
    </MemoryRouter>
  );
  return change;
}

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('zh-CN');
  useConfigStore.setState({
    config: {
      raw: { 'usage-correlation-id-mode': 'masked', 'usage-memory-retention-supported': true },
      pprof: { enable: false },
    },
  });
});

test('all original groups and individual YAML keys resolve to rendered targets without mutating the draft', () => {
  const change = mount();
  const pages = CONFIG_PAGE_DEFINITIONS.map((page) => ({
    ...page,
    title: i18n.t(page.titleKey),
    description: i18n.t(page.descriptionKey),
  }));
  const find = (query: string) =>
    settingsSearch(
      query,
      pages,
      {} as SettingsCapabilities,
      DEFAULT_VISUAL_VALUES,
      i18n.t.bind(i18n)
    )[0];
  for (const [yamlKey, id] of Object.entries(paths)) {
    expect(find(yamlKey), yamlKey).toMatchObject({ yamlKey, targetId: id, pageId: group });
    expect(resolveConfigSection(id)).toEqual({ pageId: group, targetId: id });
    expect(document.getElementById(id)).toBeTruthy();
  }
  const owner = pages.find((page) => page.id === group)!;
  expect(configPageHasDirtyFields(owner, ['usageCorrelationIdMode'])).toBe(true);
  for (const field of [
    'rmLiveLogs',
    'rmDiagnosticsDetailLevel',
    'requestLog',
    'requestErrorLog',
    'errorLogsMaxFiles',
    'requestLogRetentionDays',
    'requestLogRetentionMaxTotalSizeMb',
  ]) {
    expect(configPageHasDirtyFields(owner, [field]), field).toBe(true);
    expect(
      configPageHasDirtyFields(pages.find((page) => page.id === 'global-basics')!, [field])
    ).toBe(false);
  }
  expect(find('日志保留')?.targetId).toBe('config-logging');
  expect(find('性能诊断')?.targetId).toBe('config-pprof');
  expect(find('统计关联 ID')?.targetId).toBe('config-usage-correlation-id-mode');
  expect(find('pprof 监听地址')?.targetId).toBe('config-pprof-addr');
  expect(find('落盘间隔')?.targetId).toBe('config-usage-persist-interval');
  expect(change).not.toHaveBeenCalled();
});

test('the logging deep link opens the group and preserves the original retention input focus', async () => {
  const change = mount('config-logging');
  expect(document.getElementById('config-logging')?.contains(control('debug'))).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(control('logs_retention_days')));
  expect(change).not.toHaveBeenCalled();
});

test('keyboard search selects the actual storage input and keeps settings unchanged', async () => {
  const change = mount('global-basics');
  const search = screen.getByRole('combobox', {
    name: i18n.t('config_management.settings_center.search_placeholder'),
  });
  fireEvent.change(search, { target: { value: 'usage-statistics-max-storage-megabytes' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement).toBe(control('usage_statistics_max_storage')));
  expect(screen.getByTestId('route').textContent).toBe('?section=config-usage-max-storage');
  expect(change).not.toHaveBeenCalled();
});

const memoryControls = [
  ['usage_statistics_memory_max_details', 'config-usage-memory-max-details', '2147483647'],
  ['usage_statistics_memory_retention_days', 'config-usage-memory-retention-days', '36500'],
] as const;

test.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
  'only advertised memory controls are searchable and focusable by key or label in %s',
  async (language) => {
    await i18n.changeLanguage(language);
    useConfigStore.setState({ config: { raw: { 'usage-memory-retention-supported': 'true' } } });
    const change = mount(memoryControls[0][1]);
    const search = screen.getByRole('combobox', {
      name: i18n.t('config_management.settings_center.search_placeholder'),
    });
    for (const [label, id] of memoryControls) {
      expect(document.getElementById(id)).toBeNull();
      fireEvent.change(search, { target: { value: label.replace(/_/g, '-') } });
      expect(screen.queryByRole('option')).toBeNull();
    }
    set('usage_statistics_retention_days', '3');
    expect(screen.getByTestId('doc').textContent).not.toContain('usage-statistics-memory-');
    act(() =>
      useConfigStore.setState({ config: { raw: { 'usage-memory-retention-supported': true } } })
    );
    await waitFor(() => expect(document.activeElement).toBe(control(memoryControls[0][0])));
    for (const [label, id] of memoryControls) {
      for (const query of [label.replace(/_/g, '-'), text(label)]) {
        fireEvent.change(search, { target: { value: query } });
        expect(screen.getByRole('option').textContent).toContain(text(label));
        fireEvent.keyDown(search, { key: 'Enter' });
        await waitFor(() => expect(document.activeElement).toBe(control(label)));
        expect(screen.getByTestId('route').textContent).toBe('?section=' + id);
      }
    }
    expect(change).toHaveBeenCalledExactlyOnceWith({ usageStatisticsDetailRetentionDays: '3' });
  }
);

test('memory limits have separate bounds and remain editable without snapshots', () => {
  mount();
  expect(control(memoryControls[0][0]).value).toBe('1000000');
  expect(control(memoryControls[1][0]).value).toBe('0');
  fireEvent.click(control('usage_statistics'));
  fireEvent.click(control('usage_statistics_persistence'));
  for (const [label, id, max] of memoryControls) {
    const input = control(label);
    expect(input.disabled).toBe(false);
    expect([input.min, input.max, input.step]).toEqual(['0', max, '1']);
    expect(input.getAttribute('aria-describedby')).toContain('config-usage-memory-policy');
    expect(document.getElementById(id + '-details')?.textContent).toBe(text(label + '_desc'));
    for (const invalid of ['-1', '0.1', '1e2', String(Number(max) + 1), '']) {
      fireEvent.change(input, { target: { value: invalid } });
      expect(input.getAttribute('aria-invalid'), invalid).toBe('true');
      expect(input.getAttribute('aria-describedby')).toContain(id + '-error');
    }
    for (const valid of ['0', '1', max]) {
      fireEvent.change(input, { target: { value: valid } });
      expect(input.getAttribute('aria-invalid'), valid).not.toBe('true');
    }
  }
  expect(parse(screen.getByTestId('doc').textContent!)).toEqual({
    'usage-statistics-enabled': true,
    'usage-statistics-persistence-enabled': false,
    'usage-statistics-memory-max-details': 2147483647,
    'usage-statistics-memory-retention-days': 36500,
  });
  fireEvent.click(control('usage_statistics_persistence'));
  expect(control(memoryControls[0][0]).value).toBe('2147483647');
  expect(control(memoryControls[1][0]).value).toBe('36500');
});

test('toggles, retention, persistence and profiler edits reach the YAML and keep dependent values', () => {
  mount();
  expect(control('pprof_addr').disabled).toBe(true);
  for (const name of [
    'debug',
    'commercial_mode',
    'logging_to_file',
    'usage_statistics',
    'usage_statistics_persistence',
    'pprof_enable',
  ]) {
    fireEvent.click(control(name));
  }
  expect(screen.getByText(i18n.t('observability_workspace.restart'))).toBeTruthy();
  expect(screen.getByText(i18n.t('observability_workspace.memory_only'))).toBeTruthy();
  expect(
    screen.getByText(
      i18n.t('observability_workspace.server_state', { state: i18n.t('common.disabled') })
    )
  ).toBeTruthy();
  expect(control('pprof_addr').disabled).toBe(false);
  set('pprof_addr', '127.0.0.1:9001');
  set('logs_retention_days', '7');
  set('logs_max_size', '128');
  set('usage_statistics_persist', '120');
  set('usage_statistics_retention_days', '15');
  set('usage_statistics_max_storage', '512');
  expect(parse(screen.getByTestId('doc').textContent!)).toMatchObject({
    debug: true,
    'commercial-mode': true,
    'logging-to-file': true,
    'logs-retention-days': 7,
    'logs-max-total-size-mb': 128,
    'usage-statistics-enabled': true,
    'usage-statistics-persistence-enabled': false,
    'usage-statistics-persist-interval-seconds': 120,
    'usage-statistics-detail-retention-days': 15,
    'usage-statistics-max-storage-megabytes': 512,
    pprof: { enable: true, addr: '127.0.0.1:9001' },
  });
  fireEvent.click(control('pprof_enable'));
  expect(control('pprof_addr').disabled).toBe(true);
  expect(control('pprof_addr').value).toBe('127.0.0.1:9001');
  fireEvent.click(control('usage_statistics_persistence'));
  expect(control('usage_statistics_retention_days').value).toBe('15');
});

test('raw ID warning follows selection and stays associated with the selector', () => {
  mount();
  const mode = control('usage_id_mode');
  fireEvent.click(mode);
  fireEvent.click(screen.getByRole('option', { name: text('usage_id_raw') }));
  const warning = screen.getByText(i18n.t('observability_workspace.raw_warning'));
  expect(mode.getAttribute('aria-describedby')).toContain(warning.id);
  expect(parse(screen.getByTestId('doc').textContent!)['usage-correlation-id-mode']).toBe('raw');
  fireEvent.click(mode);
  fireEvent.click(screen.getByRole('option', { name: text('usage_id_off') }));
  expect(screen.queryByText(i18n.t('observability_workspace.raw_warning'))).toBeNull();
  expect(parse(screen.getByTestId('doc').textContent!)['usage-correlation-id-mode']).toBe('off');
});

test('an unsupported correlation ID link explains the missing option without writing a new server field', () => {
  useConfigStore.setState({ config: { raw: {} } });
  mount('config-usage-correlation-id-mode');
  expect(screen.queryByLabelText(text('usage_id_mode'))).toBeNull();
  expect(screen.getByText(text('usage_id_upgrade'))).toBeTruthy();
  set('logs_max_size', '32');
  expect(parse(screen.getByTestId('doc').textContent!)).not.toHaveProperty(
    'usage-correlation-id-mode'
  );
});

test('zero is accepted and the compact numeric controls expose their hints and validation errors', () => {
  mount();
  for (const name of [
    'logs_max_size',
    'logs_retention_days',
    'usage_statistics_persist',
    'usage_statistics_retention_days',
    'usage_statistics_max_storage',
  ]) {
    const input = control(name);
    fireEvent.change(input, { target: { value: '-1' } });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids).toEqual(expect.arrayContaining([input.id + '-error', input.id + '-details']));
    for (const id of ids) expect(document.getElementById(id)?.textContent).toBeTruthy();
    fireEvent.change(input, { target: { value: '0' } });
    expect(input.getAttribute('aria-invalid')).not.toBe('true');
  }
});

test('read-only mode disables all data controls while leaving details available', async () => {
  mount(group, true);
  for (const key of [
    'debug',
    'commercial_mode',
    'logging_to_file',
    'usage_statistics',
    'usage_statistics_persistence',
    'usage_id_mode',
    'usage_statistics_memory_max_details',
    'usage_statistics_memory_retention_days',
    'usage_statistics_persist',
    'usage_statistics_retention_days',
    'usage_statistics_max_storage',
    'logs_max_size',
    'logs_retention_days',
    'pprof_enable',
    'pprof_addr',
  ]) {
    expect(control(key).disabled, key).toBe(true);
  }
  const title = text('usage_statistics_max_storage');
  fireEvent.click(
    screen.getByRole('button', {
      name: i18n.t('config_management.visual.common.read_details', { title }),
    })
  );
  const dialog = await screen.findByRole('dialog', { name: title });
  expect(dialog.textContent).toContain(text('usage_statistics_max_storage_desc'));
});

const label = (key: string) => i18n.t('observability_workspace.' + key);
const remoteLabel = (key: string) => i18n.t('config_management.visual.sections.remote.' + key);
const documentText = () => screen.getByTestId('doc').textContent!;
const selectPolicy = (key: string) => {
  fireEvent.click(screen.getByLabelText(label('request_policy')));
  fireEvent.click(screen.getByRole('option', { name: label(key) }));
};
const supported = { 'log-management-v2-supported': true };

test.each(['en', 'ru', 'zh-CN', 'zh-TW'])(
  'groups diagnostics and both storage policies in %s',
  async (language) => {
    await i18n.changeLanguage(language);
    useConfigStore.setState({ config: { raw: supported } });
    mount('config-logging');
    const section = within(document.getElementById('config-logging')!);
    expect(section.getByRole('heading', { name: label('runtime') })).toBeTruthy();
    expect(section.getByRole('link', { name: label('request_files') }).getAttribute('href')).toBe(
      '/logs?tab=files'
    );
    fireEvent.click(section.getByLabelText(remoteLabel('live_logs')));
    const detail = section.getByLabelText(remoteLabel('diagnostics_detail_level'));
    fireEvent.click(detail);
    fireEvent.click(screen.getByRole('option', { name: remoteLabel('diagnostics_detail_full') }));
    expect(section.getByText(remoteLabel('diagnostics_detail_full_warning')).id).toBeTruthy();
    const selector = section.getByLabelText(label('request_policy'));
    expect(selector.textContent).toBe(label('errors_only'));
    fireEvent.click(selector);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(
      ['off', 'errors_only', 'all_requests'].map(label)
    );
    fireEvent.click(screen.getByRole('option', { name: label('off') }));
    expect(parse(documentText())['request-error-log']).toBe(false);
    selectPolicy('all_requests');
    expect(parse(documentText())).toMatchObject({
      'request-log': true,
      'request-error-log': false,
    });
    selectPolicy('errors_only');
    const counts = ['error_count', 'request_size', 'request_days'];
    for (const [i, name] of counts.entries()) {
      const input = section.getByLabelText(label(name)) as HTMLInputElement;
      expect(input.value).toBe(i === 0 ? '10' : '0');
      fireEvent.change(input, { target: { value: '-1' } });
      expect(input.getAttribute('aria-invalid')).toBe('true');
      fireEvent.change(input, { target: { value: ['0', '250', '5'][i] } });
      expect(input.getAttribute('aria-invalid')).not.toBe('true');
    }
    expect(parse(documentText())).toEqual({
      'remote-management': {
        'live-logs': { enabled: true },
        diagnostics: { 'detail-level': 'full' },
      },
      'error-logs-max-files': 0,
      'request-log-retention': { 'max-total-size-mb': 250, days: 5 },
    });
  }
);

test('prevents legacy servers from exposing or editing unsupported fields and preserves unknown YAML', () => {
  const source = 'request-error-log: false # future\nrequest-log-retention: { days: 2 }\n';
  useConfigStore.setState({ config: { raw: { 'log-management-v2-supported': 'true' } } });
  mount('config-logging', false, source);
  const policy = screen.getByLabelText(label('request_policy'));
  expect(policy.textContent).toBe(label('errors_only'));
  expect(screen.queryByLabelText(label('request_days'))).toBeNull();
  expect(screen.queryByLabelText(label('request_size'))).toBeNull();
  fireEvent.click(policy);
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(
    ['errors_only', 'all_requests'].map(label)
  );
  fireEvent.click(screen.getByRole('option', { name: label('all_requests') }));
  expect(documentText()).toBe(source + 'request-log: true\n');
  selectPolicy('errors_only');
  expect(documentText()).toBe(source);
  const search = screen.getByRole('combobox');
  for (const key of ['request-error-log', 'request-log-retention.days']) {
    fireEvent.change(search, { target: { value: key } });
    expect(screen.queryByRole('option')).toBeNull();
  }
});

test('reports active commercial mode independently of a saved restart and the editable preference', () => {
  const source = 'commercial-mode: false\nrequest-log: true\nrequest-error-log: false # off\n';
  useConfigStore.setState({ config: { raw: { ...supported, 'commercial-mode-active': true } } });
  mount('config-logging', false, source);
  expect(document.getElementById('config-request-log-state')?.textContent).toContain(
    label('commercial_blocked')
  );
  expect(screen.getByLabelText(label('request_policy')).textContent).toBe(label('all_requests'));
  const state = i18n.t('observability_workspace.commercial_state', {
    current: i18n.t('common.enabled'),
    next: i18n.t('common.disabled'),
  });
  expect(screen.getByText(state)).toBeTruthy();
  fireEvent.click(control('commercial_mode'));
  expect(screen.queryByText(state)).toBeNull();
  expect(documentText()).toBe(source.replace('commercial-mode: false', 'commercial-mode: true'));
  act(() =>
    useConfigStore.setState({ config: { raw: { ...supported, 'commercial-mode-active': false } } })
  );
  expect(document.getElementById('config-request-log-state')?.textContent).toContain(
    i18n.t('observability_workspace.active_policy', { policy: label('all_requests') })
  );
});

test('retains saved policies when commercial mode is configured on a legacy server', () => {
  const source = 'commercial-mode: true\nrequest-log: true\n';
  mount('config-logging', true, source);
  expect(document.getElementById('config-request-log-state')?.textContent).toContain(
    label('commercial_blocked')
  );
  for (const title of [
    remoteLabel('live_logs'),
    remoteLabel('diagnostics_detail_level'),
    label('request_policy'),
    label('error_count'),
  ]) {
    expect((screen.getByLabelText(title) as HTMLInputElement).disabled).toBe(true);
  }
  expect(documentText()).toBe(source);
});

test('keeps the original diagnostic anchor searchable after moving the controls out of access settings', async () => {
  const change = mount('global-basics');
  const title = remoteLabel('diagnostics_detail_level');
  expect(screen.queryByLabelText(title)).toBeNull();
  expect(screen.queryByLabelText(remoteLabel('live_logs'))).toBeNull();
  const search = screen.getByRole('combobox');
  fireEvent.change(search, { target: { value: 'remote-management.diagnostics.detail-level' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(title)));
  expect(screen.getByTestId('route').textContent).toBe(
    '?section=config-management-diagnostics-detail-level'
  );
  expect(change).not.toHaveBeenCalled();
});

test('folds maintenance by default and remembers a manual choice without modifying rules', async () => {
  const source =
    'auth-maintenance:\n  enable: true # keep\n  delete-status-codes: [ 403 ] # codes\n  future: 1\n';
  const change = mount(group, false, source);
  const node = document.getElementById('config-auth-maintenance')!;
  const toggle = within(node).getByRole('button');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(node.textContent).toContain(i18n.t('common.enabled'));
  expect(node.textContent).toContain(label('delete_rules'));
  fireEvent.click(toggle);
  expect(localStorage.getItem('config-management:config-auth-maintenance-expanded')).toBe('true');
  fireEvent.click(toggle);
  expect(localStorage.getItem('config-management:config-auth-maintenance-expanded')).toBe('false');
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(control('debug'));
  expect(documentText()).toBe(source + 'debug: true\n');
  const search = screen.getByRole('combobox');
  fireEvent.change(search, { target: { value: 'auth-maintenance.delete-status-codes' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  const codes = document.getElementById('config-auth-maintenance-delete-status-codes')!;
  await waitFor(() => expect(document.activeElement).toBe(codes));
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.change(codes, { target: { value: 'invalid' } });
  expect(codes.getAttribute('aria-invalid')).toBe('true');
  expect(within(toggle).getByLabelText('modified')).toBeTruthy();
  expect(within(toggle).getByText('1')).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(within(toggle).getByText('1')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'auth-maintenance.delete-status-codes' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('true'));
});

test('auto-expands maintenance on invalid values and shows the number of errors', () => {
  mount(
    group,
    false,
    'auth-maintenance: { scan-interval-seconds: -1, delete-interval-seconds: -2 }'
  );
  const toggle = document.querySelector('#config-auth-maintenance button[aria-expanded]')!;
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.textContent).toContain('2');
});

test('an anchor opens maintenance and a pending edit reopens it on return despite a saved collapse', () => {
  const edit = mount(
    'config-auth-maintenance',
    false,
    'auth-maintenance: { delete-status-codes: [] }'
  );
  const toggle = () => document.querySelector('#config-auth-maintenance button[aria-expanded]')!;
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  expect(screen.queryByText(new RegExp(label('delete_rules')))).toBeNull();
  fireEvent.click(
    document.getElementById('config-auth-maintenance-enable')!.querySelector('input')!
  );
  fireEvent.click(toggle());
  const pageTitle = (page: string) =>
    i18n.t('config_management.settings_center.pages.' + page + '.title');
  fireEvent.click(screen.getByRole('button', { name: pageTitle('global_basics') }));
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp(pageTitle('global_observability')) })
  );
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  expect(edit).toHaveBeenCalledOnce();
});
