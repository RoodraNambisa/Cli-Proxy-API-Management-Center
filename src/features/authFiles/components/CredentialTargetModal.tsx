import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import type { AuthFileItem } from '@/types';
import { credentialLabel } from '@/domain/credentials/labels';
import { useCredentialTarget } from '../hooks/useCredentialTarget';
export function CredentialTargetModal({
  file,
  changedTarget = false,
  onClose,
  onSaved,
}: {
  file: AuthFileItem;
  changedTarget?: boolean;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const {
    index,
    alias,
    setAlias,
    keyIndex,
    setKeyIndex,
    options,
    supported,
    loaded,
    valid,
    busy,
    error,
    editable,
    canSave,
    canCopy,
    copy,
    saveAlias,
    policy,
  } = useCredentialTarget(file, changedTarget, onSaved);
  return (
    <Modal
      open
      title={t('credential_target.title')}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button disabled={!canCopy} onClick={() => void copy()}>
            {t('credential_target.copy')}
          </Button>
        </>
      }
    >
      <p style={{ overflowWrap: 'anywhere' }} title={file.name}>
        {credentialLabel(file, file.provider || file.type || t('credential_target.title'), index)}
      </p>
      <Input
        label={t('credential_target.alias')}
        value={alias}
        onChange={(event) => setAlias(event.target.value)}
        disabled={!editable}
        maxLength={64}
        placeholder="test"
        hint={t('credential_target.alias_hint')}
        error={!valid ? t('credential_target.invalid') : undefined}
      />
      <Button size="sm" variant="secondary" disabled={!canSave} onClick={() => void saveAlias()}>
        {t('common.save')}
      </Button>
      <div className="form-group" style={{ marginTop: 20 }}>
        <label>{t('credential_target.key')}</label>
        <Select
          ariaLabel={t('credential_target.key')}
          value={keyIndex}
          onChange={setKeyIndex}
          disabled={!supported || busy || !options.length}
          options={options}
        />
      </div>
      <p className="hint">{t('credential_target.enabled_keys_hint')}</p>
      <p className="hint">{t('credential_target.once')}</p>
      {index && (
        <details className="hint">
          <summary>{t('credential_target.id')}</summary>
          <Input
            aria-label={t('credential_target.id')}
            value={index}
            readOnly
            hint={t('credential_target.id_hint')}
          />
        </details>
      )}
      {policy && (
        <div className="hint">
          <div>
            {t(
              policy.limits
                ? 'credential_target.limit_obey_summary'
                : 'credential_target.limit_bypass_summary'
            )}
          </div>
          <div>
            {t(
              policy.state
                ? 'credential_target.state_obey_summary'
                : 'credential_target.state_bypass_summary'
            )}
          </div>
          <div>{t(policy.guard ? 'response_guard.test_enforced' : 'response_guard.test_off')}</div>
          <div>
            {t(
              policy.model
                ? 'credential_target.model_apply_summary'
                : 'credential_target.model_raw_summary'
            )}
          </div>
        </div>
      )}
      {loaded && !changedTarget && !supported && (
        <div className="hint">{t('credential_target.unsupported')}</div>
      )}
      {loaded && supported && !options.length && (
        <div className="hint">{t('credential_target.no_enabled_keys')}</div>
      )}
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
