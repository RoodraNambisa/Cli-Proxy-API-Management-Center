import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { SessionBindings } from './SessionBindings';

const api = vi.hoisted(() => ({
  captureConnection: () => ({ apiBase: 'fixture' }),
  getAtConnection: vi.fn(),
  postAtConnection: vi.fn(),
}));
vi.mock('@/services/api/client', () => ({ apiClient: api }));
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const first = {
  session_id: 'randomA.session.20000000000001',
  auth_index: '0123456789abcdef',
  provider: 'codex',
  kind: 'session',
  model: 'demo-alpha',
  expires_at: '2030-01-01T00:00:00Z',
};
const second = {
  ...first,
  kind: 'history',
  session_id: 'randomB.history.002A',
  auth_index: 'fedcba9876abcdef',
};
const account = { name: 'Studio', priority: 10, provider: 'codex' };
const names = {
  [first.auth_index]: { ...account, email: 'one@example.test' },
  [second.auth_index]: { ...account, email: 'two@example.test' },
};
const initial = {
  items: [first],
  total: 1,
  names: { [first.auth_index]: names[first.auth_index] },
};
const params = () => api.getAtConnection.mock.lastCall?.[2].params;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const open = (index?: string) => {
  render(<SessionBindings disabled={false} index={index} />);
  click(i18n.t('route_policy.bindings'));
};
const search = (value: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
  click('搜索');
};

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN');
  api.getAtConnection.mockReset().mockResolvedValue(initial);
  api.postAtConnection.mockReset().mockResolvedValue({ removed: 1 });
});

it('retains the exact account and search across refresh, pages and unbind, then clears each independently', async () => {
  open(first.auth_index);
  await screen.findByText('当前账号 · Studio');
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('');
  expect(params()).toEqual({ auth_index: first.auth_index, page: 1, page_size: 10 });
  expect(screen.getByText('会话 #9007199254740993')).toBeTruthy();
  expect(screen.getByText(/到期时间/).getAttribute('datetime')).toBe(first.expires_at);
  expect(document.body.innerHTML).not.toContain(first.session_id);
  expect(document.body.textContent).not.toContain(first.auth_index);

  const filtered = { auth_index: first.auth_index, page_size: 10, search: 'DeMo', page: 1 };
  api.getAtConnection.mockResolvedValue({ ...initial, total: 11 });
  search(' DeMo ');
  await screen.findByText('1 / 2');
  expect(params()).toEqual(filtered);
  click('下一页');
  await screen.findByText('2 / 2');
  expect(params()).toEqual({ ...filtered, page: 2 });
  click('刷新');
  await screen.findByText('2 / 2');
  expect(params()).toEqual({ ...filtered, page: 2 });

  click('解绑会话');
  const prompt = screen.getByRole('alert');
  expect(prompt.textContent).toContain('Studio · 会话 #9007199254740993 · demo-alpha');
  expect(prompt.innerHTML).not.toContain(first.session_id);
  expect(screen.getByRole<HTMLInputElement>('textbox').disabled).toBe(true);
  expect(api.postAtConnection).not.toHaveBeenCalled();
  api.getAtConnection
    .mockResolvedValueOnce({ items: [], total: 10, names: {} })
    .mockResolvedValueOnce({
      ...initial,
      items: [{ ...first, session_id: 'another.session.0f' }],
      total: 10,
    });
  click('确认');
  await screen.findByText('会话 #15');
  expect(screen.getByRole('status').textContent).toBe('已解除 1 条绑定');
  expect(screen.queryByText('会话 #9007199254740993')).toBeNull();
  expect(api.postAtConnection.mock.calls).toEqual([
    [{ apiBase: 'fixture' }, '/routing/session-bindings/unbind', { session_id: first.session_id }],
  ]);
  expect(api.getAtConnection.mock.calls.slice(-2).map(([, , config]) => config.params)).toEqual([
    { ...filtered, page: 2 },
    filtered,
  ]);
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe(' DeMo ');

  api.getAtConnection.mockResolvedValue({ items: [], total: 0, names: {} });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '#9007199254740993' } });
  expect(screen.queryByText('解绑会话')).toBeNull();
  await screen.findByText('没有匹配的会话绑定');
  expect(screen.getByText('当前账号 · Studio')).toBeTruthy();
  expect(params()).toEqual({ ...filtered, search: '#9007199254740993' });
  click('清除账号筛选');
  await screen.findByText('没有匹配的会话绑定');
  expect(params()).toEqual({ page: 1, page_size: 10, search: '#9007199254740993' });
  click('清空搜索');
  await screen.findByText('没有匹配的会话绑定');
  expect(params()).toEqual({ page: 1, page_size: 10 });
});

