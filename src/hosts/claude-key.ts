import { lstatSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

/**
 * This project's Claude Code project key: the folder name under `<config>/projects/` where Claude Code keeps a
 * project's session transcripts and its auto memory. One function for every part of openmorals that needs it
 * (`openmorals loads` today), so they agree. It never runs git and never reads a file: the only look at the disk is
 * the `gitEntry` probe a caller gives `claudeMemoryKey`.
 *
 * From Claude Code's own pages, read 16 Dec 2026 (`CLAUDE_KEY_RULE.sources`):
 * - sessions.md, "Where transcripts are stored": `<project>` "is your working directory path with non-alphanumeric
 *   characters replaced by `-`"; a converted name over 200 characters is cut to 200 and "a hash of the full path" is
 *   appended. The page does not name the hash, so such a key is unknown here, never guessed.
 * - sessions.md, "Name the project directory yourself": `CLAUDE_CODE_PROJECT_DIR_NAME`, set beside `CLAUDE_CONFIG_DIR`,
 *   names the folder (1 to 64 letters, digits, hyphens or underscores, not a Windows device name); otherwise ignored.
 * - memory.md, "Storage location": memory is at `<config>/projects/<project>/memory/`, and `<project>` "is derived
 *   from the git repository, so all worktrees and subdirectories within the same repo share one auto memory
 *   directory. Outside a git repo, the project root is used instead."
 *
 * "Non-alphanumeric" is read as anything but the ASCII letters and digits, one dash per UTF-16 code unit. The page does
 * not say how a letter outside ASCII is treated; this reading is the one that matches the folder names seen on disk
 * (`-home-user`) and Qwen Code's copy of the rule. Paths that differ only in such characters share one key, and the
 * host shares their folder too. Letter case is kept.
 */
export const CLAUDE_KEY_RULE = Object.freeze({
  sources: Object.freeze(['https://code.claude.com/docs/en/sessions.md', 'https://code.claude.com/docs/en/memory.md']),
  read: '2026-12-16',
  /** The longest key computed here; longer names get a hash the pages do not specify. */
  maxLength: 200,
});

type Env = Readonly<Record<string, string | undefined>>;

/** What is at `<folder>/.git`: a folder (the top of a repository), a file (a worktree or a submodule), none, or not known. */
export type GitEntry = 'folder' | 'file' | 'none' | 'unknown';

interface ConfigPlace {
  /** Claude Code's config folder: `CLAUDE_CONFIG_DIR`, or `~/.claude`. */
  config: string;
  /** `<config>/projects`. */
  projects: string;
}

export type ClaudeProjectKey =
  | (ConfigPlace & { ok: true; key: string; from: 'transcript' | 'pinned' | 'start-folder' })
  | (ConfigPlace & { ok: false; why: string });

export type ClaudeMemoryKey =
  | (ConfigPlace & {
      ok: true;
      key: string;
      /** `repository`: the top folder of the git repository the start folder is in; `start-folder`: no repository found. */
      from: 'pinned' | 'repository' | 'start-folder';
      /** The repository's top folder, or null. */
      repo: string | null;
      /** `<projects>/<key>/memory`. */
      folder: string;
    })
  | (ConfigPlace & { ok: false; why: string });

/** Claude Code's folder name for a folder path; null when it would be longer than 200 characters (hash unknown). */
export function claudeKeyOf(folder: string): string | null {
  const key = folder.replace(/[^A-Za-z0-9]/g, '-');
  return key.length > CLAUDE_KEY_RULE.maxLength ? null : key;
}

const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

function pinnedName(env: Env): string | null {
  const name = env['CLAUDE_CODE_PROJECT_DIR_NAME'];
  if (name === undefined || name === '' || (env['CLAUDE_CONFIG_DIR'] ?? '') === '') return null;
  return /^[A-Za-z0-9_-]{1,64}$/.test(name) && !DEVICE.test(name) ? name : null;
}

/**
 * Where an agent's config folder is: `<home>/<folder>`, or the full path in the variable `variable` when it is set.
 * Unset or empty means the home folder's; a value that is not a full path is not used (`absolute: false`): the pages do
 * not say what it is resolved against. The one rule for every part of openmorals that reads Claude Code's folder
 * (`CLAUDE_CONFIG_DIR`); the folder table names the variable and folder (`AgentFolders.accountSkills.configDir`).
 */
export function configFolder(home: string, env: Env, variable = 'CLAUDE_CONFIG_DIR', folder = '.claude'): { config: string; moved: boolean; absolute: boolean } {
  const set = env[variable];
  if (set === undefined || set === '') return { config: join(home, folder), moved: false, absolute: true };
  return { config: set, moved: true, absolute: isAbsolute(set) };
}

function configPlace(home: string, env: Env): ConfigPlace | { why: string; config: string; projects: string } {
  const c = configFolder(home, env);
  const place = { config: c.config, projects: join(c.config, 'projects') };
  if (!c.absolute) return { why: `CLAUDE_CONFIG_DIR is not a full path (${c.config}), so where Claude Code keeps projects is not known`, ...place };
  return place;
}

function safeName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}

