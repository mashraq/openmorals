import { isAbsolute, posix, resolve, win32 } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, quoteForReason } from '../guard.js';
import { claudeKeyOf, claudeMemoryKey, claudeProjectKey } from '../hosts/claude-key.js';
import { AGENT_FOLDERS } from '../hosts/folders.js';
import { placeOf, unknownFolderName } from './folders.js';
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
/**
 * Bounds on what one decision may look at on disk. Only a word that names a path (it holds a slash, or is `.` or `..`)
 * spends a link resolution; a bare word spends one lstat, and a resolution only when it is a link. A folder listed to
 * expand a pattern or to follow the links a search follows spends its entries. When a bound runs out before every word
 * was looked at, the decision asks (`unchecked`), since a word not looked at may lead anywhere.
 */
const MAX_LINKS = 512;
const MAX_LOOKS = 4096;
const MAX_WALK = 20000;
/** Alternatives one word's braces may give; past it each brace group is read as a pattern. */
const MAX_BRACES = 64;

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
  /** Link resolutions, lstats of bare words and folder entries this decision may still spend. */
  left: { links: number; looks: number; walk: number };
  /** Resolved paths, by the path as given. */
  real: Map<string, string>;
  /** Why a word could not be looked at in full, when a bound ran out. */
  unchecked: string | null;
  own: Own | null;
}

function expand(word: string, where: Where): string {
  const t = /^~(?=$|[/\\])/.test(word) ? `${where.home}${word.slice(1)}` : word;
  return t.replace(VAR, (m: string, a?: string, b?: string, c?: string, d?: string) => where.vars[(a ?? b ?? c ?? d ?? '').toLowerCase()] ?? m);
}

