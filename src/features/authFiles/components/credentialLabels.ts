import type { AuthFileItem } from '@/types';

export const shortCredentialId = (id = '') => (id.length > 8 ? '…' + id.slice(-6) : id);

// Some runtime entries put the index or a generated ID in the name field.
export function readableName(value?: string, index?: string | null) {
  const name = value?.trim() || '';
  if ((name.length > 8 && name === index) || /^(?:.*:)?[a-f\d-]{12,}$/i.test(name)) return '';
  return name;
}

export function credentialLabel(file: AuthFileItem, provider: string, index?: string | null) {
  const display = readableName(file.display_name, index);
  if (file.config_ref || file.entry_kind === 'api') {
    const parent = readableName(file.config_ref?.parent_name, index);
    return (/-apikey$/i.test(display) && parent) || display || parent || provider;
  }
  return (
    readableName(file.name, index) ||
    file.email?.trim() ||
    file.user_name?.trim() ||
    display ||
    provider
  );
}

// Only compare the visible choices. Hints are presentation only, never selection keys.
export function credentialHints(entries: { label: string; id: string; description?: string }[]) {
  const groups = new Map<string, number[]>();
  const hints = entries.map(({ label }, position) => {
    const group = groups.get(label) ?? [];
    group.push(position);
    groups.set(label, group);
    return '';
  });
  for (const positions of groups.values()) {
    if (positions.length < 2) continue;
    const group = positions.map((i) => entries[i]);
    const candidates = [
      group.map(({ description }) => description || ''),
      group.map(({ id }) => shortCredentialId(id)),
      group.map(({ id }) => (id.length > 8 ? id.slice(0, 4) + '…' + id.slice(-4) : id)),
    ];
    const distinct = candidates.find(
      (values) => !values.includes('') && new Set(values).size === values.length
    );
    positions.forEach((position, i) => {
      hints[position] = distinct?.[i] || '#' + (i + 1);
    });
  }
  return hints;
}
