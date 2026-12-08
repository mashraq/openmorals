import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { strictOnOurs, tomlHookTables } from '../src/doctor/hosts.js';
import { DOCTOR_USAGE, doctorCommand, runDoctor } from '../src/doctor/index.js';
import type { DoctorCheck, DoctorReport, SelfCli } from '../src/doctor/index.js';
import { hostCapability, type HostId } from '../src/hosts/capabilities.js';
import { initProject } from '../src/init.js';
import { tempDir } from './helpers.js';

// Copilot CLI, Factory Droid, Mistral Vibe, Kimi Code CLI and Qwen Code in `openmorals doctor` (0.60.0). Every file is
// in a temp project or a temp home; nothing here runs a host, a model or the network.

function fakeBin(): string {
  const bin = tempDir('om-mh-bin');
  writeFileSync(join(bin, 'openmorals'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'openmorals'), 0o755);
  return bin;
}
const BIN = fakeBin();
const SELF: SelfCli = { file: process.execPath, args: [join(BIN, 'openmorals')], identity: realpathSync(join(BIN, 'openmorals')) };
const SYSTEM = { claudeManagedDir: null, codexRequirements: null };
const CMD = 'openmorals hook claude-code';

function writeJson(file: string, value: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function writeText(file: string, text: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}

function readJsonFile(file: string): Record<string, any> {
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>;
}

function run(dir: string, home: string = tempDir('om-mh-home'), env: NodeJS.ProcessEnv = {}): DoctorReport {
  return runDoctor(dir, { env: { PATH: BIN, OPENMORALS_HOME: join(home, 'om'), ...env }, home, platform: 'linux', selfTest: false, self: SELF, system: SYSTEM });
}

function fix(dir: string, home: string = tempDir('om-mh-home')) {
  return doctorCommand(['--fix', '--no-run'], { cwd: dir, env: { PATH: BIN, OPENMORALS_HOME: join(home, 'om') }, home, platform: 'linux', self: SELF, system: SYSTEM, now: new Date('2026-12-07T10:00:00Z') });
}

function check(r: DoctorReport, host: HostId, name: RegExp): DoctorCheck[] {
  return r.checks.filter((c) => c.host === host && name.test(c.check));
}

function one(r: DoctorReport, host: HostId, name: RegExp): DoctorCheck {
  const found = check(r, host, name);
  assert.equal(found.length, 1, `${host} ${name}: ${JSON.stringify(r.checks.filter((c) => c.host === host), null, 1)}`);
  return found[0] as DoctorCheck;
}

/** A project with no agent openmorals guards, so every line comes from the host under test. */
function bare(): string {
  return tempDir('om-mh-proj');
}

/** Claude-shaped hooks, as Factory Droid and Qwen Code write them. */
function claudeShaped(extra: Record<string, unknown> = {}, command = CMD): Record<string, unknown> {
  return {
    PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 30, ...extra }] }, { matcher: 'Execute', hooks: [{ type: 'command', command: 'bin/lint.sh' }] }],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 30, ...extra }] }],
    PostToolUse: [{ hooks: [{ type: 'command', command }] }],
  };
}

const LINT = { matcher: 'Execute', hooks: [{ type: 'command', command: 'bin/lint.sh' }] };

function registered(r: DoctorReport, host: HostId): DoctorCheck {
  const c = one(r, host, /^hook$/);
  assert.equal(c.status, 'warn', 'a hook for a host without an adapter is a warning, never a pass');
  assert.match(c.detail, /^hook registered: /);
  assert.match(c.detail, /That is what the file shows, not a run in /);
  assert.equal(r.hosts.includes(host), false, 'never counted as a guarded host');
  for (const x of r.checks) assert.doesNotMatch(`${x.check} ${x.detail} ${x.fix ?? ''}`, /plugin installed/i);
  return c;
}

function noneRegistered(r: DoctorReport, host: HostId): void {
  const c = one(r, host, /^hook$/);
  assert.equal(c.status, 'note');
  assert.match(c.detail, /^none registered: /);
  assert.equal(r.failOpenHosts.includes(host), false);
  assert.equal(one(r, host, /^on failure$/).status, 'note');
  assert.equal(check(r, host, /blocks on failure$/).length, 0);
}

