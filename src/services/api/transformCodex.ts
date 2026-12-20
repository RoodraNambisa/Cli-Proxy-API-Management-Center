import { readCodexServiceTiers } from '@/utils/codexServiceTiers';
import { readCodexStreamTimeout } from '@/utils/codexStreamTimeout';
import {
  readCodexBooleanPolicy,
  readCodexPolicySettings,
  readCodexRequestCompression,
} from '@/utils/codexPolicy';
import {
  codexMediaField,
  normalizeCodexLiveMedia,
  normalizeMultimedia,
} from '@/utils/codexLiveMedia';
import {
  normalizeCodexFingerprintMode,
  normalizeCodexSessionIdentityPoolSize,
  normalizeCodexTurnStatePolicy,
  type CodexConfig,
  type Config,
} from '@/types/config';
import * as scalars from './transformScalars';

const { isRecord, normalizeBoolean, normalizeString } = scalars;

function normalizeCodex(codex: Record<string, unknown>): CodexConfig {
  const liveEnabled = readCodexBooleanPolicy(codex, 'live-enabled', 'liveEnabled');
  return {
    baseUrl: normalizeString(codex['base-url'] ?? codex.baseUrl),
    ...readCodexPolicySettings(codex),
    upstreamRequestCompression: readCodexRequestCompression(codex),
    serviceTierRules: readCodexServiceTiers(codex['service-tier-rules']).map(
      ({ models, tiers, defaultTier }) => ({ models, tiers, default: defaultTier })
    ),
    liveEnabled,
    liveMediaRelay: normalizeCodexLiveMedia(
      codexMediaField(codex, 'live-media-relay', 'liveMediaRelay')
    ),
    streamBootstrapTimeout: readCodexStreamTimeout(codex),
    autoCookie: readCodexBooleanPolicy(codex, 'auto-cookie', 'autoCookie'),
    autoCookieOverride: readCodexBooleanPolicy(codex, 'auto-cookie-override', 'autoCookieOverride'),
    identityConfuse: normalizeBoolean(codex['identity-confuse'] ?? codex.identityConfuse),
    identityConfuseRequireSessionAffinity:
      codex['identity-confuse-require-session-affinity'] !== false,
    identityConfuseRestoreResponse: codex['identity-confuse-restore-response'] !== false,
    spoofSessionIdentity: normalizeBoolean(
      codex['spoof-session-identity'] ?? codex.spoofSessionIdentity
    ),
    turnStatePolicy: normalizeCodexTurnStatePolicy(
      codex['turn-state-policy'] ?? codex.turnStatePolicy
    ),
    enforceSoftwareIdentity:
      codex['enforce-software-identity'] === undefined &&
      codex.enforceSoftwareIdentity === undefined
        ? true
        : normalizeBoolean(codex['enforce-software-identity'] ?? codex.enforceSoftwareIdentity),
  };
}

type ProviderSettings = Pick<
  Config,
  'multimedia' | 'codex' | 'codexFingerprint' | 'xai' | 'codexHeaderDefaults'
>;

export function applyProviderSettings(raw: Record<string, unknown>, config: ProviderSettings) {
  if (raw.multimedia != null) config.multimedia = normalizeMultimedia(raw.multimedia);
  if (isRecord(raw.codex)) config.codex = normalizeCodex(raw.codex);
  const codexFingerprint = raw['codex-fingerprint'] ?? raw.codexFingerprint;
  if (isRecord(codexFingerprint)) {
    config.codexFingerprint = {
      ja3: normalizeBoolean(codexFingerprint.ja3 ?? codexFingerprint.JA3),
      forceHTTP1: normalizeBoolean(
        codexFingerprint['force-http1'] ??
          codexFingerprint.forceHTTP1 ??
          codexFingerprint.forceHttp1
      ),
      imagesForceHTTP1: normalizeBoolean(
        codexFingerprint['images-force-http1'] ??
          codexFingerprint.imagesForceHTTP1 ??
          codexFingerprint.imagesForceHttp1
      ),
      sessionIdentityPoolSize: normalizeCodexSessionIdentityPoolSize(
        codexFingerprint['session-identity-pool-size'] ?? codexFingerprint.sessionIdentityPoolSize
      ),
      defaultMode: normalizeCodexFingerprintMode(
        codexFingerprint['default-mode'] ?? codexFingerprint.defaultMode
      ),
    };
  }
  if (isRecord(raw.xai)) config.xai = { ...raw.xai };

  const codexHeaderDefaults = raw['codex-header-defaults'] ?? raw.codexHeaderDefaults;
  if (isRecord(codexHeaderDefaults)) {
    config.codexHeaderDefaults = {
      userAgent: normalizeString(
        codexHeaderDefaults['user-agent'] ?? codexHeaderDefaults.userAgent
      ),
      betaFeatures: normalizeString(
        codexHeaderDefaults['beta-features'] ?? codexHeaderDefaults.betaFeatures
      ),
      originator: normalizeString(codexHeaderDefaults.originator),
    };
  }
}