it('disambiguates equal names and submits only the selected original history handle or account index', async () => {
  api.getAtConnection.mockResolvedValue({ items: [first, second], names, total: 2 });
  open();
  await screen.findByText('Studio · one@example.test');
  expect(screen.getByText('Studio · two@example.test')).toBeTruthy();
  expect(screen.getByText('历史匹配 #42')).toBeTruthy();
  for (const [action, body] of [
    ['解绑会话', { session_id: second.session_id }],
    ['解绑该凭证全部会话', { auth_index: second.auth_index }],
  ] as const) {
    fireEvent.click((await screen.findAllByText(action))[1]);
    const prompt = screen.getByRole('alert');
    expect(prompt.textContent).toContain('Studio · two@example.test');
    expect(prompt.textContent).toContain('解绑不会中断当前请求');
    expect(prompt.textContent).toContain('下次请求重新调度时，仍可能选回原凭证');
    expect(prompt.textContent).not.toContain('one@example.test');
    if ('session_id' in body) expect(prompt.textContent).toContain('历史匹配 #42');
    expect(document.body.innerHTML).not.toContain(second.session_id);
    click('确认');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(api.postAtConnection).toHaveBeenLastCalledWith(
      { apiBase: 'fixture' },
      '/routing/session-bindings/unbind',
      body
    );
  }
  expect(api.getAtConnection).toHaveBeenCalledTimes(3);
});

it.each(['zh-CN', 'zh-TW', 'en', 'ru'])(
  'explains rerouting and refreshes after a zero-count unbind in %s',
  async (language) => {
    await i18n.changeLanguage(language);
    const message = (key: string) => i18n.getResource(language, 'translation', 'route_policy.' + key);
    api.postAtConnection.mockResolvedValueOnce({ removed: 0 });
    api.getAtConnection.mockResolvedValueOnce(initial).mockResolvedValueOnce({
      items: [],
      names: {},
      total: 0,
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: message('unbind') }));
    expect(screen.getByRole('alert').textContent).toContain(message('unbind_hint'));
    click(i18n.t('common.confirm'));
    await screen.findByText(message('empty'));
    expect(screen.getByRole('status').textContent).toBe(message('none_removed'));
    expect(screen.queryByText(i18n.t('route_policy.removed', { n: 0 }))).toBeNull();
    expect(api.getAtConnection).toHaveBeenCalledTimes(2);
  }
);

it('uses exact indexes on older servers and hides even a short opaque handle', async () => {
  const item = { ...first, session_id: 'opaque', auth_index: 'idx' };
  api.getAtConnection.mockResolvedValue({ enabled: true, items: [item], total: 1 });
  open();
  await screen.findByText('当前服务仅支持按完整凭证索引查找。');
  expect(document.body.innerHTML).not.toContain('opaque');
  search('idx');
  await screen.findByText('idx');
  expect(params()).toEqual({ page: 1, page_size: 10, auth_index: 'idx' });
  click('解绑会话');
  expect(screen.getByRole('alert').innerHTML).not.toContain('opaque');
  click('确认');
  await screen.findByText('idx');
  expect(api.postAtConnection).toHaveBeenCalledWith(
    { apiBase: 'fixture' },
    '/routing/session-bindings/unbind',
    { session_id: 'opaque' }
  );
  expect(params().auth_index).toBe('idx');
  search('other');
  await screen.findByRole('alert');
  expect(screen.queryByText('解绑会话')).toBeNull();
});
