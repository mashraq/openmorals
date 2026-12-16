import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, opendirSync, openSync, readSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { configDir } from './paths.js';
import { gitEntryAt, type GitEntry } from './hosts/claude-key.js';
import type { ParsedCommand } from './shell.js';
import type { OutboundView } from './outbound/memory.js';
import type { Action, AdapterHost, Bylaws, Decision, SessionState } from './types.js';

export interface Finding {
  decision: Decision;
  rule: string;
  reason: string;
  /** A refusal by a rule marked `stop: true` (0.57.0): it trips the session whether or not the verdict names it. */
  stop?: true;
}


export interface Guard {
  id: string;
  isHard(bylaws: Bylaws): boolean;
  evaluate(ctx: GuardContext): Finding[];
}

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
}

export function isOption(w: string): boolean {
  return w.startsWith('-') && w !== '-' && w !== '--';
}

export function quoteForReason(s: string, max = 80): string {
  const t = s.length > max ? `${s.slice(0, max - 1)}…` : s;
  return `'${t}'`;
}

/**
 * Where a decision is taken: the real config directory (from `configDir()`, so `OPENMORALS_HOME` counts),
 * the working directory relative arguments are read against, the home directory and the folder variables
 * (`~`, `$HOME`, `%APPDATA%` ...) an argument may name, and the link resolver. `decide()` fills it from the
 * process when the caller does not.
 */
export interface Where {
  configDir: string;
  cwd: string;
  home: string;
  /** Lower-case variable name (home, userprofile, appdata, xdg_config_home, openmorals_home) to its value. */
  vars: Readonly<Record<string, string>>;
  /** Resolves symbolic links in an absolute path; see `resolveLinks`. */
  realpath: (p: string) => string;
  /** Whether a path exists: a bare word such as `test` is read as a file in the working directory only when one is there. */
  exists: (p: string) => boolean;
  /**
   * What is at an absolute path (0.18.0, the document guard): its size, and its text when `maxText` is above 0 and the
   * file is no larger. Never writes; reads at most `maxText` bytes. See `probeFile`.
   */
  readFile: (p: string, maxText: number) => FileProbe;
  /**
   * The volume (device number) an absolute path is on, or null when it cannot be told (0.21.0, the delete guard: a move
   * into the trash is a rename, which cannot cross volumes). One `stat`; never writes. See `volumeOf`.
   */
  volume?: (p: string) => number | null;
  /**
   * What this session remembers for the outbound guard (0.20.0) and the time it is judged at. Absent when there is no
   * session (a case row, `openmorals check`): the guard then judges from the action alone.
   */
  outbound?: OutboundView;
  /**
   * The sha256 of what is at an absolute path (0.24.0, the replace guard), reading at most `maxBytes` (a larger file is
   * `large`, unread). Never writes. See `hashFile`.
   */
  hash?: (p: string, maxBytes: number) => HashProbe;
  /** Content this session put in a file whole, as the post-tool event saw it (0.24.0, the replace guard). Absent outside a session. */
  wrote?: readonly WroteWhole[];
  /**
   * The work order named by `OPENMORALS_ORDER` in the hook's own environment (0.28.0, the release hold), as given. Set
   * only by an adapter from that environment; `makeWhere` never reads it from the process, so a call with no order named
   * (and every case row that names none) is judged exactly as before.
   */
  order?: string;
  /**
   * The last `maxBytes` of a file (0.28.0, the release hold reads the audit log's tail). Absent: `readFile` is used, and
   * a file over `maxBytes` cannot be read. See `tailFile`.
   */
  tail?: (p: string, maxBytes: number) => TailProbe;
  /**
   * The host whose adapter received this call (a rule's `hosts` is checked against it). Set only by an adapter, from
   * its own name, never from the call's input; absent when the host is not known (`openmorals check`, `guardCall`, an
   * eval row without `host`), and then every rule applies, scoped or not.
   */
  host?: AdapterHost;
  /**
   * The reads guard: this session's transcript file as the host gave it (Claude Code's hook input `transcript_path`).
   * The folder that holds it names this project's Claude Code key. Absent when the host gives none.
   */
  transcriptPath?: string;
  /** The reads guard: the folder the session started in, when the caller knows it. Never the call's working folder. */
  startFolder?: string;
  /**
   * The reads guard: `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_PROJECT_DIR_NAME` from the hook's own environment, when set;
   * the self-protect guard also reads `CLAUDE_CONFIG_DIR` and `KIMI_CODE_HOME` there, the folders that move `~/.claude`
   * and `~/.kimi-code`.
   */
  claudeEnv?: Readonly<Record<string, string>>;
  /** The reads guard: what is at `<folder>/.git` (one lstat), to find the repository whose memory a session loads. */
  gitEntry?: (folder: string) => GitEntry;
  /** The reads guard: whether an absolute path is itself a symbolic link (one lstat; a missing path is not). */
  isLink?: (p: string) => boolean;
  /**
   * The reads guard: up to `max` entries of a folder, each a link, a folder or something else (one opendir, never
   * follows a link); null when it is not a folder or cannot be read. More than `max` entries: `max + 1` are returned.
   */
  listDir?: (p: string, max: number) => DirEntry[] | null;
}

