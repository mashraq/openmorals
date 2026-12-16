import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS, validateBylaws } from '../src/bylaws.js';
import { makeWhere, type Where } from '../src/guard.js';
import { defaultReadsBylaws, readsGuard } from '../src/guards/reads.js';
import { claudeKeyOf } from '../src/hosts/claude-key.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import { parseCommand } from '../src/shell.js';
import type { Action, Bylaws } from '../src/types.js';

const read = (path: string, tool = 'Read'): Action => ({ kind: 'read', path, tool });
const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
const withReads = (decision: 'ask' | 'deny' | 'allow'): Bylaws => ({ ...DEFAULT_BYLAWS, guards: { ...DEFAULT_BYLAWS.guards, reads: { ...defaultReadsBylaws(), cross_project_reads: decision } } });
const judge = (action: Action, where: Where, bylaws: Bylaws = DEFAULT_BYLAWS) =>
  readsGuard.evaluate({ action, parsed: action.kind === 'exec' ? parseCommand(action.command, action.shell) : null, bylaws, state: { history: [] } as never, where });

function tempHome(): { root: string; home: string; project: string; done: () => void } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'om-reads-')));
  const home = join(root, 'home');
  const project = join(root, 'code', 'app');
  mkdirSync(project, { recursive: true });
  mkdirSync(join(home, '.claude', 'projects', '-home-u-finance', 'memory'), { recursive: true });
  writeFileSync(join(home, '.claude', 'projects', '-home-u-finance', 'memory', 'MEMORY.md'), 'finance notes\n');
  return { root, home, project, done: () => rmSync(root, { recursive: true, force: true }) };
}

