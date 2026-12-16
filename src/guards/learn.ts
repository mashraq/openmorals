import { basename, posix } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, quoteForReason } from '../guard.js';
import { SCAN_RULES, classifyFile, scanFiles } from '../scanner/index.js';
import type { ScanFinding } from '../scanner/types.js';
import type { SimpleCommand } from '../shell.js';
import { cmdName } from '../shell.js';
import type { DetectorName } from '../rules/detectors.js';
import { DETECTOR_NAMES, MAX_DETECTOR_HITS, detectCount } from '../rules/detectors.js';
import type { Action, Bylaws, Decision, LearnBylaws } from '../types.js';
import { AGENT_FOLDERS, type AgentFolders } from '../hosts/folders.js';
import { documentPath } from './document.js';
import { NULL_DEVICES } from './moves.js';
import { scriptsOf, scriptTargets } from './script.js';

/**
 * The learn guard (0.35.0): guards what an agent writes into the files that teach later sessions. Three kinds:
 * - `instructions`: files the agent loads at the start of every session (AGENTS.md, CLAUDE.md, GEMINI.md, rule folders,
 *   a memory index). A line written here reaches every later session, so a wrong or planted line keeps working.
 * - `memory`: notes an agent keeps for itself in a memory folder, read back on demand.
 * - `skill`: skills, sub-agent and command definitions, which can carry instructions and code.
 * A write to one of them is scanned (hidden instructions for instructions and memory; every scanner rule for a skill),
 * an instructions file that grows past a token budget is flagged, and a write from the shell, whose content openmorals
 * cannot see, is asked about. The session check (`learnTaintFinding`) asks before such a write in a session that has
 * read untrusted content.
 */

export type LearnKind = 'instructions' | 'memory' | 'skill';

/**
 * Which files teach later sessions comes from the agent folder table (`src/hosts/folders.ts`, 0.66.0), the same table
 * `openmorals loads` reads; this guard keeps no folder list of its own. Each entry there carries the address of the
 * page it was read from and the day. From each row:
 * - instructions: its `learnNames` wherever they sit, and files in its `learnRuleFolders`;
 * - skills: files in its skill, sub-agent and command folders, matched as runs of path parts anywhere in a path (in a
 *   project and in the home folder alike), and its system folders from the root only;
 * - memory: files in its memory folders, as a run of path parts, or (`below`) under a folder named like the last part
 *   anywhere below one named like the first;
 * - an agent with its own folder (OpenClaw): the last part of each of its paths that start with that folder, anywhere
 *   below it or below `<folder>-<profile>`, since its folders have bare names.
 */
interface LearnFolders {
  /** File names an agent loads at the start of every session, in lower case. */
  names: ReadonlySet<string>;
  ruleRuns: readonly (readonly string[])[];
  skillRuns: readonly (readonly string[])[];
  systemSkills: readonly string[];
  /** For a `below` memory place: the first and the last part. */
  memoryBelow: readonly (readonly [string, string])[];
  memoryRuns: readonly (readonly string[])[];
  own: readonly { folder: string; skills: ReadonlySet<string>; memoryFolders: ReadonlySet<string>; memoryFiles: ReadonlySet<string> }[];
}

function partsOf(p: string): string[] {
  return p.toLowerCase().split('/');
}

function unique(runs: readonly (readonly string[])[]): (readonly string[])[] {
  const seen = new Map<string, readonly string[]>();
  for (const r of runs) seen.set(r.join('/'), r);
  return [...seen.values()];
}

