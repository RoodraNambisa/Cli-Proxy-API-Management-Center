import { GrokModelRoutingEditor } from './GrokModelRoutingEditor';
import { GrokHeadersPreview } from './GrokHeadersPreview';
import { useTranslation } from 'react-i18next';
import { SettingsDisclosure } from './SettingsDisclosure';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { HeaderInputList } from '@/components/ui/HeaderInputList';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { GROK_DEFAULT_KEYS, type GrokVisualConfig } from '@/types/grok';
import { grokConfigErrors } from '@/utils/grokConfig';
import {
  GROK_UPSTREAM_MODES,
  GROK_UPSTREAM_URLS,
  type GrokUpstreamMode,
} from '@/utils/grokUpstream';
import styles from './GrokConfigEditor.module.scss';

type GrokEditorProps = {
  sourceYaml?: string;
  value: GrokVisualConfig;
  baselineValue: GrokVisualConfig;
  focusTarget?: string;
  disabled?: boolean;
  onChange: (value: GrokVisualConfig) => void;
};

export function GrokConfigEditor(props: GrokEditorProps) {
  const editor = useGrokEditor(props);
  const { t, focusTarget, changed, errorCount, value, disabled, patch, error, key, toggle } =
    editor;
  return (
    <div className={styles.sections}>
      <SettingsDisclosure
        id="config-grok-upstream"
        title={t('grok_upstream.title')}
        description={t('grok_upstream.default_hint')}
        focusTarget={focusTarget}
        targetIds={['config-grok-chat-mode']}
        dirty={changed('upstreamMode', 'chatMode')}
        errorCount={errorCount('upstreamMode', 'chatMode')}
      >
        <div className={styles.pool}>
          <div className="form-group">
            <label>{t('grok_upstream.default_label')}</label>
            <Select
              ariaLabel={t('grok_upstream.default_label')}
              value={value.upstreamMode}
              disabled={disabled}
              onChange={(upstreamMode) => patch({ upstreamMode })}
              options={GROK_UPSTREAM_MODES.map((mode) => ({
                value: mode,
                label: t(`grok_upstream.modes.${mode}`),
              }))}
            />
          </div>
        </div>
        <code className={styles.upstreamUrl}>
          {GROK_UPSTREAM_URLS[value.upstreamMode as GrokUpstreamMode] ?? ''}
        </code>
        {error('upstreamMode') && (
          <p role="alert" className={styles.error}>
            {error('upstreamMode')}
          </p>
        )}
        <ConfigHelp title={t('grok_upstream.title')} text={t('grok_upstream.transport_hint')} />
        <div className={styles.pool} id="config-grok-chat-mode">
          <div className="form-group">
            <label>{key('chat_mode')}</label>
            <Select
              ariaLabel={key('chat_mode')}
              value={value.chatMode}
              disabled={disabled}
              onChange={(chatMode) => patch({ chatMode })}
              options={[
                { value: 'responses', label: key('chat_mode_responses') },
                { value: 'direct', label: key('chat_mode_direct') },
              ]}
            />
          </div>
        </div>
        {error('chatMode') && (
          <p role="alert" className={styles.error}>
            {error('chatMode')}
          </p>
        )}
        <ConfigHelp title={key('chat_mode')} text={key('chat_mode_hint')} />
      </SettingsDisclosure>
      <SettingsDisclosure
        id="config-grok-model-routing"
        title={t('grok_routing.title')}
        description={t('grok_routing.global_hint')}
        focusTarget={focusTarget}
        dirty={changed('routing')}
        errorCount={errorCount('routing')}
      >
        <GrokModelRoutingEditor
          value={value.routing}
          disabled={disabled}
          onChange={(routing) => patch({ routing })}
        />
      </SettingsDisclosure>
      <GrokHeaderSettings editor={editor} />
      <SettingsDisclosure
        id="config-grok-identity"
        title={key('identity')}
        focusTarget={focusTarget}
        targetIds={[
          'config-grok-passthrough',
          'config-grok-spoof',
          'config-grok-convergence',
          'config-grok-confuse',
        ]}
        dirty={changed('passthrough', 'spoof', 'convergence', 'confuse', 'poolSize')}
        errorCount={errorCount('poolSize')}
      >
        <div className={styles.grid}>
          {toggle('passthrough')}
          {toggle('spoof')}
          {toggle('convergence')}
          {toggle('confuse')}
        </div>
        <div className={styles.pool}>
          <Input
            label={key('poolSize')}
            type="number"
            min={1}
            max={64}
            value={value.poolSize}
            error={error('poolSize')}
            disabled={disabled || !value.convergence}
            onChange={(event) => patch({ poolSize: event.target.value })}
          />
        </div>
        <ConfigHelp title={key('poolSize')} text={key('pool_hint')} />
        <p className={styles.notice}>
          {key(
            value.passthrough && (value.convergence || value.confuse)
              ? 'passthrough_priority'
              : 'identity_hint'
          )}
        </p>
      </SettingsDisclosure>
      <SettingsDisclosure
        id="config-grok-image-tool"
        title={key('imageToolPolicy')}
        description={key('imageToolPolicy_hint')}
        dirty={changed('imageToolPolicy')}
        errorCount={errorCount('imageToolPolicy')}
        focusTarget={focusTarget}
      >
        <Select
          ariaLabel={key('imageToolPolicy')}
          value={value.imageToolPolicy}
          disabled={disabled}
          onChange={(imageToolPolicy) => patch({ imageToolPolicy })}
          options={['remove', 'error', 'allow'].map((mode) => ({
            value: mode,
            label: key(`imageToolPolicy_${mode}`),
          }))}
        />
        {error('imageToolPolicy') && (
          <p role="alert" className={styles.error}>
            {error('imageToolPolicy')}
          </p>
        )}
      </SettingsDisclosure>
      <SettingsDisclosure
        id="config-grok-parameters"
        title={key('parameters')}
        description={key('defaults_hint')}
        focusTarget={focusTarget}
        targetIds={['config-grok-webSearch', 'config-grok-xSearch']}
        dirty={changed('defaults', 'webSearch', 'xSearch')}
        errorCount={errorCount(...GROK_DEFAULT_KEYS)}
      >
        <div className={styles.grid}>
          {GROK_DEFAULT_KEYS.map((name) => (
            <div key={name}>
              {name === 'parallel_tool_calls' || name === 'stream_tool_calls' ? (
                <div className="form-group">
                  <label>{name}</label>
                  <Select
                    ariaLabel={name}
                    value={value.defaults[name]}
                    onChange={(next) => patch({ defaults: { ...value.defaults, [name]: next } })}
                    disabled={disabled}
                    options={[
                      { value: '', label: key('unset') },
                      { value: 'true', label: t('common.enabled') },
                      { value: 'false', label: t('common.disabled') },
                    ]}
                  />
                </div>
              ) : (
                <Input
                  label={name}
                  value={value.defaults[name]}
                  placeholder={
                    name === 'tool_choice' ? 'auto / none / required / JSON' : key('unset')
                  }
                  error={error(name)}
                  disabled={disabled}
                  onChange={(event) =>
                    patch({ defaults: { ...value.defaults, [name]: event.target.value } })
                  }
                />
              )}
            </div>
          ))}
        </div>
        <div className={styles.grid}>
          {toggle('webSearch')}
          {toggle('xSearch')}
        </div>
        {value.chatMode === 'direct' && (
          <p className={styles.notice}>{key('direct_search_hint')}</p>
        )}
      </SettingsDisclosure>
    </div>
  );
}

