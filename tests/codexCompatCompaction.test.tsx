import { openModelSettings } from './openModelSettings';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { CompatibleModelInputList } from '@/components/config/CompatibleModelInputList';
import { useConfigStore } from '@/stores/useConfigStore';
import { normalizeConfigResponse } from '@/services/api/transformers';
import en from '@/i18n/locales/en.json';
import ru from '@/i18n/locales/ru.json';
import zhCN from '@/i18n/locales/zh-CN.json';
import zhTW from '@/i18n/locales/zh-TW.json';

vi.mock('react-i18next', async (load) => ({
  ...(await load<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

test('only compatible servers show summary costs in the existing model editor', async () => {
  const previous = useConfigStore.getState();
  const onChange = vi.fn();
  try {
    useConfigStore.setState({ config: normalizeConfigResponse({}) });
    render(
      <CompatibleModelInputList
        entries={[{ name: 'model', alias: 'local' }]}
        onChange={onChange}
      />
    );
    await openModelSettings();
    const help = () => screen.getByRole('button', {name:'config_management.visual.common.read_details'});
    fireEvent.mouseEnter(help());
    expect(screen.queryByText(/model_compatibility.compaction_hint/)).toBeNull();
    act(() =>
      useConfigStore.setState({
        config: normalizeConfigResponse({ 'codex-compat-compaction-supported': true }),
      })
    );
    expect(screen.getByText(/model_compatibility.compaction_hint/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith([{ name: 'model', alias: 'local', isCompat: true }]);
    for (const locale of [en, ru, zhCN, zhTW]) {
      expect(locale.model_compatibility.compaction_hint).toContain('compaction_trigger');
    }
  } finally {
    act(() => useConfigStore.setState(previous, true));
  }
});
