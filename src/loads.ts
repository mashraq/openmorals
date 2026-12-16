import { basename, dirname, isAbsolute, join, posix, relative, sep } from 'node:path';
import { OURS, tomlHookTables, withoutTomlComments } from './doctor/hosts.js';
import { claudeMemoryKey, configFolder, type GitEntry } from './hosts/claude-key.js';
import { AGENT_FOLDERS, type AccountSkills, type AgentFolders, type FolderLevel, type HookFailure, type HookPlace, type HookShape, type InstructionGroup, type McpPlace, type MemoryPlace } from './hosts/folders.js';

/**
 * `openmorals loads` (Preview, 0.66.0): what each agent in the folder table (`src/hosts/folders.ts`) would load in this
 * project and for this user, from each agent's documentation. This file decides; it reads the disk only through the
 * `LoadsDisk` it is given (`src/loads-command.ts` gives the real one). It writes nothing. Every path is looked at part by
 * part with lstat, so a link is reported and never followed. A memory file is listed by name and size and never
 * opened: `head` is called only on an instruction file, to see whether it imports another, and (0.69.0) on a settings
 * file the table names for hooks or MCP servers. From a settings file only hook event names and counts, whether a hook
 * runs openmorals, and MCP server names are kept: a hook's command and a server's command, arguments, environment and
 * address are never put in the report. Sizes in tokens are estimates (`LOADS_ESTIMATE`), never a model's count.
 */

export type LoadsEntryKind = 'file' | 'folder' | 'link' | 'other';
export interface LoadsEntry {
  name: string;
  kind: LoadsEntryKind;
}
export type LoadsList = { ok: true; entries: readonly LoadsEntry[] } | { ok: false; missing: boolean; error: string };
export type LoadsStat = { ok: true; kind: LoadsEntryKind; bytes: number } | { ok: false; missing: boolean; error: string };

/** The disk as `loads` sees it. None of these may follow a link in the last part of the path. */
export interface LoadsDisk {
  /** The entries of a folder. */
  list(abs: string): LoadsList;
  /** What a path is, without following a link (lstat). */
  stat(abs: string): LoadsStat;
  /** Where a link points, or null. */
  link(abs: string): string | null;
  /** The first `max` bytes of a regular file as text, or null. Never called on a memory file. */
  head(abs: string, max: number): string | null;
}

export interface LoadsLimits {
  /** Entries gone through in one folder; more are cut and the folder is named. */
  entriesPerFolder: number;
  /** How deep a `**` in an instruction path goes. */
  depth: number;
  /** Memory files listed in one memory folder. */
  memoryFiles: number;
  /** How deep below a memory folder its files are listed. */
  memoryDepth: number;
  /** Bytes read from an instruction file to find an `@path` import. */
  importHeadBytes: number;
  /** A settings file larger than this is not read, and is named under "could not be read". */
  settingsBytes: number;
}
export const LOADS_LIMITS: Readonly<LoadsLimits> = Object.freeze({ entriesPerFolder: 1000, depth: 6, memoryFiles: 500, memoryDepth: 3, importHeadBytes: 256 * 1024, settingsBytes: 8 * 1024 * 1024 });

/** The rule of thumb behind every "about N tokens": one token for every 4 bytes. An estimate; no model is asked. */
export const LOADS_ESTIMATE: Readonly<{ bytesPerToken: number }> = Object.freeze({ bytesPerToken: 4 });

/** About how many tokens `bytes` of text is, by `LOADS_ESTIMATE`. */
export function aboutTokens(bytes: number): number {
  return Math.ceil(bytes / LOADS_ESTIMATE.bytesPerToken);
}

export interface LoadsInput {
  project: string;
  home: string;
  /** Only these agent ids; all when absent or empty. */
  agents?: readonly string[];
  table?: readonly AgentFolders[];
  limits?: Partial<LoadsLimits>;
  /** The environment, for `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_PROJECT_DIR_NAME`; none is read when absent. */
  env?: Readonly<Record<string, string | undefined>>;
}

export interface LoadsInstruction {
  path: string;
  level: FolderLevel;
  /** Null for a link or a file that could not be read. */
  bytes: number | null;
  /** An estimate from `bytes` (`LOADS_ESTIMATE`); null when `bytes` is. */
  aboutTokens: number | null;
  /** Where a linked file points; it is not followed. */
  link: string | null;
  /** The file that imports this one, when it is read only because of that import. */
  via: string | null;
}
export interface LoadsSkill {
  name: string;
  folder: string;
  level: FolderLevel;
  link: string | null;
  /** The size of its SKILL.md; null for a link. */
  bytes: number | null;
  /** An estimate from `bytes` (`LOADS_ESTIMATE`); null when `bytes` is. */
  aboutTokens: number | null;
}
/** One file an agent reads hooks from, as found here. Never holds a hook's command. */
export interface LoadsHookFile {
  path: string;
  level: FolderLevel;
  /** Each event with how many hooks it has; null when the file could not be read or is a link. */
  events: Record<string, number> | null;
  /** The events with a hook that runs openmorals. */
  openmorals: string[];
  error: string | null;
  link: string | null;
}
export interface LoadsHooks {
  files: LoadsHookFile[];
  /** Files here that the agent reads hooks from and that are not counted, with why. */
  notCounted: { path: string; level: FolderLevel; why: string }[];
  /** What the agent's documentation says a failed or timed-out hook does; null when the table does not say. */
  onFailure: HookFailure | null;
  sources: readonly string[];
  read: string;
}
/** One file an agent reads MCP servers from, as found here. Holds the server names and nothing else of an entry. */
export interface LoadsMcpFile {
  path: string;
  level: FolderLevel;
  /** Which part of the file, where one file holds more than one list. */
  part: string | null;
  /** Null when the file could not be read or is a link. */
  servers: string[] | null;
  error: string | null;
  link: string | null;
}
export interface LoadsMcp {
  files: LoadsMcpFile[];
  sources: readonly string[];
  read: string;
}
/** The instruction files and skills (SKILL.md) of one agent, added up. An estimate, not a count. */
export interface LoadsSize {
  bytes: number;
  aboutTokens: number;
  files: number;
  /** Links and files whose size is not known, left out of the sums. */
  notCounted: number;
}
export interface LoadsMemoryFile {
  name: string;
  folder: string;
  level: FolderLevel;
  bytes: number | null;
  link: string | null;
}
/**
 * A memory path whose `*` part is one project's folder: the folder listed for this project, or why none is. Given only
 * where the agent's projects folder is there.
 */
export interface LoadsMemoryNote {
  /** The path in the table, as shown (`~/.claude/projects/*\/memory`). */
  place: string;
  /** This project's memory folder, as shown; null when none is listed. */
  folder: string | null;
  why: string;
}
export interface LoadsLink {
  folder: string;
  level: FolderLevel;
  target: string;
}
export interface AgentLoads {
  id: string;
  name: string;
  /** Whether a live run of the agent has checked its row of the table. */
  live: boolean;
  read: string;
  sources: readonly string[];
  note: string | null;
  instructions: LoadsInstruction[];
  skills: LoadsSkill[];
  memory: LoadsMemoryFile[];
  /** For a memory path with one folder per project: which folder is this project's, or why none is listed. */
  memoryNotes: LoadsMemoryNote[];
  /** Folders on the way that are links, and so were not looked into. */
  links: LoadsLink[];
  /** Null when the table does not say where this agent reads hooks. */
  hooks: LoadsHooks | null;
  /** Null when the table does not say where this agent reads MCP servers. */
  mcp: LoadsMcp | null;
  size: LoadsSize;
}
export interface LoadsEveryProject {
  path: string;
  kind: 'instructions' | 'skill';
  agents: string[];
}
/** One settings file read for the account-skills key, and what it says. */
export interface LoadsAccountSetting {
  /** `config`: in the agent's config folder, so for every project; `project`: this project only. */
  level: 'config' | 'project';
  /** As shown (`~/.claude/settings.json`, `.claude/settings.local.json`, or a full path under `CLAUDE_CONFIG_DIR`). */
  path: string;
  /** Whether the agent takes the off value from this file (its documentation says so). */
  honoured: boolean;
  /** `no file`; `not set` (no key); `true`; `false`; `link` (not followed); `unreadable`; `not true or false`. */
  found: 'no file' | 'not set' | 'true' | 'false' | 'link' | 'unreadable' | 'not true or false';
}
/**
 * Skills an agent copies in from the person's account at the start of a session (Claude Code's claude.ai skills), read
 * from the settings that stop it. Never written. `off`: a file the agent takes it from sets the off value; `may`: none
 * does and each could be read, so they load if the session signs in with the account, which `loads` cannot see;
 * `unknown`: a file it takes it from is a link, could not be read or holds another value, or the config folder could
 * not be found.
 */
