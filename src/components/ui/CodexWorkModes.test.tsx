import { openModelSettings } from '../../../tests/openModelSettings';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { ModelInputList } from './ModelInputList';
import { modelsToEntries, entriesToModels } from './modelInputListUtils';
import { serializeModelThinking } from '@/utils/modelThinking';
import { areModelEntriesEqual } from '@/utils/compare';
import { normalizeModelAliases } from '@/services/api/transformers';
it('round trips the ordered-update flag and work modes separately from effort levels', () => {
  const start = modelsToEntries(
    normalizeModelAliases([
      {
        name: 'sample',
        thinking: { levels: ['low'], modes: ['ultra'] },
        'support-configuration-update': true,
      },
    ])
  );
  expect(start[0]['support-configuration-update']).toBe(true);
  const next = start.map((x) => ({ ...x, thinking: { ...x.thinking, modes: ['persistent'] } }));
  expect(areModelEntriesEqual(start, next)).toBe(false);
  expect(serializeModelThinking(entriesToModels(next)[0].thinking)).toEqual({
    levels: ['low'],
    modes: ['persistent'],
  });
});
it('keeps Codex controls scoped to capable routes', async () => {
  function Form({ show }: { show: boolean }) {
    const [entries, set] = useState(modelsToEntries([{ name: 'm' }]));
    return (
      <>
        <ModelInputList showCodexOptions={show} showThinking entries={entries} onChange={set} />
        <output>{JSON.stringify(entries)}</output>
      </>
    );
  }
  const { rerender } = render(<Form show={false} />);
  await openModelSettings();
  expect(screen.queryByLabelText(/Persistent/i)).toBeNull();
  rerender(<Form show={true} />);
  fireEvent.click(screen.getByLabelText(/Persistent/i));
  expect(screen.getByRole('status').textContent).toContain('"modes":["persistent"]');
});
