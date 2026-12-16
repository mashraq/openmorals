import { isAbsolute, resolve } from 'node:path';
import type { Where } from '../guard.js';
import { cmdName, type SimpleCommand } from '../shell.js';

/**
 * A script file an interpreter is started on (0.75.0): `python3 /tmp/a.py`, `node build.js`, `bash x.sh`, `ruby`,
 * `perl`, `pwsh -File x.ps1`. The guards read the code given on the line (`-c`, `-e`); a script the agent wrote a step
 * earlier can do the same, so its text is read too, where that is safe and cheap: the file is there, it is a regular
 * file and not a link, and it is no larger than `SCRIPT_MAX_BYTES`. Anything else is judged as before: by the line's
 * own words.
 */
export interface ScriptRun {
  /** The script as the line names it. */
  word: string;
  /** Where it was read. */
  path: string;
  text: string;
  /** A shell script (`bash`, `sh`, `zsh`...), where `>` is a write. */
  shell: boolean;
}

export const SCRIPT_MAX_BYTES = 64 * 1024;

const SHELLS = /^(sh|bash|zsh|dash|ksh|mksh|ash)$/;
const POWERSHELL = /^(pwsh|powershell)$/;
const SCRIPTED = /^(python|py|node|nodejs|ruby|perl|php|bun|deno|lua|rscript|tsx|ts-node)[\d.]*$/;
/** Options that make the line's own words the program, or run something other than a file, per interpreter family: no script is read. */
const NOT_A_FILE: Readonly<Record<string, ReadonlySet<string>>> = {
  python: new Set(['-c', '-m', '-', '-h', '--help', '-V', '--version', '-i']),
  node: new Set(['-e', '--eval', '-p', '--print', '-', '-h', '--help', '-v', '--version', '-i', '--interactive']),
  ruby: new Set(['-e', '-', '-h', '--help', '-v', '--version']),
  perl: new Set(['-e', '-E', '-', '-h', '-v', '-V']),
  shell: new Set(['-s', '-i', '--help', '--version', '-']),
  other: new Set(['-c', '-e', '-r', '-', '-h', '--help', '-v', '--version']),
};
/** Options that take a value, per interpreter family. */
const VALUED: Readonly<Record<string, ReadonlySet<string>>> = {
  python: new Set(['-W', '-X', '-Q']),
  node: new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--conditions', '-C', '--input-type', '--title', '--inspect-port']),
  ruby: new Set(['-I', '-r', '-C', '-E', '-F']),
  perl: new Set(['-I', '-M', '-m']),
  shell: new Set(['-o', '+o', '--rcfile', '--init-file', '-O', '+O']),
  other: new Set(),
};

function family(name: string): string {
  if (/^py(thon)?[\d.]*$/.test(name)) return 'python';
  if (/^(node|nodejs|bun|deno|tsx|ts-node)[\d.]*$/.test(name)) return 'node';
  if (/^ruby[\d.]*$/.test(name)) return 'ruby';
  if (/^perl[\d.]*$/.test(name)) return 'perl';
  if (SHELLS.test(name)) return 'shell';
  return 'other';
}

/** The word naming the script `c` starts, or null: the first word that is not an option (or `-File`'s value). */
function scriptWord(c: SimpleCommand): string | null {
  const name = cmdName(c.name);
  if (POWERSHELL.test(name)) {
    for (let i = 0; i < c.args.length; i++) {
      const a = (c.args[i] ?? '').toLowerCase();
      if (a === '-f' || (a.startsWith('-fi') && '-file'.startsWith(a))) return c.args[i + 1] ?? null;
      if (a === '-c' || a.startsWith('-co') || a.startsWith('-e')) return null;
    }
    return null;
  }
  if (!SCRIPTED.test(name) && !SHELLS.test(name)) return null;
  const fam = family(name);
  const valued = VALUED[fam] ?? new Set<string>();
  let args = c.args;
  // `bun run x.ts`, `deno run x.ts`: the file after the subcommand
  if ((/^bun/.test(name) || /^deno/.test(name)) && args[0] === 'run') args = args.slice(1);
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--') return args[i + 1] ?? null;
    if ((NOT_A_FILE[fam] ?? NOT_A_FILE['other'] ?? new Set<string>()).has(a) || (fam === 'shell' && /^-[A-Za-z]*c[A-Za-z]*$/.test(a)) || (fam === 'python' && /^-[A-Za-z]*[cm]$/.test(a))) return null;
    if (a.startsWith('-') || (fam === 'shell' && a.startsWith('+'))) {
      if (valued.has(a)) i++;
      continue;
    }
    return a;
  }
  return null;
}

/**
 * The script `c` runs, read from the first folder it is found in (`dirs`, the folders the command may run in), or null:
 * no script named, not found, not a regular file, a link, too large or not read (0.75.0).
 */
export function scriptRun(c: SimpleCommand, where: Where, dirs: readonly string[]): ScriptRun | null {
  const word = scriptWord(c);
  if (word === null || word === '' || /[$`*?]/.test(word) || /^[a-z]+:\/\//i.test(word)) return null;
  const expanded = /^~(?=$|[/\\])/.test(word) ? `${where.home}${word.slice(1)}` : word;
  const paths = isAbsolute(expanded) ? [expanded] : dirs.map((d) => resolve(d, expanded));
  for (const path of paths) {
    if (where.isLink?.(path) === true) return null;
    const got = where.readFile(path, SCRIPT_MAX_BYTES);
    if (got.kind !== 'file') continue;
    if (got.text === undefined) return null;
    return { word, path, text: got.text, shell: SHELLS.test(cmdName(c.name)) };
  }
  return null;
}

/** Calls and forms that write, move or remove a file, in the languages `scriptRun` reads; for a shell script also `>`. */
const WRITES = /\b(write\w*|append\w*|dump|copy\w*|move\w*|rename\w*|replace|unlink\w*|remove\w*|rmtree|rmdir|truncate|mkdirs?|symlink\w*|chmod|tee|sed|rm|cp|mv|ln|set-content|add-content|out-file|new-item|clear-content)\b|\bopen\s*\([^)]*,\s*['"`]?[wax+]|\bFile\.(open|new)\b|>>/i;

/** Whether a script's text writes, moves or removes a file at all; a script that only reads is not judged by its text. */
export function scriptWrites(run: ScriptRun): boolean {
  return WRITES.test(run.text) || (run.shell && />/.test(run.text));
}
