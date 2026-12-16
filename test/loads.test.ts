import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { claudeKeyOf } from '../src/hosts/claude-key.js';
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

/** This project's Claude Code memory folder below the home folder (since 0.70.1 only this one is listed). */
function ownMemory(project: string): string {
  return `.claude/projects/${claudeKeyOf(project) ?? 'no-key'}/memory`;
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
    put(d.home, `${ownMemory(d.project)}/notes.md`, `${MARKER}\nsecond line ${MARKER}\n`);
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
    assert.ok(text.includes(`~/${ownMemory(d.project)}/notes.md  `), 'this project\'s memory file is listed by name and size');
    assert.match(text, /\.agents\/memory\/deploy\.md {2}\d+ bytes/);
    assert.match(text, /Memory not listed: ~\/\.qwen\/projects\/\*\/memory: /, 'Qwen Code\'s folder name rule is not documented, so none is listed');
  });

  it('never opens a memory file, even to read its start', () => {
    const d = dirs();
    put(d.home, `${ownMemory(d.project)}/notes.md`, `${MARKER}\n`);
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

// 0.69.0: hooks (events as counts, whether the OpenMorals hook is among them, what the agent's documentation says
// happens when a hook fails) and MCP server names; an estimate of each instruction file's and skill's size; --help,
// --project and --home. A hook's command and an MCP entry's command, arguments, environment and address are never
// printed. Every test uses a temporary home and a temporary project.

const TOKEN = 'TOKEN-5d2b-never-printed';
const OM = 'openmorals hook claude-code';

function json(v: unknown): string {
  return `${JSON.stringify(v, null, 2)}\n`;
}

interface HookFileJson {
  path: string;
  level: string;
  events: Record<string, number> | null;
  openmorals: string[];
  error: string | null;
  link: string | null;
}
interface AgentJson {
  id: string;
  hooks: { files: HookFileJson[]; onFailure: { says: string; source: string; read: string } | null; notCounted: { path: string; level: string; why: string }[] } | null;
  mcp: { files: { path: string; level: string; servers: string[] | null; error: string | null }[] } | null;
  instructions: { path: string; bytes: number | null; aboutTokens: number | null }[];
  skills: { name: string; bytes: number | null; aboutTokens: number | null }[];
  memory: Record<string, unknown>[];
  size: { bytes: number; aboutTokens: number; files: number; notCounted: number };
}

function agentJson(d: { project: string; home: string }, id: string): AgentJson {
  const r = JSON.parse(run(['--json', '--agent', id], d).stdout) as { agents: AgentJson[] };
  const a = r.agents[0];
  assert.ok(a !== undefined, id);
  return a;
}

/** The text block of one agent: from its line to the next blank line. */
function block(text: string, id: string): string {
  const at = text.indexOf(`\n${id} (`);
  assert.ok(at >= 0, `no line for ${id}`);
  const end = text.indexOf('\n\n', at + 1);
  return text.slice(at + 1, end === -1 ? undefined : end);
}

describe('openmorals loads: hooks and MCP server names (0.69.0)', () => {
  it('counts the hook events in each file the agent reads, here and at user level, with whether the OpenMorals hook is among them', () => {
    const d = dirs();
    put(d.project, '.claude/settings.json', json({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `${OM} --unattended` }, { type: 'command', command: 'lint.sh' }] }], Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } }));
    put(d.home, '.claude/settings.json', json({ hooks: { PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'fmt.sh' }] }] } }));
    const r = run(['--agent', 'claude-code'], d);
    assert.equal(r.code, 0, r.stderr);
    const b = block(r.stdout, 'claude-code');
    assert.match(b, /\n {4}\.claude\/settings\.json {2}project {2}PreToolUse 2, Stop 1\n/);
    assert.match(b, /\n {4}~\/\.claude\/settings\.json {2}user {2}PostToolUse 1\n/);
    assert.match(b, /OpenMorals hook: yes, on PreToolUse in \.claude\/settings\.json/);
    const a = agentJson(d, 'claude-code');
    assert.deepEqual(a.hooks?.files.map((f) => [f.path, f.level, f.events, f.openmorals]), [
      ['.claude/settings.json', 'project', { PreToolUse: 2, Stop: 1 }, ['PreToolUse']],
      ['~/.claude/settings.json', 'user', { PostToolUse: 1 }, []],
    ]);
    put(d.project, '.claude/settings.json', json({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } }));
    assert.match(block(run(['--agent', 'claude-code'], d).stdout, 'claude-code'), /OpenMorals hook: not among them/);
  });

  it('counts the flat hook lists, the hook folders and the TOML hooks other agents read', () => {
    const d = dirs();
    put(d.project, '.cursor/hooks.json', json({ version: 1, hooks: { preToolUse: [{ command: 'a.sh' }, { command: 'b.sh' }], stop: [{ command: 'c.sh' }] } }));
    put(d.project, '.github/hooks/one.json', json({ version: 1, hooks: { preToolUse: [{ type: 'command', bash: OM }] } }));
    put(d.project, '.github/hooks/two.json', json({ version: 1, hooks: { sessionStart: [{ type: 'command', bash: 'x.sh' }] } }));
    put(d.project, '.vibe/hooks.toml', '[[hooks]]\ntype = "pre_tool"\ncommand = "a.sh"\n\n[[hooks]]\ntype = "pre_tool"\ncommand = "b.sh"\n');
    put(d.project, '.factory/hooks.json', json({ PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'x.sh' }] }] }));
    assert.deepEqual(agentJson(d, 'cursor').hooks?.files.find((f) => f.path === '.cursor/hooks.json')?.events, { preToolUse: 2, stop: 1 });
    const copilot = agentJson(d, 'copilot-cli').hooks?.files ?? [];
    assert.deepEqual(copilot.map((f) => [f.path, f.events, f.openmorals]), [['.github/hooks/one.json', { preToolUse: 1 }, ['preToolUse']], ['.github/hooks/two.json', { sessionStart: 1 }, []]]);
    assert.deepEqual(agentJson(d, 'mistral-vibe').hooks?.files.map((f) => [f.path, f.events]), [['.vibe/hooks.toml', { pre_tool: 2 }]]);
    assert.deepEqual(agentJson(d, 'factory-droid').hooks?.files.map((f) => [f.path, f.events]), [['.factory/hooks.json', { PreToolUse: 1 }]]);
  });

  it('says what the agent\'s documentation says happens when a hook fails, with the address and the date, where the table has it', () => {
    const d = dirs();
    put(d.project, '.claude/settings.json', json({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } }));
    put(d.project, '.devin/hooks.v1.json', json({ Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] }));
    const text = run([], d).stdout;
    assert.match(block(text, 'claude-code'), /When a hook fails or times out: [^\n]*run[^\n]*\(documentation read 2026-12-08: https:\/\/code\.claude\.com\/docs\/en\/hooks\.md\)/);
    assert.match(block(text, 'devin'), /When a hook fails or times out: not in the table/);
    const a = agentJson(d, 'claude-code');
    assert.equal(a.hooks?.onFailure?.source, 'https://code.claude.com/docs/en/hooks.md');
    assert.equal(a.hooks?.onFailure?.read, '2026-12-08');
  });

  it('lists the MCP servers configured by name only', () => {
    const d = dirs();
    put(d.project, '.mcp.json', json({ mcpServers: { github: { command: 'gh-mcp', args: [] }, linear: { url: 'https://example.com/mcp' } } }));
    put(d.home, '.claude.json', json({ mcpServers: { notes: { command: 'n' } }, projects: { [d.project]: { mcpServers: { local: { command: 'l' } } }, '/elsewhere': { mcpServers: { other: { command: 'o' } } } } }));
    put(d.project, '.codex/config.toml', 'model = "x"\n\n[mcp_servers.docs]\ncommand = "docs-mcp"\n\n[mcp_servers.docs.env]\nA = "b"\n\n[mcp_servers."two words"]\nurl = "https://example.com"\n');
    put(d.home, '.vibe/config.toml', '[[mcp_servers]]\nname = "search"\ntransport = "stdio"\ncommand = "s"\n');
    const claude = agentJson(d, 'claude-code').mcp?.files ?? [];
    assert.deepEqual(claude.map((f) => [f.path, f.servers]), [['.mcp.json', ['github', 'linear']], ['~/.claude.json', ['notes']], ['~/.claude.json', ['local']]]);
    assert.deepEqual(agentJson(d, 'codex').mcp?.files.map((f) => [f.path, f.servers]), [['.codex/config.toml', ['docs', 'two words']]]);
    assert.deepEqual(agentJson(d, 'mistral-vibe').mcp?.files.map((f) => [f.path, f.servers]), [['~/.vibe/config.toml', ['search']]]);
    const b = block(run([], d).stdout, 'claude-code');
    assert.match(b, /MCP servers \(names only\):\n {4}\.mcp\.json {2}project {2}github, linear\n/);
    assert.ok(!b.includes('other'), 'a server of another project was listed');
  });

  it('a token planted in a hook command and in an MCP entry\'s command, arguments, environment or address is nowhere in the output', () => {
    const d = dirs();
    put(d.project, '.claude/settings.json', json({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `curl -H "Authorization: ${TOKEN}" x`, args: [TOKEN] }] }] }, env: { KEY: TOKEN } }));
    put(d.home, '.claude/settings.json', json({ hooks: { Stop: [{ hooks: [{ type: 'command', command: `echo ${TOKEN}` }] }] } }));
    put(d.project, '.cursor/hooks.json', json({ version: 1, hooks: { preToolUse: [{ command: `run ${TOKEN}` }] } }));
    put(d.project, '.github/hooks/h.json', json({ version: 1, hooks: { preToolUse: [{ type: 'command', bash: TOKEN, powershell: TOKEN, env: { T: TOKEN } }] } }));
    put(d.project, '.vibe/hooks.toml', `[[hooks]]\ntype = "pre_tool"\ncommand = "${TOKEN}"\n`);
    put(d.project, '.mcp.json', json({ mcpServers: { github: { command: TOKEN, args: ['--token', TOKEN], env: { GITHUB_TOKEN: TOKEN } }, remote: { type: 'http', url: `https://example.com/${TOKEN}`, headers: { Authorization: TOKEN } } } }));
    put(d.home, '.claude.json', json({ oauthAccount: TOKEN, mcpServers: { notes: { command: 'n', env: { K: TOKEN } } }, projects: { [d.project]: { history: [TOKEN], mcpServers: { local: { args: [TOKEN] } } } } }));
    put(d.project, '.codex/config.toml', `[mcp_servers.docs]\ncommand = "${TOKEN}"\nargs = ["${TOKEN}"]\n\n[mcp_servers.docs.env]\nAPI_KEY = "${TOKEN}"\n`);
    put(d.home, '.vibe/config.toml', `[[mcp_servers]]\nname = "search"\nurl = "https://example.com/${TOKEN}"\n`);
    // A JSON parser's message quotes about ten characters from where the text stops being JSON: a short token there.
    const SHORT = 'tkZq7Xw9';
    put(d.project, '.gemini/settings.json', `{ "mcpServers": { "a": { "command": "${TOKEN}", "env": { "K": ${SHORT} } } } }\n`);
    for (const args of [[], ['--json']]) {
      const r = run(args, d);
      for (const t of [TOKEN, SHORT]) {
        assert.ok(!r.stdout.includes(t), `the token ${t} leaked into ${args.join(' ') || 'the text'} output`);
        assert.ok(!r.stderr.includes(t), `the token ${t} leaked into stderr`);
      }
    }
    const text = run([], d).stdout;
    assert.match(block(text, 'claude-code'), /github, remote/);
    assert.match(block(text, 'claude-code'), /PreToolUse 1/);
  });

  it('a settings file that is not valid gives "could not be read" for that agent, never a count of 0', () => {
    const d = dirs();
    put(d.project, '.claude/settings.json', '{ "hooks": { "PreToolUse": [ }\n');
    put(d.project, '.mcp.json', '{ "mcpServers": [1, 2] }\n');
    put(d.project, '.codex/config.toml', 'mcp_servers = { a = { command = "x" } }\n');
    const r = run([], d);
    assert.equal(r.code, 2, 'a settings file that could not be read is exit 2, as a folder is');
    const b = block(r.stdout, 'claude-code');
    assert.match(b, /\n {4}\.claude\/settings\.json {2}project {2}could not be read: /);
    assert.doesNotMatch(b, /\.claude\/settings\.json {2}project {2}(none|0)/);
    assert.match(b, /\n {4}\.mcp\.json {2}project {2}could not be read: /);
    assert.match(block(r.stdout, 'codex'), /\n {4}\.codex\/config\.toml {2}project {2}could not be read: /);
    assert.match(r.stdout, /Could not read[^\n]*\n(?: {2}[^\n]*\n)* {2}\.claude\/settings\.json: /);
    const a = JSON.parse(run(['--json', '--agent', 'claude-code'], d).stdout) as { agents: AgentJson[] };
    const f = a.agents[0]?.hooks?.files.find((x) => x.path === '.claude/settings.json');
    assert.equal(f?.events, null);
    assert.match(f?.error ?? '', /not valid JSON/);
    assert.match(block(r.stdout, 'claude-code'), /OpenMorals hook: unknown/);
  });

  it('a linked settings file is shown as a link and not read', () => {
    const d = dirs();
    const outside = tempDir('loads-outside');
    put(outside, 'settings.json', json({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: TOKEN }] }] } }));
    mkdirSync(join(d.project, '.claude'), { recursive: true });
    symlinkSync(join(outside, 'settings.json'), join(d.project, '.claude', 'settings.json'));
    const r = run(['--agent', 'claude-code'], d);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /\.claude\/settings\.json {2}project {2}link, not followed -> /);
    assert.ok(!r.stdout.includes('PreToolUse'));
  });

  it('a file the agent reads hooks from that is not counted is named when it holds hooks; an older file is counted only while the newer one is not there', () => {
    const d = dirs();
    put(d.project, '.codex/config.toml', '[mcp_servers.docs]\ncommand = "d"\n');
    assert.deepEqual(agentJson(d, 'codex').hooks?.notCounted, []);
    put(d.project, '.codex/config.toml', `[[hooks.PreToolUse]]\nmatcher = "*"\n\n[[hooks.PreToolUse.hooks]]\ntype = "command"\ncommand = "${OM}"\n`);
    const codex = agentJson(d, 'codex').hooks;
    assert.deepEqual(codex?.notCounted.map((n) => n.path), ['.codex/config.toml']);
    assert.match(block(run(['--agent', 'codex'], d).stdout, 'codex'), /\.codex\/config\.toml {2}project {2}not counted: [^\n]*\n {2}OpenMorals hook: unknown/);
    put(d.project, '.factory/hooks/hooks.json', json({ Stop: [{ hooks: [{ type: 'command', command: 'old.sh' }] }] }));
    assert.deepEqual(agentJson(d, 'factory-droid').hooks?.files.map((f) => [f.path, f.events]), [['.factory/hooks/hooks.json', { Stop: 1 }]]);
    put(d.project, '.factory/hooks.json', json({ PreToolUse: [{ hooks: [{ type: 'command', command: 'new.sh' }] }] }));
    assert.deepEqual(agentJson(d, 'factory-droid').hooks?.files.map((f) => [f.path, f.events]), [['.factory/hooks.json', { PreToolUse: 1 }]]);
  });

  it('an agent with no hook or MCP row in the table, or with none of the files here, prints no hook or server line', () => {
    const d = dirs();
    put(d.project, 'AGENTS.md', 'a\n');
    const text = run([], d).stdout;
    assert.doesNotMatch(block(text, 'pi'), /Hooks|MCP/);
    assert.doesNotMatch(block(text, 'claude-code'), /Hooks|MCP|OpenMorals hook/);
    const a = agentJson(d, 'pi');
    assert.equal(a.hooks, null);
    assert.equal(a.mcp, null);
  });
});

