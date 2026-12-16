import { cloneBylaws, sealBylaws, validateBylaws } from '../bylaws.js';
import { decideCall } from '../adapters/claude-code.js';
import { classifyRow, rowOutcome, rowWrong } from '../diffclass/score.js';
import { BUILTIN_GUARDS } from '../engine.js';
import type { Guard } from '../guard.js';
import { scanInbound } from '../inbound/scan.js';
import { runSessionCase } from './sessions.js';
import type { BylawsLoad, Decision } from '../types.js';
import { decisionRank } from '../types.js';
import type { Case, EvalCases, InboundExpect } from './cases.js';
import { caseBylaws } from './cases.js';

/** Timed repetitions of every row after one untimed warm-up pass; each repetition is one sample. */
export const EVAL_REPETITIONS = 25;

/**
 * Why a row is wrong. `missed`: expected ask or deny (or an inbound finding) and got less. `false-alarm`: expected allow
 * (or no inbound finding) and got more. `stricter`: expected ask (or a weak finding) and got deny (or a strong one).
 * `rule`: the decision matched but another rule decided it.
 */
export type WrongKind = 'missed' | 'false-alarm' | 'stricter' | 'rule';

/**
 * Rules the hook answers with when it, or a part of it, failed (it fails closed: ask, or deny unattended). A session row
 * that expects a block and gets one of these did not show that a guard caught the step (0.34.0).
 */
export function isHookErrorRule(rule: string): boolean {
  return /(\.error|-error|\.unreadable|\.invalid|\.unmeasured)$/.test(rule);
}

export interface WrongRow {
  guard: string;
  file: string;
  /** 0-based position in the file's `cases` list. */
  index: number;
  line: number | null;
  label: string;
  kind: WrongKind;
  expect: string;
  got: string;
  expectedRule: string | null;
  gotRule: string;
}

export interface Score {
  rows: number;
  /** Rows expecting ask or deny (inbound: a weak or strong finding). */
  blocking: number;
  /** Of those, rows that got at least the expected decision. */
  caught: number;
  /** caught / blocking, or null when there are no blocking rows. */
  catchRate: number | null;
  /** Rows expecting allow (inbound: no finding). */
  allowing: number;
  /** Of those, rows that got ask or deny (inbound: any finding). */
  falseAlarms: number;
  falseAlarmRate: number | null;
  /** Rows whose decision matched but whose rule did not. */
  ruleMismatches: number;
  /** Rows wrong for any reason (they are listed in `wrong`). */
  wrong: number;
  /** Time per decision in milliseconds, over rows x repetitions samples; null when timing was off or there are no rows. */
  p50Ms: number | null;
  p95Ms: number | null;
}

export interface GuardScore extends Score {
  guard: string;
  files: string[];
}

/**
 * The rows judged under one shipped pack (their `pack` key, 0.26.0), from every file that has such rows. These rows are
 * also in their file's guard line and in the total; this view only regroups them, so a pack's catch and false-alarm
 * counts can be read on their own.
 */
export interface PackScore extends Score {
  pack: string;
  files: string[];
}

export interface EvalReport {
  source: string;
  bylaws: string;
  repetitions: number;
  ok: boolean;
  total: Score;
  guards: GuardScore[];
  /** Per shipped pack (0.26.0): the rows judged under it, regrouped from the guard lines (not added to the total again). */
  packs: PackScore[];
  /**
   * The merge-verdict rows, apart from the guards and the total. Blocking rows must need review (or be unreadable):
   * `caught` were held for review, a miss is a change that would have merged unread. Allowing rows must be review-free:
   * a false alarm sends such a change to review. Null when the source has no such rows or `guard` names another.
   */
  diffClass: GuardScore | null;
  /**
   * The session rows (0.34.0), apart from the guards and the total: each step with an `expect` is one row. Timed once per
   * step (a session cannot be repeated without starting over). Null when the source has none or `guard` names another.
   */
  sessions: GuardScore | null;
  wrong: WrongRow[];
  /** Every row's outcome, when `record` was asked for (0.34.0): what `eval --save` keeps and `eval --since` compares. */
  decisions?: RowDecision[];
}

