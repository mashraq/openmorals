import { resolve } from 'node:path';
import type { Where } from '../guard.js';
import type { SimpleCommand } from '../shell.js';

/**
 * The folder a command of a call runs in (0.21.1), as far as the call's own words show: every folder it may be in
 * (`dirs`, the working folder first), and why it cannot be known when a change of folder named something openmorals
 * cannot follow (`unknown`). A `cd` may sit in a subshell or behind `||`, so the folders before it stay candidates.
 */
export interface Place {
  dirs: readonly string[];
  unknown: string | null;
}

/** Resolves a word naming a folder or file from a folder: `~` and known folder variables expanded; null when it holds a variable openmorals cannot expand. */
export type ResolveFrom = (word: string, from: string) => string | null;

/**
 * The place of one command: where the parser found the line's own words move it (`SimpleCommand.at`), each
 * folder word resolved from the one before. A word `from` cannot resolve (a variable openmorals cannot expand) makes the
 * place unknown, keeping the folders known so far.
 */
export function placeOf(c: SimpleCommand, where: Where, from: ResolveFrom): Place {
  const start = startFolder(where);
  if (c.at === undefined) return { dirs: [start], unknown: null };
  const dirs: string[] = [];
  let unknown = c.at.unknown;
  for (const chain of c.at.chains) {
    let d: string | null = start;
    let last = { word: '', by: '' };
    for (const step of chain) {
      last = step;
      // `~name` is another account's home folder, which the guard does not look up
      d = RUNTIME.test(step.word) || OTHER_HOME.test(step.word) ? null : from(step.word, d);
      if (d === null) break;
    }
    if (d === null) {
      if (unknown === null) unknown = `${last.by} goes to a folder ${RUNTIME.test(last.word) ? 'built at run time' : OTHER_HOME.test(last.word) ? "in another account's home folder" : 'named by a variable'}`;
      continue;
    }
    if (!dirs.includes(d)) dirs.push(d);
  }
  if (dirs.length === 0) dirs.push(start);
  return { dirs, unknown };
}

/** The folder a line starts in: the working folder, made absolute (a Windows path is kept as written on any system). */
export function startFolder(where: Where): string {
  return /^([A-Za-z]:[\\/]|\\\\)/.test(where.cwd) ? where.cwd : resolve(where.cwd);
}

const RUNTIME = /`|\$\(|%[A-Za-z_][A-Za-z0-9_]*%|\$env:/i;
const OTHER_HOME = /^["']?~[^/\\"']/;

/** The place of each command of a call, in order (see `Place`). A call with no change of folder gives the working folder for every command. */
export function commandPlaces(commands: readonly SimpleCommand[], where: Where, from: ResolveFrom): Place[] {
  return commands.map((c) => placeOf(c, where, from));
}

/** Whether a place is just the working folder (the judgement every guard made before 0.21.1). */
export function isHere(p: Place, where: Where): boolean {
  return p.unknown === null && p.dirs.length === 1 && p.dirs[0] === startFolder(where);
}

/**
 * The names of the parts of openmorals' own folder, by what each holds: its audit log, sessions, stop file,
 * store and work orders. Only these are named, not every file in the folder: a guard that cannot tell where a command
 * runs asks about a relative path that names one, and judges any other from the folders it knows.
 */
const OWN_FOLDER_NAMES: ReadonlyMap<string, string> = new Map([
  ['audit.jsonl', 'the audit log'],
  ['sessions', 'the sessions folder'],
  ['stop.json', 'the stop file'],
  ['store', 'the store'],
  ['store-record.json', "the store's record"],
  ['orders', 'the work orders folder'],
  ['order-templates', 'the work order templates'],
  ['approvals.jsonl', 'the record of approved work orders'],
]);

/**
 * What part of openmorals' own folder a relative path names, or null (also for an absolute path): a part's name as the
 * path's first part (`audit.jsonl`, `store/finance/a.md`), or after the config folder's own name (`openmorals/orders`).
 * The same name deeper in another folder (`fixtures/orders`, `src/store/index.ts`) is that folder's own.
 */
export function unknownFolderName(word: string, configName = 'openmorals'): string | null {
  const w = word.replace(/\\/g, '/');
  if (w.startsWith('/') || w.startsWith('~') || /^[A-Za-z]:\//.test(w)) return null;
  const parts = w.split('/').filter((x) => x !== '' && x !== '.');
  const own = configName.toLowerCase();
  for (let i = 0; i < parts.length; i++) {
    const what = OWN_FOLDER_NAMES.get((parts[i] ?? '').toLowerCase());
    if (what === undefined) continue;
    if (i === 0 || (parts[i - 1] ?? '').toLowerCase() === own) return what;
  }
  return null;
}