describe('openmorals loads: size estimates (0.69.0)', () => {
  it('gives each instruction file and skill an estimate in tokens, labelled as one, and a total per agent', () => {
    const d = dirs();
    put(d.project, 'CLAUDE.md', 'x'.repeat(400));
    put(d.home, '.claude/CLAUDE.md', 'y'.repeat(101));
    put(d.project, '.claude/skills/deploy/SKILL.md', 'z'.repeat(80));
    put(d.home, `${ownMemory(d.project)}/notes.md`, `${MARKER}\n`);
    const text = run(['--agent', 'claude-code'], d).stdout;
    assert.match(text, /\n {4}CLAUDE\.md {2}project {2}400 bytes, about 100 tokens\n/);
    assert.match(text, /\n {4}~\/\.claude\/CLAUDE\.md {2}user {2}101 bytes, about 26 tokens\n/);
    assert.match(text, /\n {4}deploy {2}\.claude\/skills {2}SKILL\.md 80 bytes, about 20 tokens\n/);
    assert.match(text, /\n {2}Size \(an estimate\): 581 bytes in 3 files, about 146 tokens\n/);
    assert.match(text, /one token for every 4 bytes, a rule of thumb; no model was asked/);
    assert.match(text, /notes\.md {2}\d+ bytes\n/);
    assert.doesNotMatch(text, /notes\.md[^\n]*tokens/, 'a memory file gets no estimate: only its name and size');
    assert.ok(!text.includes(MARKER));
    const a = agentJson(d, 'claude-code');
    assert.deepEqual(a.instructions.map((f) => [f.bytes, f.aboutTokens]), [[400, 100], [101, 26]]);
    assert.deepEqual(a.skills.map((s) => [s.name, s.bytes, s.aboutTokens]), [['deploy', 80, 20]]);
    assert.deepEqual(a.size, { bytes: 581, aboutTokens: 146, files: 3, notCounted: 0 });
    for (const m of a.memory) assert.ok(!('aboutTokens' in m), 'a memory file has no estimate field');
  });

  it('a linked file gets no estimate and is counted as not counted', () => {
    const d = dirs();
    put(d.project, 'target.md', 'x'.repeat(40));
    symlinkSync(join(d.project, 'target.md'), join(d.project, 'GEMINI.md'));
    const a = agentJson(d, 'gemini-cli');
    assert.deepEqual(a.size, { bytes: 0, aboutTokens: 0, files: 0, notCounted: 1 });
    assert.match(block(run(['--agent', 'gemini-cli'], d).stdout, 'gemini-cli'), /Size \(an estimate\): 0 bytes in 0 files, about 0 tokens; 1 linked or unreadable file not counted/);
  });
});

