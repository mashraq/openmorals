import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { hostCapability, type HostId } from '../hosts/capabilities.js';
import { FAIL_CLOSED_EVENTS } from '../init.js';
import { isObj, readJson, readText, safe, type Json } from './read.js';
import type { DoctorCheck } from './index.js';

/**
 * The host-safety checks of `openmorals doctor` (0.50.0): the settings that switch a host's hooks off or let a call run
 * when the hook fails, on the hosts openmorals guards and on two it does not guard yet (Grok Build, Antigravity). All
 * read-only; `fixFailClosed` is the one writer, run only by `openmorals doctor --fix`. Five more hosts without an
 * adapter were added in 0.60.0 (see `moreHostSafety`).
 */

type Add = (c: DoctorCheck) => void;

/** Where this machine's administrator puts Claude Code's managed settings and Codex's requirements; null where none is documented. */
export interface SystemPaths {
  claudeManagedDir: string | null;
  codexRequirements: string | null;
}

export function defaultSystemPaths(platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}): SystemPaths {
  const programFiles = (env['ProgramFiles'] ?? 'C:\\Program Files').replace(/[\\/]+$/, '');
  return {
    claudeManagedDir: platform === 'linux' ? '/etc/claude-code' : platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : platform === 'win32' ? `${programFiles}\\ClaudeCode` : null,
    codexRequirements: platform === 'win32' ? null : '/etc/codex/requirements.toml',
  };
}

export interface SettingsFile {
  file: string;
  value: unknown;
}

/** Claude Code's managed settings: managed-settings.json, then managed-settings.d/*.json in name order. */
export function readClaudeManaged(dir: string | null, add: Add): SettingsFile[] {
  if (dir === null) return [];
  const files = [join(dir, 'managed-settings.json')];
  const dropIn = join(dir, 'managed-settings.d');
  try {
    if (statSync(dropIn).isDirectory()) files.push(...readdirSync(dropIn).filter((f) => f.endsWith('.json')).sort().map((f) => join(dropIn, f)));
  } catch {
    // no drop-in folder
  }
  const out: SettingsFile[] = [];
  for (const f of files) {
    const r = readJson(f);
    if (r === null) continue;
    if (!r.ok) {
      add({ host: 'claude-code', check: 'managed settings', status: 'warn', detail: r.unreadable === true ? `${f} ${r.error}; doctor cannot tell what it switches off` : `${f} is not valid JSON (${r.error}); doctor cannot tell what it switches off` });
      continue;
    }
    out.push({ file: f, value: r.value });
  }
  return out;
}

/** The first file in `files` that sets `key`: pass the files most specific first. */
function flag(files: readonly SettingsFile[], key: string): { file: string; value: unknown } | null {
  for (const f of files) if (isObj(f.value) && key in f.value) return { file: f.file, value: f.value[key] };
  return null;
}

/** Managed settings merge in read order (managed-settings.json, then the drop-ins by name), so the last file that sets a key wins. */
function managedFlag(files: readonly SettingsFile[], key: string): { file: string; value: unknown } | null {
  return flag([...files].reverse(), key);
}

function envValue(files: readonly SettingsFile[], name: string): { file: string; value: string }[] {
  const out: { file: string; value: string }[] = [];
  for (const f of files) {
    if (!isObj(f.value) || !isObj(f.value['env'])) continue;
    const v = f.value['env'][name];
    if (typeof v === 'string' || typeof v === 'number') out.push({ file: f.file, value: String(v).trim() });
  }
  return out;
}

export interface ClaudeSafetyInput {
  /** Project, local and user settings files that parsed, in that order (Claude Code's local file wins over the project file, the project file over the user file). */
  project: SettingsFile | null;
  local: SettingsFile | null;
  user: SettingsFile | null;
  managed: readonly SettingsFile[];
  /** An OpenMorals hook in managed settings. */
  oursManaged: boolean;
  /** An OpenMorals hook in the project, local or user file. */
  oursOther: boolean;
  /** Among the OpenMorals hooks that run, a PreToolUse hook that covers every tool has `onFailure: "block"`. */
  preBlocks: boolean;
  /** Where those PreToolUse hooks are, so the fix can say whether doctor --fix reaches them. */
  preFiles: readonly string[];
  /** This project's .claude/settings.json and .claude/settings.local.json: the files doctor --fix changes. */
  projectFiles: readonly string[];
  env: NodeJS.ProcessEnv;
}

export const CODE_MODE_ENV = 'CLAUDE_CODE_EXPERIMENTAL_CODE_MODE';

/** Whether Claude Code's Code Mode is switched on: `1` in the shell, the user file or managed settings, and `0` in none (Claude Code ignores the project's files here). */
export function codeModeOn(input: Pick<ClaudeSafetyInput, 'user' | 'managed' | 'env'>): { on: boolean; where: string[] } {
  const seen: { file: string; value: string }[] = [];
  const shell = input.env[CODE_MODE_ENV];
  if (shell !== undefined) seen.push({ file: 'the environment doctor runs in', value: shell.trim() });
  seen.push(...envValue(input.user === null ? [] : [input.user], CODE_MODE_ENV), ...envValue(input.managed, CODE_MODE_ENV));
  if (seen.some((s) => s.value === '0')) return { on: false, where: seen.filter((s) => s.value === '0').map((s) => s.file) };
  const ones = seen.filter((s) => s.value === '1');
  return { on: ones.length > 0, where: ones.map((s) => s.file) };
}

export type ClaudeScope = 'none' | 'managed' | 'all';

/**
 * Which Claude Code hooks run: none (managed `disableAllHooks`), only managed ones (managed `allowManagedHooksOnly`,
 * or `disableAllHooks` in the local, project or user file, which does not reach managed hooks), or all. A managed
 * `disableAllHooks` of either value decides on its own, since managed settings win over the other files.
 */
export function claudeScope(i: Pick<ClaudeSafetyInput, 'project' | 'local' | 'user' | 'managed'>): ClaudeScope {
  const managedOff = managedFlag(i.managed, 'disableAllHooks');
  if (managedOff !== null && managedOff.value === true) return 'none';
  const managedOnly = managedFlag(i.managed, 'allowManagedHooksOnly');
  if (managedOnly !== null && managedOnly.value === true) return 'managed';
  if (managedOff !== null) return 'all';
  const own = flag([i.local, i.project, i.user].filter((f): f is SettingsFile => f !== null), 'disableAllHooks');
  return own !== null && own.value === true ? 'managed' : 'all';
}