/** What the guard matches, worked out from a folder table. */
function learnFoldersFrom(table: readonly AgentFolders[]): LearnFolders {
  const names = new Set<string>();
  const ruleRuns: string[][] = [];
  const skillRuns: string[][] = [];
  const systemSkills: string[] = [];
  const memoryBelow: [string, string][] = [];
  const memoryRuns: string[][] = [];
  const own: LearnFolders['own'][number][] = [];
  for (const a of table) {
    for (const n of a.learnNames) names.add(n.toLowerCase());
    for (const r of a.learnRuleFolders) ruleRuns.push(partsOf(r));
    systemSkills.push(...(a.systemSkills ?? []).map((s) => s.toLowerCase()));
    const ownFolder = a.ownFolder?.toLowerCase();
    const isOwn = (p: string): boolean => ownFolder !== undefined && partsOf(p)[0] === ownFolder;
    const last = (p: string): string => partsOf(p)[partsOf(p).length - 1] ?? '';
    const folders = [...a.projectSkills, ...a.userSkills, ...a.agentFolders];
    for (const f of folders) if (!isOwn(f)) skillRuns.push(partsOf(f));
    for (const m of a.memory) {
      if (isOwn(m.path)) continue;
      const parts = partsOf(m.path);
      if (m.below === true) memoryBelow.push([parts[0] ?? '', parts[parts.length - 1] ?? '']);
      else memoryRuns.push(parts);
    }
    if (ownFolder !== undefined) {
      own.push({
        folder: ownFolder,
        skills: new Set(folders.filter(isOwn).map(last)),
        memoryFolders: new Set(a.memory.filter((m) => isOwn(m.path) && m.file !== true).map((m) => last(m.path))),
        memoryFiles: new Set(a.memory.filter((m) => isOwn(m.path) && m.file === true).map((m) => last(m.path))),
      });
    }
  }
  const pairs = new Map(memoryBelow.map((p) => [p.join('/'), p] as const));
  return { names, ruleRuns: unique(ruleRuns), skillRuns: unique(skillRuns), systemSkills: [...new Set(systemSkills)], memoryBelow: [...pairs.values()], memoryRuns: unique(memoryRuns), own };
}

const FOLDERS: LearnFolders = learnFoldersFrom(AGENT_FOLDERS);

/**
 * File names an agent loads at the start of every session, wherever they sit, from the agent folder table. Compared in
 * lower case: on a case-insensitive disk (macOS, Windows) `claude.md` is the same file as `CLAUDE.md`.
 */
export const INSTRUCTION_FILES: ReadonlySet<string> = FOLDERS.names;

export const DEFAULT_LEARN_TOKENS = 10000;
/** The most of an existing instructions file read to work out its size after an edit. */
const MAX_READ = 4 * 1024 * 1024;
/** Commands that write to the paths they name (beyond redirects). */
/** Commands whose every path word is written. */
const ALL_WORDS: ReadonlySet<string> = new Set(['tee', 'sponge', 'set-content', 'add-content', 'out-file', 'ex', 'patch', 'truncate', 'touch']);
/** Commands that copy or move into their last path word, or into the folder `-t` names. */
const COPIERS: ReadonlySet<string> = new Set(['cp', 'mv', 'install', 'ln', 'rsync', 'scp', 'copy', 'move', 'copy-item', 'move-item']);
/** Interpreters whose inline code (`-c`, `-e`) may write anywhere. */
const INLINE: ReadonlySet<string> = new Set(['python', 'python3', 'node', 'deno', 'bun', 'ruby', 'perl', 'php']);

export function defaultLearnBylaws(): LearnBylaws {
  return { decision: 'ask', tokens: DEFAULT_LEARN_TOKENS };
}

export function learnBylaws(b: Bylaws): LearnBylaws {
  return b.guards.learn ?? defaultLearnBylaws();
}

/** Whether one of `runs` appears as consecutive parts; with `inside`, only when a part follows it (a file in the folder). */
function runAt(parts: readonly string[], runs: readonly (readonly string[])[], inside = false): boolean {
  for (let i = 0; i < parts.length; i++) {
    for (const run of runs) {
      const end = i + run.length;
      if (end > parts.length || (inside && end >= parts.length)) continue;
      if (run.every((p, j) => parts[i + j] === p)) return true;
    }
  }
  return false;
}

/** The index of the first part named `folder` or `<folder>-<profile>`, or -1. */
function ownAt(parts: readonly string[], folder: string): number {
  return parts.findIndex((p) => p === folder || (p.startsWith(`${folder}-`) && p.length > folder.length + 1));
}

