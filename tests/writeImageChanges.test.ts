import { expect, test } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { readVisualDocument } from '@/features/config/document/read';
import { getNextDirtyFields } from '@/features/config/document/dirty';
import { writeImages } from '@/features/config/document/writeImages';
import type { VisualConfigValues } from '@/types/visualConfig';

function edit(source: string, change: (values: VisualConfigValues) => void, currentYaml = source) {
  const baselineValues = readVisualDocument(source);
  const values = structuredClone(baselineValues);
  change(values);
  const dirtyFields = getNextDirtyFields(new Set(), values, values, baselineValues);
  const doc = parseDocument(currentYaml, { intAsBigInt: true });
  writeImages({ doc, currentYaml, values, baselineValues, dirtyFields });
  return doc.toString();
}

test('leaves the entire images subtree alone for unrelated changes', () => {
  const source = `# keep
images:
  streamFlushIntervalMS: 0 # explicit
  image-model: ""
  enable-stream-flush: false
  chatgptWeb:
    reasoningMode: LOW
    future: true
  native:
    edits: {}
`;
  expect(
    edit(source, (v) => {
      v.debug = !v.debug;
    })
  ).toBe(source);
});

test('adds only a changed image leaf and preserves false and zero', () => {
  const source = 'port: 8317\n';
  const saved = edit(source, (v) => {
    v.images.enableStreamFlush = false;
    v.chatgptWebImageAdmissionQueueSize = '0';
  });
  expect(parse(saved).images).toEqual({
    'enable-stream-flush': false,
    'chatgpt-web': { 'admission-queue-size': 0 },
  });
});

test('migrates only the edited Web alias, keeping comments and newer sibling values', () => {
  const source = `images:
  # Web settings
  chatgptWeb:
    maxInFlight: 3 # capacity
    pollConcurrency: 10
    unknown: false
`;
  const current = source.replace('pollConcurrency: 10', 'pollConcurrency: 22');
  const saved = edit(
    source,
    (v) => {
      v.chatgptWebImageMaxInFlight = '4';
    },
    current
  );
  expect(saved).toBe(
    current.replace('chatgptWeb:', 'chatgpt-web:').replace('maxInFlight: 3', 'max-in-flight: 4')
  );
});

test('edits only the changed native endpoint fields and preserves an explicit empty list', () => {
  const source = `images:
  native:
    generations:
      enabled: false # local
      models: [ custom ]
    edits:
      paramRules: [ old ]
      future: 0
`;
  const current = source.replace('custom', 'newer');
  const saved = edit(
    source,
    (v) => {
      v.images.native.edits.paramRules = [];
    },
    current
  );
  expect(parse(saved).images).toEqual({
    native: {
      generations: { enabled: false, models: ['newer'] },
      edits: { 'param-rules': [], future: 0 },
    },
  });
  expect(saved).toContain('# local');
});

test('patches output formats by model without overwriting concurrent entries or normalized aliases', () => {
  const source = `images:
  chatgpt-web:
    model-output-formats:
      Demo: [ JPG ] # original spelling
      removed: [ png ]
`;
  const current = source.replace('JPG', 'jpeg') + '      concurrent: [ gif ]\n';
  const saved = edit(
    source,
    (v) => {
      delete v.chatgptWebModelOutputFormats.removed;
      v.chatgptWebModelOutputFormats.added = ['webp'];
    },
    current
  );
  expect(saved).toContain('Demo: [ jpeg ] # original spelling');
  expect(parse(saved).images['chatgpt-web']['model-output-formats']).toEqual({
    Demo: ['jpeg'],
    concurrent: ['gif'],
    added: ['webp'],
  });
});

test('clearing the last optional numeric override leaves no empty parent maps', () => {
  const source = 'port: 8317\nimages:\n  chatgpt-web:\n    gifAspectRatioMaxErrorPercent: 1.5\n';
  expect(
    edit(source, (v) => {
      v.chatgptWebGIFAspectRatioMaxErrorPercent = '';
    })
  ).toBe('port: 8317\n');
});

test('enabling one native endpoint does not materialize its default models or its sibling', () => {
  const saved = edit('port: 8317\n', (v) => {
    v.images.native.generations.enabled = true;
  });
  expect(parse(saved).images).toEqual({ native: { generations: { enabled: true } } });
});

test('edits legacy lists in place without migrating neighboring override settings', () => {
  const source = `images:
  imageModels: [ old ] # keep aliases
  override-unsupported-params: true
  streamFlushIntervalMS: 33
`;
  const saved = edit(source, (v) => {
    v.images.imageModels = [' next ', 'NEXT'];
    v.images.overrideInputFidelity = false;
  });
  expect(saved).toContain('image-models: [ next ] # keep aliases');
  expect(parse(saved).images).toEqual({
    'image-models': ['next'],
    'override-unsupported-params': true,
    'override-input-fidelity': false,
    streamFlushIntervalMS: 33,
  });
});

test('resetting a native image allowlist follows server defaults without replacing the other endpoint', () => {
  const saved = edit(`images:
  native:
    generations:
      enabled: true
      models: [gpt-image-2, gpt-image-1.5]
      param-rules: ["n=1"]
    edits:
      models: [private-model]
`, (v) => {
    v.images.native.generations.models = [];
  });
  expect(parse(saved).images.native).toEqual({
    generations: { enabled: true, models: [], 'param-rules': ['n=1'] },
    edits: { models: ['private-model'] },
  });
});
