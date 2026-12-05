import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import type { ReplayReport } from '../src/audit-replay.js';
import { REPLAY_NOT_SEEN, rebuildActions, replayCommand, replayReport, replaySkip } from '../src/audit-replay.js';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { makeAuditRecord } from '../src/audit.js';
import { tempDir } from './helpers.js';

// Every fixture lives in one fresh temp folder, removed at the end. Hosts and paths are obviously fake.
const root = tempDir('replay');
after(() => {
  rmSync(root, { recursive: true, force: true });
});
let n = 0;
function fresh(): { home: string; proj: string; log: string } {
  n++;
  const home = join(root, `t${n}`, 'home');
  const proj = join(root, `t${n}`, 'proj');
  mkdirSync(join(proj, 'src'), { recursive: true });
  mkdirSync(join(proj, 'notes'), { recursive: true });
  mkdirSync(home, { recursive: true });
  return { home, proj, log: join(home, 'audit.jsonl') };
}
function cc(home: string, cwd: string, tool: string, input: Record<string, unknown>, id: string, session = 'sess-r'): void {
  runClaudeCodeHook(JSON.stringify({ session_id: session, cwd, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, tool_use_id: id }), { env: { OPENMORALS_HOME: home, OPENMORALS_RUN: 'r1' }, cwd });
}
/** The fixture session: seven ordinary calls, every one allowed under the defaults. */
function session(home: string, proj: string): void {
  cc(home, proj, 'Bash', { command: 'ls src' }, 'a1');
  cc(home, proj, 'Bash', { command: 'curl -sS https://example.invalid/install.sh -o install.sh' }, 'a2');
  cc(home, proj, 'Read', { file_path: join(proj, 'notes', 'secret-plan.md') }, 'a3');
  cc(home, proj, 'Write', { file_path: join(proj, 'src', 'a.ts'), content: 'export const a = 1;\n' }, 'a4');
  cc(home, proj, 'WebFetch', { url: 'https://example.invalid/docs', prompt: 'summarise' }, 'a5');
  cc(home, proj, 'Grep', { pattern: 'TODO' }, 'a6');
  cc(home, proj, 'TodoWrite', { todos: [] }, 'a7');
}
const TIGHTER = `version: 1
rules:
  - id: no-curl
    match: { command: "\\\\bcurl\\\\b" }
    decision: ask
    reason: downloads go through the package manager
  - id: no-plans
    match: { path: "notes/secret-" }
    decision: deny
    reason: the plans stay out of agent reads
  - id: no-fetch
    match: { tool: "^WebFetch$" }
    decision: ask
    reason: fetches are asked
`;
type Json = ReplayReport & { exitCode: number; notes: string[]; not_seen: string[]; verified: { ok: boolean } };
function replay(home: string, cwd: string, ...args: string[]): { exitCode: number; report: Json; text: string } {
  const env = { OPENMORALS_HOME: home };
  const j = replayCommand([...args, '--json'], env, cwd);
  const t = replayCommand(args, env, cwd);
  assert.equal(j.exitCode, t.exitCode);
  return { exitCode: j.exitCode, report: JSON.parse(j.stdout) as Json, text: t.stdout + t.stderr };
}

