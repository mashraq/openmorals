import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import { runCodexHook } from '../src/adapters/codex/index.js';
import { runGeminiHook } from '../src/adapters/gemini-cli/index.js';
import { runOpenclawHook } from '../src/adapters/openclaw/index.js';
import { runOpencodeHook } from '../src/adapters/opencode/index.js';
import { AGENT_NAMES } from '../src/adapters/install.js';
import { makeAuditRecord } from '../src/audit.js';
import { replayReport } from '../src/audit-replay.js';
import { DEFAULT_BYLAWS, effectiveBylaws, parseBylaws, resolveBylaws } from '../src/bylaws.js';
import { guardCall } from '../src/embed.js';
import { decide, ruleInScope } from '../src/engine.js';
import { renderGuidance } from '../src/guidance/index.js';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { AGENT_FOLDERS } from '../src/hosts/folders.js';
import { AGENT_PROGRAMS, ADAPTER_PROGRAMS, nestedAgentFinding } from '../src/hosts/nested-agent.js';
import { parseCommand } from '../src/shell.js';
import { planPackAdd } from '../src/packs/add.js';
import { atLeastAsStrict, loosenings, tighten } from '../src/packs/compare.js';
import type { Action, Bylaws, Rule } from '../src/types.js';
import { ADAPTER_HOSTS, EMPTY_STATE } from '../src/types.js';
import { REPO_ROOT, tempDir } from './helpers.js';
import { parse as parseYaml } from 'yaml';

// A rule's `hosts:` (rules for one agent). The case rows (cases/rule-hosts.cases.yaml) show each adapter's call judged
// under a scoped rule; these tests cover what a row cannot: a file that does not load, the merge and compare code, the
// real hooks reading a user file from disk, guardCall, the audit replay and the guidance text.

const push: Action = { kind: 'exec', command: 'git push origin main', shell: 'posix', tool: 'Bash' };

function load(text: string): Bylaws {
  const l = parseBylaws(text, 'test.yaml');
  assert.ok(l.ok, l.ok ? '' : l.error);
  return l.bylaws;
}

function errorOf(text: string): string {
  const l = parseBylaws(text, 'test.yaml');
  assert.equal(l.ok, false, 'the file should not load');
  return l.ok ? '' : l.error;
}

const RULE = (hosts: string): string => `version: 1\nrules:\n  - { id: no-push, hosts: ${hosts}, match: { command: '\\bgit\\s+push\\b' }, decision: deny, reason: "No push." }\n`;

