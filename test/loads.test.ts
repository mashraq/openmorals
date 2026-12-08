import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { AGENT_FOLDERS } from '../src/hosts/folders.js';
import { buildLoadsReport, formatLoadsText, type LoadsDisk } from '../src/loads.js';
import { LOADS_USAGE, loadsCommand, loadsReport, nodeLoadsDisk } from '../src/loads-command.js';
import { REPO_ROOT, tempDir } from './helpers.js';

// 0.66.0: `openmorals loads` (Preview), a read-only report of what each agent in the folder table would load in this
// project and for this user. Every test uses a temporary home and a temporary project.

const CLI = join(REPO_ROOT, 'dist', 'src', 'cli.js');
const MARKER = 'MARKER-7f3a-never-printed';

function put(root: string, rel: string, text = 'x\n'): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

function skill(root: string, folder: string, name: string): void {
  put(root, `${folder}/${name}/SKILL.md`, `---\nname: ${name}\ndescription: test skill\n---\nbody\n`);
}

function snapshot(dir: string): string[] {
  return readdirSync(dir, { recursive: true }).map(String).sort().map((p) => {
    const st = statSync(join(dir, p), { throwIfNoEntry: false });
    return `${p}:${st === undefined ? 'link' : `${st.size}:${st.mtimeMs}`}`;
  });
}

function dirs(): { project: string; home: string } {
  return { project: tempDir('loads-project'), home: tempDir('loads-home') };
}

function run(args: string[], d: { project: string; home: string }): { code: number; stdout: string; stderr: string } {
  const r = loadsCommand(args, { cwd: d.project, home: d.home });
  return { code: r.exitCode, stdout: r.stdout, stderr: r.stderr };
}