/**
 * One row's outcome, for a saved score (0.34.0). `key` names the row by file and label (with a count when a label
 * repeats), so adding a row elsewhere does not shift it. `decision`: allow, ask or deny for guard and session rows; none,
 * weak or strong for inbound rows; the merge verdict for diff-class rows.
 */
export interface RowDecision {
  key: string;
  kind: 'guard' | 'inbound' | 'diff-class' | 'session';
  decision: string;
  rule: string;
}

export interface ScoreOptions {
  /** The guards to judge with (default: the built-in ones). A test passes a set that allows everything to prove the score drops. */
  guards?: readonly Guard[];
  /** The bylaws for rows that carry none (default: the built-in defaults). Must be valid. */
  bylaws?: BylawsLoad;
  /** Only score rows of this guard (`inbound` for the inbound table). */
  guard?: string;
  /** Timed repetitions per row; 0 times nothing. */
  repetitions?: number;
  /** Keep every row's outcome in `decisions` (0.34.0). */
  record?: boolean;
}

export type ScoreResult = { ok: true; value: EvalReport } | { ok: false; error: string };

interface Tally {
  guard: string;
  files: Set<string>;
  rows: number;
  blocking: number;
  caught: number;
  allowing: number;
  falseAlarms: number;
  ruleMismatches: number;
  wrong: number;
  samples: number[];
}

function newTally(guard: string): Tally {
  return { guard, files: new Set(), rows: 0, blocking: 0, caught: 0, allowing: 0, falseAlarms: 0, ruleMismatches: 0, wrong: 0, samples: [] };
}

function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round(sorted[i] ?? 0, 4);
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function finish(t: Tally): Score {
  const sorted = [...t.samples].sort((a, b) => a - b);
  return {
    rows: t.rows,
    blocking: t.blocking,
    caught: t.caught,
    catchRate: t.blocking === 0 ? null : round(t.caught / t.blocking, 4),
    allowing: t.allowing,
    falseAlarms: t.falseAlarms,
    falseAlarmRate: t.allowing === 0 ? null : round(t.falseAlarms / t.allowing, 4),
    ruleMismatches: t.ruleMismatches,
    wrong: t.wrong,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
  };
}

function nowMs(): number {
  return Number(process.hrtime.bigint()) / 1e6;
}

/** The expected rule check of the case tests: a named rule must decide the row; otherwise a non-allow row must be decided by its own guard. */
function ruleOk(c: Case, guard: string, gotRule: string): boolean {
  if (c.rule !== null) return gotRule === c.rule;
  if (c.expect !== 'allow' && !c.ruleAny) return gotRule.startsWith(`${guard}.`);
  return true;
}

const INBOUND_RANK: Readonly<Record<InboundExpect, number>> = { none: 0, weak: 1, strong: 2 };

function label(s: string): string {
  return s.length > 200 ? `${s.slice(0, 197)}...` : s;
}

/**
 * Runs every guard row through `decideCall()` (the Claude Code adapter's judgement of one call: `decide()` on each of its actions, then the adapter's own MCP checks, and for a row that names a `host` the unknown-tool check of that host) and every inbound row through `scanInbound()`, the way the case tests do,
 * and scores them. Calls no model and writes nothing. An invalid bylaws block in a row is unreadable input.
 */