describe('hosts: what loads and what fails closed', () => {
  it('a list of adapter hosts loads, in the order given', () => {
    assert.deepEqual(load(RULE('[codex, claude-code]')).rules[0]?.hosts, ['codex', 'claude-code']);
  });
  it('one host name alone is read as a list of one', () => {
    assert.deepEqual(load(RULE('opencode')).rules[0]?.hosts, ['opencode']);
  });
  it('a rule without hosts has none (every host)', () => {
    assert.equal(load('version: 1\nrules: [{ id: a, match: { command: x }, decision: ask }]\n').rules[0]?.hosts, undefined);
  });
  it('a misspelt host is refused, and the message names the hosts there are', () => {
    const e = errorOf(RULE('[codx]'));
    assert.match(e, /rules\[0\]\.hosts: unknown host "codx" \(did you mean codex\?\)/);
    assert.match(e, /claude-code, codex, gemini-cli, opencode, openclaw/);
  });
  it('a host in the wrong case or shortened is refused with the name it should be', () => {
    assert.match(errorOf(RULE('[Codex]')), /unknown host "Codex" \(did you mean codex\?\)/);
    assert.match(errorOf(RULE('[gemini]')), /unknown host "gemini" \(did you mean gemini-cli\?\)/);
    assert.match(errorOf(RULE('[claude]')), /unknown host "claude" \(did you mean claude-code\?\)/);
  });
  it('a host openmorals knows but has no adapter for is refused as such', () => {
    assert.match(errorOf(RULE('[copilot-cli]')), /names "copilot-cli", which openmorals has no adapter for/);
  });
  it("the refusal says where such a host's calls go: Copilot CLI and Grok Build read Claude Code's hook file, so their calls are judged as claude-code", () => {
    assert.match(errorOf(RULE('[copilot-cli]')), /Copilot CLI reads Claude Code's hook files \.claude\/settings\.json, \.claude\/settings\.local\.json, so a call of it that reaches openmorals is judged as claude-code/);
    assert.match(errorOf(RULE('[grok-build]')), /Grok Build reads Claude Code's hook file \.claude\/settings\.json, so a call of it that reaches openmorals is judged as claude-code/);
    assert.match(errorOf(RULE('[kimi-code]')), /a call of it reaches openmorals only through a hook file of one of these hosts, and is judged as that host/);
    assert.doesNotMatch(errorOf(RULE('[kimi-code]')), /never judged|is not judged/);
  });
  it('an empty list, a repeat, a number and a mapping are refused', () => {
    assert.match(errorOf(RULE('[]')), /rules\[0\]\.hosts: must be a host name or a list of them/);
    assert.match(errorOf(RULE('[codex, codex]')), /names codex twice/);
    assert.match(errorOf(RULE('[1]')), /unknown host 1/);
    assert.match(errorOf(RULE('{ codex: true }')), /must be a host name or a list of them/);
  });
  it('a file with a misspelt host fails closed: every call asks, the rule is not dropped silently', () => {
    const bad = parseBylaws(RULE('[codx]'), 'test.yaml');
    const v = decide(push, bad, EMPTY_STATE, undefined, { host: 'codex' });
    assert.equal(v.decision, 'ask');
    assert.equal(v.rule, 'bylaws.invalid');
    assert.equal(decide({ kind: 'exec', command: 'ls', shell: 'posix', tool: 'Bash' }, bad, EMPTY_STATE).decision, 'ask');
  });
  it('a project file with a misspelt host fails closed over the user file, which stays in force', () => {
    const home = tempDir('hosts-home');
    const proj = tempDir('hosts-proj');
    writeFileSync(join(home, 'openmorals.yaml'), 'version: 1\nrules: [{ id: no-rm, match: { command: "\\\\brm\\\\b" }, decision: deny }]\n');
    writeFileSync(join(proj, 'openmorals.yaml'), RULE('[codx]'));
    const l = resolveBylaws(proj, { OPENMORALS_HOME: home });
    assert.equal(l.ok, false);
    assert.deepEqual(effectiveBylaws(l).rules.map((r) => r.id), ['no-rm']);
    assert.equal(decide({ kind: 'exec', command: 'ls', shell: 'posix', tool: 'Bash' }, l, EMPTY_STATE).rule, 'bylaws.invalid');
  });
  it('the hosts a rule takes are the hosts openmorals has an adapter for, and the ones `init --agent` installs', () => {
    assert.deepEqual([...ADAPTER_HOSTS].sort(), HOST_CAPABILITIES.filter((h) => h.adapter).map((h) => h.id).sort());
    assert.deepEqual([...AGENT_NAMES], [...ADAPTER_HOSTS]);
  });
  it('the adapters are these five: a sixth needs a decision first, since a rule that lists all five would not apply on it', () => {
    // When this fails because an adapter was added: a rule written `hosts: [claude-code, codex, gemini-cli, opencode,
    // openclaw]` does not apply on the new host, and a nested start of the new host's program asks under it. Decide
    // that this is wanted, say so in docs/rule-hosts.md ("A new adapter"), add its program to ADAPTER_PROGRAMS, then
    // change this list.
    assert.deepEqual([...ADAPTER_HOSTS], ['claude-code', 'codex', 'gemini-cli', 'opencode', 'openclaw']);
    assert.deepEqual(Object.keys(ADAPTER_PROGRAMS).sort(), [...ADAPTER_HOSTS].sort());
  });
});

describe('hosts: the scope filter', () => {
  const scoped = load(RULE('[codex]'));
  const rule = scoped.rules[0] as Rule;
  it('ruleInScope: a named host, another host, no host, a name that is no adapter', () => {
    assert.equal(ruleInScope(rule, 'codex'), true);
    assert.equal(ruleInScope(rule, 'claude-code'), false);
    assert.equal(ruleInScope(rule, undefined), true);
    assert.equal(ruleInScope(rule, 'embed'), true);
    assert.equal(ruleInScope({ ...rule, hosts: undefined } as Rule, 'claude-code'), true);
  });
  it('decide: the rule fires on codex, not on claude-code, and on a call with no host with a note saying why', () => {
    assert.equal(decide(push, scoped, EMPTY_STATE, undefined, { host: 'codex' }).rule, 'rules.no-push');
    assert.equal(decide(push, scoped, EMPTY_STATE, undefined, { host: 'claude-code' }).decision, 'allow');
    const unknown = decide(push, scoped, EMPTY_STATE);
    assert.equal(unknown.decision, 'deny');
    assert.match(unknown.reason, /this rule is for codex; the host of this call is not known, so it applies/);
    assert.doesNotMatch(decide(push, scoped, EMPTY_STATE, undefined, { host: 'codex' }).reason, /not known/);
  });
  it('another guard is not scoped: a recursive delete asks on every host whatever the rules name', () => {
    const rm: Action = { kind: 'exec', command: 'rm -rf build', shell: 'posix', tool: 'Bash' };
    for (const host of ADAPTER_HOSTS) assert.equal(decide(rm, scoped, EMPTY_STATE, undefined, { host }).rule, 'destructive.recursive-delete', host);
  });
});

describe('hosts: a project file and a pack can only tighten', () => {
  const user = load('version: 1\nrules:\n  - { id: no-push, match: { command: "\\\\bgit\\\\s+push\\\\b" }, decision: deny }\n');
  const narrow = load(RULE('[codex]'));
  it('loosenings: a narrower list, or a list where the baseline has none, is looser; a wider one is not', () => {
    assert.deepEqual(loosenings(narrow, user).map((l) => [l.field, l.candidate, l.baseline]), [['rules.no-push.hosts', 'codex', '(every host)']]);
    assert.deepEqual(loosenings(user, narrow), []);
    assert.deepEqual(loosenings(load(RULE('[codex, claude-code]')), narrow), []);
    assert.deepEqual(loosenings(load(RULE('[claude-code]')), narrow).map((l) => l.field), ['rules.no-push.hosts']);
    assert.deepEqual(loosenings(load(RULE('[claude-code, codex, gemini-cli, opencode, openclaw]')), user), [], 'every adapter host is every host today');
  });
  it('atLeastAsStrict: the narrower list gets the hosts it dropped back, or loses the list when the baseline has none', () => {
    assert.deepEqual(atLeastAsStrict(load(RULE('[claude-code]')), narrow).rules[0]?.hosts, ['claude-code', 'codex']);
    assert.equal(atLeastAsStrict(narrow, user).rules[0]?.hosts, undefined);
  });
  it('tighten: a project rule of the same id naming fewer hosts is kept beside the user rule, which still applies on every host', () => {
    const t = tighten(narrow, user);
    assert.deepEqual(t.bylaws.rules.map((r) => [r.id, r.hosts ?? 'all']), [['no-push', 'all'], ['no-push', ['codex']]]);
    assert.deepEqual(t.ignored.map((l) => l.field), ['rules.no-push']);
    assert.equal(decide(push, t.bylaws, EMPTY_STATE, undefined, { host: 'claude-code' }).decision, 'deny');
  });
  it('tighten: the user rule copied into the result shares no list with the user file', () => {
    const scopedUser = load(RULE('[codex]'));
    const t = tighten(load('version: 1\n'), scopedUser);
    t.bylaws.rules[0]?.hosts?.push('claude-code');
    assert.deepEqual(scopedUser.rules[0]?.hosts, ['codex']);
  });
  it('planPackAdd: a pack rule with hosts is added with its hosts; a pack rule naming fewer hosts than the file rule of that id is refused', () => {
    const added = planPackAdd('version: 1\n', 'openmorals.yaml', RULE('[codex]'), 'reviewer');
    assert.ok(added.ok, added.ok ? '' : added.error);
    assert.deepEqual(load(added.ok ? added.text : '').rules[0]?.hosts, ['codex']);
    const clash = planPackAdd('version: 1\nrules:\n  - { id: no-push, match: { command: "\\\\bgit\\\\s+push\\\\b" }, decision: deny, reason: "No push." }\n', 'openmorals.yaml', RULE('[codex]'), 'reviewer');
    assert.equal(clash.ok, false);
    assert.deepEqual(clash.ok ? [] : clash.fields, ['rules.no-push']);
    const same = planPackAdd(RULE('[codex]'), 'openmorals.yaml', RULE('[codex]'), 'reviewer');
    assert.ok(same.ok && same.changes.length === 0);
  });
  it('planPackAdd: the same hosts in another order are the same rule, not an id clash', () => {
    const swapped = planPackAdd(RULE('[claude-code, codex]'), 'openmorals.yaml', RULE('[codex, claude-code]'), 'reviewer');
    assert.ok(swapped.ok, swapped.ok ? '' : `${swapped.error} ${JSON.stringify(swapped.fields)}`);
    assert.equal(swapped.ok ? swapped.changes.length : -1, 0);
    const other = planPackAdd(RULE('[claude-code, codex]'), 'openmorals.yaml', RULE('[codex, gemini-cli]'), 'reviewer');
    assert.equal(other.ok, false, 'other hosts are still a clash');
  });
});

describe('hosts: the host is the adapter that received the call', () => {
  const user = RULE('[codex]');
  const setup = (): { home: string; proj: string; env: Record<string, string> } => {
    const home = tempDir('hosts-hook-home');
    const proj = tempDir('hosts-hook-proj');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'openmorals.yaml'), user);
    return { home, proj, env: { OPENMORALS_HOME: home } };
  };
  it('the Codex hook applies the codex rule', () => {
    const { proj, env } = setup();
    const v = runCodexHook(JSON.stringify({ session_id: 'h1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command: 'git push origin main' } }), { env, cwd: proj }).verdict;
    assert.deepEqual([v.decision, v.rule], ['deny', 'rules.no-push']);
  });
  it('the Claude Code, Gemini CLI, opencode and OpenClaw hooks do not', () => {
    const { proj, env } = setup();
    const cc = runClaudeCodeHook(JSON.stringify({ session_id: 'h2', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main' }, tool_use_id: 'u1' }), { env, cwd: proj }).verdict;
    const gm = runGeminiHook(JSON.stringify({ session_id: 'h3', transcript_path: '/tmp/t.json', cwd: proj, hook_event_name: 'BeforeTool', timestamp: '2026-01-01T00:00:00.000Z', tool_name: 'run_shell_command', tool_input: { command: 'git push origin main' } }), { env, cwd: proj }).verdict;
    const oc = runOpencodeHook(JSON.stringify({ event: 'tool.execute.before', api: 'v1', sessionID: 'h4', callID: 'c4', cwd: proj, tool: 'bash', args: { command: 'git push origin main' } }), { env, cwd: proj }).verdict;
    const cl = runOpenclawHook(JSON.stringify({ event: 'before_tool_call', sessionId: 'h5', cwd: proj, toolName: 'exec', params: { command: 'git push origin main' }, toolCallId: 'c5' }), { env, cwd: proj }).verdict;
    assert.deepEqual([cc, gm, oc, cl].map((v) => v.decision), ['allow', 'allow', 'allow', 'allow']);
  });
  it('a tool input that names a host changes nothing: the host is never read from the call', () => {
    const { proj, env } = setup();
    const v = runClaudeCodeHook(JSON.stringify({ session_id: 'h6', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main', host: 'codex' }, tool_use_id: 'u2', host: 'codex' }), { env, cwd: proj }).verdict;
    assert.equal(v.decision, 'allow');
  });
  it('guardCall has no host, so the codex rule applies (stricter), and its reason says so', () => {
    const { proj, env } = setup();
    const v = guardCall({ session: 'h7', cwd: proj, tool: 'Bash', input: { command: 'git push origin main' } }, { env });
    assert.deepEqual([v.decision, v.rule], ['deny', 'rules.no-push']);
    assert.match(v.reason, /the host of this call is not known/);
  });
  it('audit replay reads each record as its own host received it', () => {
    const root = tempDir('hosts-replay');
    const after = parseBylaws(user, 'after.yaml');
    const before = { ok: true as const, bylaws: DEFAULT_BYLAWS, source: '<defaults>' };
    const rec = (source: string): ReturnType<typeof makeAuditRecord> => makeAuditRecord({ source, session: 's', tool: 'Bash', action: 'git push origin main', decision: 'allow', rule: 'none', reason: 'r', cwd: root, budget: null });
    const pol = () => ({ before, after });
    assert.equal(replayReport([rec('codex')], pol, {}, [], { home: root, platform: 'linux' }).stricter, 1, 'codex: the rule would refuse');
    assert.equal(replayReport([rec('claude-code')], pol, {}, [], { home: root, platform: 'linux' }).stricter, 0, 'claude-code: out of scope');
  });
});

describe('hosts: the guidance text names the host', () => {
  it('a scoped rule is written as only on its hosts', () => {
    const text = renderGuidance(load(RULE('[codex, gemini-cli]')));
    assert.match(text, /- no-push \(command matching .*, only on codex, gemini-cli\): blocked\. No push\./);
  });
});

describe('hosts: starting another agent program while a scoped rule is in force (hosts.nested-agent)', () => {
  const scoped = load(RULE('[codex]'));
  const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
  const on = (b: Bylaws, command: string, host?: (typeof ADAPTER_HOSTS)[number]) => decide(exec(command), b, EMPTY_STATE, undefined, host === undefined ? {} : { host });
  it('under codex, claude -p asks, and the reason names the program, the host it reaches and the rule left behind', () => {
    const v = on(scoped, 'claude -p "push the branch"', 'codex');
    assert.deepEqual([v.decision, v.rule], ['ask', 'hosts.nested-agent']);
    assert.match(v.reason, /starts another agent program \(claude\), whose own calls are judged as claude-code, where your rule no-push \(only on codex\) does not apply/);
  });
  it('a program with no adapter of its own asks too, and says so', () => {
    const v = on(scoped, 'copilot -p "push it"', 'codex');
    assert.equal(v.rule, 'hosts.nested-agent');
    assert.match(v.reason, /copilot\), which has no adapter of its own/);
  });
  it('the same host, a host every scoped rule names, help and version, and management words do not ask', () => {
    for (const c of ['codex exec "review"', 'claude --version', 'claude -v', 'gemini --help', 'codex mcp list', 'claude mcp list', 'opencode auth login', 'claude doctor', 'openclaw plugins list']) assert.equal(on(scoped, c, 'codex').decision, 'allow', c);
    assert.equal(on(load(RULE('[codex, claude-code]')), 'claude -p "push"', 'codex').decision, 'allow');
  });
  it('a file whose rules name no hosts, or name all five, never asks about it, on any host or none', () => {
    const plain = load('version: 1\nrules:\n  - { id: no-push, match: { command: "\\\\bgit\\\\s+push\\\\b" }, decision: deny }\n');
    const all = load(RULE('[claude-code, codex, gemini-cli, opencode, openclaw]'));
    for (const b of [plain, all, DEFAULT_BYLAWS]) {
      for (const host of [...ADAPTER_HOSTS, undefined]) for (const c of ['claude -p "push"', 'copilot -p "push"', 'gemini -p x']) assert.equal(on(b, c, host).decision, 'allow', `${host} ${c}`);
    }
  });
  it('on a host the scoped rule does not apply on, nothing asks; with no host, every scoped rule is in force', () => {
    assert.equal(on(scoped, 'claude -p "push"', 'claude-code').decision, 'allow');
    assert.equal(on(scoped, 'gemini -p "push"', 'gemini-cli').decision, 'allow');
    assert.equal(on(scoped, 'claude -p "push"').rule, 'hosts.nested-agent');
  });
  it('through the wrappers the parser takes off and the package runners', () => {
    for (const c of ['sudo -u me claude -p x', 'env A=1 claude -p x', 'bash -c "gemini -p x"', 'npx @google/gemini-cli -p x', 'bunx opencode-ai run x', '/opt/bin/claude.exe -p x', 'cd app && claude -p x', 'nice -n 5 claude -p x']) assert.equal(on(scoped, c, 'codex').rule, 'hosts.nested-agent', c);
    assert.equal(on(load(RULE('[gemini-cli]')), 'pnpm dlx @openai/codex exec x', 'gemini-cli').rule, 'hosts.nested-agent');
    assert.equal(on(scoped, 'pnpm dlx @openai/codex exec x', 'codex').decision, 'allow', 'the same host');
  });
  it("the program table: each adapter host's program and the folder table's programs", () => {
    assert.deepEqual(ADAPTER_PROGRAMS, { 'claude-code': 'claude', codex: 'codex', 'gemini-cli': 'gemini', opencode: 'opencode', openclaw: 'openclaw' });
    for (const a of AGENT_FOLDERS) if (a.mcpAdds !== undefined) assert.ok(AGENT_PROGRAMS.has(a.mcpAdds.program), a.mcpAdds.program);
    for (const a of AGENT_FOLDERS) {
      const p = a.mcpAdds?.program;
      if (p !== undefined && (ADAPTER_HOSTS as readonly string[]).includes(a.id)) assert.equal(ADAPTER_PROGRAMS[a.id as (typeof ADAPTER_HOSTS)[number]], p, a.id);
    }
    assert.equal(nestedAgentFinding(scoped.rules, 'codex', parseCommand('claude -p x', 'posix'))?.rule, 'hosts.nested-agent');
    assert.equal(nestedAgentFinding(scoped.rules, 'codex', null), null);
  });
});

describe('hosts: the example in docs/rule-hosts.md', () => {
  it('is the doc-example policy the case rows judge, rule for rule', () => {
    const page = readFileSync(join(REPO_ROOT, 'docs', 'rule-hosts.md'), 'utf8');
    const block = /```yaml\n([\s\S]*?)```/.exec(page)?.[1] ?? '';
    const rows = parseYaml(readFileSync(join(REPO_ROOT, 'cases', 'rule-hosts.cases.yaml'), 'utf8')) as { 'x-rules': Record<string, unknown> };
    assert.deepEqual(load(block).rules, load(JSON.stringify(rows['x-rules']['doc-example'])).rules);
  });
  it('its commit-or-push pattern takes git options of any length in linear time', () => {
    const r = load(readFileSync(join(REPO_ROOT, 'docs', 'rule-hosts.md'), 'utf8').match(/```yaml\n([\s\S]*?)```/)?.[1] ?? '').rules[1] as Rule;
    const t = Date.now();
    for (const opts of [' -c -x', ' -c x', ' --a=b', " -C 'a b'"]) decide(exec(`git${opts.repeat(4000)} log`), { ...DEFAULT_BYLAWS, rules: [r] }, EMPTY_STATE, [], { host: 'codex' });
    assert.ok(Date.now() - t < 2000, `took ${Date.now() - t} ms`);
  });
});

function exec(command: string): Action {
  return { kind: 'exec', command, shell: 'posix', tool: 'Bash' };
}
