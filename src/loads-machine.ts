import { basename, join } from 'node:path';
import { AGENT_FOLDERS, type AgentFolders, type HookFailure } from './hosts/folders.js';
import { OWN_FOLDERS } from './hosts/own-folders.js';
import { userLevelHooks, visibleText, type LoadsDisk, type LoadsHookFile, type LoadsLimits, type LoadsLink, type UserLevelHooks } from './loads.js';
import { userHookVerdict } from './machine-fails-closed.js';

/**
 * `openmorals loads --machine` (Preview): for every agent in the folder table, whether a folder or file of its own is in
 * the home folder (`OWN_FOLDERS`, looked at part by part with lstat, a link shown and never followed), whether its
 * user-level hook files run the OpenMorals hook (read as `loads` reads them), whether a switch in those files turns it
 * off, and whether it fails closed, judged from those same files by `openmorals doctor`'s rule for that host
 * (`src/machine-fails-closed.ts`). It reads nothing in a project and no memory, never lists a project's name or key,
 * reads no environment and no managed settings, runs nothing and writes nothing. Every read goes through the `LoadsDisk`
 * it is given, with lstat; a link is never followed.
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
   * `yes`: a user-level hook file runs `openmorals hook <host>` and no switch in those files turns it off. `switched
   * off`: one does, and a switch in those files turns every such hook off (Claude Code's `disableAllHooks`, for one).
   * `no`: the files the table names were read and none does. `unknown`: none is known to, and a file could not be read,
   * is a link, sits behind a link, sits in a folder with more entries than were read, or holds hooks `loads` does not
   * count. `not in the table`: the table names no user-level hook file for the agent.
   */
  hook: 'yes' | 'switched off' | 'no' | 'unknown' | 'not in the table';
  /** What switches the hook off, when it is registered. */
  hookOff: string[];
  /** The user-level hook files the table names for the agent, shown as `~/...` (a `*` stands for any name). */
  hookLookedIn: string[];
  /** The hook files at user level that are there, as `loads` reads them: events and counts, never a command. */
  hookFiles: LoadsHookFile[];
  /** Folders on the way to a hook file that are links, and so were not looked into. */
  hookLinks: LoadsLink[];
  /** Why `hook` is `unknown`, else null. */
  hookWhy: string | null;
  /**
   * `yes` or `no` by doctor's rule for this host, from the user-level hook files alone; `not checked` when there is no
   * hook running to check, openmorals has no reading of the host, or a hook folder was cut.
   */
  failsClosed: 'yes' | 'no' | 'not checked';
  failsClosedWhy: string;
  /** What the agent's documentation says a failed or timed-out hook does, from the table; null when it does not say. */
  onFailure: HookFailure | null;
  /** Why it is not known whether it runs unguarded, in short, for the last line; null when it is known. */
  notKnownWhy: string | null;
}

export interface LoadsMachineReport {
  home: string;
  foundMeans: string;
  agents: LoadsMachineAgent[];
  /** Found, with no OpenMorals hook running from their user settings (`hook` is `no`, `switched off` or `not in the table`), in table order. */
  unguarded: string[];
  /** Found or not known to be there, and whether their user settings run the hook is not known. */
  notKnown: string[];
  /** Found, the hook running, and by doctor's rule a failed hook lets the call run. */
  failOpen: string[];
  /** Paths that could not be read, with why. */
  unreadable: string[];
  /** Hook folders with more entries than were read: what the rest holds is missing from this report. */
  cut: string[];
}

export interface MachineInput {
  home: string;
  /** Only these agent ids; all when absent or empty. */
  agents?: readonly string[];
  table?: readonly AgentFolders[];
  own?: Readonly<Record<string, readonly string[]>>;
  limits?: Partial<LoadsLimits>;
}

type Look = { kind: 'there'; place: LoadsMachinePlace } | { kind: 'none' } | { kind: 'unknown'; why: string; short: string };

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
      return { kind: 'unknown', why: `${shown(sub)} could not be looked at (${st.error})`, short: `${shown(sub)} could not be looked at` };
    }
    if (st.kind === 'link') {
      const target = disk.link(at) ?? '(unreadable link)';
      if (last) return { kind: 'there', place: { path: shown(rel), kind: 'link', link: target } };
      return { kind: 'unknown', why: `${shown(sub)} is a link (not followed -> ${target})`, short: `${shown(sub)} is a link, not followed` };
    }
    if (last) return { kind: 'there', place: { path: shown(rel), kind: st.kind, link: null } };
    if (st.kind !== 'folder') return { kind: 'none' };
  }
  return { kind: 'none' };
}

/** A table's reason with the file it is about: "hooks written inline in config.toml" names that file by its place. */
function withPath(why: string, path: string): string {
  const name = basename(path);
  return why.includes(name) ? why.replace(name, path) : `${why} (${path})`;
}

