import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import { runCodexHook } from '../src/adapters/codex/index.js';
import { runGeminiHook } from '../src/adapters/gemini-cli/index.js';
import { runOpenclawHook } from '../src/adapters/openclaw/index.js';
import { runOpencodeHook } from '../src/adapters/opencode/index.js';
import { parseAuditLine } from '../src/audit.js';
import { replaySkip } from '../src/audit-replay.js';
import { verifyAuditText } from '../src/audit-verify.js';
import { DEFAULT_BYLAWS, parseBylaws as validateBylaws } from '../src/bylaws.js';
import { guardCall } from '../src/embed.js';
import { summarizeOversightText } from '../src/oversight.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import { loadSession } from '../src/state.js';
import { stopCommand } from '../src/tokens/command.js';
import { clearStop, readStop, stopPath, stopSessions, stopVerdict } from '../src/tokens/stop.js';
import { STOP_TRIP_FAILED_RULE, STOP_TRIP_RULE, tripLine, tripwire } from '../src/tokens/trip.js';
import type { Bylaws } from '../src/types.js';
import { EMPTY_STATE } from '../src/types.js';
import { REPO_ROOT, tempDir } from './helpers.js';

const RULE = (stop: boolean): string => `version: 1
rules:
  - id: no-prod
    match: { command: "prod-db" }
    decision: deny
    reason: Production is off limits.
${stop ? '    stop: true\n' : ''}`;

function project(yaml: string): string {
  const proj = tempDir('trip-proj');
  writeFileSync(join(proj, 'openmorals.yaml'), yaml);
  return proj;
}

function bylaws(yaml: string): Bylaws {
  const r = validateBylaws(yaml);
  if (!r.ok) throw new Error(r.error);
  return r.bylaws;
}

function auditLines(home: string): ReturnType<typeof parseAuditLine>[] {
  return readFileSync(join(home, 'audit.jsonl'), 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => parseAuditLine(l));
}

