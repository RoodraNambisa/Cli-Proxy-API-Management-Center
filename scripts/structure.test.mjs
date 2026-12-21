import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { isSource, scan, regressions } from './structure.mjs';

test('checks the runtime code only and reports malformed TSX', () => {
  assert.ok(isSource('src/edit.tsx'));
  for (const path of [
    'src/feature.test.ts',
    'src/a.spec.tsx',
    'src/env.d.ts',
    'src/__tests__/view.ts',
    'src/style.scss',
  ])
    assert.ok(!isSource(path));
  assert.equal(scan('src/a.ts', '// @generated\n' + '\n'.repeat(1200)).files, 0);
  assert.throws(() => scan('src/a.tsx', 'const a = <div>'), /src\/a.tsx/);
});

test('counts nested callbacks separately and locates arrow functions', () => {
  const part = 'if (a && b) render();\n'.repeat(40);
  const report = scan(
    'src/page.tsx',
    'const Page=()=>{\n' + part + 'items.map(()=>{\n' + part + '});\nreturn <div/>;}'
  );
  assert.equal(report.functions, 2);
  assert.deepEqual(
    report.findings.map((row) => [row.name, row.line, row.value]),
    [
      ['Page.(callback)', 42, 81],
      ['Page', 1, 81],
    ]
  );
});

test('a shrinking method or local function cannot hide a new hotspot in another scope', () => {
  const body = 'if (ready) draw();\n';
  const findings = (left, right) =>
    scan(
      'src/pair.ts',
      `class A { render() { ${body.repeat(left)} } }
       class B { render() { ${body.repeat(right)} } }
       function first() { const validate = () => { ${body.repeat(left)} }; }
       function second() { const validate = () => { ${body.repeat(right)} }; }`
    ).findings;
  const base = findings(85, 1);
  const next = findings(1, 80);
  assert.deepEqual(
    regressions(next, base).map(({ name, value }) => [name, value]),
    [
      ['B.render', 81],
      ['second.validate', 81],
    ]
  );
  assert.deepEqual(regressions(findings(80, 1), base), []);
});

test('qualifies object methods and constructors without counting their containers', () => {
  const body = 'if (ready && enabled) draw();\n'.repeat(40);
  const report = scan(
    'src/actions.ts',
    `namespace UI {
       const actions = { draw() { ${body} } };
       const Panel = class { constructor() { ${body} } };
     }`
  );
  assert.equal(report.functions, 2);
  assert.deepEqual(
    report.findings.map((row) => row.name),
    ['UI.actions.draw', 'UI.Panel.constructor']
  );
});

test('tracks direct useCallback bindings separately from anonymous callbacks', () => {
  const body = 'if (ready) draw();\n';
  const findings = (load, save) =>
    scan(
      'src/panel.tsx',
      `function Panel() {
        const load = useCallback(async () => { ${body.repeat(load)} }, []);
        const save = React.useCallback(() => { ${body.repeat(save)} }, []);
        const rows = items.map(() => { ${body.repeat(80)} });
      }`
    ).findings;
  const base = findings(85, 1);
  assert.deepEqual(
    base.map((row) => row.name),
    ['Panel.load', 'Panel.(callback)']
  );
  const changes = regressions(findings(1, 80), base);
  assert.deepEqual(
    changes.map((row) => row.name),
    ['Panel.save']
  );
  assert.deepEqual(regressions(findings(80, 1), base), []);
});

test('uses separate baselines for repeated names, files and metrics', () => {
  const row = (value, metric = 'function lines', file = 'src/a.ts') => ({
    value,
    file,
    metric,
    name: 'f.(callback)',
    line: 1,
  });
  const base = [row(350), row(310)];
  const current = [
    row(325),
    row(315),
    row(80, 'branch score'),
    row(305, 'function lines', 'src/b.ts'),
  ];
  assert.deepEqual(
    regressions(current, base),
    current.slice(1).sort((a, b) => b.value - a.value)
  );
  assert.deepEqual(regressions([row(300), row(330)], base), []);
});

test('check fails at the limit even without a Git baseline, reporting stays opt-in', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'cpa-structure-'));
  const script = join(process.cwd(), 'scripts/structure.mjs');
  const check = (...args) => spawnSync(process.execPath, [script, ...args], { cwd }).status;
  try {
    mkdirSync(join(cwd, 'src'));
    assert.equal(check('--check'), 0);
    writeFileSync(join(cwd, 'src', 'file.ts'), '// pad\n'.repeat(1000));
    assert.equal(check(), 0);
    assert.equal(check('--check'), 1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('applies the lower branch threshold only to long functions', () => {
  function metrics(lines, score) {
    const body = 'if (a) work();\n'.repeat(score - 1) + '// padding\n'.repeat(lines - score - 1);
    return scan('src/fixture.ts', 'function sample(a:boolean){\n' + body + '}\n').findings.map(
      ({ metric, value }) => [metric, value]
    );
  }
  assert.deepEqual(metrics(199, 40), []);
  assert.deepEqual(metrics(200, 39), []);
  assert.deepEqual(metrics(200, 40), [['long function branch score', 40]]);
  assert.deepEqual(metrics(222, 79), [['long function branch score', 79]]);
  assert.deepEqual(metrics(200, 80), [['branch score', 80]]);
});

test('measures stylesheet lines without parsing Sass as TypeScript', () => {
  const file = 'src/feature/_controls.scss';
  const rule = '.row { color: $accent; }';
  for (const separator of ['\n', '\r\n']) {
    const below = (rule + separator).repeat(999);
    assert.deepEqual(scan(file, below), { files: 1, functions: 0, findings: [] });
    for (const last of [rule, rule + separator]) {
      assert.deepEqual(scan(file, below + last).findings, [
        { file, name: '', metric: 'file lines', line: 1, value: 1000 },
      ]);
    }
  }
});
