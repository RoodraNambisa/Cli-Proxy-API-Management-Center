// Use native buttons as disclosure controls. Arrow keys move between
// summaries without disturbing nested controls or changing the open group.
export const summaryId = (priority: number) => 'route-priority-' + priority;
export function focusLayer(priority: number) {
  const control = document.getElementById(summaryId(priority));
  control?.focus({ preventScroll: true });
  control?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
