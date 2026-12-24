import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import {
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
  resolveConfigSection,
} from '@/components/config/configCatalog';
import { settingsSearch, type SettingsCapabilities } from '@/features/config/findSettings';
import { useVisualConfig } from '@/hooks/useVisualConfig';
import i18n from '@/i18n';
import { useConfigStore } from '@/stores/useConfigStore';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { LoggingSettings } from './LoggingSettings';

const initial = useConfigStore.getState();
const capability = (flag: unknown) =>
  useConfigStore.setState({
    config: { raw: { 'request-capture-supported': flag } },
  });
const id = 'config-request-capture';

function Editor() {
  const state = useVisualConfig();
  return (
    <LoggingSettings
      values={state.visualValues}
      baselineValues={state.baselineValues}
      validationErrors={state.visualValidationErrors}
      disabled={false}
      onChange={state.setVisualValues}
      logManagementV2Supported={false}
      commercialActive={false}
      storageActive={false}
    />
  );
}
function mount(section = 'config-logging') {
  return render(
    <MemoryRouter initialEntries={['/config?section=' + section]}>
      <Editor />
    </MemoryRouter>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  capability(true);
});
afterEach(() => useConfigStore.setState(initial));

it('only exposes manual capture on explicit support, independently of file policy support', () => {
  capability('true');
  mount();
  expect(document.getElementById(id)).toBeNull();
  act(() => capability(true));
  const toggle = screen.getByRole('button', { name: /Server capture limits/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  const manual = screen.getByLabelText('Allow manual capture') as HTMLInputElement;
  expect(manual.checked).toBe(true);
  fireEvent.click(manual);
  expect(manual.checked).toBe(false);
  const memory = screen.getByLabelText('Total memory (MiB)') as HTMLInputElement;
  const record = screen.getByLabelText('Per record (KiB)') as HTMLInputElement;
  expect(memory.value).toBe('1024');
  expect(record.max).toBe('1048576');
  expect(record.value).toBe('0');
  expect(screen.getByLabelText('Concurrent captures')).toHaveProperty('value', '0');
  fireEvent.change(record, { target: { value: '1025' } });
  fireEvent.change(memory, { target: { value: '1' } });
  expect(record.max).toBe('1024');
  expect(screen.getByText('Whole numbers 0–1024')).toBeTruthy();
  fireEvent.change(memory, { target: { value: '0' } });
  expect(record.max).toBe('1048576');
  expect(screen.queryByText('Whole numbers 0–1024')).toBeNull();
  act(() => capability(undefined));
  expect(document.getElementById(id)).toBeNull();
});

it('routes a supported YAML search to the expanded field and marks only observability as dirty', () => {
  const pages = CONFIG_PAGE_DEFINITIONS.map((page) => ({
    ...page,
    title: i18n.t(page.titleKey),
    description: i18n.t(page.descriptionKey),
  }));
  const key = 'remote-management.request-capture.max-memory-mib';
  const targetId = id + '-max-memory-mib';
  const find = (supported: boolean) =>
    settingsSearch(
      key,
      pages,
      { requestCaptureSupported: supported } as SettingsCapabilities,
      DEFAULT_VISUAL_VALUES,
      i18n.t.bind(i18n)
    );
  expect(find(false).some((hit) => hit.targetId?.startsWith(id))).toBe(false);
  expect(find(true)[0]).toMatchObject({ pageId: 'global-observability', yamlKey: key, targetId });
  expect(resolveConfigSection(targetId)).toMatchObject({ capability: 'requestCaptureSupported' });
  expect(
    pages
      .filter((page) => configPageHasDirtyFields(page, ['requestCaptureAllowed']))
      .map(({ id }) => id)
  ).toEqual(['global-observability']);
  mount(targetId);
  expect(screen.getByLabelText('Total memory (MiB)').id).toBe(targetId);
});

it.each([
  ['zh-CN', '服务端抓取上限', '允许手动抓取'],
  ['zh-TW', '伺服器擷取上限', '允許手動擷取'],
  ['en', 'Server capture limits', 'Allow manual capture'],
  ['ru', 'Лимиты захвата на сервере', 'Разрешить ручной захват'],
])('renders the disclosure and all six limits in %s', async (lang, title, manual) => {
  await i18n.changeLanguage(lang);
  render(
    <MemoryRouter initialEntries={['/config?section=' + id]}>
      <LoggingSettings
        values={DEFAULT_VISUAL_VALUES}
        baselineValues={DEFAULT_VISUAL_VALUES}
        disabled
        onChange={vi.fn()}
        logManagementV2Supported
        commercialActive={false}
        storageActive={false}
      />
    </MemoryRouter>
  );
  expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByLabelText(manual)).toHaveProperty('disabled', true);
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('#' + id + ' input[type="number"]')
  );
  expect(inputs.map((item) => item.value)).toEqual(['900', '1800', '100', '1024', '0', '0']);
  expect(inputs.every((input) => input.disabled && input.labels?.length)).toBe(true);
});
