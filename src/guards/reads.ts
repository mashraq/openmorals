import { isAbsolute, posix, resolve, win32 } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, quoteForReason } from '../guard.js';
import { claudeKeyOf, claudeMemoryKey, claudeProjectKey } from '../hosts/claude-key.js';
import { AGENT_FOLDERS } from '../hosts/folders.js';
import type { SimpleCommand } from '../shell.js';
import { cmdName } from '../shell.js';
import type { Action, Bylaws, Decision, ReadsBylaws } from '../types.js';

/**
 * The reads guard: an agent's read of another project's Claude Code folder asks (`reads.other-project`). Claude Code
 * keeps every project's session transcripts and auto memory under one folder, `<config>/projects/<key>/`, and every
 * project's typed prompts in `<config>/history.jsonl` (Claude Code's pages, read 16 Dec 2026: sessions.md, memory.md,
 * claude-directory.md). Nothing but the key keeps one project's words out of another project's session.
 *
 * It is not a wall. It sees the agent's own tool calls and the words of its shell commands; it does not see what a
 * program reads once started, a path built inside code, an MCP server's own reads, or what the host loads by itself.
 *
 * - This project's key: from the folder that holds the hook's `transcript_path`, else `CLAUDE_CODE_PROJECT_DIR_NAME`,
 *   else the session's start folder (`src/hosts/claude-key.ts`). Never the call's working folder, never git. The key
 *   of the memory that session loads (one per git repository) is also this project's: its start folder is the working
 *   folder or a folder above it whose key is the transcript's (checked, so a `cd` elsewhere names nothing), and the
 *   repository's top is found by an lstat of `.git` in it and each folder above. No key: every project's folder asks.
 * - Every word of a shell command counts (not a list of readers), and each word is read as written, with `~` and folder
 *   variables expanded, made absolute from the folder a `cd` before it moved to, and resolved through links.
 * - A folder above the projects folder (the config folder, the home folder, `/`) asks when the command or tool reads
 *   every file below it (a search, `find`, `tar`, a recursive copy or listing), except `rg` and `fd` without their
 *   hidden-folder flags when a hidden folder lies between, since they never enter it. A one-level listing does not ask.
 *
 * The same handling covers the OpenMorals store, `<openmorals config>/store/` (`reads.store`): the skills and
 * instructions of every domain kept by `openmorals-team store`. Reading `store-record.json` beside it is not asked about.
 */

export function defaultReadsBylaws(): ReadsBylaws {
  return { cross_project_reads: 'ask', store_reads: 'ask' };
}

export function readsBylaws(b: Bylaws): ReadsBylaws {
  return b.guards.reads ?? defaultReadsBylaws();
}

/** The store folder's name inside the OpenMorals config folder (Team's `STORE_DIR`). */
export const STORE_FOLDER = 'store';

const GLOB = /[*?[]/;
const WIN_ABS = /^([A-Za-z]:[\\/]|\\\\)/;
const VAR = /\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)|%([A-Za-z_][A-Za-z0-9_]*)%/g;
/** Link resolutions one decision may spend; past it words are judged as written. */
const MAX_LINKS = 256;

/** The config folder and projects folder names, from the folder table's keyed memory row (`.claude/projects/*\/memory`). */
const CLAUDE_ROW = AGENT_FOLDERS.find((a) => a.memory.some((m) => m.projectKey?.rule === 'claude-code'));
const KEYED = CLAUDE_ROW?.memory.find((m) => m.projectKey?.rule === 'claude-code')?.path.split('/') ?? [];
const CONFIG_NAME = (KEYED[0] ?? '').toLowerCase();
const PROJECTS_NAME = (KEYED[1] ?? '').toLowerCase();
const EVERY_PROJECT: readonly string[] = CLAUDE_ROW?.everyProject?.files ?? [];

function isWin(p: string): boolean {
  return WIN_ABS.test(p);
}