/** A copy the agent already downloaded from the account: its name and the size of its `SKILL.md`, never opened. */
export interface LoadsDownloadedSkill {
  name: string;
  /** The size of its SKILL.md; null for a link. */
  bytes: number | null;
  /** Where a link points (not followed); null otherwise. */
  link: string | null;
}
export interface LoadsAccountSkills {
  agent: string;
  /** The agent's name. */
  name: string;
  what: string;
  where: string;
  when: string;
  includes: string;
  seeThem: string;
  state: 'may' | 'off' | 'unknown';
  /** Why, in words. */
  why: string;
  key: string;
  /** The value that stops it. */
  off: boolean;
  /** The agent's config folder as shown (`~/.claude`, or the full path `CLAUDE_CONFIG_DIR` gives); null when it could not be found. */
  configDir: string | null;
  files: LoadsAccountSetting[];
  /** Where downloaded copies are kept, as shown (`~/.claude/skills/synced`); null when the config folder could not be found or the table does not say. */
  downloadedFolder: string | null;
  /** Where an off value in the user (or managed) settings moves them, as shown; null as for `downloadedFolder`. */
  trashFolder: string | null;
  /**
   * The copies found there, by name, sorted, each a `<name>/SKILL.md` (stat only, never opened); `[]` when the folder is
   * not there or holds none. Null when it could not be listed: no config folder, a link on the way, or unreadable.
   * What the last sync left, not what the next session gets.
   */
  downloaded: LoadsDownloadedSkill[] | null;
  /** Why `downloaded` is null, when it is because of a link or a read error; null otherwise. */
  downloadedWhy: string | null;
  notRead: string;
  cannotCheck: string;
  since: string;
  sources: readonly string[];
  read: string;
}
export interface LoadsReadTwice {
  skill: string;
  folders: string[];
  agents: string[];
}
export interface LoadsNotRead {
  agent: string;
  path: string;
  level: FolderLevel;
  why: string;
}
export interface LoadsReport {
  project: string;
  home: string;
  agents: AgentLoads[];
  /** User-level instruction files and skills: they load in every project. */
  everyProject: LoadsEveryProject[];
  /** Skills copied in from the person's account in every session, per agent that does so and is used here. */
  accountSkills: LoadsAccountSkills[];
  /** One skill name in two folders that one agent reads. */
  readTwice: LoadsReadTwice[];
  /** Instruction files that are there and that an agent does not read. */
  notRead: LoadsNotRead[];
  /** Paths that could not be read, with why: what they hold is missing from the report. */
  unreadable: string[];
  /** Folders with more entries than were gone through. */
  cut: string[];
  limits: LoadsLimits;
  /** The rule of thumb behind every token estimate. */
  estimate: { bytesPerToken: number };
}

interface Scan {
  disk: LoadsDisk;
  limits: LoadsLimits;
  base: Readonly<Record<FolderLevel, string>>;
  unreadable: Set<string>;
  cut: Set<string>;
  lists: Map<string, readonly LoadsEntry[] | null>;
  settings: Map<string, SettingsRead>;
  env: Readonly<Record<string, string | undefined>>;
}

type Reached = { kind: 'folder' } | { kind: 'file'; bytes: number } | { kind: 'link'; at: string; target: string } | { kind: 'none' };

function shown(level: FolderLevel, rel: string): string {
  if (level === 'project') return rel === '' ? '.' : rel;
  return rel === '' ? '~' : `~/${rel}`;
}

function abs(s: Scan, level: FolderLevel, rel: string): string {
  return rel === '' ? s.base[level] : join(s.base[level], ...rel.split('/'));
}

/** What `rel` is, looking at each part with lstat: a link on the way is reported, never followed. */
function reach(s: Scan, level: FolderLevel, rel: string): Reached {
  if (rel === '') return { kind: 'folder' };
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const sub = parts.slice(0, i + 1).join('/');
    const st = s.disk.stat(abs(s, level, sub));
    if (!st.ok) {
      if (!st.missing) s.unreadable.add(`${shown(level, sub)}: ${st.error}`);
      return { kind: 'none' };
    }
    if (st.kind === 'link') return { kind: 'link', at: sub, target: s.disk.link(abs(s, level, sub)) ?? '(unreadable link)' };
    if (i < parts.length - 1 && st.kind !== 'folder') return { kind: 'none' };
    if (i === parts.length - 1) return st.kind === 'folder' ? { kind: 'folder' } : st.kind === 'file' ? { kind: 'file', bytes: st.bytes } : { kind: 'none' };
  }
  return { kind: 'none' };
}

