import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { OAuthModelAliasEntry } from '@/types';
import { useThemeStore } from '@/stores';
import { AliasColumn, ProviderColumn, SourceColumn } from './ModelMappingDiagramColumns';
import { DiagramContextMenu } from './ModelMappingDiagramContextMenu';
import {
  AddAliasModal,
  RenameAliasModal,
  SettingsAliasModal,
  SettingsSourceModal,
} from './ModelMappingDiagramModals';
import type {
  AliasNode,
  AuthFileModelItem,
  ContextMenuState,
  DiagramLine,
  ProviderNode,
  SourceNode,
} from './ModelMappingDiagramTypes';
import styles from './ModelMappingDiagram.module.scss';

export interface ModelMappingDiagramProps {
  modelAlias: Record<string, OAuthModelAliasEntry[]>;
  allProviderModels?: Record<string, AuthFileModelItem[]>;
  onUpdate?: (provider: string, sourceModel: string, newAlias: string) => void;
  onDeleteLink?: (provider: string, sourceModel: string, alias: string) => void;
  onToggleFork?: (provider: string, sourceModel: string, alias: string, fork: boolean) => void;
  onRenameAlias?: (oldAlias: string, newAlias: string) => void;
  onDeleteAlias?: (alias: string) => void;
  onEditProvider?: (provider: string) => void;
  onDeleteProvider?: (provider: string) => void;
  className?: string;
}

const PROVIDER_COLORS = [
  '#8b8680',
  '#10b981',
  '#f59e0b',
  '#c65746',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
];

function getProviderColor(provider: string): string {
  let hash = 0;
  for (let i = 0; i < provider.length; i++) hash += provider.charCodeAt(i);
  return PROVIDER_COLORS[hash % PROVIDER_COLORS.length];
}

export interface ModelMappingDiagramRef {
  collapseAll: () => void;
  refreshLayout: () => void;
}

function buildDiagram(
  modelAlias: ModelMappingDiagramProps['modelAlias'],
  allProviderModels: ModelMappingDiagramProps['allProviderModels'] = {},
  extraAliases: string[]
) {
  const sourceMap = new Map<
    string,
    { provider: string; name: string; aliases: Map<string, boolean> }
  >();
  const aliases = new Map<string, AliasNode>();

  // A mapping owns the source's spelling. Alias identity remains case-sensitive.
  function getSource(provider: string, name: string) {
    const id = `${provider.toLowerCase()}::${name.toLowerCase()}`;
    let source = sourceMap.get(id);
    if (!source) {
      source = { provider, name, aliases: new Map() };
      sourceMap.set(id, source);
    }
    return source;
  }

  function addAlias(alias: string) {
    if (!aliases.has(alias)) aliases.set(alias, { id: alias, alias, sources: [] });
  }

  for (const [provider, mappings] of Object.entries(modelAlias)) {
    (mappings ?? []).forEach((mapping) => {
      const name = (mapping?.name || '').trim();
      const alias = (mapping?.alias || '').trim();
      if (!name || !alias) return;
      getSource(provider, name).aliases.set(alias, mapping?.fork === true);
      addAlias(alias);
    });
  }
  for (const [provider, models] of Object.entries(allProviderModels)) {
    (models ?? []).forEach((model) => {
      const name = (model.id || '').trim();
      if (name) getSource(provider, name);
    });
  }
  extraAliases.forEach(addAlias);

  const sources: SourceNode[] = Array.from(sourceMap, ([id, source]) => ({
    id,
    provider: source.provider,
    name: source.name,
    aliases: Array.from(source.aliases, ([alias, fork]) => ({ alias, fork })),
  })).sort((a, b) =>
    a.provider === b.provider ? a.name.localeCompare(b.name) : a.provider.localeCompare(b.provider)
  );

  // Index each link once, in the same order used by the source column and settings.
  const providers = new Map<string, ProviderNode>();
  for (const source of sources) {
    const { provider } = source;
    const group = providers.get(provider);
    if (group) group.sources.push(source);
    else providers.set(provider, { provider, sources: [source] });
    for (const { alias } of source.aliases) aliases.get(alias)!.sources.push(source);
  }
  const aliasNodes = Array.from(aliases.values()).sort(
    (a, b) => b.sources.length - a.sources.length || a.alias.localeCompare(b.alias)
  );
  return { aliasNodes, providerNodes: Array.from(providers.values()), sources };
}

