import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, test, vi, expect } from 'vitest';
import { TierEditor } from '@/components/providers/ServiceTierPolicy';

const mock = vi.hoisted(() => ({
  post: vi.fn(),
  catalog: vi.fn(),
  generation: 1,
  supported: true,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) =>
      key === 'settings_hub.priority' ? key + ' ' + opts?.value : key,
  }),
}));
vi.mock('@/stores/useAuthStore', () => ({
  useAuthStore: (select: (s: unknown) => unknown) =>
    select({ connectionGeneration: mock.generation }),
}));
vi.mock('@/stores/useConfigStore', () => ({
  useConfigStore: (select: (s: unknown) => unknown) =>
    select({ config: { raw: { 'service-tier-preview-supported': mock.supported } } }),
}));
vi.mock('@/services/api/client', () => ({
  apiClient: {
    captureConnection: () => ({ generation: mock.generation }),
    postAtConnection: mock.post,
  },
}));
vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: { getModelsForAuthFile: mock.catalog },
}));

const change = vi.fn();
const show = (authName = 'test.json', configId?: string) => (
  <TierEditor
    fields={{ 'service-tier-policy': 'allow-client' }}
    authName={authName}
    configId={configId}
    onChange={change}
  />
);
const saved = {
  priority: 5,
  source: 'priority',
  policy: 'force-fast',
  layers: [
    { source: 'model', policy: 'inherit', selected: false },
    { source: 'priority', policy: 'force-fast', selected: true },
    { source: 'global', policy: 'force-standard', selected: false },
  ],
  outbound_status: 'set',
  outbound_tier: 'priority',
  reason: 'forced',
};
const set = (input: string, value: string) =>
  fireEvent.change(screen.getByLabelText(input), { target: { value } });
async function open() {
  fireEvent.click(screen.getByText('tier_preview.title'));
  await screen.findByLabelText('tier_preview.model');
  set('tier_preview.model', ' upstream ');
}
const action = () => screen.getByRole('button', { name: 'tier_preview.action' });
beforeEach(() => {
  mock.post.mockReset().mockResolvedValue(saved);
  mock.catalog.mockReset().mockResolvedValue([{ id: 'alias', upstream_id: 'upstream' }]);
  mock.generation = 1;
  mock.supported = true;
  change.mockClear();
});

test('does not query the server until requested; hides preview when unsupported', async () => {
  mock.supported = false;
  const view = render(show());
  expect(screen.queryByText('tier_preview.title')).toBeNull();
  mock.supported = true;
  view.rerender(show());
  expect(mock.catalog).not.toHaveBeenCalled();
  expect(mock.post).not.toHaveBeenCalled();
  await open();
  expect(mock.catalog).toHaveBeenCalledTimes(1);
  expect(mock.post).not.toHaveBeenCalled();
  set('tier_preview.model', '*');
  expect((action() as HTMLButtonElement).disabled).toBe(true);
  set('tier_preview.model', 'm'.repeat(256) + '(high)');
  expect((action() as HTMLButtonElement).disabled).toBe(false);
  set('tier_preview.model', 'x'.repeat(257));
  expect((action() as HTMLButtonElement).disabled).toBe(true);
});

