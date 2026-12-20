import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = join(process.cwd(), 'scripts', 'release-notes.mjs');
let cwd;
const run = (file, ...args) =>
  execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args) => run('git', ...args);
const commit = (message) => git('commit', '--allow-empty', '-qm', message);
const notes = (tag) =>
  run(process.execPath, script, tag)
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
