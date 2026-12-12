import { expect, it } from 'vitest';
import { families } from '@/features/providers/workspace';
import en from './locales/en.json';
import ru from './locales/ru.json';
import zhCN from './locales/zh-CN.json';
import zhTW from './locales/zh-TW.json';

const locales = { en, ru, 'zh-CN': zhCN, 'zh-TW': zhTW };

// Inspect resources directly so fallbackLng cannot hide a missing translation.
it.each(Object.entries(locales))(
  '%s covers credential actions and their interpolation fields',
  (language, locale) => {
    const api = locale.api_credentials;
    expect(Object.keys(api).sort()).toEqual(Object.keys(en.api_credentials).sort());
    expect(Object.keys(api.kinds).sort()).toEqual(Object.keys(en.api_credentials.kinds).sort());

    const labels = locale.ai_providers;
    for (const family of families) {
      for (const suffix of ['item_title', 'delete_title', 'delete_confirm'] as const) {
        const key = `${family}_${suffix}` as const;
        expect(labels[key], `${language}: ai_providers.${key}`).toMatch(/\S/);
      }
    }
    for (const text of [
      locale.config_management.visual.validation_blocked_short,
      locale.auth_files.delete_title,
      locale.auth_files.delete_all_title,
      locale.oauth_excluded.delete_title,
      locale.oauth_model_alias.delete_title,
      ...Object.values(api.kinds),
    ])
      expect(text).toMatch(/\S/);

    const checkFields = (text: string, ...fields: string[]) => {
      const actual = Array.from(text.matchAll(/{{\s*(\w+)\s*}}/g), (match) => match[1]);
      expect(actual.sort(), text).toEqual(fields.sort());
    };
    checkFields(api.apply_models, 'count');
    checkFields(api.inherit_priority, 'priority');
    checkFields(api.proxy_pool_unavailable, 'pool');
    checkFields(locale.credential_desk.delete_impact, 'keep', 'files', 'api', 'extra');
    checkFields(locale.credential_desk.delete_selected, 'count', 'api');
    checkFields(locale.credential_desk.delete_matching, 'count', 'api');
    checkFields(locale.auth_files.usage_stats_refresh_success, 'count');
    checkFields(locale.auth_files.reset_credits_refresh_page_success, 'count');
  }
);
