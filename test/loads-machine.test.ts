import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { AGENT_FOLDERS } from '../src/hosts/folders.js';
import { OWN_FOLDERS, ownFolderProblems } from '../src/hosts/own-folders.js';
import type { LoadsDisk } from '../src/loads.js';
import { loadsCommand, nodeLoadsDisk } from '../src/loads-command.js';
import { buildMachineReport, formatMachineText, type LoadsMachineReport } from '../src/loads-machine.js';
import { tempDir } from './helpers.js';

// `openmorals loads --machine`: for every agent in the folder table, whether a folder or file of its own is in the home
// folder, whether its user settings run the OpenMorals hook, and whether that hook fails closed (doctor's checks). Every
// test uses a temporary home; none reads this machine's.

const SECRET = 'secret-project-7f3a';

function put(root: string, rel: string, text = 'x\n'): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
const OM = 'openmorals hook claude-code';
const ourClaudeHooks = (block: boolean) => {
  const h = { type: 'command', command: OM, ...(block ? { onFailure: 'block' } : {}) };
  return { hooks: { PreToolUse: [{ matcher: '*', hooks: [h] }], UserPromptSubmit: [{ hooks: [h] }] } };
};

function go(args: string[], home: string, env?: Record<string, string>): { code: number; stdout: string; stderr: string } {
  const r = loadsCommand(['--machine', '--home', home, ...args], { cwd: home, home: tempDir('machine-other-home'), ...(env === undefined ? {} : { env }) });
  return { code: r.exitCode, stdout: r.stdout, stderr: r.stderr };
}

function report(home: string, args: string[] = []): LoadsMachineReport {
  const r = go(['--json', ...args], home);
  return JSON.parse(r.stdout) as LoadsMachineReport;
}

function agent(r: LoadsMachineReport, id: string) {
  const a = r.agents.find((x) => x.id === id);
  assert.ok(a !== undefined, `no ${id} in the report`);
  return a;
}

/** The text block of one agent: its first line and the indented lines under it. */
function block(text: string, id: string): string {
  const m = new RegExp(`^${id} \\([^\\n]*(\\n  [^\\n]*)*`, 'm').exec(text);
  return m?.[0] ?? '';
}

function lastLine(text: string): string {
  const lines = text.trimEnd().split('\n');
  return lines[lines.length - 1] ?? '';
}

function snapshot(dir: string): string[] {
  return readdirSync(dir, { recursive: true }).map(String).sort().map((p) => {
    const st = statSync(join(dir, p), { throwIfNoEntry: false });
    return `${p}:${st === undefined ? 'link' : `${st.size}:${st.mtimeMs}`}`;
  });
}

describe('the own-folder table behind loads --machine', () => {
  it('has a row for every agent of the folder table, each place one its row already names at user level, and no place another agent\'s', () => {
    assert.deepEqual(ownFolderProblems(AGENT_FOLDERS, OWN_FOLDERS), []);
    assert.deepEqual(Object.keys(OWN_FOLDERS).sort(), AGENT_FOLDERS.map((a) => a.id).sort());
  });

  it('catches a place its row does not name, a missing row, and a place shared with another agent', () => {
    const p = ownFolderProblems(AGENT_FOLDERS, { ...OWN_FOLDERS, codex: ['.codex', '.not-codex'], kiro: ['.codex/x'], pi: undefined as unknown as string[] });
    assert.ok(p.some((x) => x.includes('codex') && x.includes('.not-codex')), p.join('\n'));
    assert.ok(p.some((x) => x.includes('kiro') && x.includes('.codex/x')), p.join('\n'));
    assert.ok(p.some((x) => x.startsWith('pi:')), p.join('\n'));
  });
});

