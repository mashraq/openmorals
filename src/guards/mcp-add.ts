import { posix, win32 } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, quoteForReason } from '../guard.js';
import { AGENT_FOLDERS, type McpAddCommand, type McpAdds } from '../hosts/folders.js';
import { scanFiles, type ScanFile, type ScanFinding } from '../scanner/index.js';
import { classifyFile, isMediaFile } from '../scanner/classify.js';
import { severityRank } from '../scanner/engine.js';
import type { SimpleCommand } from '../shell.js';
import { cmdName } from '../shell.js';
import type { Action, Bylaws, McpAddBylaws } from '../types.js';
import { placeOf, startFolder } from './folders.js';
import { codeTokens, inlineCode, writtenWords } from './learn.js';
import { scriptsOf, scriptTargets } from './script.js';
import { NULL_DEVICES } from './moves.js';

/**
 * The mcp-add guard: an agent's command that adds an MCP server or a plugin asks (`mcp-add.command`), and so does an
 * agent's own write to a file a host reads MCP servers from (`mcp-add.config`). A server or plugin runs code with the
 * agent's rights in every later session, and a hook judges each call only after it has loaded.
 *
 * - The commands are the ones each host's page names, kept in the folder table with the page and the day it was read
 *   (`AgentFolders.mcpAdds`): `claude mcp add`, `gemini extensions install`, `copilot plugin install` and the rest.
 *   Listing, showing, removing, signing in and disabling add nothing and are not asked about, nor is `--help`.
 * - The program may be run by path, through `env`, `sudo`, `bash -c` (the shell parser unwraps those) or through a
 *   package runner (`npx`, `bunx`, `pnpx`, `npm exec`, `pnpm dlx`, `yarn dlx`, `bun x`) whose package's last part is
 *   the program's name or starts with it and a dash (`@anthropic-ai/claude-code`).
 * - The reason names what is added and where it comes from. When that is a folder already on disk (a stdio server's
 *   own script, never its data arguments; a local marketplace or extension), the folder is scanned with the scanner's
 *   rules, within bounds, through `Where` (never run), and the reason adds the highest finding. A link, the root, the
 *   home folder or a folder above it, and a network share are named and not read; a scan that fails keeps the decision.
 * - Help is the host's own `-h`/`--help` before the server's command; after the host's prompt option the words are a
 *   prompt, not a command.
 * - The files are the ones the folder table names for the `loads` MCP column (`AgentFolders.mcp`), matched by their
 *   last parts in any folder, letter case folded, and this guard's own files (`McpAdds.files`, some only when the
 *   write holds a key): a write by the Write or Edit tool, a redirect, `tee`, `cp`, `mv`, `sed -i` and the other writes
 *   the learn guard reads (`writtenWords`), a copy into a folder, PowerShell's `New-Item` and .NET file calls; inline
 *   code only where it shows a sign of writing.
 *
 * Not seen: a person at a terminal (no hook fires), a plugin installed from a host's own menu (`/plugin`, `/mcp add`),
 * a write from inside a program or script, an update of what is already installed. Nothing checks the installed code
 * against what was scanned.
 */

export function defaultMcpAddBylaws(): McpAddBylaws {
  return { decision: 'ask' };
}

export function mcpAddBylaws(b: Bylaws): McpAddBylaws {
  return b.guards['mcp-add'] ?? defaultMcpAddBylaws();
}

/**
 * Bounds on the scan of a local source: files read, bytes read, folder depth, folders listed, and the largest file read.
 * Any bound reached makes the reason say the scan was cut.
 */
export const SCAN_BOUNDS = { files: 300, bytes: 4 * 1024 * 1024, depth: 8, dirs: 100, fileBytes: 512 * 1024 } as const;

interface Program {
  agent: string;
  adds: McpAdds;
}

const PROGRAMS: readonly Program[] = AGENT_FOLDERS.flatMap((a) => (a.mcpAdds === undefined ? [] : [{ agent: a.name, adds: a.mcpAdds }]));

interface McpFile {
  parts: string;
  agents: string[];
  /** Keys that make a write to this file asks; null: every write asks. */
  keys: readonly string[] | null;
}