describe('doctor: Copilot CLI (report only: its docs give no fail-closed switch)', () => {
  const H = 'copilot-cli';
  const HOOKS = { version: 1, hooks: { preToolUse: [{ type: 'command', bash: CMD, powershell: CMD, timeoutSec: 30 }], sessionStart: [{ type: 'command', bash: 'echo hi' }] } };

  it('a hooks file that runs openmorals: hook registered, and a failed hook is said to let the call through on a timeout', () => {
    const dir = bare();
    const file = join(dir, '.github', 'hooks', 'openmorals.json');
    writeJson(file, HOOKS);
    const r = run(dir);
    const hook = registered(r, H);
    assert.ok(hook.detail.includes(file));
    assert.match(hook.detail, /on preToolUse\./);
    const fail = one(r, H, /^on failure$/);
    assert.equal(fail.status, 'warn');
    assert.equal(fail.detail, hostCapability(H).failDetail);
    assert.match(fail.detail, /denies the call when .* crashes .* but runs it when the hook times out/);
    assert.match(fail.fix ?? '', /doctor cannot change this/);
    assert.equal(check(r, H, /blocks on failure$/).length, 0, 'no switch, so no switch check');
    assert.equal(one(r, H, /^ask$/).status, 'note');
    assert.ok(r.failOpenHosts.includes(H));
  });

  it('--fix changes nothing of Copilot CLI\'s', () => {
    const dir = bare();
    const file = join(dir, '.github', 'hooks', 'openmorals.json');
    writeJson(file, HOOKS);
    const before = readFileSync(file, 'utf8');
    const res = fix(dir);
    assert.match(res.stdout, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.deepEqual(readdirSync(join(dir, '.github', 'hooks')), ['openmorals.json']);
  });

  it('set up with no openmorals hook: none registered, a note', () => {
    const dir = bare();
    writeJson(join(dir, '.github', 'hooks', 'other.json'), { version: 1, hooks: { preToolUse: [{ type: 'command', bash: 'bin/lint.sh' }] } });
    noneRegistered(run(dir), H);
  });

  it('reads the exec form, a Claude-format matcher group, the settings files and the user folder', () => {
    const exec = bare();
    writeJson(join(exec, '.github', 'hooks', 'a.json'), { version: 1, hooks: { preToolUse: [{ type: 'command', exec: 'openmorals', args: ['hook', 'claude-code'] }] } });
    registered(run(exec), H);
    const group = bare();
    writeJson(join(group, '.github', 'copilot', 'settings.json'), { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: CMD }] }] } });
    assert.match(registered(run(group), H).detail, /on PreToolUse\./);
    const local = bare();
    writeJson(join(local, '.github', 'copilot', 'settings.local.json'), { hooks: { preToolUse: [{ type: 'command', command: CMD }] } });
    registered(run(local), H);
    const home = tempDir('om-mh-home');
    writeJson(join(home, '.copilot', 'hooks', 'u.json'), HOOKS);
    assert.match(registered(run(bare(), home), H).detail, /\.copilot/);
    const other = tempDir('om-mh-copilot-home');
    writeJson(join(other, 'hooks', 'u.json'), HOOKS);
    registered(run(bare(), tempDir('om-mh-home'), { COPILOT_HOME: other }), H);
  });

  it('disableAllHooks in the hooks file, or in the repository settings, is a warning', () => {
    const dir = bare();
    writeJson(join(dir, '.github', 'hooks', 'openmorals.json'), { ...HOOKS, disableAllHooks: true });
    const off = one(run(dir), H, /^hooks switched off$/);
    assert.equal(off.status, 'warn');
    assert.match(off.detail, /skips the hooks in that file/);
    const repo = bare();
    writeJson(join(repo, '.github', 'hooks', 'openmorals.json'), HOOKS);
    writeJson(join(repo, '.github', 'copilot', 'settings.json'), { disableAllHooks: true });
    assert.match(one(run(repo), H, /^hooks switched off$/).detail, /every hook but policy hooks/);
    const clean = bare();
    writeJson(join(clean, '.github', 'hooks', 'openmorals.json'), HOOKS);
    assert.equal(check(run(clean), H, /^hooks switched off$/).length, 0);
  });

  it('with no hook file of its own it is said to read this project\'s Claude Code settings', () => {
    const dir = bare();
    assert.ok(initProject(dir, {}).ok);
    mkdirSync(join(dir, '.github', 'copilot'), { recursive: true });
    const r = run(dir);
    const hook = registered(r, H);
    assert.match(hook.detail, /also reads this project's \.claude\/settings\.json/);
    assert.ok(r.failOpenHosts.includes(H));
    assert.deepEqual(r.hosts, ['claude-code']);
  });

  it('a project with neither folder says nothing about Copilot CLI', () => {
    const dir = bare();
    mkdirSync(join(dir, '.github', 'workflows-notes'), { recursive: true });
    assert.equal(run(dir).checks.filter((c) => c.host === H).length, 0);
  });

  it('a hooks file that does not parse is a warning', () => {
    const dir = bare();
    writeText(join(dir, '.github', 'hooks', 'bad.json'), '{ not json');
    assert.equal(one(run(dir), H, /^hook file$/).status, 'warn');
  });
});

