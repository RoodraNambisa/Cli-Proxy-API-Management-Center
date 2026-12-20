import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = join(process.cwd(), 'scripts', 'release-notes.mjs');
let cwd;
const run = (file, ...args) =>
  execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args) => run('git', ...args);
const commit = (message) => git('commit', '--allow-empty', '-qm', message);
const notes = (tag, ...options) =>
  run(process.execPath, script, tag, ...options)
    .split('\n')
    .map((line) => line.replace(/^- [0-9a-f]+ /, ''));

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'cpa-release-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'Fixture');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  commit('upstream history');
  git('tag', 'v1.24.3');
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it('compares to the previous fork on the release line, even when rebuilding an older tag', () => {
  commit('old fork');
  git('tag', '-a', 'v1.8.1-fork.224', '-m', 'prior');
  commit('first change');
  git('tag', 'v1.29.8');
  git('tag', 'v1.8.1-fork.225-rc.1');
  git('switch', '-qc', 'feature');
  commit('feature');
  git('tag', 'v1.8.1-fork.999');
  git('switch', '-q', 'main');
  git('merge', '--no-ff', 'feature', '-qm', 'merge feature');
  git('tag', '-a', 'v1.8.1-fork.225', '-m', 'release');
  git('tag', 'v1.8.1-fork.226');
  commit('published later');
  git('tag', 'v1.8.1-fork.227');
  expect(notes('v1.8.1-fork.225')).toEqual(['merge feature', 'feature', 'first change']);
});

it('keeps history across fork version bumps and skips fork tags for standard releases', () => {
  commit('first fork');
  git('tag', 'v1.7.41-fork.9');
  commit('next fork');
  git('tag', 'v1.8.1-fork.1');
  expect(notes('v1.8.1-fork.1')).toEqual(['next fork']);
  commit('standard release');
  git('tag', 'v1.25.0');
  expect(notes('v1.25.0')).toEqual(['standard release', 'next fork', 'first fork']);
});

it('limits a first fork release to the tagged commit and fails on missing tags', () => {
  commit('fork start');
  git('tag', 'v1.8.1-fork.1');
  expect(notes('v1.8.1-fork.1')).toEqual(['fork start']);
  expect(() => notes('v1.8.1-fork.2')).toThrow();
});

it('keeps changes from a failed tag and uses the last published release on this line', () => {
  commit('last released version');
  git('tag', '-a', 'v1.8.1-fork.227', '-m', 'published');
  commit('dialog fix');
  git('tag', '-a', 'v1.8.1-fork.228', '-m', 'failed');
  git('tag', 'v1.25.0');
  commit('page fix');
  git('tag', 'v1.8.1-fork.229');
  const file = join(cwd, 'published.txt');
  writeFileSync(file, 'v1.25.0\nv1.8.1-fork.229\nv1.8.1-fork.227\n');
  expect(notes('v1.8.1-fork.229', '--published-tags', file)).toEqual(['page fix', 'dialog fix']);
  expect(notes('v1.8.1-fork.229')).toEqual(['page fix']);
  expect(() => notes('v1.8.1-fork.229', '--published-tags', file + '.missing')).toThrow();
});

it('uses the first-release limit if all prior fork tags are unpublished', () => {
  commit('unreleased');
  git('tag', 'v1.8.1-fork.228');
  commit('first release');
  git('tag', 'v1.8.1-fork.229');
  const file = join(cwd, 'empty.txt');
  writeFileSync(file, '');
  expect(notes('v1.8.1-fork.229', '--published-tags', file)).toEqual(['first release']);
  expect(() => notes('v1.8.1-fork.229', '--published-tags')).toThrow();
});
