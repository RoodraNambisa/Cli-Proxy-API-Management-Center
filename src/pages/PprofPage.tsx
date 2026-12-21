import { useRef, useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { defaultSecondsForProfile, usePprofCapture } from '@/features/system/usePprofCapture';
import styles from './PprofPage.module.scss';

function ProfileGraphic({ blob, title }: { blob: Blob; title: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (!img) return;
    const url = window.URL.createObjectURL(blob);
    img.src = url;
    return () => window.URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={ref} alt={title} />;
}

export function PprofPage() {
  const {
    t,
    loadConfig,
    loadingConfig,
    connectionStatus,
    configError,
    runtimeConfig,
    maxSeconds,
    capabilityPills,
    profile,
    profileOptions,
    handleProfileChange,
    profiles,
    format,
    formatOptions,
    handleFormatChange,
    allowedFormats,
    seconds,
    setSeconds,
    handleCollect,
    collecting,
    disabled,
    preview,
    handleDownloadPreview,
  } = usePprofCapture();

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t('pprof.title')}</h1>
          <p className={styles.pageDescription}>{t('pprof.description')}</p>
        </div>
        <Button variant="secondary" onClick={loadConfig} loading={loadingConfig}>
          {t('common.refresh')}
        </Button>
      </div>

      {connectionStatus !== 'connected' ? (
        <div className="error-box">{t('notification.connection_required')}</div>
      ) : null}
      {configError ? <div className="error-box">{configError}</div> : null}
      {runtimeConfig && !runtimeConfig.enable ? (
        <div className={styles.warningBox}>{t('pprof.disabled_notice')}</div>
      ) : null}

      <div className={styles.content}>
        <Card title={t('pprof.runtime_title')}>
          <div className={styles.runtimeGrid}>
            <div className={styles.runtimeItem}>
              <span className={styles.runtimeLabel}>{t('pprof.enable')}</span>
              <span
                className={`${styles.statusPill} ${
                  runtimeConfig?.enable ? styles.statusPillOn : styles.statusPillOff
                }`}
              >
                {runtimeConfig
                  ? runtimeConfig.enable
                    ? t('common.enabled')
                    : t('common.disabled')
                  : t('common.not_set')}
              </span>
            </div>
            <div className={styles.runtimeItem}>
              <span className={styles.runtimeLabel}>{t('pprof.addr')}</span>
              <span className={styles.runtimeValue}>
                {runtimeConfig?.addr || t('common.not_set')}
              </span>
            </div>
            <div className={styles.runtimeItem}>
              <span className={styles.runtimeLabel}>{t('pprof.max_seconds')}</span>
              <span className={styles.runtimeValue}>{maxSeconds}</span>
            </div>
            <div className={styles.runtimeItem}>
              <span className={styles.runtimeLabel}>{t('pprof.capabilities')}</span>
              <span className={styles.capabilityList}>
                {capabilityPills.map((pill) => (
                  <span
                    key={pill.label}
                    className={`${styles.capabilityPill} ${
                      pill.enabled ? '' : styles.capabilityPillOff
                    }`}
                  >
                    {pill.label}:{' '}
                    {pill.enabled === undefined
                      ? t('common.not_set')
                      : pill.enabled
                        ? t('common.yes')
                        : t('common.no')}
                  </span>
                ))}
              </span>
            </div>
          </div>
        </Card>

        <Card title={t('pprof.capture_title')}>
          <div className={styles.captureGrid}>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>{t('pprof.profile')}</span>
              <Select
                value={profile}
                options={profileOptions}
                onChange={handleProfileChange}
                disabled={loadingConfig || profiles.length === 0}
                ariaLabel={t('pprof.profile')}
              />
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>{t('pprof.format')}</span>
              <Select
                value={format}
                options={formatOptions}
                onChange={handleFormatChange}
                disabled={loadingConfig || allowedFormats.length === 0}
                ariaLabel={t('pprof.format')}
              />
            </div>
            <Input
              label={t('pprof.seconds')}
              type="number"
              min={1}
              max={maxSeconds}
              placeholder={defaultSecondsForProfile(profile)}
              value={seconds}
              onChange={(event) => setSeconds(event.target.value)}
              disabled={loadingConfig}
              hint={t('pprof.seconds_hint', { max: maxSeconds })}
            />
            <div className={styles.captureAction}>
              <Button
                onClick={handleCollect}
                loading={collecting}
                disabled={disabled || loadingConfig}
              >
                {t('pprof.collect')}
              </Button>
            </div>
          </div>
          <p className={styles.captureHint}>{t('pprof.capture_hint')}</p>
        </Card>

        {preview ? (
          <Card
            title={preview.title}
            extra={
              preview.kind === 'download' ? null : (
                <Button variant="secondary" size="sm" onClick={handleDownloadPreview}>
                  {t('pprof.download_result')}
                </Button>
              )
            }
          >
            {preview.kind === 'download' ? (
              <div className={styles.downloadNotice}>
                {t('pprof.proto_downloaded', { filename: preview.filename })}
              </div>
            ) : preview.kind === 'svg' ? (
              <div className={styles.svgPreview}>
                <ProfileGraphic blob={preview.download.blob} title={preview.title} />
              </div>
            ) : (
              <pre className={styles.textPreview}>{preview.text}</pre>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