describe('openmorals loads --machine (Preview)', () => {
  it('several agents found: which run the OpenMorals hook in their user settings, which fail closed, and a last line naming the unguarded', () => {
    const home = tempDir('machine-home');
    put(home, '.claude/settings.json', json(ourClaudeHooks(true)));
    mkdirSync(join(home, '.codex'), { recursive: true });
    mkdirSync(join(home, '.config', 'zed'), { recursive: true });
    const r = go([], home);
    assert.equal(r.code, 0, r.stderr);
    const claude = block(r.stdout, 'claude-code');
    assert.match(claude, /found: ~\/\.claude \(folder\)/);
    assert.match(claude, /OpenMorals hook in user settings: yes, on PreToolUse, UserPromptSubmit in ~\/\.claude\/settings\.json/);
    assert.match(claude, /Fails closed: yes/);
    assert.match(block(r.stdout, 'codex'), /OpenMorals hook in user settings: no \(looked for ~\/\.codex\/hooks\.json\)/);
    assert.match(block(r.stdout, 'zed'), /found: ~\/\.config\/zed \(folder\)/);
    assert.match(block(r.stdout, 'zed'), /OpenMorals hook in user settings: none shown: the table names no user-level hook file for Zed/);
    assert.match(block(r.stdout, 'kiro'), /not found \(looked for ~\/\.kiro\)/);
    assert.match(block(r.stdout, 'openhands'), /not checked: the table names no folder or file of its own/);
    assert.match(r.stdout, /"Found" means[^\n]*not[^\n]*installed/);
    const last = lastLine(r.stdout);
    assert.match(last, /^Run unguarded \(found here, and no OpenMorals hook in their user settings\): Codex, Zed\.$/);
    const j = report(home);
    assert.equal(agent(j, 'claude-code').found, 'yes');
    assert.equal(agent(j, 'claude-code').hook, 'yes');
    assert.equal(agent(j, 'claude-code').failsClosed, 'yes');
    assert.equal(agent(j, 'codex').hook, 'no');
    assert.equal(agent(j, 'kiro').found, 'no');
    assert.equal(agent(j, 'openhands').found, 'not checked');
    assert.deepEqual(j.unguarded, ['codex', 'zed']);
  });

  it('twin: the same Claude Code hook without "onFailure": "block" is guarded but does not fail closed, by doctor\'s check', () => {
    const home = tempDir('machine-home');
    put(home, '.claude/settings.json', json(ourClaudeHooks(false)));
    const r = go([], home);
    assert.equal(r.code, 0, r.stderr);
    assert.match(block(r.stdout, 'claude-code'), /Fails closed: no \(doctor: PreToolUse blocks on failure: /);
    assert.equal(agent(report(home), 'claude-code').failsClosed, 'no');
    assert.match(lastLine(r.stdout), /registered but a failed hook lets the call run: Claude Code/);
  });

  it('a Codex hook command that starts with openmorals hook codex registers it; the same words echoed do not', () => {
    const home = tempDir('machine-home');
    put(home, '.codex/hooks.json', json({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'openmorals hook codex' }] }] } }));
    const on = report(home);
    assert.equal(agent(on, 'codex').hook, 'yes');
    assert.equal(agent(on, 'codex').failsClosed, 'no', 'Codex has no switch that makes a failed hook block');
    assert.deepEqual(on.unguarded, []);
    put(home, '.codex/hooks.json', json({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo "openmorals hook codex"' }] }] } }));
    const off = report(home);
    assert.equal(agent(off, 'codex').hook, 'no');
    assert.equal(agent(off, 'codex').failsClosed, 'not checked');
    assert.deepEqual(off.unguarded, ['codex']);
  });

  it('a linked folder is found and shown with its target, never followed: the hook behind it is not known', { skip: process.platform === 'win32' }, () => {
    const home = tempDir('machine-home');
    const elsewhere = tempDir('machine-elsewhere');
    put(elsewhere, 'hooks.json', json({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'openmorals hook codex' }] }] } }));
    symlinkSync(elsewhere, join(home, '.codex'));
    const r = go([], home);
    assert.equal(r.code, 0, r.stderr);
    const b = block(r.stdout, 'codex');
    assert.ok(b.includes(`found: ~/.codex (link, not followed -> ${elsewhere})`), b);
    assert.match(b, /OpenMorals hook in user settings: not known/);
    const j = report(home);
    assert.equal(agent(j, 'codex').found, 'yes');
    assert.equal(agent(j, 'codex').hook, 'unknown');
    assert.deepEqual(j.unguarded, []);
    assert.deepEqual(j.notKnown, ['codex']);
    assert.match(lastLine(r.stdout), /^Not known whether they run unguarded [^\n]*: Codex\.$/);
  });

  it('an unreadable settings file: exit 2, the report printed, that hook "not known" and never "no"', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
    const home = tempDir('machine-home');
    put(home, '.gemini/settings.json', json({ hooks: {} }));
    chmodSync(join(home, '.gemini', 'settings.json'), 0o000);
    try {
      const r = go([], home);
      assert.equal(r.code, 2, r.stdout);
      assert.match(r.stderr, /could not be read/);
      assert.match(block(r.stdout, 'gemini-cli'), /found: ~\/\.gemini\/settings\.json \(file\)/);
      assert.match(block(r.stdout, 'gemini-cli'), /OpenMorals hook in user settings: not known/);
      assert.match(r.stdout, /Could not read[^\n]*\n {2}~\/\.gemini\/settings\.json/);
    } finally {
      chmodSync(join(home, '.gemini', 'settings.json'), 0o644);
    }
  });

  it('a settings file that is not JSON: exit 2, the hook "not known"', () => {
    const home = tempDir('machine-home');
    put(home, '.claude/settings.json', '{ "hooks": ');
    const r = go([], home);
    assert.equal(r.code, 2, r.stdout);
    assert.equal(agent(JSON.parse(go(['--json'], home).stdout) as LoadsMachineReport, 'claude-code').hook, 'unknown');
  });

  it('nothing found: exit 0, every agent not found or not checked, and a last line that says so', () => {
    const home = tempDir('machine-home');
    const r = go([], home);
    assert.equal(r.code, 0, r.stderr);
    const j = report(home);
    assert.ok(j.agents.every((a) => a.found === 'no' || a.found === 'not checked'), JSON.stringify(j.agents.map((a) => [a.id, a.found])));
    assert.equal(j.agents.length, AGENT_FOLDERS.length);
    assert.match(lastLine(r.stdout), /^Nothing found: no agent in the table has a folder or file of its own in this home folder\.$/);
  });

  it('never lists a project name, a project key or a memory file, and never looks into them', () => {
    const home = tempDir('machine-home');
    put(home, `.claude/projects/-home-ann-${SECRET}/memory/MEMORY.md`, `${SECRET}\n`);
    put(home, `.claude/projects/-home-ann-${SECRET}/session.jsonl`, `${SECRET}\n`);
    put(home, '.claude.json', json({ projects: { [`/home/ann/${SECRET}`]: { mcpServers: { [SECRET]: {} } } } }));
    put(home, `.qwen/projects/${SECRET}/memory/note.md`, `${SECRET}\n`);
    put(home, '.codex/memories/note.md', `${SECRET}\n`);
    put(home, '.codex/config.toml', `[projects."/home/ann/${SECRET}"]\ntrust_level = "trusted"\n`);
    const text = go([], home);
    const out = `${text.stdout}${text.stderr}${go(['--json'], home).stdout}`;
    assert.ok(!out.includes(SECRET), out);
    assert.ok(!/MEMORY\.md|memories|\/memory\b/.test(out), out);
    // The same report through a disk that records every path it is asked about.
    const seen: string[] = [];
    const real = nodeLoadsDisk();
    const spy: LoadsDisk = {
      list: (p) => (seen.push(`list ${p}`), real.list(p)),
      stat: (p) => (seen.push(`stat ${p}`), real.stat(p)),
      link: (p) => (seen.push(`link ${p}`), real.link(p)),
      head: (p, n) => (seen.push(`head ${p}`), real.head(p, n)),
    };
    buildMachineReport({ home, doctor: null }, spy);
    assert.ok(seen.length > 0);
    const bad = seen.filter((s) => /projects|memor|\.claude\.json$/.test(s) && !/^stat .*\.claude\.json$/.test(s));
    assert.deepEqual(bad, [], 'looked into a project or memory folder, or opened ~/.claude.json');
  });

  it('writes nothing and runs nothing', () => {
    const home = tempDir('machine-home');
    put(home, '.claude/settings.json', json(ourClaudeHooks(true)));
    put(home, '.codex/hooks.json', json({ hooks: {} }));
    const before = snapshot(home);
    go([], home);
    go(['--json'], home);
    assert.deepEqual(snapshot(home), before);
  });

  it('--home reads no environment: CLAUDE_CONFIG_DIR pointing at a hook does not count', () => {
    const home = tempDir('machine-home');
    const cfg = tempDir('machine-config');
    mkdirSync(join(home, '.claude'), { recursive: true });
    put(cfg, 'settings.json', json(ourClaudeHooks(true)));
    const r = go(['--json'], home, { CLAUDE_CONFIG_DIR: cfg });
    assert.equal(agent(JSON.parse(r.stdout) as LoadsMachineReport, 'claude-code').hook, 'no');
  });

  it('--agent keeps only those agents; --project with --machine is a usage error (64); --help prints the usage', () => {
    const home = tempDir('machine-home');
    mkdirSync(join(home, '.codex'), { recursive: true });
    const j = report(home, ['--agent', 'codex', '--agent', 'kiro']);
    assert.deepEqual(j.agents.map((a) => a.id), ['codex', 'kiro']);
    const u = go(['--project', home], home);
    assert.equal(u.code, 64);
    assert.match(u.stderr, /--machine/);
    assert.equal(go(['--agent', 'nope'], home).code, 64);
    const h = loadsCommand(['--machine', '--help'], { cwd: home, home });
    assert.equal(h.exitCode, 0);
    assert.match(h.stdout, /--machine/);
  });

  it('control characters in an event name and a link target are printed escaped, in text and JSON', { skip: process.platform === 'win32' }, () => {
    const home = tempDir('machine-home');
    put(home, '.claude/settings.json', json({ hooks: { 'Pre\u001b[2JTool': [{ hooks: [{ type: 'command', command: OM }] }] } }));
    const target = join(tempDir('machine-elsewhere'), 'x\u0007y');
    symlinkSync(target, join(home, '.kiro'));
    const text = go([], home).stdout;
    const out = `${text}${go(['--json'], home).stdout}`;
    assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(out), 'a raw control character was printed');
    assert.ok(text.includes('Pre\\u{1b}[2JTool'), text);
    assert.ok(text.includes('x\\u{7}y'), text);
  });

  it('the text formatter gives the same last line for a report built by hand', () => {
    const r: LoadsMachineReport = buildMachineReport({ home: tempDir('machine-home'), doctor: null }, nodeLoadsDisk());
    assert.match(lastLine(formatMachineText(r)), /^Nothing found/);
  });
});
