import { overlapsVisualEdits } from '../document/snapshot';
import { parseConfigHead, parseConfigStream, requirePersistedConfig } from '@/configuration/yaml/stream';
import { ConfigChanged, type DocumentSnapshot, type LoadedRevision } from './documentChecks';
import type { EditorDraft, EditorForm } from './useEditorDraft';

type DraftSource = Pick<EditorDraft, 'activeTab' | 'saved' | 'base' | 'content' | 'hasSourceDraft'>;
type FormChanges = Pick<
  EditorForm,
  | 'baselineValues'
  | 'storageDefaults'
  | 'visualDirtyFields'
  | 'visualDirty'
  | 'applyVisualChangesToYaml'
>;

export type SavePlan = {
  kind: 'save';
  original: string;
  modified: string;
  revision: LoadedRevision;
  commercialModeChanged: boolean;
  checkTimeContext: boolean;
};
export type EditorDiff = SavePlan | { kind: 'compare'; original: string; modified: string };

function saveSettings({ doc, first }: ReturnType<typeof parseConfigHead>) {
  requirePersistedConfig(doc);
  if (first.includes('<<')) doc.setSchema('1.2', { merge: true });
  const settings = doc.toJS();
  return {
    commercialMode: Boolean(settings?.['commercial-mode']),
    timeContext: settings?.codex?.['time-context'],
  };
}

function previousSettings(source: string) {
  try {
    return saveSettings(parseConfigHead(source));
  } catch {
    // Allow a user to repair invalid server YAML in source mode.
    return undefined;
  }
}

export function planConfigSave(
  latest: DocumentSnapshot,
  revision: LoadedRevision,
  draft: DraftSource,
  form: FormChanges
): SavePlan {
  const { yaml, tag, encoding } = latest;
  const writesSource = draft.activeTab === 'source' || draft.hasSourceDraft;
  if (
    tag !== revision.tag ||
    (encoding ?? 'utf-8') !== revision.encoding ||
    ((writesSource || tag) && yaml !== draft.saved)
  )
    throw new ConfigChanged();

  // With no ETag, only independent form edits may be rebased on newer YAML.
  if (
    !tag &&
    !writesSource &&
    form.visualDirtyFields.length &&
    yaml !== draft.saved &&
    overlapsVisualEdits(yaml, form.baselineValues, form.visualDirtyFields, form.storageDefaults)
  ) {
    throw new ConfigChanged();
  }

  const base = draft.hasSourceDraft ? draft.base : yaml;
  const modified =
    draft.activeTab === 'source'
      ? draft.content
      : form.visualDirty
        ? form.applyVisualChangesToYaml(base, { strict: true })
        : base;

  // The strict writer already checked the suffix. A raw edit can change it.
  const next = saveSettings(writesSource ? parseConfigStream(modified) : parseConfigHead(modified));
  const previous = previousSettings(yaml);
  return {
    kind: 'save',
    original: yaml,
    modified,
    revision,
    commercialModeChanged: (previous?.commercialMode ?? false) !== next.commercialMode,
    checkTimeContext:
      (writesSource || form.visualDirtyFields.includes('codexTimeContext')) &&
      JSON.stringify(previous?.timeContext) !== JSON.stringify(next.timeContext),
  };
}

// A conflict comparison always renders the local edit on its own baseline.
export function localComparison(draft: DraftSource, form: FormChanges) {
  return draft.activeTab === 'visual' && form.visualDirty
    ? form.applyVisualChangesToYaml(draft.base, { strict: true })
    : draft.content;
}