type DiagramElements = Map<string, HTMLDivElement>;

function measureDiagram(
  container: HTMLDivElement,
  nodes: ProviderNode[],
  collapsed: Set<string>,
  providerElements: DiagramElements,
  sourceElements: DiagramElements,
  aliasElements: DiagramElements
) {
  const origin = container.getBoundingClientRect();
  const providers = new Map<string, DOMRect>();
  const sources = new Map<string, DOMRect>();
  const aliases = new Map<string, DOMRect>();
  for (const group of nodes) {
    if (collapsed.has(group.provider)) continue;
    const provider = providerElements.get(group.provider);
    if (provider) providers.set(group.provider, provider.getBoundingClientRect());
    for (const source of group.sources) {
      const element = sourceElements.get(source.id);
      if (!element) continue;
      sources.set(source.id, element.getBoundingClientRect());
      for (const { alias } of source.aliases) {
        if (aliases.has(alias)) continue;
        const target = aliasElements.get(alias);
        if (target) aliases.set(alias, target.getBoundingClientRect());
      }
    }
  }
  return { origin, providers, sources, aliases };
}

function connectionPath(origin: DOMRect, from: DOMRect, to: DOMRect) {
  const x1 = from.right - origin.left;
  const y1 = from.top + from.height / 2 - origin.top;
  const x2 = to.left - origin.left;
  const y2 = to.top + to.height / 2 - origin.top;
  const half = (x2 - x1) * 0.5;
  return `M ${x1} ${y1} C ${x1 + half} ${y1}, ${x2 - half} ${y2}, ${x2} ${y2}`;
}

function calculateLayout(nodes: ProviderNode[], boxes: ReturnType<typeof measureDiagram>) {
  const lines: DiagramLine[] = [];
  const heights: Record<string, number> = {};
  for (const { provider, sources } of nodes) {
    if (!sources.length) continue;
    const first = boxes.sources.get(sources[0].id);
    const last = boxes.sources.get(sources[sources.length - 1].id);
    if (first && last) {
      const height = Math.round(last.bottom - first.top);
      if (height > 0) heights[provider] = height;
    }
    const start = boxes.providers.get(provider);
    if (!start) continue;
    const color = getProviderColor(provider);
    // Preserve SVG paint order within each provider.
    for (const source of sources) {
      const box = boxes.sources.get(source.id);
      if (!box) continue;
      lines.push({
        id: `provider-${provider}-source-${source.id}`,
        path: connectionPath(boxes.origin, start, box),
        color,
      });
    }
    for (const source of sources) {
      const box = boxes.sources.get(source.id);
      if (!box) continue;
      for (const { alias } of source.aliases) {
        const target = boxes.aliases.get(alias);
        if (!target) continue;
        lines.push({
          id: `${source.id}-${alias}`,
          path: connectionPath(boxes.origin, box, target),
          color,
        });
      }
    }
  }
  return { lines, heights };
}

function sameLines(previous: DiagramLine[], next: DiagramLine[]) {
  return (
    previous.length === next.length &&
    next.every(
      ({ path, id, color }, i) =>
        previous[i].id === id && previous[i].path === path && previous[i].color === color
    )
  );
}

function sameHeights(previous: Record<string, number>, next: Record<string, number>) {
  const keys = Object.keys(next);
  return (
    keys.length === Object.keys(previous).length && keys.every((key) => next[key] === previous[key])
  );
}

