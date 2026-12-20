// Compare the management client's statically resolvable calls against the
// server's route inventory. This check never contacts a running server.
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { isSource } from './structure.mjs';

export function readRoutes(source) {
  const routes = [];
  for (const line of source.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(' ');
    if (parts.length !== 3 || !parts[1].startsWith('/'))
      throw new Error('Invalid management route: ' + line);
    const [method, path, id] = parts;
    routes.push({ method, path, id, segments: path.split('/') });
  }
  if (!routes.length) throw new Error('Empty management contract');
  // Prefer registered literals over parameters and catch-all routes.
  const weight = (segment) => (segment.startsWith('*') ? 0 : segment.startsWith(':') ? 1 : 2);
  return routes.sort((a, b) => {
    for (let i = 0; i < Math.min(a.segments.length, b.segments.length); i++) {
      const diff = weight(b.segments[i]) - weight(a.segments[i]);
      if (diff !== 0) return diff;
    }
    return b.segments.length - a.segments.length;
  });
}

export function findRoute(routes, method, value) {
  const path = value.split(/[?#]/, 1)[0];
  const parts = path.split('/');
  return routes.find(
    (route) =>
      route.method === method &&
      route.segments.every((segment, i) => {
        if (segment.startsWith('*')) return i === route.segments.length - 1 && !!parts[i];
        if (segment.startsWith(':')) return !!parts[i];
        return parts[i] === segment;
      }) &&
      (route.segments.length === parts.length || route.segments.at(-1).startsWith('*'))
  );
}

const dynamic = '{}';
const pathLimit = 64;
function concat(a, b) {
  if (a.length * b.length > pathLimit) return [dynamic];
  return [...new Set(a.flatMap((prefix) => b.map((suffix) => prefix + suffix)))];
}

// Resolve constants without executing application code. An unknown parameter
// can match a path variable, never a static segment or an entire endpoint.
function choices(node, checker, depth = 0) {
  if (!node || depth > 12) return [dynamic];
  const child = (x) => choices(x, checker, depth + 1);
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isConditionalExpression(node))
    return [...new Set([...child(node.whenTrue), ...child(node.whenFalse)])];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return child(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return concat(child(node.left), child(node.right));
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (values, span) =>
        concat(
          values,
          child(span.expression).map((v) => v + span.literal.text)
        ),
      [node.head.text]
    );
  }
  if (checker) {
    if (ts.isCallExpression(node)) {
      const returned = localReturn(node, checker);
      if (returned) return child(returned);
    }
    const type = checker.getTypeAtLocation(node);
    const alternatives = type.isUnion() ? type.types : [type];
    if (alternatives.length <= pathLimit && alternatives.every((t) => t.isStringLiteral()))
      return alternatives.map((t) => t.value);
    if (ts.isIdentifier(node)) {
      const decl = valueDeclaration(node, checker);
      if (decl && ts.isBindingElement(decl)) {
        const init = decl.parent.parent.initializer;
        if (init && ts.isCallExpression(init)) {
          const value = property(localReturn(init, checker), node.text);
          if (value) return child(value);
        }
      }
      if (
        decl &&
        ts.isVariableDeclaration(decl) &&
        decl.initializer &&
        decl.parent.flags & ts.NodeFlags.Const
      )
        return child(decl.initializer);
    }
  }
  return [dynamic];
}

function valueDeclaration(node, checker) {
  if (!node || !ts.isIdentifier(node) || !checker) return;
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return symbol?.valueDeclaration;
}

function localReturn(call, checker) {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  if (!declaration?.body || declaration.getSourceFile() !== call.getSourceFile()) return undefined;
  const body = declaration.body;
  if (!ts.isBlock(body)) return body;
  const returns = body.statements.filter(ts.isReturnStatement);
  if (returns.length === 1) return returns[0].expression;
}

