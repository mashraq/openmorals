import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hostCapability, type HostId } from '../hosts/capabilities.js';
import { isObj, readJson, readText, safe } from './read.js';
import type { DoctorCheck } from './index.js';

/**
 * The host-safety checks of `openmorals doctor` (0.50.0): the settings that switch a host's hooks off or let a call run
 * when the hook fails, on the hosts openmorals guards and on two it does not guard yet (Grok Build, Antigravity). All
 * read-only; `fixFailClosed` is the one writer, run only by `openmorals doctor --fix`.
 */

type Add = (c: DoctorCheck) => void;

/** Where this machine's administrator puts Claude Code's managed settings and Codex's requirements; null where none is documented. */
export interface SystemPaths {
  claudeManagedDir: string | null;
  codexRequirements: string | null;
}

export function defaultSystemPaths(platform: NodeJS.Platform): SystemPaths {
  return {
    claudeManagedDir: platform === 'linux' ? '/etc/claude-code' : platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : platform === 'win32' ? 'C:\\Program Files\\ClaudeCode' : null,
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
      add({ host: 'claude-code', check: 'managed settings', status: 'warn', detail: `${f} is not valid JSON (${r.error}); doctor cannot tell what it switches off` });
      continue;
    }
    out.push({ file: f, value: r.value });
  }
  return out;
}

function flag(files: readonly SettingsFile[], key: string): { file: string; value: unknown } | null {
  for (const f of files) if (isObj(f.value) && key in f.value) return { file: f.file, value: f.value[key] };
  return null;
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
  /** Every PreToolUse hook of ours that covers every tool has `onFailure: "block"`. */
  preBlocks: boolean;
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

export function claudeHostSafety(i: ClaudeSafetyInput, add: Add): void {
  const H = 'claude-code';
  const managedOff = flag(i.managed, 'disableAllHooks');
  const managedOnly = flag(i.managed, 'allowManagedHooksOnly');
  if (managedOff !== null && managedOff.value === true) {
    add({ host: H, check: 'hooks switched off', status: 'problem', detail: `disableAllHooks is true in ${managedOff.file}: Claude Code runs no hook at all, managed ones included`, fix: 'ask whoever manages Claude Code on this machine; doctor cannot change managed settings' });
  } else {
    if (managedOnly !== null && managedOnly.value === true) {
      add(i.oursManaged
        ? { host: H, check: 'managed hooks only', status: 'ok', detail: `allowManagedHooksOnly is true in ${managedOnly.file}, and the OpenMorals hook is one of the managed hooks` }
        : i.oursOther
          ? { host: H, check: 'managed hooks only', status: 'problem', detail: `allowManagedHooksOnly is true in ${managedOnly.file}: Claude Code skips user, project, local and plugin hooks, so the OpenMorals hook does not run`, fix: 'ask whoever manages Claude Code on this machine to add the OpenMorals hook to managed settings (openmorals init writes the entries to copy)' }
          : { host: H, check: 'managed hooks only', status: 'note', detail: `allowManagedHooksOnly is true in ${managedOnly.file}: only managed hooks run here` });
    }
    // Local over project over user: the most specific file that sets disableAllHooks decides for those three.
    const own = flag([i.local, i.project, i.user].filter((f): f is SettingsFile => f !== null), 'disableAllHooks');
    if (own !== null && own.value === true) {
      add(i.oursManaged
        ? { host: H, check: 'hooks switched off', status: 'warn', detail: `disableAllHooks is true in ${own.file}: only managed hooks run, the managed OpenMorals hook among them`, fix: 'remove disableAllHooks if you meant your other hooks to run' }
        : { host: H, check: 'hooks switched off', status: 'problem', detail: `disableAllHooks is true in ${own.file}: Claude Code runs none of these hooks, so the OpenMorals hook does not run`, fix: `remove "disableAllHooks" from ${own.file}, or set it to false in .claude/settings.local.json` });
    }
  }
  const cm = codeModeOn(i);
  if (cm.on) {
    add({ host: H, check: 'Code Mode', status: i.preBlocks ? 'ok' : 'warn', detail: `Code Mode is on (${CODE_MODE_ENV}=1 in ${cm.where.join(', ')}). Claude Code still sends each tool call to the hook under its usual name; ${i.preBlocks ? 'with onFailure: "block" a hook that fails or times out refuses the call' : 'without onFailure: "block" a hook that fails for a reason other than a timeout lets the call go on to the permission checks'}`, ...(i.preBlocks ? {} : { fix: 'run openmorals doctor --fix, or openmorals init again' }) });
  }
}

export function askCheck(host: HostId, add: Add): void {
  const c = hostCapability(host);
  add({ host, check: 'ask', status: c.ask === 'yes' ? 'ok' : c.ask === 'no' ? 'warn' : 'note', detail: c.askDetail });
}

/** True when `allow_managed_hooks_only = true` is at the top of requirements.toml or in its `[hooks]` table; the same key under any other table is not read by Codex. */
export function managedOnlySet(toml: string): boolean {
  let table = '';
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    const header = /^\[\s*([^\]]*?)\s*\]$/.exec(line);
    if (header !== null) {
      table = header[1] ?? '';
      continue;
    }
    if ((table === '' || table === 'hooks') && /^allow_managed_hooks_only\s*=\s*true$/.test(line)) return true;
  }
  return false;
}

