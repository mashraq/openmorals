import { join } from 'node:path';
import type { DoctorReport } from './doctor/index.js';
import { HOST_CAPABILITIES } from './hosts/capabilities.js';
import { AGENT_FOLDERS, type AgentFolders, type HookFailure } from './hosts/folders.js';
import { OWN_FOLDERS } from './hosts/own-folders.js';
import { userLevelHooks, visibleText, type LoadsDisk, type LoadsHookFile, type LoadsLimits, type LoadsLink } from './loads.js';

/**
 * `openmorals loads --machine` (Preview): for every agent in the folder table, whether a folder or file of its own is in
 * the home folder (`OWN_FOLDERS`, looked at part by part with lstat, a link shown and never followed), whether its
 * user-level hook files run the OpenMorals hook (read as `loads` reads them), and whether that hook fails closed, from
 * `openmorals doctor`'s checks of the same home folder where doctor has one for that agent. It reads nothing in a project
 * and no memory, never lists a project's name or key, runs nothing and writes nothing. The disk is read through the
 * `LoadsDisk` it is given; doctor's report is passed in (`src/loads-command.ts` runs doctor's checks, never its self-test).
 */

/** What "found" means, printed with the report. */
export const MACHINE_FOUND_MEANS =
  '"Found" means a folder or file that the agent\'s documentation names in your home folder, and that is that agent\'s alone, is there. It does not mean the agent is installed or that you use it: an old install, another program or a person may have made it.';

export type MachinePlaceKind = 'folder' | 'file' | 'link' | 'other';

export interface LoadsMachinePlace {
  /** Shown as `~/...`. */
  path: string;
  kind: MachinePlaceKind;
  /** Where a link points; it is not followed. */
  link: string | null;
}

export interface LoadsMachineAgent {
  id: string;
  name: string;
  /** Whether a live run of the agent has checked its row of the table. */
  live: boolean;
  read: string;
  /**
   * `yes`: one of its own places is there. `no`: none is. `unknown`: none is known to be there and one could not be
   * looked at (a link on the way, not followed, or an error). `not checked`: the table names no place of its own.
   */
  found: 'yes' | 'no' | 'unknown' | 'not checked';
  /** The places looked at, shown as `~/...`. */
  lookedFor: string[];
  foundAt: LoadsMachinePlace[];
  /** Why `found` is `unknown`, else null. */
  foundWhy: string | null;
  /**
   * `yes`: a user-level hook file runs `openmorals hook <host>`. `no`: the files the table names were read and none
   * does. `unknown`: none does, and a file could not be read, is a link, or sits behind a link, or holds hooks `loads`
   * does not count. `not in the table`: the table names no user-level hook file for the agent.
   */
  hook: 'yes' | 'no' | 'unknown' | 'not in the table';
  /** The user-level hook files the table names for the agent, shown as `~/...` (a `*` stands for any name). */
  hookLookedIn: string[];
  /** The hook files at user level that are there, as `loads` reads them: events and counts, never a command. */
  hookFiles: LoadsHookFile[];
  /** Folders on the way to a hook file that are links, and so were not looked into. */
  hookLinks: LoadsLink[];
  /** Why `hook` is `unknown`, else null. */
  hookWhy: string | null;
  /** `yes` or `no` from doctor's checks; `not checked` when doctor has none for this agent or there is no hook to check. */
  failsClosed: 'yes' | 'no' | 'not checked';
  failsClosedWhy: string;
  /** What the agent's documentation says a failed or timed-out hook does, from the table; null when it does not say. */
  onFailure: HookFailure | null;
}

export interface LoadsMachineReport {
  home: string;
  foundMeans: string;
  agents: LoadsMachineAgent[];
  /** Found, with no OpenMorals hook in their user settings (`hook` is `no` or `not in the table`), in table order. */
  unguarded: string[];
  /** Found, and whether their user settings run the hook is not known (`hook` is `unknown`). */
  notKnown: string[];
  /** Found, the hook registered, and doctor says a failed hook lets the call run. */
  failOpen: string[];
  /** Paths that could not be read, with why. */
  unreadable: string[];
  /** Whether doctor's checks were run for `failsClosed`. */
  doctor: boolean;
}

export interface MachineInput {
  home: string;
  /** Only these agent ids; all when absent or empty. */
  agents?: readonly string[];
  table?: readonly AgentFolders[];
  own?: Readonly<Record<string, readonly string[]>>;
  limits?: Partial<LoadsLimits>;
  /** Doctor's checks of the home folder; null when they were not run, and then every `failsClosed` is `not checked`. */
  doctor: DoctorReport | null;
}

type Look = { kind: 'there'; place: LoadsMachinePlace } | { kind: 'none' } | { kind: 'unknown'; why: string };

const shown = (rel: string): string => `~/${rel}`;

