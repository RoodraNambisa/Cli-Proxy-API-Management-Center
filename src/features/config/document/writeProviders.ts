import { projectMediaFields } from '@/types/projectMedia';
import { codexBooleanPolicies } from '@/types/codexBooleanPolicies';
import { isAlias, isMap, isScalar, type YAMLMap } from 'yaml';
import { timeContextDefaults } from '@/domain/proxy/settings';
import { writeCodexServiceTiers } from '@/utils/codexServiceTiers';
import { normalizeCodexBaseUrl } from '@/utils/codexUpstream';
import { writeResponseGuard } from '@/utils/codexResponseGuard';
import { writeCodexState } from '@/utils/codexStateOverride';
import { writeCodexQuotaAutoDisable } from '@/utils/codexQuotaAutoDisable';
import { writeGrokConfig } from '@/utils/grokConfig';
import {
  comparableLiveMedia,
  effectiveWebRTCMode,
  writeCodexLiveMediaYaml,
} from '@/utils/codexLiveMedia';
import { copyMergedYamlMap } from '@/utils/routingYaml';
import { logPolicyNode } from '@/configuration/yaml/logPolicy';
import { detachErrorRuleAliases, readMergedYamlField } from '@/utils/requestScopedErrorsYaml';
import {
  asRecord,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
  type YamlDocument,
} from '@/features/config/document/yaml';
import { catalogSourceFields } from '@/features/config/document/modelCatalog';
import type { WriteContext } from '@/features/config/document/writeContext';

// YAMLMap.setIn matches literal keys only. Detach just the edited key, leaving
// its anchor and other consumers intact.
function resolveMediaKey(doc: YamlDocument, parent: string[], name: string) {
  const map = doc.getIn(parent, true);
  if (!isMap(map) || map.has(name)) return;
  for (const pair of map.items) {
    if (!isAlias(pair.key)) continue;
    const key = pair.key.resolve(doc);
    if (isScalar(key) && key.value === name) {
      pair.key = doc.createNode(name);
      return;
    }
  }
}

// Rename only an edited legacy key, keeping the pair and its comments in place.
function canonicalKey(doc: YamlDocument, parent: string[], key: string, alias: string) {
  const map = doc.getIn(parent, true);
  if (!isMap(map) || !map.has(alias)) return;
  if (map.has(key)) {
    const previous = map.get(alias, true);
    if (!isScalar(previous) || previous.anchor) detachErrorRuleAliases(doc, previous);
    map.delete(alias);
  } else {
    const pair = map.items.find((item) => isScalar(item.key) && item.key.value === alias);
    if (pair && isScalar(pair.key)) pair.key.value = key;
  }
}

// A deleted override must not fall back to its old value from a merge.
function expandMerge(doc: YamlDocument, map: YAMLMap, inherited: unknown) {
  detachErrorRuleAliases(doc, map.get('<<', true));
  map.delete('<<');
  for (const [field, value] of Object.entries(asRecord(inherited) ?? {})) {
    if (!map.has(field)) map.set(field, doc.createNode(value));
  }
}

// YAML merges are shallow. Only materialize inherited maps when editing them.
function prepareMap(doc: YamlDocument, key: string, alias?: string) {
  if (alias && !doc.hasIn([key])) canonicalKey(doc, [], key, alias);
  const node = doc.getIn([key], true);
  if (
    key === 'codex' &&
    (isAlias(node) || (isMap(node) && node.has('<<')) || (!node && doc.has('<<')))
  ) {
    const source = logPolicyNode(doc, key);
    if (isMap(source)) {
      detachErrorRuleAliases(doc, node);
      doc.setIn([key], copyMergedYamlMap(doc, source));
      return;
    }
  }
  if (isMap(node)) {
    if (node.anchor) detachErrorRuleAliases(doc, node);
    return;
  }
  const inherited = isAlias(node) || doc.hasIn(['<<']) ? readMergedYamlField(doc, [key]) : null;
  doc.setIn([key], doc.createNode(asRecord(inherited) ?? {}));
}

// setIn updates anchored scalars in place. Keep existing consumers on the old value.
function scalarPath(doc: YamlDocument, ...path: string[]) {
  const node = doc.getIn(path, true);
  if (isScalar(node) && node.anchor) detachErrorRuleAliases(doc, node);
  return path;
}

