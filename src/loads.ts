import { join, posix } from 'node:path';
import { AGENT_FOLDERS, type AgentFolders, type FolderLevel, type InstructionGroup, type MemoryPlace } from './hosts/folders.js';

/**
 * `openmorals loads` (Preview, 0.66.0): what each agent in the folder table (`src/hosts/folders.ts`) would load in this
 * project and for this user, from each agent's documentation. This file decides; it reads the disk only through the
 * `LoadsDisk` it is given (`src/loads-command.ts` gives the real one). It writes nothing. Every path is looked at part by
 * part with lstat, so a link is reported and never followed. A memory file is listed by name and size and never
 * opened: `head` is called only on an instruction file, to see whether it imports another.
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
}
export const LOADS_LIMITS: Readonly<LoadsLimits> = Object.freeze({ entriesPerFolder: 1000, depth: 6, memoryFiles: 500, memoryDepth: 3, importHeadBytes: 256 * 1024 });

export interface LoadsInput {
  project: string;
  home: string;
  /** Only these agent ids; all when absent or empty. */
  agents?: readonly string[];
  table?: readonly AgentFolders[];
  limits?: Partial<LoadsLimits>;
}

export interface LoadsInstruction {
  path: string;
  level: FolderLevel;
  /** Null for a link or a file that could not be read. */
  bytes: number | null;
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
}
export interface LoadsMemoryFile {
  name: string;
  folder: string;
  level: FolderLevel;
  bytes: number | null;
  link: string | null;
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
  /** Folders on the way that are links, and so were not looked into. */
  links: LoadsLink[];
}
export interface LoadsEveryProject {
  path: string;
  kind: 'instructions' | 'skill';
  agents: string[];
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
  /** One skill name in two folders that one agent reads. */
  readTwice: LoadsReadTwice[];
  /** Instruction files that are there and that an agent does not read. */
  notRead: LoadsNotRead[];
  /** Paths that could not be read, with why: what they hold is missing from the report. */
  unreadable: string[];
  /** Folders with more entries than were gone through. */
  cut: string[];
  limits: LoadsLimits;
}

interface Scan {
  disk: LoadsDisk;
  limits: LoadsLimits;
  base: Readonly<Record<FolderLevel, string>>;
  unreadable: Set<string>;
  cut: Set<string>;
  lists: Map<string, readonly LoadsEntry[] | null>;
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
  return { path: shown(level, rel), level, bytes, link, via };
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
      out.push({ name: e.name, folder: shown(level, folder), level, link: s.disk.link(abs(s, level, rel)) ?? '(unreadable link)' });
      continue;
    }
    if (e.kind !== 'folder') continue;
    const st = s.disk.stat(abs(s, level, `${rel}/SKILL.md`));
    if (!st.ok) {
      if (!st.missing) s.unreadable.add(`${shown(level, `${rel}/SKILL.md`)}: ${st.error}`);
      continue;
    }
    if (st.kind === 'file') out.push({ name: e.name, folder: shown(level, folder), level, link: null });
    else if (st.kind === 'link') out.push({ name: e.name, folder: shown(level, folder), level, link: s.disk.link(abs(s, level, `${rel}/SKILL.md`)) ?? '(unreadable link)' });
  }
  return out;
}

/** The folders a memory path with `*` parts names: each `*` one real folder, never a link. */
function memoryRoots(s: Scan, level: FolderLevel, path: string, links: LoadsLink[]): string[] {
  let current = [''];
  for (const part of path.split('/')) {
    const next: string[] = [];
    for (const prefix of current) {
      if (part !== '*') {
        next.push(prefix === '' ? part : `${prefix}/${part}`);
        continue;
      }
      const r = reach(s, level, prefix);
      if (r.kind === 'link') addLink(links, level, r.at, r.target);
      if (r.kind !== 'folder') continue;
      for (const e of listCapped(s, level, prefix) ?? []) {
        const rel = `${prefix}/${e.name}`;
        if (e.kind === 'folder') next.push(rel);
        else if (e.kind === 'link') addLink(links, level, rel, s.disk.link(abs(s, level, rel)) ?? '(unreadable link)');
      }
    }
    current = next;
  }
  return current;
}