test('uses file identity alone and shows the saved decision separately from the draft', async () => {
  render(show());
  await open();
  fireEvent.click(action());
  await screen.findByText('priority', { selector: 'strong' });
  expect(mock.post).toHaveBeenCalledWith(
    { generation: 1 },
    '/routing/service-tier-preview',
    { name: 'test.json', model: 'upstream' },
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  expect(screen.getByText('tier_preview.used').closest('div')?.textContent).toContain(
    'settings_hub.priority 5'
  );
  expect(change).not.toHaveBeenCalled();
});
test('targets a channel key by exact id and uses only explicitly entered client options', async () => {
  render(show('config.json', ' id '));
  await open();
  set('tier_preview.requested', ' public ');
  fireEvent.click(screen.getByRole('button', { name: 'tier_preview.client' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Fast · priority' }));
  fireEvent.click(action());
  await screen.findByText('priority', { selector: 'strong' });
  expect(mock.post.mock.calls[0][2]).toEqual({
    config_id: ' id ',
    model: 'upstream',
    requested_model: 'public',
    service_tier: 'priority',
  });
});
test('cancels stale results on changed model, target, generation and close', async () => {
  const view = render(show());
  await open();
  const resolvers: Array<(result: unknown) => void> = [];
  mock.post.mockImplementation(() => new Promise((r) => resolvers.push(r)));
  const begin = () => {
    set('tier_preview.model', 'upstream');
    fireEvent.click(action());
    return mock.post.mock.lastCall?.[3].signal as AbortSignal;
  };
  const first = begin();
  set('tier_preview.model', 'other');
  expect(first.aborted).toBe(true);
  const second = begin();
  view.rerender(show('next.json'));
  expect(second.aborted).toBe(true);
  expect(screen.queryByLabelText('tier_preview.model')).toBeNull();
  await open();
  const third = begin();
  mock.generation++;
  view.rerender(show('next.json'));
  expect(third.aborted).toBe(true);
  expect(screen.queryByLabelText('tier_preview.model')).toBeNull();
  await open();
  const last = begin();
  fireEvent.click(screen.getByText('tier_preview.title'));
  await waitFor(() => expect(last.aborted).toBe(true));
  await act(async () => {
    resolvers.forEach((resolve) => resolve(saved));
  });
  expect(screen.queryByText('tier_preview.outbound')).toBeNull();
});

test.each([
  ['unknown', 'legacy-payload'],
  ['unknown', 'requested-model-required'],
  ['omit', 'client-omitted'],
  ['omit', 'client-filtered'],
])('distinguishes %s for %s', async (status, reason) => {
  const legacy = reason === 'legacy-payload';
  mock.post.mockResolvedValue({
    ...saved,
    outbound_status: status,
    outbound_tier: undefined,
    reason,
    policy: legacy ? 'inherit' : 'allow-client',
    source: legacy ? 'inherit' : 'priority',
    layers: [
      { source: 'priority', policy: legacy ? 'inherit' : 'allow-client', selected: !legacy },
    ],
  });
  render(show());
  await open();
  fireEvent.click(action());
  await screen.findByText('tier_preview.reason_' + reason);
  expect(screen.getByText('tier_preview.' + status)).toBeTruthy();
  expect(screen.queryByText('priority', { selector: 'strong' })).toBeNull();
});
test('recovers from request errors and malformed results without guessing', async () => {
  mock.post
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValueOnce({ ...saved, layers: null });
  render(show());
  await open();
  fireEvent.click(action());
  await screen.findByText('tier_preview.missing');
  fireEvent.click(action());
  await screen.findByText('tier_preview.failed');
  fireEvent.click(action());
  await screen.findByText('priority', { selector: 'strong' });
});

test('uses the structured code for a parent channel error without interpreting a message', async () => {
  mock.post.mockRejectedValueOnce({
    status: 400,
    details: { code: 'tier_preview_key_required', message: 'fixture' },
  });
  render(show('not-sent', 'parent'));
  await open();
  fireEvent.click(action());
  expect(await screen.findByText('tier_preview.key_required')).toBeTruthy();
  expect(screen.queryByText('fixture')).toBeNull();
});
test('normalizes reasoning suffixes when adding an exception and prevents duplicate keys', async () => {
  const props = {
    authName: 'demo.json',
    fields: { 'service-tier-models': { other: 'force-fast' as const } },
    onChange: change,
  };
  const view = render(<TierEditor {...props} />);
  fireEvent.click(screen.getByText('tier_policy.exceptions'));
  const add = await screen.findByRole('button', { name: 'tier_policy.add' });
  set('tier_policy.search', 'other(high)');
  expect((add as HTMLButtonElement).disabled).toBe(true);
  set('tier_policy.search', 'new(high)');
  fireEvent.click(add);
  fireEvent.click(await screen.findByRole('option', { name: 'tier_policy.force-standard' }));
  expect(change).toHaveBeenCalledWith({
    'service-tier-models': { other: 'force-fast', new: 'force-standard' },
  });
  view.unmount();
});
