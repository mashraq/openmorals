// `openmorals audit replay --bylaws FILE` (0.49.0): what a changed bylaws file would have decided on the calls already
// in the audit log, judged again under the file as it is now and under the new one. A report only: it reads the log and
// the bylaws files and writes nothing, and it never asks.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path';
import { hostShell, readingsOf, toolWords } from './adapters/codex/pipeline.js';
import type { AuditRecord } from './audit.js';
import { parseAuditLine } from './audit.js';
import { verifyAudit } from './audit-verify.js';
import { BYLAWS_FILENAMES, DEFAULT_BYLAWS, cloneBylaws, effectiveBylaws, findBylaws, loadBylaws, looseningNote, overFloor } from './bylaws.js';
import { BUILTIN_GUARDS, decide } from './engine.js';
import { parseOversightTime } from './oversight.js';
import { auditLogPath, configDir } from './paths.js';
import type { Action, Bylaws, BylawsLoad, Decision, ShellKind, Verdict } from './types.js';
import { EMPTY_STATE, decisionRank, isAdapterHost } from './types.js';

export interface ReplayResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export const REPLAY_USAGE = `  openmorals audit replay --bylaws FILE [--as project|user] [--from FILE]
                         [--since TIME] [--run ID] [--session ID] [--file FILE] [--json]
      Judges the tool calls already in the audit log again, under the bylaws in
      force now and under FILE, and lists every call whose decision would
      change, grouped by the rule that decides it. FILE is read as the
      project's openmorals.yaml over your user file (--as project, the
      default), or as the user file itself (--as user). --from FILE compares
      against another file in the same place instead of the one in force.
      Reads only: the log, the bylaws files and the files a rule looks at.
      Ends with what it cannot see. Exit 1 when any decision changes; 0 when
      none does and the log verifies; 2 when it cannot tell (no log, no call
      to judge, a bylaws file that does not load, or nothing changes and the
      log does not verify); 64 usage error.`;

/** What a replay cannot see, printed under every report and in `--json` as `not_seen`. */
export const REPLAY_NOT_SEEN: readonly string[] = [
  'What a write puts in a file: the log keeps the path, never the content, so a rule or guard on what is written is not judged again.',
  "The arguments of any other tool (an MCP tool, an agent message): the log keeps the tool's name only, so those calls are judged by name.",
  'Session state: every call is judged as the first of a fresh session, so budget limits and rules that count earlier calls do not fire.',
  "The host adapter's own checks (an MCP server rule, the once-per-session ask for a tool the adapter does not know) and the reviewer: only the core guards and the rules are run.",
  'Text the log cut (over 2000 characters), redacted (a key or password) or masked by a detector your bylaws name: a cut call is not judged; a redacted or masked one is judged with the mark in place of the text.',
  'The files as they were: a rule that looks at a file on disk (its size, its links) sees it as it is now. The shell a Codex, Gemini CLI or opencode command ran in is taken from this machine.',
  'Calls where no hook ran, and records from another machine or config folder. With --as project, calls made in another project, under a nearer bylaws file of their own, or with no working folder recorded.',
];

/** Why a record was not judged again. */
export type ReplaySkip = 'not-a-tool-call' | 'cut' | 'unknown-shape' | 'other-project';

export interface ReplayChange {
  /** 1-based line of the record in the log, or null when the caller gave none. */
  line: number | null;
  ts: string;
  source: string;
  session: string | null;
  tool: string;
  action: string;
  logged: { decision: string; rule: string };
  before: { decision: Decision; rule: string };
  after: { decision: Decision; rule: string; reason: string };
}

export interface ReplayGroup {
  /** The rule that decides after the change (stricter) or decided before it (looser). */
  rule: string;
  direction: 'stricter' | 'looser';
  count: number;
  changes: ReplayChange[];
}

export interface ReplayReport {
  recordsRead: number;
  replayed: number;
  changed: number;
  stricter: number;
  looser: number;
  /** Replayed calls whose replay under the bylaws in force differs from the decision the log holds. */
  drift: number;
  /** Replayed calls whose text holds a redaction mark. */
  redacted: number;
  skipped: Record<ReplaySkip, number>;
  groups: ReplayGroup[];
}

export interface ReplayFilter {
  since?: string;
  run?: string;
  session?: string;
}