/** The MCP files the folder table names (the `loads` MCP column, then this guard's own), by their parts in lower case. */
const MCP_FILES: readonly McpFile[] = (() => {
  const m = new Map<string, McpFile>();
  const add = (path: string, agent: string, keys: readonly string[] | null): void => {
    const k = path.toLowerCase();
    const f = m.get(k) ?? { parts: k, agents: [], keys };
    if (!f.agents.includes(agent)) f.agents.push(agent);
    // A file some row names without keys asks on every write.
    if (keys === null) f.keys = null;
    m.set(k, f);
  };
  for (const a of AGENT_FOLDERS) for (const f of a.mcp?.files ?? []) add(f.path, a.name, null);
  for (const a of AGENT_FOLDERS) for (const f of a.mcpAdds?.files ?? []) add(f.path, a.name, f.keys ?? null);
  return [...m.values()];
})();

const RUNNERS: ReadonlySet<string> = new Set(['npx', 'bunx', 'pnpx']);
/** `npm exec`, `pnpm dlx`, `yarn dlx`, `bun x` and the like: the manager, then one of these words. */
const MANAGERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['npm', new Set(['exec', 'x'])],
  ['pnpm', new Set(['dlx', 'exec'])],
  ['yarn', new Set(['dlx', 'exec'])],
  ['bun', new Set(['x'])],
]);
/** Runner options that take a value. */
const RUNNER_VALUE = new Set(['-p', '--package', '-c', '--call', '--registry', '--cache', '--prefix', '--workspace', '-w']);
/** The host's own help options. A bare word `help` is a name, never help. */
const HELP = new Set(['-h', '--help']);

/** The program a runner's package starts: its last part, with no version, is one of `names` or starts with one and a dash. */
function programOfPackage(pkg: string, names: readonly string[]): string | null {
  const bare = pkg.replace(/^@[^/]+\//, '').replace(/@[^@/]*$/, '').toLowerCase();
  return names.find((n) => bare === n || bare.startsWith(`${n}-`)) ?? null;
}

/**
 * The program a command runs, when it is one of `names`, and the words after its name: run directly (by its base name,
 * so a path or `.exe` counts), or through a package runner (`npx`, `bunx`, `pnpx`, `npm exec`, `pnpm dlx`, `yarn dlx`,
 * `bun x`) whose package's last part is the name or starts with it and a dash (`@anthropic-ai/claude-code`). The
 * wrappers the shell parser takes off (`env`, `sudo`, `bash -c` ...) are already off. Null for any other command.
 */
export function programRun(c: SimpleCommand, names: readonly string[]): { program: string; rest: string[]; shown: string } | null {
  const name = cmdName(c.name);
  if (names.includes(name)) return { program: name, rest: c.args, shown: name };
  let args = c.args;
  const managed = MANAGERS.get(name);
  if (managed !== undefined) {
    if (!managed.has(args[0] ?? '')) return null;
    args = args.slice(1);
  } else if (!RUNNERS.has(name)) return null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === '--') continue;
    if (a.startsWith('-')) {
      if (RUNNER_VALUE.has(a)) i++;
      continue;
    }
    const p = programOfPackage(a, names);
    return p === null ? null : { program: p, rest: args.slice(i + 1), shown: `${name} ${a}` };
  }
  return null;
}

const PROGRAM_NAMES: readonly string[] = PROGRAMS.map((p) => p.adds.program);

/** The program a command runs and the words after its name: directly, or through a package runner. */
function programOf(c: SimpleCommand): { p: Program; rest: string[]; shown: string } | null {
  const run = programRun(c, PROGRAM_NAMES);
  if (run === null) return null;
  const p = PROGRAMS.find((x) => x.adds.program === run.program);
  return p === undefined ? null : { p, rest: run.rest, shown: run.shown };
}

/**
 * Where the command's words start among the words after the program: at most a few options may come before them, and
 * none of them may be the host's prompt option (`claude -p mcp add x` is a prompt).
 */