/** Every entry of a folder already reached as a real folder, sorted by name; null when it cannot be listed. */
function listAll(s: Scan, level: FolderLevel, rel: string): readonly LoadsEntry[] | null {
  const at = abs(s, level, rel);
  const known = s.lists.get(at);
  if (known !== undefined) return known;
  const r = s.disk.list(at);
  let out: readonly LoadsEntry[] | null = null;
  if (r.ok) out = [...r.entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  else if (!r.missing) s.unreadable.add(`${shown(level, rel)}: ${r.error}`);
  s.lists.set(at, out);
  return out;
}

/** The entries gone through one by one: at most `entriesPerFolder`, and a folder with more is named. */
function listCapped(s: Scan, level: FolderLevel, rel: string): readonly LoadsEntry[] | null {
  const all = listAll(s, level, rel);
  if (all === null) return null;
  if (all.length > s.limits.entriesPerFolder) s.cut.add(shown(level, rel));
  return all.slice(0, s.limits.entriesPerFolder);
}

function nameMatches(pattern: string, name: string): boolean {
  if (!pattern.includes('*')) return pattern === name;
  if (name.startsWith('.') && !pattern.startsWith('.')) return false;
  return new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(name);
}

function addLink(links: LoadsLink[], level: FolderLevel, at: string, target: string): void {
  const folder = shown(level, at);
  if (!links.some((l) => l.folder === folder)) links.push({ folder, level, target });
}

/**
 * The files an instruction path names at one level, in order. An exact name is compared exactly (so `Agents.md` is not
 * `AGENTS.md` on a disk that ignores case) among all of a folder's entries; only a pattern goes through the capped list.
 * A linked folder on the way is added to `links` and not looked into.
 */
function expand(s: Scan, level: FolderLevel, pattern: string, links: LoadsLink[]): string[] {
  const out: string[] = [];
  const parts = pattern.split('/');
  const walk = (prefix: string, i: number, depth: number): void => {
    const head = parts[i];
    if (head === undefined) return;
    const last = i === parts.length - 1;
    const entries = head.includes('*') ? listCapped(s, level, prefix) : (listAll(s, level, prefix)?.filter((e) => e.name === head) ?? null);
    if (entries === null) return;
    if (head === '**') {
      walk(prefix, i + 1, depth);
      if (depth >= s.limits.depth) return;
      for (const e of entries) if (e.kind === 'folder' && !e.name.startsWith('.')) walk(posix.join(prefix, e.name), i, depth + 1);
      return;
    }
    for (const e of entries) {
      if (!nameMatches(head, e.name)) continue;
      const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
      if (last) {
        if (e.kind === 'file' || e.kind === 'link') out.push(rel);
      } else if (e.kind === 'folder') walk(rel, i + 1, depth);
      else if (e.kind === 'link') addLink(links, level, rel, s.disk.link(abs(s, level, rel)) ?? '(unreadable link)');
    }
  };
  walk('', 0, 0);
  return out;
}

function instructionFile(s: Scan, level: FolderLevel, rel: string, via: string | null): LoadsInstruction {
  const st = s.disk.stat(abs(s, level, rel));
  let bytes: number | null = null;
  let link: string | null = null;
  if (!st.ok) s.unreadable.add(`${shown(level, rel)}: ${st.error}`);
  else if (st.kind === 'link') link = s.disk.link(abs(s, level, rel)) ?? '(unreadable link)';
  else bytes = st.bytes;
  return { path: shown(level, rel), level, bytes, aboutTokens: bytes === null ? null : aboutTokens(bytes), link, via };
}

function imports(text: string, rel: string): boolean {
  const target = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)@(\\./)?${target}(\\s|$)`, 'm').test(text);
}

function groupFiles(s: Scan, a: AgentFolders, g: InstructionGroup, add: (f: LoadsInstruction) => void, notRead: LoadsNotRead[], links: LoadsLink[]): void {
  const found = g.paths.flatMap((p) => expand(s, g.level, p, links));
  const blockers = (g.unless ?? []).flatMap((u) => expand(s, g.level, u, links));
  if (blockers.length > 0) {
    for (const rel of found) {
      const importer = g.importReads === true ? blockers.find((b) => imports(s.disk.head(abs(s, g.level, b), s.limits.importHeadBytes) ?? '', rel)) : undefined;
      if (importer !== undefined) add(instructionFile(s, g.level, rel, shown(g.level, importer)));
      else notRead.push({ agent: a.id, path: shown(g.level, rel), level: g.level, why: `not read while ${blockers.map((b) => shown(g.level, b)).join(' or ')} is here${g.importReads === true ? ` and does not import it with @${rel}` : ''}` });
    }
    return;
  }
  if (g.mode === 'first') {
    const first = found[0];
    if (first === undefined) return;
    add(instructionFile(s, g.level, first, null));
    for (const rel of found.slice(1)) notRead.push({ agent: a.id, path: shown(g.level, rel), level: g.level, why: `only the first found of ${g.paths.join(', ')} is read, and ${shown(g.level, first)} is here` });
    return;
  }
  for (const rel of found) add(instructionFile(s, g.level, rel, null));
}

function instructionsOf(s: Scan, a: AgentFolders, notRead: LoadsNotRead[], links: LoadsLink[]): LoadsInstruction[] {
  const out: LoadsInstruction[] = [];
  const seen = new Set<string>();
  const add = (f: LoadsInstruction): void => {
    if (seen.has(f.path)) return;
    seen.add(f.path);
    out.push(f);
  };
  for (const level of ['project', 'user'] as const) for (const g of a.instructions) if (g.level === level) groupFiles(s, a, g, add, notRead, links);
  return out;
}

function skillsIn(s: Scan, level: FolderLevel, folder: string, links: LoadsLink[]): LoadsSkill[] {
  const r = reach(s, level, folder);
  if (r.kind === 'link') addLink(links, level, r.at, r.target);
  if (r.kind !== 'folder') return [];
  const entries = listCapped(s, level, folder);
  const out: LoadsSkill[] = [];
  for (const e of entries ?? []) {
    const rel = `${folder}/${e.name}`;
    if (e.kind === 'link') {
      out.push({ name: e.name, folder: shown(level, folder), level, link: s.disk.link(abs(s, level, rel)) ?? '(unreadable link)', bytes: null, aboutTokens: null });
      continue;
    }
    if (e.kind !== 'folder') continue;
    const st = s.disk.stat(abs(s, level, `${rel}/SKILL.md`));
    if (!st.ok) {
      if (!st.missing) s.unreadable.add(`${shown(level, `${rel}/SKILL.md`)}: ${st.error}`);
      continue;
    }
    if (st.kind === 'file') out.push({ name: e.name, folder: shown(level, folder), level, link: null, bytes: st.bytes, aboutTokens: aboutTokens(st.bytes) });
    else if (st.kind === 'link') out.push({ name: e.name, folder: shown(level, folder), level, link: s.disk.link(abs(s, level, `${rel}/SKILL.md`)) ?? '(unreadable link)', bytes: null, aboutTokens: null });
  }
  return out;
}

/** What is at `<folder>/.git`, by lstat only. */
function gitEntry(s: Scan, folder: string): GitEntry {
  const st = s.disk.stat(join(folder, '.git'));
  if (!st.ok) return st.missing ? 'none' : 'unknown';
  return st.kind === 'folder' ? 'folder' : st.kind === 'file' ? 'file' : 'unknown';
}

/**
 * The one folder a memory path with a `*` part names for this project, as a path below the home folder, or null.
 * Never every folder: the `*` is one project's folder, and only this project's is listed (`src/hosts/claude-key.ts`).
 * A row with no key rule lists nothing. A note says which folder, or why none, when the folder above the `*` is there.
 */
function keyedRoot(s: Scan, a: AgentFolders, place: MemoryPlace, notes: LoadsMemoryNote[]): string | null {
  const parts = place.path.split('/');
  const star = parts.indexOf('*');
  const shownPlace = shown(place.level, place.path);
  const note = (folder: string | null, why: string): void => {
    if (!notes.some((n) => n.place === shownPlace)) notes.push({ place: shownPlace, folder, why });
  };
  if (place.projectKey?.rule !== 'claude-code' || place.level !== 'user' || star !== 2 || parts.length !== 4) {
    if (reach(s, place.level, parts.slice(0, star).join('/')).kind === 'folder') note(null, `${a.name}'s documentation, as read, does not say how a project's folder there is named, so which one is this project's is not known`);
    return null;
  }
  const m = claudeMemoryKey({ startFolder: s.base.project, home: s.base.user, env: s.env, gitEntry: (f) => gitEntry(s, f) });
  if (!m.ok && !isAbsolute(m.config)) {
    note(null, `could not tell which is this project's: ${m.why}`);
    return null;
  }
  const projectsHere = s.disk.stat(m.projects);
  if (!projectsHere.ok || projectsHere.kind !== 'folder') return null;
  if (!m.ok) {
    note(null, `could not tell which is this project's: ${m.why}`);
    return null;
  }
  const rel = relative(s.base.user, m.folder);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    note(null, `the Claude Code config folder (CLAUDE_CONFIG_DIR, ${m.config}) is outside the home folder, which loads does not look in`);
    return null;
  }
  const relPosix = rel.split(sep).join('/');
  const why = m.from === 'pinned'
    ? 'named by CLAUDE_CODE_PROJECT_DIR_NAME'
    : m.from === 'repository'
      ? `Claude Code keeps one memory per git repository, and this folder is in the git repository at ${m.repo ?? ''} (found by looking for .git, without running git)`
      : 'Claude Code\'s folder for this project (no .git found here or above, so it is not in a git repository)';
  note(shown('user', relPosix), why);
  return relPosix;
}

/** Memory files by name and size, from folder entries and lstat only: no memory file is ever opened. */
function memoryIn(s: Scan, a: AgentFolders, place: MemoryPlace, links: LoadsLink[], notes: LoadsMemoryNote[]): LoadsMemoryFile[] {
  const out: LoadsMemoryFile[] = [];
  const level = place.level;
  const keyed = place.path.includes('*') ? keyedRoot(s, a, place, notes) : place.path;
  const roots = keyed === null ? [] : [keyed];
  for (const root of roots) {
    const r = reach(s, level, root);
    if (r.kind === 'link') {
      addLink(links, level, r.at, r.target);
      continue;
    }
    if (place.file === true) {
      if (r.kind === 'file') out.push({ name: posix.basename(root), folder: shown(level, posix.dirname(root)), level, bytes: r.bytes, link: null });
      continue;
    }
    if (r.kind !== 'folder') continue;
    let count = 0;
    const walk = (rel: string, depth: number): void => {
      const here = rel === '' ? root : `${root}/${rel}`;
      for (const e of listCapped(s, level, here) ?? []) {
        if (count >= s.limits.memoryFiles) {
          s.cut.add(shown(level, root));
          return;
        }
        const name = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.kind === 'link') {
          count++;
          out.push({ name, folder: shown(level, root), level, bytes: null, link: s.disk.link(abs(s, level, `${root}/${name}`)) ?? '(unreadable link)' });
        } else if (e.kind === 'folder') {
          if (depth < s.limits.memoryDepth) walk(name, depth + 1);
          else s.cut.add(shown(level, `${root}/${name}`));
        } else if (e.kind === 'file') {
          count++;
          const st = s.disk.stat(abs(s, level, `${root}/${name}`));
          out.push({ name, folder: shown(level, root), level, bytes: st.ok ? st.bytes : null, link: null });
        }
      }
    };
    walk('', 0);
  }
  return out;
}

