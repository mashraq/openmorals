import { basename, dirname, isAbsolute, resolve } from 'node:path';
import type { Where } from '../guard.js';
import { cmdName, parseCommand, type SimpleCommand } from '../shell.js';
import { writtenWords } from './learn.js';

/**
 * A script file a command runs: `python3 /tmp/a.py`, `node build.js`, `bash x.sh`, `. x.sh`, `bash < x.sh`, `./run.sh`,
 * `ruby`, `perl`, `php`, `pwsh x.ps1`, and the same behind `npx tsx`, `uv run` or `poetry run`. The guards read the code
 * given on the line (`-c`, `-e`); a script the agent wrote a step earlier can do the same, so its text is read too: the
 * file the command would run, wherever its folder may be, through any link (the interpreter follows it too). When an
 * earlier command of the same line writes the script, the text that command writes is read instead, or, when the guard
 * cannot see that text, the script is reported as unseen.
 */
export type ScriptLang = 'python' | 'node' | 'ruby' | 'perl' | 'php' | 'lua' | 'shell' | 'powershell' | 'other';

export interface ScriptRun {
  /** The script as the line names it. */
  word: string;
  /** Where it was read (the file itself, links resolved), or where the earlier command writes it. */
  path: string;
  text: string;
  lang: ScriptLang;
  /** The text is at most `SCRIPT_MAX_BYTES`: judged by what it writes. A larger one is only searched for protected names. */
  whole: boolean;
  /** The earlier command of the line that writes the script, when the text is what that command writes. */
  by?: string;
}

/** A script an earlier command of the line writes with text the guard cannot see (`cp`, `curl -o`, `git show >`...). */
export interface UnseenScript {
  word: string;
  by: string;
}

/** The largest script judged by what it writes. */
export const SCRIPT_MAX_BYTES = 64 * 1024;
/** The largest script searched for protected names; a larger one is not read (as a script that is not there). */
export const SCRIPT_SCAN_BYTES = 4 * 1024 * 1024;

const SHELLS = /^(sh|bash|zsh|dash|ksh|mksh|ash|fish)$/;
const POWERSHELL = /^(pwsh|powershell)$/;
const SCRIPTED = /^(python|py|pypy|ipython|node|nodejs|ruby|perl|php|bun|deno|lua|luajit|rscript|tsx|ts-node)[\d.]*$/;
/** Options that make the line's own words the program, or run something other than a file: no script is read. */
const NOT_A_FILE: Readonly<Record<string, ReadonlySet<string>>> = {
  python: new Set(['-c', '-m', '-h', '--help', '-V', '--version']),
  node: new Set(['-e', '--eval', '-p', '--print', '-h', '--help', '-v', '--version']),
  ruby: new Set(['-e', '-h', '--help', '-v', '--version']),
  perl: new Set(['-e', '-E', '-h', '-v', '-V']),
  shell: new Set(['-s', '--help', '--version']),
  php: new Set(['-r', '-h', '--help', '-v', '--version', '-a']),
  other: new Set(['-c', '-e', '-r', '-h', '--help', '-v', '--version']),
};
/** Options that take a value as the next word, per interpreter family (from each interpreter's own `--help`). */
const VALUED: Readonly<Record<string, ReadonlySet<string>>> = {
  python: new Set(['-W', '-X', '-Q', '--check-hash-based-pycs']),
  node: new Set([
    '-r', '--require', '--import', '--loader', '--experimental-loader', '--env-file', '--env-file-if-exists', '--conditions', '-C', '--input-type', '--title',
    '--inspect-port', '--debug-port', '--stack-size', '--max-old-space-size', '--max-semi-space-size', '--max-http-header-size', '--diagnostic-dir', '--report-dir',
    '--report-directory', '--report-filename', '--report-signal', '--redirect-warnings', '--icu-data-dir', '--openssl-config', '--tls-cipher-list', '--secure-heap',
    '--secure-heap-min', '--heapsnapshot-signal', '--heapsnapshot-near-heap-limit', '--unhandled-rejections', '--dns-result-order', '--watch-path', '--cpu-prof-dir',
    '--cpu-prof-name', '--heap-prof-dir', '--heap-prof-name', '--trace-event-categories', '--trace-event-file-pattern', '--experimental-config-file', '--localstorage-file',
    '--disable-warning', '--allow-fs-read', '--allow-fs-write', '--test-reporter', '--test-reporter-destination', '--test-name-pattern', '--snapshot-blob', '--tsconfig',
  ]),
  ruby: new Set(['-I', '-r', '-C', '-E', '-F', '--encoding', '--external-encoding', '--internal-encoding']),
  perl: new Set(['-I', '-M', '-m', '-x']),
  shell: new Set(['-o', '+o', '--rcfile', '--init-file', '-O', '+O']),
  php: new Set(['-c', '-d', '-z', '-t']),
  other: new Set(),
};
/** Words that run the program after them: `npx tsx a.ts`, `uv run a.py`, `poetry run python a.py`. */
const RUNNERS: ReadonlyMap<string, { sub: string | null; valued: ReadonlySet<string> }> = new Map([
  ['npx', { sub: null, valued: new Set(['-p', '--package', '-c', '--call']) }],
  ['bunx', { sub: null, valued: new Set(['-p', '--package']) }],
  ['pnpx', { sub: null, valued: new Set(['-p', '--package']) }],
  ['uv', { sub: 'run', valued: new Set(['--with', '--python', '-p', '--project', '--directory', '--env-file', '--group', '--extra', '--package', '--index', '--with-requirements']) }],
  ['uvx', { sub: null, valued: new Set(['--with', '--python', '-p', '--from']) }],
  ['poetry', { sub: 'run', valued: new Set(['-C', '--directory', '-P', '--project']) }],
  ['pipenv', { sub: 'run', valued: new Set() }],
  ['pdm', { sub: 'run', valued: new Set(['-p', '--project']) }],
  ['rye', { sub: 'run', valued: new Set() }],
  ['hatch', { sub: 'run', valued: new Set() }],
]);

