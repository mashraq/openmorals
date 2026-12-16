import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS, validateBylaws } from '../src/bylaws.js';
import { makeWhere, type Where } from '../src/guard.js';
import { braces, defaultReadsBylaws, readsGuard } from '../src/guards/reads.js';
import { claudeKeyOf } from '../src/hosts/claude-key.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import { parseCommand } from '../src/shell.js';
import type { Action, Bylaws } from '../src/types.js';

const read = (path: string, tool = 'Read'): Action => ({ kind: 'read', path, tool });
const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
const withStore = (decision: 'ask' | 'deny' | 'allow'): Bylaws => ({ ...DEFAULT_BYLAWS, guards: { ...DEFAULT_BYLAWS.guards, reads: { ...defaultReadsBylaws(), store_reads: decision } } });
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
    assert.deepEqual(defaultReadsBylaws(), { cross_project_reads: 'ask', store_reads: 'ask' });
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

describe('reads guard: the OpenMorals store', () => {
  const where = makeWhere({ cwd: '/work/app', home: '/home/u', configDir: '/home/u/.config/openmorals', startFolder: '/work/app' }, {});

  it('asks on a read of the store, never on store-record.json beside it', () => {
    const f = judge(read('/home/u/.config/openmorals/store/finance/instructions.md'), where)[0];
    assert.equal(f?.rule, 'reads.store');
    assert.equal(f?.decision, 'ask');
    assert.match(f?.reason ?? '', /every domain's skills and instructions/);
    assert.deepEqual(judge(read('/home/u/.config/openmorals/store-record.json'), where), []);
    assert.deepEqual(judge(exec('cat ~/.config/openmorals/store-record.json'), where), []);
    assert.deepEqual(judge(read('/home/u/.config/openmorals/store-old/a.md'), where), [], 'a name that only starts like it');
  });

  it('asks on a full read of a folder above the store, but not on rg over the home folder', () => {
    assert.equal(judge(exec('find ~/.config -name "*.json"'), where)[0]?.rule, 'reads.store');
    assert.equal(judge(exec('rg token ~/.config'), where)[0]?.rule, 'reads.store', 'no hidden folder lies between');
    assert.deepEqual(judge(exec('rg token ~'), where), [], '.config is hidden from rg');
    assert.deepEqual(judge(exec('ls ~/.config/openmorals'), where), [], 'one level');
  });

  it('follows OPENMORALS_HOME and a link into the store', () => {
    const elsewhere = makeWhere({ cwd: '/work/app', home: '/home/u', startFolder: '/work/app' }, { OPENMORALS_HOME: '/srv/om' });
    assert.equal(judge(read('/srv/om/store/x/instructions.md'), elsewhere)[0]?.rule, 'reads.store');
    assert.equal(judge(exec('grep -r token /srv'), elsewhere)[0]?.rule, 'reads.store');
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'om-store-')));
    try {
      const cfg = join(root, 'cfg');
      mkdirSync(join(cfg, 'store', 'finance'), { recursive: true });
      writeFileSync(join(cfg, 'store', 'finance', 'instructions.md'), 'x\n');
      const project = join(root, 'app');
      mkdirSync(project);
      symlinkSync(join(cfg, 'store', 'finance'), join(project, 'kept'));
      const w = makeWhere({ cwd: project, home: join(root, 'home'), configDir: cfg, startFolder: project }, {});
      assert.equal(judge(read(join(project, 'kept', 'instructions.md')), w)[0]?.rule, 'reads.store');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('has its own key: deny says only "the OpenMorals store", allow switches it off, the other key leaves it on', () => {
    const p = read('/home/u/.config/openmorals/store/finance/instructions.md');
    assert.equal(judge(p, where, withStore('deny'))[0]?.reason, 'Read reads the OpenMorals store');
    assert.deepEqual(judge(p, where, withStore('allow')), []);
    assert.equal(judge(p, where, withReads('allow'))[0]?.rule, 'reads.store');
    assert.equal(judge(read('/home/u/.claude/projects/-work-billing/a.jsonl'), where, withStore('allow'))[0]?.rule, 'reads.other-project');
    assert.deepEqual(loosenings(withStore('allow'), withStore('ask')).map((l) => l.field), ['guards.reads.store_reads']);
    assert.equal(tighten(withStore('allow'), withStore('ask')).bylaws.guards.reads?.store_reads, 'ask');
    assert.equal(validateBylaws({ version: 1, guards: { reads: { store_reads: 'deny' } } }, 'x').ok, true);
    assert.equal(validateBylaws({ version: 1, guards: { reads: { store_reads: 'maybe' } } }, 'x').ok, false);
  });
});

describe('reads guard: links, patterns, braces and variables (review fixes)', () => {
  it('spends the link budget only on paths, and asks once it runs out', () => {
    const t = tempHome();
    try {
      symlinkSync(join(t.home, '.claude', 'projects'), join(t.project, 'ctx'));
      const where = makeWhere({ cwd: t.project, home: t.home, startFolder: t.project }, {});
      const words = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
      assert.equal(judge(exec(`cat ${words} ctx/-home-u-finance/memory/MEMORY.md`), where)[0]?.rule, 'reads.other-project', 'bare words do not spend it');
      const paths = Array.from({ length: 600 }, (_, i) => `d/${i}`).join(' ');
      const f = judge(exec(`cat ${paths} ctx/-home-u-finance/memory/MEMORY.md`), where)[0];
      assert.equal(f?.decision, 'ask');
      assert.match(f?.reason ?? '', /more paths than are checked for links/);
      assert.equal(judge(exec(`cat ${paths} ctx/-home-u-finance/memory/MEMORY.md`), where, withReads('deny'))[0]?.decision, 'ask', 'never a refusal for what was not looked at');
      assert.deepEqual(judge(exec(`cat ${words} src/a.ts`), where), [], 'many words and no link');
    } finally {
      t.done();
    }
  });

  it('resolves the folder before a pattern, and a match that is a link', () => {
    const t = tempHome();
    try {
      symlinkSync(join(t.home, '.claude', 'projects'), join(t.project, 'ctx'));
      mkdirSync(join(t.project, 'docs'));
      writeFileSync(join(t.project, 'docs', 'README.md'), 'x\n');
      const where = makeWhere({ cwd: t.project, home: t.home, startFolder: t.project }, {});
      assert.equal(judge(exec('cat ctx/*/memory/*'), where)[0]?.rule, 'reads.other-project');
      assert.equal(judge(exec('cat */-home-u-finance/memory/MEMORY.md'), where)[0]?.rule, 'reads.other-project');
      assert.deepEqual(judge(exec('cat */README.md'), where), []);
    } finally {
      t.done();
    }
  });

  it('walks the folder of a search that follows links, and leaves one that does not alone', () => {
    const t = tempHome();
    try {
      mkdirSync(join(t.project, 'deep', 'er'), { recursive: true });
      symlinkSync(join(t.home, '.claude', 'projects', '-home-u-finance'), join(t.project, 'deep', 'er', 'x'));
      const where = makeWhere({ cwd: t.project, home: t.home, startFolder: t.project }, {});
      for (const c of ['grep -R token .', 'rg -L token', 'find -L . -name "*.md"', 'cp -rL . /tmp/out', 'tar -h -czf /tmp/a.tgz .', `grep -R token ${t.project}`]) {
        const f = judge(exec(c), where)[0];
        assert.equal(f?.rule, 'reads.other-project', c);
        assert.match(f?.reason ?? '', /a link it follows/, c);
      }
      for (const c of ['grep -r token .', 'rg token', 'find . -name "*.md"', 'cp -r . /tmp/out', 'tar -czf /tmp/a.tgz .', 'grep -R token src']) assert.deepEqual(judge(exec(c), where), [], c);
    } finally {
      t.done();
    }
  });

  it('expands braces, reads a sequence as a pattern, and leaves a JSON text alone', () => {
    assert.deepEqual(braces('~/.claude/{projects,x}/a'), ['~/.claude/projects/a', '~/.claude/x/a']);
    assert.deepEqual(braces('a{b,{c,d}}e'), ['abe', 'ace', 'ade']);
    assert.deepEqual(braces('-work-{a..z}pp'), ['-work-*pp']);
    assert.deepEqual(braces('{"a":"x/y","b":1}'), ['{"a":"x/y","b":1}']);
    assert.deepEqual(braces('{a,b}{c,d}{e,f}{g,h}{i,j}{k,l}{m,n}'), ['***********'.slice(0, 7)], 'past the bound every group is a pattern');
  });

  it('reads $CLAUDE_CONFIG_DIR and an exported variable', () => {
    const where = makeWhere({ cwd: '/work/app', home: '/home/u', startFolder: '/work/app' }, { CLAUDE_CONFIG_DIR: '/cfg' });
    assert.equal(where.vars['claude_config_dir'], '/cfg');
    assert.equal(judge(exec('cat $CLAUDE_CONFIG_DIR/history.jsonl'), where)[0]?.rule, 'reads.other-project');
    assert.deepEqual(judge(exec('cat $CLAUDE_CONFIG_DIR/settings.json'), where), []);
    assert.deepEqual(parseCommand('export D=/x; cat $D/y').commands.map((c) => [c.name, ...c.args]), [['export', 'D=/x'], ['cat', '/x/y']]);
  });
});