/** One canonical spelling: forward slashes, no `.`/`..`/doubled or trailing slashes, `/proc/<x>/root` taken off, folded when the disk folds. */
function canon(p: string, fold: boolean): string {
  let n = posix.normalize(p.replace(/\\/g, '/'));
  n = n.replace(/^\/proc\/(self|thread-self|\d+)\/root(?=\/|$)/, '') || '/';
  if (n.length > 1) n = n.replace(/\/+$/, '');
  return fold ? n.toLowerCase() : n;
}

function partsOf(p: string): string[] {
  return p.split('/').filter((x) => x !== '');
}

interface Root {
  kind: 'projects' | 'history' | 'store';
  parts: string[];
  shown: string;
}

interface Own {
  keys: Set<string> | null;
  shown: string;
}

interface Scope {
  where: Where;
  fold: boolean;
  roots: Root[];
  cfg: ReadsBylaws;
  links: { left: number };
  own: Own | null;
}

function expand(word: string, where: Where): string {
  const t = /^~(?=$|[/\\])/.test(word) ? `${where.home}${word.slice(1)}` : word;
  return t.replace(VAR, (m: string, a?: string, b?: string, c?: string, d?: string) => where.vars[(a ?? b ?? c ?? d ?? '').toLowerCase()] ?? m);
}

