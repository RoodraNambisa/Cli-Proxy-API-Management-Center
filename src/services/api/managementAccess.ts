import i18n from 'i18next';

export const MANAGEMENT_IP_BANNED = 'management_ip_banned';

// Servers predating the structured code only returned a rounded Go duration.
function legacyDelay(message: unknown) {
  if (typeof message !== 'string') return;
  const match =
    /^IP banned due to too many failed attempts\. Try again in (?:(\d{1,2})m)?(\d{1,2})s$/.exec(
      message
    );
  if (!match || Number(match[2]) >= 60) return;
  return Math.max(1, Number(match[1] ?? 0) * 60 + Number(match[2]));
}

export function managementBanMessage(data: Record<string, unknown> | null) {
  const wait = data?.code === MANAGEMENT_IP_BANNED ? data.retry_after : legacyDelay(data?.error);
  if (typeof wait !== 'number' || !Number.isInteger(wait) || wait < 1 || wait > 86400) return;
  // An absolute local time also works for a message that stays on screen.
  const time = new Date(Date.now() + wait * 1000).toLocaleTimeString(i18n.language, {
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return i18n.t('login.management_ip_banned', {
    time,
    defaultValue: 'Too many failed management key checks for this IP. Try again after {{time}}.',
  });
}

export function managementRestriction(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === MANAGEMENT_IP_BANNED
    ? error.message
    : undefined;
}
