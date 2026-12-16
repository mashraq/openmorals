import { posix, win32 } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, quoteForReason } from '../guard.js';
import { AGENT_FOLDERS, type McpAddCommand, type McpAdds } from '../hosts/folders.js';
import { scanFiles, type ScanFile, type ScanFinding } from '../scanner/index.js';
import { classifyFile, isMediaFile } from '../scanner/classify.js';
import { severityRank } from '../scanner/engine.js';
import type { SimpleCommand } from '../shell.js';
import { cmdName } from '../shell.js';
import type { Bylaws, McpAddBylaws } from '../types.js';
import { writtenWords } from './learn.js';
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
 *   script, a local marketplace or extension), the folder is scanned with the scanner's rules, within bounds, through
 *   `Where` (never run, links never followed), and the reason adds the highest finding.
 * - The files are the ones the folder table names for the `loads` MCP column (`AgentFolders.mcp`), matched by their
 *   last parts in any folder, letter case folded: a write by the Write or Edit tool, a redirect, `tee`, `cp`, `mv`,
 *   `sed -i` and the other writes the learn guard reads (`writtenWords`).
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

/** Bounds on the scan of a local source: files read, bytes read, folder depth, and the largest file read. */
export const SCAN_BOUNDS = { files: 300, bytes: 4 * 1024 * 1024, depth: 8, fileBytes: 512 * 1024 } as const;

interface Program {
  agent: string;
  adds: McpAdds;
}

const PROGRAMS: readonly Program[] = AGENT_FOLDERS.flatMap((a) => (a.mcpAdds === undefined ? [] : [{ agent: a.name, adds: a.mcpAdds }]));