/** The bylaws to judge one record under: before and after the change. */
export interface ReplayPolicies {
  before: BylawsLoad;
  after: BylawsLoad;
}

/** Events a pre-tool record can carry. A record with no event (v1, or a host that sends none) is a pre-tool call. */
// opencode's `permission.evaluate` is left out: it is a second record of a call its `tool.execute.before` already logged.
const PRE_TOOL_EVENTS = new Set(['PreToolUse', 'BeforeTool', 'before_tool_call', 'tool.execute.before']);
/** Action texts the hooks write for things other than a tool call: a scanned result, an approved ask, a message out, a hook input that could not be read. */
const NOT_A_CALL = /^(inbound |outcome: |outbound |\(unreadable hook input\)$)/;
const CUT = /… \[truncated \d+ chars\]$/;
const SEARCH_NOTE = / ?\[search .*\]$/;
const URL = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const HTTP = /^https?:\/\//i;
const REDACTED = /\[REDACTED[^\]]*\]/;
const WRITE_WORDS = new Set(['write', 'edit', 'create', 'update', 'patch', 'put', 'delete', 'remove', 'move', 'rename', 'append', 'save', 'upload', 'insert', 'replace', 'set', 'mkdir', 'rm']);

/** The tools each host runs a shell command with, and the shell (null: the shell of the machine the replay runs on). */
const EXEC_TOOLS: Readonly<Record<string, Readonly<Record<string, ShellKind | null>>>> = {
  'claude-code': { Bash: 'posix', PowerShell: 'powershell', Monitor: 'posix' },
  codex: { Bash: null, shell: null, local_shell: null, exec_command: null, 'container.exec': null },
  'gemini-cli': { run_shell_command: null },
  opencode: { bash: null, shell: null },
  openclaw: { exec: null },
};

/** The tools each host writes files with, by name; any other tool writes when its name has a write word. */
const WRITE_TOOLS: Readonly<Record<string, ReadonlySet<string>>> = {
  'claude-code': new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']),
  codex: new Set(['apply_patch', 'Edit', 'Write']),
  'gemini-cli': new Set(['write_file', 'replace']),
  opencode: new Set(['write', 'edit', 'multiedit', 'patch', 'apply_patch']),
  openclaw: new Set(['write', 'edit', 'apply_patch']),
};

/** Whether a record is a pre-tool call a replay can judge, and why not when it is not. */
export function replaySkip(r: AuditRecord): ReplaySkip | null {
  if (r.source === 'openmorals' || r.source === 'check') return 'not-a-tool-call';
  if (r.sample !== undefined || r.order_check !== undefined) return 'not-a-tool-call';
  if (r.v === 2 && r.event !== undefined && !PRE_TOOL_EVENTS.has(r.event)) return 'not-a-tool-call';
  if (NOT_A_CALL.test(r.action)) return 'not-a-tool-call';
  if (r.tool === '') return 'not-a-tool-call';
  // the tripwire's own record (0.57.0) is the guard's act beside the refusal, not a call
  if (r.tool === 'stop' && (r.rule === 'stop.trip' || r.rule === 'stop.trip-failed')) return 'not-a-tool-call';
  if (CUT.test(r.action)) return 'cut';
  return null;
}

/**
 * The actions an audit record's text stands for, rebuilt from the tool name and the text the hook wrote, or null when
 * the text does not have a shape a hook writes. Pure. `platform` gives the shell of a host that does not name one.
 */
export function rebuildActions(r: Pick<AuditRecord, 'source' | 'tool' | 'action'>, platform: NodeJS.Platform = process.platform): Action[] | null {
  const tool = r.tool;
  // A call judged by its name alone, a shell tool with no command included.
  if (r.action === tool) return [{ kind: 'other', tool }];
  const execTools = EXEC_TOOLS[r.source] ?? {};
  if (Object.prototype.hasOwnProperty.call(execTools, tool)) {
    const shell = execTools[tool] ?? hostShell(platform);
    return [{ kind: 'exec', command: r.action, shell, tool }];
  }
  const noted = SEARCH_NOTE.test(r.action);
  const body = noted ? r.action.replace(SEARCH_NOTE, '') : r.action;
  // A search with no folder: the hook wrote the tool's name and the note only.
  if (noted && body === tool) return [{ kind: 'read', path: '', tool }];
  const prefix = `${tool} `;
  const parts = body.split(' ; ');
  // An MCP or unmapped tool: its name, and the paths and URLs lifted from its arguments (in either order).
  const lifted = parts.length > 1 && parts.includes(tool);
  const write = WRITE_TOOLS[r.source]?.has(tool) === true || toolWords(tool).some((w) => WRITE_WORDS.has(w));
  const out: Action[] = [];
  for (const p of parts) {
    if (lifted && p === tool) {
      out.push({ kind: 'other', tool });
      continue;
    }
    if (!p.startsWith(prefix)) return null;
    const rest = p.slice(prefix.length);
    if (lifted ? HTTP.test(rest) : URL.test(rest) && !write) out.push({ kind: 'fetch', url: rest, tool });
    else out.push(write ? { kind: 'write', path: rest, tool } : { kind: 'read', path: rest, tool });
  }
  return out;
}

