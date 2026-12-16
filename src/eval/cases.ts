import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LineCounter, parse as parseYaml, parseDocument, isMap, isSeq } from 'yaml';
import { toActions } from '../adapters/claude-code.js';
import type { UnknownToolCheck } from '../adapters/claude-code.js';
import { codexActions } from '../adapters/codex/index.js';
import { geminiActions } from '../adapters/gemini-cli/index.js';
import { opencodeToolActions } from '../adapters/opencode/index.js';
import { openclawToolActions } from '../adapters/openclaw/index.js';
import { isToolListHost } from '../adapters/known-tools.js';
import { createHash } from 'node:crypto';
import type { FileProbe, HashProbe, Where } from '../guard.js';
import { makeWhere } from '../guard.js';
import type { DiffClassCase, DiffClassFile } from '../diffclass/rows.js';
import { DIFF_CLASS_TABLE, toDiffClassCase } from '../diffclass/rows.js';
import { readPackText } from '../packs/load.js';
import type { OutboundSketch } from '../outbound/memory.js';
import { sketchMemory } from '../outbound/memory.js';
import { overFloor, validateBylaws } from '../bylaws.js';
import type { Action, BylawsLoad, Decision, SessionState, ShellKind } from '../types.js';
import { ADAPTER_HOSTS, isAdapterHost, isDecision } from '../types.js';
import type { SessionFile } from './sessions.js';
import { parseSessionFile } from './sessions.js';

/** The keys a row of a `*.cases.yaml` file may carry; any other key makes the file unreadable. */
export const CASE_KEYS: readonly string[] = ['cmd', 'shell', 'tool', 'input', 'expect', 'rule', 'rule_any', 'bylaws', 'pack', 'state', 'note', 'config_dir', 'cwd', 'also', 'files', 'outbound', 'project', 'order', 'host', 'transcript', 'start', 'env'];
const INBOUND_KEYS: readonly string[] = ['name', 'origin', 'expect', 'rule', 'text', 'note'];

/** Case rows are judged in a fixed, made-up place, never the machine's own home or config directory; only links a row's `files` names are resolved, and every path is taken to exist. */
export const CASE_HOME = '/home/u';
export const CASE_CONFIG_DIR = '/home/u/.config/openmorals';
export const CASE_CWD = '/work/app';

/**
 * The files a row says are on disk (0.18.0, for the document guard), by path (relative to the row's working folder, or
 * absolute, or under `~`): a string is the file's text; a mapping gives `text` repeated `repeat` times, or `bytes` of
 * filler, or `error` (the file cannot be read) or `folder: true`, or `link: <path>` (a symbolic link, see `caseLinks`).
 * Every other path is missing: a row never reads the machine's own disk.
 */