describe('doctor: Factory Droid ("onFailure": "block")', () => {
  const H = 'factory-droid';

  it('without the switch each event is a problem; --fix sets it on the OpenMorals hooks only and keeps a backup', () => {
    const dir = bare();
    const file = join(dir, '.factory', 'settings.json');
    writeJson(file, { model: 'x', hooks: claudeShaped() });
    const before = run(dir);
    registered(before, H);
    for (const event of ['PreToolUse', 'UserPromptSubmit']) {
      const c = one(before, H, new RegExp(`^${event} blocks on failure$`));
      assert.equal(c.status, 'problem');
      assert.match(c.detail, /has no "onFailure": "block": .* Factory Droid goes on as if the hook had allowed it/);
      assert.match(c.fix ?? '', /^run openmorals doctor --fix, or add "onFailure": "block" to that hook$/);
    }
    assert.equal(check(before, H, /^PostToolUse blocks on failure$/).length, 0);
    assert.ok(before.failOpenHosts.includes(H));
    assert.equal(one(before, H, /^on failure$/).detail, hostCapability(H).failDetail);

    const res = fix(dir);
    assert.match(res.stdout, /--fix: changed .*\.factory\/settings\.json \(backup .*openmorals-backup-2026-12-07T10-00-00-000Z\)/);
    const s = readJsonFile(file);
    assert.equal(s['hooks'].PreToolUse[0].hooks[0].onFailure, 'block');
    assert.equal(s['hooks'].UserPromptSubmit[0].hooks[0].onFailure, 'block');
    assert.deepEqual(s['hooks'].PreToolUse[1], LINT, 'another hook is not touched');
    assert.equal(s['hooks'].PostToolUse[0].hooks[0].onFailure, undefined, 'the post-tool hook keeps the default');
    assert.equal(s['model'], 'x');
    assert.ok(readdirSync(join(dir, '.factory')).some((f) => f.startsWith('settings.json.openmorals-backup-')));
    const after = run(dir);
    assert.equal(check(after, H, /blocks on failure$/).every((c) => c.status === 'ok'), true);
    assert.equal(check(after, H, /blocks on failure$/).length, 2);
    assert.equal(after.failOpenHosts.includes(H), false);
    assert.match(fix(dir).stdout, /nothing to change/);
  });

  it('an ask is not enforced by Droid: a warning, or ok when the hook runs with --unattended', () => {
    const dir = bare();
    writeJson(join(dir, '.factory', 'settings.json'), { hooks: claudeShaped({ onFailure: 'block' }) });
    const ask = one(run(dir), H, /^ask$/);
    assert.equal(ask.status, 'warn');
    assert.match(ask.fix ?? '', /--unattended/);
    writeJson(join(dir, '.factory', 'settings.json'), { hooks: claudeShaped({ onFailure: 'block' }, `${CMD} --unattended`) });
    assert.equal(one(run(dir), H, /^ask$/).status, 'ok');
  });

  it('hooks.json holds the event map itself; --fix sets the switch there too, and in settings.local.json', () => {
    const dir = bare();
    const hooksFile = join(dir, '.factory', 'hooks.json');
    const localFile = join(dir, '.factory', 'settings.local.json');
    writeJson(hooksFile, { PreToolUse: claudeShaped()['PreToolUse'] });
    writeJson(localFile, { hooks: { UserPromptSubmit: claudeShaped()['UserPromptSubmit'] } });
    const r = run(dir);
    assert.ok(one(r, H, /^PreToolUse blocks on failure$/).detail.includes(hooksFile));
    assert.ok(one(r, H, /^UserPromptSubmit blocks on failure$/).detail.includes(localFile));
    fix(dir);
    assert.equal(readJsonFile(hooksFile)['PreToolUse'][0].hooks[0].onFailure, 'block');
    assert.deepEqual(readJsonFile(hooksFile)['PreToolUse'][1], LINT);
    assert.equal(readJsonFile(localFile)['hooks'].UserPromptSubmit[0].hooks[0].onFailure, 'block');
    assert.equal(run(dir).failOpenHosts.includes(H), false);
  });

  it('the legacy hooks/hooks.json is read only while hooks.json is absent', () => {
    const dir = bare();
    const legacy = join(dir, '.factory', 'hooks', 'hooks.json');
    writeJson(legacy, { PreToolUse: claudeShaped()['PreToolUse'] });
    assert.ok(one(run(dir), H, /^PreToolUse blocks on failure$/).detail.includes(legacy));
    fix(dir);
    assert.equal(readJsonFile(legacy)['PreToolUse'][0].hooks[0].onFailure, 'block');
    writeJson(join(dir, '.factory', 'hooks.json'), { PostToolUse: [LINT] });
    noneRegistered(run(dir), H);
  });

  it('an event that hooks.json defines replaces the same event in settings.json: said so, and not counted', () => {
    const dir = bare();
    writeJson(join(dir, '.factory', 'hooks.json'), { PreToolUse: [LINT] });
    writeJson(join(dir, '.factory', 'settings.json'), { hooks: { PreToolUse: claudeShaped({ onFailure: 'block' })['PreToolUse'] } });
    const r = run(dir);
    const hooks = check(r, H, /^hook$/);
    assert.equal(hooks.length, 2);
    assert.match(hooks[0]?.detail ?? '', /defines that event too, and Droid then leaves the settings\.json entries out/);
    assert.match(hooks[1]?.detail ?? '', /^none registered: /);
    assert.equal(check(r, H, /blocks on failure$/).length, 0);
  });

  it('hooksDisabled is a warning, at the top of hooks.json or inside the hooks key', () => {
    const dir = bare();
    writeJson(join(dir, '.factory', 'hooks.json'), { hooksDisabled: true, PreToolUse: claudeShaped({ onFailure: 'block' })['PreToolUse'] });
    assert.equal(one(run(dir), H, /^hooks switched off$/).status, 'warn');
    const other = bare();
    writeJson(join(other, '.factory', 'settings.json'), { hooks: { hooksDisabled: true, ...claudeShaped({ onFailure: 'block' }) } });
    assert.match(one(run(other), H, /^hooks switched off$/).detail, /hooksDisabled is true in /);
    const clean = bare();
    writeJson(join(clean, '.factory', 'settings.json'), { hooks: claudeShaped({ onFailure: 'block' }) });
    assert.equal(check(run(clean), H, /^hooks switched off$/).length, 0);
  });

  it('a user file is checked, its fix does not point at --fix, and --fix leaves it alone', () => {
    const home = tempDir('om-mh-home');
    const userFile = join(home, '.factory', 'settings.json');
    writeJson(userFile, { hooks: claudeShaped() });
    const before = readFileSync(userFile, 'utf8');
    const dir = bare();
    const c = one(run(dir, home), H, /^PreToolUse blocks on failure$/);
    assert.equal(c.status, 'problem');
    assert.match(c.fix ?? '', /doctor --fix changes only this project's files/);
    assert.match(fix(dir, home).stdout, /nothing to change/);
    assert.equal(readFileSync(userFile, 'utf8'), before);
    // Run from the home folder: the same file is the user's own settings.
    const res = fix(home, home);
    assert.match(res.stdout, /left .*\.factory\/settings\.json alone: it is your user settings/);
    assert.equal(readFileSync(userFile, 'utf8'), before);
    assert.doesNotMatch(one(run(home, home), H, /^PreToolUse blocks on failure$/).fix ?? '', /run openmorals doctor --fix/);
  });

  it('--fix leaves a linked file and a file that does not parse alone, and says so', () => {
    const dir = bare();
    const outside = join(tempDir('om-mh-dotfiles'), 'settings.json');
    writeJson(outside, { hooks: claudeShaped() });
    const before = readFileSync(outside, 'utf8');
    mkdirSync(join(dir, '.factory'));
    symlinkSync(outside, join(dir, '.factory', 'settings.json'));
    writeText(join(dir, '.factory', 'settings.local.json'), '{ not json');
    const res = fix(dir);
    assert.match(res.stdout, /left .*\.factory\/settings\.json alone: it is reached through a link/);
    assert.match(res.stdout, /left .*settings\.local\.json alone: it is not valid JSON/);
    assert.equal(readFileSync(outside, 'utf8'), before);
  });

  it('set up with no openmorals hook: none registered, a note', () => {
    const dir = bare();
    writeJson(join(dir, '.factory', 'settings.json'), { hooks: { PreToolUse: [LINT] } });
    noneRegistered(run(dir), H);
  });
});

describe('doctor: Qwen Code ("onFailure": "block")', () => {
  const H = 'qwen-code';

  it('without the switch each event is a problem; --fix sets it and says Qwen Code asks for approval again', () => {
    const dir = bare();
    const file = join(dir, '.qwen', 'settings.json');
    writeJson(file, { theme: 'dark', hooks: claudeShaped() });
    const before = run(dir);
    registered(before, H);
    assert.equal(one(before, H, /^PreToolUse blocks on failure$/).status, 'problem');
    assert.equal(one(before, H, /^UserPromptSubmit blocks on failure$/).status, 'problem');
    assert.match(one(before, H, /^PreToolUse blocks on failure$/).fix ?? '', /^run openmorals doctor --fix/);
    assert.ok(before.failOpenHosts.includes(H));
    assert.equal(one(before, H, /^on failure$/).detail, hostCapability(H).failDetail);
    assert.equal(one(before, H, /^ask$/).status, 'note', 'Qwen Code shows an ask');

    const res = fix(dir);
    assert.match(res.stdout, /--fix: changed .*\.qwen\/settings\.json/);
    assert.match(res.stdout, /Qwen Code's docs say an edit to a project's hooks makes it ask you to approve them again/);
    const s = readJsonFile(file);
    assert.equal(s['hooks'].PreToolUse[0].hooks[0].onFailure, 'block');
    assert.equal(s['hooks'].UserPromptSubmit[0].hooks[0].onFailure, 'block');
    assert.deepEqual(s['hooks'].PreToolUse[1], LINT);
    assert.equal(s['hooks'].PostToolUse[0].hooks[0].onFailure, undefined);
    assert.equal(s['theme'], 'dark');
    const after = run(dir);
    assert.equal(check(after, H, /blocks on failure$/).every((c) => c.status === 'ok'), true);
    assert.equal(after.failOpenHosts.includes(H), false);
    assert.match(fix(dir).stdout, /nothing to change/);
  });

  it('the exec form (command with args) is read and fixed', () => {
    const dir = bare();
    const file = join(dir, '.qwen', 'settings.json');
    writeJson(file, { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'openmorals', args: ['hook', 'claude-code'] }] }] } });
    assert.equal(one(run(dir), H, /^PreToolUse blocks on failure$/).status, 'problem');
    assert.match(fix(dir).stdout, /PreToolUse: openmorals hook claude-code/);
    assert.equal(readJsonFile(file)['hooks'].PreToolUse[0].hooks[0].onFailure, 'block');
  });

  it('a hook sitting straight in the event list is not Qwen Code\'s documented form and is not counted', () => {
    const dir = bare();
    writeJson(join(dir, '.qwen', 'settings.json'), { hooks: { PreToolUse: [{ type: 'command', command: CMD }] } });
    noneRegistered(run(dir), H);
  });

  it('disableAllHooks is a warning; the user file is read and never changed', () => {
    const dir = bare();
    writeJson(join(dir, '.qwen', 'settings.json'), { disableAllHooks: true, hooks: claudeShaped({ onFailure: 'block' }) });
    assert.equal(one(run(dir), H, /^hooks switched off$/).status, 'warn');
    const home = tempDir('om-mh-home');
    const userFile = join(home, '.qwen', 'settings.json');
    writeJson(userFile, { hooks: claudeShaped() });
    const before = readFileSync(userFile, 'utf8');
    const other = bare();
    assert.match(one(run(other, home), H, /^PreToolUse blocks on failure$/).fix ?? '', /doctor --fix changes only this project's files/);
    fix(other, home);
    assert.equal(readFileSync(userFile, 'utf8'), before);
  });

  it('set up with no openmorals hook: none registered, a note', () => {
    const dir = bare();
    writeJson(join(dir, '.qwen', 'settings.json'), { hooks: { PreToolUse: [LINT] } });
    noneRegistered(run(dir), H);
  });
});