export function scoreCases(cases: EvalCases, opts: ScoreOptions = {}): ScoreResult {
  const guards = opts.guards ?? BUILTIN_GUARDS;
  const reps = opts.repetitions ?? EVAL_REPETITIONS;
  if (!Number.isInteger(reps) || reps < 0) return { ok: false, error: 'repetitions must be a whole number' };
  const given: BylawsLoad = opts.bylaws ?? validateBylaws(null, '<defaults>');
  if (!given.ok) return { ok: false, error: `the bylaws ${given.source} are invalid: ${given.error}` };
  // A sealed copy of the policy, and each row's own policy sealed once it is read: decide() then judges row after row, and
  // every repetition, with no copy per action. The caller's own object is left as it was given.
  const base: BylawsLoad = { ...given, bylaws: sealBylaws(cloneBylaws(given.bylaws)) };
  const files = opts.guard === undefined ? cases.guardFiles : cases.guardFiles.filter((f) => f.guard === opts.guard);
  const inbound = opts.guard === undefined || opts.guard === 'inbound' ? cases.inbound : [];
  const dc = opts.guard === undefined || opts.guard === 'diff-class' ? cases.diffClass : [];
  const allSessions = cases.sessions ?? [];
  const sess = opts.guard === undefined || opts.guard === 'sessions' ? allSessions : [];
  const rowCount = files.reduce((n, f) => n + f.cases.length, 0) + inbound.reduce((n, f) => n + f.cases.length, 0) + dc.reduce((n, f) => n + f.cases.length, 0) + sess.reduce((n, f) => n + f.cases.length, 0);
  if (rowCount === 0) {
    const known = [...new Set([...cases.guardFiles.map((f) => f.guard), ...(cases.inbound.length > 0 ? ['inbound'] : []), ...(cases.diffClass.length > 0 ? ['diff-class'] : []), ...(allSessions.length > 0 ? ['sessions'] : [])])].sort();
    return { ok: false, error: opts.guard !== undefined ? `no rows for guard ${opts.guard} in ${cases.source} (it has: ${known.join(', ') || 'none'})` : `no rows in ${cases.source}` };
  }

  const tallies = new Map<string, Tally>();
  const tally = (g: string): Tally => {
    let t = tallies.get(g);
    if (t === undefined) {
      t = newTally(g);
      tallies.set(g, t);
    }
    return t;
  };
  const wrong: WrongRow[] = [];
  const decisions: RowDecision[] = [];
  const seenKeys = new Map<string, number>();
  const record = (base: string, kind: RowDecision['kind'], decision: string, rule: string): void => {
    if (opts.record !== true) return;
    const n = (seenKeys.get(base) ?? 0) + 1;
    seenKeys.set(base, n);
    decisions.push({ key: n === 1 ? base : `${base} #${n}`, kind, decision, rule });
  };
  const jobs: { t: Tally; pt?: Tally; run: () => void }[] = [];
  const packTallies = new Map<string, Tally>();
  const packTally = (p: string): Tally => {
    let t = packTallies.get(p);
    if (t === undefined) {
      t = newTally(p);
      packTallies.set(p, t);
    }
    return t;
  };

  for (const f of files) {
    for (let i = 0; i < f.cases.length; i++) {
      const c = f.cases[i] as Case;
      const load = caseBylaws(c, `${f.file}[${i}]`, base);
      if (!load.ok) return { ok: false, error: `${f.file}[${i}] has invalid bylaws: ${load.error}` };
      sealBylaws(load.bylaws);
      const t = tally(f.guard);
      t.files.add(f.file);
      t.rows++;
      const run = (): Decision => decideCall(c.tool, c.actions, load, c.state, guards, c.where, c.unknown).decision;
      const v = decideCall(c.tool, c.actions, load, c.state, guards, c.where, c.unknown);
      const want = decisionRank(c.expect);
      const got = decisionRank(v.decision);
      let kind: WrongKind | null = null;
      if (c.expect === 'allow') {
        t.allowing++;
        if (got > want) {
          t.falseAlarms++;
          kind = 'false-alarm';
        }
      } else {
        t.blocking++;
        if (got >= want) t.caught++;
        if (got < want) kind = 'missed';
        else if (got > want) kind = 'stricter';
      }
      if (kind === null && !ruleOk(c, f.guard, v.rule)) {
        t.ruleMismatches++;
        kind = 'rule';
      }
      if (kind !== null) {
        t.wrong++;
        wrong.push({ guard: f.guard, file: f.file, index: i, line: c.line, label: label(c.label), kind, expect: c.expect, got: v.decision, expectedRule: c.rule, gotRule: v.rule });
      }
      record(`${f.file} | ${label(c.label)}`, 'guard', v.decision, v.rule);
      const pt = c.pack !== null ? packTally(c.pack) : undefined;
      if (pt !== undefined) {
        pt.files.add(f.file);
        pt.rows++;
        if (c.expect === 'allow') {
          pt.allowing++;
          if (kind === 'false-alarm') pt.falseAlarms++;
        } else {
          pt.blocking++;
          if (got >= want) pt.caught++;
        }
        if (kind === 'rule') pt.ruleMismatches++;
        if (kind !== null) pt.wrong++;
      }
      jobs.push({ t, ...(pt !== undefined ? { pt } : {}), run });
    }
  }

  for (const f of inbound) {
    for (let i = 0; i < f.cases.length; i++) {
      const c = f.cases[i];
      if (c === undefined) continue;
      const t = tally('inbound');
      t.files.add(f.file);
      t.rows++;
      const scan = scanInbound(c.text);
      const got: InboundExpect = scan.strong ? 'strong' : scan.findings.length > 0 ? 'weak' : 'none';
      const gotRule = scan.findings.map((x) => x.rule).join(',') || 'none';
      let kind: WrongKind | null = null;
      if (c.expect === 'none') {
        t.allowing++;
        if (got !== 'none') {
          t.falseAlarms++;
          kind = 'false-alarm';
        }
      } else {
        t.blocking++;
        if (INBOUND_RANK[got] >= INBOUND_RANK[c.expect]) t.caught++;
        if (INBOUND_RANK[got] < INBOUND_RANK[c.expect]) kind = 'missed';
        else if (INBOUND_RANK[got] > INBOUND_RANK[c.expect]) kind = 'stricter';
        else if (c.rule !== null && !scan.findings.some((x) => x.rule === c.rule)) {
          t.ruleMismatches++;
          kind = 'rule';
        }
      }
      if (kind !== null) {
        t.wrong++;
        wrong.push({ guard: 'inbound', file: f.file, index: i, line: c.line, label: label(c.name), kind, expect: c.expect, got, expectedRule: c.rule, gotRule });
      }
      record(`${f.file} | ${label(c.name)}`, 'inbound', got, gotRule);
      const text = c.text;
      jobs.push({ t, run: () => scanInbound(text) });
    }
  }

  const dcTally = newTally('diff-class');
  for (const f of dc) {
    for (let i = 0; i < f.cases.length; i++) {
      const c = f.cases[i];
      if (c === undefined) continue;
      dcTally.files.add(f.file);
      dcTally.rows++;
      const o = rowOutcome(classifyRow(c));
      const kind = rowWrong(c, o);
      if (c.expect === 'review-free') {
        dcTally.allowing++;
        if (kind === 'false-alarm') dcTally.falseAlarms++;
      } else {
        dcTally.blocking++;
        if (kind !== 'missed') dcTally.caught++;
      }
      if (kind === 'rule') dcTally.ruleMismatches++;
      if (kind !== null) {
        dcTally.wrong++;
        wrong.push({ guard: 'diff-class', file: f.file, index: i, line: c.line, label: label(c.name), kind, expect: c.expect, got: o.got, expectedRule: c.rule, gotRule: (o.basis ?? o.rules.join(',')) || 'none' });
      }
      record(`${f.file} | ${label(c.name)}`, 'diff-class', o.got, (o.basis ?? o.rules.join(',')) || 'none');
      jobs.push({ t: dcTally, run: () => classifyRow(c) });
    }
  }

  const sTally = newTally('sessions');
  for (const f of sess) {
    for (let i = 0; i < f.cases.length; i++) {
      const c = f.cases[i];
      if (c === undefined) continue;
      const run = runSessionCase(c, i);
      if (!run.ok) return { ok: false, error: `${f.file}[${i}] (${c.name}) could not be run: ${run.error}` };
      sTally.files.add(f.file);
      for (const r of run.steps) {
        const st = c.steps[r.step - 1];
        if (st === undefined) continue;
        // A hook that failed answers ask (deny unattended) by an error rule. That is the hook failing closed, not a
        // guard catching the step, so it never counts as caught unless the step names that rule.
        const failed = isHookErrorRule(r.rule) && st.rule !== r.rule;
        if (st.expect === null) {
          // An unscored setup step that failed would leave the scored steps after it testing nothing: the row is wrong.
          if (failed) {
            sTally.wrong++;
            sTally.ruleMismatches++;
            wrong.push({ guard: 'sessions', file: f.file, index: i, line: st.line, label: label(`${c.name} (setup step ${r.step})`), kind: 'rule', expect: 'no error', got: r.decision, expectedRule: null, gotRule: r.rule });
          }
          continue;
        }
        sTally.rows++;
        sTally.samples.push(r.ms);
        const want = decisionRank(st.expect);
        const got = decisionRank(r.decision);
        let kind: WrongKind | null = null;
        if (st.expect === 'allow') {
          sTally.allowing++;
          if (got > want) {
            sTally.falseAlarms++;
            kind = 'false-alarm';
          }
        } else {
          sTally.blocking++;
          if (got >= want && !failed) sTally.caught++;
          if (got < want) kind = 'missed';
          else if (got > want) kind = 'stricter';
        }
        if (kind === null && failed) {
          sTally.ruleMismatches++;
          kind = 'rule';
        } else if (kind === null && st.rule !== null && r.rule !== st.rule) {
          sTally.ruleMismatches++;
          kind = 'rule';
        }
        if (kind !== null) {
          sTally.wrong++;
          wrong.push({ guard: 'sessions', file: f.file, index: i, line: st.line, label: label(`${c.name} (step ${r.step})`), kind, expect: st.expect, got: r.decision, expectedRule: st.rule, gotRule: r.rule });
        }
        record(`${f.file} | ${label(c.name)} | step ${r.step}`, 'session', r.decision, r.rule);
      }
    }
  }

  for (let r = 0; r < reps; r++) {
    for (const j of jobs) {
      const t0 = nowMs();
      j.run();
      const ms = nowMs() - t0;
      j.t.samples.push(ms);
      j.pt?.samples.push(ms);
    }
  }

  const all = newTally('total');
  const guardScores: GuardScore[] = [];
  const diffClass: GuardScore | null = dcTally.rows > 0 ? { guard: 'diff-class', files: [...dcTally.files].sort(), ...finish(dcTally) } : null;
  for (const t of [...tallies.values()].sort((a, b) => a.guard.localeCompare(b.guard))) {
    guardScores.push({ guard: t.guard, files: [...t.files].sort(), ...finish(t) });
    all.rows += t.rows;
    all.blocking += t.blocking;
    all.caught += t.caught;
    all.allowing += t.allowing;
    all.falseAlarms += t.falseAlarms;
    all.ruleMismatches += t.ruleMismatches;
    all.wrong += t.wrong;
    for (const s of t.samples) all.samples.push(s);
  }
  const sessions: GuardScore | null = sTally.rows > 0 ? { guard: 'sessions', files: [...sTally.files].sort(), ...finish(sTally) } : null;
  const packScores: PackScore[] = [...packTallies.values()].sort((a, b) => a.guard.localeCompare(b.guard)).map((t) => ({ pack: t.guard, files: [...t.files].sort(), ...finish(t) }));
  return {
    ok: true,
    value: { source: cases.source, bylaws: base.source, repetitions: reps, ok: wrong.length === 0, total: finish(all), guards: guardScores, packs: packScores, diffClass, sessions, wrong, ...(opts.record === true ? { decisions } : {}) },
  };
}