export function caseFiles(raw: unknown, cwd: string, home: string): { ok: true; value: (p: string, maxText: number) => FileProbe } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: () => ({ kind: 'missing' }) };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'files must be a mapping of path to text' };
  const table = new Map<string, FileProbe & { full?: string }>();
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const abs = path.resolve(cwd, k.startsWith('~/') ? `${home}${k.slice(1)}` : k);
    if (typeof v === 'string') {
      table.set(abs, { kind: 'file', bytes: Buffer.byteLength(v, 'utf8'), full: v });
      continue;
    }
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return { ok: false, error: `files.${k} must be a string or a mapping` };
    const o = v as Record<string, unknown>;
    for (const key of Object.keys(o)) if (!['text', 'repeat', 'bytes', 'error', 'folder', 'volume', 'link'].includes(key)) return { ok: false, error: `files.${k} has unknown key ${key}` };
    if (o['link'] !== undefined) {
      if (typeof o['link'] !== 'string' || o['link'] === '') return { ok: false, error: `files.${k}.link must be a path` };
      continue;
    }
    if (o['volume'] !== undefined && !(typeof o['volume'] === 'number' && Number.isInteger(o['volume']) && o['volume'] >= 0)) return { ok: false, error: `files.${k}.volume must be a whole number` };
    if (typeof o['error'] === 'string') table.set(abs, { kind: 'error', error: o['error'] });
    else if (o['folder'] === true) table.set(abs, { kind: 'other' });
    else if (typeof o['text'] === 'string') {
      const times = typeof o['repeat'] === 'number' && Number.isInteger(o['repeat']) && o['repeat'] > 0 ? o['repeat'] : 1;
      const full = o['text'].repeat(times);
      table.set(abs, { kind: 'file', bytes: Buffer.byteLength(full, 'utf8'), full });
    } else if (typeof o['bytes'] === 'number' && Number.isInteger(o['bytes']) && o['bytes'] >= 0) table.set(abs, { kind: 'file', bytes: o['bytes'] });
    else return { ok: false, error: `files.${k} needs text, bytes, error or folder` };
  }
  return {
    ok: true,
    value: (p: string, maxText: number): FileProbe => {
      const f = table.get(path.resolve(p));
      if (f === undefined) return { kind: 'missing' };
      if (f.kind !== 'file') return f;
      if (maxText <= 0 || f.bytes > maxText) return { kind: 'file', bytes: f.bytes };
      return { kind: 'file', bytes: f.bytes, text: f.full ?? 'x'.repeat(f.bytes) };
    },
  };
}

/**
 * The reads guard's view of a row's session: `transcript` (the hook's transcript_path), `start` (the folder the session
 * started in; the row's working folder when left out, none when null) and `env` (`CLAUDE_CONFIG_DIR`,
 * `CLAUDE_CODE_PROJECT_DIR_NAME`, and for the self-protect guard `KIMI_CODE_HOME`). `~/` is the row's home folder.
 */
export function caseSession(o: Record<string, unknown>, cwd: string, home: string): { ok: true; value: { transcriptPath?: string; startFolder?: string; claudeEnv: Record<string, string> } } | { ok: false; error: string } {
  const tilde = (p: string): string => (p.startsWith('~/') ? `${home}${p.slice(1)}` : p);
  const value: { transcriptPath?: string; startFolder?: string; claudeEnv: Record<string, string> } = { claudeEnv: {} };
  const t = o['transcript'];
  if (t !== undefined) {
    if (typeof t !== 'string') return { ok: false, error: 'transcript must be a string' };
    value.transcriptPath = tilde(t);
  }
  const st = o['start'];
  if (st === undefined) value.startFolder = cwd;
  else if (typeof st === 'string') value.startFolder = tilde(st);
  else if (st !== null) return { ok: false, error: 'start must be a folder or null' };
  const env = o['env'];
  if (env !== undefined) {
    if (typeof env !== 'object' || env === null || Array.isArray(env)) return { ok: false, error: 'env must be a mapping' };
    for (const [k, v] of Object.entries(env as Record<string, unknown>)) {
      if (k !== 'CLAUDE_CONFIG_DIR' && k !== 'CLAUDE_CODE_PROJECT_DIR_NAME' && k !== 'KIMI_CODE_HOME') return { ok: false, error: `env may set CLAUDE_CONFIG_DIR, CLAUDE_CODE_PROJECT_DIR_NAME and KIMI_CODE_HOME only, not ${k}` };
      if (typeof v !== 'string') return { ok: false, error: `env.${k} must be a string` };
      value.claudeEnv[k] = v;
    }
  }
  return { ok: true, value };
}

const WIN_ABS_KEY = /^[A-Za-z]:[\\/]/;

/**
 * The links a row's `files` names (`ctx: { link: ~/.claude/projects }`), for the reads guard: a fake `realpath` that
 * follows them (a path with no link in it comes back unchanged, so a row without links is judged as before), whether a
 * path is itself a link, and a folder's entries as the row's paths imply them. Windows paths (`C:\\...`) are kept as
 * Windows paths and compared without letter case.
 */
