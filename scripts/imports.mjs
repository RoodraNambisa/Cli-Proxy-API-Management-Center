// Check the imports emitted for the client. Ignore type-only references,
// code-split imports, styles and workers running in their own module graph.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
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

function dependencies() {
  const config = resolve('tsconfig.json');
  const { config: raw, error } = ts.readConfigFile(config, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  const { options, fileNames, errors } = ts.parseJsonConfigFileContent(
    raw,
    ts.sys,
    dirname(config)
  );
  if (errors.length) throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, '\n'));
  const files = new Set(fileNames.filter(isSource));
  const cache = ts.createModuleResolutionCache(process.cwd(), (name) => name, options);
  const graph = new Map();
  for (const file of files) {
    const links = new Set();
    for (const id of runtimeImports(file, readFileSync(file, 'utf8'), options)) {
      const resolved = ts.resolveModuleName(id, file, options, ts.sys, cache).resolvedModule;
      if (files.has(resolved?.resolvedFileName)) links.add(resolved.resolvedFileName);
    }
    graph.set(file, links);
  }
  if (!graph.size) throw new Error('No production modules found');
  return graph;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const graph = dependencies();
  const found = cycles(graph);
  console.log(`${graph.size} modules, ${found.length} circular import paths`);
  for (const path of found) console.error(path.map((f) => relative('.', f)).join(' -> '));
  if (found.length) process.exitCode = 1;
}
