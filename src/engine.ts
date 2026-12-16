import { cloneBylaws, compileRuleRegex, effectiveBylaws, isSealedBylaws, looseningNote, sealBylaws } from './bylaws.js';
import type { Finding, Guard, GuardContext, Where } from './guard.js';
import { makeWhere, normalizePath } from './guard.js';
import { budgetGuard } from './guards/budget.js';
import { destructiveGuard } from './guards/destructive.js';
import { deleteGuard } from './guards/delete.js';
import { replaceGuard } from './guards/replace.js';
import { packagesGuard } from './guards/packages.js';
import { learnGuard } from './guards/learn.js';
import { readsGuard } from './guards/reads.js';
import { mcpAddGuard } from './guards/mcp-add.js';
import { documentGuard } from './guards/document.js';
import { onlineDeleteGuard } from './guards/online-delete.js';
import { secretsGuard } from './guards/secrets.js';
import { selfProtectGuard } from './guards/self-protect.js';
import { outboundGuard } from './outbound/guard.js';
import { holdGuard } from './order/hold.js';
import { contentText } from './inbound/outbound.js';
import type { DetectorName } from './rules/detectors.js';
import { MAX_DETECTOR_HITS, detectCount, isDetectorName, maskDetected } from './rules/detectors.js';
import type { StepMeter } from './rules/pattern.js';
import { MAX_CONTENT_STEPS, contentPattern } from './rules/pattern.js';
import { actionReachesNetwork } from './taint/taint.js';
import type { ParsedCommand } from './shell.js';
import { fromInterpreterText, parseCommand } from './shell.js';
import type { Action, ActionText, Bylaws, BylawsLoad, Rule, SessionState, Verdict } from './types.js';
import { decisionRank, isAdapterHost } from './types.js';
import { tripRules } from './tokens/trip.js';
import { nestedAgentFinding } from './hosts/nested-agent.js';

