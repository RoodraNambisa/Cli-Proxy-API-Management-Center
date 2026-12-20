import { useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { KeyStats } from '@/utils/usage';
import {
  families,
  initialFilters,
  providerModels,
  visibleIndices,
  type Family,
  type Filters,
  type ProviderGroups,
} from './workspace';

export function useToolbarPosition(isCurrentLayer: boolean) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  // The transition layer clips sticky descendants. Keep one toolbar mounted so focus
  // and open controls survive scrolling. Only the family strip is pinned on mobile.
  useEffect(() => {
    const anchor = toolbarRef.current;
    const scroller = anchor?.closest('.content');
    if (!isCurrentLayer || !anchor || !scroller) return;
    const header = document.querySelector('.main-header');
    const align = () => {
      const offset = Math.max(
        0,
        (header?.getBoundingClientRect().bottom ?? 0) - anchor.getBoundingClientRect().top
      );
      anchor.style.setProperty('--filter-offset', offset + 'px');
    };
    align();
    scroller.addEventListener('scroll', align, { passive: true });
    window.addEventListener('scroll', align, { passive: true });
    window.addEventListener('resize', align);
    return () => {
      scroller.removeEventListener('scroll', align);
      window.removeEventListener('scroll', align);
      window.removeEventListener('resize', align);
      anchor.style.removeProperty('--filter-offset');
    };
  }, [isCurrentLayer]);

  const resetScroll = () => {
    const anchor = toolbarRef.current;
    const offset = Number.parseFloat(anchor?.style.getPropertyValue('--filter-offset') || '0');
    if (!anchor || !offset) return;
    if (window.innerWidth <= 768) {
      window.scrollTo({ top: Math.max(0, window.scrollY - offset) });
    } else {
      const scroller = anchor.closest('.content');
      if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollTop - offset);
    }
  };

  return { toolbarRef, resetScroll };
}

export function useProviderView(
  groups: ProviderGroups,
  keyStats: KeyStats,
  resetScroll: () => void,
  t: TFunction
) {
  const [searchParams] = useSearchParams();
  const provider = searchParams.get('provider');
  const requestedFamily = families.find((id) => provider === id) ?? 'all';
  const section = searchParams.get('section');
  const codexSection =
    requestedFamily === 'codex' &&
    (section === 'models' || section === 'alpha-search' || section === 'image-generation')
      ? section
      : undefined;
  const location = useLocation();
  const [view, setView] = useState<{ key: string; family: Family | 'all'; filters: Filters }>();
  const family = view?.key === location.key ? view.family : requestedFamily;
  const filters = view?.key === location.key ? view.filters : initialFilters;
  const modelNames = useMemo(() => {
    const names = new Set<string>();
    for (const id of families) {
      for (const item of groups[id]) {
        for (const model of providerModels(item)) {
          if (model.name) names.add(model.name);
          if (model.alias) names.add(model.alias);
        }
      }
    }
    return [...names].sort();
  }, [groups]);

  const applied = useMemo(() => {
    const models = new Set(modelNames.filter((name) => filters.models.has(name)));
    return { ...filters, models };
  }, [filters, modelNames]);
  const filtered = Boolean(
    applied.search.trim() || applied.models.size || applied.status !== 'all'
  );
  const order = useMemo(
    () => [...families].sort((a, b) => Number(!groups[a].length) - Number(!groups[b].length)),
    [groups]
  );
  const results = useMemo(
    () =>
      order.map((id) => ({
        id,
        indices: visibleIndices(
          groups[id],
          id + ' ' + t(`ai_providers.${id}_title`),
          applied,
          keyStats
        ),
      })),
    [order, groups, applied, keyStats, t]
  );
  const counts = { all: 0, gemini: 0, interactions: 0, codex: 0, claude: 0, vertex: 0, openai: 0 };
  for (const result of results) {
    counts[result.id] = result.indices.length;
    counts.all += result.indices.length;
  }
  const sections = results.filter(
    ({ id, indices }) => (family === 'all' || id === family) && (!filtered || indices.length)
  );

  const selectFamily = (id: Family | 'all') => {
    resetScroll();
    setView({ key: location.key, family: id, filters: applied });
  };
  const updateFilters = (patch: Partial<Filters>) => {
    resetScroll();
    setView({ key: location.key, family, filters: { ...applied, ...patch } });
  };

  return {
    family,
    codexSection,
    modelNames,
    filters: applied,
    filtered,
    order,
    counts,
    sections,
    selectFamily,
    updateFilters,
  };
}