// Reuse each section's validation and conversion, but retain the original
// YAML nodes (including comments) for fields the user did not edit.
function writeCodexSection<T extends object>(
  doc: YamlDocument,
  key: string,
  before: T,
  after: T,
  write: () => void
) {
  if (key === 'live-media-relay') {
    resolveMediaKey(doc, ['codex'], key);
    if (!doc.hasIn(['codex', key])) canonicalKey(doc, ['codex'], key, 'liveMediaRelay');
  }
  const path = ['codex', key];
  const node = doc.getIn(path, true);
  const source = key === 'live-media-relay' && isAlias(node) ? node.resolve(doc) : undefined;
  let original = node;
  if (isMap(source)) {
    // Keep an inherited bitrate linked to its defaults. Expanding it into an
    // explicit override would require media support even for a capacity edit.
    original =
      source.has('<<') && !source.has('max-video-kbps')
        ? doc.createNode({ '<<': node })
        : copyMergedYamlMap(doc, source);
  }
  const inherited =
    isAlias(original) || (isMap(original) && original.has('<<'))
      ? asRecord(readMergedYamlField(doc, ['codex']))?.[key]
      : null;
  write();
  const converted = doc.getIn(path, true);
  doc.setIn(path, isMap(original) ? original : doc.createNode(asRecord(inherited) ?? {}));
  for (const name of Object.keys({ ...before, ...after })) {
    const field = name as keyof T;
    if (
      before[field] === after[field] ||
      JSON.stringify(before[field]) === JSON.stringify(after[field])
    )
      continue;
    const yamlKey =
      key === 'live-media-relay' ? name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) : name;
    if (key === 'live-media-relay') resolveMediaKey(doc, path, yamlKey);
    if (name !== yamlKey) canonicalKey(doc, path, yamlKey, name);
    const value = isMap(converted) ? converted.get(yamlKey) : asRecord(converted)?.[yamlKey];
    if (value === undefined) {
      if (isMap(original) && original.has('<<')) expandMerge(doc, original, inherited);
      doc.deleteIn([...path, yamlKey]);
    } else {
      // setIn reuses scalar nodes. A stale octal spelling such as 0100
      // would otherwise be reused when the user enters decimal 100.
      if (key === 'live-media-relay' && typeof value === 'number') {
        const previous = doc.getIn([...path, yamlKey], true);
        if (isScalar(previous)) delete previous.source;
      }
      doc.setIn([...path, yamlKey], value);
    }
  }
  deleteIfMapEmpty(doc, path);
}

export function writeProviders(ctx: WriteContext) {
  writeProviderRoots(ctx);
  writeCodex(ctx);
  writeFingerprint(ctx);
  writeHeaderDefaults(ctx);
}

