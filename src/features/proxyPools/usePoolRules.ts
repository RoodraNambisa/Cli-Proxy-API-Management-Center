import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeRule,
  normalizeRuleTargets,
  ruleTargetsAreValid,
  toRuleDraft,
  type ProxyRuleDraft,
} from '@/components/proxyPools/proxyRuleDraft';
import { useChannelProviders } from '@/hooks/useChannelProviders';
import { proxyPoolsApi } from '@/services/api';
import type { ProxyRule, ProxyRulesConfig } from '@/types';
import { getErrorMessage, type PoolFeedback } from './usePoolSession';

function validationIssue(normalized: ProxyRule[], rulesSchemaVersion: number) {
  const names = new Set<string>();
  for (const rule of normalized) {
    const hasTargets =
      rulesSchemaVersion >= 2
        ? Array.isArray(rule.targets) && rule.targets.length > 0
        : Boolean(rule.pool);
    if (!rule.name || !hasTargets) {
      return 'proxy_pools.validation_rule_required';
    }
    if (rulesSchemaVersion >= 2 && !ruleTargetsAreValid(rule.targets ?? [])) {
      return 'proxy_pools.validation_rule_targets';
    }
    const key = rule.name.toLowerCase();
    if (names.has(key)) {
      return 'proxy_pools.validation_rule_duplicate';
    }
    names.add(key);
  }

  return null;
}

export function usePoolRules(
  isCurrentConnection: () => boolean,
  { t, showNotification }: PoolFeedback
) {
  const { runtime } = useChannelProviders();
  const providerOptions = useMemo(() => runtime.map((provider) => provider.value), [runtime]);
  const [rules, setRules] = useState<ProxyRuleDraft[]>([]);
  const [baseline, setBaseline] = useState('[]');
  const [rulesSchemaVersion, setRulesSchemaVersion] = useState(1);
  const [rulesEditable, setRulesEditable] = useState(true);
  const [savingRules, setSavingRules] = useState(false);
  const normalized = useMemo(
    () => rules.map((rule) => normalizeRule(rule, rulesSchemaVersion)),
    [rules, rulesSchemaVersion]
  );
  const serialized = useMemo(() => JSON.stringify(normalized), [normalized]);
  const rulesDirty = serialized !== baseline;

  // A pool deletion confirmation may be held by the notification store for later.
  const dirty = useRef(false);
  useLayoutEffect(() => {
    dirty.current = rulesDirty;
  }, [rulesDirty]);
  const hasRuleDraft = useCallback(() => dirty.current, []);

  const replaceRules = useCallback((config: ProxyRulesConfig, preserveDraft: boolean) => {
    if (preserveDraft && dirty.current) return;
    const version = config.legacyTargetsUnsupported ? 2 : config.schemaVersion;
    const drafts = config.rules.map(toRuleDraft);
    setRules(drafts);
    setBaseline(JSON.stringify(drafts.map((rule) => normalizeRule(rule, version))));
    setRulesSchemaVersion(version);
    setRulesEditable(!config.legacyTargetsUnsupported);
  }, []);

  const saveRules = async () => {
    if (!isCurrentConnection() || !rulesEditable || savingRules || !rulesDirty) return;
    const issue = validationIssue(normalized, rulesSchemaVersion);
    if (issue) {
      showNotification(t(issue), 'error');
      return;
    }
    setSavingRules(true);
    try {
      await proxyPoolsApi.saveRules(normalized, rulesSchemaVersion);
      if (!isCurrentConnection()) return;
      // Preserve clientId so normalization cannot remount the focused row.
      setRules((current) =>
        current === rules
          ? rules.map((rule, index) => {
              const saved = normalized[index];
              return {
                ...rule,
                name: saved.name,
                providers: saved.providers,
                priorities: saved.priorities,
                targets: normalizeRuleTargets(saved),
              };
            })
          : current
      );
      setBaseline(serialized);
      showNotification(t('proxy_pools.rules_saved'), 'success');
    } catch (saveError) {
      if (!isCurrentConnection()) return;
      showNotification(
        `${t('proxy_pools.rules_save_failed')}: ${getErrorMessage(saveError)}`,
        'error'
      );
    } finally {
      setSavingRules(false);
    }
  };

  return {
    replaceRules,
    hasRuleDraft,
    form: {
      rules,
      setRules,
      rulesSchemaVersion,
      rulesEditable,
      providerOptions,
      rulesDirty,
      savingRules,
      saveRules,
    },
  };
}
