import i18n from 'i18next';
import { isAlias, isMap, isNode, isScalar } from 'yaml';
import { parseUsageMemoryInput, usageMemoryFields } from '../usageMemory';
import {
  deleteIfMapEmpty,
  ensureMapInDoc,
  parseNonNegativeIntegerString,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';
import { captureFields, captureLimits, requireValidCaptureValues } from './requestCapture';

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
  // The default is true, so a first explicit false must also be written.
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

  const logSize = dirtyFields.has('logsMaxTotalSizeMb');
  const logDays = dirtyFields.has('logsRetentionDays');
  const persistence = dirtyFields.has('usageStatisticsPersistenceEnabled');
  const interval = dirtyFields.has('usageStatisticsPersistIntervalSeconds');
  const detailDays = dirtyFields.has('usageStatisticsDetailRetentionDays');
  const storage = dirtyFields.has('usageStatisticsMaxStorageMegabytes');
  if (logSize || logDays || persistence || interval || detailDays || storage) {
    // History settings migrate together. Rename existing keys in place to keep their values and comments.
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
    migrate('logsMaxTotalSizeMb', 'logs-max-total-size-mb');
    migrate('logsRetentionDays', 'logs-retention-days');
    migrate('usageStatisticsPersistenceEnabled', 'usage-statistics-persistence-enabled');
    migrate('usageStatisticsPersistIntervalSeconds', 'usage-statistics-persist-interval-seconds');
    migrate('usageStatisticsDetailRetentionDays', 'usage-statistics-detail-retention-days');
    migrate('usageStatisticsMaxStorageMegabytes', 'usage-statistics-max-storage-megabytes');

    if (logSize) setIntFromStringInDoc(doc, ['logs-max-total-size-mb'], values.logsMaxTotalSizeMb);
    if (logDays) setIntFromStringInDoc(doc, ['logs-retention-days'], values.logsRetentionDays);
    if (persistence) {
      doc.setIn(['usage-statistics-persistence-enabled'], values.usageStatisticsPersistenceEnabled);
    }
    if (interval) {
      setIntFromStringInDoc(
        doc,
        ['usage-statistics-persist-interval-seconds'],
        values.usageStatisticsPersistIntervalSeconds
      );
    }
    if (detailDays) {
      setIntFromStringInDoc(
        doc,
        ['usage-statistics-detail-retention-days'],
        values.usageStatisticsDetailRetentionDays
      );
    }
    if (storage) {
      setIntFromStringInDoc(
        doc,
        ['usage-statistics-max-storage-megabytes'],
        values.usageStatisticsMaxStorageMegabytes
      );
    }
  }

  if (dirtyFields.has('pprofEnable') || dirtyFields.has('pprofAddr')) {
    ensureMapInDoc(doc, ['pprof']);
    if (dirtyFields.has('pprofEnable')) doc.setIn(['pprof', 'enable'], values.pprofEnable);
    if (dirtyFields.has('pprofAddr')) setStringInDoc(doc, ['pprof', 'addr'], values.pprofAddr);
    deleteIfMapEmpty(doc, ['pprof']);
  }
}