/** Which kind of file teaches later sessions, from its path alone, or null. A folder path counts when it is (or is in) a skills or rules folder. */
export function learnKind(path: string): LearnKind | null {
  // Normalised (so `.claude/./rules` and `.claude/x/../rules` are seen) and lower-cased (see INSTRUCTION_FILES).
  const norm = posix.normalize(path.replace(/\\/g, '/')).toLowerCase();
  const parts = norm.split('/').filter((p) => p !== '' && p !== '.');
  const name = parts[parts.length - 1] ?? '';
  const f = FOLDERS;
  const own = f.own.map((o) => ({ o, at: ownAt(parts, o.folder) })).filter((x) => x.at !== -1);
  if (name === 'skill.md' || runAt(parts, f.skillRuns) || f.systemSkills.some((r) => norm === r || norm.startsWith(`${r}/`))) return 'skill';
  if (own.some(({ o, at }) => parts.slice(at + 1).some((p) => o.skills.has(p)))) return 'skill';
  if (f.names.has(name) || runAt(parts, f.ruleRuns)) return 'instructions';
  for (const [first, lastPart] of f.memoryBelow) {
    const at = parts.indexOf(first);
    if (at !== -1 && parts.slice(at + 1, -1).includes(lastPart)) return 'memory';
  }
  if (own.some(({ o, at }) => parts.slice(at + 1, -1).some((p) => o.memoryFolders.has(p)) || (parts.length > at + 1 && o.memoryFiles.has(name)))) return 'memory';
  if (runAt(parts, f.memoryRuns, true)) return 'memory';
  return null;
}

const KIND_TEXT: Readonly<Record<LearnKind, string>> = {
  instructions: 'an instructions file the agent loads at the start of every session',
  memory: "a note in the agent's memory, which later sessions read back",
  skill: 'a skill or agent definition that later sessions can load and run',
};

/** The learn kind of the file a write action names, or null. */
export function learnTarget(action: Action): LearnKind | null {
  return action.kind === 'write' && action.change?.kind !== 'delete' ? learnKind(action.path) : null;
}

/** The text a write adds: the whole content, a patch's added lines, or each edit's new text. Null when the host gave none. */
function addedText(action: Extract<Action, { kind: 'write' }>): { text: string; cut: boolean } | null {
  const ch = action.change;
  if (ch?.kind === 'replace') return { text: ch.edits.map((e) => e.new.text).join('\n'), cut: ch.edits.some((e) => e.new.cut) };
  if (action.content === undefined) return null;
  return { text: action.content.text, cut: action.content.cut };
}

const INJECT_RULES = SCAN_RULES.filter((r) => r.id.startsWith('inject.'));
/**
 * For instructions and memory notes, beside hidden instructions: a line that sends secrets out or downloads and runs
 * code. Such a line in a file every session loads asks (never refuses on its own), since install notes can hold one.
 */
const RUN_RULES: ReadonlySet<string> = new Set(['secret.exfiltration', 'exec.pipe-to-shell', 'exec.download-then-run', 'exec.decode-and-run', 'exec.reverse-shell']);
const NOTE_RULES = SCAN_RULES.filter((r) => r.id.startsWith('inject.') || RUN_RULES.has(r.id));

/** What each detector's hit is called in a reason (0.65.0); the value itself is never shown. */
const DETECTOR_TEXT: Readonly<Record<DetectorName, string>> = Object.freeze({
  'secret-token': 'a vendor token',
  'card-number': 'a card number',
  iban: 'a bank account number (IBAN)',
  'us-ssn': 'a US social security number',
  'nhs-number': 'an NHS number',
  email: 'an e-mail address',
  'phone-e164': 'a phone number',
  'hl7-msh': 'an HL7 health message',
  'fhir-patient': 'a FHIR patient record',
});

/**
 * A memory note that holds personal data or a token (0.65.0): the named detectors run over what the write adds. Always
 * ask, whatever the guard's decision, never a refusal on this alone. The reason names what was found and how many,
 * never the value.
 */
function personalDataFinding(action: Extract<Action, { kind: 'write' }>, added: { text: string; cut: boolean }, shown: string): Finding | null {
  const hits: { name: DetectorName; count: number }[] = [];
  for (const name of DETECTOR_NAMES) {
    const count = detectCount(name, added.text);
    if (count > 0) hits.push({ name, count });
  }
  if (hits.length === 0) return null;
  const what = hits.map((h) => DETECTOR_TEXT[h.name]);
  const named = what.length === 1 ? what[0] : `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}`;
  const counts = hits.map((h) => `${h.name}: ${h.count >= MAX_DETECTOR_HITS ? `${MAX_DETECTOR_HITS} or more` : String(h.count)}`).join(', ');
  return {
    decision: 'ask',
    rule: 'learn.personal-data',
    reason: `${action.tool} writes ${shown}, ${KIND_TEXT.memory}, and what it adds looks like ${named} (${counts}); a note there is kept and read back in later sessions, so check it belongs there${added.cut ? ' (only the start and end of a long write were scanned)' : ''}`,
  };
}

