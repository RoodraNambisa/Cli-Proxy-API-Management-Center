import { DEFAULT_VISUAL_VALUES } from '@/types/visualConfig';
import {
  docHas,
  ensureMapInDoc,
  deleteIfMapEmpty,
  setBooleanInDoc,
  setStringInDoc,
  setIntFromStringInDoc,
  setIntListFromTextInDoc,
} from '@/features/config/document/yaml';
import { areDisabledImageGenerationToolErrorsEqual } from '@/features/config/document/images';
import { type WriteContext } from '@/features/config/document/writeContext';

export function writeMaintenance({ doc, values }: WriteContext) {
  const disabledImageGenerationToolDefaults = DEFAULT_VISUAL_VALUES;
  if (
    docHas(doc, ['disabled-image-generation-tool-fallback']) ||
    values.disabledImageGenerationToolFallback !==
      disabledImageGenerationToolDefaults.disabledImageGenerationToolFallback
  ) {
    doc.setIn(
      ['disabled-image-generation-tool-fallback'],
      values.disabledImageGenerationToolFallback
    );
  }
  if (
    docHas(doc, ['disabled-image-generation-tool-action']) ||
    values.disabledImageGenerationToolAction !==
      disabledImageGenerationToolDefaults.disabledImageGenerationToolAction
  ) {
    doc.setIn(['disabled-image-generation-tool-action'], values.disabledImageGenerationToolAction);
  }
  if (
    docHas(doc, ['disabled-image-generation-tool-error']) ||
    values.disabledImageGenerationToolAction === 'error' ||
    !areDisabledImageGenerationToolErrorsEqual(
      values.disabledImageGenerationToolError,
      disabledImageGenerationToolDefaults.disabledImageGenerationToolError
    )
  ) {
    ensureMapInDoc(doc, ['disabled-image-generation-tool-error']);
    setIntFromStringInDoc(
      doc,
      ['disabled-image-generation-tool-error', 'status-code'],
      values.disabledImageGenerationToolError.statusCode
    );
    setStringInDoc(
      doc,
      ['disabled-image-generation-tool-error', 'message'],
      values.disabledImageGenerationToolError.message
    );
    setStringInDoc(
      doc,
      ['disabled-image-generation-tool-error', 'type'],
      values.disabledImageGenerationToolError.type
    );
    setStringInDoc(
      doc,
      ['disabled-image-generation-tool-error', 'code'],
      values.disabledImageGenerationToolError.code
    );
    deleteIfMapEmpty(doc, ['disabled-image-generation-tool-error']);
  }
  setBooleanInDoc(doc, ['ws-auth'], values.wsAuth);

  if (docHas(doc, ['quota-exceeded', 'antigravity-credits']) || !values.quotaAntigravityCredits) {
    ensureMapInDoc(doc, ['quota-exceeded']);
    doc.setIn(['quota-exceeded', 'antigravity-credits'], values.quotaAntigravityCredits);
    deleteIfMapEmpty(doc, ['quota-exceeded']);
  }

  const authMaintenanceDefaults = DEFAULT_VISUAL_VALUES.authMaintenance;
  const authMaintenanceDefined =
    docHas(doc, ['auth-maintenance']) ||
    values.authMaintenance.enable !== authMaintenanceDefaults.enable ||
    values.authMaintenance.scanIntervalSeconds !== authMaintenanceDefaults.scanIntervalSeconds ||
    values.authMaintenance.deleteIntervalSeconds !==
      authMaintenanceDefaults.deleteIntervalSeconds ||
    values.authMaintenance.deleteStatusCodes !== authMaintenanceDefaults.deleteStatusCodes ||
    values.authMaintenance.deleteQuotaExceeded !== authMaintenanceDefaults.deleteQuotaExceeded ||
    values.authMaintenance.quotaStrikeThreshold !== authMaintenanceDefaults.quotaStrikeThreshold ||
    values.authMaintenance.disableQuotaExceeded !== authMaintenanceDefaults.disableQuotaExceeded ||
    values.authMaintenance.disableQuotaStrikeThreshold !==
      authMaintenanceDefaults.disableQuotaStrikeThreshold;
  if (authMaintenanceDefined) {
    ensureMapInDoc(doc, ['auth-maintenance']);
    doc.setIn(['auth-maintenance', 'enable'], values.authMaintenance.enable);
    setIntFromStringInDoc(
      doc,
      ['auth-maintenance', 'scan-interval-seconds'],
      values.authMaintenance.scanIntervalSeconds
    );
    setIntFromStringInDoc(
      doc,
      ['auth-maintenance', 'delete-interval-seconds'],
      values.authMaintenance.deleteIntervalSeconds
    );
    setIntListFromTextInDoc(
      doc,
      ['auth-maintenance', 'delete-status-codes'],
      values.authMaintenance.deleteStatusCodes
    );
    doc.setIn(
      ['auth-maintenance', 'delete-quota-exceeded'],
      values.authMaintenance.deleteQuotaExceeded
    );
    setIntFromStringInDoc(
      doc,
      ['auth-maintenance', 'quota-strike-threshold'],
      values.authMaintenance.quotaStrikeThreshold
    );
    doc.setIn(
      ['auth-maintenance', 'disable-quota-exceeded'],
      values.authMaintenance.disableQuotaExceeded
    );
    setIntFromStringInDoc(
      doc,
      ['auth-maintenance', 'disable-quota-strike-threshold'],
      values.authMaintenance.disableQuotaStrikeThreshold
    );
    deleteIfMapEmpty(doc, ['auth-maintenance']);
  }
}
