import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CodexSection, useProviderStats } from '@/components/providers';
import { SecondaryScreenShell } from '@/components/common/SecondaryScreenShell';
import { Button } from '@/components/ui/Button';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { refreshXaiList } from '@/features/providers/providerLists';
import { providerSessionKey, useProviderLists } from '@/features/providers/useProviderLists';
import { useAuthStore } from '@/stores';
import { indexUsageDetailsByAuthIndex, indexUsageDetailsBySource } from '@/utils/usageIndex';
import { AiProvidersCodexEditPage } from './AiProvidersCodexEditPage';

export function AiProvidersXaiPage() {
  const identity = useAuthStore(providerSessionKey);
  return <XaiKeys key={identity} identity={identity} />;
}

export function AiProvidersXaiEditPage() {
  const key = useAuthStore(providerSessionKey);
  return <AiProvidersCodexEditPage key={key} provider="xai" />;
}

function XaiKeys({ identity }: { identity: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const active = usePageTransitionLayer()?.isCurrentLayer ?? true;
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const enabled = active && connected;
  const {
    groups,
    loading,
    error,
    staleLists,
    isSwitching,
    refresh,
    confirmDelete,
    setConfigEnabled,
  } = useProviderLists(identity, enabled, t, refreshXaiList);
  const configs = groups.xai;
  const stale = staleLists.has('xai');
  const { keyStats, usageDetails, loadKeyStats, refreshKeyStats } = useProviderStats({
    enabled,
  });
  const bySource = useMemo(() => indexUsageDetailsBySource(usageDetails), [usageDetails]);
  const byIndex = useMemo(() => indexUsageDetailsByAuthIndex(usageDetails), [usageDetails]);
  useEffect(() => {
    if (enabled) void loadKeyStats().catch(() => {});
  }, [enabled, loadKeyStats]);
  const edit = (path: string, credentialId?: string) =>
    navigate(path, { state: { fromAiProviders: true, credentialId } });
  return (
    <SecondaryScreenShell
      title={t('ai_providers.xai_title')}
      onBack={() => navigate('/ai-providers')}
      backLabel={t('common.back')}
      rightAction={
        <Button
          variant="secondary"
          disabled={loading || isSwitching || !enabled}
          onClick={() => {
            void refresh();
            void refreshKeyStats().catch(() => {});
          }}
        >
          {t('common.refresh')}
        </Button>
      }
    >
      {(error || stale) && (
        <div role="alert" className="error-box">
          {error || t('provider_workspace.updated_refresh_failed')}
        </div>
      )}
      <CodexSection
        provider="xai"
        configs={configs}
        keyStats={keyStats}
        usageDetailsBySource={bySource}
        usageDetailsByAuthIndex={byIndex}
        loading={loading}
        disableControls={!enabled || stale}
        isSwitching={isSwitching}
        onAdd={() => edit('/ai-providers/xai/new')}
        onEdit={(index) => edit(`/ai-providers/xai/${index}`, configs[index]?.credentialId)}
        onToggle={(index, value) => void setConfigEnabled('xai', index, value)}
        onDelete={(index) => void confirmDelete('xai', index)}
      />
    </SecondaryScreenShell>
  );
}