type SettingsRead = { kind: 'link'; target: string } | { kind: 'error'; error: string } | { kind: 'text'; text: string };

/** A settings file's text, read once per run. A file larger than the cap, or one that cannot be read, is named under `unreadable`. */
function readSettings(s: Scan, level: FolderLevel, rel: string): SettingsRead {
  return readSettingsAt(s, abs(s, level, rel), shown(level, rel));
}

/** The same, for a file at `at`, shown as `label`. */
function readSettingsAt(s: Scan, at: string, label: string): SettingsRead {
  const known = s.settings.get(at);
  if (known !== undefined) return known;
  const st = s.disk.stat(at);
  let r: SettingsRead;
  if (!st.ok) r = { kind: 'error', error: st.error };
  else if (st.kind === 'link') r = { kind: 'link', target: s.disk.link(at) ?? '(unreadable link)' };
  else if (st.kind !== 'file') r = { kind: 'error', error: 'not a file' };
  else if (st.bytes > s.limits.settingsBytes) r = { kind: 'error', error: `larger than ${s.limits.settingsBytes} bytes, so not read` };
  else {
    const text = s.disk.head(at, s.limits.settingsBytes);
    r = text === null ? { kind: 'error', error: 'cannot be read' } : { kind: 'text', text };
  }
  if (r.kind === 'error') s.unreadable.add(`${label}: ${r.error}`);
  s.settings.set(at, r);
  return r;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** JSON text, parsed. A parser's message can quote the file's text, so only where the error is goes into the report. */
function parseJson(text: string): Parsed<unknown> {
  try {
    return { ok: true, value: JSON.parse(text.replace(/^﻿/, '')) as unknown };
  } catch (e) {
    const m = /position (\d+)|line (\d+) column (\d+)/.exec(e instanceof Error ? e.message : String(e));
    return { ok: false, error: m === null ? 'not valid JSON' : m[1] !== undefined ? `not valid JSON at position ${m[1]}` : `not valid JSON at line ${m[2] ?? ''} column ${m[3] ?? ''}` };
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * A command that starts by running `openmorals hook <host>` (0.70.0): after variable assignments and `exec`, through
 * `npx`, `bunx`, `pnpm dlx` or `node`, by name or by any path to `openmorals` or the package's `cli.js`. Anything may
 * follow (`|| true`); what is done with the hook's answer is not checked.
 */
const STARTS_OURS = new RegExp(
  String.raw`^\s*(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)*(?:exec\s+)?(?:(?:npx|bunx)(?:\s+(?:-y|--yes))?\s+|pnpm\s+dlx\s+|node\s+)?["']?(?:"[^"]*[\\/]|'[^']*[\\/]|[^\s"']*[\\/])?` +
    OURS.source.replace(/^\\b/, ''),
);

/** The commands of one hook entry: its `command`, `bash` and `powershell` fields (a string, or a list of words). */
function hookEntryCommands(h: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const key of ['command', 'bash', 'powershell']) {
    const v = h[key];
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v) && v.every((w) => typeof w === 'string')) out.push(v.join(' '));
  }
  return out;
}

/** Whether a hook command runs the OpenMorals hook: it starts with `openmorals hook <host>` (so a comment never counts). */
function runsOurs(command: string): boolean {
  return STARTS_OURS.test(command);
}

interface HookCount {
  events: Record<string, number>;
  openmorals: string[];
}

/** The hooks in a JSON hook file: per event, how many; and which events have a hook that runs openmorals. */
function jsonHooks(value: unknown, shape: HookShape): Parsed<HookCount> {
  if (!isObj(value)) return { ok: false, error: 'not a JSON object' };
  const map = shape === 'hooks' ? value['hooks'] : value;
  if (map === undefined) return { ok: true, value: { events: {}, openmorals: [] } };
  if (!isObj(map)) return { ok: false, error: 'its hooks are in a shape loads does not read' };
  const counts = new Map<string, number>();
  const ours = new Set<string>();
  for (const [event, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    let n = 0;
    for (const item of list) {
      if (!isObj(item)) continue;
      const hooks = Array.isArray(item['hooks']) ? item['hooks'].filter(isObj) : [item];
      n += hooks.length;
      if (hooks.some((h) => hookEntryCommands(h).some(runsOurs))) ours.add(event);
    }
    if (n > 0) counts.set(event, (counts.get(event) ?? 0) + n);
  }
  return { ok: true, value: { events: Object.fromEntries(counts), openmorals: [...ours] } };
}

/** The `[[hooks]]` tables of a TOML hook file (Mistral Vibe), by their `type`. */
function tomlHooks(text: string): Parsed<HookCount> {
  const r = tomlHookTables(text);
  if (r.unsure !== null) return { ok: false, error: `${r.unsure}, which loads does not read` };
  const counts = new Map<string, number>();
  const ours = new Set<string>();
  for (const t of r.tables) {
    const type = t.keys['type']?.value;
    const event = typeof type === 'string' ? type : '(no type)';
    counts.set(event, (counts.get(event) ?? 0) + 1);
    const command = t.keys['command']?.value;
    if (typeof command === 'string' && runsOurs(command)) ours.add(event);
  }
  return { ok: true, value: { events: Object.fromEntries(counts), openmorals: [...ours] } };
}

function hookFile(s: Scan, place: HookPlace, rel: string): LoadsHookFile {
  const base: LoadsHookFile = { path: shown(place.level, rel), level: place.level, events: null, openmorals: [], error: null, link: null };
  const r = readSettings(s, place.level, rel);
  if (r.kind === 'link') return { ...base, link: r.target };
  if (r.kind === 'error') return { ...base, error: r.error };
  let counted: Parsed<HookCount>;
  if (place.shape === 'toml') counted = tomlHooks(r.text);
  else {
    const parsed = parseJson(r.text);
    counted = parsed.ok ? jsonHooks(parsed.value, place.shape) : parsed;
  }
  if (!counted.ok) {
    s.unreadable.add(`${base.path}: ${counted.error}`);
    return { ...base, error: counted.error };
  }
  return { ...base, events: counted.value.events, openmorals: counted.value.openmorals };
}

function hooksOf(s: Scan, a: AgentFolders, links: LoadsLink[]): LoadsHooks | null {
  const t = a.hooks;
  if (t === undefined) return null;
  const files: LoadsHookFile[] = [];
  const seen = new Set<string>();
  for (const place of t.files) {
    if (place.unless !== undefined && expand(s, place.level, place.unless, links).length > 0) continue;
    for (const rel of expand(s, place.level, place.path, links)) {
      const key = shown(place.level, rel);
      if (seen.has(key)) continue;
      seen.add(key);
      files.push(hookFile(s, place, rel));
    }
  }
  const notCounted = (t.notCounted ?? []).filter((n) => expand(s, n.level, n.path, links).length > 0 && namesHooks(readSettings(s, n.level, n.path))).map((n) => ({ path: shown(n.level, n.path), level: n.level, why: n.why }));
  return { files, notCounted, onFailure: t.onFailure, sources: t.sources, read: t.read };
}

/** Whether a file that is not counted holds hooks at all: a `hooks` table or key. A file that could not be read might. */
function namesHooks(r: SettingsRead): boolean {
  if (r.kind !== 'text') return true;
  return /(^|\n)\s*(\[\[?\s*["']?hooks\b|["']?hooks["']?\s*[.=])/.test(withoutTomlComments(r.text));
}

const TOML_PART = String.raw`(?:[A-Za-z0-9_-]+|"(?:[^"\\]|\\.)*"|'[^']*')`;
const TOML_KEY = new RegExp(String.raw`^(${TOML_PART}(?:\s*\.\s*${TOML_PART})*)\s*=\s*(.*)$`);

/** A TOML key or table name split at its dots, quotes taken off; null when it cannot be read. */
function tomlName(text: string): string[] | null {
  const out: string[] = [];
  const re = new RegExp(String.raw`\s*(?:([A-Za-z0-9_-]+)|"((?:[^"\\]|\\.)*)"|'([^']*)')\s*(\.|$)`, 'y');
  let at = 0;
  while (at < text.length) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (m === null) return null;
    const part = m[1] ?? m[3] ?? tomlUnescape(m[2] ?? '');
    if (part === null) return null;
    out.push(part);
    at = re.lastIndex;
    if (m[4] === '') break;
  }
  return out.length === 0 || at < text.length ? null : out;
}

function tomlUnescape(body: string): string | null {
  try {
    return JSON.parse(`"${body}"`) as string;
  } catch {
    return null;
  }
}

/** A TOML string value on one line, or null. */
function tomlString(raw: string): string | null {
  const v = raw.trim();
  const basic = /^"((?:[^"\\]|\\.)*)"$/.exec(v);
  if (basic !== null) return tomlUnescape(basic[1] ?? '');
  const literal = /^'([^']*)'$/.exec(v);
  return literal === null ? null : (literal[1] ?? '');
}

