import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CONFIG_PAGE_DEFINITIONS } from '@/components/config/configCatalog';
import { useConfigStore } from '@/stores/useConfigStore';
import { SettingsSearch } from './SettingsSearch';
import { queryForSetting, searchRouting } from './searchNavigation';
import { useCachedSettingsCapabilities } from './useSettingsCapabilities';

export function ConsoleSearch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const caps = useCachedSettingsCapabilities();
  const routing = useConfigStore((s) => s.config?.raw?.routing);
  const values = useMemo(() => searchRouting(routing), [routing]);
  const pages = useMemo(
    () =>
      CONFIG_PAGE_DEFINITIONS.map((p) => ({
        ...p,
        title: t(p.titleKey),
        description: t(p.descriptionKey),
      })),
    [t]
  );
  return (
    <SettingsSearch
      pages={pages}
      capabilities={caps}
      values={values}
      onJump={(dest) => navigate('/config?' + queryForSetting(dest).toString())}
    />
  );
}