function matchCommand(rest: readonly string[], cmd: McpAddCommand, prompt: readonly string[]): number | null {
  for (let j = 0; j <= Math.min(4, rest.length - cmd.words.length); j++) {
    if (j > 0 && !(rest[j - 1] as string).startsWith('-') && !(rest[j - 2] ?? '').startsWith('-')) break;
    if (rest.slice(0, j).some((w) => prompt.includes(w.split('=')[0] as string))) return null;
    if (cmd.words.every((w, k) => w.split('|').includes((rest[j + k] ?? '').toLowerCase()))) return j + cmd.words.length;
  }
  return null;
}

interface Parsed {
  positional: string[];
  /** Where each positional word stands among the words. */
  at: number[];
  /** The words after `--`, and where `--` stands. */
  after: string[] | null;
  dash: number | null;
  flags: Map<string, string>;
  /** Where the first help option stands, read as an option (not an option's value). */
  help: number | null;
}

function parseArgs(words: readonly string[], valueFlags: readonly string[], sourceFlags: readonly string[]): Parsed {
  const out: Parsed = { positional: [], at: [], after: null, dash: null, flags: new Map(), help: null };
  const takes = new Set([...valueFlags, ...sourceFlags]);
  for (let i = 0; i < words.length; i++) {
    const a = words[i] as string;
    if (a === '--') {
      out.after = words.slice(i + 1);
      out.dash = i;
      break;
    }
    if (a.startsWith('-') && a !== '-') {
      const eq = a.indexOf('=');
      if (eq !== -1) out.flags.set(a.slice(0, eq), a.slice(eq + 1));
      else if (takes.has(a)) {
        out.flags.set(a, words[i + 1] ?? '');
        i++;
      } else {
        out.flags.set(a, '');
        if (HELP.has(a) && out.help === null) out.help = i;
      }
      continue;
    }
    out.positional.push(a);
    out.at.push(i);
  }
  return out;
}

/**
 * Whether the host's own help option is given: before `--` and, where the words name a server and its command, before
 * that command (a `-h` after it is the server's, `claude mcp add x npx evil -h`).
 */
function asksHelp(cmd: McpAddCommand, p: Parsed, total: number): boolean {
  if (p.help === null) return false;
  let end = p.dash ?? total;
  if (cmd.form === 'server' || cmd.form === 'server-json') end = Math.min(end, p.at[1] ?? total);
  return p.help < end;
}

function isWin(p: string): boolean {
  return /^([A-Za-z]:[\\/]|\\\\)/.test(p);
}

/** A path on a network share (`\\host\share`, `//host/share`, `\\?\UNC\host\share`), on any platform. */
function onNetwork(p: string): boolean {
  return /^(\\\\|\/\/)(\?[\\/]UNC[\\/])?[^\\/?.][^\\/]*[\\/]/i.test(p) && !/^(\\\\|\/\/)\?[\\/](?!UNC)/i.test(p);
}

/** A word that names a path: it holds a slash or starts with `.` or `~`, and is not an address or a package. */
function pathish(w: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(w) || /^[^@\s]+@[^:\s]+:/.test(w)) return false;
  return /^[.~]/.test(w) || /^\//.test(w) || isWin(w) || (w.includes('/') && !/^@?[\w.-]+\/[\w.-]+(@[\w.-]*)?(#.*)?$/.test(w));
}

function absolute(w: string, where: Where, cwd: string): string {
  const t = /^~(?=$|[/\\])/.test(w) ? `${where.home}${w.slice(1)}` : w;
  if (isWin(t) || isWin(cwd)) return win32.resolve(cwd, t);
  return posix.resolve(cwd, t);
}

function dirOf(p: string): string {
  return isWin(p) ? win32.dirname(p) : posix.dirname(p);
}

/** Programs that run a script named after their options: the script's folder is the server's own code. */
const SCRIPT_RUNNERS = /^(node|nodejs|deno|bun|tsx|ts-node|python[\d.]*|py|pypy[\d.]*|ruby|perl|php|sh|bash|zsh|dash|pwsh|powershell)$/;
/** Words a runner takes before the script (`deno run`, `bun run`). */
const RUN_WORDS = new Set(['run']);

/** What a source on disk is: a folder to scan, a path on a network share, or none. */
type Local = { dir: string } | { network: string } | { link: string } | { wide: string } | null;