/** How many brackets a piece of TOML opens and does not close, outside its strings. */
function openBrackets(text: string): number {
  const bare = text.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '');
  const n = (c: string): number => bare.split(c).length - 1;
  return n('[') - n(']') + n('{') - n('}');
}

/**
 * The MCP server names in a TOML file: `[mcp_servers.<name>]` tables (`tables`) or `[[mcp_servers]]` tables with a
 * `name` (`list`). Read line by line; a file that writes its servers any other way is not read, rather than read as none.
 */
function tomlServers(text: string, kind: 'tables' | 'list'): Parsed<string[]> {
  if (/"{3}|'{3}/.test(text)) return { ok: false, error: 'it holds a multi-line string, which loads does not read' };
  const shapeError: Parsed<string[]> = { ok: false, error: 'its MCP servers are in a shape loads does not read' };
  const names: string[] = [];
  const entries: { name: string | null }[] = [];
  let entry: { name: string | null } | null = null;
  let table: string[] = [];
  let depth = 0;
  for (const raw of withoutTomlComments(text).split('\n')) {
    const line = raw.trim();
    if (depth > 0) {
      depth += openBrackets(line);
      continue;
    }
    if (line === '') continue;
    if (line.startsWith('[')) {
      const header = /^(\[\[?)\s*([^[\]]*?)\s*(\]\]?)$/.exec(line);
      const name = header === null || (header[1] ?? '').length !== (header[3] ?? '').length ? null : tomlName(header[2] ?? '');
      if (header === null || name === null) return { ok: false, error: 'a table name in it cannot be read' };
      table = name;
      const list = header[1] === '[[';
      if (name[0] !== 'mcp_servers') {
        entry = null;
        continue;
      }
      if (kind === 'tables') {
        if (list || name.length === 1) return shapeError;
        const server = name[1] ?? '';
        if (!names.includes(server)) names.push(server);
      } else if (list && name.length === 1) {
        entry = { name: null };
        entries.push(entry);
      } else if (name.length === 1) return shapeError;
      continue;
    }
    const kv = TOML_KEY.exec(line);
    if (kv === null) continue;
    const key = tomlName(kv[1] ?? '');
    if (key === null) return { ok: false, error: 'a key in it cannot be read' };
    const full = [...table, ...key];
    if (full[0] === 'mcp_servers' && (table.length === 0 || (kind === 'tables' && table.length === 1))) return shapeError;
    if (kind === 'list' && entry !== null && table.length === 1 && key.length === 1 && key[0] === 'name') {
      const v = tomlString(kv[2] ?? '');
      if (v === null) return shapeError;
      entry.name = v;
    }
    depth = Math.max(0, openBrackets(kv[2] ?? ''));
  }
  if (kind === 'list') for (const e of entries) names.push(e.name ?? '(no name)');
  return { ok: true, value: names };
}

/** The server names under the keys `shape` names; `$project` is the project folder's full path. */
function jsonServers(s: Scan, value: unknown, shape: { json: readonly string[]; orTop?: boolean }): Parsed<string[]> {
  const shapeError: Parsed<string[]> = { ok: false, error: 'its MCP servers are in a shape loads does not read' };
  if (!isObj(value)) return { ok: false, error: 'not a JSON object' };
  let at: unknown = value;
  for (const [i, k] of shape.json.entries()) {
    const key = k === '$project' ? s.base.project : k;
    if (!isObj(at)) return shapeError;
    if (!Object.prototype.hasOwnProperty.call(at, key)) {
      if (i === 0 && shape.orTop === true) return { ok: true, value: Object.keys(value).filter((n) => isObj(value[n])) };
      return { ok: true, value: [] };
    }
    at = at[key];
  }
  return isObj(at) ? { ok: true, value: Object.keys(at) } : shapeError;
}

function mcpFile(s: Scan, place: McpPlace, rel: string): LoadsMcpFile {
  const base: LoadsMcpFile = { path: shown(place.level, rel), level: place.level, part: place.part ?? null, servers: null, error: null, link: null };
  const r = readSettings(s, place.level, rel);
  if (r.kind === 'link') return { ...base, link: r.target };
  if (r.kind === 'error') return { ...base, error: r.error };
  const shape = place.shape;
  let found: Parsed<string[]>;
  if ('toml' in shape) found = tomlServers(r.text, shape.toml);
  else {
    const parsed = parseJson(r.text);
    found = parsed.ok ? jsonServers(s, parsed.value, shape) : parsed;
  }
  if (!found.ok) {
    s.unreadable.add(`${base.path}: ${found.error}`);
    return { ...base, error: found.error };
  }
  return { ...base, servers: found.value };
}

function mcpOf(s: Scan, a: AgentFolders, links: LoadsLink[]): LoadsMcp | null {
  const t = a.mcp;
  if (t === undefined) return null;
  const files: LoadsMcpFile[] = [];
  for (const place of t.files) for (const rel of expand(s, place.level, place.path, links)) files.push(mcpFile(s, place, rel));
  return { files, sources: t.sources, read: t.read };
}

/** Whether a user-level path is there (a link or a path that cannot be looked at counts: something is there). */
function present(s: Scan, rel: string): boolean {
  const st = s.disk.stat(abs(s, 'user', rel));
  return st.ok || !st.missing;
}

type AccountFile = { file: LoadsAccountSetting; why: string | null };

/**
 * One settings file for the account-skills key: `rel` below `base`, each part looked at with lstat so a link is never
 * followed, shown by `label`. `why` says what kept it from being read, or that the value is not true or false.
 */
function accountFile(s: Scan, base: string, label: (rel: string) => string, rel: string, key: string, place: { level: 'config' | 'project'; honoured: boolean }): AccountFile {
  const path = label(rel);
  const out = (found: LoadsAccountSetting['found'], why: string | null = null): AccountFile => ({ file: { level: place.level, path, honoured: place.honoured, found }, why });
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const sub = parts.slice(0, i + 1);
    const st = s.disk.stat(join(base, ...sub));
    if (!st.ok) {
      if (st.missing) return out('no file');
      s.unreadable.add(`${label(sub.join('/'))}: ${st.error}`);
      return out('unreadable', `${label(sub.join('/'))} could not be read (${st.error})`);
    }
    if (st.kind === 'link') return out('link', `${label(sub.join('/'))} is a link, not followed`);
    if (i < parts.length - 1 && st.kind !== 'folder') return out('no file');
  }
  const text = readSettingsAt(s, join(base, ...parts), path);
  if (text.kind === 'link') return out('link', `${path} is a link, not followed`);
  if (text.kind === 'error') return out('unreadable', `${path} could not be read (${text.error})`);
  const parsed = parseJson(text.text);
  const bad = (error: string): AccountFile => {
    s.unreadable.add(`${path}: ${error}`);
    return out('unreadable', `${path} could not be read (${error})`);
  };
  if (!parsed.ok) return bad(parsed.error);
  if (!isObj(parsed.value)) return bad('not a JSON object');
  if (!Object.prototype.hasOwnProperty.call(parsed.value, key)) return out('not set');
  const v = parsed.value[key];
  if (typeof v === 'boolean') return out(v ? 'true' : 'false');
  return out('not true or false', `${key} is set to a value that is not true or false in ${path}`);
}

/**
 * The copies in the downloaded folder: `rel` below `base`, each part looked at with lstat so a link is never followed,
 * each entry's `SKILL.md` looked at with lstat only (never opened), at most `entriesPerFolder` entries.
 */