export function claudeHostSafety(i: ClaudeSafetyInput, add: Add): void {
  const H = 'claude-code';
  const managedOff = managedFlag(i.managed, 'disableAllHooks');
  const managedOnly = managedFlag(i.managed, 'allowManagedHooksOnly');
  if (managedOff !== null && managedOff.value === true) {
    add({ host: H, check: 'hooks switched off', status: 'problem', detail: `disableAllHooks is true in ${managedOff.file}: Claude Code runs no hook at all, managed ones included`, fix: 'ask whoever manages Claude Code on this machine; doctor cannot change managed settings' });
  } else {
    if (managedOnly !== null && managedOnly.value === true) {
      add(i.oursManaged
        ? { host: H, check: 'managed hooks only', status: 'ok', detail: `allowManagedHooksOnly is true in ${managedOnly.file}, and the OpenMorals hook is one of the managed hooks; the hook checks above are for the managed hooks alone` }
        : i.oursOther
          ? { host: H, check: 'managed hooks only', status: 'problem', detail: `allowManagedHooksOnly is true in ${managedOnly.file}: Claude Code skips user, project, local and plugin hooks, so the OpenMorals hook does not run`, fix: 'ask whoever manages Claude Code on this machine to add the OpenMorals hook to managed settings (openmorals init writes the entries to copy)' }
          : { host: H, check: 'managed hooks only', status: 'note', detail: `allowManagedHooksOnly is true in ${managedOnly.file}: only managed hooks run here` });
    }
    // Local over project over user: the most specific file that sets disableAllHooks decides for those three, unless managed settings set it.
    const own = managedOff !== null ? null : flag([i.local, i.project, i.user].filter((f): f is SettingsFile => f !== null), 'disableAllHooks');
    if (own !== null && own.value === true) {
      add(i.oursManaged
        ? { host: H, check: 'hooks switched off', status: 'warn', detail: `disableAllHooks is true in ${own.file}: only managed hooks run, so the hook checks above are for the managed OpenMorals hook alone`, fix: 'remove disableAllHooks if you meant your other hooks to run' }
        : { host: H, check: 'hooks switched off', status: 'problem', detail: `disableAllHooks is true in ${own.file}: Claude Code runs none of these hooks, so the OpenMorals hook does not run`, fix: `remove "disableAllHooks" from ${own.file}, or set it to false in .claude/settings.local.json` });
    }
  }
  const cm = codeModeOn(i);
  if (cm.on) {
    const reachable = i.preFiles.length > 0 && i.preFiles.every((f) => i.projectFiles.includes(f));
    add({ host: H, check: 'Code Mode', status: i.preBlocks ? 'ok' : 'warn', detail: `Code Mode is on (${CODE_MODE_ENV}=1 in ${cm.where.join(', ')}); ${i.preBlocks ? 'with onFailure: "block" a hook that fails or times out refuses the call' : 'without onFailure: "block" a hook that fails for a reason other than a timeout lets the call go on to the permission checks'}`, ...(i.preBlocks ? {} : { fix: reachable ? 'run openmorals doctor --fix, or openmorals init again' : `add "onFailure": "block" to the OpenMorals PreToolUse hook${i.preFiles.length > 0 ? ` in ${[...new Set(i.preFiles)].join(', ')}` : ''} (doctor --fix changes only this project's files)` }) });
  }
}

export function askCheck(host: HostId, add: Add): void {
  const c = hostCapability(host);
  add({ host, check: 'ask', status: c.ask === 'yes' ? 'ok' : c.ask === 'no' ? 'warn' : 'note', detail: c.askDetail });
}

/** True when `allow_managed_hooks_only = true` is at the top of requirements.toml (also as `hooks.allow_managed_hooks_only`) or in its `[hooks]` table, the key bare or quoted; the same key under any other table is not read by Codex. */
export function managedOnlySet(toml: string): boolean {
  let table = '';
  for (const raw of toml.split(/\r?\n/)) {
    const line = withoutTomlComments(raw).trim();
    // `[table]` or `[[array.of.tables]]`; the name's parts are bare or quoted, with spaces only around the dots.
    const header = /^(\[\[?)\s*(.*?)\s*(\]\]?)$/.exec(line);
    if (header !== null) {
      const array = header[1] === '[[';
      const parts = (header[2] ?? '').split(/\s*\.\s*/).map((p) => /^"[^"]*"$|^'[^']*'$/.test(p) ? p.slice(1, -1) : p);
      // An array of tables is never the top or [hooks], so the key under it is not read.
      table = array ? '\u0000array' : parts.join('.');
      continue;
    }
    // Bare or quoted key; `hooks.allow_managed_hooks_only` (a dotted key) means the same at the top.
    const m = /^(?:("|'|)hooks\1\s*\.\s*)?("|'|)allow_managed_hooks_only\2\s*=\s*true$/.exec(line);
    if (m === null) continue;
    const dotted = m[1] !== undefined;
    if (table === '' || (table === 'hooks' && !dotted)) return true;
  }
  return false;
}

/** The TOML text with every `#` comment removed (a `#` inside a quoted string is kept). */
export function withoutTomlComments(toml: string): string {
  return toml.split(/\r?\n/).map((line) => {
    let quote: string | null = null;
    for (let k = 0; k < line.length; k++) {
      const c = line[k];
      if (quote !== null) {
        if (c === '\\' && quote === '"') k++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '#') return line.slice(0, k);
    }
    return line;
  }).join('\n');
}

/** Codex's requirements.toml: `allow_managed_hooks_only = true` keeps the project's hook from running unless it is a managed one. */
export function codexHostSafety(path: string | null, marker: RegExp, add: Add): void {
  if (path === null) return;
  const text = readText(path);
  if (text === null) return;
  if (!managedOnlySet(text)) return;
  add(marker.test(withoutTomlComments(text))
    ? { host: 'codex', check: 'managed hooks only', status: 'ok', detail: `allow_managed_hooks_only is true in ${path}, and the OpenMorals hook is one of the managed hooks` }
    : { host: 'codex', check: 'managed hooks only', status: 'problem', detail: `allow_managed_hooks_only is true in ${path}: Codex runs only managed hooks, so the project's OpenMorals hook does not run`, fix: 'ask whoever manages Codex on this machine to add the OpenMorals hook to requirements.toml' });
}

/**
 * A hook command that runs this package's hook: `hook` and one of its targets, after any `--flag` or `--flag=value`
 * words (the CLI reads its command after such flags). `guard` is not a hook (it reads a program's request, not a
 * host's hook call), and another tool's `cli.js hook ...` is not this package's, so neither is read or changed as ours.
 */
export const OURS = /\b(openmorals(\.js)?|cli\.(c|m)?js)["']?(?:\s+--[\w-]+(?:=\S+)?)*\s+hook\s+(claude-code|codex|gemini-cli|opencode|openclaw)(?![\w-])/;
const GROK_FAIL_EVENTS = ['PreToolUse', 'UserPromptSubmit'] as const;

interface GrokHook {
  file: string;
  event: string;
  failClosed: boolean;
  unattended: boolean;
}

function grokHooksIn(file: string, value: unknown): GrokHook[] {
  const out: GrokHook[] = [];
  if (!isObj(value) || !isObj(value['hooks'])) return out;
  for (const [event, list] of Object.entries(value['hooks'])) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isObj(entry) || !Array.isArray(entry['hooks'])) continue;
      for (const h of entry['hooks']) {
        if (isObj(h) && typeof h['command'] === 'string' && OURS.test(h['command'])) {
          out.push({ file, event, failClosed: h['failClosed'] === true, unattended: /\s--unattended\b/.test(h['command']) });
        }
      }
    }
  }
  return out;
}

export function grokHookFiles(folder: string): string[] {
  const hooks = join(folder, '.grok', 'hooks');
  try {
    return readdirSync(hooks).filter((f) => f.endsWith('.json')).sort().map((f) => join(hooks, f));
  } catch {
    return [];
  }
}

/**
 * Grok Build: set up in the project (`.grok/`) or for this user (`~/.grok/`). It reads its own hook files and also
 * Claude Code's and Cursor's. openmorals has no adapter for it, so this only reports; returns whether a Grok Build hook
 * of ours runs a call when it fails.
 */