function useGrokEditor({
  sourceYaml,
  value,
  baselineValue,
  focusTarget,
  disabled,
  onChange,
}: GrokEditorProps) {
  const { t } = useTranslation();
  const key = (name: string) => t(`config_management.grok.${name}`);
  const patch = (next: Partial<GrokVisualConfig>) => onChange({ ...value, ...next });
  const errors = grokConfigErrors(value);
  const changed = (...fields: Array<keyof GrokVisualConfig>) =>
    fields.some((field) => JSON.stringify(value[field]) !== JSON.stringify(baselineValue[field]));
  const errorCount = (...fields: string[]) =>
    fields.filter((field) => errors[`grok.${field}`]).length;
  const error = (name: string) =>
    errors[`grok.${name}`]
      ? t(`config_management.visual.validation.${errors[`grok.${name}`]}`)
      : undefined;
  const toggle = (
    name:
      | 'passthrough'
      | 'spoof'
      | 'convergence'
      | 'confuse'
      | 'webSearch'
      | 'xSearch'
      | 'dynamicHeaders'
  ) => (
    <div key={name} className={styles.toggle} id={`config-grok-${name}`}>
      <div>
        <strong>{key(name)}</strong>
        <ConfigHelp title={key(name)} text={key(`${name}_hint`)} />
      </div>
      <ToggleSwitch
        checked={value[name]}
        onChange={(checked) => patch({ [name]: checked })}
        disabled={disabled}
        ariaLabel={key(name)}
      />
    </div>
  );
  return {
    t,
    focusTarget,
    changed,
    errorCount,
    value,
    disabled,
    patch,
    error,
    key,
    sourceYaml,
    baselineValue,
    errors,
    toggle,
  };
}

