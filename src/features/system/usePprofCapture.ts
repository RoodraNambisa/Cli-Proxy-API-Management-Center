import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useManagementRequest } from '@/hooks/useManagementRequest';
import { useAuthStore, useNotificationStore } from '@/stores';
import {
  PPROF_FORMATS,
  PPROF_PROFILES,
  pprofApi,
  type PprofFormat,
  type PprofProfileName,
  type PprofProfileResult,
  type PprofRuntimeConfig,
} from '@/services/api/pprof';
import { downloadBlob } from '@/utils/download';

type PreviewResult =
  | {
      kind: 'text';
      title: string;
      text: string;
      download: PprofProfileResult;
    }
  | {
      kind: 'svg';
      title: string;
      download: PprofProfileResult;
    }
  | {
      kind: 'download';
      title: string;
      filename: string;
    };

const isPprofProfileName = (value: string): value is PprofProfileName =>
  (PPROF_PROFILES as readonly string[]).includes(value);

const isPprofFormat = (value: string): value is PprofFormat =>
  (PPROF_FORMATS as readonly string[]).includes(value);

const defaultFormatForProfile = (
  profile: PprofProfileName,
  allowedFormats: PprofFormat[]
): PprofFormat => {
  if (profile === 'trace' && allowedFormats.includes('proto')) return 'proto';
  if (profile === 'goroutine' && allowedFormats.includes('text')) return 'text';
  if (allowedFormats.includes('top')) return 'top';
  return allowedFormats[0] ?? 'proto';
};

export const defaultSecondsForProfile = (profile: PprofProfileName) =>
  profile === 'trace' ? '5' : '30';

const getAllowedFormats = (
  profile: PprofProfileName,
  runtimeConfig: PprofRuntimeConfig | null
): PprofFormat[] => {
  const supportedFormats = runtimeConfig?.management.formats?.length
    ? runtimeConfig.management.formats
    : [...PPROF_FORMATS];

  const allowed = supportedFormats.filter((format) => {
    if (profile === 'trace') return format === 'proto';
    if (profile === 'profile' && format === 'text') return false;
    if (
      (format === 'top' || format === 'svg') &&
      runtimeConfig?.management.goToolAvailable === false
    ) {
      return false;
    }
    if (format === 'svg' && runtimeConfig?.management.graphvizAvailable === false) {
      return false;
    }
    return true;
  });

  return allowed.length ? allowed : ['proto'];
};

const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (!err || typeof err !== 'object') return '';
  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
};