function downloadedIn(s: Scan, base: string, label: (rel: string) => string, rel: string): { list: LoadsDownloadedSkill[] | null; why: string | null } {
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const sub = parts.slice(0, i + 1);
    const st = s.disk.stat(join(base, ...sub));
    if (!st.ok) {
      if (st.missing) return { list: [], why: null };
      s.unreadable.add(`${label(sub.join('/'))}: ${st.error}`);
      return { list: null, why: `${label(sub.join('/'))} could not be read (${st.error})` };
    }
    if (st.kind === 'link') return { list: null, why: `${label(sub.join('/'))} is a link, not followed` };
    if (st.kind !== 'folder') return { list: [], why: null };
  }
  const at = join(base, ...parts);
  const r = s.disk.list(at);
  if (!r.ok) {
    if (r.missing) return { list: [], why: null };
    s.unreadable.add(`${label(rel)}: ${r.error}`);
    return { list: null, why: `${label(rel)} could not be read (${r.error})` };
  }
  const entries = [...r.entries].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  if (entries.length > s.limits.entriesPerFolder) s.cut.add(label(rel));
  const list: LoadsDownloadedSkill[] = [];
  for (const e of entries.slice(0, s.limits.entriesPerFolder)) {
    if (e.kind === 'link') {
      list.push({ name: e.name, bytes: null, link: s.disk.link(join(at, e.name)) ?? '(unreadable link)' });
      continue;
    }
    if (e.kind !== 'folder') continue;
    const st = s.disk.stat(join(at, e.name, 'SKILL.md'));
    if (!st.ok) {
      if (!st.missing) s.unreadable.add(`${label(`${rel}/${e.name}/SKILL.md`)}: ${st.error}`);
      continue;
    }
    if (st.kind === 'file') list.push({ name: e.name, bytes: st.bytes, link: null });
    else if (st.kind === 'link') list.push({ name: e.name, bytes: null, link: s.disk.link(join(at, e.name, 'SKILL.md')) ?? '(unreadable link)' });
  }
  return { list, why: null };
}

/**
 * What the agent's settings say about skills copied in from the person's account (read, never written). The config
 * folder is where the table's variable puts it (`CLAUDE_CONFIG_DIR`, an absolute path), else the table's folder in the
 * home. Off only when a file the agent takes the key from sets the off value, which no other file overrides (Claude
 * Code's settings page); otherwise "may", or "could not tell" when such a file could not be read. Null when nothing
 * shows the agent is used here.
 */
function accountSkillsOf(s: Scan, a: AgentFolders): LoadsAccountSkills | null {
  const t: AccountSkills | undefined = a.accountSkills;
  if (t === undefined) return null;
  // The same rule as the memory key (`src/hosts/claude-key.ts`): unset or empty is the home folder's, a relative value is not used.
  const place = configFolder(s.base.user, s.env, t.configDir.env, t.configDir.home);
  if (!place.moved && !present(s, t.configDir.home) && !t.usedWhen.some((u) => present(s, u))) return null;
  const files: AccountFile[] = [];
  let configDir: string | null = null;
  let noConfig: string | null = null;
  for (const f of t.files) {
    if (f.level === 'project') {
      files.push(accountFile(s, s.base.project, (r) => shown('project', r), f.path, t.key, f));
      continue;
    }
    if (!place.moved) {
      configDir = shown('user', t.configDir.home);
      files.push(accountFile(s, s.base.user, (r) => shown('user', r), `${t.configDir.home}/${f.path}`, t.key, f));
    } else if (!place.absolute) noConfig = `${t.configDir.env} is not a full path (${place.config}), so its settings were not read`;
    else {
      configDir = place.config;
      const parent = dirname(place.config);
      const name = basename(place.config);
      files.push(accountFile(s, parent, (r) => join(parent, ...r.split('/')), name === '' ? f.path : `${name}/${f.path}`, t.key, f));
    }
  }
  // The copies already downloaded, below the same config folder as the settings (the pages name ~/.claude/skills/synced
  // and do not say whether CLAUDE_CONFIG_DIR moves it; it moves the settings and the synced plugins, so it is followed).
  let downloadedFolder: string | null = null;
  let trashFolder: string | null = null;
  let downloaded: { list: LoadsDownloadedSkill[] | null; why: string | null } = { list: null, why: null };
  const dl = t.downloaded;
  if (dl !== undefined && !(place.moved && !place.absolute)) {
    if (!place.moved) {
      downloadedFolder = shown('user', `${t.configDir.home}/${dl.folder}`);
      trashFolder = shown('user', `${t.configDir.home}/${dl.trash}`);
      downloaded = downloadedIn(s, s.base.user, (r) => shown('user', r), `${t.configDir.home}/${dl.folder}`);
    } else {
      const parent = dirname(place.config);
      const name = basename(place.config);
      downloadedFolder = join(place.config, ...dl.folder.split('/'));
      trashFolder = join(place.config, ...dl.trash.split('/'));
      downloaded = downloadedIn(s, parent, (r) => join(parent, ...r.split('/')), name === '' ? dl.folder : `${name}/${dl.folder}`);
    }
  }
  const off = String(t.off);
  const honoured = files.filter((f) => f.file.honoured);
  const stopped = honoured.find((f) => f.file.found === off);
  const unsure = [...(noConfig === null ? [] : [noConfig]), ...honoured.flatMap((f) => (f.why === null ? [] : [f.why]))];
  const state: LoadsAccountSkills['state'] = stopped !== undefined ? 'off' : unsure.length > 0 ? 'unknown' : 'may';
  const why = stopped !== undefined ? `${t.key} is ${off} in ${stopped.file.path}` : unsure.length > 0 ? unsure.join('; ') : `no settings file read here sets ${t.key} to ${off}`;
  return { agent: a.id, name: a.name, what: t.what, where: t.where, when: t.when, includes: t.includes, seeThem: t.seeThem, state, why, key: t.key, off: t.off, configDir, files: files.map((f) => f.file), downloadedFolder, trashFolder, downloaded: downloaded.list, downloadedWhy: downloaded.why, notRead: t.notRead, cannotCheck: t.cannotCheck, since: t.since, sources: t.sources, read: t.read };
}

function sizeOf(instructions: readonly LoadsInstruction[], skills: readonly LoadsSkill[]): LoadsSize {
  let bytes = 0;
  let files = 0;
  let notCounted = 0;
  for (const x of [...instructions, ...skills]) {
    if (x.bytes === null) notCounted++;
    else {
      bytes += x.bytes;
      files++;
    }
  }
  return { bytes, aboutTokens: aboutTokens(bytes), files, notCounted };
}

function agentLoads(s: Scan, a: AgentFolders, notRead: LoadsNotRead[]): AgentLoads {
  const links: LoadsLink[] = [];
  const instructions = instructionsOf(s, a, notRead, links);
  const skills = [...a.projectSkills.flatMap((f) => skillsIn(s, 'project', f, links)), ...a.userSkills.flatMap((f) => skillsIn(s, 'user', f, links))];
  const memoryNotes: LoadsMemoryNote[] = [];
  const memory = a.memory.flatMap((m) => memoryIn(s, a, m, links, memoryNotes));
  const hooks = hooksOf(s, a, links);
  const mcp = mcpOf(s, a, links);
  return { id: a.id, name: a.name, live: a.live, read: a.read, sources: a.sources, note: a.note ?? null, instructions, skills, memory, memoryNotes, links, hooks, mcp, size: sizeOf(instructions, skills) };
}

const byText = <T>(key: (x: T) => string) => (x: T, y: T): number => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0);