function stripQuotes(s: string): string {
  return s.replace(/^["']+|["']+$/g, '');
}

/** The forms a word may name: as written, expanded, made absolute from `base`, and resolved through links. */
function formsOf(word: string, base: string, s: Scope): string[] {
  const raw = stripQuotes(word);
  if (raw === '' || raw.length > 4096 || /[\r\n\0]/.test(raw) || raw.includes('://')) return [];
  const ex = expand(raw, s.where);
  const win = isWin(ex) || isWin(base);
  const abs = isWin(ex) || isAbsolute(ex) ? ex : win ? win32.resolve(base, ex) : resolve(base, ex);
  const out = new Set<string>([canon(abs, s.fold || win)]);
  if (!win && !GLOB.test(abs) && s.links.left-- > 0) out.add(canon(s.where.realpath(abs), s.fold));
  return [...out];
}

function globPart(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] as string;
    if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end === -1) re += '\\[';
      else {
        re += `[${pattern.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else re += ch.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function partMatches(pattern: string, name: string, dotGlob: boolean): boolean {
  if (!GLOB.test(pattern)) return pattern === name;
  if (!dotGlob && name.startsWith('.') && !pattern.startsWith('.')) return false;
  return globPart(pattern).test(name);
}

type Relation = { how: 'inside'; rest: string[] } | { how: 'equal' } | { how: 'above'; hidden: boolean } | null;

/** How a path (whose parts may be patterns) stands to a guarded root: inside it, the root itself, a folder above it, or none. */
function relate(form: string[], root: string[], dotGlob: boolean): Relation {
  for (let i = 0; i < form.length; i++) {
    const f = form[i] as string;
    if (f === '**') return { how: 'inside', rest: ['**'] };
    if (i >= root.length) return { how: 'inside', rest: form.slice(i) };
    if (!partMatches(f, root[i] as string, dotGlob)) return null;
  }
  if (form.length === root.length) return { how: 'equal' };
  return { how: 'above', hidden: root.slice(form.length).some((p) => p.startsWith('.')) };
}

/** This project's keys: the transcript's (or pinned, or start folder's) and that of the memory its session loads. */
function ownKeys(s: Scope): Own {
  if (s.own !== null) return s.own;
  const w = s.where;
  const env = w.claudeEnv ?? {};
  const start = w.startFolder;
  const fold = (k: string): string => (s.fold || isWin(start ?? '') || isWin(w.cwd) ? k.toLowerCase() : k);
  let own: Own;
  if (start !== undefined && isWin(start) && process.platform !== 'win32' && w.transcriptPath === undefined) {
    // A Windows start folder judged on another system (a case row): its key, without the repository lookup.
    const k = claudeKeyOf(start);
    own = k === null ? { keys: null, shown: 'its key is too long to work out' } : { keys: new Set([fold(k)]), shown: k };
  } else {
    const pk = claudeProjectKey({ transcriptPath: w.transcriptPath ?? null, startFolder: start ?? null, home: w.home, env });
    if (!pk.ok) own = { keys: null, shown: `which project this session belongs to is not known: ${pk.why}` };
    else {
      const keys = new Set([fold(pk.key)]);
      // A start folder counts only when it is the transcript's: a cd elsewhere names nothing.
      let from = start !== undefined && (pk.from !== 'transcript' || claudeKeyOf(start) === pk.key) ? start : undefined;
      if (from === undefined && pk.from === 'transcript') {
        // The start folder is the working folder or one above it whose key is the transcript's; a cd elsewhere matches none.
        for (let at = w.cwd; ; at = posix.dirname(at)) {
          if (claudeKeyOf(at) === pk.key) {
            from = at;
            break;
          }
          if (posix.dirname(at) === at) break;
        }
      }
      const mk = claudeMemoryKey({ startFolder: from ?? null, home: w.home, env, gitEntry: w.gitEntry ?? (() => 'unknown') });
      if (mk.ok) keys.add(fold(mk.key));
      own = { keys, shown: [...new Set([pk.key, ...(mk.ok ? [mk.key] : [])])].join(' and ') };
    }
  }
  s.own = own;
  return own;
}

function scopeOf(where: Where, cfg: ReadsBylaws): Scope {
  const fold = process.platform === 'win32' || process.platform === 'darwin';
  const s: Scope = { where, fold, roots: [], cfg, links: { left: MAX_LINKS }, own: null };
  const add = (kind: Root['kind'], p: string): void => {
    for (const q of new Set([p, where.realpath(p)])) {
      const parts = partsOf(canon(q, fold));
      if (!s.roots.some((r) => r.kind === kind && r.parts.join('/') === parts.join('/'))) s.roots.push({ kind, parts, shown: p });
    }
  };
  if (CONFIG_NAME !== '' && cfg.cross_project_reads !== 'allow') {
    const env = where.claudeEnv ?? {};
    const places = [claudeProjectKey({ home: where.home, env: {} }), claudeProjectKey({ home: where.home, env })];
    for (const pl of places) {
      if (!isAbsolute(pl.config)) continue;
      add('projects', pl.projects);
      for (const f of EVERY_PROJECT) {
        const fp = f.split('/');
        add('history', (fp[0] ?? '').toLowerCase() === CONFIG_NAME ? posix.join(pl.config, ...fp.slice(1)) : posix.join(where.home, ...fp));
      }
    }
  }
  // After Claude Code's roots, so a search of the home folder names another project's folder first.
  if (cfg.store_reads !== 'allow') add('store', posix.join(where.configDir, STORE_FOLDER));
  return s;
}

/** The guarded roots one form names by its own parts: any `<config>/projects` and `<config>/history.jsonl` run in it (another home, a config folder elsewhere). */
function runRoots(form: string[], s: Scope): Root[] {
  if (CONFIG_NAME === '' || s.cfg.cross_project_reads === 'allow') return [];
  const out: Root[] = [];
  const lower = form.map((p) => p.toLowerCase());
  for (let i = 0; i + 1 < form.length; i++) {
    if (lower[i] !== CONFIG_NAME) continue;
    if (lower[i + 1] === PROJECTS_NAME) out.push({ kind: 'projects', parts: form.slice(0, i + 2), shown: `/${form.slice(0, i + 2).join('/')}` });
    for (const f of EVERY_PROJECT) {
      const fp = f.toLowerCase().split('/');
      if ((fp[0] ?? '') === CONFIG_NAME && fp.slice(1).every((x, j) => lower[i + 1 + j] === x) && i + fp.length === form.length) out.push({ kind: 'history', parts: form.slice(0, i + fp.length), shown: `/${form.join('/')}` });
    }
  }
  return out;
}

type How = 'reads' | 'searches' | 'lists';

interface Hit {
  root: Root;
  /** The other project's key, a pattern in its place, or null for the root itself or a folder above it. */
  key: string | null;
  pattern: boolean;
  above: boolean;
}

/**
 * What one form reaches. `descends`: the reader reads every file below a folder it is given (a search, a recursive copy).
 * `hiddenSkip`: it does not enter hidden folders (`rg`, `fd` without their flags).
 */
function hitOf(form: string, s: Scope, descends: boolean, hiddenSkip: boolean, dotGlob: boolean): Hit | null {
  const parts = partsOf(form);
  const roots = [...s.roots, ...runRoots(parts, s)];
  for (const root of roots) {
    const r = relate(parts, root.parts, dotGlob);
    if (r === null) continue;
    if (r.how === 'above') {
      if (!descends || (hiddenSkip && r.hidden)) continue;
      return { root, key: null, pattern: false, above: true };
    }
    if (root.kind !== 'projects' || r.how === 'equal') return { root, key: null, pattern: false, above: false };
    const key = r.rest[0] as string;
    const pattern = GLOB.test(key);
    if (!pattern) {
      const own = ownKeys(s);
      if (own.keys !== null && own.keys.has(s.fold || isWin(form) ? key.toLowerCase() : key)) continue;
    }
    return { root, key, pattern, above: false };
  }
  return null;
}

function decisionFor(h: Hit, s: Scope): Decision {
  return h.root.kind === 'store' ? s.cfg.store_reads : s.cfg.cross_project_reads;
}

function findingOf(h: Hit, via: string, how: How, word: string, s: Scope): Finding {
  const decision = decisionFor(h, s);
  const shown = quoteForReason(word, 80);
  if (h.root.kind === 'store') {
    const reason = decision === 'deny' ? `${via} reads the OpenMorals store` : `${via} ${how} ${shown}, ${h.above ? `a folder that holds the OpenMorals store (${h.root.shown}), and reads every file below it` : `in the OpenMorals store (${h.root.shown})`}, which keeps every domain's skills and instructions, not only those placed for this project; check this session should see them`;
    return { decision, rule: 'reads.store', reason };
  }
  if (decision === 'deny') return { decision, rule: 'reads.other-project', reason: `${via} reads another project's folder` };
  const own = ownKeys(s);
  const mine = own.keys === null ? own.shown : `this project's key is ${own.shown}`;
  let what: string;
  if (h.root.kind === 'history') what = `Claude Code's prompt history, which holds the prompts typed in every project`;
  else if (h.above) what = `a folder that holds every project's Claude Code folder (${h.root.shown}), and reads every file below it`;
  else if (h.key === null) what = `the folder that holds every project's Claude Code folder, so it reaches other projects' transcripts and memory`;
  else if (h.pattern) what = `with a pattern in place of the project key (${quoteForReason(h.key, 40)}), which matches other projects' Claude Code folders`;
  else what = `in the Claude Code folder of another project (${quoteForReason(h.key, 60)}), which holds its transcripts and memory`;
  return { decision, rule: 'reads.other-project', reason: `${via} ${how} ${shown}, ${what}; ${mine}. Check this session should see that project's words` };
}

