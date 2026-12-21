import {
  directions,
  type Direction,
  type Filters,
  type Kind,
  type Maxima,
  type Section,
  type Start,
} from '@/domain/requestCapture/types';

export const presets: Record<'metadata' | 'compare' | 'bodies', Kind[]> = {
  metadata: [],
  compare: ['client.request.body', 'upstream.request.body'],
  bodies: directions.map((direction): Kind => `${direction}.body`),
};
export const partKind = (direction: Direction, section: Section): Kind => `${direction}.${section}`;
export const hasResponse = (parts: Kind[]) => parts.some((kind) => kind.endsWith('response.body'));

const secretPrefix = /^(?:sk-|rk-|pk-|bearer[._-]|gh[pousr]_|eyJ[^.]*\.)/i;
export const validRequestId = (id: string) =>
  /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !/^[a-f0-9]{64}$/i.test(id) && !secretPrefix.test(id);
const validModel = (name: string) => /^[^\s,?#&=]{1,256}$/.test(name) && !secretPrefix.test(name);
export const validKeyRef = (id: string) => /^[0-9a-f]{32}$/.test(id);
export const validCredential = (id: string) =>
  /^[\w.:-]{1,128}$/.test(id) && !secretPrefix.test(id);

export function prefill(search: string) {
  const params = new URLSearchParams(search);
  const read = (name: string, valid: (s: string) => boolean) => {
    const value = params.get(name)?.trim() ?? '';
    return params.get('tab') === 'capture' && valid(value) ? value : '';
  };
  return {
    model: read('model', validModel),
    authIndex: read('auth_index', validCredential),
    requestId: read('request_id', validRequestId),
  };
}
export type Prefill = ReturnType<typeof prefill>;

export const numberFields = {
  duration_seconds: { initial: 300, min: 1 },
  retention_seconds: { initial: 600, min: 1 },
  memory_mib: { initial: 1024, min: 1 },
  records: { initial: 100, min: 1 },
  record_kib: { initial: 0, min: 0 },
  in_flight: { initial: 0, min: 0 },
} as const;
export type NumberField = keyof typeof numberFields;
export type FilterField = Exclude<keyof Filters, 'outcome'>;
export type FormValues = Record<NumberField | FilterField, string> &
  Pick<Start, 'mode' | 'parts' | 'stream_events'> &
  Pick<Filters, 'outcome'>;

export function maximum(field: NumberField, limits: Maxima, memoryMiB = limits.max_memory_mib) {
  const max = limits[`max_${field}`];
  // Zero delegates to the server. Explicit sizes must satisfy both limits.
  if (field === 'record_kib') return Math.min(memoryMiB * 1024, max > 0 ? max : Infinity);
  if (field === 'in_flight') return Math.min(100000, max > 0 ? max : Infinity);
  return max > 0 ? max : undefined;
}

export function defaults(limits: Maxima, seed: Prefill): FormValues {
  const value = (field: NumberField) =>
    String(Math.min(numberFields[field].initial, maximum(field, limits) ?? Infinity));
  return {
    mode: 'next',
    outcome: 'any',
    client_models: seed.model,
    upstream_models: '',
    credential_refs: seed.authIndex,
    key_refs: '',
    paths: '',
    parts: [],
    stream_events: false,
    duration_seconds: value('duration_seconds'),
    retention_seconds: value('retention_seconds'),
    memory_mib: value('memory_mib'),
    records: value('records'),
    record_kib: value('record_kib'),
    in_flight: value('in_flight'),
  };
}

const split = (text: string) =>
  Array.from(
    new Set(
      text
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
const validators: Record<FilterField, (value: string) => boolean> = {
  client_models: validModel,
  upstream_models: validModel,
  credential_refs: validCredential,
  key_refs: validKeyRef,
  paths: (path) => /^\/(?!\/)[^?#\s]*$/.test(path),
};

export function invalidField(form: FormValues, limits: Maxima) {
  for (const field of Object.keys(numberFields) as NumberField[]) {
    const value = Number(form[field]);
    if (
      !/^\d+$/.test(form[field]) ||
      !Number.isSafeInteger(value) ||
      value < numberFields[field].min ||
      value > (maximum(field, limits, Number(form.memory_mib)) ?? Infinity)
    )
      return field;
  }
  for (const field of Object.keys(validators) as FilterField[]) {
    const values = split(form[field]);
    if ((form[field].trim() && !values.length) || !values.every(validators[field])) return field;
  }
}

export function startRequest(form: FormValues): Start {
  return {
    mode: form.mode,
    duration_seconds: Number(form.duration_seconds),
    retention_seconds: Number(form.retention_seconds),
    filters: {
      outcome: form.outcome,
      client_models: split(form.client_models),
      upstream_models: split(form.upstream_models),
      paths: split(form.paths),
      credential_refs: split(form.credential_refs),
      key_refs: split(form.key_refs),
    },
    parts: form.parts,
    stream_events: hasResponse(form.parts) && form.stream_events,
    limits: {
      memory_mib: Number(form.memory_mib),
      records: Number(form.records),
      record_kib: Number(form.record_kib),
      in_flight: Number(form.in_flight),
    },
  };
}