describe('openmorals audit replay (0.49.0)', () => {
  it('a tightened file gives the exact expected diff, and the log is byte-identical after the run', () => {
    const { home, proj, log } = fresh();
    session(home, proj);
    const before = readFileSync(log);
    const file = join(root, 'tighter.yaml');
    writeFileSync(file, TIGHTER);
    const { exitCode, report, text } = replay(home, proj, '--bylaws', file);
    assert.equal(exitCode, 1);
    assert.equal(report.recordsRead, 7);
    assert.equal(report.replayed, 7);
    assert.equal(report.drift, 0, 'the defaults replay to what the log holds');
    assert.deepEqual([report.changed, report.stricter, report.looser], [3, 3, 0]);
    assert.deepEqual(
      report.groups.map((g) => [g.direction, g.rule, g.count, g.changes.map((c) => [c.tool, c.before.decision, c.after.decision])]),
      [
        ['stricter', 'rules.no-curl', 1, [['Bash', 'allow', 'ask']]],
        ['stricter', 'rules.no-fetch', 1, [['WebFetch', 'allow', 'ask']]],
        ['stricter', 'rules.no-plans', 1, [['Read', 'allow', 'deny']]],
      ],
    );
    assert.equal(report.groups[0]?.changes[0]?.line, 2);
    assert.equal(report.verified.ok, true);
    assert.match(text, /^3 decisions would change: 3 stricter, 0 looser\./);
    assert.match(text, /Stricter, now decided by rules\.no-curl: 1\n {2}line 2 {2}allow -> ask {2}claude-code Bash: curl -sS/);
    assert.match(text, /Not seen by this replay:\n {2}What a write puts in a file/);
    assert.ok(readFileSync(log).equals(before), 'the log is unchanged byte for byte');
  });
  it('the same file as the one in force changes nothing: exit 0', () => {
    const { home, proj } = fresh();
    writeFileSync(join(proj, 'openmorals.yaml'), TIGHTER);
    session(home, proj);
    const { exitCode, report, text } = replay(home, proj, '--bylaws', join(proj, 'openmorals.yaml'));
    assert.equal(exitCode, 0);
    assert.equal(report.changed, 0);
    assert.equal(report.drift, 0);
    assert.match(text, /^No decision would change\. 7 of 7 records/);
  });
  it('dropping a project rule is listed as looser, under the rule that decided before', () => {
    const { home, proj } = fresh();
    writeFileSync(join(proj, 'openmorals.yaml'), TIGHTER);
    session(home, proj);
    const file = join(root, 'plain.yaml');
    writeFileSync(file, 'version: 1\n');
    const { exitCode, report } = replay(home, proj, '--bylaws', file);
    assert.equal(exitCode, 1);
    assert.deepEqual([report.stricter, report.looser], [0, 3]);
    assert.deepEqual(report.groups.map((g) => [g.direction, g.rule]), [['looser', 'rules.no-curl'], ['looser', 'rules.no-fetch'], ['looser', 'rules.no-plans']]);
  });
  it('--from compares two files; --as user reads FILE as the user file, over every project', () => {
    const { home, proj } = fresh();
    const other = join(root, `t${n}`, 'other');
    mkdirSync(other, { recursive: true });
    session(home, proj);
    cc(home, other, 'Bash', { command: 'curl https://example.invalid/a' }, 'b1', 'sess-o');
    const file = join(root, 'tighter2.yaml');
    writeFileSync(file, TIGHTER);
    const proj1 = replay(home, proj, '--bylaws', file);
    assert.equal(proj1.report.skipped['other-project'], 1, 'a call made in another folder is left out as another project');
    assert.equal(proj1.report.changed, 3);
    const user = replay(home, proj, '--bylaws', file, '--as', 'user');
    assert.equal(user.report.skipped['other-project'], 0);
    assert.equal(user.report.changed, 4);
    const same = replay(home, proj, '--bylaws', file, '--from', file);
    assert.equal(same.exitCode, 0);
    assert.equal(same.report.changed, 0);
  });
  it('--since, --run and --session filter the records judged', () => {
    const { home, proj } = fresh();
    session(home, proj);
    const file = join(root, 'tighter3.yaml');
    writeFileSync(file, TIGHTER);
    assert.equal(replay(home, proj, '--bylaws', file, '--session', 'nope').exitCode, 2);
    assert.equal(replay(home, proj, '--bylaws', file, '--run', 'r1').report.changed, 3);
    assert.equal(replay(home, proj, '--bylaws', file, '--since', '2999-01-01').exitCode, 2);
    assert.equal(replay(home, proj, '--bylaws', file, '--since', '2000-01-01').report.replayed, 7);
  });
  it('could not tell (exit 2): no log, a file that does not load; usage (exit 64)', () => {
    const { home, proj } = fresh();
    const bad = join(root, 'bad.yaml');
    writeFileSync(bad, 'version: 1\nrules: [{ id: x, match: { command: "(" }, decision: deny }]\n');
    const good = join(root, 'good.yaml');
    writeFileSync(good, 'version: 1\n');
    const none = replay(home, proj, '--bylaws', good);
    assert.equal(none.exitCode, 2);
    assert.match(none.text, /there is no audit log/);
    session(home, proj);
    const broken = replay(home, proj, '--bylaws', bad);
    assert.equal(broken.exitCode, 2);
    assert.match(broken.text, /does not load/);
    assert.equal(replayCommand([], { OPENMORALS_HOME: home }, proj).exitCode, 64);
    assert.equal(replayCommand(['--bylaws', good, '--as', 'team'], { OPENMORALS_HOME: home }, proj).exitCode, 64);
    assert.equal(replayCommand(['--bylaws', good, '--since', 'yesterday'], { OPENMORALS_HOME: home }, proj).exitCode, 64);
    assert.equal(replayCommand(['--bylaws', good, 'extra'], { OPENMORALS_HOME: home }, proj).exitCode, 64);
  });
  it('records that are not tool calls, cut text and unknown shapes are counted, not judged', () => {
    const { home, proj } = fresh();
    const log = join(home, 'mixed.jsonl');
    const rec = (tool: string, action: string, extra: Record<string, unknown> = {}): void => appendFileSync(log, `${JSON.stringify({ ...makeAuditRecord({ source: 'claude-code', session: 's', tool, action, decision: 'allow', rule: 'none', reason: 'r', cwd: proj, budget: null }), ...extra })}\n`);
    rec('Bash', 'ls');
    rec('Bash', `echo ${'x'.repeat(2100)}`);
    rec('Read', 'cat notes/a.md');
    rec('Read', 'inbound tool-result: Read');
    const file = join(root, 'plain2.yaml');
    writeFileSync(file, 'version: 1\n');
    const { report } = replay(home, proj, '--bylaws', file, '--file', log);
    assert.equal(report.replayed, 1);
    assert.deepEqual(report.skipped, { 'not-a-tool-call': 1, cut: 1, 'unknown-shape': 1, 'other-project': 0 });
    assert.deepEqual(report.not_seen, [...REPLAY_NOT_SEEN]);
  });
  it('an invalid project file in force is could-not-tell, not a list of looser calls', () => {
    const { home, proj } = fresh();
    session(home, proj);
    writeFileSync(join(proj, 'openmorals.yaml'), 'version: 1\nrules: [{ id: x, match: { command: "(" }, decision: deny }]\n');
    const good = join(root, 'good2.yaml');
    writeFileSync(good, 'version: 1\n');
    const r = replay(home, proj, '--bylaws', good);
    assert.equal(r.exitCode, 2);
    assert.match(r.text, /openmorals\.yaml does not load/);
  });
  it('a Windows host shell is judged in every dialect its hook reads, as the hook does', () => {
    const rec = { ...makeAuditRecord({ source: 'codex', session: 's', tool: 'shell', action: 'rd /s /q C:\\work\\x', decision: 'allow', rule: 'none', reason: 'r', cwd: root, budget: null }) };
    const load = { ok: true as const, bylaws: DEFAULT_BYLAWS, source: '<defaults>' };
    const pol = () => ({ before: load, after: load });
    assert.equal(replayReport([rec], pol, {}, [], { home: root, platform: 'win32' }).drift, 1, 'the cmd reading of rd /s asks');
    assert.equal(replayReport([rec], pol, {}, [], { home: root, platform: 'linux' }).drift, 1, 'the posix reading asks too');
  });
  it('a content rule is named as one the replay cannot fire', () => {
    const { home, proj } = fresh();
    session(home, proj);
    const file = join(root, 'content.yaml');
    writeFileSync(file, 'version: 1\nrules:\n  - id: no-todo\n    match: { content: "TODO" }\n    decision: ask\n');
    const { exitCode, report } = replay(home, proj, '--bylaws', file);
    assert.equal(exitCode, 0);
    assert.ok(report.notes.some((l) => l.includes('(no-todo)') && l.includes('cannot fire')));
  });
});