function GrokHeaderSettings({ editor }: { editor: ReturnType<typeof useGrokEditor> }) {
  const {
    key,
    focusTarget,
    changed,
    errorCount,
    sourceYaml,
    value,
    baselineValue,
    disabled,
    errors,
    error,
    patch,
    toggle,
    t,
  } = editor;
  return (
    <SettingsDisclosure
      id="config-grok-headers"
      title={key('headers')}
      description={key('global_hint')}
      focusTarget={focusTarget}
      targetIds={[
        'config-grok-dynamicHeaders',
        'config-grok-officialBuild',
        'config-grok-requestCompression',
      ]}
      dirty={changed(
        'userAgent',
        'clientVersion',
        'clientIdentifier',
        'headers',
        'dynamicHeaders',
        'officialBuild',
        'clientMode',
        'requestCompression'
      )}
      errorCount={errorCount(
        'userAgent',
        'clientVersion',
        'clientIdentifier',
        'headers',
        'clientMode',
        'requestCompression'
      )}
    >
      <div className={styles.grid}>
        <GrokHeadersPreview
          sourceYaml={sourceYaml}
          value={value}
          baselineValue={baselineValue}
          disabled={disabled || Object.keys(errors).length > 0}
        />
        {(['userAgent', 'clientVersion', 'clientIdentifier'] as const).map((name) => (
          <Input
            key={name}
            label={key(name)}
            value={value[name]}
            placeholder={
              name === 'clientVersion'
                ? key('version_auto')
                : name === 'clientIdentifier'
                  ? 'grok-shell'
                  : key('agent_auto')
            }
            error={error(name)}
            disabled={disabled}
            onChange={(event) => patch({ [name]: event.target.value })}
          />
        ))}
      </div>
      <ConfigHelp title={key('headers')} text={key('headers_hint')} />
      <div className={styles.toggle} id="config-grok-officialBuild">
        <div>
          <strong>{key('officialBuild')}</strong>
          <ConfigHelp title={key('officialBuild')} text={key('officialBuild_hint')} />
        </div>
        <ToggleSwitch
          checked={value.officialBuild}
          onChange={(officialBuild) => patch({ officialBuild })}
          disabled={disabled}
          ariaLabel={key('officialBuild')}
        />
      </div>
      <div className={styles.grid}>
        <div className="form-group">
          <label>{key('clientMode')}</label>
          <Select
            ariaLabel={key('clientMode')}
            value={value.clientMode}
            disabled={disabled || !value.officialBuild}
            onChange={(clientMode) => patch({ clientMode })}
            options={['headless', 'interactive'].map((mode) => ({ value: mode, label: mode }))}
          />
        </div>
        <div className="form-group" id="config-grok-requestCompression">
          <label>{key('requestCompression')}</label>
          <Select
            ariaLabel={key('requestCompression')}
            value={value.requestCompression}
            disabled={disabled}
            onChange={(requestCompression) => patch({ requestCompression })}
            options={['none', 'auto'].map((mode) => ({
              value: mode,
              label: key(`compression_${mode}`),
            }))}
          />
        </div>
      </div>
      <ConfigHelp title={key('requestCompression')} text={key('compression_hint')} />

      {toggle('dynamicHeaders')}
      <div className={styles.headers}>
        <HeaderInputList
          entries={value.headers}
          onChange={(headers) => patch({ headers })}
          disabled={disabled}
          addLabel={key('add_header')}
          removeButtonTitle={t('common.delete')}
          removeButtonAriaLabel={t('common.delete')}
          keyPlaceholder={key('header_name')}
          valuePlaceholder={key('header_value')}
        />
      </div>
      {error('headers') && (
        <p role="alert" className={styles.error}>
          {error('headers')}
        </p>
      )}
    </SettingsDisclosure>
  );
}