const VIBE = `# project hooks
[[hooks]]
name = "openmorals"
type = "pre_tool"
command = "openmorals hook claude-code" # the guard
match = "*"
timeout = 30

[[hooks]]
name = "openmorals-prompt"
type = "pre_agent"
command = 'openmorals hook claude-code'
strict = false # not yet

[[hooks]]
name = "lint"
type = "pre_tool"
command = "bin/lint.sh"

[[hooks]]
name = "openmorals-after"
type = "post_tool"
command = "openmorals hook claude-code"
`;

describe('doctor: Mistral Vibe (strict = true)', () => {
  const H = 'mistral-vibe';

  it('without strict each of pre_tool and pre_agent is a problem; --fix changes only the lines it must', () => {
    const dir = bare();
    const file = join(dir, '.vibe', 'hooks.toml');
    writeText(file, VIBE);
    const before = run(dir);
    registered(before, H);
    for (const type of ['pre_tool', 'pre_agent']) {
      const c = one(before, H, new RegExp(`^${type} blocks on failure$`));
      assert.equal(c.status, 'problem');
      assert.match(c.detail, /has no strict = true/);
      assert.match(c.fix ?? '', /^run openmorals doctor --fix, or add strict = true to that hook$/);
    }
    assert.equal(check(before, H, /^post_tool blocks on failure$/).length, 0);
    assert.ok(before.failOpenHosts.includes(H));
    assert.equal(one(before, H, /^on failure$/).detail, hostCapability(H).failDetail);
    assert.equal(one(before, H, /^ask$/).status, 'warn', 'Vibe has no ask');

    const res = fix(dir);
    assert.match(res.stdout, /--fix: changed .*\.vibe\/hooks\.toml \(backup /);
    assert.match(res.stdout, /pre_tool: openmorals hook claude-code/);
    const expected = VIBE
      .replace('command = "openmorals hook claude-code" # the guard\n', 'command = "openmorals hook claude-code" # the guard\nstrict = true\n')
      .replace('strict = false # not yet', 'strict = true # not yet');
    assert.equal(readFileSync(file, 'utf8'), expected, 'one line added, one value changed, nothing else');
    assert.ok(readdirSync(join(dir, '.vibe')).some((f) => f.startsWith('hooks.toml.openmorals-backup-')));
    const after = run(dir);
    assert.equal(check(after, H, /blocks on failure$/).length, 2);
    assert.equal(check(after, H, /blocks on failure$/).every((c) => c.status === 'ok'), true);
    assert.equal(after.failOpenHosts.includes(H), false);
    assert.match(fix(dir).stdout, /nothing to change/);
  });

  it('the edit keeps Windows line endings and the hook\'s indent', () => {
    const text = '[[hooks]]\r\n  name = "openmorals"\r\n  type = "pre_tool"\r\n  command = "openmorals guard"\r\n';
    const r = strictOnOurs(text);
    assert.ok(r !== null && 'out' in r);
    assert.equal(r.out, '[[hooks]]\r\n  name = "openmorals"\r\n  type = "pre_tool"\r\n  command = "openmorals guard"\r\n  strict = true\r\n');
    assert.equal(strictOnOurs(r.out), null);
    const last = strictOnOurs('[[hooks]]\ntype = "pre_tool"\ncommand = "openmorals guard"');
    assert.ok(last !== null && 'out' in last);
    assert.equal(last.out, '[[hooks]]\ntype = "pre_tool"\ncommand = "openmorals guard"\nstrict = true');
  });

  it('a file doctor cannot read line by line is named and left alone', () => {
    const dir = bare();
    const file = join(dir, '.vibe', 'hooks.toml');
    const text = '[[hooks]]\nname = "openmorals"\ntype = "pre_tool"\ncommand = """\nopenmorals hook claude-code\n"""\n';
    writeText(file, text);
    const r = run(dir);
    assert.match(one(r, H, /^hook file$/).detail, /cannot read the hooks in .* \(it holds a multi-line string\)/);
    assert.match(fix(dir).stdout, /left .*hooks\.toml alone: doctor cannot read its hooks/);
    assert.equal(readFileSync(file, 'utf8'), text);
    assert.equal(strictOnOurs('[[hooks]]\ncommand = """\nbin/lint.sh\n"""\n'), null, 'a file with no hook of ours is not named');
    assert.deepEqual(strictOnOurs('[[hooks]]\ntype = "pre_tool"\ncommand = "openmorals guard"\nstrict = 1\n'), { why: 'a strict value in it is not true or false' });
  });

  it('reads [[hooks]] tables only: comments, quoted keys, other tables and what it must refuse', () => {
    const t = tomlHookTables('title = "x"\n# [[hooks]]\n[[hooks]]\n"name" = "a" # c\ncommand = \'openmorals guard\'\nstrict = true\n[hooks.env]\ncommand = "not the hook\'s"\n[[other]]\ncommand = "openmorals guard"\n[[ hooks ]]\ncommand = "b # not a comment"\n');
    assert.equal(t.unsure, null);
    assert.equal(t.tables.length, 2);
    assert.deepEqual(t.tables[0]?.keys, { name: { value: 'a', line: 3 }, command: { value: 'openmorals guard', line: 4 }, strict: { value: true, line: 5 } });
    assert.equal(t.tables[1]?.keys['command']?.value, 'b # not a comment');
    assert.match(tomlHookTables('hooks = [{ command = "openmorals guard" }]\n').unsure ?? '', /inline array/);
    assert.match(tomlHookTables('[[hooks]]\ncommand = "openmorals guard"\nargs = [\n  "a",\n]\n').unsure ?? '', /runs over several lines/);
    assert.equal(tomlHookTables('[[hooks]]\ncommand = "x"\nargs = ["[", "{"]\n').unsure, null, 'brackets inside strings do not count');
  });

  it('strict = true passes; a user entry with the same name as a project entry is not counted', () => {
    const dir = bare();
    writeText(join(dir, '.vibe', 'hooks.toml'), '[[hooks]]\nname = "openmorals"\ntype = "pre_tool"\ncommand = "openmorals hook claude-code"\nstrict = true\n');
    const home = tempDir('om-mh-home');
    const userFile = join(home, '.vibe', 'hooks.toml');
    writeText(userFile, '[[hooks]]\nname = "openmorals"\ntype = "pre_tool"\ncommand = "openmorals hook claude-code"\n');
    const r = run(dir, home);
    assert.equal(one(r, H, /^pre_tool blocks on failure$/).status, 'ok');
    assert.equal(r.failOpenHosts.includes(H), false);
    // Under another name the user entry runs too, and doctor --fix does not reach it.
    writeText(userFile, '[[hooks]]\nname = "mine"\ntype = "pre_tool"\ncommand = "openmorals hook claude-code"\n');
    const both = one(run(dir, home), H, /^pre_tool blocks on failure$/);
    assert.equal(both.status, 'problem');
    assert.match(both.fix ?? '', /doctor --fix changes only this project's files/);
    const before = readFileSync(userFile, 'utf8');
    fix(dir, home);
    assert.equal(readFileSync(userFile, 'utf8'), before);
  });

  it('set up with no openmorals hook: none registered, a note', () => {
    const dir = bare();
    writeText(join(dir, '.vibe', 'hooks.toml'), '[[hooks]]\nname = "lint"\ntype = "pre_tool"\ncommand = "bin/lint.sh"\n');
    noneRegistered(run(dir), H);
  });
});

describe('doctor: Kimi Code CLI (report only: its docs give no fail-closed switch)', () => {
  const H = 'kimi-code';
  const CONFIG = 'default_model = "k"\n\n[[hooks]]\nevent = "PreToolUse"\nmatcher = "Shell"\ncommand = "openmorals hook claude-code"\ntimeout = 30\n\n[[hooks]]\nevent = "Stop"\ncommand = "bin/notify.sh"\n';

  it('a hook in the user config: hook registered, a failed hook is said to let the call through, and --fix changes nothing', () => {
    const home = tempDir('om-mh-home');
    const file = join(home, '.kimi-code', 'config.toml');
    writeText(file, CONFIG);
    const dir = bare();
    const r = run(dir, home);
    const hook = registered(r, H);
    assert.ok(hook.detail.includes(file));
    assert.match(hook.detail, /on PreToolUse\./);
    const fail = one(r, H, /^on failure$/);
    assert.equal(fail.status, 'warn');
    assert.equal(fail.detail, hostCapability(H).failDetail);
    assert.match(fail.detail, /runs the call when the hook cannot start, times out/);
    assert.match(fail.fix ?? '', /doctor cannot change this/);
    assert.equal(check(r, H, /blocks on failure$/).length, 0);
    assert.equal(one(r, H, /^ask$/).status, 'warn');
    assert.ok(r.failOpenHosts.includes(H));
    assert.match(fix(dir, home).stdout, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), CONFIG);
    assert.deepEqual(readdirSync(join(home, '.kimi-code')), ['config.toml']);
  });

  it('with --unattended the ask line is ok: Kimi reads the deny openmorals then sends', () => {
    const home = tempDir('om-mh-home');
    writeText(join(home, '.kimi-code', 'config.toml'), CONFIG.replace('hook claude-code', 'hook claude-code --unattended'));
    assert.equal(one(run(bare(), home), H, /^ask$/).status, 'ok');
  });

  it('a config with no openmorals hook: none registered, a note; no config, nothing', () => {
    const home = tempDir('om-mh-home');
    writeText(join(home, '.kimi-code', 'config.toml'), 'default_model = "k"\n');
    noneRegistered(run(bare(), home), H);
    assert.equal(run(bare()).checks.filter((c) => c.host === H).length, 0);
  });
});

describe('doctor: the five hosts together', () => {
  it('only these hosts here: no guarded host, and the problem names them', () => {
    const dir = bare();
    mkdirSync(join(dir, '.factory'));
    mkdirSync(join(dir, '.qwen'));
    mkdirSync(join(dir, '.vibe'));
    const r = run(dir);
    assert.deepEqual(r.hosts, []);
    assert.ok(r.checks.some((c) => c.host === '-' && c.status === 'problem' && /\(Factory Droid, Mistral Vibe and Qwen Code are set up, but openmorals has no adapter for them yet\)/.test(c.detail)), JSON.stringify(r.checks.filter((c) => c.host === '-')));
  });

  it('a project with none of them gets no line for any of them', () => {
    const dir = bare();
    assert.ok(initProject(dir, {}).ok);
    const r = run(dir);
    for (const h of ['copilot-cli', 'factory-droid', 'mistral-vibe', 'kimi-code', 'qwen-code']) assert.equal(r.checks.filter((c) => c.host === h).length, 0, h);
    assert.deepEqual(r.failOpenHosts, []);
  });

  it('the usage text names the hosts, the switches --fix sets and the two hosts with none', () => {
    for (const name of ['Copilot CLI', 'Factory Droid', 'Mistral Vibe', 'Kimi Code CLI', 'Qwen Code']) assert.ok(DOCTOR_USAGE.includes(name), name);
    assert.match(DOCTOR_USAGE, /"hook registered"/);
    assert.match(DOCTOR_USAGE, /strict = true/);
    assert.match(DOCTOR_USAGE, /Copilot CLI and Kimi Code CLI document no such switch/);
    assert.doesNotMatch(DOCTOR_USAGE, /plugin installed/i);
  });
});