export const BUILTIN_GUARDS: readonly Guard[] = Object.freeze([destructiveGuard, onlineDeleteGuard, secretsGuard, selfProtectGuard, budgetGuard, documentGuard, outboundGuard, deleteGuard, replaceGuard, packagesGuard, learnGuard, readsGuard, mcpAddGuard, holdGuard]);

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A word as a person would write it for a POSIX shell: bare when plain, else in single quotes, or in double quotes when it holds a single quote and nothing a double quote would change. */
function shellWord(w: string): string {
  if (w === '{}') return w;
  // `~`, `*`, `?` and `$NAME` stay bare: the parser left them unexpanded, and a person writes them bare.
  if (/^[A-Za-z0-9_@%+=:,./~*?-]+$/.test(w) || /^[A-Za-z0-9_@%+=:,./~*?-]*\$[A-Za-z_][A-Za-z0-9_]*[A-Za-z0-9_@%+=:,./~*?-]*$/.test(w)) return w;
  if (!w.includes("'")) return `'${w}'`;
  if (!/["$`\\!]/.test(w)) return `"${w}"`;
  return `'${w.replace(/'/g, "'\\''")}'`;
}

const SHELL_LINES = new WeakMap<ParsedCommand, string[]>();

/**
 * A here-document (`<<EOF`, `<<-'END'`, not a `<<<` here-string). The parser does not read one: its body comes out as
 * commands, so a line of a commit message (`If stripe charges create fails`) would read as a command. A command that
 * holds one gets no shell-read lines; its rules see the text as typed, as before 0.47.0.
 */
const HERE_DOC = /(?<!<)<<-?[ \t]*(?:\\|['"])?[A-Za-z_][\w-]*/;

/** Wrappers that only run the command after them: a rule that names one (`^sudo\s`) also gets a line with them kept. */
const PREFIX_WRAPPERS = new Set(['sudo', 'doas', 'nice', 'nohup', 'command', 'exec', 'env', 'time', 'stdbuf', 'ionice']);

/**
 * The command as the shell reads it (0.47.0): one line per simple command the parser found, wrappers (`sudo`, `env`,
 * `sh -c`, `ssh` and the rest) taken off, quotes and backslashes read, line continuations joined, the command by its
 * base name, each argument re-quoted only where it needs it, then any input redirect (`< file`). Three more lines where
 * they apply: a command that reads a pipe gets the command of the stage before it, ` | `, then itself, so a rule on
 * piped input still sees the pipe; a command behind only plain prefix wrappers (`sudo`, `nice`, `env` ...) gets a line
 * with their names kept, so a rule that names the wrapper still sees it. Output redirects are left out: the parser keeps
 * no file descriptor (`2>/dev/null` would read as `> /dev/null`), and a rule on one still sees the text as typed and,
 * through `path:`, the target. A command the parser found only inside a string of another language (`python -c
 * "...'rm x'..."`) gets no line: it is a guess, and a quoted word would read as a command. A rule's `command:` is tested
 * against these lines as well as against the text as typed, so `'rm' x`, `r\m x`, `/usr/bin/rm x`, `sudo rm x` and
 * `bash -c 'rm x'` reach a rule written for `rm x`. A rule can only add an ask or a deny, so this can only add a check.
 */
export function shellLines(parsed: ParsedCommand | null): string[] {
  if (parsed === null) return [];
  let lines = SHELL_LINES.get(parsed);
  if (lines === undefined) {
    const plain = parsed.commands.map((c) => (c.name === '' || fromInterpreterText(c) ? '' : [c.name, ...c.args].map(shellWord).concat(c.redirects.filter((r) => r.op === '<').map((r) => `< ${shellWord(r.target)}`)).join(' ')));
    lines = [];
    for (let i = 0; i < plain.length; i++) {
      const line = plain[i] ?? '';
      if (line === '') continue;
      const c = parsed.commands[i];
      lines.push(line);
      if (c === undefined) continue;
      if (c.via.length > 0 && c.via.every((v) => PREFIX_WRAPPERS.has(v))) lines.push(`${c.via.join(' ')} ${line}`);
      const before = c.pipeIn && c.pipeFrom !== undefined && c.pipeFrom >= 0 ? (plain[c.pipeFrom] ?? '') : '';
      if (before !== '') lines.push(`${before} | ${line}`);
    }
    SHELL_LINES.set(parsed, lines);
  }
  return lines;
}

function actionPaths(action: Action, parsed: ParsedCommand | null): string[] {
  if (action.kind === 'read' || action.kind === 'write') return [action.path, normalizePath(action.path)];
  if (action.kind === 'fetch') return [action.url];
  if (parsed !== null) return parsed.commands.flatMap((c) => [...c.args, ...c.redirects.map((r) => r.target)]);
  return [];
}

/** The texts a content rule reads (0.15.0): a write's content, an `other` action's arguments and message. */
export function actionTexts(action: Action): ActionText[] {
  if (action.kind === 'write') return action.content !== undefined ? [action.content] : [];
  if (action.kind === 'other') return [action.args, action.message].filter((t): t is ActionText => t !== undefined);
  return [];
}

/**
 * The texts a detector reads (0.16.0): a write's content; a command line; a URL; an `other` action's input before
 * redaction (`raw`), or its redacted arguments and message when no raw text was carried. Nothing is read for a read.
 */
export function detectorTexts(action: Action): ActionText[] {
  switch (action.kind) {
    case 'write':
      return action.content !== undefined ? [action.content] : [];
    case 'exec':
      return action.command !== '' ? [contentText(action.command)] : [];
    case 'fetch':
      return action.url !== '' ? [contentText(action.url)] : [];
    case 'other':
      if (action.raw !== undefined) return [action.raw];
      return [action.args, action.message].filter((t): t is ActionText => t !== undefined);
    default:
      return [];
  }
}

/** Most content-pattern steps one judgement may take across all its rules (0.16.0); past it the rest are `steps`. */
export const MAX_CALL_CONTENT_STEPS = 4 * MAX_CONTENT_STEPS;

/**
 * Shared by the rules of one judgement: the content-pattern steps taken so far (bounded by MAX_CALL_CONTENT_STEPS) and
 * each detector's count per text, so many rules naming one detector scan a text once.
 */
export interface RuleMeter extends StepMeter {
  found: Map<ActionText, Map<DetectorName, number>>;
}

export function newRuleMeter(): RuleMeter {
  return { steps: 0, found: new Map() };
}

/**
 * How a rule applies to an action: `match` when every field it gives matches; null when it does not apply. When every
 * other field matches but the content pattern or the detectors did not find anything in the text that was kept, the
 * answer cannot be told if the text was cut at the cap (`cut`) or a search ran out of steps (`steps`). The engine fails
 * closed on both: a deny rule takes it as matched, an ask rule asks.
 */
export type RuleOutcome = 'match' | 'cut' | 'steps';

/** What a detector found for a rule: its name and how many, never the text. */
export interface DetectorHit {
  detector: DetectorName;
  count: number;
}

export interface RuleCheck {
  outcome: RuleOutcome | null;
  /** The detectors that found something (in the rule's order), with their counts. */
  hits: DetectorHit[];
}

function detectorNames(d: string | readonly string[]): DetectorName[] {
  const list = typeof d === 'string' ? [d] : d;
  return list.map((x) => {
    if (!isDetectorName(x)) throw new Error(`unknown detector ${JSON.stringify(x)}`);
    return x;
  });
}

function countIn(meter: RuleMeter, t: ActionText, name: DetectorName): number {
  let per = meter.found.get(t);
  if (per === undefined) {
    per = new Map();
    meter.found.set(t, per);
  }
  let n = per.get(name);
  if (n === undefined) {
    n = detectCount(name, t.text);
    per.set(name, n);
  }
  return n;
}

function joinOutcomes(a: RuleOutcome, b: RuleOutcome): RuleOutcome {
  if (a === 'match') return b;
  if (b === 'match') return a;
  return a === 'cut' || b === 'cut' ? 'cut' : 'steps';
}

export function ruleCheck(rule: Rule, action: Action, parsed: ParsedCommand | null, meter: RuleMeter = newRuleMeter()): RuleCheck {
  const m = rule.match;
  const none: RuleCheck = { outcome: null, hits: [] };
  if (m.tool !== undefined && !compileRuleRegex(m.tool).test(action.tool)) return none;
  if (m.command !== undefined) {
    if (action.kind !== 'exec') return none;
    const re = compileRuleRegex(m.command);
    const lines = HERE_DOC.test(action.command) ? [] : shellLines(parsed);
    if (!re.test(action.command) && !lines.some((l) => l !== action.command && re.test(l))) return none;
  }
  if (m.path !== undefined) {
    const re = compileRuleRegex(m.path);
    if (!actionPaths(action, parsed).some((p) => re.test(p))) return none;
  }
  if (m.network === true && !actionReachesNetwork(action, action.kind === 'exec' ? parsed : null)) return none;
  let outcome: RuleOutcome = 'match';
  if (m.content !== undefined) {
    const c = contentOutcome(m.content, action, meter);
    if (c === null) return none;
    outcome = joinOutcomes(outcome, c);
  }
  const hits: DetectorHit[] = [];
  if (m.detector !== undefined) {
    const names = detectorNames(m.detector);
    const texts = detectorTexts(action);
    if (texts.length === 0) return none;
    for (const name of names) {
      let count = 0;
      for (const t of texts) count += countIn(meter, t, name);
      if (count > 0) hits.push({ detector: name, count });
    }
    if (hits.length === 0) {
      if (!texts.some((t) => t.cut)) return none;
      outcome = joinOutcomes(outcome, 'cut');
    }
  }
  return { outcome, hits };
}

function contentOutcome(source: string, action: Action, meter: RuleMeter): RuleOutcome | null {
  const texts = actionTexts(action);
  if (texts.length === 0) return null;
  const pattern = contentPattern(source);
  let cut = false;
  let steps = false;
  for (const t of texts) {
    const left = MAX_CALL_CONTENT_STEPS - meter.steps;
    if (left <= 0) {
      steps = true;
      continue;
    }
    const found = pattern.search(t.text, Math.min(MAX_CONTENT_STEPS, left), meter);
    if (found === true) return 'match';
    if (t.cut) cut = true;
    if (found === null) steps = true;
  }
  return cut ? 'cut' : steps ? 'steps' : null;
}

export function ruleOutcome(rule: Rule, action: Action, parsed: ParsedCommand | null, meter?: RuleMeter): RuleOutcome | null {
  return ruleCheck(rule, action, parsed, meter).outcome;
}

/** True when the rule fires on the action: it matches, or its content could not be checked (cut or out of steps). */
export function ruleMatches(rule: Rule, action: Action, parsed: ParsedCommand | null): boolean {
  return ruleOutcome(rule, action, parsed) !== null;
}

/** The reason a content rule fired without a match: what could not be checked, and what openmorals did about it. */
export function unknownNote(rule: Rule, hit: 'cut' | 'steps'): string {
  const what = hit === 'cut' ? 'the content was over the 262,144-byte cap and was cut' : 'the content pattern needed more steps than allowed to search this content';
  return rule.decision === 'deny' ? `${what}, so openmorals takes the rule as matched` : `${what}, so openmorals could not check it and asks`;
}

/** The reason's note for what detectors found: names and counts, never the text (0.16.0). Empty when none. */
export function hitNote(hits: readonly DetectorHit[]): string {
  if (hits.length === 0) return '';
  return ` (found by ${hits.map((h) => `${h.detector}: ${h.count >= MAX_DETECTOR_HITS ? `${MAX_DETECTOR_HITS} or more` : String(h.count)}`).join(', ')})`;
}

/**
 * Whether a rule is judged on a call at all, before any of its `match` fields are read: the one scope filter. A rule
 * with no `hosts` is in scope everywhere; a rule with `hosts` is in scope on a call that one of those hosts' adapters
 * received, and on every call whose host is not known (absent, or not an adapter's name): the stricter reading. Only a
 * rule's own `hosts` narrows it; nothing in the call can.
 */
export function ruleInScope(rule: Rule, host: string | undefined): boolean {
  if (rule.hosts === undefined) return true;
  if (!isAdapterHost(host)) return true;
  return rule.hosts.includes(host);
}

/** The reason's note for a scoped rule judged on a call whose host is not known; empty otherwise. */
function scopeNote(rule: Rule, host: string | undefined): string {
  if (rule.hosts === undefined || isAdapterHost(host)) return '';
  return ` (this rule is for ${rule.hosts.join(', ')}; the host of this call is not known, so it applies)`;
}

function toLoad(b: Bylaws | BylawsLoad): BylawsLoad {
  return 'ok' in b ? b : { ok: true, bylaws: b, source: '<memory>' };
}

/** The one-line text of an action for the audit log; with `mask`, the named detectors' hits are masked (0.16.0). */
export function describeAction(action: Action, mask: readonly DetectorName[] = []): string {
  const a = maskAction(action, mask);
  switch (a.kind) {
    case 'exec':
      return a.command;
    case 'read':
    case 'write':
      return `${a.tool} ${a.path}`;
    case 'fetch':
      return `${a.tool} ${a.url}`;
    default:
      return a.tool;
  }
}

/**
 * The action with the hits of the named detectors masked in its command, path or URL (0.16.0): what openmorals keeps
 * (audit, session history) or sends (the reviewer) when the bylaws name detectors. The same action when `mask` is empty.
 */
export function maskAction(action: Action, mask: readonly DetectorName[]): Action {
  if (mask.length === 0) return action;
  switch (action.kind) {
    case 'exec':
      return { ...action, command: maskDetected(action.command, mask) };
    case 'read':
    case 'write':
      return { ...action, path: maskDetected(action.path, mask) };
    case 'fetch':
      return { ...action, url: maskDetected(action.url, mask) };
    default:
      return action;
  }
}

/**
 * `where` says which config directory is the real one and which folder relative paths start from; anything
 * left out comes from the process (`configDir()`, `process.cwd()`).
 */
export function decide(action: Action, bylawsIn: Bylaws | BylawsLoad, state: SessionState, guards: readonly Guard[] = BUILTIN_GUARDS, where: Partial<Where> = {}): Verdict {
  try {
    const load = toLoad(bylawsIn);
    // A sealed policy (one `openmorals eval` judges row after row) is used as it is; any other is copied and sealed for
    // this decision alone, so the caller's own object is never frozen or remembered. Either way a guard cannot write it.
    const given = effectiveBylaws(load);
    const bylaws = isSealedBylaws(given) ? given : sealBylaws(cloneBylaws(given));
    const findings: Finding[] = [];
    let parsed: ParsedCommand | null = null;
    if (action.kind === 'exec') {
      try {
        parsed = parseCommand(action.command, action.shell);
        for (const why of parsed.opaque) findings.push({ decision: 'ask', rule: 'parser.opaque', reason: `${why}, so openmorals cannot see what it will do` });
      } catch (err: unknown) {
        findings.push({ decision: 'ask', rule: 'parser.error', reason: `could not parse the command: ${errText(err)}` });
      }
    }
    const ctx: GuardContext = { action, parsed, bylaws, state, where: makeWhere(where) };
    for (const g of guards) {
      try {
        for (const f of g.evaluate(ctx)) if (f.decision !== 'allow') findings.push(f);
      } catch (err: unknown) {
        // isHard may itself throw (a guard that writes defaults into the frozen bylaws): then it counts as hard.
        let hard = true;
        try { hard = g.isHard(bylaws); } catch { /* fail closed: hard */ }
        findings.push({ decision: hard ? 'deny' : 'ask', rule: `${g.id}.error`, reason: `the ${g.id} guard failed (${errText(err)}), so it fails closed` });
      }
    }
    const meter = newRuleMeter();
    const host = ctx.where?.host;
    for (const r of bylaws.rules) {
      if (!ruleInScope(r, host)) continue;
      try {
        const check = ruleCheck(r, action, parsed, meter);
        const hit = check.outcome;
        const found = `${hitNote(check.hits)}${scopeNote(r, host)}`;
        const stop = r.stop === true && r.decision === 'deny' ? { stop: true as const } : {};
        if (hit === 'match') findings.push({ decision: r.decision, rule: `rules.${r.id}`, reason: `${r.reason}${found}`, ...stop });
        else if (hit !== null) findings.push({ decision: r.decision, rule: `rules.${r.id}`, reason: `${r.reason}${found} (${unknownNote(r, hit)})`, ...stop });
      } catch (err: unknown) {
        // a stop rule that fails hard still trips: it refuses because it might have matched
        findings.push({ decision: r.hard ? 'deny' : 'ask', rule: `rules.${r.id}.error`, reason: `your rule ${r.id} failed (${errText(err)}), so it fails closed`, ...(r.hard && r.stop === true && r.decision === 'deny' ? { stop: true as const } : {}) });
      }
    }
    // A rule scoped to some hosts must not be escaped by starting another agent program whose calls reach an adapter the
    // rule does not name (hosts.nested-agent). Nothing to do when no rule in force names hosts.
    try {
      const nested = nestedAgentFinding(bylaws.rules, host, parsed);
      if (nested !== null) findings.push(nested);
    } catch (err: unknown) {
      findings.push({ decision: 'ask', rule: 'hosts.nested-agent.error', reason: `the check for another agent program failed (${errText(err)}), so it fails closed` });
    }
    let best: Finding | null = null;
    for (const f of findings) if (best === null || decisionRank(f.decision) > decisionRank(best.decision)) best = f;
    const builtIn = tripRules(bylaws);
    const trips = [...new Set(findings.filter((f) => f.decision === 'deny' && (f.stop === true || (!f.rule.startsWith('rules.') && builtIn.includes(f.rule)))).map((f) => f.rule))];
    const tripped = trips.length > 0 ? { trips } : {};
    if (!load.ok) {
      const note = `the bylaws file ${load.source} is invalid (${load.error}); ${load.keptRest === true ? 'enforcing its other settings' : 'using the defaults'} and asking`;
      if (best === null) return { decision: 'ask', rule: 'bylaws.invalid', reason: note };
      return { decision: best.decision, rule: best.rule, reason: `${best.reason}; also ${note}`, ...tripped };
    }
    const note = looseningNote(load);
    const tail = note !== null ? `; ${note}` : '';
    if (best === null) return { decision: 'allow', rule: 'none', reason: `no guard objected${tail}` };
    const others = findings.filter((f) => f !== best && f.rule !== best?.rule).length;
    return { decision: best.decision, rule: best.rule, reason: `${others > 0 ? `${best.reason} (+${others} more)` : best.reason}${tail}`, ...tripped };
  } catch (err: unknown) {
    return { decision: 'ask', rule: 'engine.error', reason: `openmorals hit an internal error (${errText(err)}) and fails closed` };
  }
}
