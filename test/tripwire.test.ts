import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import { runCodexHook } from '../src/adapters/codex/index.js';
import { parseAuditLine } from '../src/audit.js';
import { verifyAuditText } from '../src/audit-verify.js';
import { DEFAULT_BYLAWS, parseBylaws as validateBylaws } from '../src/bylaws.js';
import { guardCall } from '../src/embed.js';
import { summarizeOversightText } from '../src/oversight.js';
import { loosenings, tighten } from '../src/packs/compare.js';
import { loadSession } from '../src/state.js';
import { stopCommand } from '../src/tokens/command.js';
import { readStop, stopVerdict } from '../src/tokens/stop.js';
import { STOP_TRIP_RULE, tripLine, tripwire } from '../src/tokens/trip.js';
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