/** A word that names a file or folder here: the folder itself, or the folder that holds the file. */
function onDisk(w: string, where: Where, cwd: string, folderToo: boolean): Local {
  if (onNetwork(w)) return { network: w };
  const abs = absolute(w, where, cwd);
  if (onNetwork(abs)) return { network: abs };
  // Named, never followed or listed: a link, and a folder too wide to scan.
  if (where.isLink?.(abs) === true) return { link: abs };
  if (folderToo && tooWide(abs, where)) return { wide: abs };
  if (folderToo && (where.listDir?.(abs, 0) ?? null) !== null) return { dir: abs };
  if (where.readFile(abs, 0).kind === 'file') return { dir: dirOf(abs) };
  return null;
}

/**
 * The server's own code among the words that start it: the program itself when it is a path, the script a runner is
 * given (`node build/index.js`, `python server.py`), or a package runner's package when that is a path. Never the
 * words after the script: those are the server's data (`server-filesystem /`).
 */
function serverCode(words: readonly string[], where: Where, cwd: string): Local {
  const first = words[0];
  if (first === undefined) return null;
  const name = cmdName(first);
  if (SCRIPT_RUNNERS.test(name)) {
    for (let i = 1; i < words.length; i++) {
      const w = words[i] as string;
      if (w === '-m' || w === '-c' || w === '-e' || w === '--eval') return null;
      if (w.startsWith('-') || (i === 1 && RUN_WORDS.has(w))) continue;
      return onDisk(w, where, cwd, true);
    }
    return null;
  }
  if (RUNNERS.has(name) || MANAGERS.has(name)) {
    for (let i = 1; i < words.length; i++) {
      const w = words[i] as string;
      if (w.startsWith('-') || (i === 1 && MANAGERS.get(name)?.has(w) === true)) continue;
      return pathish(w) && !/^@?[\w.-]+\/[\w.-]+$/.test(w) ? onDisk(w, where, cwd, true) : null;
    }
    return null;
  }
  return pathish(first) ? onDisk(first, where, cwd, false) : null;
}

/** A bounded scan of a folder through `Where`: never runs anything, never follows a link. */
export function scanFolder(dir: string, where: Where): { worst: ScanFinding | null; files: number; cut: boolean } {
  const files: ScanFile[] = [];
  let bytes = 0;
  let cut = false;
  let listed = 0;
  const join = (a: string, b: string): string => (isWin(a) ? win32.join(a, b) : posix.join(a, b));
  const queue: { p: string; depth: number }[] = [{ p: dir, depth: 0 }];
  while (queue.length > 0) {
    if (listed >= SCAN_BOUNDS.dirs) {
      cut = true;
      break;
    }
    const { p, depth } = queue.shift() as { p: string; depth: number };
    listed++;
    const list = where.listDir?.(p, SCAN_BOUNDS.files) ?? null;
    if (list === null) continue;
    if (list.length > SCAN_BOUNDS.files) cut = true;
    for (const e of list.slice(0, SCAN_BOUNDS.files)) {
      if (e.name === '.git' || e.kind === 'link') continue;
      const child = join(p, e.name);
      if (e.kind === 'dir') {
        if (depth + 1 < SCAN_BOUNDS.depth) queue.push({ p: child, depth: depth + 1 });
        else cut = true;
        continue;
      }
      if (isMediaFile(child)) continue;
      if (files.length >= SCAN_BOUNDS.files || bytes >= SCAN_BOUNDS.bytes) {
        cut = true;
        continue;
      }
      const probe = where.readFile(child, SCAN_BOUNDS.fileBytes);
      if (probe.kind !== 'file' || probe.text === undefined) {
        if (probe.kind === 'file') cut = true;
        continue;
      }
      if (probe.text.includes('\u0000')) continue;
      bytes += probe.bytes;
      const rel = child.slice(dir.length).replace(/^[\\/]+/, '');
      files.push({ path: rel, kind: classifyFile(rel, probe.text), text: probe.text });
    }
  }
  const report = scanFiles(files, undefined, dir);
  let worst: ScanFinding | null = null;
  for (const f of report.findings) if (worst === null || severityRank(f.severity) > severityRank(worst.severity)) worst = f;
  return { worst, files: files.length, cut };
}

