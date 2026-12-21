import { createRef } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';
import { ChatGptWebPage } from '@/pages/ChatGptWebPage';
import { ChatGptWebImportSection, ChatGptWebNavigationSection } from './ChatGptWebPageSections';
import { ChatGptWebTaskSection } from './ChatGptWebTaskSection';

const connection = vi.hoisted(() => ({
  connectionStatus: 'disconnected',
  serverIdMismatch: false,
}));
vi.mock('@/services/api', () => ({ chatGptWebApi: {} }));
vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: typeof connection) => unknown) => select(connection),
  useNotificationStore: () => ({ showNotification: vi.fn() }),
}));

const i18n = createInstance();
const text = en.chatgpt_web;
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const tabs = () => within(screen.getByRole('group', { name: text.page_mode_label }));

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
});

function renderPage(status: 'connected' | 'disconnected' = 'disconnected') {
  connection.connectionStatus = status;
  connection.serverIdMismatch = false;
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <ChatGptWebPage />
      </MemoryRouter>
    </I18nextProvider>
  );
}

it('keeps navigation and the active section as siblings while disconnected', () => {
  const { container } = renderPage();
  const root = container.firstElementChild!;
  const initial = tabs().getAllByRole('button');
  expect(initial[0].getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(initial[1]);
  expect([...root.children].map((child) => child.tagName)).toEqual(['HEADER', 'DIV', 'SECTION']);
  expect(initial[1].getAttribute('aria-pressed')).toBe('true');
  const section = screen.getByRole('region', { name: text.import_title });
  expect(section.querySelector('input[type="file"]')?.hasAttribute('disabled')).toBe(true);
  expect(button(text.start_import_task).disabled).toBe(true);
  fireEvent.click(initial[0]);
  expect(screen.queryByRole('region', { name: text.import_title })).toBeNull();
  expect(tabs().getAllByRole('button')[0]).toBe(initial[0]);
});

it('keeps the import display and duplicate-name feedback across mode changes until cleared', () => {
  renderPage('connected');
  const [initialMode, importMode] = tabs().getAllByRole('button');
  fireEvent.click(importMode);
  const picker = screen.getByLabelText(text.choose_json_files);
  expect(button(text.start_import_task).disabled).toBe(true);
  fireEvent.change(picker, {
    target: {
      files: [
        { name: 'one.json', size: 100 },
        { name: 'two.json', size: 140 },
      ],
    },
  });
  const names = () => screen.getAllByRole<HTMLInputElement>('textbox');
  fireEvent.change(names()[0], { target: { value: 'Sample' } });
  fireEvent.change(names()[1], { target: { value: 'sample.json' } });
  expect(button(text.start_import_task).disabled).toBe(true);
  expect(screen.getAllByText(text.custom_name_duplicate)).toHaveLength(2);
  fireEvent.click(initialMode);
  fireEvent.click(importMode);
  expect(names().map((field) => field.value)).toEqual(['Sample', 'sample.json']);
  expect(screen.getAllByText(text.custom_name_duplicate)).toHaveLength(2);
  fireEvent.change(names()[1], { target: { value: 'Another' } });
  expect(button(text.start_import_task).disabled).toBe(false);
  fireEvent.click(button(text.clear_import_files));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(button(text.start_import_task).disabled).toBe(true);
});

it('retains visible fields but rejects an import after an instance change', () => {
  const view = renderPage('connected');
  fireEvent.click(tabs().getAllByRole('button')[1]);
  fireEvent.change(screen.getByLabelText(text.choose_json_files), {
    target: { files: [{ name: 'one.json', size: 100 }] },
  });
  expect(button(text.start_import_task).disabled).toBe(false);
  connection.serverIdMismatch = true;
  view.rerender(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <ChatGptWebPage />
      </MemoryRouter>
    </I18nextProvider>
  );
  expect(screen.getByRole('textbox')).toBeTruthy();
  expect(button(text.start_import_task).disabled).toBe(true);
});

it('locks the mode selector independently of the three navigation shortcuts', () => {
  const navigate = vi.fn();
  const onModeChange = vi.fn();
  render(
    <ChatGptWebNavigationSection
      t={i18n.t}
      navigate={navigate}
      pageMode="import"
      onModeChange={onModeChange}
      disabled
    />
  );
  for (const item of tabs().getAllByRole<HTMLButtonElement>('button')) {
    expect(item.disabled).toBe(true);
    fireEvent.click(item);
  }
  expect(onModeChange).not.toHaveBeenCalled();
  fireEvent.click(button(text.open_auth_files));
  fireEvent.click(button(text.open_proxy_pools));
  fireEvent.click(button(text.open_settings));
  expect(navigate.mock.calls).toEqual([
    ['/auth-files?provider=chatgpt-web'],
    ['/config/proxy-pools'],
    ['/config?section=provider-chatgpt-web'],
  ]);
});

it('keeps selected file rows distinct, including matching metadata, and forwards edits by row', () => {
  const inputRef = createRef<HTMLInputElement>();
  const onChange = vi.fn();
  const onClear = vi.fn();
  const file = { name: 'example.json', size: 1024 };
  const props = {
    t: i18n.t,
    files: [file, file],
    inputRef,
    onFilesChange: vi.fn(),
    onClear,
    names: { values: ['first', 'second'], errors: ['', 'Row issue'], onChange },
    disabled: false,
    clearingDisabled: false,
  };
  const { rerender, unmount } = render(
    <ChatGptWebImportSection {...props}>Submit area</ChatGptWebImportSection>
  );
  expect(inputRef.current?.multiple).toBe(true);
  expect(inputRef.current?.accept).toBe('.json,application/json');
  expect(screen.getAllByTitle(file.name)).toHaveLength(2);
  const fields = () => screen.getAllByRole<HTMLInputElement>('textbox');
  const second = fields()[1];
  expect(fields()[0].getAttribute('aria-invalid')).toBeNull();
  expect(second.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Row issue').id).toBeTruthy();
  expect(second.getAttribute('aria-describedby')).toContain(screen.getByText('Row issue').id);
  fireEvent.change(second, { target: { value: 'updated' } });
  expect(onChange.mock.calls).toEqual([[1, 'updated']]);
  rerender(
    <ChatGptWebImportSection
      {...props}
      names={{ values: ['first', 'updated'], errors: ['', ''], onChange }}
      disabled
    >
      Submit area
    </ChatGptWebImportSection>
  );
  expect(fields()[1]).toBe(second);
  expect(second.value).toBe('updated');
  expect(second.disabled).toBe(true);
  expect(screen.queryByText('Row issue')).toBeNull();
  fireEvent.click(button(text.clear_import_files));
  expect(onClear).toHaveBeenCalledOnce();
  rerender(
    <ChatGptWebImportSection {...props} disabled clearingDisabled>
      Submit area
    </ChatGptWebImportSection>
  );
  expect(button(text.clear_import_files).disabled).toBe(true);
  unmount();
  expect(inputRef.current).toBeNull();
});

const summary = {
  state: 'running' as const,
  created_at: '2026-01-01T00:00:00Z',
  total: 3,
  processed: 1,
  succeeded: 1,
  failed: 0,
  canceled: 0,
};

it('shows rounded progress and a pending empty state, then hides unavailable actions', () => {
  const refresh = { onClick: vi.fn(), loading: false };
  const cancel = { onClick: vi.fn(), loading: true };
  const progress = () => screen.getByLabelText(text.progress).querySelector('span')?.style.width;
  const { rerender } = render(
    <ChatGptWebTaskSection
      t={i18n.t}
      task={summary}
      active
      refresh={refresh}
      cancel={cancel}
      resultCount={0}
    >
      {null}
    </ChatGptWebTaskSection>
  );
  expect(progress()).toBe('33%');
  expect(screen.getByText(text.results_empty)).toBeTruthy();
  expect(screen.getByRole('status')).toBeTruthy();
  expect(button(text.cancel_task).disabled).toBe(true);
  fireEvent.click(button(en.common.refresh));
  expect(refresh.onClick).toHaveBeenCalledOnce();
  rerender(
    <ChatGptWebTaskSection
      t={i18n.t}
      task={{ ...summary, total: 0, state: 'completed' }}
      active={false}
      refresh={refresh}
      resultCount={0}
    >
      {null}
    </ChatGptWebTaskSection>
  );
  expect(progress()).toBe('0%');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('button', { name: text.cancel_task })).toBeNull();
});

it('caps the progress bar and keeps the supplied result body below the original five columns', () => {
  render(
    <ChatGptWebTaskSection
      t={i18n.t}
      task={{ ...summary, processed: 4 }}
      active
      refresh={{ onClick: vi.fn(), loading: true }}
      resultCount={1}
    >
      <tbody>
        <tr>
          <td colSpan={5}>Sample row</td>
        </tr>
      </tbody>
    </ChatGptWebTaskSection>
  );
  expect(screen.getByLabelText(text.progress).querySelector('span')?.style.width).toBe('100%');
  expect(button(en.common.refresh).disabled).toBe(true);
  expect(screen.getByText(i18n.t('chatgpt_web.results_count', { count: 1 }))).toBeTruthy();
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
    text.result_line,
    text.result_account,
    text.result_status,
    text.result_lifecycle,
    text.result_message,
  ]);
  expect(screen.getByRole('table').querySelector('tbody')?.textContent).toBe('Sample row');
  expect(screen.queryByText(text.results_empty)).toBeNull();
});
