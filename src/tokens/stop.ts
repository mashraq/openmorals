import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { safeSessionId } from '../paths.js';
import type { Verdict } from '../types.js';

/**
 * The stop command (0.36.0): `openmorals stop <session>` or `--all` writes `stop.json` in the config folder, and the
 * hook refuses every tool call of a stopped session, in the main conversation and in every sub-agent, until the person
 * clears it (`openmorals stop --clear`, which the self-protect guard asks about when an agent runs it). Work already done is kept; nothing is undone.
 */
export interface StopFile {
  /** When every session was stopped, or absent. */
  all?: string;
  /** Stopped sessions by id, with when. */
  sessions: Record<string, string>;
  /** Stopped runs by `OPENMORALS_RUN` id, with when (0.37.0): every session of the run, on any process, is refused. */
  runs?: Record<string, string>;
  /**
   * Scopes this version does not know, kept as they are. Each scope is one key of the file (today `all` and `sessions`);
   * a later scope, such as one kind of agent, adds a key, and an older openmorals writes it back unchanged.
   */
  other?: Record<string, unknown>;
}

export function stopPath(dir: string): string {
  return join(dir, 'stop.json');
}

/** The stop file, `null` when there is none, or `{ error }` when it is there but cannot be read (every session then stops). */
export function readStop(dir: string): StopFile | null | { error: string } {
  let text: string;
  try {
    text = readFileSync(stopPath(dir), 'utf8');
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'ENOENT') return null;
    return { error: `the stop file could not be read (${code !== '' ? code : err instanceof Error ? err.message : String(err)})` };
  }
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'the stop file is not a JSON object' };
    const o = raw as Record<string, unknown>;
    const sessions: Record<string, string> = {};
    const s = o['sessions'];
    if (typeof s === 'object' && s !== null && !Array.isArray(s)) for (const [k, v] of Object.entries(s as Record<string, unknown>)) sessions[k] = typeof v === 'string' ? v : '';
    const runs: Record<string, string> = {};
    const r = o['runs'];
    if (typeof r === 'object' && r !== null && !Array.isArray(r)) for (const [k, v] of Object.entries(r as Record<string, unknown>)) runs[k] = typeof v === 'string' ? v : '';
    const other: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (k !== 'all' && k !== 'sessions' && k !== 'runs') other[k] = v;
    const keep = { ...(Object.keys(other).length > 0 ? { other } : {}), ...(Object.keys(runs).length > 0 ? { runs } : {}) };
    return typeof o['all'] === 'string' ? { all: o['all'], sessions, ...keep } : { sessions, ...keep };
  } catch {
    return { error: 'the stop file could not be parsed' };
  }
}

