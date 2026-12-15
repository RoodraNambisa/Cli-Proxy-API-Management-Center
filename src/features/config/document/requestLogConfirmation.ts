import { legacyStorage, type StorageDefaults } from '../observabilityDefaults';
import { isScalar } from 'yaml';
import { logPolicyNode, readLogInteger } from './logPolicyYaml';
import { parseConfigHead } from './stream';
import { parseBooleanValue } from './yaml';

function requestLogPolicy(source: string, supported: boolean, defaults: StorageDefaults) {
  try {
    const { doc } = parseConfigHead(source);
    const enabled = (key: string) => {
      const node = logPolicyNode(doc, key);
      return isScalar(node) && parseBooleanValue(node.value);
    };
    if (!enabled('request-log')) return null;
    // Only canonical keys activate directory cleanup. The error file count is independent.
    const limits: [string, number][] = [
      ['logs-max-total-size-mb', defaults.logsMaxTotalSizeMb],
      ['logs-retention-days', defaults.logsRetentionDays],
    ];
    if (supported)
      limits.push(
        ['request-log-retention.max-total-size-mb', defaults.requestLogRetentionMaxTotalSizeMb],
        ['request-log-retention.days', defaults.requestLogRetentionDays]
      );
    if (
      limits.some(([path, fallback]) => {
        const value = readLogInteger(doc, path);
        return (value === undefined ? fallback : (value ?? 0)) > 0;
      })
    )
      return null;
    return { commercial: enabled('commercial-mode') };
  } catch {
    // The source editor can repair an invalid previous document.
    return null;
  }
}

export function needsRequestLogConfirmation(
  original: string,
  modified: string,
  supported: boolean,
  defaults = legacyStorage
) {
  const next = requestLogPolicy(modified, supported, defaults);
  if (!next) return false;
  const previous = requestLogPolicy(original, supported, defaults);
  return !previous || (previous.commercial && !next.commercial);
}