/** Codex's requirements.toml: `allow_managed_hooks_only = true` keeps the project's hook from running unless it is a managed one. */
export function codexHostSafety(path: string | null, marker: RegExp, add: Add): void {
  if (path === null) return;
  const text = readText(path);
  if (text === null) return;
  if (!managedOnlySet(text)) return;
  add(marker.test(text)
    ? { host: 'codex', check: 'managed hooks only', status: 'ok', detail: `allow_managed_hooks_only is true in ${path}, and the OpenMorals hook is one of the managed hooks` }
    : { host: 'codex', check: 'managed hooks only', status: 'problem', detail: `allow_managed_hooks_only is true in ${path}: Codex runs only managed hooks, so the project's OpenMorals hook does not run`, fix: 'ask whoever manages Codex on this machine to add the OpenMorals hook to requirements.toml' });
}

/** A hook command that runs openmorals: any adapter's `hook`, or `guard`, with or without flags before the subcommand. */
export const OURS = /\b(openmorals(\.js)?|cli\.(c|m)?js)["']?(?:\s+--?[\w-]+(?:=\S+)?)*\s+(hook|guard)\b/;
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
export function grokHostSafety(dir: string, home: string, claudeHookHere: boolean, add: Add): { present: boolean; failOpen: boolean } {
  const H = 'grok-build';
  const inProject = existsSync(join(dir, '.grok'));
  const forUser = existsSync(join(home, '.grok'));
  if (!inProject && !forUser) return { present: false, failOpen: false };
  const files = [...grokHookFiles(dir), ...grokHookFiles(home)];
  const ours: GrokHook[] = [];
  for (const f of files) {
    const r = readJson(f);
    if (r === null) continue;
    if (!r.ok) {
      add({ host: H, check: 'hook file', status: 'warn', detail: `${f} is not valid JSON (${r.error}); Grok Build may ignore it` });
      continue;
    }
    ours.push(...grokHooksIn(f, r.value));
  }
  const cap = hostCapability('grok-build');
  add({ host: H, check: 'support', status: 'warn', detail: `Grok Build is set up ${inProject ? 'in this project' : 'for this user'}. openmorals has no Grok Build adapter and has not seen Grok Build's hook input, so it cannot say its answers are read as meant` });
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
        : { host: H, check: `${event} blocks on failure`, status: 'problem', detail: `the OpenMorals hook in ${[...new Set(open)].join(', ')} has no "failClosed": true: if it crashes, times out or prints something Grok Build cannot read, Grok Build runs the call`, fix: open.every((f) => f.startsWith(join(dir, '.grok'))) ? 'run openmorals doctor --fix, or add "failClosed": true to that hook' : 'add "failClosed": true to that hook (doctor --fix changes only this project\'s files)' });
    }
    const pre = ours.filter((h) => h.event === 'PreToolUse');
    add(pre.length > 0 && pre.every((h) => h.unattended)
      ? { host: H, check: 'ask', status: 'ok', detail: `${cap.askDetail} The hook runs with --unattended, so openmorals denies what it would ask about` }
      : { host: H, check: 'ask', status: 'warn', detail: `${cap.askDetail} So what openmorals would ask about runs`, fix: 'add --unattended to the hook command, so openmorals denies what it would ask about' });
  } else if (claudeHookHere) {
    add({ host: H, check: 'hook', status: 'warn', detail: 'Grok Build reads this project\'s Claude Code hooks, so the OpenMorals hook may run there too; doctor cannot tell whether Grok Build reads onFailure from a Claude Code file, and an ask is not enforced there', fix: 'check with /hooks in Grok Build that the hook is loaded' });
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

export interface FixChange {
  file: string;
  backup: string;
  changed: string[];
}

function setOnOurs(value: unknown, events: readonly string[], match: RegExp, set: (h: Record<string, unknown>) => boolean): string[] {
  const changed: string[] = [];
  if (!isObj(value) || !isObj(value['hooks'])) return changed;
  for (const event of events) {
    const list = value['hooks'][event];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!isObj(entry) || !Array.isArray(entry['hooks'])) continue;
      for (const h of entry['hooks']) {
        if (isObj(h) && typeof h['command'] === 'string' && match.test(h['command']) && set(h)) changed.push(`${event}: ${safe(h['command'])}`);
      }
    }
  }
  return changed;
}

