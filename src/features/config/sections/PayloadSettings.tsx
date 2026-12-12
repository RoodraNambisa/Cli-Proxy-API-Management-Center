import { PayloadReplaceEditor } from '@/components/config/PayloadReplaceEditor';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCode } from '@/components/ui/icons';
import { ConfigSection } from '@/components/config/ConfigSection';
import type { PayloadFilterRule, PayloadRule } from '@/types/visualConfig';
import {
  PayloadFilterRulesEditor,
  PayloadRulesEditor,
} from '@/components/config/VisualConfigEditorBlocks';
import { SectionStack, SectionSubsection } from '@/features/config/SettingsLayout';
import { type SettingsSectionProps } from '@/features/config/settingsTypes';

export function PayloadSettings({
  values,
  disabled,
  onChange,
  activePageId,
  showReplacements,
}: SettingsSectionProps) {
  const { t } = useTranslation();

  const handlePayloadDefaultRulesChange = useCallback(
    (payloadDefaultRules: PayloadRule[]) => onChange({ payloadDefaultRules }),
    [onChange]
  );

  const handlePayloadDefaultRawRulesChange = useCallback(
    (payloadDefaultRawRules: PayloadRule[]) => onChange({ payloadDefaultRawRules }),
    [onChange]
  );

  const handlePayloadOverrideRulesChange = useCallback(
    (payloadOverrideRules: PayloadRule[]) => onChange({ payloadOverrideRules }),
    [onChange]
  );

  const handlePayloadOverrideRawRulesChange = useCallback(
    (payloadOverrideRawRules: PayloadRule[]) => onChange({ payloadOverrideRawRules }),
    [onChange]
  );

  const handlePayloadFilterRulesChange = useCallback(
    (payloadFilterRules: PayloadFilterRule[]) => onChange({ payloadFilterRules }),
    [onChange]
  );
  return (
    <>
      <ConfigSection
        id="config-payload-rules"
        hidden={activePageId !== 'advanced-payload'}
        icon={<IconCode size={16} />}
        title={t('config_management.visual.sections.payload.title')}
        description={t('config_management.visual.sections.payload.description')}
      >
        <SectionStack>
          <SectionSubsection
            title={t('config_management.visual.sections.payload.default_rules')}
            description={t('config_management.visual.sections.payload.default_rules_desc')}
          >
            <PayloadRulesEditor
              value={values.payloadDefaultRules}
              disabled={disabled}
              onChange={handlePayloadDefaultRulesChange}
            />
          </SectionSubsection>

          <SectionSubsection
            title={t('config_management.visual.sections.payload.default_raw_rules')}
            description={t('config_management.visual.sections.payload.default_raw_rules_desc')}
          >
            <PayloadRulesEditor
              value={values.payloadDefaultRawRules}
              disabled={disabled}
              rawJsonValues
              onChange={handlePayloadDefaultRawRulesChange}
            />
          </SectionSubsection>

          <SectionSubsection
            title={t('config_management.visual.sections.payload.override_rules')}
            description={t('config_management.visual.sections.payload.override_rules_desc')}
          >
            <PayloadRulesEditor
              value={values.payloadOverrideRules}
              disabled={disabled}
              protocolFirst
              onChange={handlePayloadOverrideRulesChange}
            />
          </SectionSubsection>

          <SectionSubsection
            title={t('config_management.visual.sections.payload.override_raw_rules')}
            description={t('config_management.visual.sections.payload.override_raw_rules_desc')}
          >
            <PayloadRulesEditor
              value={values.payloadOverrideRawRules}
              disabled={disabled}
              protocolFirst
              rawJsonValues
              onChange={handlePayloadOverrideRawRulesChange}
            />
          </SectionSubsection>

          {showReplacements && (
            <div id="config-payload-replace">
              <SectionSubsection
                title={t('payload_replace.title')}
                description={t('payload_replace.description')}
              >
                <PayloadReplaceEditor
                  value={values.payloadReplaceRules}
                  disabled={disabled}
                  onChange={(payloadReplaceRules) => onChange({ payloadReplaceRules })}
                />
              </SectionSubsection>
            </div>
          )}

          <SectionSubsection
            title={t('config_management.visual.sections.payload.filter_rules')}
            description={t('config_management.visual.sections.payload.filter_rules_desc')}
          >
            <PayloadFilterRulesEditor
              value={values.payloadFilterRules}
              disabled={disabled}
              onChange={handlePayloadFilterRulesChange}
            />
          </SectionSubsection>
        </SectionStack>
      </ConfigSection>
    </>
  );
}
