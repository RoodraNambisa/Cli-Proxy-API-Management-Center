// Synchronous runtime cycles and architectural dependencies use different graphs.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { featureGraph, violations } from './import-boundaries.mjs';
import { isSource } from './structure.mjs';

export function runtimeImports(file, source, options) {
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      ...options,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      noEmit: false,
    },
  });
  const emitted = ts.createSourceFile('emitted.jsx', outputText, ts.ScriptTarget.Latest);
  return emitted.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
    const path = statement.moduleSpecifier;
    return path && ts.isStringLiteral(path) ? [path.text] : [];
  });
}

export function cycles(edges) {
  const visited = new Set();
  const stack = [];
  const active = new Map();
  const found = [];
  function visit(file) {
    if (active.has(file)) {
      found.push([...stack.slice(active.get(file)), file]);
      return;
    }
    if (visited.has(file)) return;
    visited.add(file);
    active.set(file, stack.length);
    stack.push(file);
    for (const dependency of edges.get(file) ?? []) visit(dependency);
    stack.pop();
    active.delete(file);
  }
  for (const file of edges.keys()) visit(file);
  return found;
}

export function declaredImports(file, source) {
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const names = new Set();
  function visit(node) {
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier;
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      specifier = node.argument.literal;
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0];
    } else if (ts.isExternalModuleReference(node)) {
      specifier = node.expression;
    }
    if (specifier && ts.isStringLiteralLike(specifier)) names.add(specifier.text);
    ts.forEachChild(node, visit);
  }
  visit(root);
  return names;
}

export function dependencies(root = process.cwd()) {
  const config = resolve(root, 'tsconfig.json');
  const { config: raw, error } = ts.readConfigFile(config, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  const { options, fileNames, errors } = ts.parseJsonConfigFileContent(raw, ts.sys, root);
  if (errors.length) throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, '\n'));
  const files = new Set(fileNames.filter(isSource));
  if (!files.size) throw new Error('No production modules found');
  const cache = ts.createModuleResolutionCache(root, (name) => name, options);
  const path = (file) => relative(root, file).split(sep).join('/');
  const runtime = new Map();
  const all = new Map();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const emitted = new Set(runtimeImports(file, text, options));
    const declared = declaredImports(file, text);
    const links = new Set();
    const loaded = new Set();
    for (const id of new Set([...emitted, ...declared])) {
      const target = ts.resolveModuleName(id, file, options, ts.sys, cache).resolvedModule;
      if (target && files.has(target.resolvedFileName)) {
        const name = path(target.resolvedFileName);
        if (emitted.has(id)) loaded.add(name);
        links.add(name);
      } else if (id.startsWith('.') || id.startsWith('@/')) {
        // Style and asset imports can also point back into a page.
        links.add(
          path(id.startsWith('@/') ? resolve(root, 'src', id.slice(2)) : resolve(dirname(file), id))
        );
      } else {
        links.add(id);
      }
    }
    runtime.set(path(file), loaded);
    all.set(path(file), links);
  }
  return { runtime, all };
}

export function analyze({ runtime, all }) {
  const { edges, witnesses } = featureGraph(all);
  const circular = cycles(runtime);
  const loops = cycles(edges);
  const issues = violations(all, runtime);
  for (const path of circular) issues.push('Runtime cycle: ' + path.join(' -> '));
  for (const loop of loops) {
    issues.push('Feature cycle: ' + loop.join(' -> '));
    for (let i = 1; i < loop.length; i++) {
      issues.push(
        '  ' +
          witnesses
            .get(loop[i - 1])
            .get(loop[i])
            .join(' -> ')
      );
    }
  }
  return {
    modules: all.size,
    features: edges.size,
    runtimeCycles: circular.length,
    // Informational. Local type-only and lazy cycles can be intentional.
    declaredCycles: cycles(all),
    featureCycles: loops.length,
    issues,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { modules, features, runtimeCycles, declaredCycles, featureCycles, issues } =
    analyze(dependencies());
  console.log(
    modules +
      ' modules, ' +
      features +
      ' features, ' +
      runtimeCycles +
      ' runtime cycles, ' +
      declaredCycles.length +
      ' cycles including types and lazy imports, ' +
      featureCycles +
      ' feature cycles, ' +
      issues.length +
      ' diagnostics'
  );
  for (const cycle of declaredCycles) console.log('Declared cycle: ' + cycle.join(' -> '));
  for (const issue of issues) console.error(issue);
  if (issues.length) process.exitCode = 1;
}