describe('openmorals loads (Preview, 0.66.0)', () => {
  it('a user-level skill shows under "loads in every project"', () => {
    const d = dirs();
    skill(d.home, '.claude/skills', 'deploy');
    const r = run([], d);
    assert.equal(r.code, 0, r.stderr);
    const every = r.stdout.split('\nLoads in every project')[1] ?? '';
    assert.match(every, /~\/\.claude\/skills\/deploy \(skill\): [^\n]*claude-code/);
    const json = JSON.parse(run(['--json'], d).stdout) as { everyProject: { path: string; kind: string; agents: string[] }[] };
    const e = json.everyProject.find((x) => x.path === '~/.claude/skills/deploy');
    assert.ok(e !== undefined && e.kind === 'skill' && e.agents.includes('claude-code'));
  });

  it('one skill in both project folders an agent reads shows under "read twice" for that agent', () => {
    const d = dirs();
    skill(d.project, '.agents/skills', 'review');
    skill(d.project, '.claude/skills', 'review');
    const json = JSON.parse(run(['--json'], d).stdout) as { readTwice: { skill: string; folders: string[]; agents: string[] }[] };
    const t = json.readTwice.find((x) => x.skill === 'review');
    assert.ok(t !== undefined, 'review is read twice');
    assert.deepEqual(t.folders, ['.agents/skills', '.claude/skills']);
    assert.ok(t.agents.includes('cursor'), 'cursor reads both folders');
    assert.ok(!t.agents.includes('claude-code'), 'claude-code reads only .claude/skills');
    assert.ok(!t.agents.includes('codex'), 'codex reads only .agents/skills');
    assert.match(run([], d).stdout, /Read twice[^\n]*\n {2}review in \.agents\/skills and \.claude\/skills: [^\n]*cursor/);
  });

  it('a marker planted in a memory file appears nowhere in the output; the files are listed by name and size', () => {
    const d = dirs();
    put(d.home, '.claude/projects/app/memory/notes.md', `${MARKER}\nsecond line ${MARKER}\n`);
    put(d.home, '.codex/memories/a.md', `${MARKER}\n`);
    put(d.project, '.agents/memory/deploy.md', `${MARKER}\n`);
    put(d.home, '.openclaw/workspace/DREAMS.md', `${MARKER}\n`);
    put(d.home, '.qwen/projects/-work-app/memory/pinned/b.md', `${MARKER}\n`);
    for (const args of [[], ['--json']]) {
      const r = run(args, d);
      assert.equal(r.code, 0, r.stderr);
      assert.ok(!r.stdout.includes(MARKER), `the memory text leaked into ${args.join(' ') || 'the text'} output`);
      assert.ok(!r.stderr.includes(MARKER));
    }
    const text = run([], d).stdout;
    assert.match(text, /~\/\.claude\/projects\/app\/memory\/notes\.md {2}\d+ bytes/);
    assert.match(text, /\.agents\/memory\/deploy\.md {2}\d+ bytes/);
    assert.match(text, /~\/\.qwen\/projects\/-work-app\/memory\/pinned\/b\.md/);
  });

  it('never opens a memory file, even to read its start', () => {
    const d = dirs();
    put(d.home, '.claude/projects/app/memory/notes.md', `${MARKER}\n`);
    put(d.project, 'CLAUDE.md', 'see @AGENTS.md\n');
    put(d.project, 'AGENTS.md', 'a\n');
    const real = nodeLoadsDisk();
    const opened: string[] = [];
    const disk: LoadsDisk = { ...real, head: (abs, max) => (opened.push(abs), real.head(abs, max)) };
    buildLoadsReport({ project: d.project, home: d.home }, disk);
    assert.ok(opened.length > 0, 'an instruction file is read for its imports');
    assert.deepEqual(opened.filter((p) => p.includes('memory')), []);
  });

  it('a linked folder is reported as a link and not followed', () => {
    const d = dirs();
    const outside = tempDir('loads-outside');
    skill(outside, 'skills', 'planted');
    put(outside, 'mem/secret-name.md', `${MARKER}\n`);
    mkdirSync(join(d.project, '.claude'), { recursive: true });
    symlinkSync(join(outside, 'skills'), join(d.project, '.claude', 'skills'), 'dir');
    mkdirSync(join(d.home, '.codex'), { recursive: true });
    symlinkSync(join(outside, 'mem'), join(d.home, '.codex', 'memories'), 'dir');
    symlinkSync(outside, join(d.project, '.agents'), 'dir');
    put(d.project, 'linked-target.md', 'x\n');
    symlinkSync(join(d.project, 'linked-target.md'), join(d.project, 'GEMINI.md'));
    const r = run([], d);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(!r.stdout.includes('planted'), 'a skill behind a linked folder was listed');
    assert.ok(!r.stdout.includes('secret-name'), 'a memory file behind a linked folder was listed');
    assert.match(r.stdout, /\.claude\/skills -> [^\n]*skills \(link, not followed\)/);
    assert.match(r.stdout, /~\/\.codex\/memories -> [^\n]*mem \(link, not followed\)/);
    assert.match(r.stdout, /\.agents -> [^\n]* \(link, not followed\)/);
    assert.match(r.stdout, /GEMINI\.md {2}project {2}link, not followed -> /);
  });

  it('lists instruction files with level and size, and what is not read', () => {
    const d = dirs();
    put(d.project, 'CLAUDE.md', 'hello\n');
    put(d.project, 'AGENTS.md', 'agents\n');
    put(d.project, 'AGENTS.override.md', 'override\n');
    put(d.home, '.claude/CLAUDE.md', 'user\n');
    const json = JSON.parse(run(['--json'], d).stdout) as { agents: { id: string; instructions: { path: string; level: string; bytes: number }[] }[]; notRead: { agent: string; path: string; why: string }[] };
    const claude = json.agents.find((a) => a.id === 'claude-code');
    assert.deepEqual(claude?.instructions.map((f) => [f.path, f.level, f.bytes]), [['CLAUDE.md', 'project', 6], ['~/.claude/CLAUDE.md', 'user', 5]]);
    assert.ok(json.notRead.some((n) => n.agent === 'claude-code' && n.path === 'AGENTS.md' && /CLAUDE\.md/.test(n.why)));
    const codex = json.agents.find((a) => a.id === 'codex');
    assert.deepEqual(codex?.instructions.map((f) => f.path), ['AGENTS.override.md']);
    assert.ok(json.notRead.some((n) => n.agent === 'codex' && n.path === 'AGENTS.md'));
    put(d.project, 'CLAUDE.md', 'see @AGENTS.md\n');
    const again = JSON.parse(run(['--json', '--agent', 'claude-code'], d).stdout) as { agents: { instructions: { path: string; via: string | null }[] }[] };
    assert.deepEqual(again.agents[0]?.instructions.find((f) => f.path === 'AGENTS.md')?.via, 'CLAUDE.md');
  });

  it('every agent line says whether a live run has checked it, and the report is labelled Preview', () => {
    const d = dirs();
    const r = run([], d);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^openmorals loads \(Preview\)/);
    for (const a of AGENT_FOLDERS) assert.match(r.stdout, new RegExp(`^${a.id} \\(${a.name.replace(/[()]/g, '\\$&')}\\): not checked in a live run`, 'm'));
    assert.match(LOADS_USAGE, /openmorals loads \[--agent <id>\]\.\.\. \[--json\]/);
    assert.match(LOADS_USAGE, /Preview/);
  });

  it('--agent narrows the report; an unknown agent or option is a usage error', () => {
    const d = dirs();
    const json = JSON.parse(run(['--json', '--agent', 'codex', '--agent', 'qwen-code'], d).stdout) as { agents: { id: string }[] };
    assert.deepEqual(json.agents.map((a) => a.id), ['codex', 'qwen-code']);
    assert.equal(run(['--agent', 'nope'], d).code, 64);
    assert.equal(run(['--write'], d).code, 64);
    assert.equal(run(['extra'], d).code, 64);
  });

  it('stops at the cap of entries per folder and says so', () => {
    const d = dirs();
    for (const n of ['a', 'b', 'c', 'd', 'e']) skill(d.project, '.agents/skills', n);
    const r = loadsReport({ project: d.project, home: d.home, agents: ['codex'], limits: { entriesPerFolder: 3 } });
    assert.deepEqual(r.agents[0]?.skills.map((s) => s.name), ['a', 'b', 'c']);
    assert.deepEqual(r.cut, ['.agents/skills']);
    assert.match(formatLoadsText(r), /Stopped at the cap[^\n]*\n {2}\.agents\/skills/);
  });

  it('exit 2 when a folder cannot be read, never an empty report as if nothing loads', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
    const d = dirs();
    mkdirSync(join(d.project, '.claude', 'skills'), { recursive: true });
    chmodSync(join(d.project, '.claude', 'skills'), 0o000);
    try {
      const r = run([], d);
      assert.equal(r.code, 2);
      assert.match(r.stdout, /Could not read[^\n]*\n {2}\.claude\/skills: /);
    } finally {
      chmodSync(join(d.project, '.claude', 'skills'), 0o755);
    }
    const gone = run([], { project: join(d.project, 'missing'), home: d.home });
    assert.equal(gone.code, 2);
    assert.equal(gone.stdout, '');
    assert.match(gone.stderr, /could not read the project folder/);
  });

  it('writes nothing, in the project or the home folder', () => {
    const d = dirs();
    skill(d.home, '.claude/skills', 'deploy');
    put(d.project, 'AGENTS.md', 'a\n');
    put(d.home, '.codex/memories/a.md', 'm\n');
    const before = [snapshot(d.project), snapshot(d.home)];
    run([], d);
    run(['--json'], d);
    assert.deepEqual([snapshot(d.project), snapshot(d.home)], before);
  });

  it('runs from the command line with the home from the environment', () => {
    const d = dirs();
    skill(d.home, '.agents/skills', 'lint');
    const r = spawnSync(process.execPath, [CLI, 'loads', '--agent', 'codex'], { cwd: d.project, encoding: 'utf8', env: { ...process.env, HOME: d.home, USERPROFILE: d.home, OPENMORALS_HOME: join(d.home, 'cfg') } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /lint {2}~\/\.agents\/skills/);
  });
});
