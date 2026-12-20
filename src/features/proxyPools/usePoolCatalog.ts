import { useCallback, useEffect, useRef, useState } from 'react';
import { proxyPoolsApi } from '@/services/api';
import type { ProxyPool, ProxyPoolStatus, ProxyRulesConfig } from '@/types';
import { getErrorMessage } from './usePoolSession';

export function usePoolStatuses(isCurrentConnection: () => boolean) {
  const [statuses, setStatuses] = useState<Record<string, ProxyPoolStatus>>({});
  const batch = useRef<Set<string> | null>(null);
  const latestPools = useRef<ProxyPool[]>([]);
  const latest = useRef(new Map<string, Promise<ProxyPoolStatus>>());

  const loadStatuses = useCallback(
    async (pools: ProxyPool[]) => {
      if (!isCurrentConnection()) return;
      // Publish one batch while retaining any newer per-pool result that arrived first.
      latestPools.current = pools;
      const updated = new Set<string>();
      batch.current = updated;
      latest.current.clear();
      const settled = await Promise.allSettled(
        pools.map(async ({ name }) => [name, await proxyPoolsApi.getPoolStatus(name)] as const)
      );
      if (batch.current !== updated || !isCurrentConnection()) return;
      batch.current = null;
      const next: Record<string, ProxyPoolStatus> = {};
      for (const result of settled) {
        if (result.status === 'fulfilled') next[result.value[0]] = result.value[1];
      }
      setStatuses((current) => {
        if (!updated.size) return next;
        const merged = { ...next };
        for (const name of updated) merged[name] = current[name];
        return merged;
      });
    },
    [isCurrentConnection]
  );

  const refreshStatus = useCallback(
    async (name: string) => {
      if (!isCurrentConnection()) return;
      const request = proxyPoolsApi.getPoolStatus(name);
      latest.current.set(name, request);
      try {
        const status = await request;
        if (latest.current.get(name) !== request || !isCurrentConnection()) return;
        batch.current?.add(name);
        setStatuses((current) => ({ ...current, [name]: status }));
      } finally {
        if (latest.current.get(name) === request) latest.current.delete(name);
      }
    },
    [isCurrentConnection]
  );

  // A binding operation can finish after the list that opened it has been replaced.
  const onRebound = useCallback(() => {
    void loadStatuses(latestPools.current);
  }, [loadStatuses]);

  return { statuses, loadStatuses, refreshStatus, onRebound };
}

type PoolConsumers = {
  replaceRules: (config: ProxyRulesConfig, preserveDraft: boolean) => void;
  resetChecks: (names: ReadonlySet<string>) => void;
  loadStatuses: (pools: ProxyPool[]) => Promise<void>;
  loadHealthCheck: (preserveDraft: boolean) => Promise<void>;
};

export function usePoolCatalog(
  pageActive: boolean,
  isCurrentConnection: () => boolean,
  { replaceRules, resetChecks, loadStatuses, loadHealthCheck }: PoolConsumers
) {
  const [pools, setPools] = useState<ProxyPool[]>([]);
  const [bindingRevision, setBindingRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const started = useRef(false);
  const revision = useRef(0);
  const pending = useRef(false);

  const loadAll = useCallback(
    async (reason: 'refresh' | 'pool-change' = 'refresh') => {
      if (!isCurrentConnection() || (pending.current && reason === 'refresh')) return;
      const read = ++revision.current;
      const current = () => read === revision.current && isCurrentConnection();
      pending.current = true;
      setLoading(true);
      setError('');
      try {
        const [nextPools, config] = await Promise.all([
          proxyPoolsApi.getPools(),
          proxyPoolsApi.getRulesConfig(),
        ]);
        if (!current()) return;
        replaceRules(config, reason === 'pool-change');
        resetChecks(new Set(nextPools.map(({ name }) => name)));
        setPools([...nextPools]);
        setBindingRevision((n) => n + 1);
        void loadStatuses(nextPools);
        void loadHealthCheck(reason === 'pool-change').catch((err) => {
          if (current()) setError(getErrorMessage(err));
        });
      } catch (err) {
        if (current()) setError(getErrorMessage(err));
      } finally {
        if (read === revision.current) {
          pending.current = false;
          if (isCurrentConnection()) setLoading(false);
          else started.current = false;
        }
      }
    },
    [isCurrentConnection, replaceRules, resetChecks, loadStatuses, loadHealthCheck]
  );

  useEffect(() => {
    if (!pageActive || started.current) return;
    started.current = true;
    void loadAll();
  }, [loadAll, pageActive]);

  return { pools, bindingRevision, loading, error, loadAll };
}