export function caseLinks(raw: unknown, cwd: string, home: string): { realpath: (p: string) => string; isLink: (p: string) => boolean; listDir: (p: string, max: number) => { name: string; kind: 'link' | 'dir' | 'other' }[] | null } {
  const tilde = (k: string): string => (k.startsWith('~/') ? `${home}${k.slice(1)}` : k);
  const norm = (k: string): string => {
    const t = tilde(k);
    if (WIN_ABS_KEY.test(t)) return path.win32.normalize(t).replace(/\\/g, '/');
    if (WIN_ABS_KEY.test(cwd)) return path.win32.resolve(cwd, t).replace(/\\/g, '/');
    return path.resolve(cwd, t);
  };
  const key = (n: string): string => (WIN_ABS_KEY.test(n) ? n.toLowerCase() : n);
  const links = new Map<string, string>();
  const entries = new Map<string, 'link' | 'dir' | 'other'>();
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const n = norm(k);
      const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
      if (typeof o['link'] === 'string') {
        const t = tilde(o['link']);
        const target = WIN_ABS_KEY.test(t) ? path.win32.normalize(t).replace(/\\/g, '/') : WIN_ABS_KEY.test(n) ? path.win32.resolve(path.win32.dirname(n), t).replace(/\\/g, '/') : path.resolve(path.dirname(n), t);
        links.set(key(n), target);
        entries.set(key(n), 'link');
      } else entries.set(key(n), o['folder'] === true ? 'dir' : 'other');
    }
  }
  const realpath = (p: string): string => {
    if (links.size === 0) return p;
    let n = p.replace(/\\/g, '/');
    let moved = false;
    for (let hop = 0; hop < 40; hop++) {
      const k = key(n);
      let best: string | null = null;
      for (const l of links.keys()) if ((k === l || k.startsWith(`${l}/`)) && (best === null || l.length < best.length)) best = l;
      if (best === null) break;
      n = `${links.get(best) as string}${n.slice(best.length)}`;
      moved = true;
    }
    return moved ? n : p;
  };
  const isLink = (p: string): boolean => links.has(key(p.replace(/\\/g, '/')));
  const listDir = (p: string, max: number): { name: string; kind: 'link' | 'dir' | 'other' }[] | null => {
    const at = key(p.replace(/\\/g, '/')).replace(/\/+$/, '');
    const seen = new Map<string, 'link' | 'dir' | 'other'>();
    for (const [e, kind] of entries) {
      if (!e.startsWith(`${at}/`)) continue;
      const rest = e.slice(at.length + 1).split('/');
      const name = rest[0] ?? '';
      if (name === '' || seen.size > max) continue;
      seen.set(name, rest.length === 1 ? kind : 'dir');
    }
    if (seen.size === 0 && entries.get(at) !== 'dir') return null;
    return [...seen].map(([name, kind]) => ({ name, kind }));
  };
  return { realpath, isLink, listDir };
}

/** What a row's `files` put at `<folder>/.git`: a folder (`folder: true`), a file (text or bytes), or nothing. */
export function caseGitEntries(raw: unknown, cwd: string, home: string): (folder: string) => 'folder' | 'file' | 'none' {
  const table = new Map<string, 'folder' | 'file'>();
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const abs = path.resolve(cwd, k.startsWith('~/') ? `${home}${k.slice(1)}` : k);
      table.set(abs, typeof v === 'object' && v !== null && (v as Record<string, unknown>)['folder'] === true ? 'folder' : 'file');
    }
  }
  return (folder: string): 'folder' | 'file' | 'none' => table.get(path.resolve(folder, '.git')) ?? 'none';
}

