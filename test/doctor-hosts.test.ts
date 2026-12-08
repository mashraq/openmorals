import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { AGENT_NAMES, installAgentHook } from '../src/adapters/install.js';
import { codeModeOn, defaultSystemPaths, fixFailClosed, managedOnlySet, OURS } from '../src/doctor/hosts.js';
import { doctorCommand, runDoctor } from '../src/doctor/index.js';
import type { DoctorReport, SelfCli, SpawnResult, Spawner } from '../src/doctor/index.js';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { initProject } from '../src/init.js';
import { tempDir } from './helpers.js';

function fakeBin(): string {
  const bin = tempDir('om-dh-bin');
  writeFileSync(join(bin, 'openmorals'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'openmorals'), 0o755);
  return bin;
}
const BIN = fakeBin();
const SELF: SelfCli = { file: process.execPath, args: [join(BIN, 'openmorals')], identity: realpathSync(join(BIN, 'openmorals')) };
const ASK = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'r' } });
const BLOCK = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreSkillShellCommand', permissionDecision: 'deny', permissionDecisionReason: 'r' } });
const spawn: Spawner = (_f, _a, input): SpawnResult => ({ status: 0, stdout: input.includes('rm -rf') ? (input.includes('PreSkillShellCommand') ? BLOCK : ASK) : '', stderr: '', timedOut: false, ms: 5 });

interface Settings { hooks: Record<string, { hooks: Record<string, unknown>[] }[]> }

/** The first handler of an event's first entry. */
function first(s: Settings, event: string): Record<string, unknown> | undefined {
  return s.hooks[event]?.[0]?.hooks[0];
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
}

function project(): string {
  const dir = tempDir('om-dh-proj');
  const r = initProject(dir, {});
  assert.ok(r.ok, r.ok ? '' : r.error);
  return dir;
}

function stripOnFailure(dir: string): void {
  const f = join(dir, '.claude', 'settings.json');
  const s = JSON.parse(readFileSync(f, 'utf8')) as Settings;
  for (const ev of Object.values(s.hooks)) for (const e of ev) for (const h of e.hooks) delete h['onFailure'];
  writeFileSync(f, JSON.stringify(s, null, 2));
}

const GROK_HOOKS = (extra: Record<string, unknown> = {}, command = 'openmorals hook claude-code') => ({
  hooks: {
    PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command, timeout: 30, ...extra }] }],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 30, ...extra }] }],
  },
});

interface RunOpts { home?: string; env?: NodeJS.ProcessEnv; managed?: string | null; requirements?: string | null }

function run(dir: string, o: RunOpts = {}): DoctorReport {
  const home = o.home ?? tempDir('om-dh-home');
  return runDoctor(dir, {
    env: o.env ?? { PATH: BIN, OPENMORALS_HOME: join(home, 'om') },
    home,
    platform: 'linux',
    spawn,
    self: SELF,
    system: { claudeManagedDir: o.managed ?? null, codexRequirements: o.requirements ?? null },
  });
}

function check(r: DoctorReport, host: string, name: RegExp) {
  return r.checks.filter((c) => c.host === host && name.test(c.check));
}