/** One place below the home folder, part by part with lstat: a link on the way is not followed, an error is named. */
function look(disk: LoadsDisk, home: string, rel: string, unreadable: Set<string>): Look {
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const sub = parts.slice(0, i + 1).join('/');
    const at = join(home, ...sub.split('/'));
    const st = disk.stat(at);
    const last = i === parts.length - 1;
    if (!st.ok) {
      if (st.missing) return { kind: 'none' };
      unreadable.add(`${shown(sub)}: ${st.error}`);
      return { kind: 'unknown', why: `${shown(sub)} could not be looked at (${st.error})` };
    }
    if (st.kind === 'link') {
      const target = disk.link(at) ?? '(unreadable link)';
      if (last) return { kind: 'there', place: { path: shown(rel), kind: 'link', link: target } };
      return { kind: 'unknown', why: `${shown(sub)} is a link (not followed -> ${target})` };
    }
    if (last) return { kind: 'there', place: { path: shown(rel), kind: st.kind, link: null } };
    if (st.kind !== 'folder') return { kind: 'none' };
  }
  return { kind: 'none' };
}

/** The doctor checks of one host that say whether a failed hook blocks. */
function failsClosedOf(doctor: DoctorReport | null, id: string, hook: LoadsMachineAgent['hook']): { state: LoadsMachineAgent['failsClosed']; why: string } {
  if (hook !== 'yes') return { state: 'not checked', why: hook === 'unknown' ? 'whether its user settings run the OpenMorals hook is not known' : 'no OpenMorals hook in its user settings to check' };
  if (doctor === null) return { state: 'not checked', why: "doctor's checks were not run" };
  const mine = doctor.checks.filter((c) => c.host === id);
  const blocks = mine.filter((c) => c.check.endsWith(' blocks on failure'));
  if (doctor.failOpenHosts.includes(id)) {
    const p = blocks.find((c) => c.status === 'problem');
    const cap = HOST_CAPABILITIES.find((h) => h.id === id);
    return { state: 'no', why: `doctor: ${p !== undefined ? `${p.check}: ${p.detail}` : cap?.failDetail ?? 'a failed hook lets the call run'}` };
  }
  if (blocks.length > 0 && blocks.every((c) => c.status === 'ok')) return { state: 'yes', why: `doctor: ${blocks.map((c) => c.check).join(', ')}: ok` };
  const cap = HOST_CAPABILITIES.find((h) => h.id === id);
  if (cap?.failOpen === false && mine.some((c) => c.check === 'hook installed' && c.status === 'ok')) return { state: 'yes', why: `doctor: ${cap.failDetail}` };
  return { state: 'not checked', why: mine.length === 0 ? "doctor has no check of this agent's user settings" : "doctor's checks of this agent do not say" };
}

function machineAgent(a: AgentFolders, places: readonly string[], disk: LoadsDisk, home: string, hooks: ReturnType<typeof userLevelHooks>, doctor: DoctorReport | null, unreadable: Set<string>): LoadsMachineAgent {
  const foundAt: LoadsMachinePlace[] = [];
  const unsure: string[] = [];
  for (const p of places) {
    const l = look(disk, home, p, unreadable);
    if (l.kind === 'there') foundAt.push(l.place);
    else if (l.kind === 'unknown') unsure.push(l.why);
  }
  const found: LoadsMachineAgent['found'] = places.length === 0 ? 'not checked' : foundAt.length > 0 ? 'yes' : unsure.length > 0 ? 'unknown' : 'no';
  const h = hooks.agents.get(a.id) ?? { hooks: null, links: [] };
  const files = h.hooks?.files ?? [];
  let hook: LoadsMachineAgent['hook'];
  let hookWhy: string | null = null;
  if (h.hooks === null) hook = 'not in the table';
  else if (files.some((f) => f.openmorals.length > 0)) hook = 'yes';
  else {
    const why = [
      ...files.filter((f) => f.link !== null).map((f) => `${f.path} is a link (not followed -> ${f.link ?? ''})`),
      ...files.filter((f) => f.link === null && f.error !== null).map((f) => `${f.path} could not be read (${f.error ?? ''})`),
      ...h.links.map((l) => `${l.folder} is a link (not followed -> ${l.target})`),
      ...h.hooks.notCounted.map((n) => `${n.path}: ${n.why}`),
    ];
    hook = why.length > 0 ? 'unknown' : 'no';
    hookWhy = why.length > 0 ? why.join('; ') : null;
  }
  const fc = failsClosedOf(doctor, a.id, hook);
  return {
    id: a.id,
    name: a.name,
    live: a.live,
    read: a.read,
    found,
    lookedFor: places.map(shown),
    foundAt,
    foundWhy: found === 'unknown' ? unsure.join('; ') : null,
    hook,
    hookLookedIn: (a.hooks?.files ?? []).filter((f) => f.level === 'user').map((f) => shown(f.path)),
    hookFiles: files,
    hookLinks: h.links,
    hookWhy,
    failsClosed: fc.state,
    failsClosedWhy: fc.why,
    onFailure: h.hooks?.onFailure ?? null,
  };
}