/** Read tools that return file names only. */
const LIST_TOOLS: ReadonlySet<string> = new Set(['ls', 'list_directory', 'list']);
/** Read tools that read every file below the folder they are given. */
const SEARCH_TOOLS: ReadonlySet<string> = new Set(['grep', 'grep_search', 'search_file_content', 'search']);
const GLOB_TOOLS: ReadonlySet<string> = new Set(['glob']);

function readFinding(path: string, tool: string, s: Scope): Finding | null {
  const t = tool.toLowerCase();
  const search = SEARCH_TOOLS.has(t);
  let word = path;
  if (search) {
    // A search tool's glob filters file names at every depth: the search reads all below the folder before it.
    const bits = path.replace(/\\/g, '/').split('/');
    const at = bits.findIndex((b) => GLOB.test(b));
    if (at !== -1) word = bits.slice(0, at).join('/') || (path.startsWith('/') ? '/' : '.');
  }
  if (word === '') word = '.';
  const how: How = search ? 'searches' : LIST_TOOLS.has(t) || GLOB_TOOLS.has(t) ? 'lists' : 'reads';
  for (const f of formsOf(word, s.where.cwd, s)) {
    const h = hitOf(f, s, search, false, true);
    if (h !== null && decisionFor(h, s) !== 'allow') return findingOf(h, tool, how, path, s);
  }
  return null;
}