function useDiagramLayout(nodes: ProviderNode[], collapsed: Set<string>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const providerRefs = useRef<DiagramElements>(new Map());
  const sourceRefs = useRef<DiagramElements>(new Map());
  const aliasRefs = useRef<DiagramElements>(new Map());
  const [lines, setLines] = useState<DiagramLine[]>([]);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const frame = useRef<number | null>(null);
  const measure = useRef<(() => void) | null>(null);

  const refreshLayout = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    measure.current?.();
  }, []);

  const schedule = useCallback(() => {
    if (frame.current !== null || !measure.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      measure.current?.();
    });
  }, []);

  // A changed group height moves provider anchors after React commits the styles.
  useLayoutEffect(() => {
    measure.current = () => {
      if (!containerRef.current) return;
      const boxes = measureDiagram(
        containerRef.current,
        nodes,
        collapsed,
        providerRefs.current,
        sourceRefs.current,
        aliasRefs.current
      );
      const next = calculateLayout(nodes, boxes);
      setLines((previous) => (sameLines(previous, next.lines) ? previous : next.lines));
      setHeights((previous) => (sameHeights(previous, next.heights) ? previous : next.heights));
    };
    schedule();
  }, [nodes, collapsed, heights, schedule]);

  useLayoutEffect(() => {
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    if (containerRef.current) observer?.observe(containerRef.current);
    window.addEventListener('resize', schedule);
    return () => {
      measure.current = null;
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [schedule]);

  return { containerRef, providerRefs, sourceRefs, aliasRefs, lines, heights, refreshLayout };
}

function useLinkInteractions(
  sources: SourceNode[],
  onUpdate: ModelMappingDiagramProps['onUpdate']
) {
  const enableTapLinking = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return false;
    return (
      window.matchMedia('(any-pointer: coarse)').matches &&
      !window.matchMedia('(any-pointer: fine)').matches
    );
  }, []);
  const [tapSourceId, setTapSourceId] = useState<string | null>(null);
  const [tapAlias, setTapAlias] = useState<string | null>(null);
  const [dragged, setDragged] = useState<SourceNode | string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const draggedSource = typeof dragged === 'string' ? null : dragged;
  const draggedAlias = typeof dragged === 'string' ? dragged : null;

  function selectSource(source: SourceNode) {
    if (!onUpdate) return;
    if (tapAlias) onUpdate(source.provider, source.name, tapAlias);
    setTapSourceId(tapAlias || tapSourceId === source.id ? null : source.id);
    setTapAlias(null);
  }

  function selectAlias(alias: string) {
    if (!onUpdate) return;
    if (tapSourceId) {
      const source = sources.find((s) => s.id === tapSourceId);
      if (source) onUpdate(source.provider, source.name, alias);
    }
    setTapAlias(tapSourceId || tapAlias === alias ? null : alias);
    setTapSourceId(null);
  }

  function startDrag(e: DragEvent, from: SourceNode | string) {
    setTapSourceId(null);
    setTapAlias(null);
    setDragged(from);
    e.dataTransfer.setData('text/plain', typeof from === 'string' ? from : from.id);
    e.dataTransfer.effectAllowed = 'link';
  }

  function endDrag() {
    setDragged(null);
    setDropTarget(null);
  }

  function dragOver(e: DragEvent, source: SourceNode | null, alias: string | null) {
    if (!source || !alias || source.aliases.some((entry) => entry.alias === alias)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'link';
    setDropTarget(draggedSource ? alias : source.id);
  }

  function drop(e: DragEvent, source: SourceNode | null, alias: string | null) {
    e.preventDefault();
    if (!source || !alias) return;
    if (!source.aliases.some((entry) => entry.alias === alias)) {
      onUpdate?.(source.provider, source.name, alias);
    }
    endDrag();
  }

  return {
    showTapHint: enableTapLinking && !!onUpdate,
    source: {
      selectedSourceId: enableTapLinking ? tapSourceId : null,
      onSelectSource: enableTapLinking ? selectSource : undefined,
      draggedSource,
      dropTargetSource: draggedAlias ? dropTarget : null,
      draggable: !!onUpdate,
      onDragStart: startDrag,
      onDragEnd: endDrag,
      onDragOver: (e: DragEvent, source: SourceNode) => dragOver(e, source, draggedAlias),
      onDragLeave: () => {
        if (draggedAlias) setDropTarget(null);
      },
      onDrop: (e: DragEvent, source: SourceNode) => drop(e, source, draggedAlias),
    },
    alias: {
      selectedAlias: enableTapLinking ? tapAlias : null,
      onSelectAlias: enableTapLinking ? selectAlias : undefined,
      draggedAlias,
      dropTargetAlias: draggedSource ? dropTarget : null,
      draggable: !!onUpdate,
      onDragStart: startDrag,
      onDragEnd: endDrag,
      onDragOver: (e: DragEvent, alias: string) => dragOver(e, draggedSource, alias),
      onDragLeave: () => {
        if (draggedSource) setDropTarget(null);
      },
      onDrop: (e: DragEvent, alias: string) => drop(e, draggedSource, alias),
    },
  };
}