describe('openmorals loads: --help, --project and --home (0.69.0)', () => {
  it('--help and -h print the usage and exit 0 before reading anything', () => {
    for (const flag of ['--help', '-h']) {
      const missing = join(tempDir('loads-help'), 'not-there');
      const r = loadsCommand([flag], { cwd: missing, home: missing });
      assert.equal(r.exitCode, 0, r.stderr);
      assert.equal(r.stderr, '');
      assert.match(r.stdout, /^Usage:\n {2}openmorals loads /);
      assert.ok(r.stdout.includes(LOADS_USAGE));
      const late = loadsCommand(['--json', '--agent', 'codex', flag], { cwd: missing, home: missing });
      assert.equal(late.exitCode, 0);
    }
  });

  it('the usage text is exported from the package entry point and names every option', async () => {
    const index = (await import('../src/index.js')) as Record<string, unknown>;
    assert.equal(index['LOADS_USAGE'], LOADS_USAGE);
    for (const o of ['--agent <id>', '--json', '--project <dir>', '--home <dir>', '--help']) assert.ok(LOADS_USAGE.includes(o), o);
    assert.match(LOADS_USAGE, /never/);
  });

  it('--project and --home report on the named folders instead of the current ones', () => {
    const d = dirs();
    const elsewhere = tempDir('loads-cwd');
    skill(d.home, '.agents/skills', 'lint');
    put(d.project, 'AGENTS.override.md', 'o\n');
    const r = loadsCommand(['--agent', 'codex', '--project', d.project, '--home', d.home], { cwd: elsewhere, home: tempDir('loads-other-home') });
    assert.equal(r.exitCode, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`Project: ${d.project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\n`));
    assert.match(r.stdout, new RegExp(`Home: ${d.home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\n`));
    assert.match(r.stdout, /lint {2}~\/\.agents\/skills/);
    assert.match(r.stdout, /AGENTS\.override\.md {2}project/);
    const rel = loadsCommand(['--agent', 'codex', '--project', '.'], { cwd: d.project, home: d.home });
    assert.match(rel.stdout, /AGENTS\.override\.md {2}project/);
  });

  it('a named folder that cannot be read exits 2 and names it', () => {
    const d = dirs();
    const missing = join(d.project, 'nope');
    const p = loadsCommand(['--project', missing], { cwd: d.project, home: d.home });
    assert.equal(p.exitCode, 2);
    assert.equal(p.stdout, '');
    assert.ok(p.stderr.includes(`could not read the project folder ${missing}`), p.stderr);
    put(d.project, 'a-file', 'x\n');
    const h = loadsCommand(['--home', join(d.project, 'a-file')], { cwd: d.project, home: d.home });
    assert.equal(h.exitCode, 2);
    assert.ok(h.stderr.includes(`could not read the home folder ${join(d.project, 'a-file')}`), h.stderr);
    assert.equal(loadsCommand(['--project'], { cwd: d.project, home: d.home }).exitCode, 64);
  });
});