function machineAgent(a: AgentFolders, places: readonly string[], disk: LoadsDisk, home: string, h: UserLevelHooks, unreadable: Set<string>): LoadsMachineAgent {
  const foundAt: LoadsMachinePlace[] = [];
  const unsure: string[] = [];
  const unsureShort: string[] = [];
  for (const p of places) {
    const l = look(disk, home, p, unreadable);
    if (l.kind === 'there') foundAt.push(l.place);
    else if (l.kind === 'unknown') {
      unsure.push(l.why);
      unsureShort.push(l.short);
    }
  }
  const found: LoadsMachineAgent['found'] = places.length === 0 ? 'not checked' : foundAt.length > 0 ? 'yes' : unsure.length > 0 ? 'unknown' : 'no';
  const files = h.hooks?.files ?? [];
  const v = userHookVerdict(a.id, h.texts);
  let hook: LoadsMachineAgent['hook'];
  let hookWhy: string | null = null;
  let short: string[] = [];
  let failsClosed = v.failsClosed;
  let failsClosedWhy = v.why;
  if (h.hooks === null) hook = 'not in the table';
  else if (files.some((f) => f.openmorals.length > 0) && v.running > 0) hook = 'yes';
  else {
    const why = [
      ...files.filter((f) => f.link !== null).map((f) => [`${f.path} is a link (not followed -> ${f.link ?? ''})`, `${f.path} is a link, not followed`]),
      ...files.filter((f) => f.link === null && f.error !== null).map((f) => [`${f.path} could not be read (${f.error ?? ''})`, `${f.path} could not be read`]),
      ...h.links.map((l) => [`${l.folder} is a link (not followed -> ${l.target})`, `${l.folder} is a link, not followed`]),
      ...h.hooks.notCounted.map((n) => [`${n.path}: ${n.why}`, withPath(n.why, n.path)]),
      ...h.cut.map((c) => [`${c} has more entries than were read; the rest were not looked at`, `${c} has more entries than were read`]),
    ] as [string, string][];
    if (why.length > 0) {
      hook = 'unknown';
      hookWhy = why.map((w) => w[0]).join('; ');
      short = why.map((w) => w[1]);
    } else hook = files.some((f) => f.openmorals.length > 0) ? 'switched off' : 'no';
  }
  if (hook === 'yes' && h.cut.length > 0 && failsClosed === 'yes') {
    failsClosed = 'not checked';
    failsClosedWhy = `${h.cut.join(', ')} has more entries than were read, and a hook in the rest may not have the switch`;
  }
  if (hook !== 'yes') {
    failsClosed = 'not checked';
    failsClosedWhy = hook === 'unknown' ? 'whether its user settings run the OpenMorals hook is not known' : hook === 'switched off' ? `its hooks are switched off (${v.off.join('; ')})` : 'no OpenMorals hook in its user settings to check';
  }
  const notKnownWhy = (found === 'unknown' && hook !== 'yes') || (found === 'yes' && hook === 'unknown') ? [...new Set([...(found === 'unknown' ? unsureShort : []), ...short])].join('; ') : null;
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
    hookOff: hook === 'switched off' || hook === 'yes' ? v.off : [],
    hookLookedIn: (a.hooks?.files ?? []).filter((f) => f.level === 'user').map((f) => shown(f.path)),
    hookFiles: files,
    hookLinks: h.links,
    hookWhy,
    failsClosed,
    failsClosedWhy,
    onFailure: h.hooks?.onFailure ?? null,
    notKnownWhy,
  };
}

/** The report for the home folder, read through `disk` (Preview). */
export function buildMachineReport(input: MachineInput, disk: LoadsDisk): LoadsMachineReport {
  const wanted = input.agents ?? [];
  const table = (input.table ?? AGENT_FOLDERS).filter((a) => wanted.length === 0 || wanted.includes(a.id));
  const own = input.own ?? OWN_FOLDERS;
  const hooks = userLevelHooks(input.home, disk, table, input.limits);
  const unreadable = new Set<string>(hooks.unreadable);
  const agents = table.map((a) => machineAgent(a, own[a.id] ?? [], disk, input.home, hooks.agents.get(a.id) ?? { hooks: null, links: [], texts: [], cut: [] }, unreadable));
  const found = agents.filter((a) => a.found === 'yes');
  return {
    home: input.home,
    foundMeans: MACHINE_FOUND_MEANS,
    agents,
    unguarded: found.filter((a) => a.hook === 'no' || a.hook === 'switched off' || a.hook === 'not in the table').map((a) => a.id),
    notKnown: agents.filter((a) => a.notKnownWhy !== null).map((a) => a.id),
    failOpen: found.filter((a) => a.hook === 'yes' && a.failsClosed === 'no').map((a) => a.id),
    unreadable: [...unreadable].sort(),
    cut: hooks.cut,
  };
}

function placeText(p: LoadsMachinePlace): string {
  return `${p.path} (${p.kind === 'link' ? `link, not followed -> ${p.link ?? ''}` : p.kind})`;
}