function useAliasForm(
  t: TFunction,
  aliases: AliasNode[],
  save: (alias: string, original: string) => void
) {
  const [original, setOriginal] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  function change(name: string) {
    setValue(name);
    setError('');
  }

  function open(name: string) {
    setOriginal(name);
    change(name);
  }

  function submit() {
    if (original === null) return;
    const trimmed = value.trim();
    if (!trimmed) {
      setError(t('oauth_model_alias.diagram_please_enter_alias'));
      return;
    }
    if (trimmed !== original) {
      if (aliases.some((node) => node.alias === trimmed)) {
        setError(t('oauth_model_alias.diagram_alias_exists'));
        return;
      }
      save(trimmed, original);
    }
    setOriginal(null);
  }

  return {
    open,
    modal: {
      open: original !== null,
      t,
      value,
      error,
      onChange: change,
      onClose: () => setOriginal(null),
      onSubmit: submit,
    },
  };
}

const Connections = memo(function Connections({
  lines,
  isDark,
}: {
  lines: DiagramLine[];
  isDark: boolean;
}) {
  return (
    <svg className={styles.connections}>
      {lines.map((line) => (
        <path key={line.id} d={line.path} stroke={line.color} strokeOpacity={isDark ? 0.4 : 0.3} />
      ))}
    </svg>
  );
});

const noop = () => undefined;

