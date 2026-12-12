import type { ModelThinking } from '@/types/modelThinking';
import { areModelThinkingEqual } from '@/utils/modelThinking';

export function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function areKeyValueEntriesEqual(
  a: readonly { key: string; value: string }[],
  b: readonly { key: string; value: string }[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (left.key !== right.key || left.value !== right.value) return false;
  }
  return true;
}

export function areModelEntriesEqual(
  a: readonly { name: string; alias: string; displayName?: string; maxContextLength?: number; thinking?: ModelThinking; 'support-configuration-update'?: boolean; isCompat?: boolean; inputModalities?: readonly string[] }[],
  b: readonly { name: string; alias: string; displayName?: string; maxContextLength?: number; thinking?: ModelThinking; 'support-configuration-update'?: boolean; isCompat?: boolean; inputModalities?: readonly string[] }[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (left.name !== right.name || left.alias !== right.alias || (left.displayName ?? '') !== (right.displayName ?? '')) return false;
    if ((left.maxContextLength ?? 0) !== (right.maxContextLength ?? 0)) return false;
    if (!areStringArraysEqual(left.inputModalities ?? [], right.inputModalities ?? [])) return false;
    if (!areModelThinkingEqual(left.thinking, right.thinking)) return false;
    if (Boolean(left['support-configuration-update']) !== Boolean(right['support-configuration-update'])) return false;
    if ((left.isCompat === true) !== (right.isCompat === true)) return false;
  }
  return true;
}
