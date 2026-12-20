import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { ModelEntry } from '@/components/providers/types';
import type { ModelInfo } from '@/utils/models';
import type { ModelTestState } from './useProviderConnectivity';

export function mergeModelEntries(
  entries: ModelEntry[],
  selected: ModelInfo[],
  normalize: (name: string) => string = (name) => name.trim()
) {
  const merged = entries.filter((entry) => entry.name.trim() || entry.alias.trim());
  const initial = merged.length;
  const existing = new Set(merged.map((entry) => normalize(entry.name)));
  for (const model of selected) {
    const name = normalize(model.name);
    if (!name || existing.has(name)) continue;
    existing.add(name);
    merged.push({ name, alias: model.alias ?? '' });
  }
  return {
    entries: merged.length ? merged : [{ name: '', alias: '' }],
    added: merged.length - initial,
  };
}

type ModelDraft<T> = Pick<
  ModelTestState,
  'availableModels' | 'testModel' | 'setTestModel' | 'setTestStatus' | 'setTestMessage'
> & {
  form: T;
  setForm: Dispatch<SetStateAction<T>>;
  loading: boolean;
  onAdded: (count: number) => void;
};

export function useModelSelection<T extends { modelEntries: ModelEntry[] }>({
  form,
  setForm,
  loading,
  availableModels,
  testModel,
  setTestModel,
  setTestStatus,
  setTestMessage,
  onAdded,
}: ModelDraft<T>) {
  useEffect(() => {
    if (loading || (testModel && availableModels.includes(testModel))) return;
    const next = availableModels[0] ?? '';
    if (next === testModel) return;
    setTestModel(next);
    setTestStatus('idle');
    setTestMessage('');
  }, [availableModels, loading, testModel, setTestModel, setTestStatus, setTestMessage]);
  return (selected: ModelInfo[]) => {
    const { entries, added } = mergeModelEntries(form.modelEntries, selected);
    if (!added) return;
    setForm((prev) => ({
      ...prev,
      modelEntries:
        prev.modelEntries === form.modelEntries
          ? entries
          : mergeModelEntries(prev.modelEntries, selected).entries,
    }));
    onAdded(added);
  };
}