function stripQuotes(s: string): string {
  return s.replace(/^["']+|["']+$/g, '');
}

/**
 * A word's brace expansion, as a POSIX shell does it: `a{b,c}d` is `abd` and `acd`, and a sequence (`{a..z}`) is read
 * as a pattern. Only a word with no space, quote or colon past a drive letter is expanded (a JSON text is not a path);
 * past `MAX_BRACES` alternatives every brace group is read as a pattern.
 */
export function braces(word: string): string[] {
  if (!word.includes('{') || !/^(?:[A-Za-z]:)?[^\s"'`:]*$/.test(word)) return [word];
  const out: string[] = [];
  const go = (x: string): void => {
    if (out.length > MAX_BRACES) return;
    for (let i = x.indexOf('{'); i !== -1; i = x.indexOf('{', i + 1)) {
      let depth = 0;
      let j = i;
      const commas: number[] = [];
      for (; j < x.length; j++) {
        const ch = x[j];
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) break;
        } else if (ch === ',' && depth === 1) commas.push(j);
      }
      if (j >= x.length) break;
      const head = x.slice(0, i);
      const tail = x.slice(j + 1);
      if (commas.length > 0) {
        let from = i + 1;
        for (const c of [...commas, j]) {
          go(`${head}${x.slice(from, c)}${tail}`);
          from = c + 1;
        }
        return;
      }
      if (/^[^{}]*\.\.[^{}]*$/.test(x.slice(i + 1, j))) return go(`${head}*${tail}`);
    }
    out.push(x);
  };
  go(word);
  if (out.length <= MAX_BRACES) return out;
  let w = word;
  for (let prev = ''; prev !== w; ) {
    prev = w;
    w = w.replace(/\{[^{}]*\}/g, '*');
  }
  return [w];
}

/** A word that names a path: it holds a slash, or is `.` or `..`. */
function pathLike(ex: string): boolean {
  return /[\\/]/.test(ex) || ex === '.' || ex === '..';
}

/** A path resolved through links, spending one resolution (none when it was resolved before); as given when none is left. */
function realOf(p: string, s: Scope, free = false): string {
  const known = s.real.get(p);
  if (known !== undefined) return known;
  if (!free) {
    if (s.left.links <= 0) {
      s.unchecked = `names more paths than are checked for links (${MAX_LINKS})`;
      return p;
    }
    s.left.links--;
  }
  const r = s.where.realpath(p);
  s.real.set(p, r);
  return r;
}

function joinFor(win: boolean, ...parts: string[]): string {
  return win ? win32.join(...parts) : posix.join(...parts);
}

/**
 * The paths a pattern may reach through links: the folder before its first pattern part resolved, and each match of a
 * pattern part that is a link (or holds one in the plain parts after it), resolved. Folders are listed within the
 * walk bound; a `**` part stops the listing, since `relate` reads it as every depth.
 */
function globForms(abs: string, win: boolean, dotGlob: boolean, s: Scope): string[] {
  const out: string[] = [];
  const parts = abs.replace(/\\/g, '/').split('/');
  const first = parts.findIndex((p) => GLOB.test(p));
  if (first <= 0) return out;
  const prefix = parts.slice(0, first).join('/') || '/';
  const realPrefix = realOf(prefix, s);
  if (realPrefix !== prefix) out.push(`${realPrefix}/${parts.slice(first).join('/')}`);
  const frontier: { dir: string; at: number }[] = [{ dir: realPrefix, at: first }];
  while (frontier.length > 0) {
    const { dir, at } = frontier.shift() as { dir: string; at: number };
    const part = parts[at] as string;
    if (part === '**') continue;
    if (!GLOB.test(part)) {
      if (at + 1 < parts.length) frontier.push({ dir: joinFor(win, dir, part), at: at + 1 });
      continue;
    }
    const list = listOf(dir, s);
    if (list === null) continue;
    const more = parts.slice(at + 1);
    const glob = more.some((p) => GLOB.test(p));
    for (const e of list) {
      if (!partMatches(part, e.name, dotGlob)) continue;
      const child = joinFor(win, dir, e.name);
      if (e.kind === 'link') {
        const r = realOf(child, s);
        // The shell gives a match only when the whole path is there.
        if (more.length === 0 || glob) out.push(more.length === 0 ? r : `${r}/${more.join('/')}`);
        else if (s.where.exists(joinFor(win, r, ...more))) out.push(`${r}/${more.join('/')}`);
        if (glob) frontier.push({ dir: r, at: at + 1 });
        continue;
      }
      if (more.length === 0) continue;
      if (glob) {
        if (e.kind === 'dir') frontier.push({ dir: child, at: at + 1 });
        continue;
      }
      // Plain parts after the last pattern part: one lstat each, a resolution only where one is a link.
      let at2 = child;
      for (const m of more) {
        at2 = joinFor(win, at2, m);
        if (!lookIsLink(at2, s)) continue;
        const full = joinFor(win, child, ...more);
        if (s.where.exists(full)) out.push(realOf(full, s));
        break;
      }
    }
  }
  return out;
}

/** One lstat of a path, within the bound; past it the word counts as unchecked. */
function lookIsLink(p: string, s: Scope): boolean {
  if (s.real.has(p)) return s.real.get(p) !== p;
  if (s.left.looks <= 0) {
    s.unchecked = `names more words than are checked for links (${MAX_LOOKS})`;
    return false;
  }
  s.left.looks--;
  return s.where.isLink?.(p) ?? false;
}

/** A folder's entries within the walk bound; null when it is not a folder. */
function listOf(dir: string, s: Scope): { name: string; kind: 'link' | 'dir' | 'other' }[] | null {
  if (s.left.walk <= 0) {
    s.unchecked = `reaches more files than are checked for links (${MAX_WALK})`;
    return null;
  }
  const list = s.where.listDir?.(dir, s.left.walk) ?? null;
  if (list === null) return null;
  s.left.walk -= list.length + 1;
  if (s.left.walk < 0) s.unchecked = `reaches more files than are checked for links (${MAX_WALK})`;
  return list;
}

/** The forms a word may name: as written, with braces expanded, expanded, made absolute from `base`, and resolved through links. */
function formsOf(word: string, base: string, s: Scope, dotGlob = false, whole = true): string[] {
  const raw = stripQuotes(word);
  if (raw === '' || raw.length > 4096 || /[\r\n\0]/.test(raw) || raw.includes('://')) return [];
  const out = new Set<string>();
  for (const one of braces(raw)) {
    const ex = expand(one, s.where);
    const win = isWin(ex) || isWin(base);
    const fold = s.fold || win;
    const abs = isWin(ex) || isAbsolute(ex) ? ex : win ? win32.resolve(base, ex) : resolve(base, ex);
    out.add(canon(abs, fold));
    if (GLOB.test(abs)) {
      for (const g of globForms(abs, win, dotGlob, s)) out.add(canon(g, fold));
    } else if (pathLike(ex) || isWin(ex) || isAbsolute(ex)) {
      out.add(canon(realOf(abs, s), fold));
    } else {
      // A bare name: the folder it is in, resolved once, and the name itself only when it is a link.
      const realBase = realOf(base, s);
      if (realBase !== base) out.add(canon(joinFor(win, realBase, ex), fold));
      if (whole && lookIsLink(abs, s)) out.add(canon(realOf(abs, s), fold));
    }
  }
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
        const up = isWin(w.cwd) ? win32.dirname : posix.dirname;
        for (let at = w.cwd; ; at = up(at)) {
          if (claudeKeyOf(at) === pk.key) {
            from = at;
            break;
          }
          if (up(at) === at) break;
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
  const s: Scope = { where, fold, roots: [], cfg, left: { links: MAX_LINKS, looks: MAX_LOOKS, walk: MAX_WALK }, real: new Map<string, string>(), unchecked: null, own: null };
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

/** The guarded roots one form names by its own parts: every `<config>/projects` and `<config>/history.jsonl` run in it (another home, a config folder elsewhere). */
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
 * What one form reaches. `depth`: how many levels below a folder it is given the reader reads (0: none; Infinity: every
 * file, as a search or a recursive copy does; a number: the names down to that level, as `du -d` or `tree -L` do).
 * A folder above a guarded folder counts when the reader reads every file below it, or lists the names of the guarded
 * folder's entries (other projects' keys, the store's domains). `hiddenSkip`: it does not enter hidden folders.
 */
function hitOf(form: string, s: Scope, depth: number, hiddenSkip: boolean, dotGlob: boolean): Hit | null {
  const parts = partsOf(form);
  const roots = [...s.roots, ...runRoots(parts, s)];
  for (const root of roots) {
    const r = relate(parts, root.parts, dotGlob);
    if (r === null) continue;
    if (r.how === 'above') {
      if (depth <= 0 || (hiddenSkip && r.hidden)) continue;
      if (depth !== Infinity && (root.kind === 'history' || root.parts.length - parts.length + 1 > depth)) continue;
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

function findingOf(h: Hit, via: string, how: How, word: string, s: Scope, link = false): Finding {
  const decision = decisionFor(h, s);
  const shown = link ? `${quoteForReason(word, 80)}, a link it follows` : quoteForReason(word, 80);
  const below = how === 'lists' ? 'and lists the names in it' : 'and reads every file below it';
  if (h.root.kind === 'store') {
    const reason = decision === 'deny' ? `${via} reads the OpenMorals store` : `${via} ${how} ${shown}, ${h.above ? `a folder that holds the OpenMorals store (${h.root.shown}), ${below}` : `in the OpenMorals store (${h.root.shown})`}, which keeps every domain's skills and instructions, not only those placed for this project; check this session should see them`;
    return { decision, rule: 'reads.store', reason };
  }
  if (decision === 'deny') return { decision, rule: 'reads.other-project', reason: `${via} reads another project's folder` };
  const own = ownKeys(s);
  const mine = own.keys === null ? own.shown : `this project's key is ${own.shown}`;
  let what: string;
  if (h.root.kind === 'history') what = `Claude Code's prompt history, which holds the prompts typed in every project`;
  else if (h.above) what = `a folder that holds every project's Claude Code folder (${h.root.shown}), ${below}`;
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
  for (const f of formsOf(word, s.where.cwd, s, true)) {
    const h = hitOf(f, s, search ? Infinity : 0, false, true);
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

/** A depth limit given as `-d N`, `-dN`, `--max-depth=N`, `--max-depth N`, `-L N` and the like; null when none. */
function depthLimit(args: readonly string[], short: string, long: string): number | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    const next = args[i + 1] ?? '';
    if ((a === short || a === long) && /^\d+$/.test(next)) return Number(next);
    if (a.startsWith(`${long}=`) && /^\d+$/.test(a.slice(long.length + 1))) return Number(a.slice(long.length + 1));
    if (a.startsWith(short) && a.length > short.length && /^\d+$/.test(a.slice(short.length))) return Number(a.slice(short.length));
  }
  return null;
}

/** `git grep` outside a repository's tracked files (`--no-index`): a search of every file below. */
function gitGrepsAll(name: string, args: readonly string[]): boolean {
  if (name !== 'git') return false;
  let i = 0;
  while (i < args.length && (args[i] as string).startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(args[i] as string) ? 2 : 1;
  return args[i] === 'grep' && args.includes('--no-index');
}

/**
 * How many levels below a folder it names a command reads: Infinity when it reads every file below (a search, a
 * recursive copy or listing), a number for a listing with a depth limit (`du -d`, `tree -L`), 0 when it reads none.
 */
function depthOf(name: string, args: readonly string[]): number {
  const lower = args.map((a) => a.toLowerCase());
  if (name === 'tree') return depthLimit(args, '-L', '--level') ?? Infinity;
  if (ALWAYS_DESCEND.has(name)) return Infinity;
  if (gitGrepsAll(name, args)) return Infinity;
  if (name === 'du') {
    if (hasShort(args, /s/) || lower.includes('--summarize')) return 0;
    return depthLimit(args, '-d', '--max-depth') ?? Infinity;
  }
  if (GREPS.has(name)) return hasShort(args, /[rR]/) || lower.some((a) => a === '--recursive' || a === '--dereference-recursive' || a === '/s' || a.startsWith('--directories=recurse')) || (args.includes('-d') && args[args.indexOf('-d') + 1] === 'recurse') ? Infinity : 0;
  if (LISTERS.has(name)) return hasShort(args, /R/) || lower.some((a) => a === '--recursive' || a === '-recurse' || a === '/s' || a === '--tree') ? Infinity : 0;
  if (COPIERS.has(name)) return hasShort(args, /[rRa]/) || lower.some((a) => a === '--recursive' || a === '--archive' || a === '-recurse' || a === '/s') ? Infinity : 0;
  return 0;
}

/** Listers that leave out hidden folders unless told (`-a`, `-A`, `--all`). */
const LS_LIKE: ReadonlySet<string> = new Set(['ls', 'gls', 'exa', 'eza', 'lsd']);

/** Whether a command that reads below a folder leaves hidden folders out: rg and fd without their flags, ls and tree without -a. */
function skipsHidden(name: string, args: readonly string[]): boolean {
  if (HIDDEN_SKIPPERS.has(name)) return !entersHidden(name, args);
  if (LS_LIKE.has(name)) return !hasShort(args, /[aA]/) && !args.some((a) => a === '--all' || a === '--almost-all');
  if (name === 'tree') return !hasShort(args, /a/);
  return false;
}

/**
 * Whether a command that reads below a folder follows the links it finds there: `grep -R`, `rg -L`, `fd -L`, `find -L`,
 * `cp -L`, `tar -h`, `rsync -L`, `du -L`, `ls -L`, `tree -l`, `ag -f`, `ack --follow`, and `zip` unless told not to.
 */
function followsLinks(name: string, args: readonly string[]): boolean {
  const lower = args.map((a) => a.toLowerCase());
  const has = (...xs: string[]): boolean => xs.some((x) => lower.includes(x));
  if (GREPS.has(name)) return hasShort(args, /R/) || has('--dereference-recursive');
  if (name === 'rg' || name === 'fd' || name === 'fdfind') return hasShort(args, /L/) || has('--follow');
  if (name === 'ag') return hasShort(args, /f/) || has('--follow');
  if (name === 'ack') return has('--follow');
  if (name === 'find' || name === 'gfind') return args.includes('-L') || args.includes('-follow');
  if (name === 'cp' || name === 'gcp') return hasShort(args, /L/) || has('--dereference');
  if (TARS.has(name)) return hasShort(args, /h/) || has('--dereference') || (/^[A-Za-z]+$/.test(args[0] ?? '') && (args[0] ?? '').includes('h')) || (name === 'bsdtar' && hasShort(args, /L/));
  if (name === 'rsync') return hasShort(args, /[Lk]/) || has('--copy-links', '--copy-unsafe-links', '--copy-dirlinks');
  if (name === 'du') return hasShort(args, /L/) || has('--dereference');
  if (LS_LIKE.has(name)) return hasShort(args, /L/) || has('--dereference');
  if (name === 'tree') return hasShort(args, /l/);
  if (name === 'zip') return !hasShort(args, /y/) && !has('--symlinks');
  if (name === 'robocopy') return !has('/sl', '/xj');
  if (name === 'xcopy') return true;
  return false;
}

/** The folders a command names to read below, for following links: its arguments but the pattern of a search; none named, its folder. */
function walkStarts(name: string, args: readonly string[], into: string | null): string[] {
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a.startsWith('-') && a !== '-') continue;
    if (a === into) continue;
    pos.push(a);
  }
  const searches = GREPS.has(name) || name === 'rg' || name === 'ag' || name === 'ack' || name === 'git';
  const patternGiven = args.some((a) => a === '-e' || a === '-f' || a.startsWith('--regexp') || a.startsWith('--file'));
  if (name === 'git') pos.splice(0, pos.indexOf('grep') + 1);
  if (searches && !patternGiven) pos.shift();
  return pos;
}

/**
 * The first guarded folder a link-following reader reaches through a link below one of its folders: a walk of each
 * folder (and of each linked folder it reaches), within the walk bound, resolving each link it meets. `null` when none.
 */
function linkWalk(starts: readonly string[], base: string, s: Scope, hiddenSkip: boolean, dotGlob: boolean): { hit: Hit; link: string } | null {
  const queue: string[] = [];
  const seen = new Set<string>();
  for (const st of starts) {
    for (const f of formsOf(st, base, s, dotGlob)) {
      if (!GLOB.test(f)) queue.push(f);
    }
  }
  if (starts.length === 0) queue.push(canon(realOf(base, s), s.fold || isWin(base)));
  while (queue.length > 0 && s.unchecked === null) {
    const dir = queue.shift() as string;
    if (seen.has(dir)) continue;
    seen.add(dir);
    const list = listOf(dir, s);
    if (list === null) continue;
    for (const e of list) {
      if (hiddenSkip && e.name.startsWith('.')) continue;
      const child = `${dir === '/' ? '' : dir}/${e.name}`;
      if (e.kind === 'dir') queue.push(child);
      else if (e.kind === 'link') {
        s.left.walk -= 4;
        const r = canon(realOf(child, s, true), s.fold || isWin(child));
        const h = hitOf(r, s, Infinity, hiddenSkip, dotGlob);
        if (h !== null && decisionFor(h, s) !== 'allow') return { hit: h, link: child };
        queue.push(r);
      }
    }
  }
  return null;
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

/** Programs that list the folder they run in when no folder is named. */
const LISTS_HERE: ReadonlySet<string> = new Set(['ls', 'dir', 'tree', 'get-childitem', 'gci', 'du', 'exa', 'eza', 'lsd']);

/** A folder word read from `from`, as the shell would; null when it holds a variable the guard cannot expand. */
function folderFrom(s: Scope): (word: string, from: string) => string | null {
  return (word: string, from: string) => {
    const ex = expand(stripQuotes(word), s.where);
    if (/\$|%[A-Za-z_][A-Za-z0-9_]*%/.test(ex)) return null;
    if (isWin(ex) || isAbsolute(ex)) return ex;
    return isWin(from) ? win32.resolve(from, ex) : resolve(from, ex);
  };
}

/** `shopt -s dotglob` (bash) or `setopt globdots` (zsh) earlier in the line: a pattern then matches hidden names. */
const DOTGLOB = /\bshopt\s+(?:-\w+\s+)*-s\b[^;&|\n]*\bdotglob\b|\bsetopt\b[^;&|\n]*\bglob_?dots\b|\bGLOBIGNORE=/i;

function execFinding(ctx: GuardContext, s: Scope): Finding | null {
  if (ctx.parsed === null) return null;
  const dotGlob = ctx.action.kind === 'exec' && DOTGLOB.test(ctx.action.command);
  const from = folderFrom(s);
  for (const c of ctx.parsed.commands) {
    const name = cmdName(c.name);
    if (CD.has(name)) continue;
    // The folders the command may run in, as the parser followed the line's `cd`, `pushd`, `git -C` and the like.
    // When that folder is not known, a path naming a part of openmorals' own folder is also read from it.
    const place = placeOf(c, s.where, from);
    const own = place.unknown !== null ? [s.where.configDir] : [];
    const basesFor = (w: string): readonly string[] => (own.length > 0 && unknownFolderName(stripQuotes(w), posix.basename(s.where.configDir.replace(/[\\/]+$/, '').replace(/\\/g, '/'))) !== null ? [...place.dirs, ...own] : place.dirs);
    const depth = unpacks(name, c.args) ? 0 : depthOf(name, c.args);
    const down = depth === Infinity;
    // A copy's destination is written, not read: it counts only when it is in a guarded folder, never as a folder above one.
    const into = intoWord(name, c.args);
    const skipHidden = skipsHidden(name, c.args);
    // The program itself is read from the folder only when the line names it by its path (`./run.sh`); `cat` is found on PATH.
    const words: string[] = c.path !== undefined ? [c.path] : [];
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
    // A listing with no folder named lists the folder it runs in.
    else if (LISTS_HERE.has(name) && !c.args.some((x) => !x.startsWith('-'))) words.push('.');
    for (const w of words) {
      for (const p of pieces(w)) {
        for (const b of basesFor(p)) {
          for (const f of formsOf(p, b, s, dotGlob, p === w)) {
            const h = hitOf(f, s, w === into ? 0 : depth, skipHidden, dotGlob);
            if (h !== null && decisionFor(h, s) !== 'allow') return findingOf(h, name, w === into || depth === 0 ? 'reads' : depth === Infinity ? 'searches' : 'lists', p === '.' ? b : p, s);
          }
        }
      }
    }
    // A reader that follows links below its folders reaches what they point to.
    if (down && followsLinks(name, c.args)) {
      for (const b of place.dirs) {
        const w = linkWalk(walkStarts(name, c.args, into), b, s, skipHidden, dotGlob);
        if (w !== null) return findingOf(w.hit, name, 'searches', w.link, s, true);
      }
    }
  }
  return null;
}

/** When a bound ran out before every word was looked at: an ask, never a refusal, naming why. */
function uncheckedFinding(via: string, s: Scope): Finding | null {
  if (s.unchecked === null) return null;
  const crossOn = s.cfg.cross_project_reads !== 'allow';
  const what = crossOn ? "another project's Claude Code folder" : 'the OpenMorals store';
  return { decision: 'ask', rule: crossOn ? 'reads.other-project' : 'reads.store', reason: `${via} ${s.unchecked}, so whether it reaches ${what} through a link is not known. Check this session should see what it reads` };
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
    const s = scopeOf(ctx.where ?? makeWhere(), cfg);
    const f = actionFinding(ctx, s) ?? uncheckedFinding(ctx.action.kind === 'exec' ? 'the command' : 'the call', s);
    return f === null ? [] : [f];
  },
};
