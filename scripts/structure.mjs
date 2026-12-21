// Run from the repository root. Comparing to a ref only flags new or growing hotspots.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import ts from 'typescript';

const fileLimit = 1000;
const functionLimit = 300;
const branchLimit = 80;
const longFunctionLines = 200;
const longBranchLimit = 40;
const longBranchMetric = 'long function branch score';
const logical = new Set([
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

export function isSource(path) {
  return (
    /\.[tj]sx?$/.test(path) &&
    !/\.(test|spec|d)\.[tj]sx?$|\/(__tests__|testdata|node_modules)\//.test(path)
  );
}

function isStyle(file) {
  return /\.(css|scss)$/.test(file) && !/\/(__tests__|testdata|node_modules)\//.test(file);
}

function addsBranch(node) {
  return (
    ts.isIfStatement(node) ||
    ts.isIterationStatement(node, false) ||
    ts.isCaseClause(node) ||
    ts.isCatchClause(node) ||
    ts.isConditionalExpression(node) ||
    (ts.isBinaryExpression(node) && logical.has(node.operatorToken.kind))
  );
}

function callbackBinding(node) {
  const call = node.parent;
  if (!ts.isCallExpression(call) || call.arguments[0] !== node) return;
  const binding = call.parent;
  if (!ts.isVariableDeclaration(binding) || !ts.isIdentifier(binding.name)) return;
  const hook = call.expression;
  if (
    (ts.isIdentifier(hook) && hook.text === 'useCallback') ||
    (ts.isPropertyAccessExpression(hook) &&
      ts.isIdentifier(hook.expression) &&
      hook.expression.text === 'React' &&
      hook.name.text === 'useCallback')
  )
    return binding.name.text;
}

function scopedName(node, parent) {
  const name = ts.isConstructorDeclaration(node)
    ? 'constructor'
    : callbackBinding(node) || node.name?.getText() || node.parent.name?.getText();
  if (!name || name.length > 100 || name.includes('\n'))
    return ts.isFunctionLike(node) ? parent + '.(callback)' : parent;
  return parent ? parent + '.' + name : name;
}

export function scan(file, source) {
  const report = { files: 0, functions: 0, findings: [] };
  if (/^\/\/.*@generated/.test(source)) return report;
  if (isStyle(file)) {
    // Styles participate only in the file budget. Vite validates Sass syntax.
    const size = source.length
      ? source.split(/\r\n|\r|\n/).length - Number(/[\r\n]$/.test(source))
      : 0;
    report.files++;
    if (size >= fileLimit)
      report.findings.push({ file, name: '', metric: 'file lines', line: 1, value: size });
    return report;
  }
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const line = (pos) => tree.getLineAndCharacterOfPosition(pos).line + 1;
  const invalid = tree.parseDiagnostics[0];
  if (invalid)
    throw new Error(
      file +
        ':' +
        line(invalid.start ?? 0) +
        ' ' +
        ts.flattenDiagnosticMessageText(invalid.messageText, ' ')
    );
  report.files++;
  const size = line(Math.max(0, source.length - 1));
  if (size >= fileLimit)
    report.findings.push({ file, name: '', metric: 'file lines', line: 1, value: size });
  function walk(root, parent) {
    let score = 1;
    function visit(node, scope = parent) {
      if (ts.isFunctionLike(node) && node.body) {
        walk(node, scopedName(node, scope));
        return;
      }
      if (addsBranch(node)) score++;
      // Named containers qualify their methods without counting as functions.
      const owner =
        ts.isClassLike(node) || ts.isObjectLiteralExpression(node) || ts.isModuleDeclaration(node)
          ? scopedName(node, scope)
          : scope;
      ts.forEachChild(node, (child) => visit(child, owner));
    }
    ts.forEachChild(root, visit);
    if (!parent) return;
    report.functions++;
    const start = line(root.getStart());
    const span = line(root.end) - start + 1;
    const location = { file, name: parent, line: start };
    if (span >= functionLimit)
      report.findings.push({ ...location, metric: 'function lines', value: span });
    if (score >= branchLimit)
      report.findings.push({ ...location, metric: 'branch score', value: score });
    else if (span >= longFunctionLines && score >= longBranchLimit)
      report.findings.push({ ...location, metric: longBranchMetric, value: score });
  }
  walk(tree, '');
  return report;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function previousFindings(base, findings) {
  const revision = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim();
  const existing = new Set(
    git('ls-tree', '-r', '-z', '--name-only', revision, '--', 'src').split('\0')
  );
  const files = new Set(findings.map((row) => row.file));
  return [...files]
    .filter((file) => existing.has(file))
    .flatMap((file) => scan(file, git('cat-file', 'blob', revision + ':' + file)).findings);
}

// Match repeated callback names by descending size, independently for each metric.
export function regressions(current, base) {
  const key = ({ file, name, metric }) => JSON.stringify([file, name, metric]);
  const allowance = new Map();
  for (const row of base) {
    const id = key(row);
    if (!allowance.has(id)) allowance.set(id, []);
    allowance.get(id).push(row.value);
  }
  for (const values of allowance.values()) values.sort((a, b) => a - b);
  return [...current]
    .sort((a, b) => b.value - a.value)
    .filter((row) => {
      const values = allowance.get(key(row));
      if (!values?.length || row.value > values.at(-1)) return true;
      values.pop();
      return false;
    });
}

function run(base, top, check) {
  let files = 0,
    styles = 0,
    functions = 0;
  const findings = [];
  for (const entry of readdirSync('src', { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = relative('.', entry.parentPath + '/' + entry.name)
      .split(sep)
      .join('/');
    if (!isSource(file) && !isStyle(file)) continue;
    const report = scan(file, readFileSync(file, 'utf8'));
    if (isStyle(file)) styles += report.files;
    else files += report.files;
    functions += report.functions;
    findings.push(...report.findings);
  }
  const rows = regressions(findings, base ? previousFindings(base, findings) : []);
  console.log(
    files +
      ' code files, ' +
      styles +
      ' style files, ' +
      functions +
      ' functions. Thresholds: ' +
      fileLimit +
      ' file lines, ' +
      functionLimit +
      ' function lines, ' +
      branchLimit +
      ` branch score, ${longBranchLimit} branch score for functions of ${longFunctionLines}+ lines.`
  );
  if (base) console.log('New or larger since ' + base + ': ' + rows.length);
  for (const metric of ['file lines', 'function lines', 'branch score', longBranchMetric]) {
    const group = rows.filter((row) => row.metric === metric);
    for (const row of group.slice(0, top || undefined)) {
      console.log(
        metric.padEnd(14),
        String(row.value).padStart(5),
        row.file + ':' + row.line,
        row.name
      );
    }
    console.log(metric + ': ' + group.length + ' findings');
  }
  if ((base || check) && rows.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({
      options: {
        base: { type: 'string' },
        top: { type: 'string', default: '10' },
        check: { type: 'boolean' },
      },
    });
    if (!/^\d+$/.test(values.top)) throw new Error('--top expects a nonnegative integer');
    run(values.base, Number(values.top), values.check);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