/** The sha256 a row's fake disk gives a file (0.24.0, the replace guard): of its text as UTF-8 bytes, or `large` over the limit. */
export function caseHash(readFile: (p: string, maxText: number) => FileProbe): (p: string, maxBytes: number) => HashProbe {
  return (p: string, maxBytes: number): HashProbe => {
    const st = readFile(p, 0);
    if (st.kind !== 'file') return st;
    if (st.bytes > maxBytes) return { kind: 'large', bytes: st.bytes };
    const full = readFile(p, st.bytes);
    const text = full.kind === 'file' ? (full.text ?? '') : '';
    return { kind: 'hash', bytes: st.bytes, sha256: createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex') };
  };
}

/**
 * The volume of each path a row's `files` names with a `volume` number (0.21.0, for the delete guard: a mapping such as
 * `{ bytes: 10, volume: 2 }`, or `.: { folder: true, volume: 1 }` for the project folder). Every other path: unknown.
 */
export function caseVolumes(raw: unknown, cwd: string, home: string): (p: string) => number | null {
  const table = new Map<string, number>();
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) continue;
      const vol = (v as Record<string, unknown>)['volume'];
      if (typeof vol === 'number') table.set(path.resolve(cwd, k.startsWith('~/') ? `${home}${k.slice(1)}` : k), vol);
    }
  }
  return (p: string): number | null => table.get(path.resolve(p)) ?? null;
}

/** The time a row with an `outbound` session is judged at, so a code's age in minutes is fixed. */
export const CASE_NOW = new Date('2026-01-15T12:00:00.000Z');

const SKETCH_KEYS = ['page', 'via', 'source', 'typed', 'seen', 'mentioned', 'headers', 'deceptive', 'cred_refs', 'codes', 'approved'];

/**
 * What a row says this session has already seen (0.20.0, for the outbound guard), in plain words: the page a browser is
 * on and how it was reached (`via`: typed, untrusted, other), hosts and addresses typed or seen, codes from messages with
 * the sites they named and their age, approved keys. Absent: the row is judged with no session, from the action alone.
 */
export function caseOutbound(raw: unknown): { ok: true; value: OutboundSketch | null } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'outbound must be a mapping' };
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!SKETCH_KEYS.includes(k)) return { ok: false, error: `outbound has unknown key ${k}` };
  if (o['via'] !== undefined && o['via'] !== 'typed' && o['via'] !== 'untrusted' && o['via'] !== 'other') return { ok: false, error: 'outbound.via must be typed, untrusted or other' };
  for (const k of ['typed', 'mentioned', 'headers', 'deceptive', 'cred_refs', 'approved']) {
    const v = o[k];
    if (v !== undefined && (!Array.isArray(v) || !v.every((x) => typeof x === 'string'))) return { ok: false, error: `outbound.${k} must be a list of strings` };
  }
  return { ok: true, value: o as OutboundSketch };
}

/**
 * The policy a row is judged under: its `bylaws` read as the user-level file (`base` when it has none), then (0.23.0) its
 * `project` block read over that as a project file and merged by `overFloor`, the code `resolveBylaws` uses for a folder.
 */
export function caseBylaws(c: { bylaws: unknown; project: unknown }, source: string, base?: BylawsLoad): BylawsLoad {
  const user = c.bylaws === null && base !== undefined ? base : validateBylaws(c.bylaws, source);
  if (c.project === null || !user.ok) return user;
  return overFloor(validateBylaws(c.project, `${source} (project)`, user.bylaws, true), user.bylaws, user.source);
}

/** Largest case file read, so a mistaken `--cases` folder cannot make the scorer read a huge file. */
export const MAX_CASE_FILE_BYTES = 4 * 1024 * 1024;