/**
 * `openmorals doctor --fix`: sets each host's own fail-closed switch on the OpenMorals hooks in this project's files
 * (Claude Code `onFailure: "block"` on PreToolUse and UserPromptSubmit; Grok Build `failClosed: true` on the same two).
 * Never touches another hook, a user file or managed settings. Each changed file is first copied to
 * `<file>.openmorals-backup-<time>`; a file that does not parse is left alone and named in `skipped`.
 */
export function fixFailClosed(dir: string, now: Date, deps: { read: (f: string) => string | null; write: (f: string, text: string) => void; copy: (from: string, to: string) => void }): { changes: FixChange[]; skipped: string[] } {
  const changes: FixChange[] = [];
  const skipped: string[] = [];
  const claudeOurs = /\b(openmorals(\.js)?|cli\.(c|m)?js)["']?\s+hook\s+claude-code\b/;
  const targets: { file: string; set: (h: Record<string, unknown>) => boolean; match: RegExp }[] = [
    ...[join(dir, '.claude', 'settings.json'), join(dir, '.claude', 'settings.local.json')].map((file) => ({ file, match: claudeOurs, set: (h: Record<string, unknown>): boolean => (h['onFailure'] === 'block' ? false : ((h['onFailure'] = 'block'), true)) })),
    ...grokHookFiles(dir).map((file) => ({ file, match: OURS, set: (h: Record<string, unknown>): boolean => (h['failClosed'] === true ? false : ((h['failClosed'] = true), true)) })),
  ];
  for (const t of targets) {
    const text = deps.read(t.file);
    if (text === null) continue;
    let value: unknown;
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      skipped.push(t.file);
      continue;
    }
    const changed = setOnOurs(value, GROK_FAIL_EVENTS, t.match, t.set);
    if (changed.length === 0) continue;
    const backup = `${t.file}.openmorals-backup-${now.toISOString().replace(/[:.]/g, '-')}`;
    deps.copy(t.file, backup);
    deps.write(t.file, JSON.stringify(value, null, 2) + '\n');
    changes.push({ file: t.file, backup, changed });
  }
  return { changes, skipped };
}
