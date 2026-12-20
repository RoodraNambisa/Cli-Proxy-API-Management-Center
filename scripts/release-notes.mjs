// Pick a base on the first-parent release line, then include merged commits in the notes.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd();
}

function series(tag) {
  if (/^v\d+\.\d+\.\d+-fork\.\d+$/.test(tag)) return 'fork';
  if (/^v\d+\.\d+\.\d+$/.test(tag)) return 'standard';
  return 'preview';
}

function publishedTags(args) {
  if (args.length === 0) return null;
  if (args.length !== 2 || args[0] !== '--published-tags' || !args[1]) {
    throw new Error('Expected --published-tags <file>');
  }
  return new Set(readFileSync(args[1], 'utf8').split(/\r?\n/).filter(Boolean));
}

function previousRelease(tag, tip, published) {
  const family = series(tag);
  const commits = new Set();
  // --dereference also emits the commit behind an annotated tag.
  for (const line of git('show-ref', '--tags', '--dereference').split('\n')) {
    const match = line.match(/^([0-9a-f]+) refs\/tags\/(v.+)$/);
    if (!match) continue;
    const name = match[2].replace(/\^\{\}$/, '');
    // A pushed tag does not guarantee that the associated workflow published an asset.
    if (published && !published.has(name)) continue;
    if (series(name) === family) commits.add(match[1]);
  }
  return git('rev-list', '--first-parent', '--skip=1', tip, '--')
    .split('\n')
    .find((commit) => commits.has(commit));
}

const tag = process.argv[2];
if (!tag?.startsWith('v')) throw new Error('Expected a release tag');
const ref = 'refs/tags/' + tag;
git('check-ref-format', ref);
const tip = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
const previous = previousRelease(tag, tip, publishedTags(process.argv.slice(3)));
// Never dump all the inherited history for the first release in a series.
const range = previous ? [previous + '..' + tip] : ['-1', tip];
console.log(git('log', '--topo-order', '--pretty=format:- %h %s', ...range, '--'));