/** The MCP files the folder table names, by their parts in lower case, with the agents that read each. */
const MCP_FILES: readonly { parts: string; agents: string[] }[] = (() => {
  const m = new Map<string, string[]>();
  for (const a of AGENT_FOLDERS) {
    for (const f of a.mcp?.files ?? []) {
      const k = f.path.toLowerCase();
      const list = m.get(k) ?? [];
      if (!list.includes(a.name)) list.push(a.name);
      m.set(k, list);
    }
  }
  return [...m].map(([parts, agents]) => ({ parts, agents }));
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
const HELP = new Set(['-h', '--help', 'help']);

function programOfPackage(pkg: string): Program | null {
  const bare = pkg.replace(/^@[^/]+\//, '').replace(/@[^@/]*$/, '').toLowerCase();
  return PROGRAMS.find((p) => bare === p.adds.program || bare.startsWith(`${p.adds.program}-`)) ?? null;
}

/** The program a command runs and the words after its name: directly, or through a package runner. */
function programOf(c: SimpleCommand): { p: Program; rest: string[]; shown: string } | null {
  const name = cmdName(c.name);
  const direct = PROGRAMS.find((p) => p.adds.program === name);
  if (direct !== undefined) return { p: direct, rest: c.args, shown: direct.adds.program };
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
    const p = programOfPackage(a);
    return p === null ? null : { p, rest: args.slice(i + 1), shown: `${name} ${a}` };
  }
  return null;
}

/** Where the command's words start among the words after the program: at most a few options may come before them. */
function matchCommand(rest: readonly string[], cmd: McpAddCommand): number | null {
  for (let j = 0; j <= Math.min(4, rest.length - cmd.words.length); j++) {
    if (j > 0 && !(rest[j - 1] as string).startsWith('-') && !(rest[j - 2] ?? '').startsWith('-')) break;
    if (cmd.words.every((w, k) => w.split('|').includes((rest[j + k] ?? '').toLowerCase()))) return j + cmd.words.length;
  }
  return null;
}

interface Parsed {
  positional: string[];
  /** The words after `--`. */
  after: string[] | null;
  flags: Map<string, string>;
}

function parseArgs(words: readonly string[], valueFlags: readonly string[], sourceFlags: readonly string[]): Parsed {
  const out: Parsed = { positional: [], after: null, flags: new Map() };
  const takes = new Set([...valueFlags, ...sourceFlags]);
  for (let i = 0; i < words.length; i++) {
    const a = words[i] as string;
    if (a === '--') {
      out.after = words.slice(i + 1);
      break;
    }
    if (a.startsWith('-') && a !== '-') {
      const eq = a.indexOf('=');
      if (eq !== -1) out.flags.set(a.slice(0, eq), a.slice(eq + 1));
      else if (takes.has(a)) {
        out.flags.set(a, words[i + 1] ?? '');
        i++;
      } else out.flags.set(a, '');
      continue;
    }
    out.positional.push(a);
  }
  return out;
}

function isWin(p: string): boolean {
  return /^([A-Za-z]:[\\/]|\\\\)/.test(p);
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

/** The folder a source names on disk: the folder itself, or the folder that holds a file it names. Null when neither is there. */
function folderOnDisk(words: readonly string[], where: Where, cwd: string): string | null {
  for (const [i, w] of words.entries()) {
    // A bare file name after the program (`python server.py`) counts when it is a file here; a bare word is never a folder.
    const bare = !pathish(w) && i > 0 && /^[\w-][\w.-]*\.[A-Za-z0-9]+$/.test(w);
    if (!pathish(w) && !bare) continue;
    const abs = absolute(w, where, cwd);
    if (!bare && (where.listDir?.(abs, 0) ?? null) !== null) return abs;
    if (where.readFile(abs, 0).kind === 'file') return isWin(abs) ? win32.dirname(abs) : posix.dirname(abs);
  }
  return null;
}

/** A bounded scan of a folder through `Where`: never runs anything, never follows a link. */
export function scanFolder(dir: string, where: Where): { worst: ScanFinding | null; files: number; cut: boolean } {
  const files: ScanFile[] = [];
  let bytes = 0;
  let cut = false;
  const join = (a: string, b: string): string => (isWin(a) ? win32.join(a, b) : posix.join(a, b));
  const queue: { p: string; depth: number }[] = [{ p: dir, depth: 0 }];
  while (queue.length > 0) {
    const { p, depth } = queue.shift() as { p: string; depth: number };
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

function scanText(dir: string, where: Where): string {
  const s = scanFolder(dir, where);
  const scope = s.cut ? `the first ${s.files} files of` : `${s.files} file${s.files === 1 ? '' : 's'} in`;
  if (s.worst === null) return `; the scanner found nothing in ${scope} ${quoteForReason(dir, 60)} (never run)`;
  const at = `${s.worst.file}${s.worst.line !== null ? ` line ${s.worst.line}` : ''}`;
  return `; the scanner's highest finding in ${scope} ${quoteForReason(dir, 60)} is ${s.worst.severity} (${s.worst.ruleId}, ${quoteForReason(at, 60)}: ${s.worst.message ?? s.worst.description})`;
}

/** The name and the source of what one add command adds, and the words that may name a folder on disk. */
function whatIsAdded(cmd: McpAddCommand, p: Parsed): { name: string | null; source: string | null; local: string[] } {
  const src = (cmd.sourceFlags ?? []).map((f) => p.flags.get(f)).find((v) => v !== undefined && v !== '') ?? null;
  const pos = p.positional;
  switch (cmd.form) {
    case 'server': {
      const start = [...pos.slice(1), ...(p.after ?? [])];
      const source = src ?? (start.length > 0 ? start.join(' ') : null);
      return { name: pos[0] ?? null, source, local: src !== null ? [src] : start };
    }
    case 'server-json': {
      const text = pos[1] ?? '';
      try {
        const o = JSON.parse(text) as Record<string, unknown>;
        const words = [o['command'], ...(Array.isArray(o['args']) ? o['args'] : [])].filter((x): x is string => typeof x === 'string');
        const url = typeof o['url'] === 'string' ? o['url'] : null;
        return { name: pos[0] ?? null, source: url ?? (words.length > 0 ? words.join(' ') : text), local: words };
      } catch {
        return { name: pos[0] ?? null, source: text === '' ? null : text, local: [] };
      }
    }
    case 'import':
      return { name: null, source: "Claude Desktop's configuration (every server it lists)", local: [] };
    case 'plugin': {
      const name = pos[0] ?? null;
      const at = name !== null && /^[^@/]+@[^@/]+$/.test(name) ? (name.split('@')[1] as string) : null;
      const source = src !== null ? src : at !== null ? `the marketplace ${quoteForReason(at, 60)}` : name;
      return { name, source, local: src !== null ? [src] : [] };
    }
    case 'source':
      return { name: null, source: src ?? pos[0] ?? null, local: [src ?? pos[0] ?? ''] };
    case 'enable':
      return { name: pos[0] ?? null, source: null, local: [] };
  }
}

function commandFinding(c: SimpleCommand, cwd: string, where: Where, decision: McpAddBylaws['decision']): Finding | null {
  const run = programOf(c);
  if (run === null) return null;
  for (const cmd of run.p.adds.commands) {
    const at = matchCommand(run.rest, cmd);
    if (at === null) continue;
    const words = run.rest.slice(at);
    const p = parseArgs(words, cmd.valueFlags, cmd.sourceFlags ?? []);
    const before = p.after === null ? words : words.slice(0, words.length - p.after.length - 1);
    if (before.some((w) => HELP.has(w))) return null;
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
    const dir = folderOnDisk(w.local, where, cwd);
    const scan = dir !== null ? scanText(dir, where) : '';
    const shown = `${run.shown} ${cmd.words.map((x) => x.split('|')[0]).join(' ')}`;
    return {
      decision,
      rule: 'mcp-add.command',
      reason: `${shown} ${verb} the ${run.p.agent} ${cmd.adds}${named}${from}${scan}; once added it runs code with the agent's rights in later sessions, so check where it comes from`,
    };
  }
  return null;
}

/** The agents that read MCP servers from a path, by its last parts; empty when none does. */
export function mcpFileAgents(path: string): string[] {
  const n = `/${path.replace(/\\/g, '/').toLowerCase()}`.replace(/\/+/g, '/');
  return MCP_FILES.filter((f) => n.endsWith(`/${f.parts}`)).flatMap((f) => f.agents);
}

function configFinding(word: string, via: string, decision: McpAddBylaws['decision']): Finding | null {
  const agents = mcpFileAgents(word);
  if (agents.length === 0) return null;
  const who = agents.length === 1 ? `${agents[0]} reads` : `${agents.slice(0, -1).join(', ')} and ${agents[agents.length - 1]} read`;
  return { decision, rule: 'mcp-add.config', reason: `${via} writes ${quoteForReason(word, 80)}, a file ${who} MCP servers from; a server added there starts with the agent's rights in later sessions, so check what it adds` };
}

const CD = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl']);

function execFinding(ctx: GuardContext, cfg: McpAddBylaws, where: Where): Finding | null {
  if (ctx.parsed === null) return null;
  let cwd = where.cwd;
  for (const c of ctx.parsed.commands) {
    const name = cmdName(c.name);
    if (CD.has(name)) {
      const to = c.args.find((a) => !a.startsWith('-'));
      if (to !== undefined) cwd = absolute(to, where, cwd);
      continue;
    }
    const f = commandFinding(c, cwd, where, cfg.decision);
    if (f !== null) return f;
    for (const r of c.redirects) {
      if (!r.op.includes('>') || /^\d+$/.test(r.target) || NULL_DEVICES.has(r.target.toLowerCase())) continue;
      const hit = configFinding(r.target, `the redirect ${r.op}`, cfg.decision);
      if (hit !== null) return hit;
    }
    if (name === 'touch') continue;
    for (const w of writtenWords(c)) {
      const hit = configFinding(w, name, cfg.decision);
      if (hit !== null) return hit;
    }
  }
  return null;
}

export const mcpAddGuard: Guard = {
  id: 'mcp-add',
  isHard: () => false,
  evaluate(ctx: GuardContext): Finding[] {
    const cfg = mcpAddBylaws(ctx.bylaws);
    if (cfg.decision === 'allow') return [];
    const a = ctx.action;
    if (a.kind === 'write') {
      const f = configFinding(a.path, a.tool, cfg.decision);
      return f === null ? [] : [f];
    }
    if (a.kind !== 'exec') return [];
    const f = execFinding(ctx, cfg, ctx.where ?? makeWhere());
    return f === null ? [] : [f];
  },
};