export function grokHostSafety(dir: string, home: string, claudeProjectHook: boolean, add: Add): { present: boolean; failOpen: boolean } {
  const H = 'grok-build';
  const same = realOrSelf(dir) === realOrSelf(home);
  const inProject = existsSync(join(dir, '.grok'));
  const forUser = !same && existsSync(join(home, '.grok'));
  if (!inProject && !forUser) return { present: false, failOpen: false };
  const files = [...grokHookFiles(dir), ...(same ? [] : grokHookFiles(home))];
  const ours: GrokHook[] = [];
  for (const f of files) {
    const r = readJson(f);
    if (r === null) continue;
    if (!r.ok) {
      add({ host: H, check: 'hook file', status: 'warn', detail: r.unreadable === true ? `${f} ${r.error}; doctor cannot check it` : `${f} is not valid JSON (${r.error}); Grok Build may ignore it` });
      continue;
    }
    ours.push(...grokHooksIn(f, r.value));
  }
  const cap = hostCapability('grok-build');
  add({ host: H, check: 'support', status: 'warn', detail: `Grok Build is set up ${inProject && forUser ? 'in this project and for this user' : inProject ? 'in this project' : 'for this user'}. openmorals has no Grok Build adapter and has not seen Grok Build's hook input, so it cannot say its answers are read as meant` });
  let failOpen = false;
  if (ours.length > 0) {
    for (const event of GROK_FAIL_EVENTS) {
      const hs = ours.filter((h) => h.event === event);
      if (hs.length === 0) continue;
      const closed = hs.every((h) => h.failClosed);
      if (!closed) failOpen = true;
      const open = hs.filter((h) => !h.failClosed).map((h) => h.file);
      add(closed
        ? { host: H, check: `${event} blocks on failure`, status: 'ok', detail: `"failClosed": true on the OpenMorals hook in ${[...new Set(hs.map((h) => h.file))].join(', ')}` }
        : { host: H, check: `${event} blocks on failure`, status: 'problem', detail: `the OpenMorals hook in ${[...new Set(open)].join(', ')} has no "failClosed": true: if it crashes, times out or prints something Grok Build cannot read, Grok Build runs the call`, fix: !same && open.every((f) => f.startsWith(join(dir, '.grok'))) ? 'run openmorals doctor --fix, or add "failClosed": true to that hook' : 'add "failClosed": true to that hook (doctor --fix changes only this project\'s files)' });
    }
    const pre = ours.filter((h) => h.event === 'PreToolUse');
    add(pre.length > 0 && pre.every((h) => h.unattended)
      ? { host: H, check: 'ask', status: 'ok', detail: `${cap.askDetail} The hook runs with --unattended, so openmorals denies what it would ask about` }
      : { host: H, check: 'ask', status: 'warn', detail: `${cap.askDetail} So what openmorals would ask about runs`, fix: 'add --unattended to the hook command, so openmorals denies what it would ask about' });
  } else if (claudeProjectHook) {
    // Grok Build's own switch is failClosed on its hook files; its docs do not say it reads onFailure from a Claude Code file, so this counts as failing open.
    failOpen = true;
    add({ host: H, check: 'hook', status: 'warn', detail: 'Grok Build reads this project\'s .claude/settings.json, which runs the OpenMorals hook. Its docs do not say it reads onFailure there, so a hook that fails lets the call run, and an ask is not enforced', fix: 'add the OpenMorals hook to .grok/hooks/ with "failClosed": true and --unattended, then check with /hooks in Grok Build' });
  } else {
    add({ host: H, check: 'hook', status: 'note', detail: 'no hook that Grok Build reads runs openmorals' });
  }
  add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  return { present: true, failOpen };
}

/** Antigravity CLI: a hooks file in the project or for this user. openmorals has no adapter for it yet. */
export function antigravityHostSafety(dir: string, home: string, add: Add): boolean {
  const H = 'antigravity';
  const files = [join(dir, '.agents', 'hooks.json'), join(home, '.gemini', 'config', 'hooks.json')].filter((f) => existsSync(f));
  if (files.length === 0) return false;
  const cap = hostCapability('antigravity');
  const mentions = files.filter((f) => /openmorals/.test(readText(f) ?? ''));
  add(mentions.length > 0
    ? { host: H, check: 'support', status: 'warn', detail: `${mentions.join(', ')} runs openmorals, but openmorals has no Antigravity adapter yet: its answers are in another host's shape, and Antigravity may read them as allow` }
    : { host: H, check: 'support', status: 'note', detail: `Antigravity hooks are set up (${files.join(', ')}); openmorals does not guard Antigravity yet` });
  add({ host: H, check: 'on failure', status: 'warn', detail: cap.failDetail, fix: 'until there is an adapter, guard Antigravity work with openmorals check, scan and ci' });
  return true;
}

/**
 * Five more hosts openmorals has no adapter for (0.60.0): Copilot CLI, Factory Droid, Mistral Vibe, Kimi Code CLI and
 * Qwen Code. For each, doctor reads the hook files the host's own docs name (read 7 Dec 2026) and reports what they
 * show: "hook registered" when an entry runs openmorals, never that the hook ran in the host. Where the docs give a
 * switch that makes a failed hook block (Droid and Qwen Code `"onFailure": "block"`, Vibe `strict = true`) doctor checks
 * it and `doctor --fix` sets it; Copilot CLI and Kimi document no such switch, so they get a report line only.
 * None of this was run in the host.
 */

/** An OpenMorals hook entry as a host's hook file shows it. `closed`: the host's own fail-closed switch is set on it. */
interface FoundHook {
  file: string;
  event: string;
  closed: boolean;
  unattended: boolean;
}

/**
 * How a host writes a hook entry in JSON: the fields that hold a command, the one whose `args` belong to it, its
 * fail-closed switch, and whether a hook may sit straight in the event's list (`flat`) as well as in a matcher group.
 */
interface JsonShape {
  fields: readonly string[];
  exec: string | null;
  flat: boolean;
  closed: (h: Json) => boolean;
}

/** The command lines of a hook entry: each command field, with the arguments joined on where the host has an exec form. */
function hookLines(h: Json, shape: Pick<JsonShape, 'fields' | 'exec'>): string[] {
  const args = Array.isArray(h['args']) ? h['args'].filter((a): a is string => typeof a === 'string') : [];
  const out: string[] = [];
  for (const f of shape.fields) {
    const v = h[f];
    if (typeof v === 'string') out.push(f === shape.exec ? [v, ...args].join(' ') : v);
  }
  return out;
}

/** The OpenMorals hooks in an event map (`{ Event: [...] }`): each list item is a matcher group that holds `hooks`, or, where the host has that form, a hook. */
function hooksInMap(file: string, map: unknown, shape: JsonShape): FoundHook[] {
  const out: FoundHook[] = [];
  if (!isObj(map)) return out;
  for (const [event, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isObj(entry)) continue;
      for (const h of Array.isArray(entry['hooks']) ? entry['hooks'] : shape.flat ? [entry] : []) {
        if (!isObj(h)) continue;
        const ours = hookLines(h, shape).filter((c) => OURS.test(c));
        if (ours.length > 0) out.push({ file, event, closed: shape.closed(h), unattended: ours.every((c) => /\s--unattended\b/.test(c)) });
      }
    }
  }
  return out;
}