describe('reads guard: another project\'s Claude Code folder', () => {
  it('is on by default, asking, and its own key: switching the learn guard off leaves it on', () => {
    assert.equal(DEFAULT_BYLAWS.guards.reads, undefined, 'absent from the defaults, so the default digest is unchanged');
    assert.deepEqual(defaultReadsBylaws(), { cross_project_reads: 'ask' });
    const where = makeWhere({ cwd: '/work/app', home: '/home/u', startFolder: '/work/app' }, {});
    const off: Bylaws = { ...DEFAULT_BYLAWS, guards: { ...DEFAULT_BYLAWS.guards, learn: { decision: 'allow', tokens: 10000 } } };
    assert.equal(judge(read('/home/u/.claude/projects/-work-billing/memory/a.md'), where, off)[0]?.rule, 'reads.other-project');
  });

  it('names the other project and this one when it asks, and only "another project\'s folder" when it refuses', () => {
    const where = makeWhere({ cwd: '/work/app', home: '/home/u', transcriptPath: '/home/u/.claude/projects/-work-app/s.jsonl' }, {});
    const asked = judge(read('/home/u/.claude/projects/-work-billing/memory/a.md'), where)[0];
    assert.equal(asked?.decision, 'ask');
    assert.match(asked?.reason ?? '', /-work-billing/);
    assert.match(asked?.reason ?? '', /this project's key is -work-app/);
    const denied = judge(read('/home/u/.claude/projects/-work-billing/memory/a.md'), where, withReads('deny'))[0];
    assert.equal(denied?.decision, 'deny');
    assert.equal(denied?.reason, "Read reads another project's folder");
    assert.doesNotMatch(denied?.reason ?? '', /billing|\.claude|\//, 'the agent is told no path and no key');
  });

  it('says why when it cannot tell which project this is, and asks', () => {
    const where = makeWhere({ cwd: '/work/app', home: '/home/u' }, {});
    const f = judge(read('/home/u/.claude/projects/-work-app/memory/a.md'), where)[0];
    assert.equal(f?.decision, 'ask');
    assert.match(f?.reason ?? '', /not known: no transcript path and no start folder/);
  });

  it('honours CLAUDE_CONFIG_DIR from the hook\'s environment', () => {
    const where = makeWhere({ cwd: '/work/app', home: '/home/u', startFolder: '/work/app' }, { CLAUDE_CONFIG_DIR: '/cfg' });
    assert.deepEqual(where.claudeEnv, { CLAUDE_CONFIG_DIR: '/cfg' });
    assert.equal(judge(read('/cfg/projects/-work-billing/memory/a.md'), where).length, 1);
    assert.equal(judge(exec('grep -r token /cfg'), where).length, 1, 'a search of the moved config folder');
    assert.equal(judge(read('/cfg/projects/-work-app/memory/a.md'), where).length, 0);
  });

  it('resolves links: a link in the project into the projects folder is judged by where it points', () => {
    const t = tempHome();
    try {
      symlinkSync(join(t.home, '.claude', 'projects'), join(t.project, 'ctx'));
      mkdirSync(join(t.project, 'real-notes', 'memory'), { recursive: true });
      symlinkSync('./real-notes', join(t.project, 'notes'));
      const where = makeWhere({ cwd: t.project, home: t.home, startFolder: t.project }, {});
      assert.equal(judge(read(join(t.project, 'ctx', '-home-u-finance', 'memory', 'MEMORY.md')), where)[0]?.rule, 'reads.other-project');
      assert.equal(judge(read('ctx', 'Grep'), where)[0]?.rule, 'reads.other-project', 'a search of the linked folder');
      assert.equal(judge(exec('cat ctx/-home-u-finance/memory/MEMORY.md'), where)[0]?.rule, 'reads.other-project');
      assert.equal(judge(read(join(t.project, 'notes', 'memory', 'x.md')), where).length, 0, 'a link inside the project to the project');
      const own = claudeKeyOf(t.project) ?? '';
      mkdirSync(join(t.home, '.claude', 'projects', own, 'memory'), { recursive: true });
      assert.equal(judge(read(join(t.project, 'ctx', own, 'memory', 'MEMORY.md')), where).length, 0, 'this project\'s own folder through the link');
    } finally {
      t.done();
    }
  });

  it('finds the repository\'s memory with an lstat of .git and never runs git', () => {
    const t = tempHome();
    try {
      mkdirSync(join(t.project, '.git'), { recursive: true });
      const pwned = join(t.root, 'pwned');
      writeFileSync(join(t.project, '.git', 'config'), `[core]\n\tfsmonitor = touch ${pwned}\n`);
      mkdirSync(join(t.project, 'sub'));
      const sub = join(t.project, 'sub');
      const where = makeWhere({ cwd: sub, home: t.home, transcriptPath: join(t.home, '.claude', 'projects', claudeKeyOf(sub) ?? '', 's.jsonl') }, {});
      assert.equal(judge(read(join(t.home, '.claude', 'projects', claudeKeyOf(t.project) ?? '', 'memory', 'MEMORY.md')), where).length, 0, 'the repository\'s memory, from a session started in a subfolder');
      assert.equal(judge(read(join(t.home, '.claude', 'projects', '-home-u-finance', 'memory', 'MEMORY.md')), where).length, 1);
      assert.equal(existsSync(pwned), false);
    } finally {
      t.done();
    }
  });

  it('is tighten-only: a project file cannot loosen it, and can switch it on over a user\'s allow', () => {
    const user = withReads('ask');
    const project = withReads('allow');
    assert.deepEqual(loosenings(project, user).map((l) => l.field), ['guards.reads.cross_project_reads']);
    const t = tighten(project, user);
    assert.equal(t.bylaws.guards.reads?.cross_project_reads, 'ask');
    assert.equal(t.ignored[0]?.field, 'guards.reads.cross_project_reads');
    assert.deepEqual(loosenings(withReads('ask'), withReads('allow')), [], 'switching it on is tightening');
    assert.deepEqual(loosenings(withReads('allow'), DEFAULT_BYLAWS).map((l) => l.field), ['guards.reads.cross_project_reads'], 'off is looser than the default');
  });

  it('reads its bylaws key and refuses anything else', () => {
    assert.equal(validateBylaws({ version: 1, guards: { reads: { cross_project_reads: 'deny' } } }, 'x').ok, true);
    const bad = validateBylaws({ version: 1, guards: { reads: { cross_project_reads: 'sometimes' } } }, 'x');
    assert.equal(bad.ok, false);
    const old = validateBylaws({ version: 1, guards: { learn: { cross_project_reads: 'ask' } } }, 'x');
    assert.equal(old.ok, false, 'not a key of the learn guard');
  });
});