/** Memory files by name and size, from folder entries and lstat only: no memory file is ever opened. */
function memoryIn(s: Scan, place: MemoryPlace, links: LoadsLink[]): LoadsMemoryFile[] {
  const out: LoadsMemoryFile[] = [];
  const level = place.level;
  const roots = place.path.includes('*') ? memoryRoots(s, level, place.path, links) : [place.path];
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

function agentLoads(s: Scan, a: AgentFolders, notRead: LoadsNotRead[]): AgentLoads {
  const links: LoadsLink[] = [];
  const instructions = instructionsOf(s, a, notRead, links);
  const skills = [...a.projectSkills.flatMap((f) => skillsIn(s, 'project', f, links)), ...a.userSkills.flatMap((f) => skillsIn(s, 'user', f, links))];
  const memory = a.memory.flatMap((m) => memoryIn(s, m, links));
  return { id: a.id, name: a.name, live: a.live, read: a.read, sources: a.sources, note: a.note ?? null, instructions, skills, memory, links };
}

const byText = <T>(key: (x: T) => string) => (x: T, y: T): number => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0);

export function buildLoadsReport(input: LoadsInput, disk: LoadsDisk): LoadsReport {
  const limits: LoadsLimits = { ...LOADS_LIMITS, ...input.limits };
  const s: Scan = { disk, limits, base: { project: input.project, user: input.home }, unreadable: new Set(), cut: new Set(), lists: new Map() };
  const wanted = input.agents ?? [];
  const table = (input.table ?? AGENT_FOLDERS).filter((a) => wanted.length === 0 || wanted.includes(a.id));
  const notRead: LoadsNotRead[] = [];
  const agents = table.map((a) => agentLoads(s, a, notRead));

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
    readTwice: [...twice.values()].sort(byText((e) => `${e.skill}\u0000${e.folders.join('\u0000')}`)),
    notRead,
    unreadable: [...s.unreadable].sort(),
    cut: [...s.cut].sort(),
    limits,
  };
}

function size(bytes: number | null, link: string | null): string {
  if (link !== null) return `link, not followed -> ${link}`;
  return bytes === null ? 'size unknown' : `${bytes} bytes`;
}

export function formatLoadsText(r: LoadsReport): string {
  const out: string[] = [];
  out.push("openmorals loads (Preview): what each coding agent would load here, from each agent's documentation.", `Project: ${r.project}`, `Home: ${r.home}`);
  out.push('Only the project folder itself is read, not its parents. Memory files are listed by name and size and never opened. A link is shown and never followed. Nothing is written.', '');
  for (const a of r.agents) {
    const empty = a.instructions.length + a.skills.length + a.memory.length + a.links.length === 0;
    out.push(`${a.id} (${a.name}): ${a.live ? 'checked in a live run' : 'not checked in a live run'}; documentation read ${a.read}${empty ? '; nothing found here' : ''}`);
    if (empty) continue;
    out.push(`  Sources: ${a.sources.join(' ')}`);
    if (a.note !== null) out.push(`  Note: ${a.note}`);
    if (a.instructions.length > 0) {
      out.push('  Instructions:');
      for (const f of a.instructions) out.push(`    ${f.path}  ${f.level}  ${size(f.bytes, f.link)}${f.via !== null ? `  (imported by ${f.via})` : ''}`);
    }
    if (a.skills.length > 0) {
      out.push('  Skills:');
      for (const k of a.skills) out.push(`    ${k.name}  ${k.folder}${k.link !== null ? `  ${size(null, k.link)}` : ''}`);
    }
    if (a.memory.length > 0) {
      out.push('  Memory (names and sizes only, never opened):');
      for (const m of a.memory) out.push(`    ${m.folder}/${m.name}  ${size(m.bytes, m.link)}`);
    }
    if (a.links.length > 0) {
      out.push('  Links on the way:');
      for (const l of a.links) out.push(`    ${l.folder} -> ${l.target} (link, not followed)`);
    }
    out.push('');
  }
  if (out[out.length - 1] === '') out.pop();
  out.push('', 'Loads in every project (user level):');
  if (r.everyProject.length === 0) out.push('  none found');
  for (const e of r.everyProject) out.push(`  ${e.path} (${e.kind}): ${e.agents.join(', ')}`);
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
  return `${out.join('\n')}\n`;
}