/** A host's hook files that doctor could not read, or read without finding the hook their text names: the `hook` line then says it does not know. */
type Unknown = string[];

function readHookJson(host: HostId, name: string, file: string, add: Add, unknown: Unknown): unknown {
  const r = readJson(file);
  if (r === null) return undefined;
  if (!r.ok) {
    add({ host, check: 'hook file', status: 'warn', detail: r.unreadable === true ? `${file} ${r.error}; doctor cannot check it` : `${file} is not valid JSON (${r.error}); ${name} may ignore it` });
    unknown.push(file);
    return undefined;
  }
  return r.value;
}

/** Every string in a parsed JSON value, joined with spaces (a command's `args` follow it). */
function jsonStrings(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(jsonStrings).join(' ');
  if (isObj(value)) return Object.values(value).map(jsonStrings).join(' ');
  return '';
}

/** A file whose text names the OpenMorals hook where the reader found none: it is in a shape doctor does not read. */
function shapeNotRead(host: HostId, file: string, found: number, text: string, add: Add, unknown: Unknown): void {
  if (found > 0 || !OURS.test(text)) return;
  add({ host, check: 'hook file', status: 'warn', detail: `${file} names an openmorals hook in a shape doctor does not read, so doctor cannot say whether it runs` });
  unknown.push(file);
}

/** The JSON files in a hook folder; a folder that is there but cannot be listed is named. */
function jsonFilesIn(host: HostId, folder: string, add: Add, unknown: Unknown): string[] {
  try {
    return readdirSync(folder).filter((f) => f.endsWith('.json')).sort().map((f) => join(folder, f));
  } catch (e) {
    const code = isObj(e) && typeof e['code'] === 'string' ? e['code'] : 'error';
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      add({ host, check: 'hook file', status: 'warn', detail: `${folder} cannot be listed (${code}); doctor cannot check the hook files in it` });
      unknown.push(folder);
    }
    return [];
  }
}

