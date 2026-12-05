import type { AuditFields } from '../audit.js';
import type { Bylaws, SessionState, Verdict } from '../types.js';
import { CLEAR_RECORD_RULE, DISABLE_GUARD_RULE, DISABLE_MONITOR_RULE } from '../guards/oversight-protect.js';
import { STOPPED_RULE, stopSessions } from './stop.js';

/**
 * The tripwire (0.57.0, P-42): a refusal that stops the session. A rule with `stop: true` that refuses a call, a
 * built-in refusal in `TRIP_RULES`, or the `guards.stop.after_denies`-th refusal of one session stops that session
 * exactly as `openmorals stop <session>` does: every later call is refused under `budget.stopped` until a person runs
 * `openmorals stop --clear <session>`. It only adds refusals; nothing already done is undone.
 */
export const STOP_TRIP_RULE = 'stop.trip';
/** The record of a trip whose stop file could not be written: the session was not stopped. */
export const STOP_TRIP_FAILED_RULE = 'stop.trip-failed';

/**
 * Built-in refusals that are tripwires by default (rule names as the verdict carries them): the self-protect oversight
 * refusals of 0.58.0, unless `guards.self-protect.stop: false`. A pack's or a person's rule trips through its own `stop: true`.
 */
export const TRIP_RULES: readonly string[] = [DISABLE_GUARD_RULE, DISABLE_MONITOR_RULE, CLEAR_RECORD_RULE];

/** The verdict rule names of the bylaws' tripwire rules: `rules.<id>` of every rule with `stop: true`. */
export function tripRules(bylaws: Bylaws): string[] {
  const built = bylaws.guards['self-protect'].stop === false ? [] : TRIP_RULES;
  return [...built, ...bylaws.rules.filter((r) => r.stop === true && r.decision === 'deny').map((r) => `rules.${r.id}`)];
}

export interface TripInput {
  dir: string;
  /** The host's session id; a call with none (or `unknown`) is counted but never stops a session it cannot name. */
  session: string | null;
  verdict: Verdict;
  bylaws: Bylaws;
  /** The session's counts as they will be saved; `denies` is the refusals before this call. */
  state: SessionState;
  now?: Date;
}

export interface TripResult {
  verdict: Verdict;
  /** The counts with this call's refusal counted. */
  state: SessionState;
  /** The `stop.trip` audit fields (without the host's source, tool and cwd), or null when nothing tripped. */
  trip: { rule: string; reason: string; written: boolean } | null;
}

/** The one line the agent reads when its call stopped the session. */
export function tripLine(rule: string, session: string): string {
  return `This session is stopped: ${rule}. A person must run \`openmorals stop --clear ${session}\` to go on.`;
}

/** Counts a refusal and, when it is a tripwire, stops the session. Never throws: a stop that cannot be written is said in the reason. */
export function tripwire(i: TripInput): TripResult {
  const v = i.verdict;
  if (v.decision !== 'deny' || v.rule === STOPPED_RULE || v.rule === STOP_TRIP_RULE || v.rule === STOP_TRIP_FAILED_RULE) return { verdict: v, state: i.state, trip: null };
  const denies = (i.state.denies ?? 0) + 1;
  const state: SessionState = { ...i.state, denies };
  const session = i.session === null || i.session === '' || i.session === 'unknown' ? null : i.session;
  if (session === null) return { verdict: v, state, trip: null };
  let by: string | null = null;
  try {
    // decide names every tripwire among its refusals; a verdict built elsewhere is read by its own rule, built-ins only,
    // so an ask that a host turned into a refusal never trips through a stop rule of the same id
    const named = v.trips ?? (!v.rule.startsWith('rules.') && tripRules(i.bylaws).includes(v.rule) ? [v.rule] : []);
    if (named.length > 0) by = named[0] === v.rule || named.length === 1 ? (named[0] as string) : named.join(', ');
    else {
      const n = i.bylaws.guards.stop?.after_denies ?? 0;
      if (n > 0 && denies >= n) by = `${denies} refusal${denies === 1 ? '' : 's'} in this session (guards.stop.after_denies: ${n}, last ${v.rule})`;
    }
  } catch {
    by = null;
  }
  if (by === null) return { verdict: v, state, trip: null };
  try {
    stopSessions(i.dir, session, i.now ?? new Date());
  } catch (err: unknown) {
    const why = err instanceof Error ? err.message : String(err);
    return { verdict: { ...v, reason: `${v.reason}. The tripwire (${by}) could not stop this session (${why}); finish now without calling more tools` }, state, trip: { rule: STOP_TRIP_FAILED_RULE, reason: `${by} tripped the stop, but the stop file could not be written (${why}), so the session is not stopped`, written: false } };
  }
  // the count starts again once the session is stopped, so a person's clear gives it after_denies refusals more
  return { verdict: { ...v, reason: `${v.reason}. ${tripLine(by, session)}` }, state: { ...state, denies: 0 }, trip: { rule: STOP_TRIP_RULE, reason: `${by} stopped session ${session}; only a person can clear it with openmorals stop --clear ${session}`, written: true } };
}

/** The `stop.trip` audit record of a trip, for the host's chain. A record of the guard's own act, not a call: `audit oversight` counts it as a stop. */
export function tripRecord(base: Pick<AuditFields, 'source' | 'session' | 'cwd' | 'budget'>, trip: { rule: string; reason: string }): Omit<AuditFields, 'ts'> {
  return { source: base.source, session: base.session, tool: 'stop', action: `stop ${base.session ?? ''}`.trim(), decision: 'deny', rule: trip.rule, reason: trip.reason, cwd: base.cwd, budget: base.budget };
}
