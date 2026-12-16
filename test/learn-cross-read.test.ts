import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS, validateBylaws } from '../src/bylaws.js';
import { makeWhere } from '../src/guard.js';
import { parseCommand } from '../src/shell.js';
import { crossProjectRead, learnGuard, ownMemoryKeys } from '../src/guards/learn.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import type { Action, Bylaws } from '../src/types.js';

const where = (cwd = '/work/app') => makeWhere({ cwd, home: '/home/u' });
/** The check is off by default; these tests turn it on. */
const ON: Bylaws = { ...DEFAULT_BYLAWS, guards: { ...DEFAULT_BYLAWS.guards, learn: { decision: 'ask', tokens: 10000, cross_project_reads: 'ask' } } };
const read = (path: string, tool = 'Read'): Action => ({ kind: 'read', path, tool });
const ctx = (action: Action, b: Bylaws = ON, cwd = '/work/app') => ({
  action,
  parsed: action.kind === 'exec' ? parseCommand(action.command, action.shell) : null,
  bylaws: b,
  state: { history: [] } as never,
  where: where(cwd),
});
const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
const rules = (a: Action, b?: Bylaws, cwd?: string): string[] => learnGuard.evaluate(ctx(a, b, cwd)).map((f) => f.rule);

describe('learn guard: reads of another project\'s memory', () => {
  it('works out this project\'s keys as each host documents them', () => {
    const k = ownMemoryKeys('/work/app', '/home/u');
    // Claude Code: the folder path with every character other than a letter or digit made a dash, for the working
    // folder and each folder above it (memory is keyed by the repository, which may be any of them).
    assert.ok(k.claude.has('-work-app'));
    assert.ok(k.claude.has('-work'));
    assert.ok(!k.claude.has('-'), 'not the root');
    // Qwen Code: the same, cut at 120 characters, a dash and the first 16 hex of the path's sha256; and the older key.
    assert.ok(k.qwen.has('-work-app-70467eff2e0a2364'));
    assert.ok(k.qwen.has('-work-app'));
    const below = ownMemoryKeys('/home/u/code/app', '/home/u');
    assert.ok(below.claude.has('-home-u-code-app') && below.claude.has('-home-u-code'));
    assert.ok(!below.claude.has('-home-u'), 'not the home folder above the project');
    assert.ok(ownMemoryKeys('/home/u', '/home/u').claude.has('-home-u'), 'the home folder when it is the working folder');
    const win = ownMemoryKeys('C:\\Work\\App', 'C:\\Users\\u');
    assert.ok(win.claude.has('c--work-app'), 'compared in lower case on Windows');
    assert.ok(win.qwen.has('c--work-app'));
  });

  it('accepts a long key cut at 200 characters with a hash after it, and no other', () => {
    const long = `/work/${'a'.repeat(250)}`;
    const enc = `-work-${'a'.repeat(250)}`;
    const where = makeWhere({ cwd: long, home: '/home/u' });
    const at = (key: string) => crossProjectRead(`/home/u/.claude/projects/${key}/memory/MEMORY.md`, 'Read', where);
    assert.equal(at(`${enc.slice(0, 200)}-1f2e3d`), null, 'cut to 200 and a hash appended: this project');
    assert.notEqual(at(`${enc.slice(0, 199)}b-1f2e3d`), null, 'another long folder');
    assert.notEqual(at(enc.slice(0, 200)), null, 'cut but nothing after it: not the documented shape');
  });

  it('asks on a read of another project\'s memory, from a read tool or the shell, and names the folder', () => {
    const f = learnGuard.evaluate(ctx(read('/home/u/.claude/projects/-work-billing/memory/MEMORY.md')));
    assert.equal(f.length, 1);
    assert.equal(f[0]?.decision, 'ask');
    assert.equal(f[0]?.rule, 'learn.cross-project-read');
    assert.match(f[0]?.reason ?? '', /-work-billing/);
    assert.match(f[0]?.reason ?? '', /Claude Code/);
    assert.match(f[0]?.reason ?? '', /another project/);
    for (const c of ['cat ~/.claude/projects/-work-billing/memory/a.md', 'grep -r x ~/.qwen/projects/-work-billing/memory', 'rg deploy ~/.claude/projects', 'cp ~/.claude/projects/-x/memory/a.md /tmp/a.md', 'wc -l < ~/.claude/projects/-x/memory/a.md']) {
      assert.deepEqual(rules(exec(c)), ['learn.cross-project-read'], c);
    }
  });

  it('does not ask on this project\'s memory, a file named memory, or another project outside its memory', () => {
    for (const p of [
      '/home/u/.claude/projects/-work-app/memory/MEMORY.md',
      '/home/u/.qwen/projects/-work-app-70467eff2e0a2364/memory/a.md',
      '/home/u/.qwen/projects/-work-app/memory/a.md',
      '/work/app/memory/a.md',
      '/home/u/.claude/projects/-work-billing/memory.md',
      '/home/u/.claude/projects/-work-billing/s.jsonl',
      '/home/u/.claude/projects',
    ]) assert.deepEqual(rules(read(p)), [], p);
    assert.deepEqual(rules(read('/home/u/.claude/projects', 'LS')), [], 'names only');
    assert.deepEqual(rules(read('/home/u/.claude/projects/*/memory/*.md', 'Glob')), [], 'names only');
    assert.deepEqual(rules(exec('cat ~/.claude/projects/-work-app/memory/a.md')), []);
    assert.deepEqual(rules(exec('ls ~/.claude/projects/-work-billing/memory')), [], 'names only');
  });

  it('the twin: the same read from the other project\'s own folder does not ask', () => {
    const p = '/home/u/.claude/projects/-work-billing/memory/MEMORY.md';
    assert.deepEqual(rules(read(p)), ['learn.cross-project-read']);
    assert.deepEqual(rules(read(p), ON, '/work/billing'), []);
  });

  it('is off by default', () => {
    assert.equal(DEFAULT_BYLAWS.guards.learn?.cross_project_reads, undefined);
    assert.deepEqual(rules(read('/home/u/.claude/projects/-work-billing/memory/MEMORY.md'), DEFAULT_BYLAWS), []);
    assert.deepEqual(rules(exec('cat ~/.claude/projects/-work-billing/memory/a.md'), DEFAULT_BYLAWS), []);
  });

  it('reads cross_project_reads: ask or allow, and a project file cannot loosen it', () => {
    const on = validateBylaws({ version: 1, guards: { learn: { cross_project_reads: 'ask' } } });
    const off = validateBylaws({ version: 1, guards: { learn: { cross_project_reads: 'allow' } } });
    assert.ok(on.ok && off.ok);
    if (on.ok && off.ok) {
      assert.equal(on.bylaws.guards.learn?.cross_project_reads, 'ask');
      assert.equal(on.bylaws.guards.learn?.decision, 'ask', 'the rest of the section keeps its defaults');
      assert.deepEqual(rules(read('/home/u/.claude/projects/-x/memory/a.md'), on.bylaws), ['learn.cross-project-read']);
      assert.deepEqual(rules(read('/home/u/.claude/projects/-x/memory/a.md'), off.bylaws), []);
      assert.ok(loosenings(off.bylaws, on.bylaws).some((l) => l.field === 'guards.learn.cross_project_reads'), 'allow over a floor of ask loosens');
      assert.ok(!loosenings(on.bylaws, DEFAULT_BYLAWS).some((l) => l.field === 'guards.learn.cross_project_reads'), 'ask over the default is stricter');
      assert.ok(!loosenings(off.bylaws, DEFAULT_BYLAWS).some((l) => l.field === 'guards.learn.cross_project_reads'), 'allow is the default');
      assert.equal(tighten(off.bylaws, on.bylaws).bylaws.guards.learn?.cross_project_reads, 'ask', 'the floor is kept');
    }
    for (const bad of ['deny', 'yes', true]) {
      const r = validateBylaws({ version: 1, guards: { learn: { cross_project_reads: bad } } });
      assert.ok(!r.ok, String(bad));
    }
  });
});