function family(name: string): string {
  if (/^(py|python|pypy|ipython)[\d.]*$/.test(name)) return 'python';
  if (/^(node|nodejs|bun|deno|tsx|ts-node)[\d.]*$/.test(name)) return 'node';
  if (/^ruby[\d.]*$/.test(name)) return 'ruby';
  if (/^perl[\d.]*$/.test(name)) return 'perl';
  if (/^php[\d.]*$/.test(name)) return 'php';
  if (SHELLS.test(name)) return 'shell';
  return 'other';
}

function langOf(fam: string, name: string): ScriptLang {
  if (fam === 'python' || fam === 'node' || fam === 'ruby' || fam === 'perl' || fam === 'php' || fam === 'shell') return fam;
  if (/^lua/.test(name)) return 'lua';
  return 'other';
}

/** The language a file's first line (`#!`) names; a file without one is run by the shell. */
function shebangLang(text: string): ScriptLang {
  const m = /^#!\s*(\S+)(?:\s+(?:-\S+\s+)*(\S+))?/.exec(text);
  if (m === null) return 'shell';
  let prog = cmdName(m[1] ?? '');
  if (prog === 'env') prog = cmdName(m[2] ?? '');
  if (POWERSHELL.test(prog)) return 'powershell';
  return langOf(family(prog), prog);
}

/** A word that names the script, read in this order until one is found. */
interface Source {
  word: string;
  lang: ScriptLang | 'shebang';
}

