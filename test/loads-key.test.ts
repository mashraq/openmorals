import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { claudeKeyOf, claudeMemoryKey, claudeProjectKey, type GitEntry } from '../src/hosts/claude-key.js';
import { AGENT_FOLDERS, folderTableProblems } from '../src/hosts/folders.js';
import { loadsCommand } from '../src/loads-command.js';
import { tempDir } from './helpers.js';

// 0.70.1: `openmorals loads` listed every project's Claude Code memory files, because the
// table row `.claude/projects/*/memory` was expanded over every folder. These rows pin the one shared function for
// "this project's Claude Code key" and the filter that lists that one folder only.

function put(root: string, rel: string, text = 'x\n'): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

interface Mem {
  name: string;
  folder: string;
}
interface Note {
  place: string;
  folder: string | null;
  why: string;
}
interface Agent {
  id: string;
  memory: Mem[];
  memoryNotes: Note[];
}

function report(project: string, home: string, env: Record<string, string> = {}, agent = 'claude-code'): { text: string; agent: Agent; code: number } {
  const t = loadsCommand(['--agent', agent], { cwd: project, home, env });
  const j = loadsCommand(['--json', '--agent', agent], { cwd: project, home, env });
  const a = (JSON.parse(j.stdout) as { agents: Agent[] }).agents[0];
  assert.ok(a !== undefined);
  return { text: t.stdout, agent: a, code: t.exitCode };
}

/** A project folder and a home folder, both new, with no `.git` anywhere above the project. */
function setup(): { root: string; home: string; project: string } {
  const root = tempDir('loads-key');
  const home = join(root, 'home');
  const project = join(root, 'work', 'app');
  mkdirSync(home, { recursive: true });
  mkdirSync(project, { recursive: true });
  return { root, home, project };
}

const noGit = (): GitEntry => 'none';