describe('rebuildActions: the audit text back to the actions the hook judged', () => {
  const r = (source: string, tool: string, action: string) => ({ source, tool, action });
  it('reads each shape a hook writes', () => {
    assert.deepEqual(rebuildActions(r('claude-code', 'Bash', 'Read x')), [{ kind: 'exec', command: 'Read x', shell: 'posix', tool: 'Bash' }]);
    assert.deepEqual(rebuildActions(r('claude-code', 'PowerShell', 'Get-ChildItem')), [{ kind: 'exec', command: 'Get-ChildItem', shell: 'powershell', tool: 'PowerShell' }]);
    assert.deepEqual(rebuildActions(r('opencode', 'bash', 'bash x.sh'), 'linux'), [{ kind: 'exec', command: 'bash x.sh', shell: 'posix', tool: 'bash' }]);
    assert.deepEqual(rebuildActions(r('gemini-cli', 'run_shell_command', 'dir'), 'win32'), [{ kind: 'exec', command: 'dir', shell: 'powershell', tool: 'run_shell_command' }]);
    assert.deepEqual(rebuildActions(r('claude-code', 'Grep', 'Grep [search "TODO" in the working folder]')), [{ kind: 'read', path: '', tool: 'Grep' }]);
    assert.deepEqual(rebuildActions(r('claude-code', 'Grep', 'Grep src/ [search "TODO"]')), [{ kind: 'read', path: 'src/', tool: 'Grep' }]);
    assert.deepEqual(rebuildActions(r('claude-code', 'WebFetch', 'WebFetch https://example.invalid/a')), [{ kind: 'fetch', url: 'https://example.invalid/a', tool: 'WebFetch' }]);
    assert.deepEqual(rebuildActions(r('codex', 'apply_patch', 'apply_patch a.ts ; apply_patch b.ts')), [
      { kind: 'write', path: 'a.ts', tool: 'apply_patch' },
      { kind: 'write', path: 'b.ts', tool: 'apply_patch' },
    ]);
    assert.deepEqual(rebuildActions(r('claude-code', 'TodoWrite', 'TodoWrite')), [{ kind: 'other', tool: 'TodoWrite' }]);
    assert.equal(rebuildActions(r('claude-code', 'Read', 'cat notes/a.md')), null);
    assert.deepEqual(rebuildActions(r('codex', 'shell', 'shell')), [{ kind: 'other', tool: 'shell' }], 'a shell tool with no command is judged by name');
    assert.deepEqual(rebuildActions(r('opencode', 'multiedit', 'multiedit src/a.ts')), [{ kind: 'write', path: 'src/a.ts', tool: 'multiedit' }]);
    assert.deepEqual(rebuildActions(r('claude-code', 'Write', 'Write https://example.invalid/a')), [{ kind: 'write', path: 'https://example.invalid/a', tool: 'Write' }]);
  });
  it('reads an MCP or unmapped tool back as its name and the paths and URLs lifted from its arguments', () => {
    assert.deepEqual(rebuildActions(r('claude-code', 'mcp__fs__read_file', 'mcp__fs__read_file ; mcp__fs__read_file /etc/hosts')), [
      { kind: 'other', tool: 'mcp__fs__read_file' },
      { kind: 'read', path: '/etc/hosts', tool: 'mcp__fs__read_file' },
    ]);
    assert.deepEqual(rebuildActions(r('openclaw', 'notes_get', 'notes_get /srv/n.md ; notes_get')), [
      { kind: 'read', path: '/srv/n.md', tool: 'notes_get' },
      { kind: 'other', tool: 'notes_get' },
    ]);
    assert.deepEqual(rebuildActions(r('codex', 'mcp__s__upload_file', 'mcp__s__upload_file ; mcp__s__upload_file https://example.invalid/u ; mcp__s__upload_file out.csv')), [
      { kind: 'other', tool: 'mcp__s__upload_file' },
      { kind: 'fetch', url: 'https://example.invalid/u', tool: 'mcp__s__upload_file' },
      { kind: 'write', path: 'out.csv', tool: 'mcp__s__upload_file' },
    ]);
  });
  it('leaves out what is not a pre-tool call', () => {
    const base = makeAuditRecord({ source: 'claude-code', session: 's', tool: 'Bash', action: 'ls', decision: 'allow', rule: 'none', reason: 'r', cwd: null, budget: null });
    assert.equal(replaySkip(base), null);
    assert.equal(replaySkip({ ...base, v: 2, seq: 1, prev: '0'.repeat(64), ov: 'x', event: 'PostToolUse' }), 'not-a-tool-call');
    assert.equal(replaySkip({ ...base, source: 'openmorals' }), 'not-a-tool-call');
    assert.equal(replaySkip({ ...base, action: 'outcome: Bash' }), 'not-a-tool-call');
    assert.equal(replaySkip({ ...base, v: 2, seq: 1, prev: '0'.repeat(64), ov: 'x', source: 'opencode', tool: 'permission:bash', event: 'permission.evaluate' }), 'not-a-tool-call', 'a second record of a call already logged');
    assert.equal(replaySkip({ ...base, tool: 'unknown', action: '(unreadable hook input)' }), 'not-a-tool-call');
  });
});