function property(node, key) {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  const field = node.properties.find((p) => p.name?.getText().replace(/['"]/g, '') === key);
  if (!field) return undefined;
  return ts.isShorthandPropertyAssignment(field) ? field.name : field.initializer;
}

// These functions forward a URL parameter. Verify their concrete calls as
// well as direct apiClient calls. A wrapper is identified by declaration,
// not by arbitrary functions with the same name.
const forwarders = {
  'providers.ts:readList': 'GET',
  'providers.ts:replaceList': 'PUT',
  'providers.ts:removeEntry': 'DELETE',
  'logs.ts:download': 'GET',
  'taskAdapter.ts:readTaskSnapshot': 'GET',
  'useTraffic.ts:useTraffic': 'batch',
  'configVersion.ts:write': 'version',
  'configFields.ts:write': 'field',
  'configFields.ts:request': 'raw',
};
function owner(node) {
  let fn = node;
  while (fn) {
    if (ts.isFunctionLike(fn)) {
      const name = fn.name ?? (ts.isVariableDeclaration(fn.parent) ? fn.parent.name : null);
      if (name) return fn.getSourceFile().fileName.split('/').at(-1) + ':' + name.getText();
    }
    fn = fn.parent;
  }
}

function callShape(node, checker) {
  const expr = node.expression;
  const args = node.arguments;
  if (ts.isPropertyAccessExpression(expr) && expr.expression.getText() === 'apiClient') {
    const operation = expr.name.text;
    const method = operation.match(
      /^(get|put|post|delete|patch|request)(?:Raw|Form)?(?:AtConnection)?$/
    )?.[1];
    if (!method) return;
    const argument = args[operation.endsWith('AtConnection') ? 1 : 0];
    if (method === 'request')
      return { url: property(argument, 'url'), verb: property(argument, 'method') };
    return { url: argument, method };
  }
  const name = ts.isIdentifier(expr) ? expr.text : expr.name?.text;
  if (!checker || !name || !forwardedNames.has(name)) return;
  const declaration = checker.getResolvedSignature(node)?.declaration;
  if (!declaration) return;
  const kind = forwarders[owner(declaration)];
  if (!kind) return;
  switch (kind) {
    case 'batch':
      return {
        url: args[0],
        method: args[1] && args[1].getText() !== 'undefined' ? 'POST' : 'GET',
      };
    case 'version':
      return { url: args[1], verb: args[0] };
    case 'field':
      return { url: args[2], verb: args[1] };
    case 'raw':
      return { url: property(args[1], 'url'), verb: property(args[1], 'method') };
    default:
      return { url: args[0], method: kind };
  }
}
const forwardedNames = new Set(Object.keys(forwarders).map((k) => k.split(':')[1]));
export function callsIn(source, checker) {
  const calls = [];
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const request = callShape(node, checker);
      if (request) {
        const verbs = request.method ? [request.method] : choices(request.verb, checker);
        for (const path of choices(request.url, checker)) {
          if (path === dynamic) {
            const decl = valueDeclaration(request.url, checker);
            if (decl && ts.isParameter(decl) && forwarders[owner(decl)]) continue;
            // The field helper forwards one config object, including method and URL.
            if (!request.url && forwarders[owner(node)] === 'raw') continue;
          }
          for (const verb of verbs)
            calls.push({
              method: verb.toUpperCase(),
              path: path.split(/[?#]/, 1)[0],
              line: 1 + source.getLineAndCharacterOfPosition(node.getStart(source)).line,
            });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return calls;
}

function verify(root, server) {
  const snapshot = readFileSync(
    new URL('./contracts/management-routes.txt', import.meta.url),
    'utf8'
  );
  if (
    server &&
    snapshot.replaceAll('\r', '') !==
      readFileSync(
        resolve(server, 'internal/api/testdata/management-routes.txt'),
        'utf8'
      ).replaceAll('\r', '')
  ) {
    throw new Error(
      'Server and panel inventories differ. Review the API diff and update the panel fixture.'
    );
  }
  if (server) {
    const bundled = JSON.parse(
      readFileSync(resolve(root, 'src/contracts/server-defaults.json'), 'utf8')
    );
    const current = JSON.parse(
      readFileSync(resolve(server, 'internal/api/testdata/server-defaults.json'), 'utf8')
    );
    if (!isDeepStrictEqual(bundled, current))
      throw new Error(
        'Server defaults changed. Review model and storage defaults before updating the panel fixture.'
      );
  }
  const routes = readRoutes(snapshot);
  const config = ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile);
  if (config.error) throw new Error(config.error.messageText);
  const { fileNames, options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const program = ts.createProgram(fileNames.filter(isSource), options);
  const checker = program.getTypeChecker();
  const coverage = new Set();
  let checked = 0;
  for (const file of program.getSourceFiles()) {
    if (!isSource(file.fileName)) continue;
    for (const { line, path, method } of callsIn(file, checker)) {
      const route = findRoute(routes, method, path);
      if (route) {
        coverage.add(route.method + ' ' + route.path);
        checked++;
        continue;
      }
      console.error(relative(root, file.fileName) + ':' + line + ' ' + method + ' ' + path);
      process.exitCode = 1;
    }
  }
  if (!checked) throw new Error('No management calls were resolved');
  console.log(
    checked +
      ' resolved calls, ' +
      coverage.size +
      ' distinct operations, ' +
      routes.length +
      ' registered routes'
  );
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  verify(process.cwd(), process.argv[2]);
