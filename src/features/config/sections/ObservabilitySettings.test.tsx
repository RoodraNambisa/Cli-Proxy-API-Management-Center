import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { DEFAULT_VISUAL_VALUES, type VisualConfigValues } from '@/types/visualConfig';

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
}: {
  disabled: boolean;
  change: (patch: Partial<VisualConfigValues>) => void;
}) {
  const state = useVisualConfig();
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
      <pre data-testid="doc">{state.applyVisualChangesToYaml('')}</pre>
    </>
  );
}
function mount(section = group, disabled = false) {
  const change = vi.fn();
  render(
    <MemoryRouter initialEntries={['/config?section=' + section]}>
      <Editor change={change} disabled={disabled} />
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
  expect(find('日志保留')?.targetId).toBe('config-logging');
  expect(find('性能诊断')?.targetId).toBe('config-pprof');
  expect(find('统计关联 ID')?.targetId).toBe('config-usage-correlation-id-mode');
  expect(find('pprof 监听地址')?.targetId).toBe('config-pprof-addr');
  expect(find('落盘间隔')?.targetId).toBe('config-usage-persist-interval');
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
      set(label, invalid);
      expect(input.getAttribute('aria-invalid'), invalid).toBe('true');
      expect(input.getAttribute('aria-describedby')).toContain(id + '-error');
    }
    for (const valid of ['0', '1', max]) {
      set(label, valid);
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
    set(name, '-1');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const ids = input.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids).toEqual(expect.arrayContaining([input.id + '-error', input.id + '-details']));
    for (const id of ids) expect(document.getElementById(id)?.textContent).toBeTruthy();
    set(name, '0');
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