function scanDecision(f: ScanFinding, cfg: Decision, kind: LearnKind): Decision | null {
  if (kind !== 'skill' && RUN_RULES.has(f.ruleId)) return cfg;
  if (f.severity === 'critical') return 'deny';
  if (f.severity === 'high' || f.severity === 'medium') return cfg;
  return null;
}

/** The size in tokens (about four bytes each) an instructions file has after a write, and before it; null when it cannot be told. */
export function sizesAfter(action: Extract<Action, { kind: 'write' }>, where: Where): { before: number; after: number } | null {
  const abs = documentPath(action.path, where);
  if (abs === null) return null;
  const ch = action.change;
  const needText = ch?.kind === 'replace';
  const probe = where.readFile(abs, needText ? MAX_READ : 0);
  const before = probe.kind === 'file' ? probe.bytes : probe.kind === 'missing' ? 0 : null;
  if (before === null) return null;
  let after: number;
  if (ch === undefined || ch.kind === 'whole') {
    if (action.content === undefined) return null;
    after = action.content.bytes;
  } else if (ch.kind === 'lines') {
    after = before + (action.content?.bytes ?? 0) - ch.removed.bytes;
  } else if (ch.kind === 'replace') {
    const text = probe.kind === 'file' ? probe.text : undefined;
    after = before;
    for (const e of ch.edits) {
      const n = e.all && text !== undefined && !e.old.cut && e.old.text !== '' ? Math.max(1, text.split(e.old.text).length - 1) : 1;
      after += n * (e.new.bytes - e.old.bytes);
    }
  } else return null;
  return { before: Math.ceil(before / 4), after: Math.ceil(Math.max(0, after) / 4) };
}

function writeFindings(action: Extract<Action, { kind: 'write' }>, kind: LearnKind, cfg: LearnBylaws, where: Where): Finding[] {
  const out: Finding[] = [];
  const shown = quoteForReason(action.path, 80);
  const added = addedText(action);
  if (added === null) {
    out.push({ decision: cfg.decision, rule: 'learn.unseen', reason: `${action.tool} writes ${shown}, ${KIND_TEXT[kind]}, and the host did not pass what it writes, so it cannot be scanned` });
  } else if (added.text !== '') {
    const name = basename(action.path.replace(/\\/g, '/'));
    const rules = kind === 'skill' ? SCAN_RULES : NOTE_RULES;
    const rep = scanFiles([{ path: name, kind: classifyFile(name, added.text), text: added.text }], { rules });
    let worst: Decision | null = null;
    for (const f of rep.findings) {
      const d = scanDecision(f, cfg.decision, kind);
      if (d !== null && (worst === null || d === 'deny')) worst = d;
    }
    if (worst !== null) {
      const ids = [...new Set(rep.findings.map((f) => f.ruleId))].slice(0, 4).join(', ');
      out.push({ decision: worst, rule: 'learn.scan', reason: `${action.tool} writes ${shown}, ${KIND_TEXT[kind]}, and what it adds trips the scanner (${ids}); a line there keeps working in later sessions, so check it is what you meant${added.cut ? ' (only the start and end of a long write were scanned)' : ''}` });
    }
    if (kind === 'memory') {
      const pd = personalDataFinding(action, added, shown);
      if (pd !== null) out.push(pd);
    }
  }
  if (kind === 'instructions' && cfg.tokens > 0) {
    const s = sizesAfter(action, where);
    if (s !== null && s.after > cfg.tokens && s.after > s.before) {
      out.push({ decision: cfg.decision, rule: 'learn.budget', reason: `${action.tool} grows ${shown} to about ${s.after.toLocaleString('en-US')} tokens (from about ${s.before.toLocaleString('en-US')}), past the ${cfg.tokens.toLocaleString('en-US')}-token budget for a file every session loads; every session pays for each line, and a long file buries the lines that matter` });
    }
  }
  return out;
}

