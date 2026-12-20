import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StringListEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { Button } from '@/components/ui/Button';
import { useCodexImageDefaults } from '../useCodexImageDefaults';
import { areStringArraysEqual, normalizeStringListItems } from '../document/yaml';

type Props = {
  kind: 'native' | 'tools';
  imageModel?: string;
  value: string[];
  disabled?: boolean;
  onChange: (models: string[]) => void;
};

// A missing or empty YAML list follows the server. Keep the preview out of form
// state so expanding the field or enabling the endpoint cannot pin a model list.
export function CodexImageModelList({ kind, imageModel, value, disabled, onChange }: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const catalog = useCodexImageDefaults();
  const model = imageModel?.trim() || catalog.defaultModel;
  const legacy = kind === 'tools' && model !== catalog.defaultModel;
  const defaults = legacy ? [model] : catalog[kind];
  const custom = value.length > 0;
  const label = 'config_management.visual.sections.images.';
  const [draft, setDraft] = useState<string[]>();
  const preview =
    draft && areStringArraysEqual(normalizeStringListItems(draft), defaults) ? draft : defaults;
  const missingDefault =
    kind === 'tools' &&
    custom &&
    !value.some((name) => name.trim().toLowerCase() === model.toLowerCase());

  function edit(models: string[]) {
    // A blank input needs focus, but it must not become an explicit allowlist.
    // Keep pre-existing custom lists explicit even if they match the preset.
    if (expanded && areStringArraysEqual(normalizeStringListItems(models), defaults)) {
      setDraft(models);
      if (custom) onChange([]);
      return;
    }
    setDraft(undefined);
    onChange(models);
  }

  return (
    <div className={styles.stringList}>
      <div className={styles.imageModelActions}>
        <span className={styles.fieldHint}>
          {custom
            ? t(label + 'models_custom')
            : defaults.length
              ? t(label + (legacy ? 'models_legacy' : 'models_default'), { total: defaults.length })
              : t(label + 'models_server')}
        </span>
        {custom ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              setDraft(undefined);
              setExpanded(false);
              onChange([]);
            }}
          >
            {t(label + 'models_reset')}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            onClick={() => {
              setDraft(undefined);
              setExpanded(!expanded);
            }}
          >
            {t(label + (expanded ? 'models_close' : 'models_open'))}
          </Button>
        )}
      </div>
      {missingDefault && (
        <span className={styles.fieldHint}>{t(label + 'models_always', { model })}</span>
      )}
      {(custom || expanded) && (
        <StringListEditor
          compact
          value={custom ? value : preview}
          disabled={disabled}
          placeholder={t(label + 'native_models_placeholder')}
          inputAriaLabel={t(label + (kind === 'native' ? 'native_models' : 'image_models'))}
          onChange={edit}
        />
      )}
    </div>
  );
}
