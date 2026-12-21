import { useCallback, useMemo, useState } from 'react';
import type { ChangeSet } from '@codemirror/state';
import type { useVisualConfig } from '@/hooks/useVisualConfig';
import { applySourceEdit, sourceEditorText } from '../document/sourceText';
import { splitConfigStream, yamlParserView } from '@/configuration/yaml/stream';
import { ConfigChanged } from './documentChecks';
import type { EditorFeedback } from './feedback';

export type EditorForm = ReturnType<typeof useVisualConfig>;
export type ConfigEditorTab = 'visual' | 'source';

// A source preview only becomes the form's backing document after an edit.
type ConfigDraft = {
  saved: string;
  base: string;
  preview?: string;
  edit?: string;
};

function initialTab(preferVisual: boolean): ConfigEditorTab {
  return !preferVisual && localStorage.getItem('config-management:tab') === 'source'
    ? 'source'
    : 'visual';
}

export function useEditorDraft(
  {
    visualDirty,
    visualParseError,
    clearVisualParseError,
    loadVisualValuesFromYaml,
    applyVisualChangesToYaml,
  }: EditorForm,
  preferVisual: boolean,
  locked: boolean,
  { t, showNotification }: EditorFeedback
) {
  const [activeTab, setActiveTab] = useState(() => initialTab(preferVisual));
  const [editorRevision, resetEditor] = useState(0);
  const [draft, setDraft] = useState<ConfigDraft>({ saved: '', base: '' });
  const sourceBase = draft.preview ?? draft.base;
  const content = draft.edit ?? sourceBase;
  const editorBase = useMemo(
    () => (activeTab === 'source' ? sourceEditorText(sourceBase) : ''),
    [activeTab, sourceBase]
  );
  // Embedded previews consume the settings document, never the entire stream.
  // Keep parsing off the source editor's keystroke path.
  const baseStream = useMemo(() => {
    const { first, multiple } = splitConfigStream(draft.base);
    return { first: yamlParserView(first), multiple };
  }, [draft.base]);
  const hasSourceDraft = draft.base !== draft.saved;
  const yamlDirty =
    draft.edit !== undefined ? draft.edit !== draft.saved : hasSourceDraft || visualDirty;

  const selectTab = useCallback((tab: ConfigEditorTab) => {
    setActiveTab(tab);
    localStorage.setItem('config-management:tab', tab);
  }, []);

  const reportParseError = useCallback(
    (message: string) => {
      showNotification(t('config_management.visual_mode_unavailable_detail', { message }), 'error');
    },
    [showNotification, t]
  );

  const adopt = useCallback(
    (yaml: string, preserveForm = false) => {
      setDraft({ saved: yaml, base: yaml });
      // An immediate key update can advance the raw document while keeping
      // local form edits relative to their original typed baseline.
      if (preserveForm) return;
      resetEditor((value) => value + 1);
      const result = loadVisualValuesFromYaml(yaml);
      if (!result.ok && result.error && activeTab === 'visual') {
        selectTab('source');
        reportParseError(result.error);
      }
    },
    [activeTab, loadVisualValuesFromYaml, reportParseError, selectTab]
  );

  const verifyDocumentTail = useCallback(
    (expected: string, latest: string) => {
      if (expected === latest) return;
      const { tail } = splitConfigStream(expected);
      const actual = splitConfigStream(latest);
      if (actual.tail === tail || (!tail && !actual.multiple)) return;
      // A successful response is not permission to discard a draft if the
      // server unexpectedly rewrote or removed later documents.
      setDraft((previous) => ({ ...previous, saved: latest }));
      showNotification(t('yaml_documents.changed'), 'error');
      throw new ConfigChanged();
    },
    [showNotification, t]
  );

  const handleChange = useCallback(
    (value: string, changes?: ChangeSet) => {
      if (visualParseError) clearVisualParseError();
      // Apply consecutive editor transactions to the latest raw draft. Undo
      // to the original LF view also restores all its original line breaks.
      setDraft((previous) => ({
        ...previous,
        edit:
          value === editorBase
            ? undefined
            : applySourceEdit(previous.edit ?? sourceBase, value, changes),
      }));
    },
    [clearVisualParseError, editorBase, sourceBase, visualParseError]
  );

  const handleTabChange = useCallback(
    (tab: ConfigEditorTab) => {
      if (tab === activeTab) return true;
      if (locked) return false;

      if (tab === 'source') {
        if (visualDirty) {
          try {
            const preview = applyVisualChangesToYaml(draft.base, { strict: true });
            setDraft({ ...draft, preview });
          } catch (reason) {
            showNotification(
              reason instanceof Error ? reason.message : t('notification.save_failed'),
              'error'
            );
            return false;
          }
        }
      } else {
        // Preserve field-level edits when the user only inspected the generated source.
        if (draft.edit !== undefined || visualParseError || draft.preview === undefined) {
          const result = loadVisualValuesFromYaml(content);
          if (!result.ok) {
            reportParseError(result.error);
            return false;
          }
        }
        setDraft({ saved: draft.saved, base: draft.edit ?? draft.base });
      }

      selectTab(tab);
      return true;
    },
    [
      activeTab,
      applyVisualChangesToYaml,
      content,
      locked,
      draft,
      loadVisualValuesFromYaml,
      reportParseError,
      selectTab,
      showNotification,
      t,
      visualDirty,
      visualParseError,
    ]
  );

  function revealFailedPanel() {
    if (visualParseError) {
      selectTab('source');
      reportParseError(visualParseError);
    } else {
      selectTab('visual');
    }
  }

  return {
    activeTab,
    baseStream,
    content,
    editorRevision,
    hasSourceDraft,
    yamlDirty,
    base: draft.base,
    saved: draft.saved,
    adopt,
    verifyDocumentTail,
    handleChange,
    handleTabChange,
    revealFailedPanel,
  };
}

export type EditorDraft = ReturnType<typeof useEditorDraft>;