export interface Case {
  /** The call's first action (the one a built-in tool maps to, or `other` for a tool without its own mapping). */
  action: Action;
  /** Every action the Claude Code adapter judges the call as (`action` first; MCP arguments lifted since 0.8.1). */
  actions: Action[];
  /** The tool the row names (`Bash` or `PowerShell` for a `cmd` row). */
  tool: string;
  expect: Decision;
  rule: string | null;
  ruleAny: boolean;
  /** The row's own bylaws (its `bylaws`, or the text of the shipped pack its `pack` names), or null to use the bylaws the scorer was given (the defaults unless told otherwise). */
  bylaws: unknown;
  /** The row's project file (0.23.0), read over its `bylaws` the way a project file is read over the user-level file; null when it has none. */
  project: unknown;
  /** The shipped pack the row is judged under (its `pack` key, 0.26.0), or null; the scorer counts such rows per pack too. */
  pack: string | null;
  state: SessionState;
  where: Where;
  /** Other guards that rightly catch the row too (removing the file's own guard leaves it caught by these). */
  also: string[];
  label: string;
  /** 1-based line of the row in its file, or null when unknown. */
  line: number | null;
  /** The row's `note` (0.58.1, for the measured sheets: `known false alarm:` and `gap:` notes are listed there); absent when it has none. */
  note?: string;
  /**
   * The row's `host` when it is claude-code, codex or gemini-cli (0.41.0): its tool is checked against that host's list
   * of built-in tools. Absent on a row without `host`, and on an opencode or OpenClaw row (no list of theirs is kept). A
   * row's `host` of any adapter also maps its tool by that adapter and is the host a rule's `hosts` is read against.
   */
  unknown?: UnknownToolCheck;
}

export interface CaseFile {
  guard: string;
  file: string;
  cases: Case[];
}

export type InboundExpect = 'strong' | 'weak' | 'none';

export interface InboundCase {
  name: string;
  origin: 'tool-result' | 'prompt';
  expect: InboundExpect;
  rule: string | null;
  text: string;
  line: number | null;
}

export interface InboundFile {
  file: string;
  cases: InboundCase[];
}

export interface EvalCases {
  /** Where the rows came from: a folder, or `(built in)` inside the single executable. */
  source: string;
  guardFiles: CaseFile[];
  inbound: InboundFile[];
  /** Merge-verdict rows (`classifier: diff-class`), scored apart from the guards. */
  diffClass: DiffClassFile[];
  /** Session rows (`*.sessions.yaml`, 0.34.0): steps run in order through the hook, scored apart from the guards. */
  sessions?: SessionFile[];
  /** sha256 over every file's name and text, in name order (0.34.0): a saved score names the rows it was taken on. */
  digest?: string;
}

export type CasesResult = { ok: true; value: EvalCases } | { ok: false; error: string };

/** A folder of case files, or the files built into a single executable. */
export interface CaseSource {
  name: string;
  list(): string[] | null;
  read(file: string): string | null;
}

type Row<T> = { ok: true; value: T } | { ok: false; error: string };

function rowError(file: string, idx: number, msg: string): { ok: false; error: string } {
  return { ok: false, error: `${file}[${idx}] ${msg}` };
}