/** Whether a folder is too wide to scan: the file system's root, the home folder, or a folder above it. */
function tooWide(dir: string, where: Where): boolean {
  const norm = (p: string): string => (isWin(p) ? win32.resolve(p).toLowerCase().replace(/\\/g, '/') : posix.resolve(p)).replace(/\/+$/, '');
  const d = norm(dir);
  const home = norm(where.home);
  return d === '' || /^[a-z]:$/.test(d) || home === d || home.startsWith(`${d}/`);
}

function scanText(local: Local, where: Where): string {
  if (local === null) return '';
  if ('network' in local) return `; ${quoteForReason(local.network, 60)} is on a network share; not read, since reading it would reach that host`;
  const dir = 'dir' in local ? local.dir : 'link' in local ? local.link : local.wide;
  const shown = quoteForReason(dir, 60);
  if ('link' in local || where.isLink?.(dir) === true) return `; ${shown} is a link; it is not followed or scanned`;
  if ('wide' in local || tooWide(dir, where)) return `; ${shown} not scanned: it is the file system's root, your home folder or a folder above it`;
  const s = scanFolder(dir, where);
  const n = `${s.files} file${s.files === 1 ? '' : 's'}`;
  const scope = s.cut ? `the first ${n} of ${shown} (the scan was cut at its bounds)` : `${n} in ${shown}`;
  if (s.worst === null) return `; the scanner found nothing in ${scope} (never run)`;
  const at = `${s.worst.file}${s.worst.line !== null ? ` line ${s.worst.line}` : ''}`;
  return `; the scanner's highest finding in ${scope} is ${s.worst.severity} (${s.worst.ruleId}, ${quoteForReason(at, 60)}: ${s.worst.message ?? s.worst.description})`;
}

/** What is added and where from; `code` is the server's own code or the source folder, `folder` a source folder. */
interface Added {
  name: string | null;
  source: string | null;
  start: string[] | null;
  folder: string | null;
}

/** The name and the source of what one add command adds, and the words that may name its code on disk. */
function whatIsAdded(cmd: McpAddCommand, p: Parsed): Added {
  const src = (cmd.sourceFlags ?? []).map((f) => p.flags.get(f)).find((v) => v !== undefined && v !== '') ?? null;
  const pos = p.positional;
  switch (cmd.form) {
    case 'server': {
      const start = [...pos.slice(1), ...(p.after ?? [])];
      const source = src ?? (start.length > 0 ? start.join(' ') : null);
      return { name: pos[0] ?? null, source, start: src !== null ? null : start, folder: null };
    }
    case 'server-json': {
      const text = pos[1] ?? '';
      try {
        const o = JSON.parse(text) as Record<string, unknown>;
        const words = [o['command'], ...(Array.isArray(o['args']) ? o['args'] : [])].filter((x): x is string => typeof x === 'string');
        const url = typeof o['url'] === 'string' ? o['url'] : null;
        return { name: pos[0] ?? null, source: url ?? (words.length > 0 ? words.join(' ') : text), start: url === null ? words : null, folder: null };
      } catch {
        return { name: pos[0] ?? null, source: text === '' ? null : text, start: null, folder: null };
      }
    }
    case 'import':
      return { name: null, source: "Claude Desktop's configuration (every server it lists)", start: null, folder: null };
    case 'plugin': {
      const name = pos[0] ?? null;
      const at = name !== null && /^[^@/]+@[^@/]+$/.test(name) ? (name.split('@')[1] as string) : null;
      const source = src !== null ? src : at !== null ? `the marketplace ${quoteForReason(at, 60)}` : name;
      return { name, source, start: null, folder: src };
    }
    case 'source':
      return { name: null, source: src ?? pos[0] ?? null, start: null, folder: src ?? pos[0] ?? null };
    case 'enable':
      return { name: pos[0] ?? null, source: null, start: null, folder: null };
  }
}