/** The words that may name the script `name args` runs, in order: the first word that is not an option, then the next few (an option this table does not know may take a value). */
function sourcesOf(name: string, args: readonly string[], c: SimpleCommand, depth = 0): Source[] {
  const stdin = c.redirects.filter((r) => r.op === '<').map((r) => r.target);
  if (name === '.' || name === 'source') return args[0] === undefined ? [] : [{ word: args[0], lang: c.shell === 'powershell' ? 'powershell' : 'shell' }];
  const runner = RUNNERS.get(name);
  if (runner !== undefined && depth < 2) {
    let i = 0;
    if (runner.sub !== null) {
      while (i < args.length && args[i] !== runner.sub) i++;
      i++;
    }
    for (; i < args.length; i++) {
      const a = args[i] ?? '';
      if (a === '--') continue;
      if (a.startsWith('-')) {
        if (runner.valued.has(a)) i++;
        continue;
      }
      break;
    }
    const prog = args[i];
    if (prog === undefined) return [];
    // `uv run a.py`: a file runs with the project's Python
    if (/\.py$/i.test(prog)) return [{ word: prog, lang: 'python' }];
    if (/\.(m?[jt]s|cjs|cts|mts)$/i.test(prog)) return [{ word: prog, lang: 'node' }];
    return sourcesOf(cmdName(prog), args.slice(i + 1), c, depth + 1);
  }
  if (POWERSHELL.test(name)) {
    for (let i = 0; i < args.length; i++) {
      const a = (args[i] ?? '').toLowerCase();
      if (a === '-f' || (a.startsWith('-fi') && '-file'.startsWith(a))) return args[i + 1] === undefined ? [] : [{ word: args[i + 1] ?? '', lang: 'powershell' }];
      if (a === '-c' || a.startsWith('-co') || a.startsWith('-e')) return [];
      if (/^-(executionpolicy|ex|ep|workingdirectory|wd|configurationname|settingsfile|outputformat|of|inputformat|if|windowstyle|w|version|v|psconsolefile)$/.test(a)) {
        i++;
        continue;
      }
      if (a.startsWith('-')) continue;
      // pwsh runs a first word as a file; Windows PowerShell runs it as a command, which runs the file the same
      return /\.ps1$/i.test(a) ? [{ word: args[i] ?? '', lang: 'powershell' }] : [];
    }
    return [];
  }
  if (!SCRIPTED.test(name) && !SHELLS.test(name)) return [];
  const fam = family(name);
  const lang = langOf(fam, name);
  const valued = VALUED[fam] ?? new Set<string>();
  const notFile = NOT_A_FILE[fam] ?? NOT_A_FILE['other'] ?? new Set<string>();
  let list = args;
  // `bun run x.ts`, `deno run x.ts`: the file after the subcommand
  if ((/^bun/.test(name) || /^deno/.test(name)) && list[0] === 'run') list = list.slice(1);
  const out: Source[] = [];
  let ended = false;
  for (let i = 0; i < list.length && out.length < 3; i++) {
    const a = list[i] ?? '';
    if (!ended && a === '--') {
      ended = true;
      continue;
    }
    if (!ended && a !== '-') {
      if (notFile.has(a) || (fam === 'shell' && /^-[A-Za-z]*c[A-Za-z]*$/.test(a)) || (fam === 'python' && /^-[A-Za-z]*[cm]$/.test(a))) return [];
      if (a.startsWith('-') || (fam === 'shell' && a.startsWith('+'))) {
        if (valued.has(a)) i++;
        continue;
      }
    }
    // the program read from standard input: `python3 - < a.py`, `python3 /dev/stdin < a.py`
    if (a === '-' || /^\/(dev\/stdin|proc\/self\/fd\/0|dev\/fd\/0)$/.test(a)) return stdin.map((w) => ({ word: w, lang }));
    out.push({ word: a, lang });
    // a value for an option this table does not know is a number or a word that is not there; the script is the next word
    if (!/^\d+$/.test(a)) {
      out.push(...list.slice(i + 1, i + 3).filter((w) => !w.startsWith('-')).map((w): Source => ({ word: w, lang })));
      break;
    }
  }
  if (out.length === 0) return stdin.map((w) => ({ word: w, lang }));
  return out;
}

/** The words that may name the script `c` runs. */
function scriptSources(c: SimpleCommand): Source[] {
  const named = sourcesOf(cmdName(c.name), c.args, c);
  if (named.length > 0 || c.path === undefined || SCRIPTED.test(cmdName(c.name)) || SHELLS.test(cmdName(c.name)) || POWERSHELL.test(cmdName(c.name)) || RUNNERS.has(cmdName(c.name))) return named;
  return [{ word: c.path, lang: 'shebang' }];
}

