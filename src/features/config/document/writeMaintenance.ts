import { isAlias, isMap } from 'yaml';
import {
  ensureMapInDoc,
  deleteIfMapEmpty,
  setIntFromStringInDoc,
  setIntListFromTextInDoc,
  setStringInDoc,
} from './yaml';
import type { WriteContext } from './writeContext';

export function writeMaintenance({ doc, values, baselineValues, dirtyFields }: WriteContext) {
  const prepare = (key: string) => {
    const node = doc.get(key, true);
    if (isAlias(node)) {
      const source = node.resolve(doc);
      if (isMap(source)) {
        const copy = source.clone();
        delete copy.anchor;
        doc.set(key, copy);
      }
    }
    ensureMapInDoc(doc, [key]);
  };

  if (dirtyFields.has('disabledImageGenerationToolFallback')) {
    doc.set('disabled-image-generation-tool-fallback', values.disabledImageGenerationToolFallback);
    doc.delete('disabledImageGenerationToolFallback');
  }
  if (dirtyFields.has('disabledImageGenerationToolAction')) {
    doc.set('disabled-image-generation-tool-action', values.disabledImageGenerationToolAction);
    doc.delete('disabledImageGenerationToolAction');
  }
  if (dirtyFields.has('disabledImageGenerationToolError')) {
    const key = 'disabled-image-generation-tool-error';
    const legacy = 'disabledImageGenerationToolError';
    const before = baselineValues.disabledImageGenerationToolError;
    const after = values.disabledImageGenerationToolError;
    if (!doc.has(key) && doc.has(legacy)) {
      doc.set(key, doc.get(legacy, true));
      doc.delete(legacy);
    }
    prepare(key);
    if (before.statusCode !== after.statusCode) {
      setIntFromStringInDoc(doc, [key, 'status-code'], after.statusCode);
      doc.deleteIn([key, 'statusCode']);
    }
    for (const field of ['message', 'type', 'code'] as const) {
      if (before[field] !== after[field]) setStringInDoc(doc, [key, field], after[field]);
    }
    deleteIfMapEmpty(doc, [key]);
  }
  if (dirtyFields.has('wsAuth')) doc.set('ws-auth', values.wsAuth);
  if (dirtyFields.has('quotaAntigravityCredits')) {
    prepare('quota-exceeded');
    doc.setIn(['quota-exceeded', 'antigravity-credits'], values.quotaAntigravityCredits);
  }

  const auth = values.authMaintenance;
  const root = 'auth-maintenance';
  let touched = false;
  const field = (name: string) => {
    if (!touched) prepare(root);
    touched = true;
    return [root, name];
  };
  if (dirtyFields.has('authMaintenance.enable')) doc.setIn(field('enable'), auth.enable);
  if (dirtyFields.has('authMaintenance.scanIntervalSeconds'))
    setIntFromStringInDoc(doc, field('scan-interval-seconds'), auth.scanIntervalSeconds);
  if (dirtyFields.has('authMaintenance.deleteIntervalSeconds'))
    setIntFromStringInDoc(doc, field('delete-interval-seconds'), auth.deleteIntervalSeconds);
  if (dirtyFields.has('authMaintenance.deleteStatusCodes'))
    setIntListFromTextInDoc(doc, field('delete-status-codes'), auth.deleteStatusCodes);
  if (dirtyFields.has('authMaintenance.deleteQuotaExceeded'))
    doc.setIn(field('delete-quota-exceeded'), auth.deleteQuotaExceeded);
  if (dirtyFields.has('authMaintenance.quotaStrikeThreshold'))
    setIntFromStringInDoc(doc, field('quota-strike-threshold'), auth.quotaStrikeThreshold);
  if (dirtyFields.has('authMaintenance.disableQuotaExceeded'))
    doc.setIn(field('disable-quota-exceeded'), auth.disableQuotaExceeded);
  if (dirtyFields.has('authMaintenance.disableQuotaStrikeThreshold'))
    setIntFromStringInDoc(
      doc,
      field('disable-quota-strike-threshold'),
      auth.disableQuotaStrikeThreshold
    );
  if (touched) deleteIfMapEmpty(doc, [root]);
}
