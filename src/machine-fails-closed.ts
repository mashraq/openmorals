import { claudeScope, FAIL_SWITCHES } from './doctor/hosts.js';
import { coversEveryTool, matcherNames, SKILL_SHELL_TOOLS } from './doctor/index.js';
import { HOST_CAPABILITIES } from './hosts/capabilities.js';
import { FAIL_CLOSED_EVENTS } from './init.js';
import { ourHookEntries, type OurHookEntry, type UserHookText } from './loads.js';

/**
 * `openmorals loads --machine` (Preview): whether the OpenMorals hooks in one agent's user-level hook files are switched
 * off, and whether they fail closed, judged from those files alone by `openmorals doctor`'s rule for that host (its
 * events, its switch, its every-tool matcher for Claude Code). The text comes from the read `loads` already made, with
 * lstat and never through a link; no other file is opened. Not read: managed (system-wide) settings, a project's
 * settings (which can turn the hook back on or off there), and the environment.
 */

export interface UserHookVerdict {
  /** The OpenMorals hooks the files register. */
  ours: number;
  /** Of those, how many no switch in these files turns off. */
  running: number;
  /** What switches them off, e.g. `"disableAllHooks": true in ~/.claude/settings.json`. */
  off: string[];
  failsClosed: 'yes' | 'no' | 'not checked';
  why: string;
}

type Entry = OurHookEntry & { file: string };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uniq(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

/** The hooks left on, and why the others are off: each host's own switch, as doctor reads it. */
function switchedOff(id: string, files: readonly { path: string; value: unknown; entries: Entry[] }[]): { running: Entry[]; off: string[] } {
  const all = files.flatMap((f) => f.entries);
  if (id === 'claude-code') {
    const user = files.find((f) => f.path === '~/.claude/settings.json');
    if (user !== undefined && claudeScope({ project: null, local: null, user: { file: user.path, value: user.value }, managed: [] }) !== 'all') {
      return { running: all.filter((e) => e.file !== user.path), off: [`"disableAllHooks": true in ${user.path}`] };
    }
    return { running: all, off: [] };
  }
  if (id === 'qwen-code' || id === 'copilot-cli') {
    // Qwen Code: the switch turns every hook off. Copilot CLI: in a hooks file or its settings file, that file's hooks.
    const offFiles = files.filter((f) => isObj(f.value) && f.value['disableAllHooks'] === true);
    if (offFiles.length === 0) return { running: all, off: [] };
    const off = offFiles.map((f) => `"disableAllHooks": true in ${f.path}`);
    return id === 'qwen-code' ? { running: [], off } : { running: all.filter((e) => !offFiles.some((f) => f.path === e.file)), off };
  }
  if (id === 'factory-droid') {
    const offFiles = files.filter((f) => isObj(f.value) && (f.path.endsWith('hooks.json') ? f.value['hooksDisabled'] === true : isObj(f.value['hooks']) && f.value['hooks']['hooksDisabled'] === true));
    if (offFiles.length > 0) return { running: [], off: offFiles.map((f) => `"hooksDisabled": true in ${f.path}`) };
    // An event that hooks.json defines replaces the same event in the folder's settings.json.
    const hooksJson = files.find((f) => f.path.endsWith('hooks.json'));
    const replaced = hooksJson !== undefined && isObj(hooksJson.value) ? Object.keys(hooksJson.value).filter((k) => Array.isArray((hooksJson.value as Record<string, unknown>)[k])) : [];
    const dropped = all.filter((e) => e.file === '~/.factory/settings.json' && replaced.includes(e.event));
    return { running: all.filter((e) => !dropped.includes(e)), off: dropped.length > 0 && hooksJson !== undefined ? [`${hooksJson.path} defines ${uniq(dropped.map((e) => e.event)).join(', ')}, so Droid leaves out the hook in ~/.factory/settings.json`] : [] };
  }
  return { running: all, off: [] };
}

/** Claude Code: doctor's "blocks on failure" checks, on the user file's hooks only. */
function claudeOpen(running: readonly Entry[]): { checked: string[]; open: string[] } {
  const checked: string[] = [];
  const open: string[] = [];
  const block = (e: Entry): boolean => e.hook['onFailure'] === 'block';
  for (const event of FAIL_CLOSED_EVENTS) {
    const hs = running.filter((e) => e.event === event);
    if (hs.length === 0) continue;
    checked.push(event);
    if (event === 'PreSkillShellCommand') {
      const shells = SKILL_SHELL_TOOLS.filter((t) => !hs.filter((h) => matcherNames(h.matcher, t)).some(block));
      if (shells.length > 0) open.push(`${event}: no hook entry in ${uniq(hs.map((h) => h.file)).join(', ')} that runs for ${shells.join(' or ')} has "onFailure": "block"`);
      continue;
    }
    const wide = event === 'UserPromptSubmit' ? hs : hs.filter((h) => coversEveryTool(h.matcher));
    if (!wide.some(block)) open.push(`${event}: the OpenMorals hook in ${uniq(hs.map((h) => h.file)).join(', ')} has no "onFailure": "block"${event === 'UserPromptSubmit' || wide.length > 0 ? '' : ' on an entry that covers every tool'}`);
  }
  return { checked, open };
}

/** One agent's user-level hook files, judged. `texts` are the files `loads` read and counted, for this agent. */
export function userHookVerdict(id: string, texts: readonly UserHookText[]): UserHookVerdict {
  const files = texts.flatMap((t) => {
    const r = ourHookEntries(t.text, t.shape);
    return r === null ? [] : [{ path: t.path, value: r.value, entries: r.entries.map((e) => ({ ...e, file: t.path })) }];
  });
  const ours = files.reduce((n, f) => n + f.entries.length, 0);
  const { running, off } = switchedOff(id, files);
  const verdict = (failsClosed: UserHookVerdict['failsClosed'], why: string): UserHookVerdict => ({ ours, running: running.length, off, failsClosed, why });
  if (ours === 0) return verdict('not checked', 'no OpenMorals hook in its user settings to check');
  if (running.length === 0) return verdict('not checked', `its hooks are switched off (${off.join('; ')})`);
  const cap = HOST_CAPABILITIES.find((h) => h.id === id);
  if (id === 'claude-code' || id in FAIL_SWITCHES) {
    let checked: string[];
    let open: string[];
    let flag: string;
    if (id === 'claude-code') {
      ({ checked, open } = claudeOpen(running));
      flag = '"onFailure": "block"';
    } else {
      const sw = FAIL_SWITCHES[id as keyof typeof FAIL_SWITCHES];
      flag = sw.flag;
      checked = sw.events.filter((e) => running.some((h) => h.event === e));
      open = checked.flatMap((e) => {
        const bare = uniq(running.filter((h) => h.event === e && !sw.closed(h.hook)).map((h) => h.file));
        return bare.length === 0 ? [] : [`${e}: the OpenMorals hook in ${bare.join(', ')} has no ${flag}`];
      });
    }
    if (open.length > 0) return verdict('no', open.join('; '));
    if (checked.length > 0) return verdict('yes', `${flag} on the OpenMorals hook on ${checked.join(', ')}`);
    return verdict('not checked', `the OpenMorals hook is on none of the events where ${cap?.name ?? id} lets a hook block on failure`);
  }
  if (cap?.failOpen === true) return verdict('no', cap.failDetail);
  if (cap?.failOpen === false) return verdict('yes', cap.failDetail);
  return verdict('not checked', `openmorals has no reading of what ${cap?.name ?? id} does when a hook fails`);
}