describe("this project's Claude Code key (claudeKeyOf, claudeProjectKey, claudeMemoryKey)", () => {
  it('every character that is not an ASCII letter or digit becomes a dash: spaces, dots, underscores, non-ASCII', () => {
    assert.equal(claudeKeyOf('/home/user'), '-home-user');
    assert.equal(claudeKeyOf('/Users/ann/My Project.v2/app_x'), '-Users-ann-My-Project-v2-app-x');
    assert.equal(claudeKeyOf('/home/ann/café/日本'), '-home-ann-caf----');
    assert.equal(claudeKeyOf('C:\\Users\\ann\\proj'), 'C--Users-ann-proj');
    // Case is kept: on Linux these are two projects.
    assert.notEqual(claudeKeyOf('/home/u/Fin'), claudeKeyOf('/home/u/fin'));
  });

  it('a name over 200 characters has a hash the page does not specify: the key is unknown, never guessed', () => {
    const at200 = `/${'a'.repeat(199)}`;
    assert.equal(claudeKeyOf(at200)?.length, 200);
    assert.equal(claudeKeyOf(`/${'a'.repeat(200)}`), null);
  });

  it("takes the key from the transcript's folder first, then from the start folder; never from the current folder", () => {
    const home = '/home/u';
    const t = claudeProjectKey({ transcriptPath: '/home/u/.claude/projects/-home-u/abc.jsonl', startFolder: '/home/u/work/app', home });
    assert.deepEqual([t.ok, t.ok && t.key, t.ok && t.from], [true, '-home-u', 'transcript']);
    const nested = claudeProjectKey({ transcriptPath: '/home/u/.claude/projects/-home-u/abc/subagents/agent-1.jsonl', home });
    assert.deepEqual([nested.ok, nested.ok && nested.key], [true, '-home-u']);
    const s = claudeProjectKey({ startFolder: '/home/u/work/app', home });
    assert.deepEqual([s.ok, s.ok && s.key, s.ok && s.from], [true, '-home-u-work-app', 'start-folder']);
    const none = claudeProjectKey({ home });
    assert.equal(none.ok, false);
    assert.ok(!none.ok && /no transcript path and no start folder/.test(none.why));
    // A transcript outside the config folder's projects folder names no key, whatever its parent folder is called.
    for (const bad of ['/home/u/.claude/projects/abc.jsonl', 'abc.jsonl', '/tmp/x.jsonl', '/a/b/-home-u-other/t.jsonl']) {
      const r = claudeProjectKey({ transcriptPath: bad, home });
      assert.equal(r.ok, false, bad);
    }
  });

  it('honours CLAUDE_CONFIG_DIR for the config folder, and CLAUDE_CODE_PROJECT_DIR_NAME only beside it', () => {
    const home = '/home/u';
    const c = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CONFIG_DIR: '/srv/a' } });
    assert.deepEqual([c.projects, c.ok && c.key], [join('/srv/a', 'projects'), '-home-u-app']);
    const pinned = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CONFIG_DIR: '/srv/a', CLAUDE_CODE_PROJECT_DIR_NAME: 'work' } });
    assert.deepEqual([pinned.ok && pinned.key, pinned.ok && pinned.from], ['work', 'pinned']);
    const ignored = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CODE_PROJECT_DIR_NAME: 'work' } });
    assert.equal(ignored.ok && ignored.key, '-home-u-app', 'the name is ignored without CLAUDE_CONFIG_DIR');
    const invalid = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CONFIG_DIR: '/srv/a', CLAUDE_CODE_PROJECT_DIR_NAME: 'a/b' } });
    assert.equal(invalid.ok && invalid.key, '-home-u-app', 'an invalid name is ignored');
    const device = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CONFIG_DIR: '/srv/a', CLAUDE_CODE_PROJECT_DIR_NAME: 'CON' } });
    assert.equal(device.ok && device.key, '-home-u-app', 'a Windows device name is ignored');
    const rel = claudeProjectKey({ startFolder: '/home/u/app', home, env: { CLAUDE_CONFIG_DIR: 'conf' } });
    assert.equal(rel.ok, false, 'a relative CLAUDE_CONFIG_DIR is not guessed at');
  });

  it('memory follows the git repository: the top folder when .git is a folder there or above; unknown in a worktree', () => {
    const home = '/home/u';
    const git = (map: Record<string, GitEntry>) => (folder: string): GitEntry => map[folder] ?? 'none';
    const top = claudeMemoryKey({ startFolder: '/home/u/repo', home, gitEntry: git({ '/home/u/repo': 'folder' }) });
    assert.deepEqual([top.ok && top.key, top.ok && top.repo], ['-home-u-repo', '/home/u/repo']);
    const sub = claudeMemoryKey({ startFolder: '/home/u/repo/pkg/a', home, gitEntry: git({ '/home/u/repo': 'folder' }) });
    assert.deepEqual([sub.ok && sub.key, sub.ok && sub.from], ['-home-u-repo', 'repository'], 'a subfolder shares the repository key');
    const outside = claudeMemoryKey({ startFolder: '/home/u/notes', home, gitEntry: noGit });
    assert.deepEqual([outside.ok && outside.key, outside.ok && outside.from], ['-home-u-notes', 'start-folder']);
    const worktree = claudeMemoryKey({ startFolder: '/home/u/wt', home, gitEntry: git({ '/home/u/wt': 'file' }) });
    assert.ok(!worktree.ok && /worktree or submodule/.test(worktree.why), 'a worktree: could not tell');
    const inWorktree = claudeMemoryKey({ startFolder: '/home/u/wt/src', home, gitEntry: git({ '/home/u/wt': 'file' }) });
    assert.equal(inWorktree.ok, false, 'a subfolder of a worktree: could not tell');
    const unread = claudeMemoryKey({ startFolder: '/home/u/x', home, gitEntry: git({ '/home/u': 'unknown' }) });
    assert.equal(unread.ok, false, 'a .git that could not be looked at: could not tell');
    const pinned = claudeMemoryKey({ startFolder: '/home/u/wt', home, env: { CLAUDE_CONFIG_DIR: '/srv/a', CLAUDE_CODE_PROJECT_DIR_NAME: 'work' }, gitEntry: git({ '/home/u/wt': 'file' }) });
    assert.deepEqual([pinned.ok && pinned.key, pinned.ok && pinned.folder], ['work', join('/srv/a', 'projects', 'work', 'memory')]);
  });

  it('the folder table names the key rule for the Claude Code row, with its pages and the day read', () => {
    const row = AGENT_FOLDERS.find((a) => a.id === 'claude-code')?.memory.find((m) => m.path.includes('*'));
    assert.ok(row?.projectKey !== undefined);
    assert.equal(row.projectKey.rule, 'claude-code');
    assert.ok(row.projectKey.sources.includes('https://code.claude.com/docs/en/memory.md'));
    assert.ok(row.projectKey.sources.includes('https://code.claude.com/docs/en/sessions.md'));
    assert.equal(row.projectKey.read, '2026-12-16');
    const qwen = AGENT_FOLDERS.find((a) => a.id === 'qwen-code')?.memory.find((m) => m.path.includes('*'));
    assert.ok(qwen !== undefined && qwen.projectKey === undefined, "Qwen Code's key rule is not on a page read");
    const undated = AGENT_FOLDERS.map((a) => (a.id === 'claude-code' ? { ...a, memory: a.memory.map((m) => (m.projectKey === undefined ? m : { ...m, projectKey: { ...m.projectKey, read: 'soon' } })) } : a));
    assert.ok(folderTableProblems(undated).some((p) => /claude-code: no date the memory key pages were read/.test(p)));
  });
});

