import { fireEvent, waitFor } from '@testing-library/react';

// Follow the same disclosure path as the user, including after a form remount.
export async function openModelSettings(index = 0) {
  const summary = await waitFor(() => {
    const target = document.querySelectorAll<HTMLElement>('details[data-configured] > summary')[index];
    if (!target) throw new Error('Missing settings for model ' + (index + 1));
    return target;
  });
  const panel = summary.closest('details')!;
  if (!panel.open) fireEvent.click(summary);
  await waitFor(() => {
    if (!panel.open || !panel.querySelector('input, button')) {
      throw new Error('Model settings did not expand');
    }
  });
  return panel;
}