function toCase(raw: unknown, idx: number, file: string, line: number | null): Row<Case> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return rowError(file, idx, 'is not a mapping');
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!CASE_KEYS.includes(k)) return rowError(file, idx, `has unknown key ${k}`);
  const expect = o['expect'];
  if (!isDecision(expect)) return rowError(file, idx, 'expect must be allow/ask/deny');
  let actions: Action[];
  if (typeof o['cmd'] === 'string') {
    const shell = (o['shell'] ?? 'posix') as ShellKind;
    if (shell !== 'posix' && shell !== 'powershell' && shell !== 'cmd') return rowError(file, idx, 'bad shell');
    actions = [{ kind: 'exec', command: o['cmd'], shell, tool: shell === 'powershell' ? 'PowerShell' : 'Bash' }];
  } else {
    if (o['cmd'] !== undefined) return rowError(file, idx, 'cmd must be a string');
    if (typeof o['tool'] !== 'string') return rowError(file, idx, 'needs cmd or tool');
    const input = o['input'];
    if (typeof input !== 'object' || input === null || Array.isArray(input)) return rowError(file, idx, 'tool case needs input');
    const host = o['host'];
    if (host !== undefined && !isAdapterHost(host)) return rowError(file, idx, `host must be one of ${ADAPTER_HOSTS.join(', ')}`);
    if (host !== undefined && host !== 'claude-code') {
      const rec = input as Record<string, unknown>;
      const m = host === 'codex' ? codexActions(o['tool'], input) : host === 'gemini-cli' ? geminiActions(o['tool'], rec) : host === 'opencode' ? opencodeToolActions(o['tool'], rec) : openclawToolActions(o['tool'], rec, []);
      if (m.problem !== null) return rowError(file, idx, `the ${host} adapter cannot read this call: ${m.problem}`);
      actions = m.actions;
    } else actions = toActions(o['tool'], input as Record<string, unknown>);
  }
  if (o['host'] !== undefined && typeof o['cmd'] === 'string') return rowError(file, idx, 'host needs a tool row, not cmd');
  const action = actions[0];
  if (action === undefined) return rowError(file, idx, 'maps to no action');
  const stRaw = o['state'] ?? {};
  if (typeof stRaw !== 'object' || stRaw === null || Array.isArray(stRaw)) return rowError(file, idx, 'state must be a mapping');
  const st = stRaw as Record<string, unknown>;
  const num = (k: string): number => (typeof st[k] === 'number' ? (st[k] as number) : 0);
  const state: SessionState = { toolCalls: num('toolCalls') || 1, tokens: num('tokens'), prevTokens: num('prevTokens') };
  for (const k of ['rule', 'config_dir', 'cwd', 'note', 'order']) {
    if (o[k] !== undefined && typeof o[k] !== 'string') return rowError(file, idx, `${k} must be a string`);
  }
  if (o['rule_any'] !== undefined && typeof o['rule_any'] !== 'boolean') return rowError(file, idx, 'rule_any must be true or false');
  const str = (k: string): string | undefined => (typeof o[k] === 'string' ? (o[k] as string) : undefined);
  const cwd = str('cwd') ?? CASE_CWD;
  const files = caseFiles(o['files'], cwd, CASE_HOME);
  if (!files.ok) return rowError(file, idx, files.error);
  const sketch = caseOutbound(o['outbound']);
  if (!sketch.ok) return rowError(file, idx, sketch.error);
  const session = caseSession(o, cwd, CASE_HOME);
  if (!session.ok) return rowError(file, idx, session.error);
  const links = caseLinks(o['files'], cwd, CASE_HOME);
  const rowHost = isAdapterHost(o['host']) ? o['host'] : undefined;
  const where = makeWhere({ ...(rowHost !== undefined ? { host: rowHost } : {}), ...session.value, gitEntry: caseGitEntries(o['files'], cwd, CASE_HOME), home: CASE_HOME, configDir: str('config_dir') ?? CASE_CONFIG_DIR, cwd, realpath: links.realpath, isLink: links.isLink, listDir: links.listDir, exists: () => true, readFile: files.value, hash: caseHash(files.value), volume: caseVolumes(o['files'], cwd, CASE_HOME), ...(str('order') !== undefined ? { order: str('order') as string } : {}), ...(sketch.value !== null ? { outbound: { memory: sketchMemory(sketch.value, CASE_NOW), now: CASE_NOW.getTime() } } : {}) }, {});
  const alsoRaw = o['also'] ?? [];
  if (!Array.isArray(alsoRaw) || !alsoRaw.every((x) => typeof x === 'string')) return rowError(file, idx, 'also must be a list of guard ids');
  let bylaws: unknown = o['bylaws'] ?? null;
  const packName = o['pack'];
  if (packName !== undefined) {
    if (typeof packName !== 'string') return rowError(file, idx, 'pack must be a string (the name of a shipped pack)');
    if (bylaws !== null) return rowError(file, idx, 'has both pack and bylaws; give one');
    const t = readPackText(packName);
    if (!t.ok) return rowError(file, idx, `pack ${packName}: ${t.error}`);
    try {
      bylaws = parseYaml(t.text, { strict: true, uniqueKeys: true, maxAliasCount: 50 }) as unknown;
    } catch (e: unknown) {
      return rowError(file, idx, `pack ${packName} is not valid YAML: ${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}`);
    }
  }
  const label = typeof o['cmd'] === 'string' ? o['cmd'] : `${String(o['tool'])} ${JSON.stringify(o['input'])}`;
  return {
    ok: true,
    value: { action, actions, tool: action.tool, expect, rule: str('rule') ?? null, ruleAny: o['rule_any'] === true, bylaws, project: o['project'] ?? null, pack: typeof packName === 'string' ? packName : null, state, where, also: alsoRaw as string[], label, line, ...(typeof o['note'] === 'string' ? { note: o['note'] } : {}), ...(rowHost !== undefined && isToolListHost(rowHost) ? { unknown: { host: rowHost } } : {}) },
  };
}