export function buildLoadsReport(input: LoadsInput, disk: LoadsDisk): LoadsReport {
  const limits: LoadsLimits = { ...LOADS_LIMITS, ...input.limits };
  const s: Scan = { disk, limits, base: { project: input.project, user: input.home }, unreadable: new Set(), cut: new Set(), lists: new Map(), settings: new Map(), env: input.env ?? {} };
  const wanted = input.agents ?? [];
  const table = (input.table ?? AGENT_FOLDERS).filter((a) => wanted.length === 0 || wanted.includes(a.id));
  const notRead: LoadsNotRead[] = [];
  const agents = table.map((a) => agentLoads(s, a, notRead));
  const accountSkills = table.map((a) => accountSkillsOf(s, a)).filter((x): x is LoadsAccountSkills => x !== null);

  const every = new Map<string, LoadsEveryProject>();
  const note = (path: string, kind: LoadsEveryProject['kind'], agent: string): void => {
    const e = every.get(path) ?? { path, kind, agents: [] };
    if (!e.agents.includes(agent)) e.agents.push(agent);
    every.set(path, e);
  };
  for (const a of agents) {
    for (const f of a.instructions) if (f.level === 'user') note(f.path, 'instructions', a.id);
    for (const k of a.skills) if (k.level === 'user') note(`${k.folder}/${k.name}`, 'skill', a.id);
  }

  const twice = new Map<string, LoadsReadTwice>();
  for (const a of agents) {
    const byName = new Map<string, Set<string>>();
    for (const k of a.skills) byName.set(k.name, (byName.get(k.name) ?? new Set<string>()).add(k.folder));
    for (const [name, folders] of byName) {
      if (folders.size < 2) continue;
      const sorted = [...folders].sort();
      const key = `${name}\u0000${sorted.join('\u0000')}`;
      const e = twice.get(key) ?? { skill: name, folders: sorted, agents: [] };
      e.agents.push(a.id);
      twice.set(key, e);
    }
  }

  return {
    project: input.project,
    home: input.home,
    agents,
    everyProject: [...every.values()].sort(byText((e) => e.path)),
    accountSkills,
    readTwice: [...twice.values()].sort(byText((e) => `${e.skill}\u0000${e.folders.join('\u0000')}`)),
    notRead,
    unreadable: [...s.unreadable].sort(),
    cut: [...s.cut].sort(),
    limits,
    estimate: { ...LOADS_ESTIMATE },
  };
}

/** One user-level hook file as `--machine` read it: its text, taken from the same read as the counts (never read twice). */
export interface UserHookText {
  /** Shown as `~/...`. */
  path: string;
  shape: HookShape;
  text: string;
}

/** What `--machine` knows of one agent's user-level hooks. */
export interface UserLevelHooks {
  hooks: LoadsHooks | null;
  links: LoadsLink[];
  /** The files whose hooks were counted, with their text, for the fails-closed reading. */
  texts: UserHookText[];
  /** Folders of this agent's hook files with more entries than were gone through, shown as `~/...`. */
  cut: string[];
}

/**
 * `openmorals loads --machine` (Preview): each agent's hook files at user level only, read as `loads` reads them (the
 * same `openmorals hook <host>` test, links shown and never followed), with the links met on the way and the folders cut
 * at the entry limit. Nothing in a project is read: the project side of the scan is never asked for.
 */
export function userLevelHooks(home: string, disk: LoadsDisk, table: readonly AgentFolders[], limits?: Partial<LoadsLimits>): { agents: Map<string, UserLevelHooks>; unreadable: string[]; cut: string[] } {
  const s: Scan = { disk, limits: { ...LOADS_LIMITS, ...limits }, base: { project: home, user: home }, unreadable: new Set(), cut: new Set(), lists: new Map(), settings: new Map(), env: {} };
  const agents = new Map<string, UserLevelHooks>();
  const allCut = new Set<string>();
  for (const a of table) {
    const links: LoadsLink[] = [];
    const t = a.hooks;
    const files = (t?.files ?? []).filter((f) => f.level === 'user');
    if (t === undefined || files.length === 0) {
      agents.set(a.id, { hooks: null, links, texts: [], cut: [] });
      continue;
    }
    const user: AgentFolders = { ...a, hooks: { ...t, files, notCounted: (t.notCounted ?? []).filter((n) => n.level === 'user') } };
    // A cut is counted for each agent whose files are in that folder, so each scan of an agent starts with none.
    s.cut = new Set();
    const hooks = hooksOf(s, user, links);
    const texts: UserHookText[] = [];
    for (const f of hooks?.files ?? []) {
      if (f.events === null || f.link !== null || f.error !== null) continue;
      const rel = f.path.slice(2);
      const place = files.find((p) => nameMatchesPath(p.path, rel));
      const read = s.settings.get(abs(s, 'user', rel));
      if (read?.kind === 'text' && place !== undefined) texts.push({ path: f.path, shape: place.shape, text: read.text });
    }
    const cut = [...s.cut].sort();
    for (const c of cut) allCut.add(c);
    agents.set(a.id, { hooks, links, texts, cut });
  }
  return { agents, unreadable: [...s.unreadable].sort(), cut: [...allCut].sort() };
}

/** Whether a relative path is one a hook place's pattern names (a `*` stands for any name within one part). */
function nameMatchesPath(pattern: string, rel: string): boolean {
  const ps = pattern.split('/');
  const rs = rel.split('/');
  return ps.length === rs.length && ps.every((p, i) => nameMatches(p, rs[i] ?? ''));
}

/** One OpenMorals hook in a hook file, by the same test as the counts: its event, its group's matcher, and its own fields. */
export interface OurHookEntry {
  event: string;
  matcher: unknown;
  hook: Readonly<Record<string, unknown>>;
}

/**
 * The OpenMorals hooks of a hook file's text, read as `loads` counts them (`openmorals hook <host>` at the start of the
 * command), with the whole parsed file; null when the text cannot be read in that shape. A TOML table's keys come as
 * plain values.
 */
export function ourHookEntries(text: string, shape: HookShape): { value: unknown; entries: OurHookEntry[] } | null {
  if (shape === 'toml') {
    const r = tomlHookTables(text);
    if (r.unsure !== null) return null;
    const entries: OurHookEntry[] = [];
    for (const t of r.tables) {
      const hook = Object.fromEntries(Object.entries(t.keys).map(([k, v]) => [k, v.value]));
      const type = hook['type'];
      const command = hook['command'];
      if (typeof command === 'string' && runsOurs(command)) entries.push({ event: typeof type === 'string' ? type : '(no type)', matcher: undefined, hook });
    }
    return { value: null, entries };
  }
  const parsed = parseJson(text);
  if (!parsed.ok || !isObj(parsed.value)) return null;
  const map = shape === 'hooks' ? parsed.value['hooks'] : parsed.value;
  const entries: OurHookEntry[] = [];
  if (isObj(map)) {
    for (const [event, list] of Object.entries(map)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isObj(item)) continue;
        const nested = Array.isArray(item['hooks']);
        const hooks = nested ? (item['hooks'] as unknown[]).filter(isObj) : [item];
        for (const h of hooks) if (hookEntryCommands(h).some(runsOurs)) entries.push({ event, matcher: nested ? item['matcher'] : h['matcher'], hook: h });
      }
    }
  }
  return { value: parsed.value, entries };
}

function size(bytes: number | null, link: string | null): string {
  if (link !== null) return `link, not followed -> ${link}`;
  return bytes === null ? 'size unknown' : `${bytes} bytes`;
}

function estimated(bytes: number | null, link: string | null): string {
  return bytes === null || link !== null ? size(bytes, link) : `${bytes} bytes, about ${aboutTokens(bytes)} tokens`;
}

/** A name from a settings file as printed: anything but plain ASCII is escaped, and a long name is cut. */
function printable(name: string): string {
  const cut = name.length > 100 ? `${name.slice(0, 100)}...` : name;
  return cut.replace(/[^\x20-\x7e]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);
}

/**
 * Control and format characters (C0, DEL, C1, the Unicode format class and the line and paragraph separators), which a
 * terminal can act on (ESC clears the screen or sets the title, a CR overwrites the line) or which hide or reorder text
 * (0.70.0). A name, path or link target in the report is printed with each one escaped.
 */
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** A line of the text report with its control characters made visible as `\u{1b}`; other text unchanged. */
export function visibleText(s: string): string {
  return s.replace(CONTROL, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);
}

/**
 * JSON text with the control characters JSON.stringify leaves raw (DEL, C1, format, separators) escaped as `\uXXXX`;
 * the line ends of its layout stay (inside a string JSON.stringify has already escaped every C0 character).
 */