export function usePprofCapture() {
  const { t } = useTranslation();
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const configRequest = useManagementRequest();
  const capture = useManagementRequest();

  const [runtimeConfig, setRuntimeConfig] = useState<PprofRuntimeConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState('');
  const [profile, setProfile] = useState<PprofProfileName>('goroutine');
  const [format, setFormat] = useState<PprofFormat>('text');
  const [seconds, setSeconds] = useState('30');
  const [collecting, setCollecting] = useState(false);
  const [preview, setPreview] = useState<PreviewResult | null>(null);

  const profiles = useMemo(() => {
    const configuredProfiles = runtimeConfig?.management.profiles?.length
      ? runtimeConfig.management.profiles
      : [...PPROF_PROFILES];
    return configuredProfiles.filter(isPprofProfileName);
  }, [runtimeConfig]);

  const allowedFormats = useMemo(
    () => getAllowedFormats(profile, runtimeConfig),
    [profile, runtimeConfig]
  );

  const profileOptions = useMemo(
    () =>
      profiles.map((item) => ({
        value: item,
        label: t(`pprof.profiles.${item}`),
      })),
    [profiles, t]
  );

  const formatOptions = useMemo(
    () =>
      allowedFormats.map((item) => ({
        value: item,
        label: t(`pprof.formats.${item}`),
      })),
    [allowedFormats, t]
  );

  const maxSeconds = runtimeConfig?.management.maxSeconds ?? 120;
  const disabled = connectionStatus !== 'connected' || !runtimeConfig?.enable;
  const capabilityPills = [
    {
      label: t('pprof.capability_go_tool'),
      enabled: runtimeConfig?.management.goToolAvailable,
    },
    {
      label: t('pprof.capability_graphviz'),
      enabled: runtimeConfig?.management.graphvizAvailable,
    },
  ];

  const resetPreview = useCallback(() => {
    capture.cancel();
    setCollecting(false);
    setPreview(null);
  }, [capture]);
  useLayoutEffect(() => {
    setRuntimeConfig(null);
    resetPreview();
  }, [resetPreview]);

  const loadConfig = useCallback(async () => {
    if (connectionStatus !== 'connected') {
      setLoadingConfig(false);
      setConfigError('');
      return;
    }

    const operation = configRequest.begin();
    if (!operation) {
      setLoadingConfig(false);
      return;
    }
    setLoadingConfig(true);
    setConfigError('');
    try {
      const nextConfig = await pprofApi.getConfig(operation.signal);
      if (!operation.current()) return;
      if (!nextConfig.enable) resetPreview();
      setRuntimeConfig(nextConfig);
    } catch (err: unknown) {
      if (!operation.current()) return;
      setConfigError(getErrorMessage(err) || t('pprof.config_load_failed'));
    } finally {
      if (operation.finish()) setLoadingConfig(false);
    }
  }, [configRequest, connectionStatus, resetPreview, t]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    if (profiles.length === 0) return;
    if (!profiles.includes(profile)) {
      const nextProfile = profiles[0];
      resetPreview();
      setProfile(nextProfile);
      setSeconds(defaultSecondsForProfile(nextProfile));
    }
  }, [profile, profiles, resetPreview]);

  useEffect(() => {
    if (!allowedFormats.includes(format)) {
      resetPreview();
      setFormat(defaultFormatForProfile(profile, allowedFormats));
    }
  }, [allowedFormats, format, profile, resetPreview]);

  const handleProfileChange = (nextValue: string) => {
    if (!isPprofProfileName(nextValue)) return;
    const nextAllowedFormats = getAllowedFormats(nextValue, runtimeConfig);
    setProfile(nextValue);
    setFormat(defaultFormatForProfile(nextValue, nextAllowedFormats));
    setSeconds(defaultSecondsForProfile(nextValue));
    resetPreview();
  };

  const handleFormatChange = (nextValue: string) => {
    if (!isPprofFormat(nextValue)) return;
    setFormat(nextValue);
    resetPreview();
  };

  const handleCollect = async () => {
    if (disabled) {
      showNotification(t('pprof.disabled_notice'), 'warning');
      return;
    }

    const parsedSeconds = Number.parseInt(seconds, 10);
    const normalizedSeconds =
      Number.isFinite(parsedSeconds) && parsedSeconds > 0
        ? Math.min(parsedSeconds, maxSeconds)
        : Number.parseInt(defaultSecondsForProfile(profile), 10);

    const operation = capture.begin('exclusive');
    if (!operation) return;
    setCollecting(true);
    try {
      const result = await pprofApi.collectProfile(
        profile,
        format,
        normalizedSeconds,
        operation.signal
      );
      if (!operation.current()) return;
      const title = t('pprof.result_title', {
        profile: t(`pprof.profiles.${result.profile}`),
        format: t(`pprof.formats.${result.format}`),
      });
      if (result.format === 'proto') {
        downloadBlob({ filename: result.filename, blob: result.blob });
        setPreview({ kind: 'download', title, filename: result.filename });
        showNotification(t('pprof.download_success'), 'success');
        return;
      }
      if (result.format === 'svg') {
        setPreview({ kind: 'svg', title, download: result });
      } else {
        const text = await result.blob.text();
        if (!operation.current()) return;
        setPreview({ kind: 'text', title, text, download: result });
      }
      showNotification(t('pprof.collect_success'), 'success');
    } catch (err: unknown) {
      if (!operation.current()) return;
      const message = getErrorMessage(err);
      showNotification(`${t('pprof.collect_failed')}${message ? `: ${message}` : ''}`, 'error');
    } finally {
      if (operation.finish()) setCollecting(false);
    }
  };

  const handleDownloadPreview = () => {
    if (!preview || preview.kind === 'download') return;
    downloadBlob({ filename: preview.download.filename, blob: preview.download.blob });
  };
  return {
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
  };
}
