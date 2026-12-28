import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { FieldShell, SettingInput, ToggleRow } from '@/features/config/SettingsLayout';
import { ConfigHelp } from '@/components/ui/ConfigHelp';
import { ConfigTable, ConfigTableRow, ConfigSummary } from './ConfigTable';
import {
  webRTCModes,
  type CodexLiveMediaVisualConfig,
  type CodexLiveICEVisualEntry,
} from '@/types/codexLiveMedia';
import { makeClientId } from '@/utils/clientId';
import { codexLiveMediaErrors, effectiveWebRTCMode, isWebRTCMode } from '@/utils/codexLiveMedia';
import styles from './VisualConfigEditor.module.scss';

export function CodexLiveMediaEditor({
  value,
  onChange,
  disabled,
  mediaSettingsSupported,
  projectControl,
  webRTCModesSupported,
}: {
  mediaSettingsSupported?: boolean;
  projectControl?: boolean;
  webRTCModesSupported?: boolean;
  value: CodexLiveMediaVisualConfig;
  onChange: (value: CodexLiveMediaVisualConfig) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const text = (key: string) => t(`config_management.visual.sections.codex_media.${key}`);
  const mode = effectiveWebRTCMode(value);
  const errors = codexLiveMediaErrors(value);
  const error = (field: string) => {
    const code = errors[`codexLiveMediaRelay.${field}`];
    return code ? t(`config_management.visual.validation.${code}`) : undefined;
  };
  const patch = (changes: Partial<CodexLiveMediaVisualConfig>) => onChange({ ...value, ...changes });
  const updateServer = (index: number, changes: Partial<CodexLiveICEVisualEntry>) =>
    patch({ iceServers: value.iceServers.map((server, i) => i === index ? { ...server, ...changes } : server) });

  return (
    <div className={styles.blockStack}>
      {webRTCModesSupported ? (
        <FieldShell
          label={text('mode')}
          htmlFor="config-webrtc-mode"
          hint={text(mode === 'auto' && projectControl ? 'mode_auto_project_hint' : `mode_${mode}_hint`)}
          hintId={`${id}-mode-hint`}
        >
          <Select
            id="config-webrtc-mode"
            ariaLabel={text('mode')}
            ariaDescribedBy={`${id}-mode-hint`}
            fullWidth
            value={mode}
            options={webRTCModes.map((value) => ({ value, label: text(`mode_${value}`) }))}
            disabled={disabled}
            onChange={(next) => {
              if (isWebRTCMode(next)) patch({ mode: next });
            }}
          />
        </FieldShell>
      ) : (
        <ToggleRow
          title={text('enabled')}
          description={text(mediaSettingsSupported ? 'shared_enabled_desc' : 'enabled_desc')}
          checked={value.enabled}
          disabled={disabled}
          onChange={(enabled) => patch({ enabled })}
        />
      )}
      <div className={styles.sectionGrid}>
        <SettingInput
          label={text('max_sessions')}
          hint={text('max_sessions_hint')}
          type="number"
          inputMode="numeric"
          min={0}
          max={2147483647}
          step={1}
          value={value.maxSessions}
          disabled={disabled}
          error={error('maxSessions')}
          onChange={(event) => patch({ maxSessions: event.target.value })}
        />
        {mediaSettingsSupported && (
          <SettingInput
            id="config-max-video-kbps"
            label={text('max_video_kbps')}
            hint={text('max_video_kbps_hint')}
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            step={1}
            placeholder="0"
            value={value.maxVideoKbps}
            disabled={disabled}
            error={error('maxVideoKbps')}
            onChange={(event) => patch({ maxVideoKbps: event.target.value })}
          />
        )}
        <SettingInput
          label={text('public_ip')}
          hint={text('public_ip_hint')}
          value={value.publicIp}
          disabled={disabled}
          error={error('publicIp')}
          onChange={(event) => patch({ publicIp: event.target.value })}
        />
      </div>
      <div className={styles.sectionGrid}>
        <SettingInput
          label={text('udp_min')}
          hint={text('ports_hint')}
          type="number"
          inputMode="numeric"
          min={0}
          max={65535}
          step={1}
          value={value.udpPortMin}
          disabled={disabled}
          error={error('udpPortMin')}
          onChange={(event) => patch({ udpPortMin: event.target.value })}
        />
        <SettingInput
          label={text('udp_max')}
          hint={text('ports_hint')}
          type="number"
          inputMode="numeric"
          min={0}
          max={65535}
          step={1}
          value={value.udpPortMax}
          disabled={disabled}
          error={error('udpPortMax')}
          onChange={(event) => patch({ udpPortMax: event.target.value })}
        />
      </div>
      <ToggleRow
        title={text('disable_private')}
        description={text('disable_private_desc')}
        checked={value.disablePrivateRemoteIps}
        disabled={disabled}
        onChange={(disablePrivateRemoteIps) => patch({ disablePrivateRemoteIps })}
      />
      <ConfigHelp title={text('ice_server')} text={text('ice_hint')} />
      {value.iceServers.length > 0 && <ConfigTable numbered label={text('ice_server')} columns={[
        t('config_management.visual.common.rule_column'), text('ice_urls'), t('config_management.visual.common.actions'),
      ]}>
      {value.iceServers.map((server, index) => {
        const urlsId = `${id}-${server.id}`;
        const urlError = error(`iceServers.${server.id}.urls`);
        return (
          <ConfigTableRow key={server.id} title={`${text('ice_server')} ${index + 1}`}
            initialExpanded={!server.urls} invalid={Boolean(urlError || error(`iceServers.${server.id}.credential`))}
            labels={[t('config_management.visual.common.rule_column'), text('ice_urls')]}
            cells={[<strong>#{index + 1}</strong>, <ConfigSummary entries={[['URLs', server.urls]]} />]}
            actions={<Button type="button" variant="ghost" size="sm" disabled={disabled}
                aria-label={`${text('remove_ice')} ${index + 1}`}
                onClick={() => patch({ iceServers: value.iceServers.filter((_, i) => i !== index) })}
              >{text('remove_ice')}</Button>}
          >
            <div className="form-group">
              <label htmlFor={urlsId}>{text('ice_urls')}</label>
              <textarea id={urlsId} className="input" rows={2} value={server.urls} disabled={disabled}
                aria-invalid={Boolean(urlError)} aria-describedby={urlError ? `${urlsId}-error` : undefined}
                onChange={(event) => updateServer(index, { urls: event.target.value })} />
              {urlError && <div className="error-box" id={`${urlsId}-error`}>{urlError}</div>}
            </div>
            <div className={styles.sectionGrid}>
              <Input label={text('ice_username')} autoComplete="off" value={server.username} disabled={disabled}
                onChange={(event) => updateServer(index, { username: event.target.value })} />
              <Input label={text('ice_credential')} hint={text('secret_hint')} type="password" autoComplete="off"
                value={server.credential} disabled={disabled} error={error(`iceServers.${server.id}.credential`)}
                onChange={(event) => updateServer(index, { credential: event.target.value })} />
            </div>
          </ConfigTableRow>
        );
      })}
      </ConfigTable>}
      <Button type="button" variant="secondary" size="sm" disabled={disabled}
        onClick={() => patch({ iceServers: [...value.iceServers, { id: makeClientId(), urls: '', username: '', credential: '' }] })}
      >{text('add_ice')}</Button>
    </div>
  );
}
