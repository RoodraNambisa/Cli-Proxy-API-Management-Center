import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CONFIG_PAGE_DEFINITIONS,
  configPageHasDirtyFields,
  type ConfigPageId,
} from '@/components/config/configCatalog';
import type {
  CodexCustomModelValidationErrors,
  VisualConfigFieldPath,
  VisualConfigValidationErrors,
} from '@/types/visualConfig';
import { getValidationMessage } from '@/features/config/settingsFields';

export interface SettingsIssueInputs {
  validationErrors?: VisualConfigValidationErrors;
  codexCustomModelValidationErrors?: CodexCustomModelValidationErrors;
  hasPayloadValidationErrors?: boolean;
  requestBodyErrorCount?: number;
  chatGptWebSentinelErrorCount?: number;
}

export function useSettingsIssues({
  validationErrors,
  codexCustomModelValidationErrors,
  requestBodyErrorCount = 0,
  chatGptWebSentinelErrorCount = 0,
  hasPayloadValidationErrors = false,
}: SettingsIssueInputs) {
  const { t } = useTranslation();

  const maxRetryCredentialsError = getValidationMessage(t, validationErrors?.maxRetryCredentials);

  const { groups, pages } = useMemo(() => {
    // Validation and dirty markers share the catalog's field ownership.
    // Only actual errors count; validators also declare valid keys as undefined.
    const errors = Object.entries(validationErrors ?? {}).filter(([, error]) => !!error);
    const groups = new Map<string, number>();
    const pages = Object.fromEntries(CONFIG_PAGE_DEFINITIONS.map((page) => [page.id, 0])) as Record<
      ConfigPageId,
      number
    >;
    for (const [field] of errors) {
      const root = field.split('.', 1)[0];
      groups.set(root, (groups.get(root) ?? 0) + 1);
      const page = CONFIG_PAGE_DEFINITIONS.find((item) => configPageHasDirtyFields(item, [field]));
      if (page) pages[page.id]++;
    }
    return { groups, pages };
  }, [validationErrors]);

  const countErrors = useCallback(
    (fields: VisualConfigFieldPath[]) =>
      fields.reduce((total, field) => total + (validationErrors?.[field] ? 1 : 0), 0),
    [validationErrors]
  );

  const authSectionErrorCount = useMemo(
    () =>
      Object.values(codexCustomModelValidationErrors ?? {}).reduce(
        (total, entry) => total + (entry.id ? 1 : 0) + (entry.groups ? 1 : 0),
        0
      ),
    [codexCustomModelValidationErrors]
  );

  const pageErrorCounts = useMemo<Record<ConfigPageId, number>>(
    () => ({
      ...pages,
      'global-request': pages['global-request'] + requestBodyErrorCount,
      'provider-codex': pages['provider-codex'] + authSectionErrorCount,
      'provider-chatgpt-web': pages['provider-chatgpt-web'] + chatGptWebSentinelErrorCount,
      'advanced-payload': pages['advanced-payload'] + Number(hasPayloadValidationErrors),
    }),
    [
      pages,
      requestBodyErrorCount,
      authSectionErrorCount,
      chatGptWebSentinelErrorCount,
      hasPayloadValidationErrors,
    ]
  );
  return {
    maxRetryCredentialsError,
    fixedErrorCooldownsErrorCount: groups.get('fixedErrorCooldowns') ?? 0,
    nonRetryableErrorsErrorCount: groups.get('nonRetryableErrors') ?? 0,
    errorResponseRewritesErrorCount: groups.get('errorResponseRewrites') ?? 0,
    oauthRequestScopedErrorsErrorCount: groups.get('oauthRequestScopedErrors') ?? 0,
    authModelExclusionsErrorCount: groups.get('authModelExclusions') ?? 0,
    routingPriorityOverridesErrorCount: groups.get('routingPriorityOverrides') ?? 0,
    routingAdmissionErrorCount: groups.get('routingAdmission') ?? 0,
    countErrors,
    authSectionErrorCount,
    liveMediaErrorCount: groups.get('codexLiveMediaRelay') ?? 0,
    pageErrorCounts,
  };
}
