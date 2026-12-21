import i18n from 'i18next';
import { isAlias, isMap, isNode, isScalar } from 'yaml';
import { historyKeys } from '@/domain/config/observabilityDefaults';
import { parseUsageMemoryInput, usageMemoryFields } from '@/domain/config/usageMemory';
import {
  deleteIfMapEmpty,
  ensureMapInDoc,
  parseNonNegativeIntegerString,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';
import type { VisualDocumentValues } from './read';
import { captureFields, captureLimits, requireValidCaptureValues } from '@/domain/config/requestCapture';

function copyComments(source: unknown, target: unknown) {
  if (!isNode(source) || !isNode(target)) return;
  target.comment = source.comment;
  target.commentBefore = source.commentBefore;
  target.spaceBefore = source.spaceBefore;
}

function writeRequestLogs({ doc, currentYaml, values, dirtyFields }: WriteContext) {
  const ensureMap = (path: string[]) => {
    const previous = doc.getIn(path, true);
    // The parser attaches "key: # note" to the following map. Keep the note on its key.
    if (isMap(previous) && previous.commentBefore && !previous.commentBefore.includes('\n')) {
      const parent = doc.getIn(path.slice(0, -1), true);
      const key = isMap(parent) && parent.items.find((pair) => pair.value === previous)?.key;
      if (
        isScalar(key) &&
        key.range &&
        !key.comment &&
        /^[ \t]*:[ \t]*#/.test(currentYaml.slice(key.range[1]))
      ) {
        key.comment = previous.commentBefore;
        previous.commentBefore = null;
      }
    }
    ensureMapInDoc(doc, path);
    if (isAlias(previous) || isScalar(previous)) copyComments(previous, doc.getIn(path, true));
  };
  const set = (path: string[], value: number | boolean) => {
    // Replace the scalar type as well as its value, retaining inline comments on aliases.
    const current = doc.getIn(path, true);
    const replacement = doc.createNode(value);
    copyComments(current, replacement);
    doc.setIn(path, replacement);
  };

  if (captureFields.some((field) => dirtyFields.has(field))) {
    const path = ['remote-management', 'request-capture'];
    ensureMap(path.slice(0, 1));
    ensureMap(path);
    if (dirtyFields.has('requestCaptureAllowed')) {
      set([...path, 'allowed'], values.requestCaptureAllowed);
    }
    // Reducing the shared budget can invalidate an unchanged per-record limit.
    requireValidCaptureValues(values);
    for (const { field, key } of captureLimits) {
      if (dirtyFields.has(field)) set([...path, key], Number(values[field]));
    }
  }

  if (dirtyFields.has('requestLog')) set(['request-log'], values.requestLog);
  if (dirtyFields.has('requestErrorLog')) set(['request-error-log'], values.requestErrorLog);

  const root = 'request-log-retention';
  for (const [field, path] of [
    ['errorLogsMaxFiles', ['error-logs-max-files']],
    ['requestLogRetentionMaxTotalSizeMb', [root, 'max-total-size-mb']],
    ['requestLogRetentionDays', [root, 'days']],
  ] as const) {
    if (!dirtyFields.has(field)) continue;
    const value = parseNonNegativeIntegerString(values[field]);
    if (value === null) {
      throw new Error(
        path.join('.') + ' · ' + i18n.t('config_management.visual.validation.non_negative_integer')
      );
    }
    if (field === 'requestLogRetentionDays' && value > 36_500) {
      throw new Error(
        path.join('.') + ' · ' + i18n.t('config_management.visual.validation.integer_range_0_36500')
      );
    }
    if (path.length > 1) ensureMap([root]);
    set([...path], value);
  }
}

export function writeObservability(context: WriteContext) {
  const { doc, values, dirtyFields } = context;
  writeRequestLogs(context);
  if (dirtyFields.has('debug')) setBooleanInDoc(doc, ['debug'], values.debug);
  if (dirtyFields.has('commercialMode')) {
    setBooleanInDoc(doc, ['commercial-mode'], values.commercialMode);
  }
  if (dirtyFields.has('loggingToFile')) {
    setBooleanInDoc(doc, ['logging-to-file'], values.loggingToFile);
  }
  if (dirtyFields.has('usageStatisticsEnabled')) {
    setBooleanInDoc(doc, ['usage-statistics-enabled'], values.usageStatisticsEnabled);
  }
  if (dirtyFields.has('usageCorrelationIdMode')) {
    doc.setIn(['usage-correlation-id-mode'], values.usageCorrelationIdMode);
  }

  // Memory limits are independent of the disk policy and its legacy key migration.
  for (const { field, key, max, error } of usageMemoryFields) {
    if (!dirtyFields.has(field)) continue;
    const value = parseUsageMemoryInput(values[field], max);
    if (value === undefined) {
      throw new Error(`${key} · ${i18n.t('config_management.visual.validation.' + error)}`);
    }
    const current = doc.get(key, true);
    // A repaired scalar must not retain its former float tag or quoted spelling.
    if (isAlias(current) || isScalar(current)) {
      const replacement = doc.createNode(value);
      replacement.comment = current.comment;
      replacement.commentBefore = current.commentBefore;
      replacement.spaceBefore = current.spaceBefore;
      doc.set(key, replacement);
    } else {
      doc.set(key, value);
    }
  }

  if (historyKeys.some(([field]) => dirtyFields.has(field))) {
    // Old servers migrate history settings together. On newer servers an unrelated rename
    // could activate a previously ignored policy, including snapshot persistence.
    const baseline: VisualDocumentValues = context.baselineValues;
    const migrate = (legacy: string, key: string) => {
      if (!isMap(doc.contents) || !doc.has(legacy)) return;
      if (doc.has(key)) {
        doc.delete(legacy);
        return;
      }
      const oldKey = doc.contents.items.find(
        ({ key }) => isScalar(key) && key.value === legacy
      )?.key;
      if (isScalar(oldKey)) oldKey.value = key;
    };
    for (const [field, key] of historyKeys) {
      const edited = dirtyFields.has(field);
      if (edited || !baseline.storageDefaults?.canonicalKeysOnly) migrate(field, key);
      if (!edited) continue;
      if (field === 'usageStatisticsPersistenceEnabled') doc.setIn([key], values[field]);
      else setIntFromStringInDoc(doc, [key], values[field]);
    }
  }

  if (dirtyFields.has('pprofEnable') || dirtyFields.has('pprofAddr')) {
    ensureMapInDoc(doc, ['pprof']);
    if (dirtyFields.has('pprofEnable')) doc.setIn(['pprof', 'enable'], values.pprofEnable);
    if (dirtyFields.has('pprofAddr')) setStringInDoc(doc, ['pprof', 'addr'], values.pprofAddr);
    deleteIfMapEmpty(doc, ['pprof']);
  }
}