describe('openmorals loads lists only this project\'s Claude Code memory', () => {
  it("another project's memory is not listed; this project's is", () => {
    const d = setup();
    const own = claudeKeyOf(d.project) ?? '';
    put(d.home, `.claude/projects/${own}/memory/MEMORY.md`, 'own\n');
    put(d.home, '.claude/projects/-elsewhere-client/memory/client-merger-terms.md', 'other\n');
    const r = report(d.project, d.home);
    assert.equal(r.code, 0);
    assert.ok(!r.text.includes('client-merger-terms'), "another project's memory file name was printed");
    assert.ok(!r.text.includes('-elsewhere-client'), "another project's key was printed");
    assert.deepEqual(r.agent.memory.map((m) => m.name), ['MEMORY.md']);
    assert.equal(r.agent.memory[0]?.folder, `~/.claude/projects/${own}/memory`);
    assert.match(r.text, new RegExp(`Memory folder: ~/\\.claude/projects/${own}/memory: `));
  });

  it('a project path with spaces, dots and non-ASCII characters maps to its key', () => {
    const d = setup();
    const project = join(d.root, 'My Work.v2', 'café app');
    mkdirSync(project, { recursive: true });
    const own = claudeKeyOf(project) ?? '';
    assert.match(own, /-My-Work-v2-caf--app$/);
    put(d.home, `.claude/projects/${own}/memory/notes.md`);
    put(d.home, '.claude/projects/-x/memory/other.md');
    const r = report(project, d.home);
    assert.deepEqual(r.agent.memory.map((m) => m.name), ['notes.md']);
  });

  it('a session started in a subfolder of a repository uses the repository\'s key; loads finds the same', () => {
    const d = setup();
    mkdirSync(join(d.project, '.git'), { recursive: true });
    const sub = join(d.project, 'packages', 'web');
    mkdirSync(sub, { recursive: true });
    put(d.home, `.claude/projects/${claudeKeyOf(d.project) ?? ''}/memory/MEMORY.md`);
    put(d.home, `.claude/projects/${claudeKeyOf(sub) ?? ''}/memory/stale.md`);
    const r = report(sub, d.home);
    assert.deepEqual(r.agent.memory.map((m) => m.name), ['MEMORY.md']);
    assert.match(r.text, /Memory folder: [^\n]*in the git repository at /);
  });

  it('in a git worktree loads cannot tell which key the host uses without git: it lists nothing and says why', () => {
    const d = setup();
    put(d.project, '.git', 'gitdir: /somewhere/.git/worktrees/app\n');
    put(d.home, `.claude/projects/${claudeKeyOf(d.project) ?? ''}/memory/MEMORY.md`);
    put(d.home, '.claude/projects/-somewhere/memory/main.md');
    const r = report(d.project, d.home);
    assert.deepEqual(r.agent.memory, []);
    assert.ok(!r.text.includes('main.md'));
    assert.match(r.text, /Memory not listed: ~\/\.claude\/projects\/\*\/memory: could not tell [^\n]*worktree or submodule[^\n]*does not run git/);
  });

  it('no key computable (a path over 200 characters): nothing listed, and a line says why', () => {
    const d = setup();
    let project = d.project;
    while ((claudeKeyOf(project) ?? 'x'.repeat(201)).length <= 200) project = join(project, 'a-long-folder-name-for-the-test');
    mkdirSync(project, { recursive: true });
    put(d.home, '.claude/projects/-other/memory/other.md');
    const r = report(project, d.home);
    assert.deepEqual(r.agent.memory, []);
    assert.match(r.text, /Memory not listed: [^\n]*longer than 200 characters/);
  });

  it('CLAUDE_CONFIG_DIR moves the folder looked in; outside the home folder it is named and not listed', () => {
    const d = setup();
    const own = claudeKeyOf(d.project) ?? '';
    put(d.home, `.claude-work/projects/${own}/memory/w.md`);
    put(d.home, `.claude/projects/${own}/memory/default.md`);
    const r = report(d.project, d.home, { CLAUDE_CONFIG_DIR: join(d.home, '.claude-work') });
    assert.deepEqual(r.agent.memory.map((m) => [m.folder, m.name]), [[`~/.claude-work/projects/${own}/memory`, 'w.md']]);
    const away = join(d.root, 'srv');
    put(away, `projects/${own}/memory/far.md`);
    const far = report(d.project, d.home, { CLAUDE_CONFIG_DIR: away });
    assert.deepEqual(far.agent.memory, []);
    assert.match(far.text, /Memory not listed: [^\n]*outside the home folder/);
  });

  it('a relative CLAUDE_CONFIG_DIR is not looked up from the current folder: a line says why', () => {
    const d = setup();
    const r = report(d.project, d.home, { CLAUDE_CONFIG_DIR: 'rel/claude' });
    assert.deepEqual(r.agent.memory, []);
    assert.match(r.text, /Memory not listed: [^\n]*could not tell/);
  });

  it('--home names another home: CLAUDE_CONFIG_DIR and CLAUDE_CODE_PROJECT_DIR_NAME from the environment are not read', () => {
    const d = setup();
    const own = claudeKeyOf(d.project) ?? '';
    put(d.home, `.claude-work/projects/pinned/memory/w.md`);
    put(d.home, `.claude/projects/${own}/memory/default.md`);
    const env = { CLAUDE_CONFIG_DIR: join(d.home, '.claude-work'), CLAUDE_CODE_PROJECT_DIR_NAME: 'pinned' };
    const moved = report(d.project, d.home, env);
    assert.deepEqual(moved.agent.memory.map((m) => m.name), ['w.md']);
    const j = loadsCommand(['--json', '--agent', 'claude-code', '--home', d.home], { cwd: d.project, home: '/nowhere', env });
    const a = (JSON.parse(j.stdout) as { agents: Agent[] }).agents[0];
    assert.deepEqual(a?.memory.map((m) => [m.folder, m.name]), [[`~/.claude/projects/${own}/memory`, 'default.md']]);
  });

  it('the claude.ai skills line and the memory folder read CLAUDE_CONFIG_DIR by one rule: empty is unset, relative is unknown', () => {
    const d = setup();
    const own = claudeKeyOf(d.project) ?? '';
    put(d.home, `.claude/projects/${own}/memory/default.md`);
    put(d.home, '.claude/settings.json', '{ "syncClaudeAiSkills": false }\n');
    const skills = (env: Record<string, string>): { state: string; why: string } | undefined => {
      const j = loadsCommand(['--json', '--agent', 'claude-code'], { cwd: d.project, home: d.home, env });
      return (JSON.parse(j.stdout) as { accountSkills: { state: string; why: string }[] }).accountSkills[0];
    };
    assert.deepEqual(report(d.project, d.home, { CLAUDE_CONFIG_DIR: '' }).agent.memory.map((m) => m.name), ['default.md']);
    assert.equal(skills({ CLAUDE_CONFIG_DIR: '' })?.state, 'off');
    assert.deepEqual(report(d.project, d.home, { CLAUDE_CONFIG_DIR: 'rel/claude' }).agent.memory, []);
    const rel = skills({ CLAUDE_CONFIG_DIR: 'rel/claude' });
    assert.equal(rel?.state, 'unknown');
    assert.match(rel?.why ?? '', /CLAUDE_CONFIG_DIR is not a full path \(rel\/claude\)/);
  });

  it("Qwen Code's per-project memory is not listed, since its page does not say how the folder name is made", () => {
    const d = setup();
    put(d.home, '.qwen/projects/-work-app/memory/pinned/b.md');
    const r = report(d.project, d.home, {}, 'qwen-code');
    assert.deepEqual(r.agent.memory, []);
    assert.match(r.text, /Memory not listed: ~\/\.qwen\/projects\/\*\/memory: [^\n]*does not say how/);
  });

  it('nothing is said about memory where the agent has no projects folder', () => {
    const d = setup();
    const r = report(d.project, d.home);
    assert.deepEqual(r.agent.memoryNotes, []);
    assert.match(r.text, /nothing found here/);
  });
});

describe('runDoctor, exported: doctor\'s checks without the self-test', () => {
  it('reports the hook found and skips the self-test, as doctor --no-run does', async () => {
    const { runDoctor } = await import('../src/index.js');
    const home = tempDir('doctor-home');
    const project = tempDir('doctor-project');
    put(project, '.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'openmorals hook claude-code' }] }] } }));
    const r = runDoctor(project, { env: { PATH: process.env['PATH'] ?? '', HOME: home }, home, system: { claudeManagedDir: null, codexRequirements: null } });
    assert.ok(r.hosts.includes('claude-code'));
    assert.deepEqual(r.checks.filter((c) => c.check.startsWith('self-test')).map((c) => [c.check, c.status, c.detail]), [['self-test', 'skipped', '--no-run']]);
  });
});