// 0.70.0: a name, a path or a link target is printed with its control characters made visible, never sent to the
// terminal: a memory file an agent names could otherwise clear the screen or retitle the window.
describe('openmorals loads: control characters in names and link targets (0.70.0)', () => {
  const BAD = '\u001b]0;t\u0007\u001b[2J\r\nz\u009b';
  const SHOWN = '\\u{1b}]0;t\\u{7}\\u{1b}[2J\\u{d}\\u{a}z\\u{9b}';
  const RAW = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

  function planted(): { project: string; home: string } {
    const d = dirs();
    put(d.home, `${ownMemory(d.project)}/note${BAD}.md`, 'm\n');
    put(d.project, `.claude/skills/s${BAD}/SKILL.md`, '---\nname: s\ndescription: test skill\n---\nbody\n');
    put(d.project, '.mcp.json', JSON.stringify({ mcpServers: { [`srv${BAD}`]: { command: 'x' } } }));
    symlinkSync(`/nowhere/t${BAD}`, join(d.project, 'CLAUDE.md'));
    return d;
  }

  it('the text output holds no control character but its line ends, and shows each one escaped', () => {
    const d = planted();
    const r = run(['--agent', 'claude-code'], d);
    for (const line of r.stdout.split('\n')) assert.doesNotMatch(line, RAW, JSON.stringify(line));
    assert.ok(r.stdout.includes(`memory/note${SHOWN}.md`), 'the memory file name');
    assert.ok(r.stdout.includes(`s${SHOWN}`), 'the skill folder name');
    assert.ok(r.stdout.includes(`srv${SHOWN}`), 'the server name');
    assert.ok(r.stdout.includes(`/nowhere/t${SHOWN}`), 'the link target');
  });

  it('the JSON output holds no raw control character and still reads back to the names', () => {
    const d = planted();
    const r = run(['--json', '--agent', 'claude-code'], d);
    assert.doesNotMatch(r.stdout.replace(/\n/g, ''), RAW);
    const j = JSON.parse(r.stdout) as { agents: { memory: { name: string }[]; skills: { name: string }[]; instructions: { link: string | null }[] }[] };
    const a = j.agents[0];
    assert.ok(a?.memory.some((m) => m.name === `note${BAD}.md`), 'the memory name reads back');
    assert.ok(a?.skills.some((k) => k.name === `s${BAD}`), 'the skill name reads back');
    assert.ok(a?.instructions.some((f) => f.link === `/nowhere/t${BAD}`), 'the link target reads back');
  });

  it('a folder named on the command line that cannot be read is named with its control characters escaped', () => {
    const d = dirs();
    const r = loadsCommand(['--project', join(d.project, `gone${BAD}`)], { cwd: d.project, home: d.home });
    assert.equal(r.exitCode, 2);
    assert.doesNotMatch(r.stderr.replace(/\n$/, ''), RAW);
    assert.ok(r.stderr.includes(`gone${SHOWN}`), r.stderr);
  });
});

