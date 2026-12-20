import { useState } from 'react';
import { useModelDiscovery } from '@/features/providers/useModelDiscovery';
import type { DiscoveryInput } from '@/features/providers/modelDiscovery';

export function useCodexModelDiscovery(form: DiscoveryInput, enabled = true) {
  const [open, setOpen] = useState(false);
  const discovery = useModelDiscovery('codex', form, open && enabled);
  return { ...discovery, open, show: () => setOpen(true), close: () => setOpen(false) };
}