/** The report for the home folder, read through `disk` (Preview). */
export function buildMachineReport(input: MachineInput, disk: LoadsDisk): LoadsMachineReport {
  const wanted = input.agents ?? [];
  const table = (input.table ?? AGENT_FOLDERS).filter((a) => wanted.length === 0 || wanted.includes(a.id));
  const own = input.own ?? OWN_FOLDERS;
  const hooks = userLevelHooks(input.home, disk, table, input.limits);
  const unreadable = new Set<string>(hooks.unreadable);
  const agents = table.map((a) => machineAgent(a, own[a.id] ?? [], disk, input.home, hooks, input.doctor, unreadable));
  const found = agents.filter((a) => a.found === 'yes');
  return {
    home: input.home,
    foundMeans: MACHINE_FOUND_MEANS,
    agents,
    unguarded: found.filter((a) => a.hook === 'no' || a.hook === 'not in the table').map((a) => a.id),
    notKnown: found.filter((a) => a.hook === 'unknown').map((a) => a.id),
    failOpen: found.filter((a) => a.hook === 'yes' && a.failsClosed === 'no').map((a) => a.id),
    unreadable: [...unreadable].sort(),
    doctor: input.doctor !== null,
  };
}

function placeText(p: LoadsMachinePlace): string {
  return `${p.path} (${p.kind === 'link' ? `link, not followed -> ${p.link ?? ''}` : p.kind})`;
}

function hookText(a: LoadsMachineAgent): string {
  if (a.hook === 'yes') return `yes, on ${a.hookFiles.filter((f) => f.openmorals.length > 0).map((f) => `${f.openmorals.join(', ')} in ${f.path}`).join('; ')} (a hook whose command starts with openmorals hook; its matcher is not checked here)`;
  if (a.hook === 'not in the table') return `none shown: the table names no user-level hook file for ${a.name}`;
  if (a.hook === 'unknown') return `not known: ${a.hookWhy ?? ''}`;
  const files = a.hookFiles.map((f) => f.path);
  return `no (${files.length > 0 ? `read ${files.join(', ')}` : `looked for ${a.hookLookedIn.join(', ')}`})`;
}

function names(r: LoadsMachineReport, ids: readonly string[]): string {
  return ids.map((id) => r.agents.find((a) => a.id === id)?.name ?? id).join(', ');
}

/** The one line the report ends with: the agents found that run unguarded. */
export function machineLastLine(r: LoadsMachineReport): string {
  const anyFound = r.agents.some((a) => a.found === 'yes');
  if (!anyFound) return r.agents.some((a) => a.found === 'unknown') ? 'Nothing found for certain: no agent in the table has a folder or file of its own in this home folder that could be looked at.' : 'Nothing found: no agent in the table has a folder or file of its own in this home folder.';
  const parts: string[] = [];
  if (r.unguarded.length > 0) parts.push(`Run unguarded (found here, and no OpenMorals hook in their user settings): ${names(r, r.unguarded)}`);
  if (r.notKnown.length > 0) parts.push(`${parts.length === 0 ? 'Not known whether they run unguarded' : 'not known'} (a settings file could not be read or a link was not followed): ${names(r, r.notKnown)}`);
  if (r.failOpen.length > 0) parts.push(`${parts.length === 0 ? 'Hook' : 'hook'} registered but a failed hook lets the call run: ${names(r, r.failOpen)}`);
  if (parts.length === 0) return 'No agent found here runs without the OpenMorals hook in its user settings.';
  return `${parts.join('; ')}.`;
}

export function formatMachineText(r: LoadsMachineReport): string {
  const out: string[] = [];
  out.push("openmorals loads --machine (Preview): the coding agents in the folder table that have a folder or file of their own in this home folder, and whether their user settings run the OpenMorals hook; from each agent's documentation, no row checked in a live run.", `Home: ${r.home}`);
  out.push(r.foundMeans);
  out.push('Only those places and the agents\' user-level hook files are looked at, with lstat; a link is shown and never followed. No project, project name or memory file is read or listed, no agent or other program is run, and nothing is written.');
  out.push(`"Fails closed" is from openmorals doctor's checks of the same home folder, where doctor has one for that agent; otherwise "not checked". A project's own settings can still run the hook there (openmorals doctor in that project shows it), so "unguarded" here means: in every project that does not add it.`, '');
  for (const a of r.agents) {
    if (a.found === 'not checked') {
      out.push(`${a.id} (${a.name}): not checked: the table names no folder or file of its own in the home folder`);
      continue;
    }
    if (a.found === 'no') {
      out.push(`${a.id} (${a.name}): not found (looked for ${a.lookedFor.join(', ')})`);
      continue;
    }
    if (a.found === 'unknown') {
      out.push(`${a.id} (${a.name}): not known: ${a.foundWhy ?? ''}`);
      continue;
    }
    out.push(`${a.id} (${a.name}): found: ${a.foundAt.map(placeText).join(', ')}`);
    out.push(`  OpenMorals hook in user settings: ${hookText(a)}`);
    out.push(`  Fails closed: ${a.failsClosed} (${a.failsClosedWhy})`);
  }
  if (r.unreadable.length > 0) {
    out.push('', 'Could not read (what these hold is missing from this report):');
    for (const u of r.unreadable) out.push(`  ${u}`);
  }
  out.push('', machineLastLine(r));
  return `${out.map(visibleText).join('\n')}\n`;
}