export const ModelMappingDiagram = forwardRef<ModelMappingDiagramRef, ModelMappingDiagramProps>(
  function ModelMappingDiagram(
    {
      modelAlias,
      allProviderModels,
      onUpdate,
      onDeleteLink = noop,
      onToggleFork = noop,
      onRenameAlias,
      onDeleteAlias,
      onEditProvider,
      onDeleteProvider,
      className,
    },
    ref
  ) {
    const { t } = useTranslation();
    const isDark = useThemeStore((state) => state.resolvedTheme) === 'dark';
    const [extraAliases, setExtraAliases] = useState<string[]>([]);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [collapsedProviders, setCollapsedProviders] = useState(() => new Set<string>());
    const [settingsAlias, setSettingsAlias] = useState<string | null>(null);
    const [settingsSourceId, setSettingsSourceId] = useState<string | null>(null);
    const { providerNodes, aliasNodes, sources } = useMemo(
      () => buildDiagram(modelAlias, allProviderModels, extraAliases),
      [modelAlias, allProviderModels, extraAliases]
    );
    const { containerRef, providerRefs, sourceRefs, aliasRefs, lines, heights, refreshLayout } =
      useDiagramLayout(providerNodes, collapsedProviders);
    const links = useLinkInteractions(sources, onUpdate);
    const add = useAliasForm(t, aliasNodes, (alias) => setExtraAliases((prev) => [...prev, alias]));
    const rename = useAliasForm(t, aliasNodes, (alias, original) => {
      onRenameAlias?.(original, alias);
      if (extraAliases.includes(original)) {
        setExtraAliases((prev) => prev.map((a) => (a === original ? alias : a)));
      }
    });

    useImperativeHandle(
      ref,
      () => ({
        collapseAll: () => setCollapsedProviders(new Set(providerNodes.map((p) => p.provider))),
        refreshLayout,
      }),
      [providerNodes, refreshLayout]
    );

    const toggleProviderCollapse = (provider: string) => {
      setCollapsedProviders((prev) => {
        const next = new Set(prev);
        if (next.has(provider)) next.delete(provider);
        else next.add(provider);
        return next;
      });
    };

    const closeContextMenu = useCallback(() => setContextMenu(null), []);
    function handleContextMenu(e: ReactMouseEvent, type: ContextMenuState['type'], data?: string) {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, type, data });
    }

    function deleteAlias(alias: string) {
      closeContextMenu();
      const node = aliasNodes.find((n) => n.alias === alias);
      if (!node) return;
      if (node.sources.length === 0) setExtraAliases((prev) => prev.filter((a) => a !== alias));
      else onDeleteAlias?.(alias);
    }

    return (
      <div className={[styles.scrollContainer, className].filter(Boolean).join(' ')}>
        {links.showTapHint && (
          <div className={styles.tapHint}>{t('oauth_model_alias.diagram_tap_hint')}</div>
        )}
        <div
          className={styles.container}
          ref={containerRef}
          onContextMenu={(e) => handleContextMenu(e, 'background')}
        >
          <Connections lines={lines} isDark={isDark} />
          <ProviderColumn
            providerNodes={providerNodes}
            collapsedProviders={collapsedProviders}
            getProviderColor={getProviderColor}
            providerGroupHeights={heights}
            providerRefs={providerRefs}
            onToggleCollapse={toggleProviderCollapse}
            onContextMenu={handleContextMenu}
            label={t('oauth_model_alias.diagram_providers')}
            expandLabel={t('oauth_model_alias.diagram_expand')}
            collapseLabel={t('oauth_model_alias.diagram_collapse')}
          />
          <SourceColumn
            providerNodes={providerNodes}
            collapsedProviders={collapsedProviders}
            sourceRefs={sourceRefs}
            getProviderColor={getProviderColor}
            {...links.source}
            onContextMenu={handleContextMenu}
            label={t('oauth_model_alias.diagram_source_models')}
          />
          <AliasColumn
            aliasNodes={aliasNodes}
            aliasRefs={aliasRefs}
            {...links.alias}
            onContextMenu={handleContextMenu}
            label={t('oauth_model_alias.diagram_aliases')}
          />
        </div>

        <DiagramContextMenu
          contextMenu={contextMenu}
          t={t}
          onRequestClose={closeContextMenu}
          onAddAlias={() => {
            closeContextMenu();
            add.open('');
          }}
          onRenameAlias={(alias) => {
            closeContextMenu();
            rename.open(alias);
          }}
          onOpenAliasSettings={(alias) => {
            closeContextMenu();
            setSettingsAlias(alias);
          }}
          onDeleteAlias={deleteAlias}
          onEditProvider={(provider) => {
            closeContextMenu();
            onEditProvider?.(provider);
          }}
          onDeleteProvider={(provider) => {
            closeContextMenu();
            onDeleteProvider?.(provider);
          }}
          onOpenSourceSettings={(sourceId) => {
            closeContextMenu();
            setSettingsSourceId(sourceId);
          }}
        />

        <RenameAliasModal {...rename.modal} />
        <AddAliasModal {...add.modal} />
        <SettingsAliasModal
          open={Boolean(settingsAlias)}
          t={t}
          alias={settingsAlias}
          aliasNodes={aliasNodes}
          onClose={() => setSettingsAlias(null)}
          onToggleFork={onToggleFork}
          onUnlink={onDeleteLink}
        />
        <SettingsSourceModal
          open={Boolean(settingsSourceId)}
          t={t}
          source={
            settingsSourceId
              ? (sources.find((source) => source.id === settingsSourceId) ?? null)
              : null
          }
          onClose={() => setSettingsSourceId(null)}
          onToggleFork={onToggleFork}
          onUnlink={onDeleteLink}
        />
      </div>
    );
  }
);
