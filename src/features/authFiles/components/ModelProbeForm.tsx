import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { GROK_UPSTREAM_MODES } from '@/utils/grokUpstream';
import type { ModelProbe } from './useModelProbe';
import styles from './AuthFileModelProbe.module.scss';

type FormProps = ModelProbe['form'];

function CodexProbeOptions({
  options,
  features,
  effectiveCookieMode,
  busy,
  change,
  validation,
}: FormProps) {
  const { t } = useTranslation();
  const { cookieSupported, autoCookieEnabled, guardSupported } = features;
  const { stateMode, guardMode, customState } = options;
  const { invalidState } = validation;

  return (
    <>
      <div className={styles.hint}>{t('model_probe.codex_conversion')}</div>
      <div className={styles.options}>
        <div>
          <label>{t('response_guard.probe_mode')}</label>
          <Select
            ariaLabel={t('response_guard.probe_mode')}
            value={guardMode}
            disabled={busy || !guardSupported}
            options={(['off', 'observe', 'enforce'] as const).map((value) => ({
              value,
              label: t(`response_guard.mode_${value}`),
            }))}
            onChange={(value) => change({ guardMode: value as typeof guardMode })}
          />
          <div className="hint">{t('response_guard.test_hint')}</div>
          <label>{t('model_probe.state_mode')}</label>
          <Select
            ariaLabel={t('model_probe.state_mode')}
            value={stateMode}
            disabled={busy}
            onChange={(value) =>
              change({
                stateMode: value as typeof stateMode,
                ...(!['auto', 'none'].includes(value) ? { cookieMode: 'configured' } : {}),
              })
            }
            options={(['auto', 'configured', 'managed', 'acquired', 'custom', 'none'] as const).map(
              (value) => ({
                value,
                label: t(`model_probe.state_modes.${value}`),
              })
            )}
          />
        </div>
      </div>
      <div className={styles.options}>
        <div>
          <label>{t('model_probe.cookie_mode')}</label>
          <Select
            ariaLabel={t('model_probe.cookie_mode')}
            value={effectiveCookieMode}
            disabled={busy || !cookieSupported}
            options={(['configured', 'none', 'managed', 'candidate'] as const)
              .filter((value) => !autoCookieEnabled || value === 'configured' || value === 'none')
              .map((value) => ({ value, label: t(`model_probe.cookie_modes.${value}`) }))}
            onChange={(value) =>
              change({
                cookieMode: value as typeof options.cookieMode,
                ...(value === 'managed' || value === 'candidate' ? { stateMode: 'none' } : {}),
              })
            }
          />
        </div>
      </div>
      <div className={styles.hint}>
        {t(
          autoCookieEnabled
            ? 'codex_auto_cookie.probe_hint'
            : cookieSupported
              ? 'model_probe.cookie_hint'
              : 'codex_state.cookie_upgrade'
        )}
      </div>
      <div className={styles.hint}>{t('model_probe.state_hint')}</div>
      <div className={styles.hint}>{t('model_probe.state_acquire_hint')}</div>
      {stateMode === 'custom' && (
        <label className={styles.custom}>
          {t('model_probe.custom_state')}
          <textarea
            className={`input ${styles.jsonInput}`}
            rows={3}
            autoComplete="off"
            spellCheck={false}
            value={customState}
            disabled={busy}
            aria-invalid={invalidState}
            onChange={(event) => change({ customState: event.target.value })}
          />
          {invalidState && (
            <span role="alert" className={styles.failed}>
              {t('model_probe.invalid_state')}
            </span>
          )}
        </label>
      )}
    </>
  );
}

