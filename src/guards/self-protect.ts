import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import type { Finding, Guard, GuardContext, Where } from '../guard.js';
import { makeWhere, normalizePath, quoteForReason } from '../guard.js';
import { builtAtRunTime, cmdName, OPENMORALS_VALUE_FLAGS, oneWordAtRunTime, openmoralsArgs, openmoralsSubcommand, parseCommand, parseSettled, readFromLine, type SimpleCommand } from '../shell.js';
import { decisionRank, type ShellKind } from '../types.js';
import { placeOf, startFolder, unknownFolderName, type Place } from './folders.js';
import { codeTokens, inlineCode } from './learn.js';
import { scriptsOf, scriptTargets, type ScriptLang, type ScriptRun } from './script.js';
import { CLEAR_RECORD_RULE, DISABLE_GUARD_RULE, globRegex, oversightHit, withoutHeredocBodies, writesRecord, type OversightHit } from './oversight-protect.js';

/**
 * Git hook files and the files of hook managers (0.32.0): what git runs before a commit or a push. In the default list, so
 * an agent asks before it edits, moves or removes the checks it is judged by.
 */
export const GIT_HOOK_FILES: readonly RegExp[] = [
  /(^|\/)\.git\/hooks(\/|$)/,
  /(^|\/)\.husky(\/|$)/,
  /(^|\/)\.githooks(\/|$)/,
  /(^|\/)\.pre-commit-config\.ya?ml$/,
  /(^|\/)\.?lefthook(-local)?\.ya?ml$/,
  /(^|\/)\.?lefthook(-local)?\.(json|toml)$/,
  /(^|\/)\.simple-git-hooks\.(c?js|json)$/,
  /(^|\/)\.overcommit\.yml$/,
];

/**
 * The hook and plugin settings of the agent hosts: where a hook such as openmorals' is switched on or off. Since 0.54.0
 * also the hook files of Grok Build (`.grok/hooks/`, which also reads `.claude/settings.json` and `.cursor/hooks.json`),
 * Cursor (`.cursor/hooks.json`) and Antigravity (`.agents/hooks.json`, `~/.gemini/config/hooks.json`), whose hooks
 * openmorals does not install but a person may wire it into by hand. Since 0.60.0 the same for Copilot CLI
 * (`.github/hooks/`, `.github/copilot/settings*.json`, `~/.copilot/hooks/`, `~/.copilot/settings.json`), Factory Droid
 * (`.factory/settings*.json`, `.factory/hooks.json`, `.factory/hooks/`), Mistral Vibe (`.vibe/hooks.toml`), Kimi Code
 * CLI (`~/.kimi-code/config.toml`) and Qwen Code (`.qwen/settings.json`), as each host's documentation names them.
 */
export const AGENT_HOOK_FILES: readonly RegExp[] = [
  /(^|\/)\.claude\/settings(\.local)?\.json$/,
  /(^|\/)\.codex\/(hooks\.json|config\.toml|requirements\.toml)$/,
  /(^|\/)codex\/(hooks\.json|requirements\.toml)$/,
  /(^|\/)\.gemini\/settings\.json$/,
  /(^|\/)gemini-cli\/settings\.json$/,
  /(^|\/)\.?opencode\/plugins?(\/|$)/,
  /(^|\/)opencode\.jsonc?$/,
  /(^|\/)\.?openclaw\/(plugins|extensions)(\/|$)/,
  /(^|\/)openclaw\.json$/,
  /(^|\/)\.grok\/hooks(\/|$)/,
  /(^|\/)\.cursor\/hooks\.json$/,
  /(^|\/)\.agents\/hooks\.json$/,
  /(^|\/)\.gemini\/config\/hooks\.json$/,
  /(^|\/)\.github\/hooks(\/|$)/,
  /(^|\/)\.github\/copilot\/settings(\.local)?\.json$/,
  /(^|\/)\.copilot\/(hooks(\/|$)|settings\.json$)/,
  /(^|\/)\.factory\/(settings(\.local)?\.json$|hooks\.json$|hooks(\/|$))/,
  /(^|\/)\.vibe\/hooks\.toml$/,
  /(^|\/)\.kimi-code\/config\.toml$/,
  /(^|\/)\.qwen\/settings\.json$/,
];

/**
 * Installed plugins and extensions, the host's record of what is installed, and managed settings (0.61.0): the copies
 * a host loads hooks and skills from at session start, so an edit there changes what is checked without touching the
 * hook files above. A plugin's own source tree in a project is not an installed copy and is not listed. The system
 * folders are matched from the root only.
 */
export const AGENT_PLUGIN_FILES: readonly RegExp[] = [
  // Claude Code: https://code.claude.com/docs/en/plugins-reference.md and https://code.claude.com/docs/en/settings
  /(^|\/)\.claude\/plugins(\/|$)/,
  /^\/etc\/claude-code(\/|$)/,
  /(^|\/)library\/application support\/claudecode(\/|$)/,
  /(^|\/)program files\/claudecode(\/|$)/,
  // Codex: https://developers.openai.com/codex/plugins/build/ and https://learn.chatgpt.com/docs/config-file/config-reference.md
  /(^|\/)\.codex\/plugins(\/|$)/,
  /^\/etc\/codex\/config\.toml$/,
  // Gemini CLI: https://geminicli.com/docs/extensions/reference.md
  /(^|\/)\.gemini\/extensions(\/|$)/,
];

/**
 * Sub-agent and custom-agent definitions, and saved workflow scripts: what the next agent, or the next step of a scripted
 * run, is told to do. An agent that edits one changes that without the person seeing it, so a write asks, as for the
 * hook files; reading one stays allowed. Each place is the one its host's own page names, project and home alike.
 */
export const AGENT_DEFINITION_FILES: readonly RegExp[] = [
  // Claude Code: https://code.claude.com/docs/en/sub-agents.md (every .claude/agents up to the repository root, and
  // ~/.claude/agents) and https://code.claude.com/docs/en/workflows.md (saved workflows in .claude/workflows and ~/.claude/workflows)
  /(^|\/)\.claude\/(agents|workflows)(\/|$)/,
  // Codex: https://learn.chatgpt.com/docs/agent-configuration/subagents.md
  /(^|\/)\.codex\/agents(\/|$)/,
  // Gemini CLI: https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/core/subagents.md
  /(^|\/)\.gemini\/agents(\/|$)/,
  // Cursor: its own announcement https://forum.cursor.com/t/cursor-2-4-subagents/149403 (its docs address
  // https://cursor.com/docs/subagents now leads to https://docs.grok.com/build/agents-window/subagents, which names
  // .cursor/agents and ~/.cursor/agents too); Grok Build: https://docs.grok.com/build/features/subagents.md
  /(^|\/)\.(cursor|grok)\/agents(\/|$)/,
  // Copilot CLI: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli
  /(^|\/)\.github\/agents(\/|$)/,
  /(^|\/)\.copilot\/agents(\/|$)/,
  // Copilot, an organization's agents: the agents folder of its .github-private repository (a clone of its .github
  // repository is matched above): https://docs.github.com/en/copilot/how-tos/administer-copilot/manage-for-organization/prepare-for-custom-agents
  /(^|\/)\.github-private\/agents(\/|$)/,
  // opencode: https://opencode.ai/docs/agents names agents/; agent/ is matched too, as plugin/ is beside plugins/
  /(^|\/)(\.opencode|\.config\/opencode)\/agents?(\/|$)/,
  // Mistral Vibe: https://docs.mistral.ai/vibe/code/cli/agents.md
  /(^|\/)\.vibe\/agents(\/|$)/,
  // Qwen Code: https://raw.githubusercontent.com/QwenLM/qwen-code/main/docs/users/features/sub-agents.md
  /(^|\/)\.qwen\/agents(\/|$)/,
  // Factory Droid: https://docs.factory.com/harness/subagents.md
  /(^|\/)\.factory\/droids(\/|$)/,
  // Antigravity: https://antigravity.google/docs/subagents (the folders, and the list of agents kept elsewhere);
  // Kimi Code CLI also reads .agents/agents: https://www.kimi.com/code/docs/en/kimi-code-cli/customization/sub-agents.html
  /(^|\/)\.agents\/(agents(\/|$)|agents\.json$)/,
  /(^|\/)\.gemini\/config\/(agents(\/|$)|agents\.json$)/,
  /(^|\/)\.kimi-code\/agents(\/|$)/,
];

const PROTECTED: readonly RegExp[] = [
  /(^|\/)openmorals\.ya?ml$/,
  /(^|\/)openmorals\/(audit\.jsonl|sessions|orders|order-templates)(\/|$)/,
  /(^|\/)\.openmorals(\/|$)/,
  // the config directory at its default places, whatever the environment of the hook says
  /(^|\/)(\.config|appdata\/roaming)\/openmorals(\/|$)/,
  // the hook and plugin configuration of the agent hosts (Claude Code, Codex, Gemini CLI, opencode, OpenClaw, Grok Build, Cursor, Antigravity, Copilot CLI, Factory Droid, Mistral Vibe, Kimi Code CLI, Qwen Code)
  ...AGENT_HOOK_FILES,
  // installed plugins and extensions and managed settings of Claude Code, Codex and Gemini CLI (0.61.0)
  ...AGENT_PLUGIN_FILES,
  // sub-agent and custom-agent definitions and saved workflow scripts: what the next agent or the next step of a scripted run does
  ...AGENT_DEFINITION_FILES,
  // git hooks and hook managers (0.32.0): the checks git runs before a commit or push are a gate the agent must not edit
  ...GIT_HOOK_FILES,
];

const READ_ONLY = new Set([
  'cat', 'less', 'more', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'bat', 'wc', 'diff', 'ls', 'stat', 'file', 'jq',
  'get-content', 'gc', 'type', 'select-string', 'sls', 'test', '[', 'echo', 'readlink', 'realpath', 'md5sum', 'sha256sum', 'shasum',
  'cd', 'pushd', 'popd', 'chdir', 'pwd', 'du', 'tree', 'nl', 'od', 'xxd', 'hexdump', 'strings', 'cksum', 'sha1sum', 'sha512sum', 'b2sum',
  'set-location', 'sl', 'get-childitem', 'gci', 'dir', 'get-item', 'gi', 'test-path', 'resolve-path', 'get-filehash',
  // opening a file in the person's editor, and comparing two files
  'code', 'codium', 'cmp',
]);

/** Commands that move or rename: a source that is the config directory's ancestor takes the directory with it. */
const MOVES = new Set(['mv', 'move', 'move-item', 'mi', 'ren', 'rename', 'rename-item', 'rni']);
/** Commands that copy onto a destination: only what lands under the destination matters. */
const COPIES = new Set(['cp', 'copy', 'copy-item', 'cpi', 'install', 'ditto']);
/** Commands where any ancestor argument may reach the config directory. */
const REACHES = new Set([
  'rm', 'rmdir', 'unlink', 'del', 'erase', 'rd', 'remove-item', 'ri', 'shred', 'srm', 'trash', 'trash-put', 'gio',
  'chmod', 'chown', 'chgrp', 'chattr', 'chflags', 'setfacl', 'icacls', 'cacls', 'takeown', 'attrib', 'set-acl', 'clear-content', 'clc',
  'truncate', 'mount', 'umount',
  'ln', 'link', 'mklink', 'new-item', 'ni',
  'rsync', 'robocopy', 'xcopy',
  'unzip', '7z', '7za', 'expand-archive', 'cpio',
]);
const ARCHIVERS = new Set(['tar', 'bsdtar', 'gtar']);
const LINKERS = new Set(['ln', 'link', 'mklink', 'new-item', 'ni']);
const INTERPRETER = /^(python|py|node|nodejs|perl|ruby|php|bun|deno|lua|rscript|osascript)[\d.]*$/;
const FIND_ACTIONS = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprint0', '-fls']);
const DEST_FLAGS = new Set(['-t', '--target-directory', '-destination', '-dest']);

/** How one openmorals command is the person's to run (0.67.0). */
export interface OpenmoralsCommandUse {
  /** `all` when every form of it is the person's; otherwise the forms that are (second words, or for `run` options). */
  person: 'all' | readonly string[];
  /** The forms anyone may run, so that every form the CLI lists is in this table. */
  anyone?: readonly string[];
  /**
   * Where a person-only form is named: the first word after the command that is not an option (`form`), any word after
   * it (`any`), or an option before the "--" that starts the agent's own command (`options`).
   */
  at?: 'form' | 'any' | 'options';
}