function writeProviderRoots({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  if (dirtyFields.has('grok')) writeGrokConfig(doc, values.grok, baselineValues.grok);
  if (dirtyFields.has('proxyUrl'))
    setStringInDoc(doc, scalarPath(doc, 'proxy-url'), values.proxyUrl);
  if (dirtyFields.has('forceModelPrefix'))
    setBooleanInDoc(doc, scalarPath(doc, 'force-model-prefix'), values.forceModelPrefix);
  if (dirtyFields.has('requestRetry'))
    setIntFromStringInDoc(doc, scalarPath(doc, 'request-retry'), values.requestRetry);
  if (dirtyFields.has('maxRetryCredentials'))
    setIntFromStringInDoc(
      doc,
      scalarPath(doc, 'max-retry-credentials'),
      values.maxRetryCredentials
    );
  if (dirtyFields.has('maxRetryInterval'))
    setIntFromStringInDoc(doc, scalarPath(doc, 'max-retry-interval'), values.maxRetryInterval);

  const changedSources = catalogSourceFields.filter(([field]) => dirtyFields.has(field));
  if (changedSources.length) {
    prepareMap(doc, 'models');
    for (const [field, key] of changedSources) {
      doc.setIn(scalarPath(doc, 'models', key), values[field].trim());
    }
  }

  for (const [field, key, alias] of [
    ['multimediaCodexVideo', 'codex-video', 'codexVideo'],
    ['multimediaLiveSessions', 'live-sessions', 'liveSessions'],
    ...projectMediaFields,
  ] as const) {
    if (!dirtyFields.has(field)) continue;
    resolveMediaKey(doc, [], 'multimedia');
    prepareMap(doc, 'multimedia');
    resolveMediaKey(doc, ['multimedia'], key);
    if (key !== alias) canonicalKey(doc, ['multimedia'], key, alias);
    doc.setIn(scalarPath(doc, 'multimedia', key), values[field]);
  }
}

function writeCodex({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  if (dirtyFields.has('codexLiveMediaRelay')) resolveMediaKey(doc, [], 'codex');
  let codexReady = false;
  const prepareCodex = () => {
    if (!codexReady) prepareMap(doc, 'codex');
    codexReady = true;
  };
  const setCodex = (key: string, value: boolean | string | undefined, alias?: string) => {
    prepareCodex();
    if (alias) canonicalKey(doc, ['codex'], key, alias);
    const path = scalarPath(doc, 'codex', key);
    if (value === undefined) doc.deleteIn(path);
    else doc.setIn(path, value);
  };

  // A null canonical value means false. Remove a contradictory legacy key
  // so older readers cannot accidentally enable the option on the next save.
  for (const [field, name, alias] of codexBooleanPolicies) {
    if (
      dirtyFields.has(field) ||
      (doc.getIn(['codex', name]) === null && doc.hasIn(['codex', alias]))
    ) {
      setCodex(name, values[field], alias);
    }
  }
  if (dirtyFields.has('codexTimeContext')) {
    const context = values.codexTimeContext;
    const keys = Object.keys(timeContextDefaults) as (keyof typeof context)[];
    const changed = keys.filter((key) => context[key] !== baselineValues.codexTimeContext[key]);
    if (changed.length) {
      prepareCodex();
      const path = ['codex', 'time-context'];
      const node = doc.getIn(path, true);
      if (isMap(node) && node.anchor) detachErrorRuleAliases(doc, node);
      if (!isMap(node)) {
        const codex = isAlias(node) ? asRecord(readMergedYamlField(doc, ['codex'])) : null;
        doc.setIn(path, doc.createNode(asRecord(codex?.['time-context']) ?? {}));
      }
      for (const key of changed) doc.setIn(scalarPath(doc, ...path, key), context[key]);
    }
  }
  if (dirtyFields.has('codexServiceTierRules')) {
    prepareCodex();
    writeCodexServiceTiers(doc, values.codexServiceTierRules);
  }
  if (dirtyFields.has('codexUpstreamRequestCompression'))
    setCodex(
      'upstream-request-compression',
      values.codexUpstreamRequestCompression,
      'upstreamRequestCompression'
    );
  if (dirtyFields.has('codexBaseUrl'))
    setCodex(
      'base-url',
      normalizeCodexBaseUrl(values.codexBaseUrl) ?? values.codexBaseUrl,
      'baseUrl'
    );
  if (dirtyFields.has('codexLiveEnabled'))
    setCodex('live-enabled', values.codexLiveEnabled, 'liveEnabled');
  if (dirtyFields.has('codexResponseGuard')) {
    prepareCodex();
    writeCodexSection(
      doc,
      'response-guard',
      baselineValues.codexResponseGuard,
      values.codexResponseGuard,
      () => writeResponseGuard(doc, values.codexResponseGuard)
    );
  }
  if (dirtyFields.has('codexStateOverride')) {
    prepareCodex();
    writeCodexSection(
      doc,
      'state-override',
      baselineValues.codexStateOverride,
      values.codexStateOverride,
      () => writeCodexState(doc, values.codexStateOverride)
    );
  }
  if (dirtyFields.has('codexAutoCookie')) setCodex('auto-cookie', values.codexAutoCookie);
  if (dirtyFields.has('codexAutoCookieOverride'))
    setCodex('auto-cookie-override', values.codexAutoCookieOverride);
  if (dirtyFields.has('codexQuotaAutoDisable')) {
    prepareCodex();
    writeCodexSection(
      doc,
      'quota-auto-disable',
      baselineValues.codexQuotaAutoDisable,
      values.codexQuotaAutoDisable,
      () => writeCodexQuotaAutoDisable(doc, values.codexQuotaAutoDisable)
    );
  }
  if (dirtyFields.has('codexLiveMediaRelay')) {
    prepareCodex();
    const baseline = baselineValues.codexLiveMediaRelay;
    const next = values.codexLiveMediaRelay;
    // Returning to an inherited policy must not pin it on a sibling edit.
    const relay =
      effectiveWebRTCMode(baseline) === effectiveWebRTCMode(next)
        ? { ...next, mode: baseline.mode }
        : next;
    writeCodexSection(
      doc,
      'live-media-relay',
      comparableLiveMedia(baseline),
      comparableLiveMedia(relay),
      () => writeCodexLiveMediaYaml(doc, relay)
    );
  }
  if (dirtyFields.has('codexIdentityConfuse'))
    setCodex('identity-confuse', values.codexIdentityConfuse, 'identityConfuse');
  if (dirtyFields.has('codexIdentityConfuseRequireSessionAffinity'))
    setCodex(
      'identity-confuse-require-session-affinity',
      values.codexIdentityConfuseRequireSessionAffinity
    );
  if (dirtyFields.has('codexIdentityConfuseRestoreResponse'))
    setCodex('identity-confuse-restore-response', values.codexIdentityConfuseRestoreResponse);
  if (dirtyFields.has('codexStreamBootstrapTimeout'))
    setCodex(
      'stream-bootstrap-timeout',
      values.codexStreamBootstrapTimeout.trim() || undefined,
      'streamBootstrapTimeout'
    );
  if (dirtyFields.has('codexSpoofSessionIdentity'))
    setCodex('spoof-session-identity', values.codexSpoofSessionIdentity, 'spoofSessionIdentity');
  if (dirtyFields.has('codexTurnStatePolicy'))
    setCodex('turn-state-policy', values.codexTurnStatePolicy, 'turnStatePolicy');
  if (dirtyFields.has('codexEnforceSoftwareIdentity'))
    setCodex(
      'enforce-software-identity',
      values.codexEnforceSoftwareIdentity,
      'enforceSoftwareIdentity'
    );
  if (codexReady) {
    deleteIfMapEmpty(doc, ['codex']);
  }
}

function writeFingerprint({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  const fingerprint = ['codex-fingerprint'];
  const ja3Changed = dirtyFields.has('codexFingerprintJA3');
  const forceChanged = dirtyFields.has('codexFingerprintForceHTTP1');
  const imagesChanged = dirtyFields.has('codexFingerprintImagesForceHTTP1');
  const poolChanged = dirtyFields.has('codexFingerprintSessionIdentityPoolSize');
  const modeChanged = dirtyFields.has('codexFingerprintDefaultMode');
  if (ja3Changed || forceChanged || imagesChanged || poolChanged || modeChanged) {
    prepareMap(doc, fingerprint[0], 'codexFingerprint');
    const ja3 = values.codexFingerprintJA3;
    if (ja3Changed) {
      canonicalKey(doc, fingerprint, 'ja3', 'JA3');
      doc.setIn(scalarPath(doc, ...fingerprint, 'ja3'), ja3);
      doc.deleteIn(scalarPath(doc, ...fingerprint, 'browser-headers'));
      doc.deleteIn(scalarPath(doc, ...fingerprint, 'stabilize-per-account'));
    }
    if (forceChanged || (ja3Changed && ja3 && baselineValues.codexFingerprintForceHTTP1)) {
      canonicalKey(doc, fingerprint, 'force-http1', 'forceHTTP1');
      canonicalKey(doc, fingerprint, 'force-http1', 'forceHttp1');
      doc.setIn(
        scalarPath(doc, ...fingerprint, 'force-http1'),
        !ja3 && values.codexFingerprintForceHTTP1
      );
    }
    if (imagesChanged || (ja3Changed && ja3 && baselineValues.codexFingerprintImagesForceHTTP1)) {
      canonicalKey(doc, fingerprint, 'images-force-http1', 'imagesForceHTTP1');
      canonicalKey(doc, fingerprint, 'images-force-http1', 'imagesForceHttp1');
      doc.setIn(
        scalarPath(doc, ...fingerprint, 'images-force-http1'),
        !ja3 && values.codexFingerprintImagesForceHTTP1
      );
    }
    if (poolChanged) {
      canonicalKey(doc, fingerprint, 'session-identity-pool-size', 'sessionIdentityPoolSize');
      setIntFromStringInDoc(
        doc,
        scalarPath(doc, ...fingerprint, 'session-identity-pool-size'),
        values.codexFingerprintSessionIdentityPoolSize
      );
    }
    if (modeChanged) {
      canonicalKey(doc, fingerprint, 'default-mode', 'defaultMode');
      doc.setIn(
        scalarPath(doc, ...fingerprint, 'default-mode'),
        values.codexFingerprintDefaultMode
      );
    }
    deleteIfMapEmpty(doc, fingerprint);
  }
}

function writeHeaderDefaults({ doc, values, dirtyFields }: WriteContext) {
  const headers = ['codex-header-defaults'];
  const userAgent = dirtyFields.has('codexHeaderDefaultsUserAgent');
  const beta = dirtyFields.has('codexHeaderDefaultsBetaFeatures');
  const originator = dirtyFields.has('codexHeaderDefaultsOriginator');
  if (userAgent || beta || originator) {
    prepareMap(doc, headers[0], 'codexHeaderDefaults');
    if (userAgent) {
      canonicalKey(doc, headers, 'user-agent', 'userAgent');
      setStringInDoc(
        doc,
        scalarPath(doc, ...headers, 'user-agent'),
        values.codexHeaderDefaultsUserAgent
      );
    }
    if (beta) {
      canonicalKey(doc, headers, 'beta-features', 'betaFeatures');
      setStringInDoc(
        doc,
        scalarPath(doc, ...headers, 'beta-features'),
        values.codexHeaderDefaultsBetaFeatures
      );
    }
    if (originator)
      setStringInDoc(
        doc,
        scalarPath(doc, ...headers, 'originator'),
        values.codexHeaderDefaultsOriginator
      );
    deleteIfMapEmpty(doc, headers);
  }
}