function uniq(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

function setUp(inProject: boolean, forUser: boolean): string {
  return inProject && forUser ? 'in this project and for this user' : inProject ? 'in this project' : 'for this user';
}

const NO_ADAPTER_FIX = 'until there is an adapter, guard this work with openmorals check, scan and ci';

/** The `hook` line: what the hook files show. "hook registered" is a reading of the file, not of the host. */
function hookLine(host: HostId, name: string, ours: readonly FoundHook[], where: string, unknown: readonly string[], add: Add): void {
  if (ours.length === 0 && unknown.length > 0) {
    add({ host, check: 'hook', status: 'warn', detail: `not known: ${name} is set up ${where}, and doctor could not read the hooks in ${uniq(unknown).join(', ')} (see the hook file line), so it cannot say whether a hook of ${name} runs openmorals`, fix: 'make that file readable in the shape the host documents, then run openmorals doctor again' });
    return;
  }
  if (ours.length === 0) {
    add({ host, check: 'hook', status: 'note', detail: `none registered: ${name} is set up ${where}, and no hook file doctor reads for it runs openmorals. openmorals does not guard ${name} yet` });
    return;
  }
  add({ host, check: 'hook', status: 'warn', detail: `hook registered: ${uniq(ours.map((h) => h.file)).join(', ')} runs openmorals on ${uniq(ours.map((h) => h.event)).join(', ')}. That is what the file shows, not a run in ${name}: openmorals has no ${name} adapter and has not seen ${name}'s hook input, so it cannot say its answers are read as meant`, fix: NO_ADAPTER_FIX });
}

/** The `<event> blocks on failure` lines of a host with a fail-closed switch; true when a hook of ours lacks it. */
function switchLines(host: HostId, name: string, ours: readonly FoundHook[], events: readonly string[], flag: string, fixable: (file: string) => boolean, add: Add): boolean {
  let failOpen = false;
  for (const event of events) {
    const hs = ours.filter((h) => h.event === event);
    if (hs.length === 0) continue;
    const open = uniq(hs.filter((h) => !h.closed).map((h) => h.file));
    if (open.length === 0) {
      add({ host, check: `${event} blocks on failure`, status: 'ok', detail: `${flag} on the OpenMorals hook in ${uniq(hs.map((h) => h.file)).join(', ')}` });
      continue;
    }
    failOpen = true;
    add({ host, check: `${event} blocks on failure`, status: 'problem', detail: `the OpenMorals hook in ${open.join(', ')} has no ${flag}: if it crashes, times out or prints something ${name} cannot read, ${name} goes on as if the hook had allowed it`, fix: open.every(fixable) ? `run openmorals doctor --fix, or add ${flag} to that hook` : `add ${flag} to that hook (doctor --fix changes only this project's files)` });
  }
  return failOpen;
}

/** The `ask` line. Where the host does not enforce an ask but reads a deny in the shape openmorals' hook prints, `--unattended` turns the ask into a deny. */
function askLine(host: HostId, pre: readonly FoundHook[], denyIsRead: boolean, add: Add): void {
  const cap = hostCapability(host);
  if (cap.ask !== 'no') {
    add({ host, check: 'ask', status: 'note', detail: cap.askDetail });
  } else if (!denyIsRead) {
    add({ host, check: 'ask', status: 'warn', detail: cap.askDetail });
  } else if (pre.length > 0 && pre.every((h) => h.unattended)) {
    add({ host, check: 'ask', status: 'ok', detail: `${cap.askDetail} The hook runs with --unattended, so openmorals denies what it would ask about` });
  } else {
    add({ host, check: 'ask', status: 'warn', detail: `${cap.askDetail} So what openmorals would ask about runs`, fix: 'add --unattended to the hook command, so openmorals denies what it would ask about' });
  }
}

export interface MoreHost {
  id: HostId;
  name: string;
  /** A hook of ours is registered for this host and the host runs a call when that hook fails. */
  failOpen: boolean;
}

const COPILOT_SHAPE: JsonShape = { fields: ['bash', 'powershell', 'command', 'exec'], exec: 'exec', flat: true, closed: () => false };

/**
 * Copilot CLI: hook files in `.github/hooks/`, an inline `hooks` block in `.github/copilot/settings*.json`, the same
 * two for the user under `~/.copilot` (or `COPILOT_HOME`), and this project's Claude Code settings. Its docs give no
 * switch for a failed hook: a crash denies the call, a timeout lets it run. So this reports and `--fix` changes nothing.
 */
function copilotHostSafety(dir: string, home: string, env: NodeJS.ProcessEnv, claudeProjectHook: boolean, add: Add): MoreHost | null {
  const H = 'copilot-cli';
  const cap = hostCapability(H);
  const same = realOrSelf(dir) === realOrSelf(home);
  const copilotHome = env['COPILOT_HOME'] !== undefined && env['COPILOT_HOME'] !== '' ? env['COPILOT_HOME'] : join(home, '.copilot');
  const inProject = existsSync(join(dir, '.github', 'hooks')) || existsSync(join(dir, '.github', 'copilot'));
  const forUser = !same && existsSync(copilotHome);
  if (!inProject && !forUser) return null;
  const repoSettings = join(dir, '.github', 'copilot', 'settings.json');
  const unknown: Unknown = [];
  const files = [
    ...jsonFilesIn(H, join(dir, '.github', 'hooks'), add, unknown),
    repoSettings,
    join(dir, '.github', 'copilot', 'settings.local.json'),
    ...(forUser ? [...jsonFilesIn(H, join(copilotHome, 'hooks'), add, unknown), join(copilotHome, 'settings.json')] : []),
  ];
  const ours: FoundHook[] = [];
  const off: string[] = [];
  for (const f of files) {
    const v = readHookJson(H, cap.name, f, add, unknown);
    if (v === undefined) continue;
    const found = isObj(v) ? hooksInMap(f, v['hooks'], COPILOT_SHAPE) : [];
    shapeNotRead(H, f, found.length, jsonStrings(v), add, unknown);
    if (!isObj(v)) continue;
    ours.push(...found);
    // In a hooks file the switch skips that file's hooks; in the repository's settings.json it skips every hook but policy hooks.
    if (v['disableAllHooks'] === true && (found.length > 0 || f === repoSettings)) off.push(f);
  }
  const viaClaude = ours.length === 0 && claudeProjectHook;
  if (viaClaude) {
    add({ host: H, check: 'hook', status: 'warn', detail: `hook registered: Copilot CLI also reads this project's .claude/settings.json, which runs the OpenMorals hook for Claude Code. That is what the file shows, not a run in Copilot CLI: openmorals has no Copilot CLI adapter and has not seen its hook input, so it cannot say its answers are read as meant`, fix: NO_ADAPTER_FIX });
  } else {
    hookLine(H, cap.name, ours, setUp(inProject, forUser), unknown, add);
  }
  const registered = ours.length > 0 || viaClaude;
  if (registered && off.length > 0) {
    add({ host: H, check: 'hooks switched off', status: 'warn', detail: `disableAllHooks is true in ${off.join(', ')}: Copilot CLI skips ${off.includes(repoSettings) ? 'every hook but policy hooks in this repository' : 'the hooks in that file'}`, fix: 'remove disableAllHooks if you meant the hook to run' });
  }
  if (registered) {
    add({ host: H, check: 'on failure', status: 'warn', detail: cap.failDetail, fix: 'doctor cannot change this: Copilot CLI has no setting that makes a timed-out hook block. Keep the hook fast' });
    add({ host: H, check: 'ask', status: 'note', detail: cap.askDetail });
  } else {
    add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  }
  return { id: H, name: cap.name, failOpen: registered };
}

const ON_FAILURE_SHAPE: JsonShape = { fields: ['command'], exec: null, flat: false, closed: (h) => h['onFailure'] === 'block' };
const FACTORY_FAIL_EVENTS = ['PreToolUse', 'UserPromptSubmit'] as const;

/** Droid's `hooks.json` in a settings folder, or the legacy `hooks/hooks.json` it reads while that file is absent. */
function factoryHooksJson(folder: string): string {
  const main = join(folder, 'hooks.json');
  return existsSync(main) ? main : join(folder, 'hooks', 'hooks.json');
}

/** The OpenMorals hooks Droid reads from one settings folder, and the files there that set `hooksDisabled: true`. */
function factoryFolder(folder: string, add: Add, unknown: Unknown): { ours: FoundHook[]; off: string[] } {
  const H = 'factory-droid';
  const name = hostCapability(H).name;
  const ours: FoundHook[] = [];
  const off: string[] = [];
  const inSettings = (file: string): FoundHook[] => {
    const v = readHookJson(H, name, file, add, unknown);
    if (v === undefined) return [];
    const found = isObj(v) && isObj(v['hooks']) ? hooksInMap(file, v['hooks'], ON_FAILURE_SHAPE) : [];
    shapeNotRead(H, file, found.length, jsonStrings(v), add, unknown);
    if (isObj(v) && isObj(v['hooks']) && v['hooks']['hooksDisabled'] === true) off.push(file);
    return found;
  };
  ours.push(...inSettings(join(folder, 'settings.local.json')));
  const hooksFile = factoryHooksJson(folder);
  const hooksJson = readHookJson(H, name, hooksFile, add, unknown);
  if (hooksJson !== undefined) {
    const found = isObj(hooksJson) ? hooksInMap(hooksFile, hooksJson, ON_FAILURE_SHAPE) : [];
    shapeNotRead(H, hooksFile, found.length, jsonStrings(hooksJson), add, unknown);
    if (isObj(hooksJson) && hooksJson['hooksDisabled'] === true) off.push(hooksFile);
    ours.push(...found);
  }
  // An event that hooks.json defines replaces the same event in that folder's settings.json.
  const replaced = isObj(hooksJson) ? Object.keys(hooksJson).filter((k) => Array.isArray(hooksJson[k])) : [];
  const settingsFile = join(folder, 'settings.json');
  for (const h of inSettings(settingsFile)) {
    if (!replaced.includes(h.event)) ours.push(h);
    else add({ host: H, check: 'hook', status: 'warn', detail: `${settingsFile} registers the OpenMorals hook on ${h.event}, but ${hooksFile} defines that event too, and Droid then leaves the settings.json entries out`, fix: `move the hook to ${hooksFile}` });
  }
  return { ours, off };
}

/** Factory Droid: `.factory/` in the project or `~/.factory/`. `"onFailure": "block"` makes a failed hook block. */
function factoryHostSafety(dir: string, home: string, add: Add): MoreHost | null {
  const H = 'factory-droid';
  const cap = hostCapability(H);
  const same = realOrSelf(dir) === realOrSelf(home);
  const inProject = existsSync(join(dir, '.factory'));
  const forUser = !same && existsSync(join(home, '.factory'));
  if (!inProject && !forUser) return null;
  const unknown: Unknown = [];
  const project = factoryFolder(join(dir, '.factory'), add, unknown);
  const user = forUser ? factoryFolder(join(home, '.factory'), add, unknown) : { ours: [], off: [] };
  const ours = [...project.ours, ...user.ours];
  hookLine(H, cap.name, ours, setUp(inProject, forUser), unknown, add);
  const off = [...project.off, ...user.off];
  let failOpen = false;
  if (ours.length > 0) {
    if (off.length > 0) {
      add({ host: H, check: 'hooks switched off', status: 'warn', detail: `hooksDisabled is true in ${off.join(', ')}: Droid's docs say the highest level that sets it decides (a --settings file, then folder, project and user settings), so the hooks in these files may not run`, fix: 'remove hooksDisabled if you meant the hook to run' });
    }
    failOpen = switchLines(H, cap.name, ours, FACTORY_FAIL_EVENTS, '"onFailure": "block"', (f) => !same && f.startsWith(join(dir, '.factory')), add);
    askLine(H, ours.filter((h) => h.event === 'PreToolUse'), true, add);
  }
  add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  return { id: H, name: cap.name, failOpen };
}

/** Qwen Code takes `command` with `args` (exec form), so the arguments are read as part of the command line. */
const QWEN_SHAPE: JsonShape = { fields: ['command'], exec: 'command', flat: false, closed: (h) => h['onFailure'] === 'block' };
const QWEN_FAIL_EVENTS = ['PreToolUse', 'UserPromptSubmit'] as const;

/** Qwen Code: `.qwen/settings.json` in the project or `~/.qwen/settings.json`. `"onFailure": "block"` makes a failed hook block. */
function qwenHostSafety(dir: string, home: string, add: Add): MoreHost | null {
  const H = 'qwen-code';
  const cap = hostCapability(H);
  const same = realOrSelf(dir) === realOrSelf(home);
  const inProject = existsSync(join(dir, '.qwen'));
  const forUser = !same && existsSync(join(home, '.qwen'));
  if (!inProject && !forUser) return null;
  const projectFile = join(dir, '.qwen', 'settings.json');
  const ours: FoundHook[] = [];
  const off: string[] = [];
  const unknown: Unknown = [];
  for (const f of [projectFile, ...(forUser ? [join(home, '.qwen', 'settings.json')] : [])]) {
    const v = readHookJson(H, cap.name, f, add, unknown);
    if (v === undefined) continue;
    const found = isObj(v) ? hooksInMap(f, v['hooks'], QWEN_SHAPE) : [];
    shapeNotRead(H, f, found.length, jsonStrings(v), add, unknown);
    if (!isObj(v)) continue;
    if (v['disableAllHooks'] === true) off.push(f);
    ours.push(...found);
  }
  hookLine(H, cap.name, ours, setUp(inProject, forUser), unknown, add);
  let failOpen = false;
  if (ours.length > 0) {
    if (off.length > 0) {
      add({ host: H, check: 'hooks switched off', status: 'warn', detail: `disableAllHooks is true in ${off.join(', ')}: Qwen Code's docs say that switches every hook off`, fix: 'remove disableAllHooks if you meant the hook to run' });
    }
    failOpen = switchLines(H, cap.name, ours, QWEN_FAIL_EVENTS, '"onFailure": "block"', (f) => !same && f === projectFile, add);
    askLine(H, ours.filter((h) => h.event === 'PreToolUse'), false, add);
  }
  add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  return { id: H, name: cap.name, failOpen };
}

/** One `[[hooks]]` table of a TOML file: its own keys with the line each is on. A value is a string, a boolean, or null when it is neither. */
export interface TomlHookTable {
  /** The line of the `[[hooks]]` header, counted from 0. */
  line: number;
  keys: Record<string, { value: string | boolean | null; line: number }>;
}

/** A TOML value that sits on one line: `true`, `false`, a basic string or a literal string; null for anything else. */
function tomlValue(raw: string): string | boolean | null {
  const v = raw.trim();
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^'[^']*'$/.test(v)) return v.slice(1, -1);
  if (/^"(?:[^"\\]|\\.)*"$/.test(v)) {
    try {
      const s: unknown = JSON.parse(v);
      return typeof s === 'string' ? s : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The `[[hooks]]` tables of a TOML file, read line by line: enough for the hook entries Vibe and Kimi document, which
 * put one key on a line. `unsure` says why the file cannot be read this way (a multi-line string, a value that runs
 * over several lines, or `hooks` written as an inline array); doctor then says so and checks nothing in it.
 */
export function tomlHookTables(toml: string): { tables: TomlHookTable[]; unsure: string | null } {
  const tables: TomlHookTable[] = [];
  if (/"""|'''/.test(toml)) return { tables, unsure: 'it holds a multi-line string' };
  let current: TomlHookTable | null = null;
  let top = true;
  const lines = withoutTomlComments(toml).split('\n');
  for (let n = 0; n < lines.length; n++) {
    const line = (lines[n] ?? '').trim();
    const header = /^(\[\[?)\s*(.*?)\s*(\]\]?)$/.exec(line);
    if (header !== null) {
      top = false;
      const name = (header[2] ?? '').split(/\s*\.\s*/).map((p) => /^"[^"]*"$|^'[^']*'$/.test(p) ? p.slice(1, -1) : p).join('.');
      // Only `[[hooks]]` starts a hook; any other header (a sub-table of a hook included) ends the hook's own keys.
      current = header[1] === '[[' && header[3] === ']]' && name === 'hooks' ? { line: n, keys: {} } : null;
      if (current !== null) tables.push(current);
      continue;
    }
    const kv = /^("|'|)([A-Za-z0-9_-]+)\1\s*=\s*(.*)$/.exec(line);
    if (kv === null) continue;
    const key = kv[2] ?? '';
    if (top && key === 'hooks') return { tables: [], unsure: 'it writes hooks as an inline array' };
    const bare = (kv[3] ?? '').replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '');
    if (count(bare, '[') !== count(bare, ']') || count(bare, '{') !== count(bare, '}')) return { tables: [], unsure: 'a value in it runs over several lines' };
    if (current !== null && !(key in current.keys)) current.keys[key] = { value: tomlValue(kv[3] ?? ''), line: n };
  }
  return { tables, unsure: null };
}

function count(text: string, c: string): number {
  return text.split(c).length - 1;
}

/** The `[[hooks]]` tables of a host's TOML file; `found` counts the OpenMorals hooks among them, so a file naming one that was not read is named. */
function readHookToml(host: HostId, file: string, add: Add, unknown: Unknown, found: (tables: readonly TomlHookTable[]) => number): TomlHookTable[] {
  const text = readText(file);
  if (text === null) {
    if (existsSync(file)) {
      add({ host, check: 'hook file', status: 'warn', detail: `${file} cannot be read; doctor cannot check it` });
      unknown.push(file);
    }
    return [];
  }
  const r = tomlHookTables(text);
  if (r.unsure !== null) {
    add({ host, check: 'hook file', status: 'warn', detail: `doctor cannot read the hooks in ${file} (${r.unsure}), so it says nothing about them` });
    unknown.push(file);
    return r.tables;
  }
  shapeNotRead(host, file, found(r.tables), withoutTomlComments(text), add, unknown);
  return r.tables;
}

function tomlString(t: TomlHookTable, key: string): string | null {
  const v = t.keys[key]?.value;
  return typeof v === 'string' ? v : null;
}

const VIBE_FAIL_TYPES = ['pre_tool', 'pre_agent'] as const;

function vibeHooks(file: string, tables: readonly TomlHookTable[]): FoundHook[] {
  const out: FoundHook[] = [];
  for (const t of tables) {
    const command = tomlString(t, 'command');
    if (command === null || !OURS.test(command)) continue;
    out.push({ file, event: tomlString(t, 'type') ?? 'a hook with no type', closed: t.keys['strict']?.value === true, unattended: /\s--unattended\b/.test(command) });
  }
  return out;
}

/** Mistral Vibe: `.vibe/hooks.toml` in the project or `~/.vibe/hooks.toml`. `strict = true` makes a failed hook deny. */
function vibeHostSafety(dir: string, home: string, add: Add): MoreHost | null {
  const H = 'mistral-vibe';
  const cap = hostCapability(H);
  const same = realOrSelf(dir) === realOrSelf(home);
  const inProject = existsSync(join(dir, '.vibe'));
  const forUser = !same && existsSync(join(home, '.vibe'));
  if (!inProject && !forUser) return null;
  const projectFile = join(dir, '.vibe', 'hooks.toml');
  const unknown: Unknown = [];
  const projectTables = readHookToml(H, projectFile, add, unknown, (ts) => vibeHooks(projectFile, ts).length);
  const userFile = join(home, '.vibe', 'hooks.toml');
  // The project's entry wins over a user entry of the same name.
  const names = new Set(projectTables.map((t) => tomlString(t, 'name')).filter((n): n is string => n !== null));
  const userTables = forUser ? readHookToml(H, userFile, add, unknown, (ts) => vibeHooks(userFile, ts).length).filter((t) => !names.has(tomlString(t, 'name') ?? '\u0000')) : [];
  const ours = [...vibeHooks(projectFile, projectTables), ...vibeHooks(userFile, userTables)];
  hookLine(H, cap.name, ours, setUp(inProject, forUser), unknown, add);
  let failOpen = false;
  if (ours.length > 0) {
    failOpen = switchLines(H, cap.name, ours, VIBE_FAIL_TYPES, 'strict = true', (f) => !same && f === projectFile, add);
    askLine(H, ours.filter((h) => h.event === 'pre_tool'), false, add);
  }
  add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  return { id: H, name: cap.name, failOpen };
}

/** Kimi Code CLI: hooks live only in the user's `~/.kimi-code/config.toml`, and its docs give no switch for a failed hook. */
function kimiHostSafety(home: string, add: Add): MoreHost | null {
  const H = 'kimi-code';
  const cap = hostCapability(H);
  const file = join(home, '.kimi-code', 'config.toml');
  if (!existsSync(file)) return null;
  const ours: FoundHook[] = [];
  const unknown: Unknown = [];
  const commands = (ts: readonly TomlHookTable[]): string[] => ts.map((t) => tomlString(t, 'command')).filter((c): c is string => c !== null && OURS.test(c));
  for (const t of readHookToml(H, file, add, unknown, (ts) => commands(ts).length)) {
    const command = tomlString(t, 'command');
    if (command !== null && OURS.test(command)) ours.push({ file, event: tomlString(t, 'event') ?? 'a hook with no event', closed: false, unattended: /\s--unattended\b/.test(command) });
  }
  hookLine(H, cap.name, ours, 'for this user', unknown, add);
  if (ours.length > 0) {
    add({ host: H, check: 'on failure', status: 'warn', detail: cap.failDetail, fix: 'doctor cannot change this. Kimi\'s docs say not to use a hook as the only barrier: keep its permission approvals on' });
    askLine(H, ours.filter((h) => h.event === 'PreToolUse'), true, add);
  } else {
    add({ host: H, check: 'on failure', status: 'note', detail: cap.failDetail });
  }
  return { id: H, name: cap.name, failOpen: ours.length > 0 };
}

/** The five hosts above, in a fixed order; only the ones set up here are returned. */
export function moreHostSafety(dir: string, home: string, env: NodeJS.ProcessEnv, claudeProjectHook: boolean, add: Add): MoreHost[] {
  return [
    copilotHostSafety(dir, home, env, claudeProjectHook, add),
    factoryHostSafety(dir, home, add),
    vibeHostSafety(dir, home, add),
    kimiHostSafety(home, add),
    qwenHostSafety(dir, home, add),
  ].filter((h): h is MoreHost => h !== null);
}

/**
 * Sets `strict = true` on the OpenMorals `pre_tool` and `pre_agent` hooks of a Vibe hooks.toml, changing only the lines
 * it must: a `strict = false` line becomes `strict = true`, and a hook with no `strict` gets the line after its
 * `command`. Null when nothing needs changing; `why` when the file cannot be edited safely.
 */
export function strictOnOurs(text: string): { changed: string[]; out: string } | { why: string } | null {
  const r = tomlHookTables(text);
  // A file doctor cannot read is named only when it may hold a hook of ours.
  if (r.unsure !== null) return OURS.test(text) ? { why: `doctor cannot read its hooks (${r.unsure})` } : null;
  const lines = text.split('\n');
  const changed: string[] = [];
  const inserts: { after: number; line: string }[] = [];
  for (const t of r.tables) {
    const command = tomlString(t, 'command');
    const type = tomlString(t, 'type');
    if (command === null || type === null || !OURS.test(command) || !(VIBE_FAIL_TYPES as readonly string[]).includes(type)) continue;
    const strict = t.keys['strict'];
    if (strict !== undefined && strict.value === true) continue;
    if (strict !== undefined) {
      const raw = lines[strict.line] ?? '';
      const next = raw.replace(/^(\s*(?:"strict"|'strict'|strict)\s*=\s*)false/, '$1true');
      if (strict.value !== false || next === raw) return { why: 'a strict value in it is not true or false' };
      lines[strict.line] = next;
    } else {
      const at = t.keys['command']?.line ?? t.line;
      const raw = lines[at] ?? '';
      inserts.push({ after: at, line: `${/^\s*/.exec(raw)?.[0] ?? ''}strict = true${raw.endsWith('\r') ? '\r' : ''}` });
    }
    changed.push(`${type}: ${safe(command)}`);
  }
  if (changed.length === 0) return null;
  for (const i of inserts.sort((a, b) => b.after - a.after)) lines.splice(i.after + 1, 0, i.line);
  return { changed, out: lines.join('\n') };
}

export interface FixChange {
  file: string;
  backup: string;
  changed: string[];
  /** What the host does after the edit, where its docs say so. */
  note?: string;
}

export interface FixSkip {
  file: string;
  why: string;
}

export interface FixDeps {
  read: (f: string) => string | null;
  /** Writes the whole file at once (doctor writes a temporary file next to it, then renames it). */
  write: (f: string, text: string) => void;
  copy: (from: string, to: string) => void;
}

function realOrSelf(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

function under(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

/** Sets a switch on the hooks of an event map that `ours` gives a command line for; returns what it changed. */
function setInMap(map: unknown, events: readonly string[], ours: (h: Json) => string | null, set: (h: Json) => boolean): string[] {
  const changed: string[] = [];
  if (!isObj(map)) return changed;
  for (const event of events) {
    const list = map[event];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isObj(entry) || !Array.isArray(entry['hooks'])) continue;
      for (const h of entry['hooks']) {
        if (!isObj(h)) continue;
        const command = ours(h);
        if (command !== null && set(h)) changed.push(`${event}: ${safe(command)}`);
      }
    }
  }
  return changed;
}

/** The text with every JSON string taken out, so a check for long numbers does not look inside strings. */
function outsideStrings(text: string): string {
  return text.replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

/** JSON.stringify in the file's own layout: its indent, line endings, byte-order mark and final newline. */
function inLayout(original: string, value: unknown): string {
  const bom = original.startsWith('\uFEFF') ? '\uFEFF' : '';
  const crlf = original.includes('\r\n');
  const body = original.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  // A file on one line stays on one line; otherwise its first indent is kept.
  const indent = body.includes('\n') ? /\n([ \t]+)\S/.exec(body)?.[1] ?? '  ' : undefined;
  let out = JSON.stringify(value, null, indent);
  if (/\n$/.test(original)) out += '\n';
  if (crlf) out = out.replace(/\n/g, '\r\n');
  return bom + out;
}

/** What an edit of one file's text gives: the new text and what changed, null when nothing needs changing, or why it cannot be done. */
type FixEdit = (text: string) => { changed: string[]; out: string } | { why: string } | null;

/** An edit of a JSON file: `apply` changes the parsed value in place and names what it changed; the file keeps its layout. */
function jsonEdit(apply: (value: unknown) => string[]): FixEdit {
  return (text) => {
    let value: unknown;
    try {
      value = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
      return { why: 'it is not valid JSON' };
    }
    const changed = apply(value);
    if (changed.length === 0) return null;
    if (/\d{16,}/.test(outsideStrings(text))) return { why: 'it holds a number too long to write back exactly' };
    return { changed, out: inLayout(text, value) };
  };
}

function hooksOf(value: unknown): unknown {
  return isObj(value) ? value['hooks'] : undefined;
}

function commandOf(match: RegExp): (h: Json) => string | null {
  return (h) => (typeof h['command'] === 'string' && match.test(h['command']) ? h['command'] : null);
}

function onFailureBlock(h: Json): boolean {
  if (h['onFailure'] === 'block') return false;
  h['onFailure'] = 'block';
  return true;
}

/** What the switch now does on a host openmorals has no adapter for, said where --fix sets it. */
function noAdapterNote(name: string): string {
  return `${name} will now refuse the call (or the prompt) when this hook cannot start, times out, exits with an error or prints something ${name} cannot use. openmorals has no ${name} adapter and was not run in ${name}, so keep openmorals on the PATH ${name} uses; the backup above undoes this`;
}

/** The user folders of the hosts whose project files doctor --fix changes: when the project is the home folder, these are user files. */
const USER_HOST_FOLDERS = ['.grok', '.factory', '.vibe', '.qwen'] as const;

/**
 * `openmorals doctor --fix`: sets each host's own fail-closed switch on the OpenMorals hooks in this project's files
 * (Claude Code `onFailure: "block"` on PreToolUse, UserPromptSubmit and PreSkillShellCommand; Grok Build
 * `failClosed: true`, Factory Droid and Qwen Code `onFailure: "block"` on PreToolUse and UserPromptSubmit; Mistral Vibe
 * `strict = true` on `pre_tool` and `pre_agent`). It adds no hook: `openmorals init` adds a missing one. Copilot CLI and
 * Kimi Code CLI document no such switch, so nothing of theirs is changed.
 * Never touches another hook, a user file, managed settings or a file reached through a link. Each changed file is first
 * copied to `<file>.openmorals-backup-<time>`; a file it leaves alone is named in `skipped` with the reason.
 */
export function fixFailClosed(dir: string, now: Date, deps: FixDeps, guard: { home: string; userSettings: string }): { changes: FixChange[]; skipped: FixSkip[] } {
  const changes: FixChange[] = [];
  const skipped: FixSkip[] = [];
  const realDir = realOrSelf(dir);
  const userSettings = realOrSelf(guard.userSettings);
  const userFolders = USER_HOST_FOLDERS.map((f) => realOrSelf(join(guard.home, f)));
  const claudeOurs = /\b(openmorals(\.js)?|cli\.(c|m)?js)["']?(?:\s+--[\w-]+(?:=\S+)?)*\s+hook\s+claude-code\b/;
  const factory = join(dir, '.factory');
  const factoryNote = noAdapterNote(hostCapability('factory-droid').name);
  const targets: { file: string; edit: FixEdit; note?: string }[] = [
    ...[join(dir, '.claude', 'settings.json'), join(dir, '.claude', 'settings.local.json')].map((file) => ({ file, edit: jsonEdit((v) => setInMap(hooksOf(v), FAIL_CLOSED_EVENTS, commandOf(claudeOurs), onFailureBlock)) })),
    ...grokHookFiles(dir).map((file) => ({ file, edit: jsonEdit((v) => setInMap(hooksOf(v), GROK_FAIL_EVENTS, commandOf(OURS), (h) => (h['failClosed'] === true ? false : ((h['failClosed'] = true), true)))) })),
    ...[join(factory, 'settings.local.json'), join(factory, 'settings.json')].map((file) => ({ file, edit: jsonEdit((v) => setInMap(hooksOf(v), FACTORY_FAIL_EVENTS, commandOf(OURS), onFailureBlock)), note: factoryNote })),
    // Droid's hooks.json holds the event map itself, with no `hooks` key around it.
    { file: factoryHooksJson(factory), edit: jsonEdit((v) => setInMap(v, FACTORY_FAIL_EVENTS, commandOf(OURS), onFailureBlock)), note: factoryNote },
    { file: join(dir, '.vibe', 'hooks.toml'), edit: strictOnOurs, note: noAdapterNote(hostCapability('mistral-vibe').name) },
    { file: join(dir, '.qwen', 'settings.json'), edit: jsonEdit((v) => setInMap(hooksOf(v), QWEN_FAIL_EVENTS, (h) => hookLines(h, QWEN_SHAPE).find((c) => OURS.test(c)) ?? null, onFailureBlock)), note: `${noAdapterNote(hostCapability('qwen-code').name)}. Qwen Code's docs say an edit to a project's hooks makes it ask you to approve them again` },
  ];
  for (const t of targets) {
    if (!existsSync(t.file)) continue;
    const real = realOrSelf(t.file);
    if (lstatSync(t.file).isSymbolicLink() || !under(real, realDir)) {
      skipped.push({ file: t.file, why: 'it is reached through a link, and doctor --fix changes only files in this project' });
      continue;
    }
    if (real === userSettings || userFolders.some((u) => under(real, u))) {
      skipped.push({ file: t.file, why: 'it is your user settings (this folder is your home folder), which doctor --fix never changes' });
      continue;
    }
    let text: string | null;
    try {
      text = deps.read(t.file);
    } catch (e) {
      skipped.push({ file: t.file, why: `it could not be read (${isObj(e) && typeof e['code'] === 'string' ? e['code'] : 'error'})` });
      continue;
    }
    if (text === null) continue;
    const edited = t.edit(text);
    if (edited === null) continue;
    if ('why' in edited) {
      skipped.push({ file: t.file, why: edited.why });
      continue;
    }
    const backup = `${t.file}.openmorals-backup-${now.toISOString().replace(/[:.]/g, '-')}`;
    try {
      deps.copy(t.file, backup);
      deps.write(t.file, edited.out);
    } catch (e) {
      skipped.push({ file: t.file, why: `it could not be written (${isObj(e) && typeof e['code'] === 'string' ? e['code'] : 'error'})` });
      continue;
    }
    changes.push({ file: t.file, backup, changed: edited.changed, ...(t.note === undefined ? {} : { note: t.note }) });
  }
  return { changes, skipped };
}

/**
 * Each host's switch that makes a failed OpenMorals hook block, as doctor reads it above: the events doctor checks it
 * on, the switch as the docs write it, and whether one hook entry (a JSON hook, or a TOML table's keys) has it. Exported
 * for `openmorals loads --machine`, which judges the user's own hook files by the same rule.
 */
export const FAIL_SWITCHES: Readonly<Record<'grok-build' | 'factory-droid' | 'qwen-code' | 'mistral-vibe', { events: readonly string[]; flag: string; closed: (h: Readonly<Record<string, unknown>>) => boolean }>> = {
  'grok-build': { events: GROK_FAIL_EVENTS, flag: '"failClosed": true', closed: (h) => h['failClosed'] === true },
  'factory-droid': { events: FACTORY_FAIL_EVENTS, flag: '"onFailure": "block"', closed: (h) => ON_FAILURE_SHAPE.closed(h as Json) },
  'qwen-code': { events: QWEN_FAIL_EVENTS, flag: '"onFailure": "block"', closed: (h) => QWEN_SHAPE.closed(h as Json) },
  'mistral-vibe': { events: VIBE_FAIL_TYPES, flag: 'strict = true', closed: (h) => h['strict'] === true },
};