const CD: ReadonlySet<string> = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl', 'push-location']);
const ALWAYS_DESCEND: ReadonlySet<string> = new Set(['find', 'gfind', 'tar', 'bsdtar', 'gtar', 'tree', 'rg', 'ag', 'ack', 'fd', 'fdfind', '7z', '7za', 'robocopy', 'xcopy']);
const HIDDEN_SKIPPERS: ReadonlySet<string> = new Set(['rg', 'fd', 'fdfind']);
const INLINE = /^(python|py|node|nodejs|perl|ruby|php|bun|deno|lua|osascript)[\d.]*$/;
const GREPS: ReadonlySet<string> = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'ugrep', 'findstr']);
const LISTERS: ReadonlySet<string> = new Set(['ls', 'dir', 'gci', 'get-childitem', 'gls', 'exa', 'eza', 'lsd']);
const COPIERS: ReadonlySet<string> = new Set(['cp', 'gcp', 'scp', 'rsync', 'copy-item', 'cpi', 'copy', 'zip', 'diff', 'rclone']);

function hasShort(args: readonly string[], letters: RegExp): boolean {
  return args.some((a) => /^-[A-Za-z.]+$/.test(a) && letters.test(a.slice(1)));
}

/** Whether a command reads every file below a folder it names. */
function descends(name: string, args: readonly string[]): boolean {
  const lower = args.map((a) => a.toLowerCase());
  if (ALWAYS_DESCEND.has(name)) return true;
  if (name === 'du') return !hasShort(args, /s/) && !lower.some((a) => a === '--summarize' || /^--max-depth=0$/.test(a) || a === '-d0');
  if (GREPS.has(name)) return hasShort(args, /[rR]/) || lower.some((a) => a === '--recursive' || a === '--dereference-recursive' || a === '/s' || a.startsWith('--directories=recurse')) || (args.includes('-d') && args[args.indexOf('-d') + 1] === 'recurse');
  if (LISTERS.has(name)) return hasShort(args, /R/) || lower.some((a) => a === '--recursive' || a === '-recurse' || a === '/s' || a === '--tree');
  if (COPIERS.has(name)) return hasShort(args, /[rRa]/) || lower.some((a) => a === '--recursive' || a === '--archive' || a === '-recurse' || a === '/s');
  return false;
}

const TARS: ReadonlySet<string> = new Set(['tar', 'bsdtar', 'gtar']);
const INTO_LAST: ReadonlySet<string> = new Set(['cp', 'gcp', 'scp', 'rsync', 'copy-item', 'cpi', 'copy', 'rclone', 'robocopy', 'xcopy']);

/** A tar that unpacks: it writes below its folder, and reads only the archive. */
function unpacks(name: string, args: readonly string[]): boolean {
  if (!TARS.has(name)) return false;
  const first = args[0] ?? '';
  return args.some((a) => a === '--extract' || a === '--get' || (/^-[A-Za-z]+$/.test(a) && a.includes('x'))) || (/^[A-Za-z]+$/.test(first) && first.includes('x'));
}

/** The word a copy or an archive writes into, which it does not read: the last folder of cp, rsync and the like (or -t's), zip's archive. */
function intoWord(name: string, args: readonly string[]): string | null {
  const pos = args.filter((a) => !(a.startsWith('-') && a !== '-'));
  if (INTO_LAST.has(name)) {
    const t = args.findIndex((a) => a === '-t' || a === '--target-directory' || a === '-destination');
    if (t !== -1) return args[t + 1] ?? null;
    const eq = args.find((a) => a.startsWith('--target-directory='));
    if (eq !== undefined) return eq.slice('--target-directory='.length);
    return pos.length > 1 ? (pos[pos.length - 1] as string) : null;
  }
  if (name === 'zip') return pos[0] ?? null;
  return null;
}