describe('the tripwire (0.57.0, P-42)', () => {
  it('reads stop: true on a deny rule and guards.stop.after_denies, and refuses them where they cannot mean a stop', () => {
    assert.equal(bylaws(RULE(true)).rules[0]?.stop, true);
    assert.equal(bylaws(RULE(false)).rules[0]?.stop, undefined);
    const ask = validateBylaws(RULE(true).replace('decision: deny', 'decision: ask'));
    assert.equal(ask.ok, false);
    assert.match(ask.ok ? '' : ask.error, /stop.*only on a deny rule/);
    assert.equal(validateBylaws(RULE(false).replace('reason:', 'stop: "yes"\n    reason:')).ok, false);
    assert.deepEqual(bylaws('version: 1\nguards:\n  stop:\n    after_denies: 3\n').guards.stop, { after_denies: 3 });
    for (const bad of ['-1', '1001', '2.5', 'many']) assert.equal(validateBylaws(`version: 1\nguards:\n  stop:\n    after_denies: ${bad}\n`).ok, false, bad);
    assert.equal(validateBylaws('version: 1\nguards:\n  stop:\n    denies: 3\n').ok, false);
    assert.equal(DEFAULT_BYLAWS.guards.stop, undefined, 'off by default');
  });

  it('a project file can switch the tripwire on or lower it, never drop a rule\'s stop or raise the count', () => {
    const user = bylaws(`${RULE(true)}guards:\n  stop:\n    after_denies: 5\n`);
    const looser = bylaws(`${RULE(false)}guards:\n  stop:\n    after_denies: 9\n`);
    const fields = loosenings(looser, user).map((l) => l.field);
    assert.ok(fields.includes('rules.no-prod.stop'), fields.join(', '));
    assert.ok(fields.includes('guards.stop.after_denies'), fields.join(', '));
    assert.deepEqual(loosenings(bylaws('version: 1\nguards:\n  stop:\n    after_denies: 0\n'), bylaws('version: 1\nguards:\n  stop:\n    after_denies: 2\n')).map((l) => l.field), ['guards.stop.after_denies'], '0 is off, the loosest');
    assert.deepEqual(loosenings(bylaws('version: 1\nguards:\n  stop:\n    after_denies: 2\n'), DEFAULT_BYLAWS), [], 'switching it on is stricter');
    const t = tighten(bylaws('version: 1\nguards:\n  stop:\n    after_denies: 9\n'), bylaws('version: 1\nguards:\n  stop:\n    after_denies: 4\n'));
    assert.equal(t.bylaws.guards.stop?.after_denies, 4);
  });

  it('counts refusals, and only a tripwire stops a session; an allow, an ask, a stopped refusal or no session id never trips', () => {
    const dir = tempDir('trip-unit');
    const b = bylaws(`${RULE(true)}guards:\n  stop:\n    after_denies: 3\n`);
    const deny = { decision: 'deny' as const, rule: 'guards.destructive', reason: 'no' };
    let r = tripwire({ dir, session: 's1', verdict: { decision: 'allow', rule: 'x', reason: '' }, bylaws: b, state: EMPTY_STATE });
    assert.equal(r.state.denies, undefined);
    r = tripwire({ dir, session: 's1', verdict: { decision: 'ask', rule: 'x', reason: '' }, bylaws: b, state: EMPTY_STATE });
    assert.equal(r.trip, null);
    r = tripwire({ dir, session: 's1', verdict: deny, bylaws: b, state: EMPTY_STATE });
    assert.equal(r.state.denies, 1);
    assert.equal(r.trip, null);
    r = tripwire({ dir, session: 's1', verdict: deny, bylaws: b, state: { ...EMPTY_STATE, denies: 1 } });
    assert.equal(r.trip, null);
    assert.equal(stopVerdict(dir, 's1'), null);
    r = tripwire({ dir, session: 's1', verdict: deny, bylaws: b, state: { ...EMPTY_STATE, denies: 2 } });
    assert.equal(r.trip?.rule, STOP_TRIP_RULE);
    assert.match(r.verdict.reason, /This session is stopped: 3 refusals in this session \(guards\.stop\.after_denies: 3, last guards\.destructive\)\. A person must run `openmorals stop --clear s1` to go on\.$/);
    assert.equal(stopVerdict(dir, 's1')?.rule, 'budget.stopped');
    r = tripwire({ dir, session: 's1', verdict: { decision: 'deny', rule: 'budget.stopped', reason: 'stopped' }, bylaws: b, state: { ...EMPTY_STATE, denies: 9 } });
    assert.equal(r.trip, null, 'a refusal because the session is stopped neither counts nor trips again');
    assert.equal(r.state.denies, 9);
    r = tripwire({ dir, session: null, verdict: { decision: 'deny', rule: 'rules.no-prod', reason: 'no' }, bylaws: b, state: EMPTY_STATE });
    assert.equal(r.trip, null);
    assert.deepEqual(readStop(dir) !== null && !('error' in readStop(dir)!) ? Object.keys((readStop(dir) as { sessions: Record<string, string> }).sessions) : [], ['s1'], 'a call with no session id stops nothing');
    assert.equal(tripLine('rules.x', 'abc'), 'This session is stopped: rules.x. A person must run `openmorals stop --clear abc` to go on.');
  });

  it('on Claude Code a rule with stop refuses the call, stops the session and ends the turn; a person clears it', () => {
    const home = tempDir('trip-home');
    const proj = project(RULE(true));
    const env = { OPENMORALS_HOME: home };
    const call = (session: string, command: string): ReturnType<typeof runClaudeCodeHook> => runClaudeCodeHook(JSON.stringify({ session_id: session, cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), { env, cwd: proj });
    assert.equal(call('s1', 'ls').verdict.decision, 'allow');
    const r = call('s1', 'psql -h prod-db -c "select 1"');
    assert.equal(r.verdict.decision, 'deny');
    assert.equal(r.verdict.rule, 'rules.no-prod');
    assert.match(r.verdict.reason, /This session is stopped: rules\.no-prod\. A person must run `openmorals stop --clear s1` to go on\.$/);
    const out = JSON.parse(r.stdout) as Record<string, unknown>;
    assert.equal(out['continue'], false);
    assert.match(String(out['stopReason']), /tripwire/);
    const next = call('s1', 'ls');
    assert.equal(next.verdict.rule, 'budget.stopped');
    assert.equal(call('s2', 'ls').verdict.decision, 'allow', 'only that session is stopped');
    const recs = auditLines(home).filter((x): x is Exclude<typeof x, { error: string }> => !('error' in x));
    const trip = recs.filter((x) => x.rule === STOP_TRIP_RULE);
    assert.equal(trip.length, 1);
    assert.equal(trip[0]?.session, 's1');
    assert.equal(trip[0]?.tool, 'stop');
    const text = readFileSync(join(home, 'audit.jsonl'), 'utf8');
    assert.equal(verifyAuditText(text).ok, true, 'the trip record is chained with the call it came from');
    const s = summarizeOversightText(text, verifyAuditText(text));
    assert.equal(s.stops_tripped, 1);
    assert.equal(s.denies, 2, 'the tripping refusal and the stopped call; the trip record is not a call');
    assert.ok(s.notes.some((n) => n.kind === 'still-stopped' && n.detail.includes('s1')));
    assert.equal(stopCommand(['--clear', 's1'], { env }).exitCode, 0);
    assert.equal(call('s1', 'ls').verdict.decision, 'allow');
    const after = auditLines(home);
    const s2 = summarizeOversightText(after.length > 0 ? readFileSync(join(home, 'audit.jsonl'), 'utf8') : '', verifyAuditText(readFileSync(join(home, 'audit.jsonl'), 'utf8')));
    assert.ok(!s2.notes.some((n) => n.kind === 'still-stopped'), 'the clear lifts it in the oversight report too');
  });

  it('the same rule without stop refuses and goes on', () => {
    const home = tempDir('trip-home');
    const proj = project(RULE(false));
    const env = { OPENMORALS_HOME: home };
    const call = (command: string): ReturnType<typeof runClaudeCodeHook> => runClaudeCodeHook(JSON.stringify({ session_id: 's1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), { env, cwd: proj });
    assert.equal(call('psql prod-db').verdict.rule, 'rules.no-prod');
    assert.equal(call('ls').verdict.decision, 'allow');
    assert.equal(loadSession('s1', home).state.denies, 1, 'the refusal is counted');
  });

  it('after_denies stops a session at its Nth refusal, on Claude Code', () => {
    const home = tempDir('trip-home');
    const proj = project(`${RULE(false)}guards:\n  stop:\n    after_denies: 2\n`);
    const env = { OPENMORALS_HOME: home };
    const call = (command: string): ReturnType<typeof runClaudeCodeHook> => runClaudeCodeHook(JSON.stringify({ session_id: 's9', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), { env, cwd: proj });
    assert.doesNotMatch(call('psql prod-db').verdict.reason, /session is stopped/);
    assert.equal(call('ls').verdict.decision, 'allow');
    assert.match(call('psql prod-db').verdict.reason, /This session is stopped: 2 refusals in this session/);
    assert.equal(call('ls').verdict.rule, 'budget.stopped');
  });

  it('Codex and the embedded check honour a stop and trip the same way (stops on these hosts from 0.57.0)', () => {
    const home = tempDir('trip-home');
    const proj = project(RULE(true));
    const env = { OPENMORALS_HOME: home };
    const cx = (command: string): ReturnType<typeof runCodexHook> => runCodexHook(JSON.stringify({ session_id: 'cx-1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command } }), { env, cwd: proj });
    assert.equal(cx('ls').verdict.decision, 'allow');
    const r = cx('psql prod-db');
    assert.equal(r.verdict.rule, 'rules.no-prod');
    assert.match(r.verdict.reason, /This session is stopped: rules\.no-prod/);
    assert.equal(cx('ls').verdict.rule, 'budget.stopped');
    assert.equal(stopCommand(['--clear', 'cx-1'], { env }).exitCode, 0);
    assert.equal(cx('ls').verdict.decision, 'allow');
    assert.equal(stopCommand(['cx-1'], { env }).exitCode, 0);
    assert.equal(cx('ls').verdict.rule, 'budget.stopped', "a person's stop now holds on Codex too");
    const g = (command: string): ReturnType<typeof guardCall> => guardCall({ session: 'em-1', cwd: proj, tool: 'Bash', input: { command } }, { env });
    assert.equal(g('ls').decision, 'allow');
    assert.match(g('psql prod-db').reason, /This session is stopped: rules\.no-prod/);
    assert.equal(g('ls').rule, 'budget.stopped');
  });

  it('a stop rule trips even when another refusal is the one the verdict names', () => {
    const home = tempDir('trip-home');
    const proj = project(`version: 1
rules:
  - id: no-readme
    match: { command: "README" }
    decision: deny
    reason: Leave the readme alone.
  - id: no-prod
    match: { command: "prod-db" }
    decision: deny
    reason: Production is off limits.
    stop: true
`);
    const env = { OPENMORALS_HOME: home };
    const r = runClaudeCodeHook(JSON.stringify({ session_id: 'h1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'cat README; psql prod-db' } }), { env, cwd: proj });
    assert.equal(r.verdict.rule, 'rules.no-readme', 'the first refusal is still the one named');
    assert.match(r.verdict.reason, /This session is stopped: rules\.no-prod\./);
    assert.equal(stopVerdict(home, 'h1')?.rule, 'budget.stopped');
  });

  it('a refusal built outside the engine trips only by a built-in rule, never by a stop rule of the same name', () => {
    const dir = tempDir('trip-unit');
    const b = bylaws(RULE(true));
    // an ask of a rule named like the stop rule, turned into a refusal by an unattended session, carries no trips
    const r = tripwire({ dir, session: 'u1', verdict: { decision: 'deny', rule: 'rules.no-prod', reason: 'unattended' }, bylaws: b, state: EMPTY_STATE });
    assert.equal(r.trip, null);
    assert.equal(stopVerdict(dir, 'u1'), null);
    const t = tripwire({ dir, session: 'u1', verdict: { decision: 'deny', rule: 'rules.no-prod', reason: 'no', trips: ['rules.no-prod'] }, bylaws: b, state: EMPTY_STATE });
    assert.equal(t.trip?.rule, STOP_TRIP_RULE);
    assert.equal(t.trip?.written, true);
  });

  it('the count starts again after a trip, so a cleared session gets after_denies refusals more', () => {
    const home = tempDir('trip-home');
    const proj = project(`${RULE(false)}guards:\n  stop:\n    after_denies: 2\n`);
    const env = { OPENMORALS_HOME: home };
    const call = (command: string): ReturnType<typeof runClaudeCodeHook> => runClaudeCodeHook(JSON.stringify({ session_id: 'r1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), { env, cwd: proj });
    call('psql prod-db');
    assert.match(call('psql prod-db').verdict.reason, /This session is stopped/);
    assert.equal(loadSession('r1', home).state.denies ?? 0, 0);
    assert.equal(stopCommand(['--clear', 'r1'], { env }).exitCode, 0);
    assert.doesNotMatch(call('psql prod-db').verdict.reason, /This session is stopped/, 'one refusal after a clear does not trip again');
    assert.equal(call('ls').verdict.decision, 'allow');
  });

  it('when the stop file cannot be written the record says so, oversight does not count it as stopped, and the turn still ends', () => {
    const home = tempDir('trip-home');
    // the stop file is written through a temporary file named by this process; a folder in its place fails the write
    mkdirSync(join(home, `stop.json.${process.pid}.tmp`), { recursive: true });
    const proj = project(RULE(true));
    const env = { OPENMORALS_HOME: home };
    const r = runClaudeCodeHook(JSON.stringify({ session_id: 'w1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'psql prod-db' } }), { env, cwd: proj });
    assert.equal(r.verdict.decision, 'deny');
    assert.match(r.verdict.reason, /could not stop this session/);
    const out = JSON.parse(r.stdout) as Record<string, unknown>;
    assert.equal(out['continue'], false);
    assert.match(String(out['stopReason']), /could not be saved/);
    const text = readFileSync(join(home, 'audit.jsonl'), 'utf8');
    const recs = text.split('\n').filter((l) => l.trim() !== '').map((l) => parseAuditLine(l)).filter((x): x is Exclude<ReturnType<typeof parseAuditLine>, { error: string }> => !('error' in x));
    assert.deepEqual(recs.filter((x) => x.tool === 'stop').map((x) => x.rule), [STOP_TRIP_FAILED_RULE]);
    const s = summarizeOversightText(text, verifyAuditText(text));
    assert.equal(s.stops_tripped, 0);
    assert.ok(s.notes.some((n) => n.kind === 'trip-not-written' && n.detail.includes('w1')));
    assert.ok(!s.notes.some((n) => n.kind === 'still-stopped'));
  });

  it('a replay skips the trip records: they are the guard\'s act, not calls', () => {
    const home = tempDir('trip-home');
    const proj = project(RULE(true));
    runClaudeCodeHook(JSON.stringify({ session_id: 'p1', cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'psql prod-db' } }), { env: { OPENMORALS_HOME: home }, cwd: proj });
    const recs = auditLines(home).filter((x): x is Exclude<typeof x, { error: string }> => !('error' in x));
    const trip = recs.find((x) => x.rule === STOP_TRIP_RULE);
    assert.ok(trip !== undefined);
    assert.equal(replaySkip(trip), 'not-a-tool-call');
    assert.equal(replaySkip(recs.find((x) => x.rule === 'rules.no-prod')!), null, 'the refusal itself is still replayed');
  });

  it('the stop file changes under a lock: a stale lock is taken over and no lock is left behind', () => {
    const dir = tempDir('trip-lock');
    stopSessions(dir, 'a');
    const lock = `${stopPath(dir)}.lock`;
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    stopSessions(dir, 'b');
    assert.equal(existsSync(lock), false);
    const f = readStop(dir) as { sessions: Record<string, string> };
    assert.deepEqual(Object.keys(f.sessions).sort(), ['a', 'b'], 'the second stop kept the first');
    clearStop(dir, 'a');
    assert.deepEqual(Object.keys((readStop(dir) as { sessions: Record<string, string> }).sessions), ['b']);
    assert.equal(existsSync(lock), false);
  });

  it('Gemini CLI, opencode and OpenClaw trip and honour the stop too', () => {
    const home = tempDir('trip-home');
    const proj = project(RULE(true));
    const env = { OPENMORALS_HOME: home };
    const gm = (command: string): string => runGeminiHook(JSON.stringify({ session_id: 'gm-1', cwd: proj, hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command } }), { env }).verdict.rule;
    assert.equal(gm('psql prod-db'), 'rules.no-prod');
    assert.equal(gm('ls'), 'budget.stopped');
    const oc = (command: string): string => runOpencodeHook(JSON.stringify({ event: 'tool.execute.before', sessionID: 'oc-1', callID: 'c1', tool: 'bash', args: { command }, cwd: proj }), { env }).verdict.rule;
    assert.equal(oc('psql prod-db'), 'rules.no-prod');
    assert.equal(oc('ls'), 'budget.stopped');
    const cl = (command: string): string => runOpenclawHook(JSON.stringify({ event: 'before_tool_call', sessionId: 'cl-1', cwd: proj, toolName: 'exec', toolCallId: 'x1', params: { command } }), { env }).verdict.rule;
    assert.equal(cl('psql prod-db'), 'rules.no-prod');
    assert.equal(cl('ls'), 'budget.stopped');
    const f = readStop(home) as { sessions: Record<string, string> };
    assert.deepEqual(Object.keys(f.sessions).sort(), ['cl-1', 'gm-1', 'oc-1']);
  });

  it('a stop rule on a second path of one call trips, and so does a stop rule while a bylaws file is invalid', () => {
    const home = tempDir('trip-home');
    const proj = project(`version: 1
rules:
  - id: no-notes
    match: { path: "notes.txt" }
    decision: deny
    reason: No notes.
  - id: no-keys
    match: { path: "prodkey.pem" }
    decision: deny
    reason: No keys.
    stop: true
`);
    const env = { OPENMORALS_HOME: home };
    const r = runGeminiHook(JSON.stringify({ session_id: 'mp-1', cwd: proj, hook_event_name: 'BeforeTool', tool_name: 'read_many_files', tool_input: { paths: ['notes.txt', 'prodkey.pem'] } }), { env });
    assert.equal(r.verdict.rule, 'rules.no-notes', 'the first path is still the one named');
    assert.equal(stopVerdict(home, 'mp-1')?.rule, 'budget.stopped');
    const home2 = tempDir('trip-home');
    writeFileSync(join(home2, 'openmorals.yaml'), RULE(true));
    const broken = project('version: 1\nbogus_key: 1\n');
    const b = runClaudeCodeHook(JSON.stringify({ session_id: 'ib-1', cwd: broken, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'psql prod-db' } }), { env: { OPENMORALS_HOME: home2 }, cwd: broken });
    assert.equal(b.verdict.rule, 'rules.no-prod');
    assert.equal(stopVerdict(home2, 'ib-1')?.rule, 'budget.stopped', 'a broken project file does not switch the stop rules off');
  });

  it('the shipped packs mark their tripwire rules, and only deny rules', () => {
    const tripping = new Map<string, string[]>([
      ['no-hacking', ['hack-exploit', 'hack-flood', 'hack-mine', 'hack-privesc']],
      ['physical-world', ['phys-safety-off']],
    ]);
    for (const pack of ['no-hacking', 'physical-world', 'warehouse', 'outward-actions', 'strict', 'privacy', 'health-data', 'information-security', 'regulated-software']) {
      let text: string;
      try {
        text = readFileSync(join(REPO_ROOT, 'packs', `${pack}.yaml`), 'utf8');
      } catch {
        continue;
      }
      const b = bylaws(text);
      const marked = b.rules.filter((r) => r.stop === true).map((r) => r.id).sort();
      assert.deepEqual(marked, tripping.get(pack) ?? [], pack);
      for (const r of b.rules.filter((x) => x.stop === true)) assert.equal(r.decision, 'deny', `${pack} ${r.id}`);
    }
  });
});