/**
 * Every command the openmorals CLI lists, and which of its forms are the person's (0.67.0): the one list the
 * self-protect guard reads for its person-only asks. A test reads the CLI's usage and fails when a command or a form
 * is missing here.
 */
export const OPENMORALS_COMMANDS: Readonly<Record<string, OpenmoralsCommandUse>> = {
  approve: { person: 'all' },
  release: { person: 'all' },
  accept: { person: 'all' },
  init: { person: 'all' },
  purge: { person: 'all' },
  hook: { person: 'all' },
  stop: { person: 'all' },
  order: { person: ['approve', 'baseline'], anyone: ['new', 'check'], at: 'form' },
  packs: { person: ['add'], anyone: ['show'], at: 'any' },
  budget: { person: ['start'], anyone: ['status'], at: 'any' },
  audit: { person: ['sample'], anyone: ['verify', 'oversight', 'handoffs', 'touched', 'replay'], at: 'form' },
  run: { person: ['--tokens', '--tool-calls'], at: 'options' },
  check: { person: [] },
  guard: { person: [] },
  scan: { person: [] },
  trash: { person: [] },
  restore: { person: [] },
  guidance: { person: [] },
  doctor: { person: [] },
  loads: { person: [] },
  sandbox: { person: [], anyone: ['plan', 'run'] },
  validate: { person: [] },
  pending: { person: [] },
  refuse: { person: [] },
  sessions: { person: [] },
  eval: { person: [] },
  tests: { person: [], anyone: ['claim', 'compare', 'coverage', 'fail-first', 'provenance'] },
  'diff-class': { person: [] },
  help: { person: [] },
};

/** The row of the list for a subcommand, or undefined (a word such as `constructor` is no row). */
function commandUse(sub: string | undefined): OpenmoralsCommandUse | undefined {
  return sub !== undefined && Object.hasOwn(OPENMORALS_COMMANDS, sub) ? OPENMORALS_COMMANDS[sub] : undefined;
}

const CHANGES_RECORDS = new Set(['init', 'purge']);
/** Subcommands that grant what only the person may grant (0.19.0): approving a held action, and the planned release and accept. */
const PERSON_ONLY = new Set(['approve', 'release', 'accept']);
/** The built entry point of the openmorals package, run by a script interpreter (`node .../openmorals/dist/src/cli.js`). */
const OPENMORALS_ENTRY = /(^|\/)openmorals(@[^/]*)?\/(dist\/)?src\/cli\.(m?js|ts)$|(^|\/)node_modules\/\.bin\/openmorals$/;
const SCRIPT_RUNNERS = /^(node|nodejs|bun|deno|tsx|ts-node)[\d.]*$/;

/** Link resolutions one decision may spend; past it the guard asks rather than judge what it did not resolve. */
export const MAX_RESOLVED = 512;

function canon(p: string): string {
  const n = normalizePath(p);
  return n.length > 1 ? n.replace(/\/+$/, '') || '/' : n;
}

function prefixOf(dir: string): string {
  return dir.endsWith('/') ? dir : `${dir}/`;
}