describe('openmorals doctor: host safety (E1)', () => {
  it('the fixture home: Codex, Claude Code in Code Mode with no onFailure, and Grok Build without failClosed', () => {
    const dir = project();
    stripOnFailure(dir);
    assert.ok(installAgentHook(dir, 'codex', {}).ok);
    writeJson(join(dir, '.grok', 'hooks', 'openmorals.json'), GROK_HOOKS());
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    const r = run(dir, { home });

    assert.deepEqual(r.hosts, ['claude-code', 'codex']);
    assert.deepEqual(r.failOpenHosts, ['claude-code', 'codex', 'grok-build']);
    // Claude Code: no onFailure on the three events that can block, Code Mode on, ask works.
    assert.equal(check(r, 'claude-code', /^PreToolUse blocks on failure$/)[0]?.status, 'problem');
    assert.equal(check(r, 'claude-code', /^UserPromptSubmit blocks on failure$/)[0]?.status, 'problem');
    assert.equal(check(r, 'claude-code', /^PreSkillShellCommand blocks on failure$/)[0]?.status, 'problem');
    const cm = check(r, 'claude-code', /^Code Mode$/)[0];
    assert.equal(cm?.status, 'warn');
    assert.match(cm?.detail ?? '', /settings\.json/);
    assert.match(cm?.detail ?? '', /other than a timeout lets the call go on/);
    assert.equal(check(r, 'claude-code', /^ask$/)[0]?.status, 'ok');
    // Codex: fails open, cannot ask.
    assert.equal(check(r, 'codex', /^on failure$/)[0]?.status, 'warn');
    const codexAsk = check(r, 'codex', /^ask$/)[0];
    assert.equal(codexAsk?.status, 'note');
    assert.match(codexAsk?.detail ?? '', /cannot ask/);
    // Grok Build: no adapter, failClosed missing on both events, ask not enforced.
    assert.equal(check(r, 'grok-build', /^support$/)[0]?.status, 'warn');
    assert.equal(check(r, 'grok-build', /^PreToolUse blocks on failure$/)[0]?.status, 'problem');
    assert.equal(check(r, 'grok-build', /^UserPromptSubmit blocks on failure$/)[0]?.status, 'problem');
    assert.match(check(r, 'grok-build', /^PreToolUse blocks on failure$/)[0]?.fix ?? '', /doctor --fix/);
    assert.equal(check(r, 'grok-build', /^ask$/)[0]?.status, 'warn');
    assert.equal(r.problems, 5);
  });

  it("each other agent's 'on failure' line is the capability table's own text, warned when the agent runs the call", () => {
    const hosts = HOST_CAPABILITIES.filter((c) => c.adapter && c.id !== 'claude-code').map((c) => c.id);
    assert.deepEqual([...hosts].sort(), ['codex', 'gemini-cli', 'openclaw', 'opencode'], 'every adapter but Claude Code, whose own checks cover it');
    for (const host of hosts as ('codex' | 'gemini-cli' | 'opencode' | 'openclaw')[]) {
      const dir = project();
      assert.ok(installAgentHook(dir, host, {}).ok, host);
      const r = run(dir);
      const cap = HOST_CAPABILITIES.find((c) => c.id === host);
      const line = check(r, host, /^on failure$/)[0];
      assert.equal(line?.detail, cap?.failDetail, host);
      assert.equal(line?.status, cap?.failOpen === false ? 'note' : 'warn', host);
      assert.equal(r.failOpenHosts.includes(host), cap?.failOpen !== false, host);
    }
  });

  it('--fix sets onFailure and failClosed on the OpenMorals hooks only, keeps a backup, and then the report is clean of them', () => {
    const dir = project();
    stripOnFailure(dir);
    const grokFile = join(dir, '.grok', 'hooks', 'openmorals.json');
    const other = { hooks: { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bin/lint.sh' }] }] } };
    writeJson(grokFile, { hooks: { ...GROK_HOOKS().hooks, PostToolUse: [{ hooks: [{ type: 'command', command: 'openmorals hook claude-code' }] }] } });
    writeJson(join(dir, '.grok', 'hooks', 'other.json'), other);
    const home = tempDir('om-dh-home');
    const res = doctorCommand(['--fix', '--no-run'], { cwd: dir, env: { PATH: BIN, OPENMORALS_HOME: join(home, 'om') }, home, platform: 'linux', self: SELF, system: { claudeManagedDir: null, codexRequirements: null }, now: new Date('2026-12-05T10:00:00Z') });
    assert.match(res.stdout, /--fix: changed .*settings\.json \(backup .*openmorals-backup-2026-12-05T10-00-00-000Z\)/);
    const claude = JSON.parse(readFileSync(join(dir, '.claude', 'settings.json'), 'utf8')) as Settings;
    assert.equal(first(claude, 'PreToolUse')?.['onFailure'], 'block');
    assert.equal(first(claude, 'UserPromptSubmit')?.['onFailure'], 'block');
    assert.equal(first(claude, 'PostToolUse')?.['onFailure'], undefined, 'post-tool hooks keep the default');
    const grok = JSON.parse(readFileSync(grokFile, 'utf8')) as Settings;
    assert.equal(first(grok, 'PreToolUse')?.['failClosed'], true);
    assert.equal(first(grok, 'UserPromptSubmit')?.['failClosed'], true);
    assert.equal(first(grok, 'PostToolUse')?.['failClosed'], undefined);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, '.grok', 'hooks', 'other.json'), 'utf8')), other, 'another hook file is untouched');
    assert.ok(readdirSync(join(dir, '.claude')).some((f) => f.startsWith('settings.json.openmorals-backup-')));
    assert.ok(readdirSync(join(dir, '.grok', 'hooks')).some((f) => f.startsWith('openmorals.json.openmorals-backup-')));
    assert.doesNotMatch(res.stdout, /blocks on failure: (no|the OpenMorals hook)/);
    // A second --fix has nothing to do.
    const again = doctorCommand(['--fix', '--no-run'], { cwd: dir, env: { PATH: BIN, OPENMORALS_HOME: join(home, 'om') }, home, platform: 'linux', self: SELF, system: { claudeManagedDir: null, codexRequirements: null } });
    assert.match(again.stdout, /nothing to change/);
  });

  it('--fix leaves a file that does not parse alone and says so', () => {
    const dir = tempDir('om-dh-bad');
    mkdirSync(join(dir, '.grok', 'hooks'), { recursive: true });
    writeFileSync(join(dir, '.grok', 'hooks', 'x.json'), '{ not json');
    const home = tempDir('om-dh-home');
    const res = doctorCommand(['--fix', '--no-run'], { cwd: dir, env: { PATH: BIN }, home, platform: 'linux', self: SELF, system: { claudeManagedDir: null, codexRequirements: null } });
    assert.match(res.stdout, /left .*x\.json alone: it is not valid JSON/);
    assert.equal(readFileSync(join(dir, '.grok', 'hooks', 'x.json'), 'utf8'), '{ not json');
  });

  it('a Grok Build hook with failClosed and --unattended passes, and asks are denied there', () => {
    const dir = project();
    writeJson(join(dir, '.grok', 'hooks', 'openmorals.json'), GROK_HOOKS({ failClosed: true }, 'openmorals hook claude-code --unattended'));
    const r = run(dir);
    assert.equal(check(r, 'grok-build', /blocks on failure/).every((c) => c.status === 'ok'), true);
    assert.equal(check(r, 'grok-build', /^ask$/)[0]?.status, 'ok');
    assert.equal(r.problems, 0, JSON.stringify(r.checks.filter((c) => c.status === 'problem')));
    assert.deepEqual(r.failOpenHosts, []);
  });

  it('Grok Build set up only for the user, reading this project\'s Claude Code hook, is a warning, not a guarded host', () => {
    const dir = project();
    const home = tempDir('om-dh-home');
    mkdirSync(join(home, '.grok'));
    const r = run(dir, { home });
    assert.equal(check(r, 'grok-build', /^hook$/)[0]?.status, 'warn');
    assert.deepEqual(r.hosts, ['claude-code']);
    assert.equal(r.problems, 0);
  });

  it('only Grok Build or Antigravity here: no guarded host, and the problem names them', () => {
    const dir = tempDir('om-dh-only');
    mkdirSync(join(dir, '.grok'));
    writeJson(join(dir, '.agents', 'hooks.json'), { hooks: {} });
    const r = run(dir);
    assert.deepEqual(r.hosts, []);
    assert.ok(r.checks.some((c) => c.host === '-' && c.status === 'problem' && /Grok Build and Antigravity are set up, but openmorals has no adapter for them/.test(c.detail)));
    assert.equal(check(r, 'antigravity', /^support$/)[0]?.status, 'note');
    assert.equal(check(r, 'antigravity', /^on failure$/)[0]?.status, 'warn');
  });

  it('an Antigravity hooks file that runs openmorals is a warning: there is no adapter yet', () => {
    const dir = project();
    writeJson(join(dir, '.agents', 'hooks.json'), { hooks: { PreToolUse: [{ command: 'openmorals guard --json' }] } });
    const r = run(dir);
    const c = check(r, 'antigravity', /^support$/)[0];
    assert.equal(c?.status, 'warn');
    assert.match(c?.detail ?? '', /no Antigravity adapter/);
  });

  it('Claude Code managed settings: allowManagedHooksOnly without our hook there is a problem; with it, ok', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { allowManagedHooksOnly: true });
    let r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^managed hooks only$/)[0]?.status, 'problem');
    // A drop-in file that carries the OpenMorals hook makes it a managed hook.
    writeJson(join(managed, 'managed-settings.d', '10-openmorals.json'), JSON.parse(readFileSync(join(dir, '.claude', 'settings.json'), 'utf8')));
    r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^managed hooks only$/)[0]?.status, 'ok');
  });

  it('Claude Code managed disableAllHooks is a problem even with a managed hook', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { disableAllHooks: true });
    const r = run(dir, { managed });
    const c = check(r, 'claude-code', /^hooks switched off$/)[0];
    assert.equal(c?.status, 'problem');
    assert.match(c?.detail ?? '', /managed ones included/);
  });

  it('disableAllHooks: the local file overrides the project file, which overrides the user file', () => {
    const dir = project();
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), { disableAllHooks: true });
    let r = run(dir, { home });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/)[0]?.status, 'problem');
    writeJson(join(dir, '.claude', 'settings.local.json'), { disableAllHooks: false });
    r = run(dir, { home });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/).length, 0);
  });

  it('a managed settings file that does not parse is a warning', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeFileSync(join(managed, 'managed-settings.json'), '{');
    const r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^managed settings$/)[0]?.status, 'warn');
  });

  it('Codex requirements.toml with allow_managed_hooks_only: a problem unless the OpenMorals hook is managed there', () => {
    const dir = tempDir('om-dh-codex');
    assert.ok(installAgentHook(dir, 'codex', {}).ok);
    const req = join(tempDir('om-dh-req'), 'requirements.toml');
    writeFileSync(req, 'allow_managed_hooks_only = true\n\n[features]\nhooks = true\n');
    let r = run(dir, { requirements: req });
    assert.equal(check(r, 'codex', /^managed hooks only$/)[0]?.status, 'problem');
    writeFileSync(req, 'allow_managed_hooks_only = true\n[[hooks.PreToolUse]]\ncommand = "openmorals hook codex"\n');
    r = run(dir, { requirements: req });
    assert.equal(check(r, 'codex', /^managed hooks only$/)[0]?.status, 'ok');
    writeFileSync(req, '# allow_managed_hooks_only = true\n');
    r = run(dir, { requirements: req });
    assert.equal(check(r, 'codex', /^managed hooks only$/).length, 0, 'a comment does not count');
  });

  it('Code Mode: 1 turns it on, a 0 anywhere keeps it off, and the project file does not count', () => {
    const user = { file: 'u', value: { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } } };
    assert.equal(codeModeOn({ user, managed: [], env: {} }).on, true);
    assert.equal(codeModeOn({ user, managed: [], env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '0' } }).on, false);
    assert.equal(codeModeOn({ user, managed: [{ file: 'm', value: { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '0' } } }], env: {} }).on, false);
    assert.equal(codeModeOn({ user: null, managed: [], env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } }).on, true);
    // In a project with onFailure set, Code Mode is ok.
    const dir = project();
    writeJson(join(dir, '.claude', 'settings.local.json'), { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    let r = run(dir);
    assert.equal(check(r, 'claude-code', /^Code Mode$/).length, 0, 'Claude Code ignores the variable in a project file');
    r = run(dir, { env: { PATH: BIN, CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    assert.equal(check(r, 'claude-code', /^Code Mode$/)[0]?.status, 'ok');
  });

  it('the default system paths follow the platform', () => {
    assert.equal(defaultSystemPaths('linux').claudeManagedDir, '/etc/claude-code');
    assert.equal(defaultSystemPaths('darwin').claudeManagedDir, '/Library/Application Support/ClaudeCode');
    assert.equal(defaultSystemPaths('win32').codexRequirements, null);
    assert.equal(defaultSystemPaths('win32').claudeManagedDir, 'C:\\Program Files\\ClaudeCode');
    assert.equal(defaultSystemPaths('win32', { ProgramFiles: 'D:\\Apps\\' }).claudeManagedDir, 'D:\\Apps\\ClaudeCode');
    assert.equal(defaultSystemPaths('linux').codexRequirements, '/etc/codex/requirements.toml');
  });

  it('every host has a capability entry with a source and a read date', () => {
    const ids = HOST_CAPABILITIES.map((h) => h.id);
    assert.deepEqual(ids, ['claude-code', 'codex', 'gemini-cli', 'opencode', 'openclaw', 'grok-build', 'antigravity', 'copilot-cli', 'factory-droid', 'mistral-vibe', 'kimi-code', 'qwen-code']);
    for (const h of HOST_CAPABILITIES) {
      assert.ok(h.sources.length > 0 && h.sources.every((s) => s.startsWith('https://')), h.id);
      assert.match(h.checked, /^2026-\d\d-\d\d$/);
      assert.equal(h.failFlag === null || h.failOpen === true, true, `${h.id}: a fail-closed flag only matters where the host fails open`);
    }
  });

  it('recognises an openmorals hook with --flags before or after the subcommand, as the CLI reads it', () => {
    assert.ok(OURS.test('node "/opt/x/dist/src/cli.js" hook claude-code --json'));
    assert.ok(OURS.test('openmorals --unattended hook codex'));
    assert.ok(OURS.test('node "/opt/x/dist/src/cli.js" --json --budget=5 hook claude-code'));
    for (const target of AGENT_NAMES) assert.ok(OURS.test(`openmorals hook ${target}`), target);
    assert.ok(!OURS.test('openmorals doctor'));
    assert.ok(!OURS.test('other-tool guard'));
  });

  it('only this package\'s hook counts: not openmorals guard, and not another tool\'s cli.js hook', () => {
    for (const other of ['openmorals guard --json', 'jq -c . | openmorals guard --json', 'openmorals --unattended guard', 'node ./tools/othertool/cli.js hook pre-tool', 'npx some-cli.js hook run', 'node vendor/lint/cli.mjs guard --strict', 'openmorals hook', 'openmorals hook claude-code-x']) {
      assert.ok(!OURS.test(other), other);
    }
  });

  it('reads allow_managed_hooks_only only at the top of requirements.toml or under [hooks]', () => {
    assert.ok(managedOnlySet('allow_managed_hooks_only = true\n'));
    assert.ok(managedOnlySet('[hooks]\nallow_managed_hooks_only = true # locked\n'));
    assert.ok(!managedOnlySet('# allow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('[features]\nallow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('allow_managed_hooks_only = false\n'));
    // The same key written as a dotted key or quoted.
    assert.ok(managedOnlySet('hooks.allow_managed_hooks_only = true\n'));
    assert.ok(managedOnlySet('"hooks"."allow_managed_hooks_only" = true\n'));
    assert.ok(managedOnlySet('[hooks]\n"allow_managed_hooks_only" = true\n'));
    assert.ok(managedOnlySet('[ "hooks" ]\nallow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('[features]\nhooks.allow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('[hooks]\nhooks.allow_managed_hooks_only = true\n'));
    assert.ok(managedOnlySet("['hooks']\n'allow_managed_hooks_only' = true\n"));
    // An array of tables, or a quoted name that is not hooks, is not the top or [hooks].
    assert.ok(!managedOnlySet('[[rules]]\nallow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('[hooks]\n[[hooks.PreToolUse]]\nallow_managed_hooks_only = true\n'));
    assert.ok(!managedOnlySet('[ "ho oks" ]\nallow_managed_hooks_only = true\n'));
  });

  // ---- review fixes: the hooks that actually run, managed precedence, --fix limits ----

  const projectSettings = (dir: string): Settings => JSON.parse(readFileSync(join(dir, '.claude', 'settings.json'), 'utf8')) as Settings;
  const onlyPrompt = (s: Settings): Settings => ({ hooks: { UserPromptSubmit: s.hooks['UserPromptSubmit'] ?? [] } });
  const noBlock = (s: Settings): Settings => {
    const c = JSON.parse(JSON.stringify(s)) as Settings;
    for (const ev of Object.values(c.hooks)) for (const e of ev) for (const h of e.hooks) delete h['onFailure'];
    return c;
  };
  const fixOpts = (home: string) => ({ env: { PATH: BIN, OPENMORALS_HOME: join(home, 'om') }, home, platform: 'linux' as const, self: SELF, system: { claudeManagedDir: null, codexRequirements: null } });

  it('allowManagedHooksOnly with only a managed prompt hook: no PreToolUse hook runs, so it is a problem', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { allowManagedHooksOnly: true, ...onlyPrompt(projectSettings(dir)) });
    const r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^PreToolUse hook$/)[0]?.status, 'problem');
    assert.equal(check(r, 'claude-code', /^hooks that run$/)[0]?.status, 'note');
    assert.ok(r.problems > 0);
  });

  it('allowManagedHooksOnly: the managed hooks decide whether a failure blocks, not the project ones', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { allowManagedHooksOnly: true, ...noBlock(projectSettings(dir)) });
    const r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^PreToolUse blocks on failure$/)[0]?.status, 'problem');
    assert.ok(r.failOpenHosts.includes('claude-code'));
  });

  it('disableAllHooks in the user file with a partial managed hook: the managed hook alone is checked', () => {
    const dir = project();
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), { disableAllHooks: true });
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), onlyPrompt(projectSettings(dir)));
    const r = run(dir, { home, managed });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/)[0]?.status, 'warn');
    assert.equal(check(r, 'claude-code', /^PreToolUse hook$/)[0]?.status, 'problem');
  });

  it('managed drop-ins: the last file that sets a key wins', () => {
    const dir = project();
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { disableAllHooks: false });
    writeJson(join(managed, 'managed-settings.d', '50-lock.json'), { disableAllHooks: true });
    let r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/)[0]?.status, 'problem');
    writeJson(join(managed, 'managed-settings.d', '90-open.json'), { disableAllHooks: false });
    r = run(dir, { managed });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/).length, 0);
  });

  it('a managed disableAllHooks false wins over a user true', () => {
    const dir = project();
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), { disableAllHooks: true });
    const managed = tempDir('om-dh-managed');
    writeJson(join(managed, 'managed-settings.json'), { disableAllHooks: false });
    const r = run(dir, { home, managed });
    assert.equal(check(r, 'claude-code', /^hooks switched off$/).length, 0);
    assert.equal(check(r, 'claude-code', /^PreToolUse blocks on failure$/)[0]?.status, 'ok');
  });

  it('Codex: a comment that names the hook does not count as a managed hook', () => {
    const dir = tempDir('om-dh-codex2');
    assert.ok(installAgentHook(dir, 'codex', {}).ok);
    const req = join(tempDir('om-dh-req2'), 'requirements.toml');
    writeFileSync(req, 'allow_managed_hooks_only = true\n# TODO: add openmorals hook codex as a managed hook\n');
    const r = run(dir, { requirements: req });
    assert.equal(check(r, 'codex', /^managed hooks only$/)[0]?.status, 'problem');
  });

  it('Grok Build reading the OpenMorals hook in .claude/settings.json counts as failing open; a hook only in the user file does not', () => {
    const dir = project();
    mkdirSync(join(dir, '.grok'), { recursive: true });
    let r = run(dir);
    const c = check(r, 'grok-build', /^hook$/)[0];
    assert.equal(c?.status, 'warn');
    assert.match(c?.detail ?? '', /\.claude\/settings\.json/);
    assert.ok(r.failOpenHosts.includes('grok-build'));
    // Only a prompt hook in the project file still counts.
    const only = tempDir('om-dh-prompt');
    writeJson(join(only, '.claude', 'settings.json'), onlyPrompt(projectSettings(dir)));
    mkdirSync(join(only, '.grok'), { recursive: true });
    r = run(only);
    assert.equal(check(r, 'grok-build', /^hook$/)[0]?.status, 'warn');
    // The hook only in the user file: Grok Build is not said to read it.
    const empty = tempDir('om-dh-empty');
    mkdirSync(join(empty, '.grok'), { recursive: true });
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), projectSettings(dir));
    r = run(empty, { home });
    assert.equal(check(r, 'grok-build', /^hook$/)[0]?.status, 'note');
    assert.ok(!r.failOpenHosts.includes('grok-build'));
  });

  it('from the home folder, the Grok Build and Code Mode fixes do not point at --fix, which leaves user files alone', () => {
    const userHome = tempDir('om-dh-userhome');
    writeJson(join(userHome, '.claude', 'settings.json'), { ...noBlock(projectSettings(project())), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    const grok = noBlock(projectSettings(project()));
    writeJson(join(userHome, '.grok', 'hooks', 'openmorals.json'), grok);
    const r = run(userHome, { home: userHome });
    const g = check(r, 'grok-build', /^PreToolUse blocks on failure$/)[0];
    assert.equal(g?.status, 'problem');
    assert.doesNotMatch(g?.fix ?? '', /run openmorals doctor --fix/);
    const cm = check(r, 'claude-code', /^Code Mode$/)[0];
    assert.equal(cm?.status, 'warn');
    assert.doesNotMatch(cm?.fix ?? '', /--fix, or/);
  });

  it('a Grok Build hook with --flags before the subcommand is still checked for failClosed', () => {
    const dir = tempDir('om-dh-grokflags');
    writeJson(join(dir, '.grok', 'hooks', 'om.json'), GROK_HOOKS({}, 'openmorals --unattended hook claude-code'));
    const r = run(dir);
    assert.equal(check(r, 'grok-build', /^PreToolUse blocks on failure$/)[0]?.status, 'problem');
    assert.ok(r.failOpenHosts.includes('grok-build'));
  });

  it('--fix keeps a one-line file on one line', () => {
    const dir = tempDir('om-dh-oneline');
    mkdirSync(join(dir, '.claude'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'settings.json'), JSON.stringify(noBlock(projectSettings(project()))));
    const home = tempDir('om-dh-home');
    const r = fixFailClosed(dir, new Date(), { read: (f) => readFileSync(f, 'utf8'), write: (f, t) => writeFileSync(f, t), copy: () => undefined }, { home, userSettings: join(home, '.claude', 'settings.json') });
    assert.equal(r.changes.length, 1);
    const text = readFileSync(join(dir, '.claude', 'settings.json'), 'utf8');
    assert.ok(!text.includes('\n'), 'still one line');
    assert.match(text, /"onFailure":"block"/);
  });

  it('Code Mode: the fix names the file when the hook is not in this project', () => {
    const dir = tempDir('om-dh-cm');
    mkdirSync(join(dir, '.claude'), { recursive: true });
    writeJson(join(dir, '.claude', 'settings.json'), {});
    const home = tempDir('om-dh-home');
    writeJson(join(home, '.claude', 'settings.json'), { ...noBlock(projectSettings(project())), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } });
    const r = run(dir, { home });
    const c = check(r, 'claude-code', /^Code Mode$/)[0];
    assert.equal(c?.status, 'warn');
    assert.doesNotMatch(c?.fix ?? '', /--fix, or/);
    assert.match(c?.fix ?? '', /settings\.json/);
  });

  it('--fix leaves a linked file alone and never changes the user settings from the home folder', () => {
    const dir = project();
    stripOnFailure(dir);
    const outside = join(tempDir('om-dh-dotfiles'), 'settings.json');
    writeFileSync(outside, readFileSync(join(dir, '.claude', 'settings.json'), 'utf8'));
    const linked = tempDir('om-dh-linked');
    mkdirSync(join(linked, '.claude'));
    symlinkSync(outside, join(linked, '.claude', 'settings.json'));
    const before = readFileSync(outside, 'utf8');
    const home = tempDir('om-dh-home');
    let res = doctorCommand(['--fix', '--no-run'], { cwd: linked, ...fixOpts(home) });
    assert.match(res.stdout, /left .*settings\.json alone: it is reached through a link/);
    assert.equal(readFileSync(outside, 'utf8'), before);
    // Run from the home folder: ~/.claude/settings.json is the user file.
    const userHome = tempDir('om-dh-userhome');
    mkdirSync(join(userHome, '.claude'));
    writeFileSync(join(userHome, '.claude', 'settings.json'), before);
    res = doctorCommand(['--fix', '--no-run'], { cwd: userHome, ...fixOpts(userHome) });
    assert.match(res.stdout, /left .*settings\.json alone: it is your user settings/);
    assert.equal(readFileSync(join(userHome, '.claude', 'settings.json'), 'utf8'), before);
  });

  it('--fix keeps the layout, refuses long numbers, sets a "continue" hook to block, fixes settings.local.json, and reports a write error', () => {
    const dir = tempDir('om-dh-layout');
    const settings = noBlock(projectSettings(project()));
    const pre = first(settings, 'PreToolUse');
    if (pre !== undefined) pre['onFailure'] = 'continue';
    const bom = '﻿' + JSON.stringify(settings, null, '\t').replace(/\n/g, '\r\n') + '\r\n';
    mkdirSync(join(dir, '.claude'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'settings.local.json'), bom);
    writeFileSync(join(dir, '.claude', 'settings.json'), JSON.stringify({ ...settings, big: 12345678901234567890 }).replace('12345678901234567000', '12345678901234567890'));
    const home = tempDir('om-dh-home');
    const res = doctorCommand(['--fix', '--no-run', '--json'], { cwd: dir, ...fixOpts(home) });
    const out = JSON.parse(res.stdout) as { fixed: { changes: { file: string; backup: string; changed: string[] }[]; skipped: { file: string; why: string }[] } };
    assert.equal(out.fixed.changes.length, 1);
    assert.match(out.fixed.changes[0]?.file ?? '', /settings\.local\.json$/);
    assert.ok((out.fixed.changes[0]?.changed ?? []).some((c) => c.startsWith('PreToolUse: ')));
    assert.deepEqual(out.fixed.skipped.map((x) => x.why), ['it holds a number too long to write back exactly']);
    const local = readFileSync(join(dir, '.claude', 'settings.local.json'), 'utf8');
    assert.ok(local.startsWith('﻿{\r\n\t"hooks"'), 'keeps the BOM, CRLF and tabs');
    assert.ok(local.endsWith('}\r\n'));
    assert.equal(first(JSON.parse(local.slice(1)) as Settings, 'PreToolUse')?.['onFailure'], 'block');
    // A write that throws is reported, and the other files go on.
    writeFileSync(join(dir, '.claude', 'settings.local.json'), bom);
    const thrown = fixFailClosed(dir, new Date(), { read: (f) => readFileSync(f, 'utf8'), write: () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); }, copy: () => undefined }, { home, userSettings: join(home, '.claude', 'settings.json') });
    assert.ok(thrown.skipped.some((x) => /could not be written \(EACCES\)/.test(x.why)));
    // settings.json is a folder: reported, no crash.
    const odd = tempDir('om-dh-odd');
    mkdirSync(join(odd, '.claude', 'settings.json'), { recursive: true });
    const r2 = doctorCommand(['--fix', '--no-run'], { cwd: odd, ...fixOpts(home) });
    assert.match(r2.stdout, /left .*settings\.json alone: it could not be read \(EISDIR\)/);
  });
});