function ProbeRequestFields({ options, busy, validation, change }: FormProps) {
  const { t } = useTranslation();
  const { prompt, maxTokens, reasoningEffort, requestBody } = options;
  const { invalidLimit, invalidPrompt, invalidJSON } = validation;
  return (
    <>
      <div className={styles.requestEditor}>
        <label>
          <span>{t('model_probe.prompt')}</span>
          <textarea
            className="input"
            rows={3}
            value={prompt}
            disabled={busy}
            placeholder={t('model_probe.prompt_placeholder')}
            aria-invalid={invalidPrompt}
            onChange={(event) => change({ prompt: event.target.value })}
          />
        </label>
        <label>
          <span>{t('model_probe.output_limit')}</span>
          <input
            className="input"
            type="number"
            min={1}
            max={32768}
            step={1}
            placeholder="1024"
            value={maxTokens}
            disabled={busy}
            aria-invalid={invalidLimit}
            onChange={(event) => change({ maxTokens: event.target.value })}
          />
        </label>
      </div>
      <div className={styles.options}>
        <div>
          <label>{t('model_probe.reasoning_effort')}</label>
          <Select
            ariaLabel={t('model_probe.reasoning_effort')}
            value={reasoningEffort}
            disabled={busy}
            onChange={(value) => change({ reasoningEffort: value })}
            options={[
              { value: '', label: t('model_probe.reasoning_default') },
              ...['none', 'auto', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(
                (value) => ({ value, label: value })
              ),
            ]}
          />
        </div>
      </div>
      <div className={styles.hint}>{t('model_probe.reasoning_hint')}</div>
      {(invalidPrompt || invalidLimit) && (
        <div role="alert" className={styles.failed}>
          {t(invalidPrompt ? 'model_probe.prompt_too_large' : 'model_probe.invalid_limit')}
        </div>
      )}
      <details className={styles.advancedRequest}>
        <summary>{t('model_probe.temporary_json')}</summary>
        <div className={styles.hint}>{t('model_probe.temporary_json_hint')}</div>
        <textarea
          className={`input ${styles.jsonInput}`}
          rows={5}
          aria-label={t('model_probe.temporary_json')}
          placeholder={'{ "temperature": 0 }'}
          value={requestBody}
          disabled={busy}
          aria-invalid={invalidJSON}
          onChange={(event) => change({ requestBody: event.target.value })}
        />
        {invalidJSON && (
          <div role="alert" className={styles.failed}>
            {t('model_probe.invalid_json')}
          </div>
        )}
      </details>
    </>
  );
}

export function ModelProbeForm(props: FormProps) {
  const { t } = useTranslation();
  const { provider, options, busy, validation, change } = props;
  const { protocol, upstream, stream, customURL } = options;
  const { invalidURL } = validation;
  return (
    <>
      <div className={styles.hint}>{t('model_probe.hint')}</div>
      <div className={styles.options}>
        <div>
          <label>{t('model_probe.protocol')}</label>
          <Select
            ariaLabel={t('model_probe.protocol')}
            value={protocol}
            disabled={busy}
            onChange={(value) => change({ protocol: value })}
            options={[
              'responses',
              'chat',
              ...(provider === 'xai' ? ['chat-direct', 'chat-responses'] : []),
            ].map((value) => ({ value, label: t(`model_probe.protocols.${value}`) }))}
          />
        </div>
        {provider === 'xai' && (
          <div>
            <label>{t('model_probe.upstream')}</label>
            <Select
              ariaLabel={t('model_probe.upstream')}
              value={upstream}
              disabled={busy}
              onChange={(value) => change({ upstream: value })}
              options={[
                { value: 'configured', label: t('model_probe.configured') },
                ...GROK_UPSTREAM_MODES.map((value) => ({
                  value,
                  label: t(`grok_upstream.modes.${value}`),
                })),
                { value: 'custom', label: t('grok_upstream.modes.custom') },
              ]}
            />
          </div>
        )}
        <div>
          <label>{t('model_probe.stream')}</label>
          <ToggleSwitch
            checked={stream}
            disabled={busy}
            onChange={(value) => change({ stream: value })}
            ariaLabel={t('model_probe.stream')}
            label={stream ? 'SSE' : t('model_probe.non_stream')}
          />
        </div>
      </div>

      {provider === 'codex' && <CodexProbeOptions {...props} />}
      {provider === 'xai' && upstream === 'custom' && (
        <label className={styles.custom}>
          {t('model_probe.custom_url')}
          <input
            className="input"
            value={customURL}
            disabled={busy}
            placeholder="https://relay.example/v1"
            onChange={(event) => change({ customURL: event.target.value })}
          />
          {invalidURL && (
            <span role="alert" className={styles.failed}>
              {t('model_probe.invalid_url')}
            </span>
          )}
        </label>
      )}

      <ProbeRequestFields {...props} />
    </>
  );
}