function writeStop(dir: string, f: StopFile): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = stopPath(dir);
  const tmp = `${file}.${process.pid}.tmp`;
  const { other, ...known } = f;
  writeFileSync(tmp, `${JSON.stringify({ ...other, ...known }, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

const LOCK_WAIT_MS = 2000;
const LOCK_STALE_MS = 10000;
const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * Runs one read-change-write of the stop file under `stop.json.lock` (0.57.0), so a tripwire in one hook and a stop or
 * clear in another cannot each read the old file and drop the other's change. A lock older than ten seconds is a
 * crashed writer's and is taken over; after two seconds of waiting the change is written anyway, because a stop that
 * is never written is worse than one that races.
 */
function locked<T>(dir: string, change: () => T): T {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = `${stopPath(dir)}.lock`;
  const token = `${process.pid}-${randomUUID()}`;
  const until = Date.now() + LOCK_WAIT_MS;
  let held = false;
  while (!held) {
    try {
      writeFileSync(lock, token, { flag: 'wx', mode: 0o600 });
      held = true;
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code !== 'EEXIST') break;
      takeOverIfStale(lock, token);
      if (Date.now() > until) break;
      Atomics.wait(pause, 0, 0, 10);
    }
  }
  try {
    return change();
  } finally {
    // release only our own lock: a holder slower than the stale limit may have lost it to another writer
    if (held && readToken(lock) === token) {
      try {
        unlinkSync(lock);
      } catch {
        // gone already
      }
    }
  }
}

function readToken(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Removes a lock older than the stale limit. It is first renamed aside, which only one waiter can do, and its token is
 * checked after the rename: if another writer had already replaced it with a fresh lock, that lock is put back.
 */
function takeOverIfStale(lock: string, token: string): void {
  try {
    const seen = readToken(lock);
    if (seen === null || Date.now() - statSync(lock).mtimeMs <= LOCK_STALE_MS) return;
    const aside = `${lock}.${token}.stale`;
    renameSync(lock, aside);
    if (readToken(aside) !== seen) {
      try {
        linkSync(aside, lock);
      } catch {
        // a third writer holds it now; the fresh lock we moved is lost, which costs one race, not a stop
      }
    }
    unlinkSync(aside);
  } catch {
    // gone or replaced between the calls: try again
  }
}

function current(dir: string): StopFile {
  const f = readStop(dir);
  return f === null || 'error' in f ? { sessions: {} } : f;
}

/** Stops one session, or every session with `null`. */
export function stopSessions(dir: string, session: string | null, now: Date = new Date()): StopFile {
  return locked(dir, () => {
    const f = current(dir);
    const next: StopFile = session === null ? { ...f, all: now.toISOString() } : { ...f, sessions: { ...f.sessions, [safeSessionId(session)]: now.toISOString() } };
    writeStop(dir, next);
    return next;
  });
}

/** Stops a run (0.37.0): every session started under its `OPENMORALS_RUN` id, in every process. */
export function stopRun(dir: string, run: string, now: Date = new Date()): StopFile {
  return locked(dir, () => {
    const f = current(dir);
    const next: StopFile = { ...f, runs: { ...f.runs, [run]: now.toISOString() } };
    writeStop(dir, next);
    return next;
  });
}

/** Clears the stop of a run. Person-only, as every clear. */
export function clearRunStop(dir: string, run: string): StopFile {
  return locked(dir, () => {
    const f = current(dir);
    const runs = { ...f.runs };
    delete runs[run];
    const { runs: _drop, ...rest } = f;
    const next: StopFile = Object.keys(runs).length > 0 ? { ...rest, runs } : rest;
    writeStop(dir, next);
    return next;
  });
}

/** Clears the stop of one session, or every stop with `null`. Person-only: the self-protect guard refuses it to an agent. */
export function clearStop(dir: string, session: string | null): StopFile {
  return locked(dir, () => {
    if (session === null) {
      writeStop(dir, { sessions: {} });
      return { sessions: {} };
    }
    const f = current(dir);
    const sessions = { ...f.sessions };
    delete sessions[safeSessionId(session)];
    const next: StopFile = { ...f, sessions };
    writeStop(dir, next);
    return next;
  });
}

export const STOPPED_RULE = 'budget.stopped';
/** `openmorals stop` records its own acts in the audit log (0.39.0) under this session, with these rules. */
export const STOP_SESSION = 'stop';
export const STOP_SET_RULE = 'stop.set';
export const STOP_CLEAR_RULE = 'stop.clear';

/** The refusal for a call of a stopped session, or of a session of a stopped run, or null. */
export function stopVerdict(dir: string, session: string | null, run: string | null = null): Verdict | null {
  const f = readStop(dir);
  if (f === null) return null;
  if ('error' in f) return { decision: 'deny', rule: STOPPED_RULE, reason: `${f.error}, so every session is held as stopped; the person can run openmorals stop --clear` };
  const byRun = run !== null ? f.runs?.[run] : undefined;
  if (byRun !== undefined) return { decision: 'deny', rule: STOPPED_RULE, reason: `the person stopped this run with openmorals stop --run${byRun !== '' ? ` (${byRun})` : ''}; finish now without calling more tools. Every agent of the run, in every process, is stopped; nothing already done is undone, and only the person can clear the stop` };
  const id = safeSessionId(session ?? 'unknown');
  const when = f.sessions[id] ?? f.all;
  if (when === undefined) return null;
  return { decision: 'deny', rule: STOPPED_RULE, reason: `the person stopped ${f.sessions[id] !== undefined ? 'this session' : 'every session'} with openmorals stop${when !== '' ? ` (${when})` : ''}; finish now without calling more tools. Nothing already done is undone, and only the person can clear the stop` };
}
