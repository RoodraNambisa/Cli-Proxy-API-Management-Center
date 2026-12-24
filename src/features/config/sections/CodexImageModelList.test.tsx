import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useConfigStore } from '@/stores/useConfigStore';
import { CONFIG_SEARCH_DEFINITIONS } from '@/components/config/configCatalog';
import { matchConfigSearch } from '@/components/config/configSearch';
import { DEFAULT_VISUAL_VALUES } from '@/configuration/visualDefaults';
import { CodexImageModelList } from './CodexImageModelList';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const before = useConfigStore.getState().config;
afterEach(() => useConfigStore.setState({ config: before }));

const setDefaults = (defaults?: unknown) =>
  useConfigStore.setState({ config: { raw: { 'codex-image-model-defaults': defaults } } });
const preview = () => fireEvent.click(screen.getByRole('button', { name: /models_open/ }));
const models = () => screen.queryAllByRole<HTMLInputElement>('textbox').map((input) => input.value);

test.each(['native', 'tools'] as const)(
  '%s previews server models without persisting or pinning a preset',
  (kind) => {
    const tools = ['gpt-image-2', 'gpt-image-2.6-flare', 'future-model'];
    const native = [...tools, 'native-only'];
    setDefaults({ default: tools[0], native, tools });
    const onChange = vi.fn();
    const expected = kind === 'native' ? native : tools;
    render(<CodexImageModelList kind={kind} value={[]} onChange={onChange} />);
    expect(models()).toEqual([]);
    preview();
    expect(models()).toEqual(expected);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /common.delete: future-model/ }));
    expect(onChange).toHaveBeenCalledWith(expected.filter((id) => id !== 'future-model'));
    expect(expected).toContain('future-model');
  }
);

test('preserves an explicit list until reset and follows a custom legacy image model', () => {
  setDefaults({ default: 'gpt-image-2', tools: ['gpt-image-2', 'gpt-image-2.6'] });
  const onChange = vi.fn();
  const { rerender } = render(
    <CodexImageModelList kind="tools" value={['old-model']} onChange={onChange} />
  );
  expect(models()).toEqual(['old-model']);
  fireEvent.click(screen.getByRole('button', { name: /models_reset/ }));
  expect(onChange).toHaveBeenCalledWith([]);
  rerender(
    <CodexImageModelList kind="tools" imageModel=" my-image " value={[]} onChange={onChange} />
  );
  preview();
  expect(models()).toEqual(['my-image']);
});

test('an older server without defaults allows customization without inventing model names', () => {
  setDefaults();
  render(<CodexImageModelList kind="native" value={[]} onChange={vi.fn()} />);
  expect(screen.getByText(/models_server/)).toBeTruthy();
  preview();
  expect(models()).toEqual([]);
  expect(screen.getByRole('button', { name: /common.add/ })).toBeTruthy();
});

test('an empty addition or reverted edit leaves the YAML list implicit', () => {
  setDefaults({ default: 'future-default', tools: ['future-default', 'other'] });
  function Editor() {
    const [value, setValue] = useState<string[]>([]);
    return (
      <>
        <CodexImageModelList
          kind="tools"
          value={value}
          imageModel={DEFAULT_VISUAL_VALUES.images.imageModel}
          onChange={setValue}
        />
        <output>{JSON.stringify(value)}</output>
      </>
    );
  }
  render(<Editor />);
  preview();
  expect(models()).toEqual(['future-default', 'other']);
  fireEvent.click(screen.getByRole('button', { name: /common.add/ }));
  expect(models()).toEqual(['future-default', 'other', '']);
  expect(screen.getByRole('status').textContent).toBe('[]');
  fireEvent.click(screen.getByRole('button', { name: /common.delete: 3/ }));
  expect(models()).toEqual(['future-default', 'other']);
  expect(screen.getByRole('status').textContent).toBe('[]');
  fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'new' } });
  expect(screen.getByText(/models_always/)).toBeTruthy();
  fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'future-default' } });
  expect(screen.getByRole('status').textContent).toBe('[]');
  expect(screen.queryByText(/models_always/)).toBeNull();
});
test('full model names find their settings', () => {
  for (const [model, section] of [
    ['gpt-realtime-2.1-mini', 'config-codex-live'],
    ['gpt-live-1.2-codex', 'config-codex-live'],
    ['gpt-image-2.6-flare', 'images-native-generations'],
    ['gpt-image-2.6-sunburst', 'images-native-edits'],
  ]) {
    const field = CONFIG_SEARCH_DEFINITIONS.find((entry) => entry.id === section)!;
    expect(matchConfigSearch(field, model, [])).toBeTruthy();
  }
});