/** The strictest decision over the actions. A shell command of a host that names no shell is judged in every dialect its hook reads it in, as the hook does. */
function judge(actions: readonly Action[], load: BylawsLoad, where: { cwd: string; configDir: string; order?: string }, source: string, platform: NodeJS.Platform): Verdict {
  let best: Verdict | null = null;
  const execTools = EXEC_TOOLS[source] ?? {};
  for (const a of actions) {
    const readings = a.kind === 'exec' && execTools[a.tool] === null ? readingsOf(a, platform) : [a];
    for (const x of readings) {
      // The record's source is the adapter that received the call, so a rule's `hosts` reads as it did then.
      const v = decide(x, load, EMPTY_STATE, BUILTIN_GUARDS, isAdapterHost(source) ? { ...where, host: source } : where);
      if (best === null || decisionRank(v.decision) > decisionRank(best.decision)) best = v;
    }
  }
  return best ?? { decision: 'allow', rule: 'none', reason: 'nothing to judge' };
}

const MAX_SHOWN_ACTION = 200;

/**
 * The replay report over audit records, oldest first as the log holds them. `policies` gives the bylaws before and after
 * for a record's working folder (passed as null when the record has none), or null to leave the record out as another
 * project's. Reads files only through the guards. `lines` gives each
 * record's log line.
 */
export function replayReport(records: readonly AuditRecord[], policies: (cwd: string | null) => ReplayPolicies | null, filter: ReplayFilter = {}, lines: readonly number[] = [], opts: { home?: string; cwd?: string; platform?: NodeJS.Platform } = {}): ReplayReport {
  const home = opts.home ?? configDir();
  const fallbackCwd = opts.cwd ?? process.cwd();
  const platform = opts.platform ?? process.platform;
  const skipped: Record<ReplaySkip, number> = { 'not-a-tool-call': 0, cut: 0, 'unknown-shape': 0, 'other-project': 0 };
  const groups = new Map<string, ReplayGroup>();
  let replayed = 0;
  let drift = 0;
  let redacted = 0;
  let stricter = 0;
  let looser = 0;
  records.forEach((r, i) => {
    if (filter.since !== undefined && !(r.ts >= filter.since)) return;
    if (filter.run !== undefined && (r.v !== 2 || r.run !== filter.run)) return;
    if (filter.session !== undefined && r.session !== filter.session) return;
    const skip = replaySkip(r);
    if (skip !== null) {
      skipped[skip]++;
      return;
    }
    const p = policies(r.cwd);
    if (p === null) {
      skipped['other-project']++;
      return;
    }
    const actions = rebuildActions(r, platform);
    if (actions === null) {
      skipped['unknown-shape']++;
      return;
    }
    replayed++;
    if (REDACTED.test(r.action)) redacted++;
    const where = { cwd: r.cwd ?? fallbackCwd, configDir: home, ...(r.v === 2 && r.order !== undefined ? { order: r.order } : {}) };
    const before = judge(actions, p.before, where, r.source, platform);
    const after = judge(actions, p.after, where, r.source, platform);
    if (before.decision !== r.decision) drift++;
    if (before.decision === after.decision) return;
    const direction = decisionRank(after.decision) > decisionRank(before.decision) ? 'stricter' : 'looser';
    if (direction === 'stricter') stricter++;
    else looser++;
    const rule = direction === 'stricter' ? after.rule : before.rule;
    const key = `${direction}\u0000${rule}`;
    const g = groups.get(key) ?? { rule, direction, count: 0, changes: [] };
    g.count++;
    g.changes.push({
      line: lines[i] ?? null,
      ts: r.ts,
      source: r.source,
      session: r.session,
      tool: r.tool,
      action: r.action.length > MAX_SHOWN_ACTION ? `${r.action.slice(0, MAX_SHOWN_ACTION)}…` : r.action,
      logged: { decision: r.decision, rule: r.rule },
      before: { decision: before.decision, rule: before.rule },
      after: { decision: after.decision, rule: after.rule, reason: after.reason },
    });
    groups.set(key, g);
  });
  const sorted = [...groups.values()].sort((a, b) => (a.direction === b.direction ? b.count - a.count || a.rule.localeCompare(b.rule) : a.direction === 'stricter' ? -1 : 1));
  return { recordsRead: records.length, replayed, changed: stricter + looser, stricter, looser, drift, redacted, skipped, groups: sorted };
}

