import { isScalar } from 'yaml';
import { logPolicyNode, readLogInteger } from './logPolicyYaml';
import { parseConfigHead } from './stream';
import { parseBooleanValue } from './yaml';

function requestLogPolicy(source: string, supported: boolean) {
  try {
    const { doc } = parseConfigHead(source);
    const enabled = (key: string) => {
      const node = logPolicyNode(doc, key);
      return isScalar(node) && parseBooleanValue(node.value);
    };
    if (!enabled('request-log')) return null;
    // Only canonical keys activate directory cleanup. The error file count is independent.
    const limits = ['logs-max-total-size-mb', 'logs-retention-days'];
    if (supported)
      limits.push('request-log-retention.max-total-size-mb', 'request-log-retention.days');
    if (limits.some((path) => (readLogInteger(doc, path) ?? 0) > 0)) return null;
    return { commercial: enabled('commercial-mode') };
  } catch {
    // The source editor can repair an invalid previous document.
    return null;
  }
}

export function needsRequestLogConfirmation(
  original: string,
  modified: string,
  supported: boolean
) {
  const next = requestLogPolicy(modified, supported);
  if (!next) return false;
  const previous = requestLogPolicy(original, supported);
  return !previous || (previous.commercial && !next.commercial);
}
