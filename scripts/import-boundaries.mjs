// Paths in this graph are repository relative. Keep one shortest witness per
// destination so a re-export cannot hide the direction of a dependency.
function firstPaths(graph, starts, stop) {
  const queue = [...starts];
  const parents = new Map(queue.map((file) => [file, null]));
  const paths = [];
  for (const file of queue) {
    for (const next of graph.get(file) ?? []) {
      if (parents.has(next)) continue;
      parents.set(next, file);
      if (!stop(next)) {
        queue.push(next);
        continue;
      }
      const path = [next];
      for (let p = file; p; p = parents.get(p)) path.push(p);
      paths.push(path.reverse());
    }
  }
  return paths;
}

const feature = (file) => /^src\/features\/([^/]+)\//.exec(file)?.[1];

export function featureGraph(graph) {
  const starts = new Map();
  for (const file of graph.keys()) {
    const name = feature(file);
    if (!name) continue;
    if (!starts.has(name)) starts.set(name, []);
    starts.get(name).push(file);
  }
  const edges = new Map();
  const witnesses = new Map();
  for (const [from, files] of starts) {
    const routes = new Map();
    // Stop at the next feature. Its own dependencies are checked separately.
    for (const path of firstPaths(graph, files, feature)) {
      const to = feature(path.at(-1));
      if (from !== to && !routes.has(to)) routes.set(to, path);
    }
    edges.set(from, new Set(routes.keys()));
    witnesses.set(from, routes);
  }
  return { edges, witnesses };
}

const screen = /^src\/(?:features|components|hooks|pages|router)\/|^src\/(?:App|main)\./;
const data = /^src\/(?:contracts|types|domain|utils|configuration|services)\//;
const framework = /^(?:react(?:-dom|-router|-router-dom|-i18next)?|zustand)(?:\/|$)/;

// State, editor documents and provider adapters consume data contracts. A
// component may own a JSX hook, but should not supply the types for these modules.
const logic =
  /^src\/(?:(?:components|features|hooks)\/(?:.*\/)?(?:use[A-Z][^/]*|[^/]+Draft)|components\/quota\/providers\/.+|features\/config\/document\/.+)\.ts$/;

const boundaries = [
  ['State and document logic', logic, (path) => /^src\/.*\.tsx$/.test(path)],
  [
    'Session policy and task data',
    /^src\/services\/api\/(?:managementSession|serverIdentity|requestSignal|taskAdapter)\.ts$/,
    (path) =>
      /^src\/services\/api\/(?:client|connection|managementTasks|taskRequests|taskOrigin)\.ts$/.test(
        path
      ) || /^axios(?:\/|$)/.test(path),
  ],
  ['Data and services', data, (path) => screen.test(path) || path.startsWith('src/stores/')],
  [
    'Domain and types',
    /^src\/(?:contracts|domain|types)\//,
    (path) => /^src\/(?:services|configuration|i18n)\//.test(path) || /^axios(?:\/|$)/.test(path),
  ],
  ['Shared state', /^src\/stores\//, (path) => screen.test(path)],
  [
    'Reusable UI',
    /^src\/components\/ui\//,
    (path) =>
      (screen.test(path) && !path.startsWith('src/components/ui/')) ||
      /^src\/(?:stores|services)\//.test(path),
  ],
  [
    'Features',
    /^src\/features\//,
    (path) => /^src\/(?:pages|router)\/|^src\/(?:App|main)\./.test(path),
  ],
];

export function violations(graph, runtime = new Map()) {
  const files = [...graph.keys()];
  const failures = [];
  for (const [name, scope, blocked] of boundaries) {
    const starts = files.filter((file) => scope.test(file));
    for (const path of firstPaths(graph, starts, blocked)) {
      failures.push(name + ' dependency: ' + path.join(' -> '));
    }
  }
  for (const [file, imports] of runtime) {
    if (!file.startsWith('src/types/')) continue;
    for (const id of imports) {
      if (!id.startsWith('src/types/')) {
        failures.push('Type module loads implementation: ' + file + ' -> ' + id);
      }
    }
  }
  // The application i18n adapter installs its own React plugin. Check direct
  // framework imports separately so using a translation does not imply UI state.
  for (const [file, imports] of graph) {
    if (!data.test(file)) continue;
    for (const id of imports) {
      if (framework.test(id)) failures.push('Framework dependency: ' + file + ' -> ' + id);
    }
  }
  return failures;
}