/**
 * This session's project key, for transcripts and a session's own folder. From the folder that holds the hook input's
 * `transcript_path` (the first folder below `<config>/projects` when the transcript is there, else its parent folder's
 * name); else `CLAUDE_CODE_PROJECT_DIR_NAME` where Claude Code honours it; else from the session's start folder. Never
 * from the current folder and never from git. Not ok when none gives a key: a caller then treats every folder under
 * `projects` as not this project's.
 */
export function claudeProjectKey(input: { transcriptPath?: string | null; startFolder?: string | null; home: string; env?: Env }): ClaudeProjectKey {
  const env = input.env ?? {};
  const place = configPlace(input.home, env);
  if ('why' in place) return { ok: false, why: place.why, config: place.config, projects: place.projects };
  const t = input.transcriptPath;
  if (t !== undefined && t !== null && t !== '') {
    if (!isAbsolute(t)) return { ok: false, why: 'the transcript path is not a full path', ...place };
    const parent = dirname(t);
    const rel = relative(place.projects, parent);
    // Only a transcript inside the projects folder names a key: a parent folder elsewhere could carry any name.
    const key = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) ? (rel.split(sep)[0] ?? '') : '';
    if (!safeName(key)) return { ok: false, why: 'the transcript is not inside a project folder of the Claude Code config folder', ...place };
    return { ok: true, key, from: 'transcript', ...place };
  }
  const pinned = pinnedName(env);
  if (pinned !== null) return { ok: true, key: pinned, from: 'pinned', ...place };
  const start = input.startFolder;
  if (start === undefined || start === null || start === '') return { ok: false, why: 'no transcript path and no start folder', ...place };
  if (!isAbsolute(start)) return { ok: false, why: 'the start folder is not a full path', ...place };
  const key = claudeKeyOf(start);
  if (key === null) return { ok: false, why: `its name would be longer than ${CLAUDE_KEY_RULE.maxLength} characters, and Claude Code then adds a hash its pages do not specify`, ...place };
  return { ok: true, key, from: 'start-folder', ...place };
}

/**
 * The key of the auto memory a session started in `startFolder` loads. Claude Code keeps one memory per git
 * repository, so this looks for a `.git` entry in the start folder and each folder above it, through `gitEntry`, and
 * never runs git. A `.git` folder marks the repository's top folder, whose key is used; no `.git` anywhere means the
 * start folder's key. A `.git` file (a worktree or a submodule) or one that could not be looked at is not ok: which
 * repository's memory loads there cannot be told without git.
 */
export function claudeMemoryKey(input: { startFolder?: string | null; home: string; env?: Env; gitEntry: (folder: string) => GitEntry }): ClaudeMemoryKey {
  const env = input.env ?? {};
  const place = configPlace(input.home, env);
  if ('why' in place) return { ok: false, why: place.why, config: place.config, projects: place.projects };
  const memoryOf = (key: string): string => join(place.projects, key, 'memory');
  const pinned = pinnedName(env);
  if (pinned !== null) return { ok: true, key: pinned, from: 'pinned', repo: null, folder: memoryOf(pinned), ...place };
  const start = input.startFolder;
  if (start === undefined || start === null || start === '' || !isAbsolute(start)) return { ok: false, why: 'no start folder given as a full path', ...place };
  let repo: string | null = null;
  for (let at = start; ; at = dirname(at)) {
    const g = input.gitEntry(at);
    if (g === 'folder') {
      repo = at;
      break;
    }
    const where = at === start ? 'this folder' : `the folder above it, ${at},`;
    if (g === 'file') return { ok: false, why: `${where} is a git worktree or submodule (its .git is a file), and Claude Code keeps the memory of the repository it belongs to, which loads does not find because it does not run git`, ...place };
    if (g === 'unknown') return { ok: false, why: `${join(at, '.git')} could not be looked at, so which git repository this folder is in is not known`, ...place };
    if (dirname(at) === at) break;
  }
  const keyFolder = repo ?? start;
  const key = claudeKeyOf(keyFolder);
  if (key === null) return { ok: false, why: `the key of ${keyFolder} would be longer than ${CLAUDE_KEY_RULE.maxLength} characters, and Claude Code then adds a hash its pages do not specify`, ...place };
  return { ok: true, key, from: repo === null ? 'start-folder' : 'repository', repo, folder: memoryOf(key), ...place };
}

/** What is at `<folder>/.git`, by one lstat (never git, never a read of the file): the `gitEntry` probe for the real disk. A link there is `unknown`. */
export function gitEntryAt(folder: string): GitEntry {
  try {
    const st = lstatSync(join(folder, '.git'), { throwIfNoEntry: false });
    if (st === undefined) return 'none';
    return st.isDirectory() ? 'folder' : st.isFile() ? 'file' : 'unknown';
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'none' : 'unknown';
  }
}