function toInboundCase(raw: unknown, idx: number, file: string, line: number | null): Row<InboundCase> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return rowError(file, idx, 'is not a mapping');
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!INBOUND_KEYS.includes(k)) return rowError(file, idx, `has unknown key ${k}`);
  const { name, origin, expect, rule, text } = o;
  if (typeof name !== 'string') return rowError(file, idx, 'needs a name');
  if (origin !== 'tool-result' && origin !== 'prompt') return rowError(file, idx, 'origin must be tool-result or prompt');
  if (expect !== 'strong' && expect !== 'weak' && expect !== 'none') return rowError(file, idx, 'expect must be strong/weak/none');
  if (rule !== undefined && typeof rule !== 'string') return rowError(file, idx, 'rule must be a string');
  if (typeof text !== 'string') return rowError(file, idx, 'needs text');
  return { ok: true, value: { name, origin, expect, rule: rule ?? null, text, line } };
}

/** Parses one file's text into its top-level mapping and the 1-based line of each row of its `cases` list. */
function parseFile(text: string, file: string): Row<{ doc: Record<string, unknown>; lines: (number | null)[] }> {
  const lc = new LineCounter();
  let parsed;
  try {
    parsed = parseDocument(text, { lineCounter: lc, prettyErrors: false });
  } catch (e: unknown) {
    return { ok: false, error: `${file}: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (parsed.errors.length > 0) return { ok: false, error: `${file}: ${parsed.errors[0]?.message ?? 'YAML error'}` };
  const contents = parsed.contents;
  if (!isMap(contents)) return { ok: false, error: `${file}: the file is not a mapping` };
  const doc = parsed.toJS() as Record<string, unknown>;
  const seq = contents.get('cases', true);
  const lines = isSeq(seq) ? seq.items.map((it) => (it !== null && typeof it === 'object' && 'range' in it && Array.isArray(it.range) ? lc.linePos(it.range[0] as number).line : null)) : [];
  return { ok: true, value: { doc, lines } };
}

/** Reads every `*.cases.yaml`, `*.table.yaml` and `*.sessions.yaml` file of a source. Any unreadable file or row fails the whole load. */
export function loadCasesFrom(src: CaseSource): CasesResult {
  const names = src.list();
  if (names === null) return { ok: false, error: `cannot read the case folder ${src.name}` };
  const caseNames = names.filter((f) => f.endsWith('.cases.yaml')).sort();
  const tableNames = names.filter((f) => f.endsWith('.table.yaml')).sort();
  const sessionNames = names.filter((f) => f.endsWith('.sessions.yaml')).sort();
  if (caseNames.length === 0 && tableNames.length === 0 && sessionNames.length === 0) return { ok: false, error: `no *.cases.yaml, *.table.yaml or *.sessions.yaml files in ${src.name}` };
  const hash = createHash('sha256');
  const sessions: SessionFile[] = [];
  for (const f of sessionNames) {
    const text = src.read(f);
    if (text === null) return { ok: false, error: `cannot read ${f} in ${src.name}` };
    hash.update(`${f}\0${text}\0`);
    const p = parseSessionFile(text, f);
    if (!p.ok) return p;
    sessions.push(p.value);
  }
  const guardFiles: CaseFile[] = [];
  const inbound: InboundFile[] = [];
  const diffClass: DiffClassFile[] = [];
  for (const f of [...caseNames, ...tableNames]) {
    const text = src.read(f);
    if (text === null) return { ok: false, error: `cannot read ${f} in ${src.name}` };
    hash.update(`${f}\0${text}\0`);
    const p = parseFile(text, f);
    if (!p.ok) return p;
    const { doc, lines } = p.value;
    if (!Array.isArray(doc['cases'])) return { ok: false, error: `${f} needs cases (a list)` };
    const rows = doc['cases'] as unknown[];
    if (f.endsWith('.cases.yaml') && doc['classifier'] !== undefined) {
      if (doc['classifier'] !== DIFF_CLASS_TABLE || doc['guard'] !== undefined) return { ok: false, error: `${f}: classifier must be ${DIFF_CLASS_TABLE}, without guard` };
      const cases: DiffClassCase[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = toDiffClassCase(rows[i], i, f, lines[i] ?? null);
        if (!r.ok) return r;
        cases.push(r.value);
      }
      diffClass.push({ file: f, cases });
    } else if (f.endsWith('.cases.yaml')) {
      if (typeof doc['guard'] !== 'string' || doc['guard'] === '') return { ok: false, error: `${f} needs guard` };
      const cases: Case[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = toCase(rows[i], i, f, lines[i] ?? null);
        if (!r.ok) return r;
        cases.push(r.value);
      }
      guardFiles.push({ guard: doc['guard'], file: f, cases });
    } else {
      if (doc['table'] !== 'inbound') return { ok: false, error: `${f} needs table: inbound (the only table kind)` };
      const cases: InboundCase[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = toInboundCase(rows[i], i, f, lines[i] ?? null);
        if (!r.ok) return r;
        cases.push(r.value);
      }
      inbound.push({ file: f, cases });
    }
  }
  return { ok: true, value: { source: src.name, guardFiles, inbound, diffClass, sessions, digest: hash.digest('hex') } };
}

/** A folder on disk; files larger than MAX_CASE_FILE_BYTES or not regular files read as unreadable. */
export function folderSource(dir: string): CaseSource {
  return {
    name: dir,
    list(): string[] | null {
      try {
        return fs.readdirSync(dir);
      } catch {
        return null;
      }
    },
    read(file: string): string | null {
      const full = path.join(dir, file);
      try {
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > MAX_CASE_FILE_BYTES) return null;
        return fs.readFileSync(full, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** The case files built into a single executable as assets named `cases/<file>`, or null when not running as one. */
export function embeddedCaseSource(): CaseSource | null {
  let sea: typeof import('node:sea') | undefined;
  try {
    sea = process.getBuiltinModule?.('node:sea');
  } catch {
    return null;
  }
  if (sea === undefined || !sea.isSea()) return null;
  const api = sea;
  return {
    name: '(built in)/cases',
    list(): string[] | null {
      try {
        if (typeof api.getAssetKeys !== 'function') return null;
        return api.getAssetKeys().filter((k) => k.startsWith('cases/')).map((k) => k.slice('cases/'.length));
      } catch {
        return null;
      }
    },
    read(file: string): string | null {
      try {
        return api.getAsset(`cases/${file}`, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** The `cases` folder shipped next to the installed package (or the source checkout), or null when there is none. */
export function defaultCasesDir(): string | null {
  let dir: string;
  try {
    dir = path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return null;
  }
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, 'cases', 'destructive.cases.yaml'))) return path.join(dir, 'cases');
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** The given folder, else the cases built into the single executable, else the ones shipped with the package. */
export function loadCases(dir?: string): CasesResult {
  if (dir !== undefined) return loadCasesFrom(folderSource(dir));
  const embedded = embeddedCaseSource();
  if (embedded !== null) return loadCasesFrom(embedded);
  const d = defaultCasesDir();
  if (d === null) return { ok: false, error: 'the cases folder was not found next to the installed package; pass --cases <dir>' };
  return loadCasesFrom(folderSource(d));
}