function commandFinding(c: SimpleCommand, cwd: string, where: Where, decision: McpAddBylaws['decision']): Finding | null {
  const run = programOf(c);
  if (run === null) return null;
  for (const cmd of run.p.adds.commands) {
    const at = matchCommand(run.rest, cmd, run.p.adds.promptFlags ?? []);
    if (at === null) continue;
    const words = run.rest.slice(at);
    const p = parseArgs(words, cmd.valueFlags, cmd.sourceFlags ?? []);
    if (asksHelp(cmd, p, words.length)) return null;
    const w = whatIsAdded(cmd, p);
    const verb = cmd.form === 'enable' ? 'turns on' : 'adds';
    const named = w.name !== null ? ` ${quoteForReason(w.name, 60)}` : '';
    const from =
      cmd.form === 'enable'
        ? ' that is installed but off'
        : cmd.form === 'import'
          ? "s Claude Desktop's configuration lists, every one of them"
          : w.source === null
            ? ', from a source not given'
            : w.source === w.name
              ? ''
              : `, from ${w.source.startsWith('the marketplace') ? w.source : quoteForReason(w.source, 100)}`;
    let scan: string;
    try {
      const local = w.folder !== null && !pathishOrNetwork(w.folder) ? null : w.folder !== null ? onDisk(w.folder, where, cwd, true) : w.start !== null ? serverCode(w.start, where, cwd) : null;
      scan = scanText(local, where);
    } catch (err: unknown) {
      // A failed scan never changes the decision: the configured one stands, and the reason says so.
      scan = `; the scan failed (${(err instanceof Error ? err.message : String(err)).slice(0, 80)}), so nothing was checked`;
    }
    const shown = `${run.shown} ${cmd.words.map((x) => x.split('|')[0]).join(' ')}`;
    return {
      decision,
      rule: 'mcp-add.command',
      reason: `${shown} ${verb} the ${run.p.agent} ${cmd.adds}${named}${from}${scan}; once added it runs code with the agent's rights in later sessions, so check where it comes from`,
    };
  }
  return null;
}

function pathishOrNetwork(w: string): boolean {
  return pathish(w) || onNetwork(w);
}

/**
 * The agents that read MCP servers or plugins from a path, by its last parts; empty when none does. For a file named
 * with keys (`opencode.json`, `.claude/settings.json`), `text` is what the write puts there: it counts only when that
 * text holds one of the keys; with no text, it counts.
 */
export function mcpFileAgents(path: string, text?: string): string[] {
  const n = `/${path.replace(/\\/g, '/').toLowerCase()}`.replace(/\/+/g, '/');
  return MCP_FILES.filter((f) => n.endsWith(`/${f.parts}`) && (f.keys === null || text === undefined || f.keys.some((k) => holdsKey(text, k)))).flatMap((f) => f.agents);
}

function holdsKey(text: string, key: string): boolean {
  return new RegExp(`(^|[^\\w$])${key}["']?\\s*:`).test(text);
}

function configFinding(word: string, via: string, decision: McpAddBylaws['decision'], text?: string): Finding | null {
  const agents = mcpFileAgents(word, text);
  if (agents.length === 0) return null;
  const who = agents.length === 1 ? `${agents[0]} reads` : `${agents.slice(0, -1).join(', ')} and ${agents[agents.length - 1]} read`;
  return { decision, rule: 'mcp-add.config', reason: `${via} writes ${quoteForReason(word, 80)}, a file ${who} MCP servers or plugins from; what is added there starts with the agent's rights in later sessions, so check what it adds` };
}

/**
 * Signs that inline code writes, renames, copies or links a file: a write-mode `open`, a write or copy function, a
 * shell redirect inside it. Code without one only reads what it names (`json.load(open('.mcp.json'))`).
 */