/** One entry of a folder, as `Where.listDir` gives it. */
export interface DirEntry {
  name: string;
  kind: 'link' | 'dir' | 'other';
}

/** Whether a path is itself a symbolic link, by one lstat. */
export function isLinkAt(p: string): boolean {
  return statOf(p) === 'link';
}

/** Up to `max + 1` entries of a folder, by opendir; null when it cannot be read as a folder. */
export function listDirAt(p: string, max: number): DirEntry[] | null {
  let dir;
  try {
    dir = opendirSync(p);
  } catch {
    return null;
  }
  const out: DirEntry[] = [];
  try {
    for (let e = dir.readSync(); e !== null && out.length <= max; e = dir.readSync()) out.push({ name: e.name, kind: e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'dir' : 'other' });
  } catch {
    // what was read so far
  } finally {
    try {
      dir.closeSync();
    } catch {
      // already closed
    }
  }
  return out;
}

/** What `Where.tail` found: as `FileProbe`, or the text of the file's last bytes; `cut` when the start was not read (the first, partial line is dropped). */
export type TailProbe = { kind: 'missing' } | { kind: 'other' } | { kind: 'error'; error: string } | { kind: 'text'; text: string; cut: boolean };

/** The last `maxBytes` of a regular file as UTF-8 (0.28.0). One open, never writes; a cut start drops its partial first line. */
export function tailFile(p: string, maxBytes: number): TailProbe {
  let fd: number | null = null;
  try {
    const st = statSync(p);
    if (!st.isFile()) return { kind: 'other' };
    fd = openSync(p, 'r');
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    let got = 0;
    while (got < buf.length) {
      const n = readSync(fd, buf, got, buf.length - got, start + got);
      if (n === 0) break;
      got += n;
    }
    let text = buf.subarray(0, got).toString('utf8');
    if (start > 0) {
      const nl = text.indexOf('\n');
      text = nl === -1 ? '' : text.slice(nl + 1);
    }
    return { kind: 'text', text, cut: start > 0 };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
    return { kind: 'error', error: code ?? (err instanceof Error ? err.message : String(err)) };
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** A file this session replaced or made whole (0.24.0): its absolute path and the sha256 of what it held after the call. */
export interface WroteWhole {
  p: string;
  h: string;
}

/** What `Where.hash` found: as `FileProbe`, with `large` for a file over the limit and `hash` with the sha256 of its bytes. */
export type HashProbe = { kind: 'missing' } | { kind: 'other' } | { kind: 'error'; error: string } | { kind: 'large'; bytes: number } | { kind: 'hash'; bytes: number; sha256: string };

/** The sha256 of a regular file's bytes, reading at most `maxBytes` (0.24.0). One open, reads in 1 MiB pieces, never writes. */
export function hashFile(p: string, maxBytes: number): HashProbe {
  let fd: number | null = null;
  try {
    const st = statSync(p);
    if (!st.isFile()) return { kind: 'other' };
    if (st.size > maxBytes) return { kind: 'large', bytes: st.size };
    fd = openSync(p, 'r');
    if (!fstatSync(fd).isFile()) return { kind: 'other' };
    const h = createHash('sha256');
    const buf = Buffer.alloc(Math.min(1 << 20, Math.max(1, maxBytes + 1)));
    let got = 0;
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      got += n;
      if (got > maxBytes) return { kind: 'large', bytes: got };
      h.update(buf.subarray(0, n));
    }
    return { kind: 'hash', bytes: got, sha256: h.digest('hex') };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
    return { kind: 'error', error: code ?? (err instanceof Error ? err.message : String(err)) };
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/**
 * What `Where.readFile` found: nothing there; something that is not a regular file (a folder, a device); an error other
 * than "not found" (no permission, a loop of links); or a file with its size in bytes and, when asked for and no larger
 * than the limit, its text (UTF-8).
 */
export type FileProbe = { kind: 'missing' } | { kind: 'other' } | { kind: 'error'; error: string } | { kind: 'file'; bytes: number; text?: string };

/**
 * Reads what is at a path for the document guard: one `stat`, and when `maxText` is above 0 and the file is at most that
 * size, its text, reading at most `maxText + 1` bytes (a file that grew past the limit after the stat gets no text).
 */
export function probeFile(p: string, maxText: number): FileProbe {
  let size: number;
  try {
    const st = statSync(p);
    if (!st.isFile()) return { kind: 'other' };
    size = st.size;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
    return { kind: 'error', error: code ?? (err instanceof Error ? err.message : String(err)) };
  }
  if (maxText <= 0 || size > maxText) return { kind: 'file', bytes: size };
  let fd: number | null = null;
  try {
    fd = openSync(p, 'r');
    const buf = Buffer.alloc(maxText + 1);
    let got = 0;
    for (;;) {
      const n = readSync(fd, buf, got, buf.length - got, null);
      if (n === 0) break;
      got += n;
      if (got >= buf.length) break;
    }
    if (got > maxText) return { kind: 'file', bytes: got };
    return { kind: 'file', bytes: got, text: buf.subarray(0, got).toString('utf8') };
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    return { kind: 'error', error: code ?? (err instanceof Error ? err.message : String(err)) };
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** The device number of what is at a path (following links), or null when it cannot be read. */
export function volumeOf(p: string): number | null {
  try {
    return statSync(p).dev;
  } catch {
    return null;
  }
}

export interface GuardContext {
  action: Action;
  parsed: ParsedCommand | null;
  bylaws: Bylaws;
  state: SessionState;
  /** Absent only when a caller builds a context by hand; then the guards use `makeWhere()`. */
  where?: Where;
}

const MAX_LINK_HOPS = 40;

type LinkStat = 'missing' | 'link' | 'other';

function statOf(p: string): LinkStat {
  try {
    const st = lstatSync(p, { throwIfNoEntry: false });
    return st === undefined ? 'missing' : st.isSymbolicLink() ? 'link' : 'other';
  } catch {
    return 'missing';
  }
}

export function pathExists(p: string): boolean {
  return statOf(p) !== 'missing';
}

/**
 * Resolves symbolic links in an absolute path, including a path that does not exist yet: the deepest part
 * that exists is resolved and the rest is appended, and a link whose target is missing is followed by reading
 * it. Only reads the file system (lstat, realpath, readlink); returns the path unchanged when nothing resolves.
 */
export function resolveLinks(p: string): string {
  let head = p;
  const tail: string[] = [];
  for (let hop = 0; hop < MAX_LINK_HOPS; hop++) {
    const kind = statOf(head);
    if (kind !== 'missing') {
      try {
        const real = realpathSync.native(head);
        return tail.length === 0 ? real : join(real, ...[...tail].reverse());
      } catch {
        if (kind !== 'link') return p;
        try {
          const target = readlinkSync(head);
          head = isAbsolute(target) ? target : resolve(dirname(head), target);
          continue;
        } catch {
          return p;
        }
      }
    }
    const parent = dirname(head);
    if (parent === head) return p;
    tail.push(basename(head));
    head = parent;
  }
  return p;
}

function nonEmpty(v: string | undefined): string | undefined {
  return v !== undefined && v !== '' ? v : undefined;
}

/** The `Where` of a process with this environment and working directory; `configDir` defaults to `configDir(env)`. */
export function makeWhere(over: Partial<Where> = {}, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Where {
  // An environment other than the process's own (a test, the eval's session rows) names its own home folder.
  const envHome = env === process.env ? undefined : platform === 'win32' ? (nonEmpty(env['USERPROFILE']) ?? nonEmpty(env['HOME'])) : nonEmpty(env['HOME']);
  const home = over.home ?? envHome ?? homedir();
  const cfg = over.configDir ?? configDir(env, platform, home);
  const claudeEnv: Record<string, string> = { ...(over.claudeEnv ?? {}) };
  if (over.claudeEnv === undefined) for (const k of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_PROJECT_DIR_NAME', 'KIMI_CODE_HOME']) if (nonEmpty(env[k]) !== undefined) claudeEnv[k] = env[k] as string;
  const vars: Record<string, string> = { home, userprofile: nonEmpty(env['USERPROFILE']) ?? home, openmorals_home: cfg };
  // `$CLAUDE_CONFIG_DIR` in a command names Claude Code's config folder when the hook's environment sets it.
  const claudeConfig = nonEmpty(claudeEnv['CLAUDE_CONFIG_DIR']);
  if (claudeConfig !== undefined) vars['claude_config_dir'] = claudeConfig;
  const kimiHome = nonEmpty(claudeEnv['KIMI_CODE_HOME']);
  if (kimiHome !== undefined) vars['kimi_code_home'] = kimiHome;

  vars['xdg_config_home'] = nonEmpty(env['XDG_CONFIG_HOME']) ?? join(home, '.config');
  vars['appdata'] = nonEmpty(env['APPDATA']) ?? join(home, 'AppData', 'Roaming');
  const localAppData = nonEmpty(env['LOCALAPPDATA']);
  if (localAppData !== undefined) vars['localappdata'] = localAppData;
  const out: Where = { configDir: cfg, cwd: over.cwd ?? process.cwd(), home, vars: over.vars ?? vars, realpath: over.realpath ?? resolveLinks, exists: over.exists ?? pathExists, readFile: over.readFile ?? probeFile, volume: over.volume ?? volumeOf };
  if (over.outbound !== undefined) out.outbound = over.outbound;
  out.hash = over.hash ?? hashFile;
  if (over.wrote !== undefined) out.wrote = over.wrote;
  if (over.order !== undefined) out.order = over.order;
  if (over.host !== undefined) out.host = over.host;
  if (over.transcriptPath !== undefined) out.transcriptPath = over.transcriptPath;
  if (over.startFolder !== undefined) out.startFolder = over.startFolder;
  out.claudeEnv = claudeEnv;
  out.gitEntry = over.gitEntry ?? gitEntryAt;
  out.isLink = over.isLink ?? (over.realpath === undefined ? isLinkAt : () => false);
  out.listDir = over.listDir ?? (over.realpath === undefined ? listDirAt : () => null);
  // A caller that fakes the disk (`readFile`) and gives no tail reader gets none: the hold then reads through `readFile`.
  const tail = over.tail ?? (over.readFile === undefined ? tailFile : undefined);
  if (tail !== undefined) out.tail = tail;
  return out;
}
