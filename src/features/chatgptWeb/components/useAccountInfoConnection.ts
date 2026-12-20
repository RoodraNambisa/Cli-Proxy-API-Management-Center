import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export type ConnectionGeneration = { readonly key: string };

export function useAccountInfoConnection(key: string, active: boolean, disabled: boolean) {
  // Object identity distinguishes A → B → A without tying the generation to activity changes.
  const [generation, setGeneration] = useState<ConnectionGeneration>(() => ({ key }));
  if (generation.key !== key) setGeneration({ key });

  const live = useRef({ generation, active, disabled, mounted: true });
  useLayoutEffect(() => {
    const current = { generation, active, disabled, mounted: true };
    live.current = current;
    return () => {
      current.mounted = false;
    };
  }, [active, disabled, generation]);

  const readConnection = useCallback(() => live.current, []);
  return { generation, active, disabled, readConnection };
}

export type AccountInfoConnection = ReturnType<typeof useAccountInfoConnection>;