function hookText(a: LoadsMachineAgent): string {
  if (a.hook === 'yes') return `yes, on ${a.hookFiles.filter((f) => f.openmorals.length > 0).map((f) => `${f.openmorals.join(', ')} in ${f.path}`).join('; ')} (a hook whose command starts with openmorals hook; its matcher is not checked here)${a.hookOff.length > 0 ? `; switched off elsewhere: ${a.hookOff.join('; ')}` : ''}`;
  if (a.hook === 'switched off') return `switched off: ${a.hookOff.join('; ')} (the hook is registered on ${a.hookFiles.filter((f) => f.openmorals.length > 0).map((f) => `${f.openmorals.join(', ')} in ${f.path}`).join('; ')})`;
  if (a.hook === 'not in the table') return `none shown: the table names no user-level hook file for ${a.name}`;
  if (a.hook === 'unknown') return `not known: ${a.hookWhy ?? ''}`;
  const files = a.hookFiles.map((f) => f.path);
  return `no (${files.length > 0 ? `read ${files.join(', ')}` : `looked for ${a.hookLookedIn.join(', ')}`})`;
}

function names(r: LoadsMachineReport, ids: readonly string[], note?: (a: LoadsMachineAgent) => string | null): string {
  return ids.map((id) => {
    const a = r.agents.find((x) => x.id === id);
    const n = a === undefined || note === undefined ? null : note(a);
    return `${a?.name ?? id}${n === null || n === '' ? '' : ` (${n})`}`;
  }).join(', ');
}

/** The one line the report ends with: the agents found that run unguarded. */
export function machineLastLine(r: LoadsMachineReport): string {
  if (!r.agents.some((a) => a.found === 'yes') && r.notKnown.length === 0) {
    return 'Nothing found: no agent in the table has a folder or file of its own in this home folder.';
  }
  const parts: string[] = [];
  const byAgent = (ids: readonly string[], keep: (a: LoadsMachineAgent) => boolean): string[] => ids.filter((id) => r.agents.some((a) => a.id === id && keep(a)));
  const noHook = byAgent(r.unguarded, (a) => a.hook !== 'not in the table');
  const noPlace = byAgent(r.unguarded, (a) => a.hook === 'not in the table');
  if (noHook.length > 0) parts.push(`Run unguarded (found here, and no OpenMorals hook in their user settings): ${names(r, noHook, (a) => (a.hook === 'switched off' ? 'hooks switched off' : null))}`);
  if (noPlace.length > 0) parts.push(`${parts.length === 0 ? 'Run' : 'run'} unguarded, as no OpenMorals hook can be added in user settings for them (the table names no user-level hook file): ${names(r, noPlace)}`);
  if (r.notKnown.length > 0) parts.push(`${parts.length === 0 ? 'Not' : 'not'} known whether they run unguarded: ${names(r, r.notKnown, (a) => a.notKnownWhy)}`);
  if (r.failOpen.length > 0) parts.push(`${parts.length === 0 ? 'Hook' : 'hook'} registered but a failed hook lets the call run: ${names(r, r.failOpen)}`);
  if (parts.length === 0) return 'No agent found here runs without the OpenMorals hook in its user settings.';
  return `${parts.join('; ')}.`;
}

export function formatMachineText(r: LoadsMachineReport): string {
  const out: string[] = [];
  out.push("openmorals loads --machine (Preview): the coding agents in the folder table that have a folder or file of their own in this home folder, and whether their user settings run the OpenMorals hook; from each agent's documentation, no row checked in a live run.", `Home: ${r.home}`);
  out.push(r.foundMeans);
  out.push('Only those places and the agents\' user-level hook files are looked at, with lstat; a link is shown and never followed. No project, project name or memory file is read or listed, no agent or other program is run, and nothing is written.');
  out.push('CLAUDE_CONFIG_DIR, CODEX_HOME and COPILOT_HOME are not followed, and no other environment variable or managed (system-wide) settings file is read: an agent kept elsewhere, or a hook switched off there, is not seen.');
  out.push(`"Fails closed" is judged from the same user-level hook files by openmorals doctor's rule for that agent; "not checked" where openmorals has no reading of it. A project's own settings can still run the hook there or switch it off (openmorals doctor in that project shows it), so "unguarded" here means: in every project that does not add it.`, '');
  for (const a of r.agents) {
    if (a.found === 'not checked') {
      out.push(`${a.id} (${a.name}): not checked: the table names no folder or file of its own in the home folder`);
      continue;
    }
    if (a.found === 'no') {
      out.push(`${a.id} (${a.name}): not found (looked for ${a.lookedFor.join(', ')})`);
      continue;
    }
    out.push(a.found === 'unknown' ? `${a.id} (${a.name}): not known: ${a.foundWhy ?? ''}` : `${a.id} (${a.name}): found: ${a.foundAt.map(placeText).join(', ')}`);
    out.push(`  OpenMorals hook in user settings: ${hookText(a)}`);
    out.push(`  Fails closed: ${a.failsClosed} (${a.failsClosedWhy})`);
  }
  if (r.unreadable.length > 0) {
    out.push('', 'Could not read (what these hold is missing from this report):');
    for (const u of r.unreadable) out.push(`  ${u}`);
  }
  if (r.cut.length > 0) {
    out.push('', 'Folders with more entries than were read (what the rest hold is missing from this report):');
    for (const c of r.cut) out.push(`  ${c}`);
  }
  out.push('', machineLastLine(r));
  return `${out.map(visibleText).join('\n')}\n`;
}