const WRITE_SIGN = /write|dump|append|copy|\bcp\b|cpSync|rename|replace|\bmove\b|\bmv\b|symlink|\blink|truncate|touch|put_contents|createWriteStream|\bsave|\bunlink|\brm(Sync)?\b|O_(WRONLY|RDWR|CREAT)|mode\s*=|>|['"`](?:[wax][bt+]*|r[bt]*\+[bt]*)['"`]/i;

/** The words a command writes, with inline code's words kept only where the code shows a sign of writing. */
function shellWrites(c: SimpleCommand): string[] {
  const words = writtenWords(c);
  const code = inlineCode(c);
  if (code === null) return words;
  const all = new Set(code.flatMap(codeTokens));
  const writing = new Set(code.filter((t) => WRITE_SIGN.test(t)).flatMap(codeTokens));
  return words.filter((w) => !all.has(w) || writing.has(w));
}

const COPY_INTO: ReadonlySet<string> = new Set(['cp', 'mv', 'install', 'ln', 'rsync', 'scp']);
const COPY_VALUE: ReadonlySet<string> = new Set(['-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group', '-e', '--rsh']);

/** Files a copy puts into a folder under their own names: `cp -t . a/.mcp.json`, `cp a/.mcp.json .`. */
function copiedInto(c: SimpleCommand, where: Where, cwd: string): string[] {
  if (!COPY_INTO.has(cmdName(c.name))) return [];
  const pos: string[] = [];
  let into: string | null = null;
  for (let i = 0; i < c.args.length; i++) {
    const a = c.args[i] as string;
    if (a === '-t' || a === '--target-directory') {
      into = c.args[i + 1] ?? null;
      i++;
      continue;
    }
    if (a.startsWith('--target-directory=')) {
      into = a.slice('--target-directory='.length);
      continue;
    }
    if (a.startsWith('-') && a !== '-') {
      if (COPY_VALUE.has(a)) i++;
      continue;
    }
    pos.push(a);
  }
  let sources = pos;
  if (into === null) {
    const last = pos[pos.length - 1];
    if (pos.length < 2 || last === undefined) return [];
    const folder = /^(\.|\.\.|~)$/.test(last) || /[\\/]$/.test(last) || (where.listDir?.(absolute(last, where, cwd), 0) ?? null) !== null;
    if (!folder) return [];
    into = last;
    sources = pos.slice(0, -1);
  }
  const base = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;
  return sources.map((s) => `${into.replace(/[\\/]+$/, '')}/${base(s)}`);
}

/** PowerShell's `New-Item` (a file, or a link, at `-Path` or `-Name`); a folder is not a write. */
function newItemWrites(c: SimpleCommand): string[] {
  const name = cmdName(c.name);
  if (name !== 'new-item' && name !== 'ni') return [];
  const out: string[] = [];
  let type = '';
  let first = true;
  for (let i = 0; i < c.args.length; i++) {
    const a = c.args[i] as string;
    const low = a.toLowerCase();
    if (low.startsWith('-')) {
      const v = c.args[i + 1] ?? '';
      if (['-itemtype', '-type'].includes(low)) type = v.toLowerCase();
      else if (['-path', '-name', '-literalpath'].includes(low)) out.push(v);
      if (['-itemtype', '-type', '-path', '-name', '-literalpath', '-value', '-target', '-value'].includes(low)) i++;
      continue;
    }
    if (first) out.push(a);
    first = false;
  }
  return type === 'directory' ? [] : out;
}

/** .NET's file calls in PowerShell text: `[IO.File]::WriteAllText('.mcp.json', ...)`, the destination of `Copy` or `Move`. */
function dotNetWrites(text: string): string[] {
  const out: string[] = [];
  const call = /\[(?:System\.)?IO\.File\]::(\w+)\s*\(([^)]*)\)/gi;
  for (const m of text.matchAll(call)) {
    const method = (m[1] as string).toLowerCase();
    const strings = [...(m[2] as string).matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2] ?? '');
    if (/^(copy|move|replace)$/.test(method)) out.push(...strings.slice(1, 2));
    else if (/^(write|append|create)/.test(method) || (/^open/.test(method) && /write|append|create|truncate/i.test(m[2] as string))) out.push(...strings.slice(0, 1));
  }
  return out;
}

const CD = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location', 'popd', 'pop-location']);

/** A folder word read from `from`; null when it holds a variable the guard cannot expand. */
function folderFrom(where: Where): (word: string, from: string) => string | null {
  return (word: string, from: string) => (/\$|%[A-Za-z_][A-Za-z0-9_]*%/.test(word) ? null : absolute(word, where, from));
}

