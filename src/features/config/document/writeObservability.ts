import i18n from 'i18next';
import { isAlias, isMap, isScalar } from 'yaml';
import { parseUsageMemoryInput, usageMemoryFields } from '../usageMemory';
import {
  deleteIfMapEmpty,
  ensureMapInDoc,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeObservability({ doc, values, dirtyFields }: WriteContext) {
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