export function visibleJson(json: string): string {
  return json.replace(CONTROL, (c) => c === '\n' ? c : Array.from({ length: c.length }, (_x, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''));
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function hookLines(h: LoadsHooks, out: string[]): void {
  if (h.files.length + h.notCounted.length === 0) return;
  out.push('  Hooks (events, and how many hooks on each):');
  for (const f of h.files) {
    const what = f.link !== null ? size(null, f.link) : f.error !== null ? `could not be read: ${f.error}` : Object.keys(f.events ?? {}).length === 0 ? 'none' : Object.entries(f.events ?? {}).map(([e, n]) => `${printable(e)} ${n}`).join(', ');
    out.push(`    ${f.path}  ${f.level}  ${what}`);
  }
  for (const n of h.notCounted) out.push(`    ${n.path}  ${n.level}  not counted: ${n.why}`);
  const ours = h.files.filter((f) => f.openmorals.length > 0);
  const unknown = h.files.filter((f) => f.events === null).length + h.notCounted.length;
  if (ours.length > 0) out.push(`  OpenMorals hook: yes, on ${ours.map((f) => `${f.openmorals.map(printable).join(', ')} in ${f.path}`).join('; ')} (a hook whose command starts with openmorals hook; its matcher and what is done with its answer are not checked)`);
  else if (unknown > 0) out.push(`  OpenMorals hook: unknown; ${plural(unknown, 'file')} not read or not counted`);
  else out.push('  OpenMorals hook: not among them');
  const fail = h.onFailure;
  out.push(fail === null ? '  When a hook fails or times out: not in the table (the pages read do not say)' : `  When a hook fails or times out: ${fail.says} (documentation read ${fail.read}: ${fail.source})`);
}

function mcpLines(m: LoadsMcp, out: string[]): void {
  if (m.files.length === 0) return;
  out.push('  MCP servers (names only):');
  for (const f of m.files) {
    const what = f.link !== null ? size(null, f.link) : f.error !== null ? `could not be read: ${f.error}` : (f.servers ?? []).length === 0 ? 'none' : (f.servers ?? []).map(printable).join(', ');
    out.push(`    ${f.path}${f.part !== null ? ` (${f.part})` : ''}  ${f.level}  ${what}`);
  }
}

/** Copies named in the text report before the rest is left to `--json`. */
const DOWNLOADED_SHOWN = 10;

/**
 * Two lines for skills copied in from the person's account: whether they may load and any copies already downloaded,
 * then where the off value stops it. What was read and what cannot be checked are in `--json` and docs/loads.md.
 */
function accountLines(x: LoadsAccountSkills, out: string[]): void {
  const off = String(x.off);
  const state = x.state === 'may' ? `${x.what} may load in ${x.where} (${x.since} and later copies them in ${x.when}; ${x.why})` : `could not tell whether ${x.what} load in ${x.where}: ${x.why}`;
  const list = x.downloaded ?? [];
  let copies: string;
  if (list.length > 0) {
    const named = list.slice(0, DOWNLOADED_SHOWN).map((d) => `${d.name} (${d.link !== null ? 'link, not followed' : d.bytes === null ? 'size unknown' : `${d.bytes} bytes`})`);
    const more = list.length > DOWNLOADED_SHOWN ? `, and ${list.length - DOWNLOADED_SHOWN} more in --json` : '';
    copies = `downloaded copies found in ${x.downloadedFolder ?? ''}: ${named.join(', ')}${more} (names and sizes only, never opened; what the last sync left, ${x.seeThem})`;
  } else copies = `${x.downloadedWhy !== null ? `${x.downloadedWhy}, so ` : ''}loads cannot name them (${x.seeThem})`;
  out.push(`  ${x.agent}: ${state}; ${copies}.`);
  const stops = x.files
    .filter((f) => f.honoured)
    .map((f) => (f.level === 'config' ? `${f.path} (every project${x.trashFolder !== null ? `; it also moves the downloaded copies to ${x.trashFolder}` : ''})` : `${f.path} (this project only; it stops them loading and leaves the downloaded copies)`));
  if (x.configDir === null) stops.push('your user settings.json (every project)');
  const ignored = x.files.filter((f) => !f.honoured && f.found === off).map((f) => `; a ${off} in ${f.path} is ignored for this key`).join('');
  out.push(`    To stop it, set "${x.key}": ${off} in ${stops.join(' or ')}${ignored}; what was read and what was not checked: --json and docs/loads.md.`);
}

export function formatLoadsText(r: LoadsReport): string {
  const out: string[] = [];
  out.push("openmorals loads (Preview): what each coding agent would load here, from each agent's documentation.", `Project: ${r.project}`, `Home: ${r.home}`);
  out.push('Only the project folder itself is read, not its parents, except that a .git entry is looked for in each folder above it to find which Claude Code memory is this project\'s (git is not run). Memory files are listed by name and size and never opened. A link is shown and never followed. Nothing is written.');
  out.push(`Hooks are shown as events and counts, MCP servers by name: a hook's command and a server's command, arguments, environment and address are never shown. Sizes in tokens are estimates: one token for every ${r.estimate.bytesPerToken} bytes, a rule of thumb; no model was asked.`, '');
  for (const a of r.agents) {
    const settings = (a.hooks === null ? 0 : a.hooks.files.length + a.hooks.notCounted.length) + (a.mcp === null ? 0 : a.mcp.files.length);
    const empty = a.instructions.length + a.skills.length + a.memory.length + a.memoryNotes.length + a.links.length + settings === 0;
    out.push(`${a.id} (${a.name}): ${a.live ? 'checked in a live run' : 'not checked in a live run'}; documentation read ${a.read}${empty ? '; nothing found here' : ''}`);
    if (empty) continue;
    out.push(`  Sources: ${a.sources.join(' ')}`);
    if (a.note !== null) out.push(`  Note: ${a.note}`);
    if (a.instructions.length > 0) {
      out.push('  Instructions:');
      for (const f of a.instructions) out.push(`    ${f.path}  ${f.level}  ${estimated(f.bytes, f.link)}${f.via !== null ? `  (imported by ${f.via})` : ''}`);
    }
    if (a.skills.length > 0) {
      out.push('  Skills:');
      for (const k of a.skills) out.push(`    ${k.name}  ${k.folder}${k.link !== null ? `  ${size(null, k.link)}` : k.bytes !== null ? `  SKILL.md ${estimated(k.bytes, null)}` : ''}`);
    }
    if (a.instructions.length + a.skills.length > 0) {
      const z = a.size;
      out.push(`  Size (an estimate): ${z.bytes} bytes in ${plural(z.files, 'file')}, about ${z.aboutTokens} tokens${z.notCounted > 0 ? `; ${plural(z.notCounted, 'linked or unreadable file')} not counted` : ''}`);
    }
    if (a.memory.length > 0) {
      out.push('  Memory (names and sizes only, never opened):');
      for (const m of a.memory) out.push(`    ${m.folder}/${m.name}  ${size(m.bytes, m.link)}`);
    }
    for (const n of a.memoryNotes) out.push(n.folder !== null ? `  Memory folder: ${n.folder}: ${n.why}` : `  Memory not listed: ${n.place}: ${n.why}`);
    if (a.hooks !== null) hookLines(a.hooks, out);
    if (a.mcp !== null) mcpLines(a.mcp, out);
    if (a.links.length > 0) {
      out.push('  Links on the way:');
      for (const l of a.links) out.push(`    ${l.folder} -> ${l.target} (link, not followed)`);
    }
    out.push('');
  }
  if (out[out.length - 1] === '') out.pop();
  out.push('', 'Loads in every project (user level):');
  const account = r.accountSkills.filter((x) => x.state !== 'off');
  if (r.everyProject.length + account.length === 0) out.push('  none found');
  for (const e of r.everyProject) out.push(`  ${e.path} (${e.kind}): ${e.agents.join(', ')}`);
  for (const x of account) accountLines(x, out);
  out.push('', 'Read twice (one skill name in two folders one agent reads):');
  if (r.readTwice.length === 0) out.push('  none found');
  for (const e of r.readTwice) out.push(`  ${e.skill} in ${e.folders.join(' and ')}: ${e.agents.join(', ')}`);
  out.push('', 'Not read (there, and not read by that agent):');
  if (r.notRead.length === 0) out.push('  none found');
  for (const n of r.notRead) out.push(`  ${n.agent}: ${n.path}: ${n.why}`);
  if (r.unreadable.length > 0) {
    out.push('', 'Could not read (what these hold is missing from this report):');
    for (const u of r.unreadable) out.push(`  ${u}`);
  }
  if (r.cut.length > 0) {
    out.push('', `Stopped at the cap (${r.limits.entriesPerFolder} entries per folder, ${r.limits.memoryFiles} memory files per folder, ${r.limits.memoryDepth} folders deep for memory); more is there than is listed:`);
    for (const c of r.cut) out.push(`  ${c}`);
  }
  return `${out.map(visibleText).join('\n')}\n`;
}
