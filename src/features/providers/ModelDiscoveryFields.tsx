import { useId } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import type { ModelInfo } from '@/utils/models';
import type { DiscoveryProvider } from './modelDiscovery';
import type { ModelDiscovery } from './useModelDiscovery';
import styles from '@/styles/views/AiProvidersPage.module.scss';

type FieldProps = {
  provider: DiscoveryProvider | 'xai';
  discovery: ModelDiscovery;
  disabled: boolean;
  t: TFunction;
};

function renderModelChoices({ provider, discovery, disabled, t }: FieldProps) {
  const { models, filtered, selected, error, fetching, toggle } = discovery;
  return (
    <>
      {error && (
        <div role="alert" className="error-box">
          {t(`ai_providers.${provider}_models_fetch_error`)} · {error}
        </div>
      )}
      {error ? null : fetching ? (
        <div className={styles.sectionHint}>
          {t(`ai_providers.${provider}_models_fetch_loading`)}
        </div>
      ) : models.length === 0 ? (
        <div className={styles.sectionHint}>{t(`ai_providers.${provider}_models_fetch_empty`)}</div>
      ) : filtered.length === 0 ? (
        <div className={styles.sectionHint}>
          {t(`ai_providers.${provider}_models_search_empty`)}
        </div>
      ) : (
        <div className={styles.modelDiscoveryList}>
          {filtered.map((model) => {
            const checked = selected.has(model.name);
            return (
              <SelectionCheckbox
                key={model.name}
                checked={checked}
                onChange={() => toggle(model.name)}
                disabled={disabled || fetching}
                ariaLabel={model.name}
                className={`${styles.modelDiscoveryRow} ${
                  checked ? styles.modelDiscoveryRowSelected : ''
                }`}
                labelClassName={styles.modelDiscoverySelectionLabel}
                label={
                  <div className={styles.modelDiscoveryMeta}>
                    <div className={styles.modelDiscoveryName}>
                      {model.name}
                      {model.alias && (
                        <span className={styles.modelDiscoveryAlias}>{model.alias}</span>
                      )}
                    </div>
                    {model.description && (
                      <div className={styles.modelDiscoveryDesc}>{model.description}</div>
                    )}
                  </div>
                }
              />
            );
          })}
        </div>
      )}
    </>
  );
}

export function ModelDiscoveryFields(props: FieldProps) {
  const { provider, discovery, disabled, t } = props;
  const { selected, models, filtered, fetching } = discovery;
  const endpointId = useId();
  return (
    <div className={styles.openaiModelsContent}>
      <div className={styles.sectionHint}>{t(`ai_providers.${provider}_models_fetch_hint`)}</div>
      <div className={styles.openaiModelsEndpointSection}>
        <label htmlFor={endpointId} className={styles.openaiModelsEndpointLabel}>
          {t(`ai_providers.${provider}_models_fetch_url_label`)}
        </label>
        <div className={styles.openaiModelsEndpointControls}>
          <input
            id={endpointId}
            className={`input ${styles.openaiModelsEndpointInput}`}
            readOnly
            value={discovery.endpoint}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={discovery.refresh}
            loading={fetching}
            disabled={disabled || !discovery.endpoint}
          >
            {t(`ai_providers.${provider}_models_fetch_refresh`)}
          </Button>
        </div>
      </div>
      <Input
        label={t(`ai_providers.${provider}_models_search_label`)}
        placeholder={t(`ai_providers.${provider}_models_search_placeholder`)}
        value={discovery.search}
        onChange={(e) => discovery.setSearch(e.target.value)}
        disabled={disabled || fetching}
      />
      {models.length > 0 && (
        <div className={styles.modelDiscoveryToolbar}>
          <div className={styles.modelDiscoveryToolbarActions}>
            <Button
              variant="secondary"
              size="sm"
              onClick={discovery.selectVisible}
              disabled={
                disabled || fetching || filtered.length === 0 || discovery.allVisibleSelected
              }
            >
              {t('ai_providers.model_discovery_select_visible')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={discovery.clear}
              disabled={disabled || fetching || selected.size === 0}
            >
              {t('ai_providers.model_discovery_clear_selection')}
            </Button>
          </div>
          <div className={styles.modelDiscoverySelectionSummary}>
            {t('ai_providers.model_discovery_selected_count', {
              count: selected.size,
            })}
          </div>
        </div>
      )}

      {renderModelChoices(props)}
    </div>
  );
}

type DialogProps = FieldProps & {
  open: boolean;
  onClose: () => void;
  onApply: (models: ModelInfo[]) => void;
};
export function ModelDiscoveryDialog(props: DialogProps) {
  const { open, onClose: close, provider, discovery, disabled, t, onApply } = props;
  const { fetching, selected, models } = discovery;
  const apply = () => {
    onApply(models.filter((model) => selected.has(model.name)));
    close();
  };
  return (
    <Modal
      open={open}
      title={t(`ai_providers.${provider}_models_fetch_title`)}
      onClose={close}
      width={720}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={apply} disabled={disabled || fetching || selected.size === 0}>
            {t(`ai_providers.${provider}_models_fetch_apply`)}
          </Button>
        </>
      }
    >
      <ModelDiscoveryFields {...props} />
    </Modal>
  );
}
