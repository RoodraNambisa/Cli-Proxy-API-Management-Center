import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
} from '@/features/config/document/yaml';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeObservability({ doc, values, dirtyFields }: WriteContext) {
  setBooleanInDoc(doc, ['debug'], values.debug);

  setBooleanInDoc(doc, ['commercial-mode'], values.commercialMode);
  setBooleanInDoc(doc, ['logging-to-file'], values.loggingToFile);
  setIntFromStringInDoc(doc, ['logs-max-total-size-mb'], values.logsMaxTotalSizeMb);
  setIntFromStringInDoc(doc, ['logs-retention-days'], values.logsRetentionDays);
  setBooleanInDoc(doc, ['usage-statistics-enabled'], values.usageStatisticsEnabled);
  if (dirtyFields.has('usageCorrelationIdMode')) {
    doc.setIn(['usage-correlation-id-mode'], values.usageCorrelationIdMode);
  }
  if (
    docHas(doc, ['usage-statistics-persistence-enabled']) ||
    docHas(doc, ['usageStatisticsPersistenceEnabled']) ||
    !values.usageStatisticsPersistenceEnabled
  ) {
    doc.setIn(['usage-statistics-persistence-enabled'], values.usageStatisticsPersistenceEnabled);
  }
  if (
    docHas(doc, ['usage-statistics-persist-interval-seconds']) ||
    values.usageStatisticsPersistIntervalSeconds.trim()
  ) {
    setIntFromStringInDoc(
      doc,
      ['usage-statistics-persist-interval-seconds'],
      values.usageStatisticsPersistIntervalSeconds
    );
  }
  setIntFromStringInDoc(
    doc,
    ['usage-statistics-detail-retention-days'],
    values.usageStatisticsDetailRetentionDays
  );
  setIntFromStringInDoc(
    doc,
    ['usage-statistics-max-storage-megabytes'],
    values.usageStatisticsMaxStorageMegabytes
  );
  for (const legacyKey of [
    'logsMaxTotalSizeMb',
    'logsRetentionDays',
    'usageStatisticsPersistenceEnabled',
    'usageStatisticsPersistIntervalSeconds',
    'usageStatisticsDetailRetentionDays',
    'usageStatisticsMaxStorageMegabytes',
  ]) {
    if (docHas(doc, [legacyKey])) doc.deleteIn([legacyKey]);
  }
  if (docHas(doc, ['pprof']) || values.pprofEnable || values.pprofAddr.trim()) {
    ensureMapInDoc(doc, ['pprof']);
    doc.setIn(['pprof', 'enable'], values.pprofEnable);
    setStringInDoc(doc, ['pprof', 'addr'], values.pprofAddr);
    deleteIfMapEmpty(doc, ['pprof']);
  }
}