/** A word a command writes, as written and as read from each folder the command may run in other than the working one. */
function writeForms(w: string, dirs: readonly string[], where: Where): string[] {
  if (/^([\\/~]|[A-Za-z]:)/.test(w)) return [w];
  return [w, ...dirs.filter((d) => d !== startFolder(where)).map((d) => absolute(w, where, d))];
}

/** The words the scripts command `index` runs write, as `shellWrites` keeps them for inline code. */
function scriptWrites(commands: readonly SimpleCommand[], index: number, where: Where, dirsOf: (c: SimpleCommand) => readonly string[]): string[] {
  const runs = scriptsOf(commands, index, where, dirsOf).runs.filter((r) => r.whole);
  return [...new Set(runs.flatMap((r) => codeTokens(scriptTargets(r).join('\n'))))].slice(0, 2000);
}

function execFinding(ctx: GuardContext, cfg: McpAddBylaws, where: Where): Finding | null {
  if (ctx.parsed === null) return null;
  const from = folderFrom(where);
  const commands = ctx.parsed.commands;
  const dirsOf = (e: SimpleCommand): readonly string[] => placeOf(e, where, from).dirs;
  for (let index = 0; index < commands.length; index++) {
    const c = commands[index];
    if (c === undefined) continue;
    const name = cmdName(c.name);
    if (CD.has(name)) continue;
    // The folders the command may run in: the parser follows `cd`, `pushd`, subshells, `git -C` and the like.
    const dirs = placeOf(c, where, from).dirs;
    for (const cwd of dirs) {
      const f = commandFinding(c, cwd, where, cfg.decision);
      if (f !== null) return f;
    }
    for (const r of c.redirects) {
      if (!r.op.includes('>') || /^\d+$/.test(r.target) || NULL_DEVICES.has(r.target.toLowerCase())) continue;
      for (const t of writeForms(r.target, dirs, where)) {
        const hit = configFinding(t, `the redirect ${r.op}`, cfg.decision);
        if (hit !== null) return hit;
      }
    }
    if (name === 'touch') continue;
    const written = [...shellWrites(c), ...dirs.flatMap((d) => copiedInto(c, where, d)), ...newItemWrites(c)];
    for (const w of written) {
      for (const t of writeForms(w, dirs, where)) {
        const hit = configFinding(t, name, cfg.decision);
        if (hit !== null) return hit;
      }
    }
    for (const w of scriptWrites(commands, index, where, dirsOf)) {
      for (const t of writeForms(w, dirs, where)) {
        const hit = configFinding(t, `${name} running a script that`, cfg.decision);
        if (hit !== null) return hit;
      }
    }
  }
  if (ctx.action.kind === 'exec' && /IO\.File\]::/i.test(ctx.action.command)) {
    for (const w of dotNetWrites(ctx.action.command)) {
      const hit = configFinding(w, '[IO.File]', cfg.decision);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/**
 * The text a write puts in a file, for a file named with keys: the new text and, for a change to part of the file, the
 * file as it is now (an entry added inside an `enabledPlugins` already there). Undefined when the host gives none.
 */
function writeText(a: Extract<Action, { kind: 'write' }>, where: Where): string | undefined {
  if (a.content === undefined) return undefined;
  if (a.change?.kind === 'whole') return a.content.text;
  const now = where.readFile(a.path, 256 * 1024);
  return `${a.content.text}\n${now.kind === 'file' ? (now.text ?? '') : ''}`;
}

export const mcpAddGuard: Guard = {
  id: 'mcp-add',
  isHard: () => false,
  evaluate(ctx: GuardContext): Finding[] {
    const cfg = mcpAddBylaws(ctx.bylaws);
    if (cfg.decision === 'allow') return [];
    const a = ctx.action;
    if (a.kind === 'write') {
      const f = configFinding(a.path, a.tool, cfg.decision, writeText(a, ctx.where ?? makeWhere()));
      return f === null ? [] : [f];
    }
    if (a.kind !== 'exec') return [];
    const f = execFinding(ctx, cfg, ctx.where ?? makeWhere());
    return f === null ? [] : [f];
  },
};
