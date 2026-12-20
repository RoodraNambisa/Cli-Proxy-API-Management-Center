// Use the first-parent release line to pick the base, then include the merged commits in the notes.
import { execFileSync } from 'node:child_process';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd();
}

function series(tag) {
  if (/^v\d+\.\d+\.\d+-fork\.\d+$/.test(tag)) return 'fork';
  if (/^v\d+\.\d+\.\d+$/.test(tag)) return 'standard';
  return 'preview';
}

function previousRelease(tag, tip) {
  const family = series(tag);
  const commits = new Set();
  // --dereference also emits the commit behind an annotated tag.
  for (const line of git('show-ref', '--tags', '--dereference').split('\n')) {
    const match = line.match(/^([0-9a-f]+) refs\/tags\/(v.+)$/);
    if (!match) continue;
    const name = match[2].replace(/\^\{\}$/, '');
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
const previous = previousRelease(tag, tip);
// Never dump all the inherited history for the first release in a series.
const range = previous ? [previous + '..' + tip] : ['-1', tip];
console.log(git('log', '--topo-order', '--pretty=format:- %h %s', ...range, '--'));