const SHOWN_PER_GROUP = 5;

function format(r: ReplayReport, log: string, newFile: string, beforeName: string, notes: readonly string[]): string {
  const out: string[] = [];
  const head = `${r.replayed} of ${r.recordsRead} records in ${log} judged again under ${newFile} and under ${beforeName}.`;
  if (r.changed === 0) out.push(`No decision would change. ${head}`);
  else {
    out.push(`${r.changed} decision${r.changed === 1 ? '' : 's'} would change: ${r.stricter} stricter, ${r.looser} looser. ${head}`);
    for (const g of r.groups) {
      out.push('', `${g.direction === 'stricter' ? 'Stricter' : 'Looser'}, ${g.direction === 'stricter' ? 'now decided by' : 'was decided by'} ${g.rule}: ${g.count}`);
      for (const c of g.changes.slice(0, SHOWN_PER_GROUP)) out.push(`  ${c.line !== null ? `line ${c.line}  ` : ''}${c.before.decision} -> ${c.after.decision}  ${c.source} ${c.tool}: ${c.action.replace(/\s+/g, ' ').slice(0, 120)}`);
      if (g.count > SHOWN_PER_GROUP) out.push(`  (+${g.count - SHOWN_PER_GROUP} more; --json lists every one)`);
    }
  }
  const sk = r.skipped;
  const notJudged = sk['not-a-tool-call'] + sk.cut + sk['unknown-shape'] + sk['other-project'];
  if (notJudged > 0) out.push('', `Not judged: ${sk['not-a-tool-call']} not a tool call, ${sk.cut} cut by the log, ${sk['unknown-shape']} in a shape the replay cannot read back, ${sk['other-project']} in another project or with no working folder.`);
  if (r.redacted > 0) out.push(`${r.redacted} judged call${r.redacted === 1 ? '' : 's'} held redacted text and were judged with the redaction in place.`);
  if (r.drift > 0) out.push(`${r.drift} judged call${r.drift === 1 ? '' : 's'} came out differently under the bylaws in force than the log records (session state, files changed since, or an older openmorals), so read the counts as an estimate.`);
  for (const n of notes) out.push(n);
  out.push('', 'Not seen by this replay:', ...REPLAY_NOT_SEEN.map((l) => `  ${l}`));
  return `${out.join('\n')}\n`;
}

interface LogRead {
  status: 'ok' | 'missing' | 'unreadable';
  records: AuditRecord[];
  lines: number[];
  bad: number;
  error: string | null;
}

function readLog(file: string): LogRead {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'ENOENT') return { status: 'missing', records: [], lines: [], bad: 0, error: null };
    return { status: 'unreadable', records: [], lines: [], bad: 0, error: `cannot read ${file}: ${err instanceof Error ? err.message : String(err)}` };
  }
  const records: AuditRecord[] = [];
  const lines: number[] = [];
  let bad = 0;
  text.split('\n').forEach((t, i) => {
    if (t.trim() === '') return;
    const r = parseAuditLine(t);
    if ('error' in r) bad++;
    else {
      records.push(r);
      lines.push(i + 1);
    }
  });
  return { status: 'ok', records, lines, bad, error: null };
}

function userFileIn(home: string): string | null {
  for (const name of BYLAWS_FILENAMES) {
    const f = join(home, name);
    if (existsSync(f)) return f;
  }
  return null;
}

