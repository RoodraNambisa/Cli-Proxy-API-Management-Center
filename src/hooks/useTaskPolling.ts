import { useEffect, useEffectEvent } from 'react';

// Poll only after the preceding read settles. A new task replaces the timer,
// while language changes or updated list callbacks leave its cadence intact.
export function useTaskPolling(
  taskId: string | undefined,
  read: (id: string) => Promise<void>,
  intervalMs = 1500
) {
  const latest = useEffectEvent(read);
  useEffect(() => {
    if (!taskId) return;
    let stopped = false;
    const poll = async () => {
      await latest(taskId);
      if (!stopped) timer = window.setTimeout(poll, intervalMs);
    };
    let timer = window.setTimeout(poll, intervalMs);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [taskId, intervalMs]);
}