function unquote(w: string): string {
  return w.replace(/^["']|["']$/g, '');
}

/** The absolute forms of `word` from each folder; none when it holds a variable or a wildcard. */
function placesOf(word: string, where: Where, dirs: readonly string[]): string[] {
  const w = unquote(word);
  if (w === '' || /[$`*?]/.test(w) || /^[a-z]+:\/\//i.test(w)) return [];
  const expanded = /^~(?=$|[/\\])/.test(w) ? `${where.home}${w.slice(1)}` : w;
  if (/^~/.test(expanded)) return [];
  return isAbsolute(expanded) ? [resolve(expanded)] : [...new Set(dirs.map((d) => resolve(d, expanded)))];
}

/** Reads one file for a script: its text up to `SCRIPT_SCAN_BYTES`, through links; null when it is not a readable regular file. */
function readScript(path: string, where: Where): { path: string; text: string } | null {
  let real = path;
  try {
    real = where.realpath(path);
  } catch {
    real = path;
  }
  const got = where.readFile(real, SCRIPT_SCAN_BYTES);
  if (got.kind !== 'file' || got.text === undefined) return null;
  return { path: real, text: got.text };
}

const NULL_TARGET = /^(\/dev\/null|nul|\$null)$/i;
const COPY_NAMES: ReadonlySet<string> = new Set(['cp', 'install', 'mv', 'ln', 'copy', 'move', 'copy-item', 'cpi', 'move-item', 'mi', 'rsync']);
/** Commands that take a file away; running it afterwards fails, so they write no script. */
const REMOVERS: ReadonlySet<string> = new Set(['rm', 'rmdir', 'unlink', 'del', 'erase', 'remove-item', 'ri', 'trash', 'shred']);

/** What an earlier command writes at `path`: its text, null when the guard cannot see it, undefined when it does not write there. */
function writtenText(e: SimpleCommand, edirs: readonly string[], path: string, where: Where): { text: string | null } | undefined {
  const name = cmdName(e.name);
  const at = (w: string): boolean => placesOf(w, where, edirs).includes(path);
  const fed = e.redirects.flatMap((r) => (r.op === '<<<' ? [`${unquote(r.target)}\n`] : r.body !== undefined ? [r.body] : []));
  const files = (words: readonly string[]): string | null => {
    const texts: string[] = [];
    for (const w of words) {
      const p = placesOf(w, where, edirs)[0];
      const got = p === undefined ? null : readScript(p, where);
      if (got === null) return null;
      texts.push(got.text);
    }
    return texts.join('\n');
  };
  const positional = e.args.filter((a) => !a.startsWith('-'));
  for (const r of e.redirects) {
    if (!r.op.includes('>') || /^\d+$/.test(r.target) || r.op.includes('&') || NULL_TARGET.test(r.target) || !at(r.target)) continue;
    if (name === 'echo') return { text: `${positional.join(' ')}\n` };
    if (name === 'printf' && positional.length === 1 && !/[%\\]/.test(positional[0] ?? '')) return { text: unquote(positional[0] ?? '') };
    if ((name === 'cat' || name === 'tee') && fed.length > 0 && positional.length === 0) return { text: fed.join('') };
    if (name === 'cat' && positional.length > 0 && !positional.includes('-')) return { text: files(positional) };
    return { text: null };
  }
  if (name === 'tee' && positional.some(at)) return { text: fed.length > 0 ? fed.join('') : null };
  if (COPY_NAMES.has(name)) {
    let dest: string | undefined;
    const pos: string[] = [];
    for (let k = 0; k < e.args.length; k++) {
      const a = e.args[k] ?? '';
      if (a === '-t' || a === '--target-directory' || a.toLowerCase() === '-destination') {
        dest = e.args[k + 1];
        k++;
      } else if (a.startsWith('--target-directory=')) dest = a.slice(19);
      else if (!a.startsWith('-')) pos.push(a);
    }
    dest ??= pos.pop();
    if (dest === undefined || pos.length === 0) return undefined;
    const exact = at(dest);
    const src = exact ? pos[pos.length - 1] : pos.find((s) => placesOf(dest, where, edirs).some((d) => resolve(d, basename(unquote(s))) === path));
    if (src === undefined) return undefined;
    // a relative target of a symbolic link is read from the link's own folder
    const soft = name === 'ln' && e.args.some((a) => /^-[A-Za-z]*s/.test(a) || a === '--symbolic');
    const from = soft && !isAbsolute(unquote(src)) && !/^~/.test(unquote(src)) ? [dirname(path)] : edirs;
    const p = placesOf(src, where, from)[0];
    const got = p === undefined ? null : readScript(p, where);
    return { text: got === null ? null : got.text };
  }
  if (REMOVERS.has(name)) return undefined;
  // `curl -so x.py`, `wget -qO x.py`: an output option bundled with others
  if (name === 'curl' || name === 'wget') {
    for (let k = 0; k < e.args.length; k++) if (/^-[A-Za-z]*[oO]$/.test(e.args[k] ?? '') && at(e.args[k + 1] ?? '')) return { text: null };
  }
  if (writtenWords(e).some((w) => at(w))) return { text: null };
  return undefined;
}

/**
 * The scripts command `i` of `commands` runs, read from every folder it may run in (`dirsOf`), so a `cd` that fails and
 * one that does not are both judged; and whether an earlier command of the line writes one with text the guard cannot
 * see. Empty when the command runs no script file, or the script is not there, cannot be read or is larger than
 * `SCRIPT_SCAN_BYTES`.
 */
export function scriptsOf(commands: readonly SimpleCommand[], i: number, where: Where, dirsOf: (c: SimpleCommand) => readonly string[]): { runs: ScriptRun[]; unseen: UnseenScript | null } {
  const c = commands[i];
  const runs: ScriptRun[] = [];
  let unseen: UnseenScript | null = null;
  if (c === undefined) return { runs, unseen };
  const dirs = dirsOf(c);
  for (const src of scriptSources(c)) {
    let found = false;
    for (const path of placesOf(src.word, where, dirs)) {
      let written: { text: string | null; by: string } | undefined;
      for (let j = i - 1; j >= 0 && written === undefined; j--) {
        const e = commands[j];
        if (e === undefined) continue;
        const got = writtenText(e, dirsOf(e), path, where);
        if (got !== undefined) written = { ...got, by: cmdName(e.name) || 'a redirect' };
      }
      if (written !== undefined) {
        found = true;
        if (written.text === null) {
          unseen ??= { word: src.word, by: written.by };
          continue;
        }
        const lang = src.lang === 'shebang' ? shebangLang(written.text) : src.lang;
        runs.push({ word: src.word, path, text: written.text, lang, whole: written.text.length <= SCRIPT_MAX_BYTES, by: written.by });
        continue;
      }
      const got = readScript(path, where);
      if (got === null) continue;
      found = true;
      if (runs.some((r) => r.path === got.path)) continue;
      const lang = src.lang === 'shebang' ? shebangLang(got.text) : src.lang;
      runs.push({ word: src.word, path: got.path, text: got.text, lang, whole: Buffer.byteLength(got.text, 'utf8') <= SCRIPT_MAX_BYTES });
    }
    if (found) break;
  }
  return { runs, unseen };
}

// --- what a script writes ---------------------------------------------------------------------------------------

/** The text without comments, for a language whose comments start with `#` (`hash`), `//` and `/* *\/` (`slash`), or `--` (`dash`). Strings are kept. */
export function withoutComments(text: string, kinds: { hash?: boolean; slash?: boolean; dash?: boolean }): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && quote !== '`') {
        out += text.charAt(i + 1);
        i++;
      } else if (ch === quote) quote = '';
      else if (ch === '\n' && quote !== '`' && quote !== '"""' && quote !== "'''") quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    const two = text.slice(i, i + 2);
    const lineComment = (kinds.hash === true && ch === '#' && !(i === 0 && text.startsWith('#!'))) || (kinds.slash === true && two === '//') || (kinds.dash === true && two === '--');
    if (lineComment) {
      while (i < text.length && text.charAt(i) !== '\n') i++;
      out += '\n';
      continue;
    }
    if (kinds.slash === true && two === '/*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

/** Calls that write, move, copy or remove a file whatever object they are called on. */
const WRITE_CALLS = new Set([
  'writefile', 'writefilesync', 'appendfile', 'appendfilesync', 'createwritestream', 'copyfile', 'copyfilesync', 'cpsync', 'renamesync', 'unlinksync', 'rmsync',
  'rmdirsync', 'truncatesync', 'symlinksync', 'linksync', 'chmodsync', 'write_text', 'write_bytes', 'symlink_to', 'hardlink_to', 'file_put_contents', 'writetextfile',
  'writetextfilesync', 'writefile', 'rmtree', 'copytree', 'copyfile', 'copy2', 'makedirs', 'removedirs', 'outputfile', 'outputfilesync', 'outputjson', 'outputjsonsync',
  'writejson', 'writejsonsync', 'appendtext', 'mkdir_p', 'ln_s', 'ln_sf', 'rm_rf', 'rm_f', 'cp_r', 'mv_f', 'remove_dir', 'remove_file', 'rename_file',
]);
/** Calls that write, move or remove a file when called bare (`open(...)`, PHP's `copy(...)`), on a module (`os.`, `fs.`, `File.`...) or on a path. */
const PLAIN_CALLS = new Set(['open', 'fopen', 'opensync', 'write', 'append', 'copy', 'cp', 'move', 'mv', 'rename', 'replace', 'remove', 'rm', 'unlink', 'delete', 'symlink', 'link', 'truncate', 'touch', 'mkdir', 'rmdir', 'chmod', 'install', 'binwrite', 'syswrite']);
/** The calls among them that open: they write only when given a mode that writes. */
const OPENS = new Set(['open', 'fopen', 'opensync']);
/** Calls a bare name writes with: Python's `open`, PHP's and Perl's builtins. */
const BARE = new Set(['open', 'fopen', 'copy', 'rename', 'unlink', 'symlink', 'link', 'truncate', 'touch', 'mkdir', 'rmdir', 'chmod']);
/** Objects whose calls are file operations. */
const MODULES = /^(os|shutil|fs|fsp|promises|fs\.promises|fileutils|file|io|deno|bun|pathlib|ftools|filesystem|fse|fsextra|dir)$/i;
/** A value read from a file, not a path: `json.load(open(p))`, `fs.readFileSync(p)`. */
const READS = /\b(open|fopen|read\w*|load\w*|file_get_contents|get-content|parse|readlines|glob|listdir|scandir|walk|stat)\s*\(/i;
const ASSIGN = /^\s*(?:(?:const|let|var|my|our|local)\s+)?(\$?[A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[A-Za-z_][\w.[\], |]*)?\s*=(?![=~>])\s*(.+?);?\s*$/;
/** A mode that writes, as an argument after the path: `'a'`, `"w+"`, `'wb'`; Perl's `'>'`, `'>>'`, `">$path"`, `'+<'`. */
const MODE = /^\s*(['"])\s*(?:\+?>|\+<)|^\s*(['"])[rbtU]*[wax+][rwxabtU+]*\2\s*$/;

/** The text between the brackets that open at `open`, or the rest of the statement when the call has none (`open my $f, '>', $p`). */
function argsAt(code: string, from: number): { text: string; end: number } {
  let i = from;
  while (i < code.length && (code.charAt(i) === ' ' || code.charAt(i) === '\t')) i++;
  if (code.charAt(i) !== '(') {
    const end = code.slice(i).search(/[;\n]|\b(or|and)\b|\|\||&&/);
    const stop = end < 0 ? code.length : i + end;
    return { text: code.slice(i, stop), end: stop };
  }
  let depth = 0;
  let quote = '';
  for (let k = i; k < code.length; k++) {
    const ch = code.charAt(k);
    if (quote !== '') {
      if (ch === '\\') k++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) return { text: code.slice(i + 1, k), end: k + 1 };
    }
  }
  return { text: code.slice(i + 1), end: code.length };
}

/** Splits a call's arguments at the commas outside brackets and quotes. */
function splitTop(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let k = 0; k < args.length; k++) {
    const ch = args.charAt(k);
    if (quote !== '') {
      if (ch === '\\') k++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) {
      out.push(args.slice(start, k));
      start = k + 1;
    }
  }
  out.push(args.slice(start));
  return out;
}

/** The object a call at `at` (the index of its `.`) is made on: `Path(p)`, `os.path`, `p`. */
function receiverBefore(code: string, at: number): string {
  let k = at - 1;
  let depth = 0;
  while (k >= 0) {
    const ch = code.charAt(k);
    if (ch === ')' || ch === ']') depth++;
    else if (ch === '(' || ch === '[') {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && !/[\w$.:]/.test(ch)) break;
    k--;
  }
  return code.slice(k + 1, at);
}

/**
 * The parts of a script's code that name what it writes (the arguments of each call that writes, moves, copies or
 * removes a file, and the object such a call is made on), with the value of each variable they use, as written where it
 * is set. A path the script only reads, mentions in a string or a comment, or passes to anything else is not among them.
 */
export function scriptTargets(run: ScriptRun): string[] {
  if (run.lang === 'shell' || run.lang === 'powershell') return shellTargets(run.text, run.lang === 'shell' ? 'posix' : 'powershell');
  const hash = run.lang === 'python' || run.lang === 'ruby' || run.lang === 'perl' || run.lang === 'php' || run.lang === 'other';
  const slash = run.lang === 'node' || run.lang === 'php' || run.lang === 'other';
  const code = withoutComments(run.text, { hash, slash, dash: run.lang === 'lua' });
  const values = new Map<string, string[]>();
  for (const line of code.split('\n')) {
    const m = ASSIGN.exec(line);
    if (m === null || READS.test(m[2] ?? '')) continue;
    const list = values.get(m[1] ?? '') ?? [];
    list.push(m[2] ?? '');
    values.set(m[1] ?? '', list);
  }
  const out: string[] = [];
  const expand = (text: string, seen: Set<string>, depth: number): void => {
    out.push(text);
    if (depth >= 4 || out.length > 4000) return;
    for (const id of text.match(/\$?[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      for (const v of values.get(id) ?? []) expand(v, seen, depth + 1);
    }
  };
  const call = /([A-Za-z_][A-Za-z0-9_]*)\s*(?=\(|\s+[$'"A-Za-z])/g;
  for (let m = call.exec(code); m !== null; m = call.exec(code)) {
    const name = (m[1] ?? '').toLowerCase();
    const distinct = WRITE_CALLS.has(name);
    if (!distinct && !PLAIN_CALLS.has(name)) continue;
    const before = code.charAt(m.index - 1);
    const dotted = before === '.' || (before === ':' && code.charAt(m.index - 2) === ':') || (before === '>' && code.charAt(m.index - 2) === '-');
    const receiver = dotted ? receiverBefore(code, m.index - (before === '.' ? 1 : 2)) : '';
    const rest = code.slice(m.index + (m[1] ?? '').length);
    // a call without brackets is Perl's or Ruby's: only for a bare name
    if (!rest.trimStart().startsWith('(') && (dotted || !BARE.has(name))) continue;
    if (!distinct) {
      if (dotted) {
        const head = receiver.replace(/\(.*$/s, '').replace(/^\$/, '');
        const pathy = MODULES.test(head) || /^(pathlib\.)?Path$/i.test(head) || /\bPath\s*\(/.test(receiver) || values.has(receiver) || values.has(head);
        if (!pathy) continue;
      } else if (!BARE.has(name)) continue;
    }
    const args = argsAt(code, m.index + (m[1] ?? '').length);
    if (OPENS.has(name)) {
      const parts = splitTop(args.text);
      const first = dotted && (/\bPath\s*\(/.test(receiver) || values.has(receiver)) ? 0 : 1;
      const writes = parts.slice(first).some((p) => MODE.test(p) || /\bO_(WRONLY|RDWR|APPEND|CREAT|TRUNC)\b/.test(p) || /\bmode\s*=\s*['"][^'"]*[wax+]/.test(p));
      if (!writes) continue;
    }
    expand(`${receiver} ${args.text}`, new Set<string>(), 0);
  }
  return out;
}

/** Programs a shell script runs that only read or print: their words are not what the script writes. */
const SHELL_READERS: ReadonlySet<string> = new Set([
  'cat', 'echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'head', 'tail', 'less', 'more', 'wc', 'ls', 'jq', 'diff', 'cmp', 'test', '[', '[[', 'stat', 'file', 'cut',
  'uniq', 'tr', 'nl', 'od', 'xxd', 'hexdump', 'strings', 'du', 'df', 'cd', 'pushd', 'popd', 'pwd', 'read', 'true', 'false', 'exit', 'return', 'set', 'shift', 'local',
  'export', 'declare', 'typeset', 'readonly', 'unset', 'readlink', 'realpath', 'dirname', 'basename', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum', 'shasum', 'date',
  'sleep', 'wait', 'which', 'type', 'command', 'whoami', 'id', 'uname', 'env', 'printenv', 'tput', 'logger', 'git-status',
  'get-content', 'gc', 'select-string', 'sls', 'write-host', 'write-output', 'write-verbose', 'write-error', 'write-warning', 'get-childitem', 'gci', 'dir',
  'get-item', 'gi', 'test-path', 'resolve-path', 'set-location', 'sl', 'push-location', 'pop-location', 'get-date', 'get-filehash', 'measure-object', 'out-null', 'out-host',
]);

/** What a shell or PowerShell script writes: its redirects' targets, and the words of every command in it that is not only a reader. */
function shellTargets(text: string, shell: 'posix' | 'powershell'): string[] {
  const out: string[] = [];
  for (const c of parseCommand(text, shell).commands) {
    for (const r of c.redirects) if (r.op.includes('>') && !/^\d+$/.test(r.target) && !NULL_TARGET.test(r.target)) out.push(r.target);
    const name = cmdName(c.name);
    if (name === '' || (SHELL_READERS.has(name) && !(name === 'sort' && c.args.includes('-o')))) continue;
    out.push(...c.args);
  }
  return out;
}