const DEFAULTS: BylawsLoad = { ok: true, bylaws: DEFAULT_BYLAWS, source: '<defaults>' };

/** `resolveBylaws` with the user file and the project file named: the same floor and the same merge. */
function resolveWith(user: BylawsLoad, projectFile: string | null): BylawsLoad {
  const floor: Bylaws = user.ok ? user.bylaws : (user.floor ?? cloneBylaws(DEFAULT_BYLAWS));
  if (projectFile === null || resolvePath(projectFile) === resolvePath(user.source)) return user.ok ? user : { ...user, floor };
  const project = overFloor(loadBylaws(projectFile, floor, true), floor, user.source);
  if (!project.ok) return project;
  if (!user.ok) return { ...user, floor: project.bylaws };
  return project;
}

/** Ids of the rules, before or after, that match on content: the log keeps none, so the replay cannot fire them. */
function contentRules(policies: (c: string | null) => ReplayPolicies | null, cwd: string): string[] {
  const p = policies(cwd) ?? policies(null);
  if (p === null) return [];
  const ids = new Set<string>();
  for (const load of [p.before, p.after]) for (const r of effectiveBylaws(load).rules) if (r.match.content !== undefined) ids.add(r.id);
  return [...ids].sort();
}

export function replayCommand(argv: readonly string[], env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): ReplayResult {
  const usage = (why: string): ReplayResult => ({ exitCode: 64, stdout: '', stderr: `openmorals audit replay: ${why}; nothing was done\n\nUsage:\n${REPLAY_USAGE}\n` });
  let bylaws: string | undefined;
  let from: string | undefined;
  let as: 'project' | 'user' = 'project';
  let since: string | undefined;
  let run: string | undefined;
  let session: string | undefined;
  let file: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--json') {
      json = true;
      continue;
    }
    if (!['--bylaws', '--from', '--as', '--since', '--run', '--session', '--file'].includes(a)) return usage(a.startsWith('-') ? `unknown argument ${a}` : `unexpected ${JSON.stringify(a)}`);
    const v = argv[i + 1];
    i++;
    if (v === undefined || v === '' || v.startsWith('--')) return usage(`${a} needs a value`);
    if (a === '--bylaws') bylaws = v;
    else if (a === '--from') from = v;
    else if (a === '--as') {
      if (v !== 'project' && v !== 'user') return usage('--as takes project or user');
      as = v;
    } else if (a === '--since') {
      const t = parseOversightTime(v);
      if (t === null) return usage('--since needs a date (2026-11-01) or an ISO time');
      since = t;
    } else if (a === '--run') run = v;
    else if (a === '--session') session = v;
    else file = v;
  }
  if (bylaws === undefined) return usage('give --bylaws FILE, the bylaws to judge the log under');
  const home = configDir(env);
  const log = file ?? auditLogPath(home);
  const newPath = resolvePath(cwd, bylaws);
  const fromPath = from !== undefined ? resolvePath(cwd, from) : undefined;
  const cannotTell = (why: string, status = 'ok', bad = 0): ReplayResult => {
    const text = `openmorals audit replay: ${why}, so it cannot tell what ${bylaws} would change\n`;
    return json ? { exitCode: 2, stdout: `${JSON.stringify({ exitCode: 2, log, logStatus: status, badLines: bad, error: why, not_seen: REPLAY_NOT_SEEN }, null, 2)}\n`, stderr: text } : { exitCode: 2, stdout: '', stderr: text };
  };

  // The user file: the floor every project file is read over.
  const userPath = userFileIn(home);
  const userLoad = (p: string | null): BylawsLoad => (p === null ? DEFAULTS : loadBylaws(p));
  const notes: string[] = [];
  let policies: (c: string | null) => ReplayPolicies | null;
  let beforeName: string;
  if (as === 'project') {
    // FILE stands in for this project's file: the nearest openmorals.yaml above the folder the replay runs in. Calls in
    // another project, or under a nearer file of their own, are left out.
    const user = userLoad(userPath);
    if (!user.ok) return cannotTell(`your user bylaws ${user.source} do not load (${user.error})`);
    const after = overFloor(loadBylaws(newPath, user.bylaws, true), user.bylaws, user.source);
    if (!after.ok) return cannotTell(`${bylaws} does not load (${after.error})`);
    const loosened = looseningNote(after);
    if (loosened !== null) notes.push(`Read as a project file over ${user.source}: ${loosened}.`);
    const found = findBylaws(cwd);
    const projectFile = found !== null && userPath !== null && resolvePath(found) === resolvePath(userPath) ? null : found;
    const root = projectFile !== null ? dirname(projectFile) : cwd;
    const before = fromPath !== undefined ? overFloor(loadBylaws(fromPath, user.bylaws, true), user.bylaws, user.source) : resolveWith(user, projectFile);
    if (!before.ok) return cannotTell(`${from ?? before.source} does not load (${before.error})`);
    beforeName = from ?? (projectFile ?? (userPath !== null ? `${userPath} (this project has no file)` : 'the built-in defaults (this project has no file)'));
    notes.push(`Only calls made in ${root} were judged${projectFile !== null ? ` under ${projectFile}` : ''}; use --as user to judge every project's calls.`);
    const same = (a: string | null, b: string | null): boolean => (a === null ? b === null : b !== null && resolvePath(a) === resolvePath(b));
    const cache = new Map<string, boolean>();
    policies = (c) => {
      if (c === null) return null;
      let mine = cache.get(c);
      if (mine === undefined) {
        const rel = relative(root, c);
        const inside = rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
        const nearest = findBylaws(c);
        mine = inside && same(nearest !== null && userPath !== null && resolvePath(nearest) === resolvePath(userPath) ? null : nearest, projectFile);
        cache.set(c, mine);
      }
      return mine ? { before, after } : null;
    };
  } else {
    const newUser = loadBylaws(newPath);
    if (!newUser.ok) return cannotTell(`${bylaws} does not load (${newUser.error})`);
    const oldUser = fromPath !== undefined ? loadBylaws(fromPath) : userLoad(userPath);
    if (!oldUser.ok) return cannotTell(`${oldUser.source} does not load (${oldUser.error})`);
    beforeName = from ?? (userPath ?? 'the built-in defaults');
    const cache = new Map<string, ReplayPolicies>();
    policies = (c) => {
      const key = c ?? '';
      let p = cache.get(key);
      if (p === undefined) {
        const project = c === null ? null : findBylaws(c);
        p = { before: resolveWith(oldUser, project), after: resolveWith(newUser, project) };
        cache.set(key, p);
      }
      return p;
    };
  }

  const blind = contentRules(policies, cwd);
  if (blind.length > 0) notes.push(`Rules that read what a call writes or sends (${blind.join(', ')}) were judged without it, so they cannot fire in a replay.`);
  const read = readLog(log);
  if (read.status === 'unreadable') return cannotTell(read.error ?? `cannot read ${log}`, read.status);
  if (read.status === 'missing') return cannotTell(`there is no audit log at ${log}`, read.status);
  if (read.records.length === 0) return cannotTell(`${log} holds no readable record${read.bad > 0 ? ` (${read.bad} line${read.bad === 1 ? '' : 's'} could not be read)` : ''}`, read.status, read.bad);
  const r = replayReport(read.records, policies, { ...(since !== undefined ? { since } : {}), ...(run !== undefined ? { run } : {}), ...(session !== undefined ? { session } : {}) }, read.lines, { home, cwd });
  if (r.replayed === 0) return cannotTell(`no record in ${log} is a tool call it can judge again${since !== undefined || run !== undefined || session !== undefined ? ' within the filter given' : ''}`, read.status, read.bad);
  const v = verifyAudit(log);
  const verified = { ok: v.ok, problems: v.problems.length };
  if (!v.ok) notes.push(`The log does NOT verify (${v.problems.length} problem${v.problems.length === 1 ? '' : 's'}: lines may be missing or edited); run openmorals audit verify.`);
  if (read.bad > 0) notes.push(`${read.bad} audit line${read.bad === 1 ? '' : 's'} could not be read and were skipped.`);
  const exitCode = r.changed > 0 ? 1 : v.ok ? 0 : 2;
  if (json) return { exitCode, stdout: `${JSON.stringify({ exitCode, log, bylaws: newPath, as, from: fromPath ?? null, logStatus: read.status, badLines: read.bad, verified, ...r, notes, not_seen: REPLAY_NOT_SEEN }, null, 2)}\n`, stderr: '' };
  return { exitCode, stdout: format(r, log, bylaws, beforeName, notes), stderr: '' };
}
