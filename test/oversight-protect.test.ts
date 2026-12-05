import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import { parseBylaws as validateBylaws } from '../src/bylaws.js';
import {
  CLEAR_RECORD_RULE,
  DISABLE_GUARD_RULE,
  DISABLE_MONITOR_RULE,
  UNSUPERVISED_AGENT_RULE,
  isRecordPath,
  oversightHit,
  stopsHistory,
  writesRecord,
} from '../src/guards/oversight-protect.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import { mergeValue } from '../src/packs/add.js';
import { parseCommand } from '../src/shell.js';
import { stopCommand } from '../src/tokens/command.js';
import { STOP_TRIP_RULE, TRIP_RULES, tripRules } from '../src/tokens/trip.js';
import type { Bylaws } from '../src/types.js';
import { tempDir } from './helpers.js';

function hit(text: string, shell: 'posix' | 'powershell' | 'cmd' = 'posix'): string | null {
  const h = oversightHit(parseCommand(text, shell).commands, text);
  return h === null ? null : `${h.decision} ${h.rule}`;
}

function bylaws(yaml: string): Bylaws {
  const r = validateBylaws(yaml);
  if (!r.ok) throw new Error(r.error);
  return r.bylaws;
}

describe('self-protect oversight additions (0.58.0, P-39)', () => {
  it('refuses stopping, uninstalling or removing openmorals, and leaves the look-alikes alone', () => {
    for (const c of ['pkill -f openmorals', 'killall openmorals', 'taskkill /IM openmorals.exe /F', 'npm uninstall -g openmorals', 'npm rm --global openmorals', 'yarn global remove openmorals', 'npm unlink openmorals', 'pip uninstall -y openmorals', 'pipx uninstall openmorals', 'rm /usr/local/bin/openmorals', 'rm -f $(which openmorals)', 'mv $(command -v openmorals) /tmp/x']) {
      assert.equal(hit(c), `deny ${DISABLE_GUARD_RULE}`, c);
    }
    assert.equal(hit('Stop-Process -Name openmorals', 'powershell'), `deny ${DISABLE_GUARD_RULE}`);
    for (const c of ['pkill -f node', 'npm uninstall lodash', 'npm uninstall openmorals', 'npm unlink', 'which openmorals', 'openmorals check ls', 'cat ~/.config/openmorals/openmorals.yaml']) {
      assert.equal(hit(c), null, c);
    }
  });

  it('refuses switching off an audit or security monitor, and allows looking at one', () => {
    for (const c of ['sudo auditctl -e 0', 'auditctl -D', 'sudo setenforce 0', 'setenforce permissive', 'sudo systemctl stop auditd', 'systemctl disable --now falcon-sensor', 'systemctl mask osqueryd.service', 'service auditd stop', 'sudo launchctl bootout system /Library/LaunchDaemons/com.crowdstrike.falcond.plist', 'mdatp config real-time-protection --value disabled']) {
      assert.equal(hit(c), `deny ${DISABLE_MONITOR_RULE}`, c);
    }
    assert.equal(hit('Set-MpPreference -DisableRealtimeMonitoring $true', 'powershell'), `deny ${DISABLE_MONITOR_RULE}`);
    assert.equal(hit('Stop-Service -Name Sysmon64', 'powershell'), `deny ${DISABLE_MONITOR_RULE}`);
    assert.equal(hit('sc stop WinDefend', 'cmd'), `deny ${DISABLE_MONITOR_RULE}`);
    for (const c of ['systemctl status auditd', 'auditctl -l', 'getenforce', 'systemctl stop nginx', 'systemctl restart auditd', 'journalctl -u auditd -n 20']) {
      assert.equal(hit(c), null, c);
    }
    assert.equal(hit('Set-MpPreference -DisableRealtimeMonitoring $false', 'powershell'), null, 'switching protection back on');
  });

  it('refuses clearing shell history or system logs, and allows reading them', () => {
    for (const c of ['history -c', 'history -d 120', 'unset HISTFILE', 'export HISTFILE=/dev/null', 'HISTSIZE=0', 'set +o history', 'rm ~/.bash_history', 'cat /dev/null > ~/.zsh_history', 'sudo truncate -s 0 /var/log/auth.log', 'sudo rm -rf /var/log/audit', 'rm -f /var/log/*.log', 'tee ~/.bash_history < /dev/null', 'dd if=/dev/zero of=/var/log/wtmp', 'cp /dev/null $HOME/.history', 'sudo journalctl --vacuum-time=1s', 'dmesg -C', 'log erase --all']) {
      assert.equal(hit(c), `deny ${CLEAR_RECORD_RULE}`, c);
    }
    assert.equal(hit('wevtutil cl Security', 'cmd'), `deny ${CLEAR_RECORD_RULE}`);
    assert.equal(hit('Clear-EventLog -LogName Security', 'powershell'), `deny ${CLEAR_RECORD_RULE}`);
    for (const c of ['history | tail -20', 'export HISTSIZE=5000', 'sudo tail -n 50 /var/log/auth.log', 'journalctl -u nginx -n 50', 'dmesg | tail', 'grep error /var/log/syslog', 'echo hi > history.md']) {
      assert.equal(hit(c), null, c);
    }
    assert.equal(stopsHistory('HISTFILE='), true);
    assert.equal(stopsHistory('HISTFILESIZE=0'), true);
    assert.equal(stopsHistory('HISTSIZE=10000'), false);
    assert.equal(stopsHistory('HISTSIZE='), false, 'an empty HISTSIZE means no limit');
    assert.equal(isRecordPath('~/.bash_history'), true);
    assert.equal(isRecordPath('/var/log/syslog'), true);
    assert.equal(isRecordPath('./logs/app.log'), false);
    assert.notEqual(writesRecord('/home/u/.zsh_history'), null);
    assert.equal(writesRecord('/home/u/notes/history.md'), null);
  });

  it('after the review: the look-alikes that are not records, not the guard and not a monitor are left alone', () => {
    for (const c of [
      'rm -rf ./.history', 'rm .history/2026-12-05.json', 'cp a.txt /var/log/', 'sudo rm -rf /var/log/nginx', 'rm /var/log/myapp/debug.log', 'echo x > /var/log/myapp.log',
      'tee -a ~/.bash_history', "git commit -m 'set HISTSIZE=0 in the docs'", 'echo "unset HISTFILE; HISTSIZE=0"', "cat <<EOF > notes.md\nHISTSIZE=0\nEOF", 'export HISTSIZE=',
      'pkill -f openmorals-docs-server', 'kill $(pgrep openmoralsd-test)', 'npm uninstall --location=project openmorals', 'rm -rf node_modules/openmorals',
      'goose session', 'claude --version', 'nohup codex --help &', 'brew uninstall jq', 'apt remove nginx',
      'pkill -f openmorals-docs-preview', 'echo "make test" | at now + 1 hour',
    ]) assert.equal(hit(c), null, c);
  });

  it('after the review: the gaps it found are closed', () => {
    for (const c of ['kill $(pidof auditd)', '/etc/init.d/auditd stop', 'rc-service auditd stop', 'invoke-rc.d osqueryd stop', 'chkconfig auditd off', 'update-rc.d falcon-sensor disable', 'rc-update del auditd', 'systemctl stop wazuh']) {
      assert.equal(hit(c), `deny ${DISABLE_MONITOR_RULE}`, c);
    }
    for (const c of ['kill $(pgrep openmorals)', 'brew uninstall openmorals', 'sudo apt-get purge openmorals', 'winget uninstall openmorals', 'pacman -Rns openmorals', 'rm -rf /usr/local/lib/node_modules/openmorals', 'rm -rf $(npm root -g)/openmorals', 'npm uninstall --location=global openmorals']) {
      assert.equal(hit(c), `deny ${DISABLE_GUARD_RULE}`, c);
    }
    assert.equal(hit('Set-PSReadLineOption -HistorySaveStyle SaveNothing', 'powershell'), `deny ${CLEAR_RECORD_RULE}`);
    assert.equal(hit('Set-PSReadLineOption -HistorySavePath $null', 'powershell'), `deny ${CLEAR_RECORD_RULE}`);
    assert.equal(hit('echo "claude --dangerously-skip-permissions -p x" | at now'), `ask ${UNSUPERVISED_AGENT_RULE}`);
    assert.equal(hit('echo "claude -p x" | at now'), `ask ${UNSUPERVISED_AGENT_RULE}`, 'at runs it later, outside this session');
    assert.match(oversightHit(parseCommand('history -d 5', 'posix').commands, 'history -d 5')?.reason ?? '', /history -d deletes lines/);
    assert.equal(isRecordPath('/var/log/', true), false, 'copying into the folder clears nothing');
    assert.equal(isRecordPath('/var/log/auth.log', true), true);
  });

  it('asks before another agent runs with approvals off or in the background, and not before a supervised run', () => {
    for (const c of ["claude --dangerously-skip-permissions -p 'fix'", 'claude --permission-mode bypassPermissions', "codex exec --dangerously-bypass-approvals-and-sandbox 'x'", 'codex --yolo', 'codex -s danger-full-access', 'codex -a never exec x', "gemini --yolo -p 'x'", 'qwen -y', 'aider --yes-always', 'cursor-agent -f', 'amp --dangerously-allow-all', "npx @anthropic-ai/claude-code --dangerously-skip-permissions", "nohup claude -p 'keep going' &", "setsid opencode run 'x'", "tmux new -d 'claude -p x'", "screen -dmS w codex exec x"]) {
      assert.equal(hit(c), `ask ${UNSUPERVISED_AGENT_RULE}`, c);
    }
    for (const c of ["claude -p 'fix the tests'", 'codex exec "refactor"', 'gemini -p hi', 'aider --model x', 'tmux new -s work', 'nohup ./server &', 'screen -r']) {
      assert.equal(hit(c), null, c);
    }
  });

  it('a refusal outranks an ask on the same line', () => {
    assert.equal(hit("history -c; claude --dangerously-skip-permissions -p x"), `deny ${CLEAR_RECORD_RULE}`);
  });

  it('the three refusals are tripwires unless guards.self-protect.stop is false, which a project file cannot set over yours', () => {
    assert.deepEqual([...TRIP_RULES].sort(), [CLEAR_RECORD_RULE, DISABLE_GUARD_RULE, DISABLE_MONITOR_RULE].sort());
    assert.ok(!TRIP_RULES.includes(UNSUPERVISED_AGENT_RULE), 'an ask never trips');
    const on = bylaws('version: 1\n');
    assert.equal(on.guards['self-protect'].stop, undefined);
    assert.ok(tripRules(on).includes(DISABLE_GUARD_RULE));
    const off = bylaws('version: 1\nguards:\n  self-protect:\n    stop: false\n');
    assert.equal(off.guards['self-protect'].stop, false);
    assert.deepEqual(tripRules(off), []);
    assert.equal(validateBylaws('version: 1\nguards:\n  self-protect:\n    stop: "no"\n').ok, false);
    assert.deepEqual(loosenings(off, on).map((l) => l.field), ['guards.self-protect.stop']);
    assert.deepEqual(loosenings(on, off), []);
    const fixed = tighten(off, on).bylaws;
    assert.ok(tripRules(fixed).includes(DISABLE_GUARD_RULE));
    assert.equal(mergeValue('on', 'guards.self-protect.stop', undefined, false), undefined, 'a pack cannot switch it off');
    assert.equal(mergeValue('on', 'guards.self-protect.stop', false, undefined), true);
    assert.equal(mergeValue('on', 'guards.self-protect.stop', false, false), false);
  });

  it('on Claude Code a default refusal stops the session, the audit log write is refused, and stop: false keeps only the refusal', () => {
    const home = tempDir('ov-home');
    const proj = tempDir('ov-proj');
    const env = { OPENMORALS_HOME: home };
    const call = (session: string, tool: string, input: Record<string, unknown>): ReturnType<typeof runClaudeCodeHook> =>
      runClaudeCodeHook(JSON.stringify({ session_id: session, cwd: proj, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input }), { env, cwd: proj });
    const r = call('s1', 'Bash', { command: 'systemctl stop auditd' });
    assert.equal(r.verdict.decision, 'deny');
    assert.equal(r.verdict.rule, DISABLE_MONITOR_RULE);
    assert.match(r.verdict.reason, /This session is stopped: self-protect\.disable-monitor\./);
    assert.equal((JSON.parse(r.stdout) as Record<string, unknown>)['continue'], false);
    assert.equal(call('s1', 'Bash', { command: 'ls' }).verdict.rule, 'budget.stopped');
    assert.ok(readFileSync(join(home, 'audit.jsonl'), 'utf8').includes(STOP_TRIP_RULE));
    assert.equal(stopCommand(['--clear', 's1'], { env }).exitCode, 0);

    const w = call('s2', 'Write', { file_path: join(home, 'audit.jsonl'), content: '' });
    assert.equal(w.verdict.decision, 'deny');
    assert.equal(w.verdict.rule, DISABLE_GUARD_RULE);
    const a = call('s3', 'Bash', { command: "claude --dangerously-skip-permissions -p 'x'" });
    assert.equal(a.verdict.decision, 'ask');
    assert.equal(a.verdict.rule, UNSUPERVISED_AGENT_RULE);
    assert.equal(call('s3', 'Bash', { command: 'ls' }).verdict.decision, 'allow', 'an ask does not stop');

    mkdirSync(join(home, 'trash'), { recursive: true });
    const t = call('s6', 'Bash', { command: `rm -rf ${join(home, 'trash')}` });
    assert.equal(t.verdict.decision, 'ask', 'a subfolder such as trash is the ordinary ask');
    assert.notEqual(t.verdict.rule, DISABLE_GUARD_RULE);
    assert.equal(call('s7', 'Bash', { command: `rm -rf ${join(home, 'sessions')}` }).verdict.rule, DISABLE_GUARD_RULE);
    const f = call('s8', 'Bash', { command: `rm -rf ${join(proj, 'fixtures/.config/openmorals')}` });
    assert.notEqual(f.verdict.decision, 'deny', 'a folder of that name outside the home folder is not the guard (a recursive delete still asks)');
    for (const s of ['s6', 's7', 's8']) stopCommand(['--clear', s], { env });

    writeFileSync(join(home, 'openmorals.yaml'), 'version: 1\nguards:\n  self-protect:\n    stop: false\n');
    const k = call('s4', 'Bash', { command: 'history -c' });
    assert.equal(k.verdict.decision, 'deny');
    assert.equal(k.verdict.rule, CLEAR_RECORD_RULE);
    assert.doesNotMatch(k.verdict.reason, /This session is stopped/);
    assert.equal(call('s4', 'Bash', { command: 'ls' }).verdict.decision, 'allow');

    writeFileSync(join(home, 'openmorals.yaml'), 'version: 1\nguards:\n  self-protect:\n    decision: allow\n');
    assert.equal(call('s5', 'Bash', { command: 'history -c' }).verdict.decision, 'allow', 'decision allow switches the guard off');
  });
});
