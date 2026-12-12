import { ModelCatalogSources } from '@/components/config/ModelCatalogSources';
import { useConfigStore } from '@/stores/useConfigStore';
import { TimeContextEditor } from '@/features/proxyIp/TimeContextEditor';
import { CodexAutoCookieEditor } from '@/components/config/CodexAutoCookieEditor';
import { CodexResponseGuardEditor } from '@/components/config/CodexResponseGuardEditor';
import { CodexStateEditor } from '@/components/config/CodexStateEditor';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconExternalLink } from '@/components/ui/icons';
import { SettingsDisclosure } from '@/components/config/SettingsDisclosure';
import { ConfigHelp } from '@/components/config/ConfigHelp';
import type { VisualConfigValues } from '@/types/visualConfig';
import { CodexCustomModelsEditor } from '@/components/config/VisualConfigEditorBlocks';
import styles from '@/components/config/VisualConfigEditor.module.scss';
import { hasDirtyConfigField } from '@/features/config/settingsFields';
import { PageGroup } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function CatalogSettings({
  values,
  codexCustomModelValidationErrors,
  disabled,
  dirtyFields,
  onChange,
  navigate,
  activePageId,
  focusTarget,
  authSectionErrorCount,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const catalogSourcesSupported = useConfigStore(
    (state) => state.config?.raw?.['model-catalog-management-supported'] === true
  );

  const handleCodexCustomModelsChange = useCallback(
    (codexCustomModels: VisualConfigValues['codexCustomModels']) => onChange({ codexCustomModels }),
    [onChange]
  );
  return (
    <>
      <PageGroup active={activePageId === 'provider-codex'}>
        <CodexResponseGuardEditor
          value={values.codexResponseGuard}
          onChange={(codexResponseGuard) => onChange({ codexResponseGuard })}
          disabled={disabled}
          dirty={hasDirtyConfigField(dirtyFields, ['codexResponseGuard'])}
          focusTarget={focusTarget}
        />
        <TimeContextEditor
          value={values.codexTimeContext}
          onChange={(codexTimeContext) => onChange({ codexTimeContext })}
          disabled={disabled}
          dirty={hasDirtyConfigField(dirtyFields, ['codexTimeContext'])}
          focusTarget={focusTarget}
        />
        <CodexAutoCookieEditor
          enabled={values.codexAutoCookie}
          override={values.codexAutoCookieOverride}
          state={values.codexStateOverride}
          onChange={onChange}
          disabled={disabled}
          dirty={hasDirtyConfigField(dirtyFields, ['codexAutoCookie', 'codexAutoCookieOverride'])}
          focusTarget={focusTarget}
        />
        <CodexStateEditor
          value={values.codexStateOverride}
          onChange={(codexStateOverride) => onChange({ codexStateOverride })}
          disabled={disabled}
          dirty={hasDirtyConfigField(dirtyFields, ['codexStateOverride'])}
          focusTarget={focusTarget}
          strip={values.codexTurnStatePolicy === 'strip'}
        />
        <SettingsDisclosure
          id="config-model-catalog-fields"
          title={t('common.model_catalog_label')}
          description={t('config_management.settings_center.codex_groups.catalog_desc')}
          focusTarget={focusTarget}
          targetIds={['config-codex-alpha-search']}
        >
          {catalogSourcesSupported && activePageId === 'provider-codex' && (
            <ModelCatalogSources
              values={values}
              onChange={onChange}
              disabled={disabled}
              dirty={hasDirtyConfigField(dirtyFields, [
                'modelCatalogSource',
                'codexCatalogSource',
                'devinCatalogSource',
              ])}
            />
          )}
          <ConfigHelp
            title={t('common.model_catalog_label')}
            text={[
              t('common.model_display_name_hint'),
              t('common.model_context_length_hint'),
              t('model_thinking.hint'),
              t('model_compatibility.hint'),
              t('model_input_modalities.hint'),
            ].join('\n\n')}
          />
          <div className={styles.providerHubActions}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => navigate('/ai-providers?provider=codex&section=models')}
            >
              {t('common.model_catalog_manage')}
              <IconExternalLink size={14} />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => navigate('/auth-files/oauth-model-alias?provider=codex')}
            >
              {t('common.oauth_model_display_name_manage')}
              <IconExternalLink size={14} />
            </Button>
          </div>
          <div id="config-codex-alpha-search">
            <ConfigHelp
              title={t('ai_providers.codex_alpha_search_label')}
              text={t('ai_providers.codex_alpha_search_hint')}
            />
            <div className={styles.providerHubActions}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => navigate('/ai-providers?provider=codex&section=alpha-search')}
              >
                {t('ai_providers.codex_alpha_search_manage')}
                <IconExternalLink size={14} />
              </Button>
            </div>
          </div>
        </SettingsDisclosure>
      </PageGroup>

      <PageGroup active={activePageId === 'provider-codex'}>
        <SettingsDisclosure
          id="config-codex-custom-models"
          focusTarget={focusTarget}
          dirty={hasDirtyConfigField(dirtyFields, ['codexCustomModels'])}
          errorCount={authSectionErrorCount}
          summary={t('config_management.settings_center.rules_summary', {
            count: values.codexCustomModels.length,
          })}
          title={t('config_management.visual.codex_custom_models.title')}
          description={t('config_management.visual.codex_custom_models.description')}
        >
          <div>
            <CodexCustomModelsEditor
              value={values.codexCustomModels}
              validationErrors={codexCustomModelValidationErrors}
              disabled={disabled}
              onChange={handleCodexCustomModelsChange}
            />
          </div>
        </SettingsDisclosure>
      </PageGroup>
    </>
  );
}