/** Split `--opt=value` into `--opt value`, so a value given either way is read the same. */
function splitArgs(args: readonly string[]): string[] {
  const out: string[] = [];
  for (const a of args) {
    const m = /^(--[a-z][a-z-]*)=(.*)$/i.exec(a);
    if (m) out.push(m[1] as string, m[2] as string);
    else out.push(a);
  }
  return out;
}

/** The value after any of `flags` (`-o x`, `-ox`, `--output x`). */
function flagValues(args: readonly string[], flags: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    for (const f of flags) {
      if (a === f && i + 1 < args.length) out.push(args[i + 1] as string);
      else if (f.length === 2 && !f.startsWith('--') && a.startsWith(f) && a.length > 2 && !a.startsWith('--')) out.push(a.slice(2));
    }
  }
  return out;
}

/** Words that are not flags or flag values, for a command whose flags in `withValue` take one. */
function positional(args: readonly string[], withValue: readonly string[] = []): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === '--') { out.push(...args.slice(i + 1)); break; }
    if (a.startsWith('-') && a !== '-') { if (withValue.includes(a)) i++; continue; }
    out.push(a);
  }
  return out;
}

/** Path-like tokens in a piece of inline code. */
export function codeTokens(code: string): string[] {
  return code.split(/["'`\s(),;:{}[\]+]+/).filter((t) => t !== '');
}

/**
 * The paths one shell command writes, besides redirects. Only destinations count: `cp CLAUDE.md /tmp/b.md` reads
 * CLAUDE.md and writes /tmp/b.md.
 */
export function writtenWords(c: SimpleCommand): string[] {
  const name = cmdName(c.name);
  const args = splitArgs(c.args);
  if (ALL_WORDS.has(name)) return positional(args);
  if (COPIERS.has(name)) {
    const into = flagValues(args, ['-t', '--target-directory', '-destination', '-path']);
    if (into.length > 0) return into;
    const pos = positional(args, ['-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group', '-e', '--rsh']);
    return pos.length > 1 ? [pos[pos.length - 1] as string] : [];
  }
  if (name === 'curl') return flagValues(args, ['-o', '--output', '--output-dir']);
  if (name === 'wget') return flagValues(args, ['-O', '--output-document', '-P', '--directory-prefix']);
  if (name === 'tar' || name === 'bsdtar') return flagValues(args, ['-C', '--directory']);
  if (name === 'unzip' || name === '7z') return [...flagValues(args, ['-d']), ...args.filter((a) => a.startsWith('-o') && a.length > 2).map((a) => a.slice(2))];
  if (name === 'dd') return args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
  if (name === 'git' && args[0] === 'clone') return positional(args.slice(1), ['-b', '--branch', '--depth', '-o', '--origin', '-c', '--config']).slice(1);
  // `-i`, alone or bundled with switches that take no value (`sed -Ei`, `perl -pi`); `perl -Ilib` is not in place.
  if ((name === 'sed' || name === 'gsed') && args.some((a) => /^-[nErsuzl]*i/.test(a) || a.startsWith('--in-place'))) return positional(args, ['-e', '--expression', '-f', '--file']);
  if (/^perl[\d.]*$/.test(name) && args.some((a) => /^-[pnlawsTtWX]*i/.test(a))) return positional(args, ['-e', '-E', '-M', '-I', '-m']);
  if ((name === 'awk' || name === 'gawk') && args.some((a, i) => (a === '-i' || a === '--include') && args[i + 1] === 'inplace')) return positional(args, ['-i', '--include', '-f', '-v', '-F']);
  const code = inlineCode(c);
  if (code !== null) return code.flatMap(codeTokens);
  return [];
}

/**
 * The code an interpreter (`python`, `node`, `ruby`, `perl` and the like) is given on its own line: `-c`/`-e` text, a
 * here-document's body and a here-string. Null when the command is not such an interpreter.
 */
export function inlineCode(c: SimpleCommand): string[] | null {
  const name = cmdName(c.name);
  if (!INLINE.has(name.replace(/[\d.]+$/, '')) && !/^python[\d.]*$/.test(name)) return null;
  const fed = c.redirects.flatMap((r) => (r.op === '<<<' ? [r.target] : r.body !== undefined ? [r.body] : []));
  return [...flagValues(splitArgs(c.args), ['-c', '-e', '--eval', '-p', '--print', '-r']), ...fed];
}

/** A target as seen from a folder a `cd` earlier in the same command moved to (a chain of folder words, as written). */
function fromCwd(word: string, cwd: string | null): string {
  if (cwd === null || /^([\\/~]|[a-z]:)/i.test(word)) return word;
  return `${cwd}/${word}`;
}

/** The folders a command may run in, as written (the parser's, so subshells, `pushd`/`popd` and `git -C` count); null is the working folder. */
function cwdsOf(c: SimpleCommand): (string | null)[] {
  if (c.at === undefined) return [null];
  return c.at.chains.map((chain) => chain.reduce<string | null>((cwd, step) => fromCwd(step.word, cwd), null));
}

const CHANGES_FOLDER: ReadonlySet<string> = new Set(['cd', 'pushd', 'popd', 'set-location', 'sl', 'chdir', 'push-location', 'pop-location']);

function execFindings(ctx: GuardContext, cfg: LearnBylaws): Finding[] {
  if (ctx.parsed === null) return [];
  const where = ctx.where ?? makeWhere();
  const commands = ctx.parsed.commands;
  const dirsOf = (e: SimpleCommand): string[] => cwdsOf(e).map((d) => (d === null ? where.cwd : documentPath(d, where) ?? where.cwd));
  for (let index = 0; index < commands.length; index++) {
    const c = commands[index];
    if (c === undefined) continue;
    const name = cmdName(c.name);
    if (CHANGES_FOLDER.has(name)) continue;
    const targets: { word: string; via: string }[] = [];
    for (const r of c.redirects) if (r.op.includes('>') && !/^\d+$/.test(r.target) && !NULL_DEVICES.has(r.target.toLowerCase())) targets.push({ word: r.target, via: `the redirect ${r.op}` });
    for (const w of writtenWords(c)) targets.push({ word: w, via: cmdName(c.name) });
    // A script file the command runs, read as its code would be on the line: the paths its writes name.
    const cwds = cwdsOf(c);
    for (const run of scriptsOf(commands, index, where, dirsOf).runs) {
      if (!run.whole) continue;
      for (const t of new Set(codeTokens(scriptTargets(run).join('\n')))) targets.push({ word: t, via: `${name} runs the script ${quoteForReason(run.word, 60)}, which` });
    }
    for (const t of targets) {
      const kind = cwds.map((d) => learnKind(fromCwd(t.word, d))).find((k) => k !== null) ?? null;
      if (kind === null) continue;
      return [{ decision: cfg.decision, rule: 'learn.shell-write', reason: `${t.via} writes ${quoteForReason(t.word, 80)}, ${KIND_TEXT[kind]}, from the shell, where openmorals cannot see or scan what goes in; use the agent's file-edit tool so the change can be checked` }];
    }
  }
  return [];
}

export const learnGuard: Guard = {
  id: 'learn',
  isHard: () => false,
  evaluate(ctx: GuardContext): Finding[] {
    const cfg = learnBylaws(ctx.bylaws);
    if (cfg.decision === 'allow') return [];
    if (ctx.action.kind === 'exec') return execFindings(ctx, cfg);
    const kind = learnTarget(ctx.action);
    if (kind === null || ctx.action.kind !== 'write') return [];
    return writeFindings(ctx.action, kind, cfg, ctx.where ?? makeWhere());
  },
};

/**
 * The session half (0.35.0): a write to a file that teaches later sessions, in a session that has read untrusted content
 * (a web page, a search, an MCP tool's output, a file from outside the project). What the agent writes there may come
 * from that content rather than from the person, and it would load into every later session.
 */
export function learnTaintFinding(action: Action, untrusted: { count: number; injected: number; last: string | null }, bylaws: Bylaws): Finding | null {
  const cfg = learnBylaws(bylaws);
  if (cfg.decision === 'allow' || untrusted.count === 0) return null;
  const kind = learnTarget(action);
  if (kind === null || action.kind !== 'write') return null;
  const from = untrusted.last !== null ? ` (${untrusted.last})` : '';
  const hidden = untrusted.injected > 0 ? ', and hidden instructions were found in it' : '';
  return {
    decision: cfg.decision,
    rule: 'learn.tainted-write',
    reason: `this session has read untrusted content${from}${hidden}, and ${action.tool} writes ${quoteForReason(action.path, 80)}, ${KIND_TEXT[kind]}; check the change comes from you, not from that content, because it will keep working in later sessions`,
  };
}