/** rg or fd told to enter hidden folders or ignored files. */
function entersHidden(name: string, args: readonly string[]): boolean {
  const lower = args.map((a) => a.toLowerCase());
  if (lower.some((a) => a === '--hidden' || a === '--unrestricted' || a.startsWith('--no-ignore'))) return true;
  return name === 'rg' ? hasShort(args, /[u.]/) : hasShort(args, /[HuI]/);
}

/** The parts of a word that may be paths: the word, then the pieces between quotes, spaces, brackets and `=`. */
function pieces(word: string): string[] {
  const parts = word.split(/[\s'"`,;()[\]{}<>|&=+]+/).filter((x) => x !== '' && x !== word);
  return [word, ...parts];
}

function cdTarget(c: SimpleCommand, base: string, s: Scope): string | null {
  const dirs = c.args.map(stripQuotes).filter((a, i, all) => !a.startsWith('-') || (i > 0 && /^-(path|literalpath)$/i.test(all[i - 1] ?? '')));
  const d = dirs[0];
  if (d === undefined || d === '-' || d === '') return null;
  const ex = expand(d, s.where);
  if (isWin(ex) || isAbsolute(ex)) return ex;
  return isWin(base) ? win32.resolve(base, ex) : resolve(base, ex);
}

function execFinding(ctx: GuardContext, s: Scope): Finding | null {
  if (ctx.parsed === null) return null;
  let base = s.where.cwd;
  for (const c of ctx.parsed.commands) {
    const name = cmdName(c.name);
    if (CD.has(name)) {
      const to = cdTarget(c, base, s);
      if (to !== null) base = to;
      continue;
    }
    const down = descends(name, c.args) && !unpacks(name, c.args);
    // A copy's destination is written, not read: it counts only when it is in a guarded folder, never as a folder above one.
    const into = intoWord(name, c.args);
    const skipHidden = HIDDEN_SKIPPERS.has(name) && !entersHidden(name, c.args);
    const words: string[] = [c.name];
    for (const a of c.args) {
      if (a.startsWith('-') && a !== '-') {
        const eq = a.indexOf('=');
        if (eq !== -1) words.push(a.slice(eq + 1));
        continue;
      }
      words.push(a);
    }
    for (const r of c.redirects) if (!/^\d+$/.test(r.target)) words.push(r.target);
    // A search with no folder named reads the folder it runs in.
    if (down) words.push('.');
    for (const w of words) {
      for (const p of pieces(w)) {
        for (const f of formsOf(p, base, s)) {
          const h = hitOf(f, s, down && w !== into, skipHidden, false);
          if (h !== null && decisionFor(h, s) !== 'allow') return findingOf(h, name, down ? 'searches' : 'reads', p === '.' ? base : p, s);
        }
      }
    }
  }
  return null;
}

function actionFinding(ctx: GuardContext, s: Scope): Finding | null {
  const a: Action = ctx.action;
  if (a.kind === 'read') return readFinding(a.path, a.tool, s);
  if (a.kind === 'fetch' && /^file:/i.test(a.url)) {
    let p = a.url.replace(/^file:(\/\/[^/]*)?/i, '');
    try {
      p = decodeURIComponent(p);
    } catch {
      // judged as written
    }
    return readFinding(p, a.tool, s);
  }
  if (a.kind === 'exec') return execFinding(ctx, s);
  return null;
}

export const readsGuard: Guard = {
  id: 'reads',
  isHard: () => false,
  evaluate(ctx: GuardContext): Finding[] {
    const cfg = readsBylaws(ctx.bylaws);
    if (cfg.cross_project_reads === 'allow' && cfg.store_reads === 'allow') return [];
    const k = ctx.action.kind;
    if (k !== 'read' && k !== 'exec' && k !== 'fetch') return [];
    const f = actionFinding(ctx, scopeOf(ctx.where ?? makeWhere(), cfg));
    return f === null ? [] : [f];
  },
};
