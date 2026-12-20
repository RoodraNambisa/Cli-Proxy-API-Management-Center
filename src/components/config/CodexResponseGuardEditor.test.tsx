import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { CodexResponseGuard } from '@/utils/codexResponseGuard';
import { CodexResponseGuardEditor, GuardSettingsEditor } from './CodexResponseGuardEditor';
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('response guard inheritance controls', () => {
  it('distinguishes an explicit empty accepted-model list from inheritance', () => {
    const change = vi.fn();
    render(
      <GuardSettingsEditor
        value={{ 'allowed-returned-models': [] }}
        inherited={{ 'allowed-returned-models': ['alternate'] }}
        onChange={change}
      />
    );
    expect(screen.queryByText('alternate')).toBeNull();
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'response_guard.customize response_guard.allowed-returned-models',
      })
    );
    expect(change.mock.calls[0][0]).not.toHaveProperty('allowed-returned-models');
  });
});

const { preview, catalog } = vi.hoisted(() => ({
  preview: vi.fn(),
  catalog: {
    scope: 'one',
    data: {
      credentials: [{ id: 'one', name: 'example' }],
      models: [],
      priorities: [],
      plans: [],
      features: { response_guard: true },
    },
    refresh: vi.fn(),
    loading: false,
  },
}));
vi.mock('@/hooks/useCodexStateOptions', () => ({ useCodexStateOptions: () => catalog }));
vi.mock('@/services/api/client', () => ({ apiClient: { captureConnection: () => ({}) } }));
vi.mock('@/services/api/authFiles', () => ({
  authFilesApi: { previewCodexResponseGuard: preview },
}));

function Fixture({ initial }: { initial: CodexResponseGuard }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <CodexResponseGuardEditor
        value={value}
        onChange={setValue}
        focusTarget="config-codex-response-guard"
      />
      <pre data-testid="guard">{JSON.stringify(value)}</pre>
    </>
  );
}

it('keeps identifiers, extensions and inherited settings through reorder, override and reset', () => {
  const first = { id: 'a', name: 'one', settings: { lengths: [91] }, extension: 'keep' };
  const second = { id: 'b', name: 'two', settings: {} };
  const value = { enabled: true, future: 42, lengths: [55], rules: [first, second] };
  render(<Fixture initial={value} />);
  const saved = () => JSON.parse(screen.getByTestId('guard').textContent!);
  const rule = screen.getByText('#1 · one').closest('details')!;
  fireEvent.click(rule.querySelector('summary')!);
  fireEvent.click(within(rule).getByLabelText('response_guard.move_down'));
  expect(saved()).toEqual({ ...value, rules: [second, first] });
  fireEvent.click(within(rule).getByText('response_guard.add_override'));
  const override = within(rule).getByText('response_guard.select_models').closest('details')!;
  fireEvent.click(override.querySelector('summary')!);
  const model = within(override).getByLabelText('response_guard.models', { selector: 'input' });
  fireEvent.change(model, { target: { value: 'example-model' } });
  fireEvent.keyDown(model, { key: 'Enter' });
  fireEvent.click(
    within(override).getByLabelText('response_guard.customize response_guard.lengths')
  );
  expect(saved().rules[1]).toMatchObject({
    ...first,
    'model-overrides': [{ models: ['example-model'], settings: { lengths: [91] } }],
  });
  fireEvent.click(within(override).getByText('response_guard.remove'));
  fireEvent.click(within(rule).getByText('response_guard.remove'));
  fireEvent.click(screen.getByText('response_guard.remove'));
  expect(saved().rules).toEqual([]);
  fireEvent.click(screen.getByText('response_guard.use_defaults'));
  expect(saved()).toEqual({ enabled: true, future: 42, lengths: [55] });
});

it('cancels pending previews on edits and discards late results when switching servers', async () => {
  let reject!: (error: Error) => void;
  preview.mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      })
  );
  const initial = { enabled: false };
  const view = render(<Fixture initial={initial} />);
  fireEvent.click(screen.getByLabelText('response_guard.credential'));
  fireEvent.click(await screen.findByRole('option', { name: 'example' }));
  const model = screen.getByLabelText('response_guard.requested_model');
  const start = () => {
    fireEvent.click(screen.getByText('response_guard.preview_action'));
    return preview.mock.lastCall![2] as AbortSignal;
  };
  fireEvent.change(model, { target: { value: 'one' } });
  const first = start();
  fireEvent.change(model, { target: { value: 'two' } });
  expect(first.aborted).toBe(true);
  await act(async () => reject(new Error('stale result')));
  expect(screen.queryByText('stale result')).toBeNull();
  const second = start();
  const previousScope = catalog.scope;
  try {
    catalog.scope = 'other';
    view.rerender(<Fixture initial={initial} />);
  } finally {
    catalog.scope = previousScope;
  }
  expect(second.aborted).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>('response_guard.requested_model').value).toBe('');
});