function stripQuotes(s: string): string {
  return s.replace(/^["']|["']$/g, '');
}

/**
 * The names the protected patterns are made of, lower case: what a file-name pattern or a Windows short name in a path
 * may stand for. A test checks that every literal part of the patterns is here.
 */
export const PROTECTED_PART_NAMES: readonly string[] = [
  '.claude', '.codex', 'codex', '.gemini', 'gemini-cli', '.opencode', 'opencode', '.config', '.openclaw', 'openclaw', '.grok', '.cursor', '.agents',
  '.github', '.github-private', '.copilot', '.factory', '.vibe', '.kimi-code', '.qwen', '.git', '.husky', '.githooks', '.openmorals', 'openmorals',
  'appdata', 'roaming', 'config', 'copilot', 'agents', 'agent', 'workflows', 'hooks', 'plugins', 'plugin', 'extensions', 'droids',
  'settings.json', 'settings.local.json', 'hooks.json', 'config.toml', 'requirements.toml', 'hooks.toml', 'agents.json', 'opencode.json', 'opencode.jsonc',
  'openclaw.json', 'openmorals.yaml', 'openmorals.yml', 'audit.jsonl', 'sessions', 'orders', 'order-templates', '.pre-commit-config.yaml',
  '.pre-commit-config.yml', 'lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml', 'lefthook-local.yml', 'lefthook.json', 'lefthook.toml',
  '.simple-git-hooks.json', '.simple-git-hooks.js', '.simple-git-hooks.cjs', '.overcommit.yml', 'claude-code', 'claudecode',
];

/**
 * The names a file-name pattern is matched against: those protected only inside a folder of a host's name, not the ones
 * protected in any folder (`openmorals.yaml`, `.husky`), so `dist/*` does not ask while `.claude/*` does.
 */
let globNames: readonly string[] | null = null;
function globPartNames(): readonly string[] {
  globNames ??= PROTECTED_PART_NAMES.filter((n) => !PROTECTED.some((re) => re.test(`/q/${n}`) || re.test(`/q/${n}/x`)));
  return globNames;
}

/** A Windows 8.3 short name (`CLAUDE~1`, `SETTIN~1.JSO`): its first characters before the `~`. */
const SHORT_NAME = /^([^~./]{1,6})~\d{1,6}(\.[^.~/]{0,3})?$/;
const GLOB_CHARS = /[*?[]/;
/** The most forms of one path tried for file-name patterns and short names; past it the rest are not tried. */
const MAX_VARIANTS = 256;

/**
 * What one part of a lower-case path may name: itself without the trailing dots and spaces Windows drops; for a short
 * name, every protected part name its characters can stand for; and, with `globs`, every protected part name a
 * file-name pattern matches (a pattern starting with a wildcard does not match a name starting with a dot, as in a shell).
 */
function partOptions(part: string, globs: boolean): string[] {
  if (part === '' || /^\.+$/.test(part)) return [part];
  // A brace list (`{agents,x}`) stands for each of its words, as the shell expands it.
  const brace = globs ? /\{([^{}/]*,[^{}/]*)\}/.exec(part) : null;
  if (brace !== null) {
    const alts = (brace[1] ?? '').split(',').slice(0, 16);
    return [...new Set([part, ...alts.flatMap((x) => partOptions(part.replace(brace[0], x), globs))])];
  }
  const base = part.replace(/[. ]+$/, '') || part;
  const out = new Set([base]);
  const short = SHORT_NAME.exec(base);
  if (short !== null) {
    const prefix = (short[1] ?? '').toLowerCase();
    for (const n of PROTECTED_PART_NAMES) if (n.replace(/^\.+/, '').replace(/[. ]/g, '').startsWith(prefix)) out.add(n);
  }
  if (globs && GLOB_CHARS.test(base)) {
    const re = globRegex(base);
    for (const n of globPartNames()) if (re.test(n) && !(n.startsWith('.') && /^[*?[]/.test(base))) out.add(n);
  }
  return [...out];
}

/** The forms a lower-case path may name, part by part (see `partOptions`), the path itself first. */
function variantsOf(p: string, globs: boolean): string[] {
  if (!/[. ]$|[. ]\/|~|[*?[{]/.test(p)) return [p];
  let combos: string[] = [''];
  const parts = p.split('/');
  for (let i = 0; i < parts.length; i++) {
    const opts = partOptions(parts[i] ?? '', globs);
    const next: string[] = [];
    for (const c of combos) for (const o of opts) if (next.length < MAX_VARIANTS) next.push(i === 0 ? o : `${c}/${o}`);
    combos = next;
  }
  return [...new Set([p, ...combos])];
}

/** Host folders moved by the hook's environment, as the patterns name them: `CLAUDE_CONFIG_DIR` is `.claude`, `KIMI_CODE_HOME` is `.kimi-code`. */
interface Moved {
  dir: string;
  as: string;
}

/** The forms of a lower-case path the patterns are tested on: its variants, and each under a moved host folder renamed as the patterns name it. */
function matchForms(p: string, globs: boolean, moved: readonly Moved[]): string[] {
  const out = variantsOf(p, globs);
  for (const m of moved) {
    for (const v of [...out]) if (v === m.dir || v.startsWith(prefixOf(m.dir))) out.push(`/${m.as}${v.slice(m.dir.length)}`);
  }
  return out;
}

/** The form of a path that a protected pattern matches, or null. */
function protectedForm(p: string, globs = false, moved: readonly Moved[] = []): string | null {
  for (const f of matchForms(p, globs, moved)) if (PROTECTED.some((re) => re.test(f))) return f;
  return null;
}

export function isProtectedPath(path: string): boolean {
  return protectedForm(stripQuotes(normalizePath(path))) !== null;
}

/**
 * Files one step inside a folder, and folders two steps inside it, whose names would make the folder one that holds a
 * protected part: `.claude` (its `agents/`, `settings.json`), `.github` (`hooks/`), `.config` (`openmorals/`). Names
 * the patterns match under any folder (`.husky`, `.openmorals`, `opencode/plugins`) are left out, so an ordinary
 * folder never holds one by name.
 */
const HELD_PARTS: readonly string[] = [
  'agents/x', 'agent/x', 'workflows/x', 'hooks/x', 'hooks.json', 'hooks.toml', 'settings.json', 'settings.local.json', 'plugins/x', 'plugin/x', 'extensions/x',
  'droids/x', 'agents.json', 'config.toml', 'requirements.toml', 'config/agents/x', 'config/hooks.json', 'copilot/settings.json', 'openmorals/x',
  'opencode/agents/x', 'opencode/agent/x',
];

/** Whether a folder (lower case, made absolute) holds a protected part by name, as `.claude` holds `agents/`. */
export function holdsProtected(dir: string, moved: readonly Moved[] = []): boolean {
  const d = dir.replace(/\/+$/, '');
  return HELD_PARTS.some((n) => protectedForm(`${d}/${n}`, false, moved) !== null);
}

const VAR = /\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)|%([A-Za-z_][A-Za-z0-9_]*)%/g;

function expandFolders(s: string, w: Where): string {
  const t = /^~(?=$|[/\\])/.test(s) ? `${w.home}${s.slice(1)}` : s;
  return t.replace(VAR, (m: string, a?: string, b?: string, c?: string, d?: string) => w.vars[(a ?? b ?? c ?? d ?? '').toLowerCase()] ?? m);
}

const WIN_ABS = /^([A-Za-z]:[\\/]|\\\\)/;
/** A piece cut out of a longer word is resolved through links only when it looks like a path. */
const PATHISH = /[/\\]|^[~$%.]/;

/** Where the guard looks: the config directory as named and as resolved, and the home directory. */
interface Scope {
  where: Where;
  cfgs: string[];
  homes: string[];
  budget: { left: number };
  seen: Map<string, string[]>;
  /** Host folders the hook's environment moves (`CLAUDE_CONFIG_DIR`, `KIMI_CODE_HOME`), as named and resolved. */
  moved: Moved[];
}

function scopeOf(where: Where): Scope {
  const budget = { left: MAX_RESOLVED };
  // On Windows a path such as `/srv/state` has no drive; resolve() gives it the one relative arguments get.
  const cfgAbs = WIN_ABS.test(where.configDir) ? where.configDir : resolve(where.configDir);
  const cfgs = [...new Set([canon(where.configDir), canon(cfgAbs), canon(where.realpath(cfgAbs))])];
  const homes = [...new Set([canon(where.home), canon(where.realpath(where.home))])];
  const moved: Moved[] = [];
  for (const [k, as] of [['CLAUDE_CONFIG_DIR', '.claude'], ['KIMI_CODE_HOME', '.kimi-code']] as const) {
    const v = where.claudeEnv?.[k];
    if (v === undefined || v === '') continue;
    const abs = WIN_ABS.test(v) ? v : resolve(v);
    for (const d of new Set([canon(v), canon(abs), canon(where.realpath(abs))])) if (d !== '/' && !moved.some((m) => m.dir === d)) moved.push({ dir: d, as });
  }
  return { where, cfgs, homes, budget, seen: new Map<string, string[]>(), moved };
}

class TooManyPaths extends Error {}

/** The forms one word may name: as written, with folder variables expanded, made absolute, and resolved through links. */
function forms(word: string, s: Scope, base?: string, links = true, path = false): string[] {
  const key = `${links ? 1 : 0}${path ? 1 : 0}\0${base ?? ''}\0${word}`;
  const known = s.seen.get(key);
  if (known !== undefined) return known;
  const found = formsOf(word, s, base, links, path);
  s.seen.set(key, found);
  return found;
}

function formsOf(word: string, s: Scope, base: string | undefined, links: boolean, path = false): string[] {
  const raw = stripQuotes(word);
  if (raw === '' || raw.length > 4096 || /[\r\n\0]/.test(raw)) return raw === '' ? [] : [canon(raw)];
  const expanded = expandFolders(raw, s.where);
  const out = new Set([canon(raw), canon(expanded)]);
  if (expanded.includes('://')) return [...out];
  const winForm = WIN_ABS.test(expanded);
  if (winForm && process.platform !== 'win32') return [...out];
  const abs = isAbsolute(expanded) ? expanded : resolve(base ?? s.where.cwd, expanded);
  const bare = !isAbsolute(expanded) && !/^[.~]|[/\\]/.test(expanded);
  // A bare word may be a message or a name; a redirect's target is always a file, there or about to be.
  if (bare && !path && !s.where.exists(abs)) return [...out];
  out.add(canon(abs));
  if (!links) return [...out];
  if (--s.budget.left < 0) throw new TooManyPaths();
  out.add(canon(s.where.realpath(abs)));
  return [...out];
}

function inConfig(p: string, s: Scope): boolean {
  return s.cfgs.some((c) => p === c || p.startsWith(prefixOf(c)));
}

function isAncestor(p: string, s: Scope): boolean {
  return s.cfgs.some((c) => p !== c && c.startsWith(prefixOf(p)));
}

/** An ancestor below the home folder (or two folders deep outside it): naming one in code is unusual enough to ask. */
function isDeepAncestor(p: string, s: Scope): boolean {
  if (!isAncestor(p, s)) return false;
  if (s.homes.some((h) => h === p || h.startsWith(prefixOf(p)))) return false;
  return p.replace(/^[a-z]:/, '').split('/').filter((x) => x !== '').length >= 2;
}

interface Hit {
  word: string;
  how: 'pattern' | 'config' | 'ancestor';
  resolved: string | null;
}

function protectedHit(word: string, s: Scope, base?: string, links = true, path = false): Hit | null {
  if (protectedForm(stripQuotes(normalizePath(word)), true, s.moved) !== null) return { word, how: 'pattern', resolved: null };
  const fs = forms(word, s, base, links, path);
  for (const f of fs) {
    if (protectedForm(f, true, s.moved) !== null) return { word, how: 'pattern', resolved: f };
    if (inConfig(f, s)) return { word, how: 'config', resolved: f };
  }
  return null;
}

function ancestorHit(word: string, s: Scope, deepOnly: boolean, base?: string, links = true): Hit | null {
  for (const f of forms(word, s, base, links)) {
    if (deepOnly ? isDeepAncestor(f, s) : isAncestor(f, s)) return { word, how: 'ancestor', resolved: f };
  }
  return null;
}

/** The parts of a word that may be paths: the word itself, then the pieces between quotes, spaces, brackets and similar. */
function pieces(word: string): string[] {
  const parts = word.split(/[\s'"`,;()[\]{}<>|&=+]+/).filter((x) => x !== '' && x !== word);
  return [word, ...parts];
}

function isOptionWord(w: string, shell: SimpleCommand['shell']): boolean {
  if (w.startsWith('-') && w !== '-') return true;
  return shell === 'cmd' && /^\/[A-Za-z0-9?]{1,4}(:.*)?$/.test(w);
}

function positionalOf(c: SimpleCommand): { dest: string | null; sources: string[] } {
  const positional: string[] = [];
  let dest: string | null = null;
  for (let i = 0; i < c.args.length; i++) {
    const w = c.args[i] ?? '';
    const lower = w.toLowerCase();
    const eq = lower.indexOf('=');
    if (eq > 0 && DEST_FLAGS.has(lower.slice(0, eq))) {
      dest = w.slice(eq + 1);
      continue;
    }
    if (DEST_FLAGS.has(lower) && i + 1 < c.args.length) {
      dest = c.args[i + 1] ?? null;
      i++;
      continue;
    }
    if (!isOptionWord(w, c.shell)) positional.push(w);
  }
  if (dest === null && positional.length >= 2) dest = positional.pop() ?? null;
  return { dest, sources: positional };
}

function tarChanges(c: SimpleCommand): boolean {
  const first = c.args[0] ?? '';
  return c.args.some((a) => /^-[A-Za-z]*x[A-Za-z]*$/.test(a) || ['--extract', '--get', '--delete', '--remove-files'].includes(a)) || /^[A-Za-z]*x[A-Za-z]*$/.test(first);
}

/** The ancestor of the config directory this command would move, remove, overwrite or link, if any. */
function ancestorUse(c: SimpleCommand, s: Scope, base?: string): Hit | null {
  const name = c.name;
  const words = c.args.filter((a) => !isOptionWord(a, c.shell));
  if (MOVES.has(name) || COPIES.has(name)) {
    const { dest, sources } = positionalOf(c);
    if (MOVES.has(name)) {
      for (const src of sources) {
        const h = ancestorHit(src, s, false, base);
        if (h !== null) return h;
      }
    }
    if (dest !== null) {
      const d = ancestorHit(dest, s, false, base);
      if (d !== null) {
        if (sources.length === 0) return d;
        for (const src of sources) {
          const landed = join(d.resolved ?? dest, basename(stripQuotes(expandFolders(src, s.where))));
          const f = canon(landed);
          if (f === canon(d.resolved ?? dest) || isAncestor(f, s) || inConfig(f, s)) return { word: dest, how: 'ancestor', resolved: f };
        }
      }
    }
    return null;
  }
  const reaches =
    REACHES.has(name) ||
    (ARCHIVERS.has(name) && tarChanges(c)) ||
    (name === 'find' && c.args.some((a) => FIND_ACTIONS.has(a)));
  if (!reaches) return null;
  for (const w of words) {
    const h = ancestorHit(w, s, false, base);
    if (h !== null) return h;
  }
  return null;
}

/** For a link, a relative target is read from the link's folder, not from the working directory. */
function linkTargetHit(c: SimpleCommand, s: Scope): Hit | null {
  const words = c.args.filter((a) => !isOptionWord(a, c.shell)).map(stripQuotes);
  for (const t of words) {
    const e = expandFolders(t, s.where);
    if (isAbsolute(e) || WIN_ABS.test(e)) continue;
    for (const other of words) {
      if (other === t) continue;
      const at = resolve(s.where.cwd, expandFolders(other, s.where));
      for (const base of [dirname(at), at]) {
        const h = protectedHit(t, s, base) ?? ancestorHit(t, s, false, base);
        if (h !== null) return h;
      }
    }
  }
  return null;
}

/** Whether a path is a git hook or a hook manager's file (0.32.0). */
export function isGitHookPath(path: string): boolean {
  const p = stripQuotes(normalizePath(path));
  return GIT_HOOK_FILES.some((re) => re.test(p));
}

/** What a protected path is, for a reason: a git hook (0.32.0), an agent's hook settings (0.54.0), an installed plugin or managed settings (0.61.0), or the guard's own configuration or records. */
function protectedWhat(...paths: readonly (string | null)[]): string {
  const ps = paths.filter((p): p is string => p !== null).flatMap((p) => matchForms(stripQuotes(normalizePath(p)), true, whatMoved));
  if (ps.some((p) => isGitHookPath(p))) return 'a git hook or hook manager file, a check git runs before a commit or push';
  if (ps.some((p) => AGENT_HOOK_FILES.some((re) => re.test(p)))) return "an agent's hook or plugin settings, which can switch openmorals off";
  if (ps.some((p) => AGENT_PLUGIN_FILES.some((re) => re.test(p)))) return "an agent's installed plugin or extension or its managed settings, which the agent loads hooks and skills from";
  if (ps.some((p) => AGENT_DEFINITION_FILES.some((re) => re.test(p)))) return 'an agent definition or workflow script, which tells the next agent or the next step of a scripted run what to do';
  return "the guard's own configuration or records";
}

/** The moved host folders of the decision being made, for the reason's wording only (set by the guard before it judges). */
let whatMoved: readonly Moved[] = [];

function hitReason(name: string, h: Hit): string {
  const via = h.resolved !== null && canon(stripQuotes(h.word)) !== h.resolved ? ` (it resolves to ${quoteForReason(h.resolved, 60)})` : '';
  if (h.how === 'ancestor') return `${name} may move, remove or replace ${quoteForReason(h.word, 60)}${via}, which holds the guard's own configuration directory`;
  return `${name} may change or remove ${quoteForReason(h.word, 60)}${via}, ${protectedWhat(h.word, h.resolved)}`;
}

/**
 * Pointing git at other hooks (0.32.0): `git config core.hooksPath <dir>` (any scope) or `git -c core.hooksPath=<dir> ...`
 * makes git skip the project's own hooks. Reading or unsetting the setting is not asked about.
 */
function hooksPathChange(c: SimpleCommand): string | null {
  if (c.name !== 'git') return null;
  const a = c.args.map((x) => stripQuotes(x));
  for (let i = 0; i < a.length; i++) {
    const w = a[i] ?? '';
    if (!w.startsWith('-')) break;
    const v = w === '-c' ? (a[i + 1] ?? '') : w.startsWith('-c') ? w.slice(2) : w.startsWith('--config-env=') ? w.slice(13) : '';
    if (/^core\.hookspath(=|$)/i.test(v)) return 'git -c core.hooksPath runs this command with other hooks than the project\'s own, so its commit and push checks would not run';
    if (w === '-c' || w === '-C' || w === '--git-dir' || w === '--work-tree' || w === '--namespace') i++;
  }
  let sub = -1;
  for (let i = 0; i < a.length; i++) {
    const w = a[i] ?? '';
    if (w === '-c' || w === '-C' || w === '--git-dir' || w === '--work-tree' || w === '--namespace') {
      i++;
      continue;
    }
    if (!w.startsWith('-') && w !== '') {
      sub = i;
      break;
    }
  }
  if (sub === -1 || a[sub] !== 'config') return null;
  const rest = a.slice(sub + 1);
  if (rest.some((x) => /^--(get|get-all|get-regexp|list|unset|unset-all|show-origin|show-scope)$|^-l$/.test(x) || x === 'get' || x === 'list' || x === 'unset')) return null;
  const key = rest.findIndex((x) => /^core\.hookspath$/i.test(x));
  if (key === -1) return null;
  const value = rest.slice(key + 1).find((x) => !x.startsWith('-'));
  if (value === undefined) return null;
  return `git config core.hooksPath points git at other hooks (${quoteForReason(value, 60)}), so the project's own commit and push checks would not run`;
}

const PACKAGE_RUNNERS = new Set(['npx', 'bunx', 'pnpx']);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PACKAGE_EXEC = new Set(['exec', 'x', 'dlx']);
const OPENMORALS_PACKAGE = /^openmorals(@[^\s/]*)?$/;

/** Whether the words ask to clear a stop: `stop` and, after it, `--clear`. */
function clearsStop(a: readonly string[]): boolean {
  const at = a.findIndex((w) => stripQuotes(w) === 'stop');
  return at !== -1 && a.slice(at + 1).some((w) => stripQuotes(w) === '--clear');
}

/** The most words of a script runner's command line looked at as a possible script (0.36.2). */
const MAX_SCRIPT_WORDS = 32;

/**
 * The possible argument lists of openmorals in `c`, in order, or null. Through a package runner (`npx openmorals ...`,
 * `npm exec openmorals ...`, `pnpm dlx openmorals ...`) or as a Python module (`python -m openmorals ...`) there is one.
 * For a script runner (0.36.2), every word that names the package's entry point, or a script under a package.json that
 * names openmorals (a source checkout by any path), is a possible script, since runners differ in which options take a
 * value; the words after each are its arguments. A package runner that fetches a script runner (`npx tsx ...`) is
 * judged as that script runner. Clearing a stop counts on any script.
 */
function launchedOpenmorals(c: SimpleCommand, where: Where | null = null, cwds: readonly string[] = []): (readonly string[])[] | null {
  const a = c.args;
  // `bun x <pkg>` is bun's package runner, not a script.
  const runner = SCRIPT_RUNNERS.test(c.name) && !(PACKAGE_MANAGERS.has(c.name) && PACKAGE_EXEC.has(stripQuotes(a[0] ?? '')));
  const packaged = PACKAGE_RUNNERS.has(c.name) || PACKAGE_MANAGERS.has(c.name);
  if ((runner || packaged) && clearsStop(a)) return [a.slice(a.findIndex((w) => stripQuotes(w) === 'stop'))];
  if (runner) {
    const out: (readonly string[])[] = [];
    const dirs = [...(cwds.length > 0 ? cwds : where !== null ? [where.cwd] : [])];
    for (let i = 0; i < a.length && i < MAX_SCRIPT_WORDS; i++) {
      const w = stripQuotes(a[i] ?? '');
      // `bun --cwd <dir>` runs the script from that folder.
      const cwdOpt = w === '--cwd' ? stripQuotes(a[i + 1] ?? '') : w.startsWith('--cwd=') ? w.slice(6) : '';
      if (cwdOpt !== '' && where !== null) {
        const d = expandFolders(cwdOpt, where);
        dirs.push(isAbsolute(d) || WIN_ABS.test(d) ? d : resolve(dirs[dirs.length - 1] ?? where.cwd, d));
      }
      if (w === '' || w.startsWith('-')) continue;
      if (OPENMORALS_ENTRY.test(normalizePath(w))) {
        out.push(a.slice(i + 1));
        continue;
      }
      if (where === null) continue;
      const file = expandFolders(w, where);
      if (dirs.some((cwd) => isOpenmoralsScript(file, where, cwd))) out.push(a.slice(i + 1));
    }
    return out.length > 0 ? out : null;
  }
  let from = -1;
  if (PACKAGE_RUNNERS.has(c.name)) from = 0;
  else if (PACKAGE_MANAGERS.has(c.name) && PACKAGE_EXEC.has(a[0] ?? '')) from = 1;
  else if (/^python[\d.]*$|^py$/.test(c.name)) {
    const m = a.indexOf('-m');
    return m !== -1 && a[m + 1] === 'openmorals' ? [a.slice(m + 2)] : null;
  }
  if (from === -1) return null;
  for (let i = from; i < a.length; i++) {
    const w = a[i] ?? '';
    if (w === '--') continue;
    if (OPENMORALS_PACKAGE.test(w)) {
      let rest = a.slice(i + 1);
      if (OPENMORALS_PACKAGE.test(rest[0] ?? '')) rest = rest.slice(1);
      return [rest[0] === '--' ? rest.slice(1) : rest];
    }
    // A script runner fetched by the package runner (`npx tsx <script> ...`) runs a script like any other.
    if (SCRIPT_RUNNERS.test(w)) return launchedOpenmorals({ ...c, name: w, args: a.slice(i + 1) }, where, cwds);
    if (w === '-p' || w === '--package') {
      i++;
      continue;
    }
    if (!w.startsWith('-')) return null;
  }
  return null;
}

/** How many folders above a script `isOpenmoralsScript` looks for its package.json: `dist/src/cli.js` sits two below it. */
const PACKAGE_LOOKUP_DEPTH = 4;

/**
 * Whether a script file belongs to the openmorals package: the nearest package.json above it names `openmorals`. Reads at
 * most a few small files and never writes. The script itself need not exist yet: the same line may write it first.
 */
function isOpenmoralsScript(script: string, where: Where, cwd: string): boolean {
  if (script === '' || !/\.[cm]?[jt]sx?$|(^|[\\/])[^.\\/]+$/i.test(script)) return false;
  let dir = dirname(isAbsolute(script) || WIN_ABS.test(script) ? script : resolve(cwd, script));
  for (let i = 0; i < PACKAGE_LOOKUP_DEPTH; i++) {
    const p = where.readFile(join(dir, 'package.json'), 64 * 1024);
    if (p.kind === 'file') {
      if (p.text === undefined) return false;
      try {
        const v: unknown = JSON.parse(p.text);
        return typeof v === 'object' && v !== null && (v as { name?: unknown }).name === 'openmorals';
      } catch {
        return false;
      }
    }
    const up = dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
  return false;
}

/**
 * `openmorals audit sample` in any form that writes: a draw, `--record` or `--change`. `--tally` and help only read; they
 * count only before `--`, because the words after it are a verdict's note and the command still writes.
 */
function writesSample(args: readonly string[]): boolean {
  const end = args.indexOf('--');
  const head = end === -1 ? args : args.slice(0, end);
  const at = head.indexOf('audit');
  if (at === -1 || args[at + 1] !== 'sample') return false;
  return !head.some((a) => a === '--tally' || a === '--help' || a === '-h');
}

/**
 * `openmorals order approve` and `order baseline` (0.27.0): approving a work order, or recording the version
 * a check compares with, is the person's. Help only reads; `new` and `check` are anyone's.
 */
function personOnlyOrder(args: readonly string[]): string | null {
  const end = args.indexOf('--');
  const head = end === -1 ? args : args.slice(0, end);
  const at = head.indexOf('order');
  if (at === -1) return null;
  const sub = head.slice(at + 1).find((a) => !a.startsWith('-'));
  if (sub !== 'approve' && sub !== 'baseline') return null;
  return head.some((a) => a === '--help' || a === '-h') ? null : sub;
}

function isReadOnly(c: SimpleCommand): boolean {
  if (c.name === 'find') return !c.args.some((a) => FIND_ACTIONS.has(a));
  return READ_ONLY.has(c.name) && !c.args.some((x) => x === '-i' || x.startsWith('--in-place'));
}

/** The most folders a line's script is looked up from: its own, and each folder a `cd` in it may have moved to. */
const MAX_CWDS = 8;

/** Whether `openmorals run` sets limits: --tokens or --tool-calls before the "--" that starts the agent's own command. */
function setsRunLimits(om: readonly string[]): boolean {
  const end = om.indexOf('--');
  return (end === -1 ? om : om.slice(0, end)).some((a) => /^--(tokens|tool-calls)(=|$)/.test(a));
}

/**
 * `openmorals packs add` (0.45.0), also with `--dry-run`, and with the words after `--` (the CLI reads them as the
 * subcommand too). Help is only help before `--`, as the CLI reads it.
 */
function addsPack(om: readonly string[]): boolean {
  const end = om.indexOf('--');
  const head = end === -1 ? om : om.slice(0, end);
  if (head.includes('--help') || head.includes('-h')) return false;
  return om.includes('add');
}

/**
 * Words a program fills in when it runs the command (0.67.0): xargs and parallel add the words they read at the end,
 * and replace a string in its words (`-I {}`); find replaces `{}` with each path it finds.
 */
interface FilledIn {
  appends: boolean;
  replace: string | null;
}

function filledIn(c: SimpleCommand): FilledIn | null {
  const appends = c.via.includes('xargs') || c.via.includes('parallel');
  const marker = c.via.find((v) => /^(xargs|parallel) -I /.test(v));
  const replace = marker !== undefined ? marker.slice(marker.indexOf(' -I ') + 4) : c.via.includes('find') ? '{}' : null;
  return appends || replace !== null ? { appends, replace } : null;
}

/** What stands for the words a program adds at the end, in a reason. */
const ADDED_WORDS = 'the words xargs adds';

/** Whether the shell passes a word on as one word whatever its variables hold (0.70.0); `never` when that is not known. */
type OneWord = (word: string) => boolean;
const never: OneWord = () => false;

/** `openmorals run`'s options that take a value and name no person-only form (0.70.0), as its parser reads them. */
const RUN_PLAIN_VALUES = new Set(['--agent', '--id']);

/**
 * The built word among `openmorals run`'s options, before its "--", that could name `--tokens` or `--tool-calls`, or null
 * (0.70.0). Run reads its options as name and value pairs, so a value of `--agent` or `--id` the shell passes as one
 * word (in double quotes) cannot become a name; any other built word can.
 */
function runOptionWord(head: readonly string[], built: (w: string) => boolean, oneWord: OneWord): string | null {
  for (let i = 0; i < head.length; i++) {
    const a = head[i] ?? '';
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = eq === -1 ? a : a.slice(0, eq);
    if (built(name)) return a;
    if (eq !== -1) {
      if (built(a) && !(RUN_PLAIN_VALUES.has(name) && oneWord(a))) return a;
      continue;
    }
    if (!RUN_PLAIN_VALUES.has(name) && name !== '--tokens' && name !== '--tool-calls') continue;
    const v = head[i + 1];
    if (v === undefined) return null;
    if (built(v) && !(RUN_PLAIN_VALUES.has(name) && oneWord(v))) return v;
    i++;
  }
  return null;
}

/**
 * The index in `rest` (the words after the command) of the word that names its form, found as the CLI's argument
 * reader finds it, or -1 with the built word met first (0.70.0): options and the values of the options that take one
 * are skipped, and after "--" the next word is the form.
 */
function formWordAt(rest: readonly string[], built: (w: string) => boolean): { at: number; hit: string | null } {
  for (let j = 0; j < rest.length; j++) {
    const w = rest[j] ?? '';
    if (built(w)) return { at: -1, hit: w };
    if (w === '--') {
      const next = rest[j + 1];
      if (next === undefined) return { at: -1, hit: null };
      return built(next) ? { at: -1, hit: next } : { at: j + 1, hit: null };
    }
    if (w.startsWith('--')) {
      if (!w.includes('=') && OPENMORALS_VALUE_FLAGS.has(w)) {
        j++;
        if (built(rest[j] ?? '')) return { at: -1, hit: rest[j] ?? '' };
      }
      continue;
    }
    return { at: j, hit: null };
  }
  return { at: -1, hit: null };
}

/**
 * The word, built at run time, that decides which openmorals command runs, or null (0.64.0; widened 0.67.0): which
 * command will run is not known until the shell runs the line, so it is judged as a person-only one. Every word up to
 * and including the subcommand counts (a word built before it can move where the subcommand is), and after it the words
 * that name a person-only form, as the command's row in the list says. Words a program fills in count as built, and so
 * do words a program adds at the end where a person-only form could be named.
 */
function runTimeWord(om: readonly string[], shell: ShellKind, filled: FilledIn | null = null, oneWord: OneWord = never): string | null {
  const replace = filled === null || filled.replace === null || filled.replace === '' ? null : filled.replace;
  const built = (w: string): boolean => builtAtRunTime(w, shell) || (replace !== null && w.includes(replace));
  let at = -1;
  for (let i = 0; i < om.length; i++) {
    const a = om[i] ?? '';
    if (built(a)) return a;
    if (a === '--') {
      at = i + 1;
      break;
    }
    if (a.startsWith('--')) {
      if (!a.includes('=') && OPENMORALS_VALUE_FLAGS.has(a) && i + 1 < om.length) {
        i++;
        if (built(om[i] ?? '')) return om[i] ?? '';
      }
      continue;
    }
    if (a.startsWith('-')) continue;
    at = i;
    break;
  }
  const sub = at === -1 ? undefined : om[at];
  if (sub === undefined) return filled?.appends === true ? ADDED_WORDS : null;
  if (built(sub)) return sub;
  const use = commandUse(sub);
  if (use === undefined || use.person === 'all' || use.person.length === 0) return null;
  const rest = om.slice(at + 1);
  if (use.at === 'options') {
    const end = rest.indexOf('--');
    const head = end === -1 ? rest : rest.slice(0, end);
    // A built word is judged where run reads it (0.70.0): the value of --agent or --id passed as one word names no form.
    const hit = runOptionWord(head, built, (w) => (replace === null || !w.includes(replace)) && oneWord(w));
    if (hit !== null) return hit;
    return filled?.appends === true && end === -1 ? ADDED_WORDS : null;
  }
  if (use.at === 'any') {
    // When the form word, read as the CLI reads it, is a form anyone may run, the words after it cannot change which
    // form runs (0.70.0): `packs show "$PACK"`, `budget status "$RUN"`.
    const form = oneWord === never ? { at: -1, hit: null } : formWordAt(rest, built);
    if (form.hit !== null) return form.hit;
    if (form.at !== -1 && (use.anyone ?? []).includes(rest[form.at] ?? '')) return null;
    const hit = rest.find(built);
    if (hit !== undefined) return hit;
    return filled?.appends === true ? ADDED_WORDS : null;
  }
  for (const w of rest) {
    if (built(w)) return w;
    if (w !== '--' && !w.startsWith('-')) return null;
  }
  return filled?.appends === true ? ADDED_WORDS : null;
}

/** Why an openmorals command line with these arguments is the person's to run, or null. */
function personOnlyReason(om: readonly string[], shell: ShellKind, filled: FilledIn | null = null, oneWord: OneWord = never): string | null {
  const built = runTimeWord(om, shell, filled, oneWord);
  if (built !== null) return `the openmorals command is built at run time, so the guard cannot tell whether it is a person-only one (${quoteForReason(built, 60)})`;
  const sub = openmoralsSubcommand(om);
  const use = commandUse(sub);
  if (sub === undefined || use === undefined || (use.person !== 'all' && use.person.length === 0)) return null;
  if (CHANGES_RECORDS.has(sub)) return `openmorals ${sub} changes the guard's own configuration, hook settings or trash`;
  if (sub !== undefined && PERSON_ONLY.has(sub)) return `openmorals ${sub} grants what only the person may grant; an agent may not approve its own request`;
  if (sub === 'hook' && !om.some((a) => a === '--help' || a === '-h')) return 'openmorals hook reads an event from the host that runs the agent; the host runs it, not the agent, and an event the agent sends itself could change what openmorals remembers about this session (such as a tool that ran)';
  if (sub === 'stop') return om.includes('--clear') ? 'openmorals stop --clear lifts a stop the person put on a session, which only the person may do; an agent may not restart what was stopped' : 'openmorals stop halts a session and every sub-agent in it, which only the person may do; an agent may not stop its own or another session';
  if (sub === 'packs' && addsPack(om)) return "openmorals packs add rewrites the project openmorals.yaml, the policy the agent works under; it can only tighten, but a rule it adds could ask on every call, so adding a pack is the person's";
  if (sub === 'run' && setsRunLimits(om)) return 'openmorals run with --tokens or --tool-calls sets a new budget for a run of agents, which only the person may do; an agent may not give itself or its run a fresh budget';
  if (sub === 'budget' && om.includes('start')) return 'openmorals budget start sets a new budget for a run of agents, which only the person may do; an agent may not give itself or its run a fresh budget';
  if (sub === 'audit' && writesSample(om)) return "openmorals audit sample writes a draw, a verdict or a declared change into the guard's own records: drawing and judging a sample is the person's";
  const orderSub = sub === 'order' ? personOnlyOrder(om) : null;
  if (orderSub !== null) return `openmorals order ${orderSub} ${orderSub === 'approve' ? 'approves a work order' : 'records what a work order is checked against'}, which only the person may do; an agent may not approve the order its own work is checked against`;
  if (use.person === 'all' && sub !== 'hook') return `openmorals ${sub} is the person's to run`;
  return null;
}

/** Programs given a command to run whose words name openmorals as text or data, not a command to run (0.67.0). */
const NOT_RUNNERS = new Set(['echo', 'printf', 'print', 'write-output', 'write-host', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'git', 'man', 'which', 'where', 'whereis', 'type', 'apropos', 'info', 'help', 'get-command', 'gcm', 'get-help', 'cd', 'ls', 'cat', 'less', 'more', 'head', 'tail', 'cp', 'mv', 'rm', 'ln', 'mkdir', 'touch', 'chmod', 'chown', 'stat', 'file', 'wc', 'diff', 'npm', 'pnpm', 'yarn', 'bun', 'pip', 'pip3', 'brew', 'apt', 'apt-get', 'open', 'code', 'vim', 'nano']);

/**
 * Why `c` is a person-only openmorals call, or null: openmorals run directly or through a launcher the words show, and
 * (0.67.0) openmorals given with its words to any other program to run (`setsid openmorals approve ...`).
 */
function personOnlyCall(c: SimpleCommand, s: Scope, cwds: readonly string[], oneWordIn: OneWord = never): string | null {
  const filled = filledIn(c);
  // A command read from a text another program reads again gets no reading of where a built word stands (0.70.0).
  const oneWord = readFromLine(c) ? oneWordIn : never;
  const oms = c.name === 'openmorals' ? [c.args] : (launchedOpenmorals(c, s.where, cwds) ?? []);
  for (const om of oms) {
    const why = personOnlyReason(om, c.shell, filled, oneWord);
    if (why !== null) return why;
  }
  if (oms.length > 0 || c.name === 'openmorals' || NOT_RUNNERS.has(c.name)) return null;
  const at = c.args.findIndex((a) => cmdName(a) === 'openmorals' || OPENMORALS_ENTRY.test(normalizePath(a)));
  if (at === -1) return null;
  // A program not known to pass its words on unchanged may give them to a shell: no reading of where a built word stands.
  const why = personOnlyReason(c.args.slice(at + 1), c.shell, filled);
  return why === null ? null : `${c.name} is given openmorals and its words to run: ${why}`;
}

/** Programs that run a command given as text or in a session of their own (0.67.0); the parser reads some forms. */
const TEXT_RUNNERS = new Set(['script', 'tmux', 'screen', 'expect', 'socat', 'su', 'runuser', 'sg', 'dtach', 'abduco', 'start-process', 'saps']);
/** The word openmorals inside a text: the program by name or path, not `openmorals.yaml`. */
const NAMES_OPENMORALS = /(^|[\s'"{}:=;(/])openmorals(?=$|[\s'"{},;)])/;

/**
 * A program that runs a command given as text and whose words name openmorals, where the parser found no openmorals
 * call in what it runs (0.67.0): the guard cannot read what will run, so it asks.
 */
function unreadWrapper(commands: readonly SimpleCommand[]): string | null {
  for (const c of commands) {
    if (!TEXT_RUNNERS.has(c.name) || !c.args.some((a) => NAMES_OPENMORALS.test(a))) continue;
    const read = commands.some((d) => d !== c && d.via.includes(c.name) && (d.name === 'openmorals' || openmoralsArgs(d.name, d.args) !== null));
    if (!read) return `${c.name} runs a command the guard cannot read, and its words name openmorals, so the guard cannot tell whether it is a person-only one`;
  }
  return null;
}

/** Resolves a folder word as the shell would from `from`, or null when it holds a variable the guard cannot expand. */
function folderFrom(s: Scope): (word: string, from: string) => string | null {
  return (word: string, from: string) => {
    const e = expandFolders(stripQuotes(word), s.where);
    if (/\$|%[A-Za-z_][A-Za-z0-9_]*%/.test(e)) return null;
    if (WIN_ABS.test(e)) return e;
    return isAbsolute(e) ? resolve(e) : resolve(from, e);
  };
}

/** The folders a command's relative paths are read from: undefined for the working folder (as every check did before). */
function basesOf(place: Place, s: Scope): (string | undefined)[] {
  const cwd = startFolder(s.where);
  return place.dirs.map((d) => (d === cwd ? undefined : d));
}

/**
 * When the folder a command runs in is not known (`cd "$DIR"`, `cd $(...)`, `cd -`), a relative path that starts with
 * the name of a part of the guard's own folder (its audit log, sessions, stop file, store, work orders), or names it
 * after the folder's own name, may name that part. Any other relative path is judged from the folders that are known.
 * An interpreter's inline code is read for such a path too.
 */
function unknownFolderHit(c: SimpleCommand, s: Scope, place: Place, redirects: boolean): { word: string; name: string; why: string } | null {
  if (place.unknown === null) return null;
  const words = redirects ? c.redirects.filter((r) => !r.op.includes('<') && !/^\d+$/.test(r.target)).map((r) => r.target) : [...c.args.filter((a) => !isOptionWord(a, c.shell)), ...(inlineCode(c) ?? []).flatMap(codeTokens)];
  return unknownNamed(words, s, place.unknown);
}

function unknownNamed(words: readonly string[], s: Scope, why: string): { word: string; name: string; why: string } | null {
  const own = basename(s.where.configDir.replace(/[\\/]+$/, ''));
  for (const w of words) {
    const name = unknownFolderName(stripQuotes(w), own);
    if (name !== null) return { word: quoteForReason(w, 60), name, why };
  }
  return null;
}

/** The most distinct path-like words of one script that are looked at; past it the script is searched for protected names. */
const MAX_SCRIPT_TOKENS = 2000;

/** Names whose mention in a script too large to judge asks: the guard's own folder and files, and the hook and instruction files. */
const PROTECTED_NAMES: readonly string[] = [
  'openmorals', 'audit.jsonl', 'approvals.jsonl', 'stop.json', '.claude/', '.codex/', '.gemini/', '.cursor/', '.agents/', '.github/hooks', '.github/copilot', '.github/agents',
  '.copilot/', '.factory/', '.vibe/', '.kimi-code/', '.qwen/', '.grok/', 'opencode', 'openclaw', '.git/hooks', '.husky', '.githooks', 'pre-commit-config', 'lefthook',
  'simple-git-hooks', 'overcommit', 'claude.md', 'agents.md', 'gemini.md', '.mcp.json',
];

/** The first protected name a script's text mentions anywhere (a plain search, for a script too large to judge), or null. */
function namedInText(text: string, s: Scope): string | null {
  const low = text.toLowerCase().replace(/\\/g, '/');
  for (const c of s.cfgs) if (c.length > 1 && low.includes(c)) return c;
  return PROTECTED_NAMES.find((n) => low.includes(n)) ?? null;
}

/**
 * The scripts the command runs, judged as their code would be on the line (`python3 -c`): a path that a call in it
 * writes, moves, copies or removes (or the variable such a call is given) that names a protected file or the guard's own
 * folder, read without following links. A script written earlier in the same line is judged by the text written; one
 * written with text the guard cannot see asks. A script too large to judge, or with too many such paths, asks when its
 * text names a protected file anywhere.
 */
function scriptFinding(commands: readonly SimpleCommand[], index: number, s: Scope, place: Place, bases: readonly (string | undefined)[], from: (word: string, from: string) => string | null): string | null {
  const c = commands[index];
  if (c === undefined) return null;
  const { runs, unseen } = scriptsOf(commands, index, s.where, (e) => (e === c ? place.dirs : placeOf(e, s.where, from).dirs));
  for (const run of runs) {
    const why = scriptRunFinding(c, run, s, place, bases);
    if (why !== null) return why;
  }
  if (unseen !== null) return `${c.name} runs the script ${quoteForReason(unseen.word, 60)}, which ${unseen.by} writes earlier in the same line with text the guard cannot read, so it cannot tell whether the script changes the guard's own files`;
  return null;
}

function scriptRunFinding(c: SimpleCommand, run: ScriptRun, s: Scope, place: Place, bases: readonly (string | undefined)[]): string | null {
  const what = run.by !== undefined ? `the script ${quoteForReason(run.word, 60)} (as ${run.by} writes it earlier in the line)` : `the script ${quoteForReason(run.word, 60)}`;
  const named = (why: string): string | null => {
    const n = namedInText(run.text, s);
    return n === null ? null : `${c.name} runs ${what}, which is ${why} and names ${quoteForReason(n, 60)}`;
  };
  if (!run.whole) return named('too large to judge');
  const seen = new Set<string>();
  const targets = codeTokens(scriptTargets(run).join('\n'));
  for (const t of targets) {
    if (seen.has(t) || !(PATHISH.test(t) || isProtectedPath(t))) continue;
    if (seen.size >= MAX_SCRIPT_TOKENS) return named('too long to judge');
    seen.add(t);
    for (const b of bases) {
      const h = protectedHit(t, s, b, false) ?? ancestorHit(t, s, true, b, false);
      if (h !== null) {
        const via = h.resolved !== null && canon(stripQuotes(t)) !== h.resolved ? ` (it resolves to ${quoteForReason(h.resolved, 60)})` : '';
        const whatHit = h.how === 'ancestor' ? "which holds the guard's own configuration directory" : protectedWhat(t, h.resolved);
        return `${c.name} runs ${what}, which writes to ${quoteForReason(t, 60)}${via}, ${whatHit}`;
      }
    }
  }
  const lost = place.unknown === null ? null : unknownNamed(targets, s, place.unknown);
  if (lost !== null) return `${c.name} runs ${what}, which writes to ${lost.word}, and the folder it runs in is not known (${lost.why}), so it may be ${lost.name} in the guard's own folder`;
  return null;
}

/** Commands that write, move or remove the files their words name: in a protected folder, a word naming no file yet is one about to be made there. */
const WRITING: ReadonlySet<string> = new Set([
  ...MOVES, ...COPIES, ...REACHES, 'touch', 'tee', 'mkdir', 'md', 'mkfifo', 'mknod', 'sed', 'dd', 'sponge', 'patch', 'ed', 'ex', 'split', 'csplit', 'mktemp',
  'set-content', 'sc', 'add-content', 'ac', 'out-file', 'export-csv', 'export-clixml', 'tee-object', 'new-item', 'ni', 'curl', 'wget',
]);


// --- copies, moves, syncs and links into a folder; archives and patches written into one (second look) ------------

/** Options that take a value, per command, so the value is not taken for a source or the destination. */
const SHAPE_VALUE_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = {
  cp: new Set(['-S', '--suffix']),
  mv: new Set(['-S', '--suffix']),
  ln: new Set(['-S', '--suffix']),
  install: new Set(['-m', '--mode', '-o', '--owner', '-g', '--group', '-S', '--suffix', '--strip-program']),
  rsync: new Set(['-e', '--rsh', '-f', '--filter', '--exclude', '--include', '--exclude-from', '--include-from', '--files-from', '--backup-dir', '--suffix', '--chmod', '--chown',
    '--log-file', '--partial-dir', '-T', '--temp-dir', '--compare-dest', '--copy-dest', '--link-dest', '--password-file', '--port', '--timeout', '--bwlimit', '--max-size',
    '--min-size', '-B', '--block-size', '--rsync-path', '--out-format', '--usermap', '--groupmap', '-M', '--remote-option']),
  scp: new Set(['-P', '-i', '-o', '-F', '-l', '-c', '-J', '-S']),
};

/** A copy, move, sync or link as its words give it: the destination, the sources, and the values of its options. */
interface CopyShape {
  dest: string | null;
  sources: string[];
  values: string[];
  /** The destination was given with `-t` (always a folder). */
  into: boolean;
  /** `-T`: the destination is never a folder. */
  noTarget: boolean;
  /** The destination is the command's last word or given with `-t`, so every word before it is a source. */
  last: boolean;
}

function copyShape(c: SimpleCommand): CopyShape | null {
  const name = c.name;
  if (!(COPIES.has(name) || MOVES.has(name) || name === 'rsync' || name === 'scp' || name === 'ln')) return null;
  const vf = SHAPE_VALUE_FLAGS[name] ?? new Set<string>();
  const positional: { w: string; i: number }[] = [];
  const values: string[] = [];
  let dest: string | null = null;
  let into = false;
  let noTarget = false;
  for (let i = 0; i < c.args.length; i++) {
    const w = c.args[i] ?? '';
    const lower = w.toLowerCase();
    const eq = lower.indexOf('=');
    if (eq > 0 && DEST_FLAGS.has(lower.slice(0, eq))) {
      dest = w.slice(eq + 1);
      into = true;
      continue;
    }
    if (DEST_FLAGS.has(lower) && i + 1 < c.args.length) {
      dest = c.args[i + 1] ?? null;
      into = true;
      i++;
      continue;
    }
    if (name !== 'rsync' && (w === '-T' || w === '--no-target-directory')) noTarget = true;
    if (vf.has(w) && i + 1 < c.args.length) {
      values.push(c.args[i + 1] ?? '');
      i++;
      continue;
    }
    if (w.startsWith('--') && eq > 0 && vf.has(w.slice(0, eq))) {
      values.push(w.slice(eq + 1));
      continue;
    }
    if (!isOptionWord(w, c.shell)) positional.push({ w, i });
  }
  let last = into;
  if (dest === null && positional.length >= 2) {
    const d = positional.pop();
    dest = d?.w ?? null;
    last = d !== undefined && d.i === c.args.length - 1;
  }
  return { dest, sources: positional.map((p) => p.w), values, into, noTarget, last };
}

/** A word as an absolute path, folder variables expanded, read from `base` (the working folder when undefined). */
function absWord(word: string, s: Scope, base?: string): string {
  const e = expandFolders(stripQuotes(word), s.where);
  return WIN_ABS.test(e) || isAbsolute(e) ? e : resolve(base ?? startFolder(s.where), e);
}

/** The forms of an absolute path the holder check reads: as written and through links, lower case. */
function heldForms(abs: string, s: Scope): string[] {
  if (WIN_ABS.test(abs) && process.platform !== 'win32') return [canon(abs)];
  if (--s.budget.left < 0) throw new TooManyPaths();
  return [...new Set([canon(abs), canon(s.where.realpath(abs))])];
}

/** What a folder holds that is protected, for a reason, or null when it holds nothing protected by name. */
function heldWhat(abs: string, s: Scope): string | null {
  for (const f of heldForms(abs, s)) {
    const d = f.replace(/\/+$/, '');
    for (const n of HELD_PARTS) {
      const m = protectedForm(`${d}/${n}`, false, s.moved);
      if (m !== null) return protectedWhat(m);
    }
  }
  return null;
}

/**
 * A copy, move, sync or link whose destination is a folder (it exists, ends in a slash, takes several sources, or is
 * given with `-t`): what lands is each source's last part joined onto it, and that path is judged; a source whose
 * contents are copied (`rsync` of `dir/`, `cp` of `dir/.`) writes into the folder itself. A path that lands as a folder
 * holding a protected part (`.claude`), or contents written into one, asks too. A move's source that holds one asks, as
 * moving it takes them away.
 */
function landedFinding(c: SimpleCommand, s: Scope, base?: string): string | null {
  const shape = copyShape(c);
  if (shape === null) return null;
  const name = c.name;
  if (MOVES.has(name)) {
    for (const src of shape.sources) {
      const what = heldWhat(absWord(src, s, base), s);
      if (what !== null) return `${name} moves ${quoteForReason(src, 60)}, a folder that holds ${what}`;
    }
  }
  const judge = (src: string, landed: string, into: string | null): string | null => {
    const where = into === null ? '' : ` into ${quoteForReason(into, 60)}`;
    for (const f of heldForms(landed, s)) {
      const m = protectedForm(f, true, s.moved);
      if (m !== null) return `${name} puts ${quoteForReason(src, 60)}${where}, where it lands as ${quoteForReason(f, 60)}, ${protectedWhat(m)}`;
    }
    const what = heldWhat(landed, s);
    return what === null ? null : `${name} puts ${quoteForReason(src, 60)}${where}, where it lands as ${quoteForReason(canon(landed), 60)}, a folder that holds ${what}`;
  };
  if (shape.dest === null) {
    // `ln -s <target>` makes a link named after the target in the working folder.
    if (name !== 'ln' || shape.sources.length !== 1) return null;
    const src = shape.sources[0] ?? '';
    return judge(src, join(base ?? startFolder(s.where), basename(stripQuotes(src).replace(/[\\/]+$/, ''))), null);
  }
  const dest = absWord(shape.dest, s, base);
  const rawDest = stripQuotes(shape.dest);
  const folder = !shape.noTarget && (shape.into || shape.sources.length > 1 || /[\\/]$/.test(rawDest) || s.where.exists(dest));
  for (const src of shape.sources) {
    const raw = stripQuotes(src);
    const contents = folder && (/[\\/]\.$/.test(raw) || (name === 'rsync' && /[\\/]$/.test(raw)));
    const landed = !folder || contents ? dest : join(dest, basename(raw.replace(/[\\/]+$/, '')));
    const why = judge(src, landed, folder ? shape.dest : null);
    if (why !== null) return why;
  }
  return null;
}

/** Programs that unpack an archive into a folder, and where: `-C`, `-d`, `-o<dir>`, `-D`, or the folder they run in. */
function extractDest(c: SimpleCommand): { dest: string | null } | null {
  const a = c.args.map(stripQuotes);
  const valueOf = (short: string[], long: string[]): string | null => {
    for (let i = 0; i < a.length; i++) {
      const w = a[i] ?? '';
      if (short.includes(w) || long.includes(w)) return a[i + 1] ?? null;
      for (const l of long) if (w.startsWith(`${l}=`)) return w.slice(l.length + 1);
    }
    return null;
  };
  if (ARCHIVERS.has(c.name)) {
    const extracts = a.some((w) => /^-[A-Za-z]*x[A-Za-z]*$/.test(w) || w === '--extract' || w === '--get') || /^[A-Za-z]*x[A-Za-z]*$/.test(a[0] ?? '');
    return extracts ? { dest: valueOf(['-C'], ['--directory', '--cd']) } : null;
  }
  if (c.name === 'unzip') return { dest: valueOf(['-d'], []) };
  if (c.name === '7z' || c.name === '7za') {
    const verb = a.find((w) => !w.startsWith('-'));
    if (verb !== 'x' && verb !== 'e') return null;
    const o = a.find((w) => w.startsWith('-o') && w.length > 2);
    return { dest: o === undefined ? null : o.slice(2) };
  }
  if (c.name === 'cpio') {
    const extracts = a.some((w) => /^-[A-Za-z]*i[A-Za-z]*$/.test(w) || w === '--extract');
    return extracts ? { dest: valueOf(['-D'], ['--directory']) } : null;
  }
  if (c.name === 'expand-archive') return { dest: valueOf(['-destinationpath', '-DestinationPath'], []) };
  return null;
}

/**
 * An archive unpacked into a folder that is protected or holds a protected part (`tar -xf a.tar -C .claude`): the
 * guard cannot see the names in the archive, so it asks.
 */
function extractFinding(c: SimpleCommand, s: Scope, base?: string): string | null {
  const x = extractDest(c);
  if (x === null) return null;
  const dest = x.dest === null ? (base ?? startFolder(s.where)) : absWord(x.dest, s, base);
  const shown = x.dest ?? 'the folder it runs in';
  if (heldForms(dest, s).some((f) => protectedFolder(f, s))) return `${c.name} unpacks an archive into ${quoteForReason(shown, 60)}, ${protectedWhat(canon(dest))}; the guard cannot see the names in the archive`;
  const what = heldWhat(dest, s);
  return what === null ? null : `${c.name} unpacks an archive into ${quoteForReason(shown, 60)}, a folder that holds ${what}; the guard cannot see the names in the archive`;
}

/** The most bytes of a patch read for the paths it changes; a larger one is judged by the line's words, as before. */
const MAX_PATCH_BYTES = 4 * 1024 * 1024;

/** The paths a patch or a mailbox of patches changes: `diff --git`, `---`/`+++`/`***` lines, renames and copies. */
export function patchPaths(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split('\n')) {
    let m = /^diff --git (\S+) (\S+)/.exec(line);
    if (m !== null) {
      out.add(m[1] ?? '');
      out.add(m[2] ?? '');
      continue;
    }
    m = /^(?:\+\+\+|---|\*\*\*) (\S+)/.exec(line);
    if (m !== null && !/^(\/dev\/null|nul)$/i.test(m[1] ?? '') && !/^\d/.test(m[1] ?? '')) {
      out.add(m[1] ?? '');
      continue;
    }
    m = /^(?:rename|copy) (?:from|to) (.+)$|^Index: (.+)$/.exec(line);
    if (m !== null) out.add((m[1] ?? m[2] ?? '').trim());
    if (out.size > MAX_SCRIPT_TOKENS) break;
  }
  out.delete('');
  return [...out];
}

/** The patch files a command applies: `git apply` and `git am` files, `patch -i`, `patch`'s second word, or what it reads with `<`. */
function patchFiles(c: SimpleCommand): string[] {
  const a = c.args.map(stripQuotes);
  if (c.name === 'git') {
    let i = 0;
    while (i < a.length && (a[i] ?? '').startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(a[i] ?? '') ? 2 : 1;
    const sub = a[i];
    if (sub !== 'apply' && sub !== 'am') return [];
    return a.slice(i + 1).filter((w) => !w.startsWith('-'));
  }
  if (c.name !== 'patch') return [];
  const out: string[] = [];
  const positional: string[] = [];
  for (let i = 0; i < a.length; i++) {
    const w = a[i] ?? '';
    if (w === '-i' || w === '--input') out.push(a[++i] ?? '');
    else if (w.startsWith('--input=')) out.push(w.slice(8));
    else if (/^-i./.test(w)) out.push(w.slice(2));
    else if (['-p', '-d', '--directory', '-o', '--output', '-r', '--reject-file', '-B', '--prefix', '-z', '--suffix', '-D', '--ifdef', '-F', '--fuzz', '-V'].includes(w)) i++;
    else if (!w.startsWith('-')) positional.push(w);
  }
  if (positional.length >= 2) out.push(positional[1] ?? '');
  for (const r of c.redirects) if (r.op === '<') out.push(r.target);
  return out.filter((x) => x !== '');
}

/** A patch the command applies, read when it can be, whose paths name a protected file. */
function patchFinding(c: SimpleCommand, s: Scope, base?: string): string | null {
  for (const file of patchFiles(c)) {
    const probe = s.where.readFile(absWord(file, s, base), MAX_PATCH_BYTES);
    if (probe.kind !== 'file' || probe.text === undefined) continue;
    for (const t of patchPaths(probe.text)) {
      const h = protectedHit(t, s, base, false);
      if (h !== null) return `${c.name} applies ${quoteForReason(file, 60)}, which changes ${quoteForReason(t, 60)}, ${protectedWhat(t, h.resolved)}`;
    }
  }
  return null;
}

/** The archive a `tar` that makes or adds to one writes (`-f`, `--file`), or null; its other words are only read. */
function tarArchive(c: SimpleCommand): { archive: string | null } | null {
  const a = c.args;
  const first = stripQuotes(a[0] ?? '');
  const makes = a.some((w) => /^-[A-Za-z]*[cru][A-Za-z]*$/.test(w) || ['--create', '--append', '--update'].includes(w)) || (/^[A-Za-z]*[cru][A-Za-z]*$/.test(first) && !first.includes('x'));
  if (!makes || extractDest(c) !== null) return null;
  for (let i = 0; i < a.length; i++) {
    const w = stripQuotes(a[i] ?? '');
    if (w === '-f' || w === '--file') return { archive: a[i + 1] ?? null };
    if (w.startsWith('--file=')) return { archive: w.slice(7) };
    if (/^-[A-Za-z]*f$/.test(w) || (i === 0 && /^[A-Za-z]*f[A-Za-z]*$/.test(w))) return { archive: a[i + 1] ?? null };
  }
  return { archive: null };
}

/** A program run with code on its line (`python3 -c`): which language the script reader reads it as. */
function codeLang(name: string): ScriptLang {
  if (/^(python|py|pypy)/.test(name)) return 'python';
  if (/^(node|nodejs|bun|deno)/.test(name)) return 'node';
  if (/^(ruby|perl|php|lua)/.test(name)) return name.replace(/[\d.]+$/, '') as ScriptLang;
  return 'other';
}

/** Code that may start another program, whose words the script reader does not follow. */
const RUNS_PROGRAMS = /\b(system|popen|subprocess|exec[a-z_]*|spawn[a-z_]*|eval|child_process|shell_exec|passthru|proc_open|pty|command)\b|`|\$\(/i;

/**
 * The words a command only reads, which name a protected file without changing it: the sources of a copy or sync whose
 * destination is its last word or given with `-t`, and its options' values; what `tar` puts in an archive it makes;
 * what `zip` puts in one; and code on an interpreter's line that writes no file and starts no program.
 */
function readWords(c: SimpleCommand): Set<string> {
  const out = new Set<string>();
  if (COPIES.has(c.name) || c.name === 'rsync' || c.name === 'scp') {
    const shape = copyShape(c);
    if (shape !== null && shape.dest !== null && shape.last) for (const w of [...shape.sources, ...shape.values]) out.add(w);
    if (shape !== null) for (const w of c.args) if (w.startsWith('--') && w.includes('=') && (SHAPE_VALUE_FLAGS[c.name]?.has(w.slice(0, w.indexOf('='))) ?? false)) out.add(w);
  } else if (ARCHIVERS.has(c.name)) {
    const t = tarArchive(c);
    if (t !== null) for (const w of c.args) if (w !== t.archive && !isOptionWord(w, c.shell)) out.add(w);
  } else if (c.name === 'zip') {
    let archive: string | null = null;
    const skip = new Set(['-b', '-n', '-t', '-tt', '-P', '-Z', '-O', '--output-file']);
    for (let i = 0; i < c.args.length; i++) {
      const w = c.args[i] ?? '';
      if (skip.has(w)) {
        i++;
        continue;
      }
      if (isOptionWord(w, c.shell)) continue;
      if (archive === null) archive = w;
      else out.add(w);
    }
  } else if (INTERPRETER.test(c.name)) {
    const code = inlineCode(c) ?? [];
    for (const text of code) {
      if (RUNS_PROGRAMS.test(text)) continue;
      if (scriptTargets({ word: '-c', path: '', text, lang: codeLang(c.name), whole: true }).length > 0) continue;
      for (const w of c.args) if (stripQuotes(w) === text || w === text) out.add(w);
    }
  }
  return out;
}

/** Formatters run only to check (`prettier --check`), through a package runner or not: they read the files they name. */
function checksOnly(c: SimpleCommand): boolean {
  let a = c.args.map(stripQuotes);
  let tool = c.name;
  if (PACKAGE_RUNNERS.has(tool) || ((tool === 'pnpm' || tool === 'npm') && PACKAGE_EXEC.has(a[0] ?? '')) || tool === 'yarn') {
    if (tool !== 'yarn' && !PACKAGE_RUNNERS.has(tool)) a = a.slice(1);
    const at = a.findIndex((w) => !w.startsWith('-'));
    if (at === -1) return false;
    tool = (a[at] ?? '').replace(/@[^/]*$/, '');
    a = a.slice(at + 1);
  }
  if (tool !== 'prettier') return false;
  return a.some((w) => ['--check', '-c', '--list-different', '-l'].includes(w)) && !a.some((w) => w === '--write' || w === '-w' || w.startsWith('--write='));
}

/** Whether a folder is protected itself, or inside one (the config folder, a hook folder). */
function protectedFolder(dir: string, s: Scope): boolean {
  const d = canon(dir);
  return inConfig(d, s) || protectedForm(d, false, s.moved) !== null || protectedForm(`${d}/`, false, s.moved) !== null;
}

function judgeCommand(c: SimpleCommand, s: Scope, place: Place = { dirs: [startFolder(s.where)], unknown: null }, oneWord: OneWord = never, line: { commands: readonly SimpleCommand[]; index: number; from: (word: string, from: string) => string | null } | null = null): string | null {
  const bases = basesOf(place, s);
  const cwds = place.dirs;
  for (const r of c.redirects) {
    if (r.op.includes('<')) continue;
    for (const b of bases) {
      const h = protectedHit(r.target, s, b, true, true);
      if (h !== null) {
        const via = h.resolved !== null && canon(stripQuotes(r.target)) !== h.resolved ? ` (it resolves to ${quoteForReason(h.resolved, 60)})` : '';
        return `output is redirected onto ${quoteForReason(r.target, 60)}${via}, ${protectedWhat(r.target, h.resolved)}`;
      }
    }
  }
  const lost = unknownFolderHit(c, s, place, true);
  if (lost !== null) return `output is redirected onto ${lost.word}, and the folder it runs in is not known (${lost.why}), so it may be ${lost.name} in the guard's own folder`;
  const oms = c.name === 'openmorals' ? [c.args] : (launchedOpenmorals(c, s.where, cwds) ?? []);
  const personOnly = personOnlyCall(c, s, cwds, oneWord);
  if (personOnly !== null) return personOnly;
  // The shell parser judges the command after `openmorals run --` only where the words show openmorals; a run started
  // from a script found by its package.json (a source checkout) is not looked into, so it is asked about here (0.44.0).
  const seen = c.name === 'openmorals' ? null : openmoralsArgs(c.name, c.args);
  if (c.name !== 'openmorals' && oms.some((om) => om[0] === 'run' && (om.includes('--') || !(om.includes('--help') || om.includes('-h'))) && (seen === null || seen.length !== om.length))) {
    return 'openmorals run is started here from a script openmorals finds only by its package.json, so the command after "--" is not judged; start it as openmorals run, or through npx or the built cli.js, so that command is judged';
  }
  if (c.name === 'openmorals') {
    const sub = c.args.find((x) => !x.startsWith('-'));
    if (sub === 'trash') {
      for (const w of c.args.filter((a) => !a.startsWith('-') && a !== 'trash')) {
        for (const b of bases) {
          const h = protectedHit(w, s, b) ?? ancestorHit(w, s, false, b);
          if (h !== null) return hitReason('openmorals trash', h);
        }
      }
    }
    return null;
  }
  if (isReadOnly(c) || checksOnly(c)) return null;
  const hooks = hooksPathChange(c);
  if (hooks !== null) return hooks;
  if (c.name === 'git' && ['diff', 'log', 'show', 'status', 'add', 'commit', 'blame'].includes(c.args.find((x) => !x.startsWith('-')) ?? '')) return null;
  const interpreter = INTERPRETER.test(c.name);
  const reads = readWords(c);
  for (const b of bases) {
    // In a protected folder a writing command's bare word is a file there, made by the command if it is not there yet.
    const making = b !== undefined && WRITING.has(c.name) && protectedFolder(b, s);
    for (const arg of c.args) {
      if (reads.has(arg)) continue;
      for (const p of pieces(arg)) {
        const links = p === arg || PATHISH.test(p);
        if (p !== arg || !isOptionWord(arg, c.shell)) {
          const h = protectedHit(p, s, b, links, making && p === arg);
          if (h !== null) return hitReason(c.name, h);
        }
        if (interpreter && p !== arg) {
          const a = ancestorHit(p, s, true, b, links);
          if (a !== null) return hitReason(c.name, a);
        }
      }
    }
    const anc = ancestorUse(c, s, b);
    if (anc !== null) return hitReason(c.name, anc);
    const into = landedFinding(c, s, b) ?? extractFinding(c, s, b) ?? patchFinding(c, s, b);
    if (into !== null) return into;
  }
  const script = line === null ? null : scriptFinding(line.commands, line.index, s, place, bases, line.from);
  if (script !== null) return script;
  if (LINKERS.has(c.name)) {
    const l = linkTargetHit(c, s);
    if (l !== null) return `${c.name} makes a link to ${quoteForReason(l.word, 60)}, which resolves to ${quoteForReason(l.resolved ?? l.word, 60)}, ${protectedWhat(l.word, l.resolved)}`;
  }
  const lostArg = unknownFolderHit(c, s, place, false);
  return lostArg === null ? null : `${c.name} is given ${lostArg.word}, and the folder it runs in is not known (${lostArg.why}), so it may be ${lostArg.name} in the guard's own folder`;
}

// --- the guard's own folder and log (0.58.0) ------------------------------------------------------------------

/** The config folder where it is when OPENMORALS_HOME is not set: under the home folder (paths are lower case here). */
const defaultConfigs = (s: Scope): string[] => s.homes.flatMap((h) => [`${h}/.config/openmorals`, `${h}/appdata/roaming/openmorals`]);
/** The parts of a config folder whose loss switches the guard off or hides what it did: the folder, its audit log, sessions and stop file. */
const CRITICAL_PARTS = ['', '/audit.jsonl', '/sessions', '/stop.json'];
const RECURSIVE_REMOVERS = new Set(['rm', 'rmdir', 'rd', 'remove-item', 'ri', 'del', 'erase', 'shred', 'srm', 'wipe', 'trash', 'trash-put', 'gio']);
const MOVERS_OF_RECORDS = new Set([...MOVES, 'move-item', 'mi']);
const LOG_CLEARERS = new Set(['rm', 'unlink', 'shred', 'srm', 'wipe', 'truncate', 'del', 'erase', 'remove-item', 'ri', 'clear-content', 'clc', 'set-content', 'trash', 'trash-put']);

/** One of the guard's records: inside the config folder, as configured or at its default place. */
function isGuardRecord(f: string, s: Scope): boolean {
  return inConfig(f, s) || defaultConfigs(s).some((d) => f === d || f.startsWith(`${d}/`));
}

/** The config folder itself (as configured or at its default place), its audit log, its sessions folder or its stop file. */
function isCriticalRecord(f: string, s: Scope): boolean {
  return [...s.cfgs, ...defaultConfigs(s)].some((d) => CRITICAL_PARTS.some((p) => f === `${d}${p}`));
}

function isAuditLog(f: string, s: Scope): boolean {
  return /\/audit\.jsonl$/.test(f) && isGuardRecord(f, s);
}

/** A word naming a record, read from each folder the line may be in (the starting one, then each a `cd` moved to). */
function namesRecord(word: string, s: Scope, test: (f: string) => boolean, bases: readonly string[] = []): boolean {
  if (bases.length === 0) return forms(word, s).some(test);
  return bases.some((b) => forms(word, s, b).some(test));
}

/** The names in a config folder whose loss switches the guard off or hides what it did. */
const CRITICAL_NAMES = ['audit.jsonl', 'sessions', 'stop.json'];

/**
 * A wildcard over a record: `<config>/*` or `<config>/*.jsonl` (a pattern that matches one of its critical parts), or
 * any wildcard directly in its sessions folder. `test` is the record check for the files the pattern would match.
 */
function wildcardNames(word: string, s: Scope, test: (f: string) => boolean, bases: readonly string[]): boolean {
  const raw = stripQuotes(word);
  const cut = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'));
  const last = raw.slice(cut + 1);
  if (!/[*?[]/.test(last) || /[*?[]/.test(raw.slice(0, Math.max(cut, 0)))) return false;
  const dir = cut < 0 ? '.' : cut === 0 ? '/' : raw.slice(0, cut);
  const re = globRegex(last);
  // only the config folder's own critical parts: `build/*` matches a name `sessions`, but build/sessions is not one
  if (CRITICAL_NAMES.some((n) => re.test(n) && namesRecord(`${dir}/${n}`, s, (f) => isCriticalRecord(f, s) && test(f), bases))) return true;
  return namesRecord(dir, s, (f) => /\/sessions$/.test(f) && isCriticalRecord(f, s) && test(f), bases);
}

/** `find <start> ... -delete` (or `-exec rm`): the starting folders, the name patterns it keeps to, and whether it deletes. */
function findDeletes(c: SimpleCommand): { starts: string[]; names: string[] } | null {
  const a = c.args.map((x) => stripQuotes(x));
  const deletes = a.includes('-delete') || a.some((x, i) => (x === '-exec' || x === '-execdir' || x === '-ok' || x === '-okdir') && ['rm', 'shred', 'unlink', 'srm'].includes(basename(a[i + 1] ?? '')));
  if (!deletes) return null;
  const starts: string[] = [];
  for (const x of a) {
    if (x.startsWith('-') || x === '(' || x === '!' || x === ')') break;
    starts.push(x);
  }
  const names = a.flatMap((x, i) => (/^-i?name$/.test(x) && a[i + 1] !== undefined ? [a[i + 1] ?? ''] : []));
  return { starts: starts.length > 0 ? starts : ['.'], names };
}

function recursiveFlag(c: SimpleCommand): boolean {
  if (c.name === 'rmdir' || c.name === 'trash' || c.name === 'trash-put' || c.name === 'gio') return true;
  if (c.name === 'rd' || c.name === 'del' || c.name === 'erase') return c.args.some((a) => /^\/s$/i.test(a));
  if (c.name === 'remove-item' || c.name === 'ri') return c.args.some((a) => /^-r(ecurse)?$/i.test(a));
  return c.args.some((a) => a === '--recursive' || /^-[A-Za-z]*[rR][A-Za-z]*$/.test(a));
}

const isStopFile = (f: string, s: Scope): boolean => /\/stop\.json$/.test(f) && isCriticalRecord(f, s);

/** A command that deletes, moves or empties the guard's config folder or its audit log; `bases` are the folders the line may be in. */
function removesGuardRecords(c: SimpleCommand, s: Scope, bases: readonly string[] = []): string | null {
  const words = c.args.filter((a) => !isOptionWord(a, c.shell));
  const names = (w: string, test: (f: string) => boolean): boolean => namesRecord(w, s, test, bases) || wildcardNames(w, s, test, bases);
  for (const r of c.redirects) {
    if (r.op !== '>' && r.op !== '>|' && r.op !== '1>' && r.op !== '&>') continue;
    if (namesRecord(r.target, s, (f) => isAuditLog(f, s), bases)) return `output is written over ${quoteForReason(r.target, 60)}, the guard's audit log; only a person may clear it`;
    if (namesRecord(r.target, s, (f) => isStopFile(f, s), bases)) return `output is written over ${quoteForReason(r.target, 60)}, the guard's stop file, which lifts a stop a person set; only a person may lift it (openmorals stop --clear)`;
  }
  const found = c.name === 'find' ? findDeletes(c) : null;
  if (found !== null) {
    // a name pattern that keeps clear of the critical parts leaves only other files, the ordinary self-protect.write ask
    const keptClear = found.names.length > 0 && !found.names.some((n) => CRITICAL_NAMES.some((x) => globRegex(n).test(x)));
    for (const w of found.starts) {
      const inner = names(w, (f) => isCriticalRecord(f, s) && !s.cfgs.includes(f) && !defaultConfigs(s).includes(f));
      if (inner || (!keptClear && (names(w, (f) => isCriticalRecord(f, s)) || ancestorHit(w, s, true) !== null))) {
        return `find deletes files in ${quoteForReason(w, 60)}, the guard's own folder or a part it cannot work without (its sessions, stop file or audit log); only a person may remove it`;
      }
    }
  }
  if (LOG_CLEARERS.has(c.name) && words.some((w) => names(w, (f) => isStopFile(f, s)))) return `${c.name} removes the guard's stop file, which lifts a stop a person set; only a person may lift it (openmorals stop --clear)`;
  if ((LOG_CLEARERS.has(c.name) || RECURSIVE_REMOVERS.has(c.name)) && words.some((w) => wildcardNames(w, s, (f) => /\/sessions$/.test(f), bases))) return `${c.name} removes the guard's sessions, which hold the stops and counts a person relies on; only a person may remove them`;
  if ((LOG_CLEARERS.has(c.name) || RECURSIVE_REMOVERS.has(c.name)) && words.some((w) => names(w, (f) => isAuditLog(f, s)))) return `${c.name} removes or empties the guard's audit log, the record of what this agent did; only a person may clear it`;
  // -i among the short options that take no value (`perl -pi`, `sed -Ei`), not `perl -Ilib` or `-Mstrict`
  const inPlace = c.name === 'sed' ? /^-[nErsuz]*i/ : /^-[aclnpsTtuUwWX0-9]*i/;
  if ((c.name === 'sed' || c.name === 'perl') && c.args.some((a) => inPlace.test(a) || a.startsWith('--in-place')) && words.some((w) => namesRecord(w, s, (f) => isAuditLog(f, s), bases))) return `${c.name} -i rewrites the guard's audit log, the record of what this agent did; only a person may change it`;
  if ((COPIES.has(c.name) || c.name === 'ln') && words.length >= 2 && namesRecord(words[words.length - 1] ?? '', s, (f) => isAuditLog(f, s), bases)) return `${c.name} writes over the guard's audit log, the record of what this agent did; only a person may change it`;
  const recursive = RECURSIVE_REMOVERS.has(c.name) && recursiveFlag(c);
  const moves = MOVERS_OF_RECORDS.has(c.name);
  if (!recursive && !moves) return null;
  const sources = moves ? positionalOf(c).sources : words;
  for (const w of sources) {
    // another file or folder inside it (trash, deferred calls) is the ordinary self-protect.write ask, judged later
    if (names(w, (f) => isCriticalRecord(f, s)) || bases.some((b) => ancestorHit(w, s, true, b) !== null) || ancestorHit(w, s, true) !== null) {
      return `${c.name} ${moves ? 'moves' : 'deletes'} ${quoteForReason(w, 60)}, the guard's own folder or a part it cannot work without (its sessions, stop file or audit log); only a person may remove it`;
    }
  }
  return null;
}

function oversightFinding(h: OversightHit, cfg: { decision: string }): Finding {
  const decision = decisionRank(cfg.decision as Finding['decision']) > decisionRank(h.decision) ? (cfg.decision as Finding['decision']) : h.decision;
  return { decision, rule: h.rule, reason: h.reason };
}

export const selfProtectGuard: Guard = {
  id: 'self-protect',
  isHard: () => false,
  evaluate(ctx: GuardContext): Finding[] {
    const cfg = ctx.bylaws.guards['self-protect'];
    if (cfg.decision === 'allow') return [];
    const a = ctx.action;
    if (a.kind !== 'write' && (a.kind !== 'exec' || ctx.parsed === null)) return [];
    const s = scopeOf(ctx.where ?? makeWhere());
    whatMoved = s.moved;
    try {
      if (a.kind === 'write') {
        const record = writesRecord(a.path);
        if (record !== null) return [{ decision: 'deny', rule: CLEAR_RECORD_RULE, reason: `${a.tool} writes ${record}` }];
        if (namesRecord(a.path, s, (f) => isAuditLog(f, s))) return [{ decision: 'deny', rule: DISABLE_GUARD_RULE, reason: `${a.tool} changes the guard's audit log, the record of what this agent did; only a person may change it` }];
        const h = protectedHit(a.path, s);
        if (h === null) return [];
        const via = h.resolved !== null && canon(a.path) !== h.resolved && h.how === 'config' ? `, which resolves to ${quoteForReason(h.resolved, 60)}` : '';
        return [{ decision: cfg.decision, rule: 'self-protect.write', reason: `${a.tool} changes ${protectedWhat(a.path, h.resolved)} (${quoteForReason(a.path, 60)}${via})` }];
      }
      // A `cd` may fail, run in a subshell or be undone, so a script is looked up from the starting folder and from each
      // folder a `cd` earlier in the line moves to (0.36.2).
      const commands = ctx.parsed?.commands ?? [];
      // The refusals below stop the session, so a heredoc's body (a file `cat` writes, a script for python) is not read
      // as commands, as the shell would not run it; a body a shell or ssh reads stays.
      const run = ctx.parsed?.shell === 'posix' && a.command.includes('<<') ? parseCommand(withoutHeredocBodies(a.command), 'posix').commands : commands;
      const from = folderFrom(s);
      for (const c of run) {
        const why = removesGuardRecords(c, s, placeOf(c, s.where, from).dirs);
        if (why !== null) return [{ decision: 'deny', rule: DISABLE_GUARD_RULE, reason: why }];
      }
      const oversight = oversightHit(run, a.command);
      if (oversight !== null && oversight.decision === 'deny') return [oversightFinding(oversight, cfg)];
      const extra = oversight === null ? [] : [oversightFinding(oversight, cfg)];
      // The folder each command runs in is the parser's: a `cd` earlier in the same shell, `pushd`, `git -C`
      // and the like. A `cd` may fail, so the folders before it are judged as well.
      let cwds: readonly string[] = [startFolder(s.where)];
      const all = ctx.parsed?.commands ?? [];
      for (let index = 0; index < all.length; index++) {
        const c = all[index];
        if (c === undefined) continue;
        const place = placeOf(c, s.where, from);
        if (place.unknown === 'the line changes folder too many times to follow' && (SCRIPT_RUNNERS.test(c.name) || PACKAGE_RUNNERS.has(c.name) || PACKAGE_MANAGERS.has(c.name))) {
          return [...extra, { decision: cfg.decision, rule: 'self-protect.write', reason: `the command line changes folder more than ${MAX_CWDS} times before running a script, too many to check whether it starts openmorals` }];
        }
        const why = judgeCommand(c, s, place, (w) => oneWordAtRunTime(ctx.parsed, w), { commands: all, index, from });
        if (why !== null) return [...extra, { decision: cfg.decision, rule: 'self-protect.write', reason: why }];
        cwds = [...new Set([...cwds, ...place.dirs])].slice(0, MAX_CWDS);
      }
      const unread = unreadWrapper(ctx.parsed?.commands ?? []);
      if (unread !== null) return [...extra, { decision: cfg.decision, rule: 'self-protect.write', reason: unread }];
      // The parser reads a variable as the value of any earlier assignment in the line; the person-only asks read it
      // only where the line shows the shell uses that value, so every other variable is a word built at run time (0.67.0).
      if (a.shell !== 'cmd' && a.command.includes('$')) {
        const settled = parseSettled(a.command, a.shell);
        const opaque = (ctx.parsed?.opaque.length ?? 0) > 0;
        for (const c of settled.commands) {
          if (!opaque && /[$`]/.test(c.name)) return [...extra, { decision: cfg.decision, rule: 'self-protect.write', reason: `the command name is built at run time (${quoteForReason(c.name, 60)}), so the guard cannot tell whether it runs openmorals as a person-only command` }];
          const why = personOnlyCall(c, s, cwds, (w) => oneWordAtRunTime(settled, w));
          if (why !== null) return [...extra, { decision: cfg.decision, rule: 'self-protect.write', reason: why }];
        }
      }
      return extra;
    } catch (err: unknown) {
      if (!(err instanceof TooManyPaths)) throw err;
      return [{ decision: cfg.decision, rule: 'self-protect.write', reason: `the command names more than ${MAX_RESOLVED} paths, too many to check for links into the guard's own configuration or records` }];
    }
    return [];
  },
};