// 0.70.0: "OpenMorals hook: yes" means a hook whose command starts with `openmorals hook <host>` (by any path or
// runner), read from its command field; a comment, a description or a word inside another command is not one.
describe('openmorals loads: what counts as the OpenMorals hook (0.70.0)', () => {
  const settings = (hook: Record<string, unknown>, matcher = 'Bash'): string => json({ hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', ...hook }] }] } });
  const says = (d: { project: string; home: string }): string => block(run(['--agent', 'claude-code'], d).stdout, 'claude-code');

  it('a commented-out command, a description or a word inside another command is not the OpenMorals hook', () => {
    for (const hook of [
      { command: `true # ${OM}` },
      { command: 'true', description: OM },
      { command: `echo "${OM}"` },
      { command: `grep -n '${OM}' notes.md` },
      { command: `# ${OM}` },
    ]) {
      const d = dirs();
      put(d.project, '.claude/settings.json', settings(hook));
      assert.match(says(d), /OpenMorals hook: not among them/, JSON.stringify(hook));
      assert.deepEqual(agentJson(d, 'claude-code').hooks?.files[0]?.openmorals, [], JSON.stringify(hook));
    }
  });

  it('a command that starts with openmorals hook, by a path, a runner or after variables, is the OpenMorals hook, and the line says what was checked', () => {
    for (const command of [OM, `/usr/local/bin/${OM} # the guard`, `npx -y ${OM}`, `node "$CLAUDE_PROJECT_DIR/node_modules/openmorals/dist/src/cli.js" hook claude-code`, `OPENMORALS_HOME=/tmp/x ${OM}`, `${OM} || true`]) {
      const d = dirs();
      put(d.project, '.claude/settings.json', settings({ command }));
      assert.match(says(d), /OpenMorals hook: yes, on PreToolUse in \.claude\/settings\.json \(a hook whose command starts with openmorals hook; its matcher and what is done with its answer are not checked\)/, command);
    }
  });
});

describe('openmorals loads: claude.ai skills that Claude Code copies into every session', () => {
  const SETTINGS = 'https://code.claude.com/docs/en/settings.md';
  const REFERENCE = 'https://code.claude.com/docs/en/settings-reference.md';
  const SKILLS = 'https://code.claude.com/docs/en/skills.md';
  type Account = { agent: string; state: string; why: string; key: string; configDir: string; files: { level: string; path: string; honoured: boolean; found: string }[]; sources: string[]; read: string; since: string; cannotCheck: string; notRead: string; includes: string; downloadedFolder: string | null; downloaded: { name: string; bytes: number | null; link: string | null }[] | null };
  type Env = Record<string, string | undefined>;
  const go = (args: string[], d: { project: string; home: string }, env?: Env) => loadsCommand(args, { cwd: d.project, home: d.home, ...(env === undefined ? {} : { env }) });
  const account = (d: { project: string; home: string }, args: string[] = [], env?: Env): Account[] => (JSON.parse(go([...args, '--json'], d, env).stdout) as { accountSkills: Account[] }).accountSkills;
  const every = (text: string): string => text.split('\nLoads in every project')[1]?.split('\nRead twice')[0] ?? '';
  const MAY = /claude-code: your claude\.ai skills may load in every Claude Code terminal session/;
  const UNSURE = /claude-code: could not tell whether your claude\.ai skills load in every Claude Code terminal session/;
  const used = (d: { home: string }): void => {
    mkdirSync(join(d.home, '.claude'), { recursive: true });
  };

  it('Claude Code used here and no settings file sets the key: two lines say the skills may load and how to stop it; the rest is in --json', () => {
    const d = dirs();
    used(d);
    const r = go([], d);
    assert.equal(r.exitCode, 0, r.stderr);
    const e = every(r.stdout);
    const lines = e.split('\n').filter((l) => l.startsWith('  '));
    assert.equal(lines.length, 2, e);
    assert.match(lines[0] ?? '', /^ {2}claude-code: your claude\.ai skills may load in every Claude Code terminal session/);
    assert.match(e, /Claude Code v2\.1\.273 and later copies them in at the start of a session signed in with a claude\.ai account/);
    assert.doesNotMatch(e, /skills load in every/);
    assert.match(e, /loads cannot name them \(in Claude Code, \/skills lists them under "claude\.ai sync"\)/);
    assert.match(lines[1] ?? '', /^ {4}To stop it, set "syncClaudeAiSkills": false in ~\/\.claude\/settings\.json \(every project[^)]*\) or \.claude\/settings\.local\.json \(this project only[^)]*\); what was read and what was not checked: --json and docs\/loads\.md\.$/);
    assert.doesNotMatch(e, /Not checked|Settings read|Documentation read/);
    assert.doesNotMatch(e, /none found/);
    const j = account(d);
    assert.equal(j.length, 1);
    assert.equal(j[0]?.agent, 'claude-code');
    assert.equal(j[0]?.state, 'may');
    assert.equal(j[0]?.key, 'syncClaudeAiSkills');
    assert.equal(j[0]?.configDir, '~/.claude');
    assert.deepEqual(j[0]?.files, [
      { level: 'config', path: '~/.claude/settings.json', honoured: true, found: 'no file' },
      { level: 'project', path: '.claude/settings.local.json', honoured: true, found: 'no file' },
      { level: 'project', path: '.claude/settings.json', honoured: false, found: 'no file' },
    ]);
    assert.ok(j[0]?.sources.includes(SETTINGS) && j[0]?.sources.includes(REFERENCE) && j[0]?.sources.includes(SKILLS));
    assert.equal(j[0]?.read, '2026-12-16');
    assert.match(j[0]?.cannotCheck ?? '', /among others/);
    assert.match(j[0]?.notRead ?? '', /managed settings/);
    assert.match(j[0]?.includes ?? '', /skills your organisation provides there/);
    assert.equal(j[0]?.downloadedFolder, '~/.claude/skills/synced');
    assert.deepEqual(j[0]?.downloaded, []);
  });

  it('copies already downloaded to <config>/skills/synced/<name>/SKILL.md are listed by name and size, never opened', () => {
    const d = dirs();
    put(d.home, '.claude/skills/synced/pdf/SKILL.md', 'twelve bytes');
    put(d.home, '.claude/skills/synced/deploy/SKILL.md', 'abc');
    put(d.home, '.claude/skills/synced/notes.txt', 'not a skill');
    mkdirSync(join(d.home, '.claude/skills/synced/empty'), { recursive: true });
    const outside = tempDir('loads-outside');
    put(outside, 'SKILL.md', 'elsewhere');
    symlinkSync(outside, join(d.home, '.claude/skills/synced/linked'));
    const r = go([], d);
    assert.equal(r.exitCode, 0, r.stderr);
    const e = every(r.stdout);
    assert.equal(e.split('\n').filter((l) => l.startsWith('  ')).length, 2, e);
    assert.match(e, /downloaded copies found in ~\/\.claude\/skills\/synced: deploy \(3 bytes\), linked \(link, not followed\), pdf \(12 bytes\)/);
    assert.doesNotMatch(e, /cannot name them/);
    assert.doesNotMatch(e, /empty|notes\.txt/);
    const j = account(d)[0];
    assert.deepEqual(j?.downloaded, [
      { name: 'deploy', bytes: 3, link: null },
      { name: 'linked', bytes: null, link: outside },
      { name: 'pdf', bytes: 12, link: null },
    ]);
    const cc = (JSON.parse(go(['--json'], d).stdout) as { agents: { id: string; skills: { name: string }[] }[] }).agents.find((a) => a.id === 'claude-code');
    assert.ok(!(cc?.skills ?? []).some((k) => ['synced', 'pdf', 'deploy'].includes(k.name)), 'not listed again as user skills');
    const opened: string[] = [];
    const real = nodeLoadsDisk();
    const disk: LoadsDisk = { ...real, head: (at, max) => (opened.push(at), real.head(at, max)) };
    buildLoadsReport({ project: d.project, home: d.home }, disk);
    assert.deepEqual(opened.filter((p) => p.includes('synced')), []);
  });

  it('a project-local false: off, the downloaded copies are still listed in --json, and the stop line says the local file leaves them', () => {
    const d = dirs();
    put(d.home, '.claude/skills/synced/pdf/SKILL.md', 'x');
    const e = every(go([], d).stdout);
    assert.match(e, /\.claude\/settings\.local\.json \(this project only; it stops them loading and leaves the downloaded copies\)/);
    assert.match(e, /~\/\.claude\/settings\.json \(every project; it also moves the downloaded copies to ~\/\.claude\/skills\/\.trash\)/);
    put(d.project, '.claude/settings.local.json', '{ "syncClaudeAiSkills": false }\n');
    const j = account(d)[0];
    assert.equal(j?.state, 'off');
    assert.deepEqual(j?.downloaded, [{ name: 'pdf', bytes: 1, link: null }]);
  });

  it('CLAUDE_CONFIG_DIR moves the synced folder looked in; a relative one lists none and the stop line names your user settings.json', () => {
    const cfg = tempDir('loads-cfg');
    put(cfg, 'skills/synced/xlsx/SKILL.md', 'abcd');
    const d = dirs();
    put(d.home, '.claude/skills/synced/pdf/SKILL.md', 'x');
    const j = account(d, [], { CLAUDE_CONFIG_DIR: cfg })[0];
    assert.equal(j?.downloadedFolder, `${cfg}/skills/synced`);
    assert.deepEqual(j?.downloaded, [{ name: 'xlsx', bytes: 4, link: null }]);
    const rel = account(d, [], { CLAUDE_CONFIG_DIR: 'relative/cfg' })[0];
    assert.equal(rel?.downloadedFolder, null);
    assert.equal(rel?.downloaded, null);
    const e = every(go([], d, { CLAUDE_CONFIG_DIR: 'relative/cfg' }).stdout);
    assert.match(e, /To stop it, set "syncClaudeAiSkills": false in \.claude\/settings\.local\.json \(this project only[^)]*\) or your user settings\.json \(every project/);
  });

  it('a linked synced folder is not followed: could not list, named as a link', () => {
    const outside = tempDir('loads-outside');
    put(outside, 'pdf/SKILL.md', 'x');
    const d = dirs();
    mkdirSync(join(d.home, '.claude/skills'), { recursive: true });
    symlinkSync(outside, join(d.home, '.claude/skills/synced'));
    const j = account(d)[0];
    assert.equal(j?.downloaded, null);
    assert.match(every(go([], d).stdout), /~\/\.claude\/skills\/synced is a link, not followed/);
  });

  it('a settings file without the key, or with it set to true, still says may load (true is the same as not set)', () => {
    for (const [text, found] of [['{ "hooks": {} }\n', 'not set'], ['{ "syncClaudeAiSkills": true }\n', 'true']] as const) {
      const d = dirs();
      put(d.home, '.claude/settings.json', text);
      const r = go([], d);
      assert.equal(r.exitCode, 0, r.stderr);
      assert.match(every(r.stdout), MAY, text);
      assert.equal(account(d)[0]?.files[0]?.found, found, text);
      assert.equal(account(d)[0]?.state, 'may', text);
    }
  });

  it('false in the user settings: off, and the line is not shown', () => {
    const d = dirs();
    put(d.home, '.claude/settings.json', '{ "syncClaudeAiSkills": false }\n');
    const r = go([], d);
    assert.equal(r.exitCode, 0, r.stderr);
    assert.doesNotMatch(r.stdout, MAY);
    assert.doesNotMatch(r.stdout, UNSURE);
    assert.match(every(r.stdout), /none found/);
    const j = account(d)[0];
    assert.equal(j?.state, 'off');
    assert.match(j?.why ?? '', /syncClaudeAiSkills is false in ~\/\.claude\/settings\.json/);
  });

  it('false in the project-local settings: off for this project', () => {
    const d = dirs();
    used(d);
    put(d.project, '.claude/settings.local.json', '{ "syncClaudeAiSkills": false }\n');
    assert.doesNotMatch(go([], d).stdout, MAY);
    const j = account(d)[0];
    assert.equal(j?.state, 'off');
    assert.match(j?.why ?? '', /\.claude\/settings\.local\.json/);
  });

  it('false only in the shared project settings: Claude Code ignores it there, so the line stays and says so', () => {
    const d = dirs();
    used(d);
    put(d.project, '.claude/settings.json', '{ "syncClaudeAiSkills": false }\n');
    const e = every(go([], d).stdout);
    assert.match(e, MAY);
    assert.match(e, /a false in \.claude\/settings\.json is ignored for this key/);
    assert.equal(account(d)[0]?.state, 'may');
  });

  it('the string "false", in the user or the project-local file, is not off: could not tell', () => {
    for (const [where, rel] of [['home', '.claude/settings.json'], ['project', '.claude/settings.local.json']] as const) {
      const d = dirs();
      used(d);
      put(d[where], rel, '{ "syncClaudeAiSkills": "false" }\n');
      const r = go([], d);
      assert.equal(r.exitCode, 0, r.stderr);
      assert.match(every(r.stdout), UNSURE, rel);
      assert.match(every(r.stdout), /set to a value that is not true or false/, rel);
      assert.equal(account(d)[0]?.state, 'unknown', rel);
    }
  });

  it('an unreadable user settings file: could not tell, exit 2, never off', () => {
    const d = dirs();
    put(d.home, '.claude/settings.json', '{ "syncClaudeAiSkills": false, }\n');
    const r = go([], d);
    assert.equal(r.exitCode, 2);
    assert.match(every(r.stdout), UNSURE);
    assert.match(every(r.stdout), /~\/\.claude\/settings\.json could not be read \(not valid JSON/);
    assert.doesNotMatch(r.stdout, MAY);
    assert.equal(account(d)[0]?.state, 'unknown');
  });

  it('a linked settings file or a linked ~/.claude is not followed: could not tell', () => {
    const outside = tempDir('loads-outside');
    put(outside, 'settings.json', '{ "syncClaudeAiSkills": false }\n');
    const d = dirs();
    used(d);
    symlinkSync(join(outside, 'settings.json'), join(d.home, '.claude', 'settings.json'));
    assert.match(every(go([], d).stdout), /could not tell[^\n]*~\/\.claude\/settings\.json is a link, not followed/);
    assert.equal(account(d)[0]?.state, 'unknown');
    const e = dirs();
    symlinkSync(outside, join(e.home, '.claude'));
    assert.match(every(go([], e).stdout), /could not tell[^\n]*~\/\.claude is a link, not followed/);
    assert.equal(account(e)[0]?.state, 'unknown');
  });

  it('false in one file Claude Code takes it from wins over a file it could not read; without it, could not tell', () => {
    const outside = tempDir('loads-outside');
    put(outside, 'local.json', '{}\n');
    const d = dirs();
    put(d.home, '.claude/settings.json', '{ "syncClaudeAiSkills": false }\n');
    mkdirSync(join(d.project, '.claude'), { recursive: true });
    symlinkSync(join(outside, 'local.json'), join(d.project, '.claude', 'settings.local.json'));
    assert.equal(account(d)[0]?.state, 'off');
    const e = dirs();
    used(e);
    mkdirSync(join(e.project, '.claude'), { recursive: true });
    symlinkSync(join(outside, 'local.json'), join(e.project, '.claude', 'settings.local.json'));
    assert.equal(account(e)[0]?.state, 'unknown');
    assert.match(every(go([], e).stdout), /could not tell[^\n]*\.claude\/settings\.local\.json is a link, not followed/);
  });

  it('CLAUDE_CONFIG_DIR moves the user settings: its file is read and ~/.claude/settings.json is not', () => {
    const cfg = tempDir('loads-cfg');
    put(cfg, 'settings.json', '{ "syncClaudeAiSkills": false }\n');
    const d = dirs();
    assert.equal(account(d, [], { CLAUDE_CONFIG_DIR: cfg })[0]?.state, 'off');
    const e = dirs();
    put(e.home, '.claude/settings.json', '{ "syncClaudeAiSkills": false }\n');
    const empty = tempDir('loads-cfg');
    const j = account(e, [], { CLAUDE_CONFIG_DIR: empty })[0];
    assert.equal(j?.state, 'may');
    assert.equal(j?.files[0]?.path, `${empty}/settings.json`);
    assert.ok(every(go([], e, { CLAUDE_CONFIG_DIR: empty }).stdout).includes(`To stop it, set "syncClaudeAiSkills": false in ${empty}/settings.json (every project`));
  });

  it('CLAUDE_CONFIG_DIR that is not an absolute path, or is a link: could not tell', () => {
    const d = dirs();
    const j = account(d, [], { CLAUDE_CONFIG_DIR: 'relative/cfg' })[0];
    assert.equal(j?.state, 'unknown');
    assert.match(j?.why ?? '', /CLAUDE_CONFIG_DIR is not a full path/);
    const cfg = tempDir('loads-cfg');
    put(cfg, 'real/settings.json', '{ "syncClaudeAiSkills": false }\n');
    symlinkSync(join(cfg, 'real'), join(cfg, 'linked'));
    assert.equal(account(d, [], { CLAUDE_CONFIG_DIR: join(cfg, 'linked') })[0]?.state, 'unknown');
  });

  it('--home names another home: CLAUDE_CONFIG_DIR from the environment is not read', () => {
    const cfg = tempDir('loads-cfg');
    put(cfg, 'settings.json', '{ "syncClaudeAiSkills": false }\n');
    const d = dirs();
    used(d);
    const j = account(d, ['--home', d.home], { CLAUDE_CONFIG_DIR: cfg })[0];
    assert.equal(j?.state, 'may');
    assert.equal(j?.files[0]?.path, '~/.claude/settings.json');
  });

  it('no sign of Claude Code in the home folder: nothing is said; ~/.claude.json alone, or CLAUDE_CONFIG_DIR, is a sign', () => {
    const d = dirs();
    skill(d.home, '.agents/skills', 'deploy');
    assert.doesNotMatch(go([], d).stdout, /claude\.ai skills/);
    assert.deepEqual(account(d), []);
    assert.equal(account(d, [], { CLAUDE_CONFIG_DIR: tempDir('loads-cfg') }).length, 1);
    put(d.home, '.claude.json', '{}\n');
    assert.match(every(go([], d).stdout), MAY);
  });

  it('--agent without claude-code says nothing about it; with claude-code it does', () => {
    const d = dirs();
    used(d);
    assert.doesNotMatch(go(['--agent', 'codex'], d).stdout, /claude\.ai skills/);
    assert.deepEqual(account(d, ['--agent', 'codex']), []);
    assert.match(go(['--agent', 'claude-code'], d).stdout, MAY);
  });

  it('never writes the settings', () => {
    const d = dirs();
    put(d.home, '.claude/settings.json', '{ "hooks": {} }\n');
    put(d.project, '.claude/settings.local.json', '{}\n');
    const before = [snapshot(d.home), snapshot(d.project)];
    go([], d);
    go(['--json'], d);
    assert.deepEqual([snapshot(d.home), snapshot(d.project)], before);
  });
});
