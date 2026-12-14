import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Select, type SelectOption } from '@/components/ui/Select';
import { modelCapturePath, useLogLinksEnabled } from '@/features/usageDetails/logLinks';
import { useAuthStore } from '@/stores/useAuthStore';
import { useModelsStore } from '@/stores/useModelsStore';
import { useAwaitingModels } from './overview';
import styles from './ModelCaptureMenu.module.scss';

export function ModelCaptureMenu() {
  const enabled = useLogLinksEnabled();
  const starting = useAwaitingModels();
  const apiBase = useAuthStore((state) => state.apiBase);
  // Use only the directory already loaded for this server. Never query a provider here.
  const models = useModelsStore((state) =>
    state.cache?.apiBase === apiBase ? state.cache.data : undefined
  );
  const options = useMemo(
    () =>
      enabled && !starting && models
        ? models.flatMap(({ name }) => {
            const path = modelCapturePath(name);
            return path ? [{ label: name, value: path }] : [];
          })
        : [],
    [enabled, starting, models]
  );
  return options.length ? <CapturePicker options={options} /> : null;
}

function CapturePicker({ options }: { options: SelectOption[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const label = t('request_log_links.by_model');
  return (
    <div className={styles.picker}>
      <Select
        ariaLabel={label}
        placeholder={label}
        value=""
        options={options}
        onChange={(path) => navigate(path)}
      />
    </div>
  );
}
