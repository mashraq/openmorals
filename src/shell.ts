import type { ShellKind } from './types.js';

export interface Redirect {
  op: string;
  target: string;
  /** A here-document (`<<`, `<<-`): its body, the lines up to the closing word, each ending in a new line. */
  body?: string;
}

export interface SimpleCommand {
  name: string;
  args: string[];
  redirects: Redirect[];
  shell: ShellKind;
  pipeIn: boolean;
  bulk: boolean;
  via: string[];
  /**
   * For a command that reads a pipe: the index in `commands` of the outermost command of the stage before it, or -1
   * when that stage ran none the parser could see (0.47.0). Nested commands are listed before their wrapper, so the
   * one before in the list is not always the one before in the pipe.
   */
  pipeFrom?: number;
  /**
   * Where the command runs, when the line's own words move it from the folder the line starts in: a `cd`,
   * `pushd` or `popd` earlier in the same shell (a subshell's or a substitution's own `cd` stays inside it), or an
   * option that runs one command elsewhere (`git -C`, `make -C`, `npm --prefix`, `env -C`, `sudo -D` and the like).
   * Absent when the command runs in the starting folder. Read it with `placeOf` (guards/folders.ts), which resolves
   * the words.
   */
  at?: RunsIn;
  /**
   * The command word as written, when it names the program by its path (`./run.sh`, `/opt/tools/run.sh`): `name` keeps
   * only the file's name. Absent otherwise.
   */
  path?: string;
}

/** One move to another folder: the folder word as written, and the command or option that moved there (`cd`, `git -C`). */
export interface FolderStep {
  word: string;
  by: string;
}

/**
 * The folders a command may run in, as written. Each chain is the folder words that lead there from the
 * line's starting folder, each read from the one before (`[]` is the starting folder itself). A `cd` may fail, so the
 * folders before it stay candidates; an option that runs one command elsewhere replaces them.
 */
export interface RunsIn {
  chains: readonly (readonly FolderStep[])[];
  /** Why the folder cannot be known from the line's words (`cd -`, a folder built at run time, `popd` past the line's own `pushd`), or null. */
  unknown: string | null;
}

export interface ParsedCommand {
  text: string;
  shell: ShellKind;
  commands: SimpleCommand[];
  opaque: string[];
}

type Item = { t: 'w'; v: string } | { t: 'op'; v: string } | { t: 'redir'; v: string; body?: string };

interface Lexed {
  items: Item[];
  nested: string[];
  opaque: string[];
  /** POSIX (0.70.0): words the shell passes as one word whatever their variables hold, and words it may split or expand. */
  whole?: string[];
  loose?: string[];
}

const MAX_DEPTH = 8;

export function cmdName(word: string): string {
  const base = word.replace(/\\/g, '/').split('/').pop() ?? word;
  return base.toLowerCase().replace(/\.(exe|cmd|bat|com|ps1)$/, '');
}

function captureBalanced(s: string, start: number, open: string, close: string): { inner: string; end: number } {
  let depth = 1;
  let i = start;
  let quote = '';
  while (i < s.length) {
    const c = s.charAt(i);
    if (quote) {
      if (c === '\\' && quote === '"') {
        i += 2;
        continue;
      }
      if (c === quote) quote = '';
      i++;
      continue;
    }
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      i++;
      continue;
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return { inner: s.slice(start, i), end: i + 1 };
    }
    i++;
  }
  return { inner: s.slice(start), end: s.length };
}

function decodeAnsiC(body: string): string {
  return body.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|[0-7]{1,3}|.)/g, (_m: string, e: string) => {
    if (e.startsWith('x') || e.startsWith('u')) return String.fromCharCode(parseInt(e.slice(1), 16));
    if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    switch (e) {
      case 'n':
        return '\n';
      case 't':
        return '\t';
      case 'r':
        return '\r';
      case 'a':
      case 'b':
      case 'e':
      case 'f':
      case 'v':
        return '';
      default:
        return e;
    }
  });
}

/**
 * Programs that only read a here-document as text, never as commands (second round of the mcp-add review): `cat > f
 * <<E` writes a file and `git commit -F - <<E` takes a message. A here-document they take on the line itself, with no
 * pipe on that line, is kept as the redirect's body and not read as commands. Every other program (a shell, `python`,
 * `node`, `ssh`, a wrapper, a name not listed) keeps its body read as commands, as before.
 */
const HEREDOC_READERS: ReadonlySet<string> = new Set(['cat', 'tee', 'git', 'wc', 'head', 'tail', 'sort', 'uniq', 'grep', 'cut', 'tr', 'diff', 'cmp', 'md5sum', 'sha256sum', 'shasum']);

/** The here-document bodies that start after the new line at `nl`: each one's body and where the text goes on. */
function readHeredocs(s: string, nl: number, pending: readonly { delim: string; strip: boolean }[]): { bodies: string[]; next: number } {
  const bodies: string[] = [];
  let at = nl + 1;
  for (const h of pending) {
    let body = '';
    for (;;) {
      if (at >= s.length) break;
      const end = s.indexOf('\n', at);
      const line = s.slice(at, end === -1 ? s.length : end);
      at = end === -1 ? s.length : end + 1;
      if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) break;
      body += `${h.strip ? line.replace(/^\t+/, '') : line}\n`;
    }
    bodies.push(body);
  }
  return { bodies, next: at };
}

function lexPosix(s: string, top = true): Lexed {
  const items: Item[] = [];
  // Here-documents opened on the line being read: the redirect's item, and where its line's items start.
  let heredocs: number[] = [];
  let lineStart = 0;
  const nested: string[] = [];
  const opaque: string[] = [];
  const whole: string[] = [];
  const loose: string[] = [];
  let word = '';
  let started = false;
  // Whether the word holds something the shell splits into words or expands to file names: a variable, a substitution
  // or a pattern outside quotes, or "$@" (and an array's [@]) inside them (0.70.0).
  let splits = false;
  const flush = (): void => {
    if (started) {
      items.push({ t: 'w', v: word });
      (splits ? loose : whole).push(word);
    }
    word = '';
    started = false;
    splits = false;
  };
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    const n = s.charAt(i + 1);
    if (c === ' ' || c === '\t' || c === '\r') {
      flush();
      i++;
      continue;
    }
    if (c === '\n') {
      flush();
      const opened = heredocs.filter((k) => items[k + 1]?.t === 'w');
      heredocs = [];
      if (opened.length > 0) {
        const pending = opened.map((k) => ({ delim: (items[k + 1] as { v: string }).v, strip: items[k]?.v === '<<-' }));
        const read = readHeredocs(s, i, pending);
        opened.forEach((k, j) => {
          (items[k] as { body?: string }).body = read.bodies[j] as string;
        });
        const line = items.slice(lineStart);
        const readers = top && !line.some((it) => it.t === 'op' && it.v === '|') && opened.every((k) => HEREDOC_READERS.has(cmdName(stageWord(items, k, lineStart))));
        items.push({ t: 'op', v: ';' });
        lineStart = items.length;
        if (readers) {
          // The bodies are text for a program that only reads them: go on after the last closing word's line.
          i = read.next;
          continue;
        }
        i++;
        continue;
      }
      items.push({ t: 'op', v: ';' });
      lineStart = items.length;
      i++;
      continue;
    }
    if (c === '\\') {
      if (n === '\n') {
        i += 2;
        continue;
      }
      word += n;
      started = true;
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      const stop = end === -1 ? s.length : end;
      word += s.slice(i + 1, stop);
      started = true;
      i = stop + 1;
      continue;
    }
    if (c === '$' && n === "'") {
      let j = i + 2;
      while (j < s.length && s.charAt(j) !== "'") j += s.charAt(j) === '\\' ? 2 : 1;
      word += decodeAnsiC(s.slice(i + 2, Math.min(j, s.length)));
      started = true;
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s.charAt(j) !== '"') {
        const d = s.charAt(j);
        if (d === '\\' && '$`"\\\n'.includes(s.charAt(j + 1)) && s.charAt(j + 1) !== '') {
          word += s.charAt(j + 1);
          j += 2;
          continue;
        }
        if (d === '$' && s.charAt(j + 1) === '(') {
          const cap = captureBalanced(s, j + 2, '(', ')');
          nested.push(cap.inner);
          word += s.slice(j, cap.end);
          j = cap.end;
          continue;
        }
        if (d === '`') {
          const end = s.indexOf('`', j + 1);
          const stop = end === -1 ? s.length : end;
          nested.push(s.slice(j + 1, stop));
          word += s.slice(j, stop + 1);
          j = stop + 1;
          continue;
        }
        word += d;
        j++;
      }
      if (/\$@|\$\{[^}]*@/.test(s.slice(i + 1, j))) splits = true;
      started = true;
      i = j + 1;
      continue;
    }
    if (c === '$' && n === '(') {
      splits = true;
      if (s.charAt(i + 2) === '(') {
        const cap = captureBalanced(s, i + 3, '(', ')');
        word += s.slice(i, cap.end + 1);
        started = true;
        i = cap.end + 1;
        continue;
      }
      const cap = captureBalanced(s, i + 2, '(', ')');
      nested.push(cap.inner);
      word += s.slice(i, cap.end);
      started = true;
      i = cap.end;
      continue;
    }
    if (c === '`') {
      const end = s.indexOf('`', i + 1);
      const stop = end === -1 ? s.length : end;
      nested.push(s.slice(i + 1, stop));
      word += s.slice(i, stop + 1);
      started = true;
      splits = true;
      i = stop + 1;
      continue;
    }
    if ((c === '<' || c === '>') && n === '(') {
      splits = true;
      const cap = captureBalanced(s, i + 2, '(', ')');
      nested.push(cap.inner);
      word += s.slice(i, cap.end);
      started = true;
      i = cap.end;
      continue;
    }
    if (c === '#' && !started) {
      const end = s.indexOf('\n', i);
      i = end === -1 ? s.length : end;
      continue;
    }
    if (c === '<' || c === '>' || (c === '&' && n === '>')) {
      if (started && /^\d+$/.test(word)) {
        word = '';
        started = false;
      } else {
        flush();
      }
      const m = /^(&>>|&>|<<<|<<-|<<|<>|<&|>>|>&|>\||<|>)/.exec(s.slice(i));
      const op = m ? m[1] ?? c : c;
      if (op === '<<' || op === '<<-') heredocs.push(items.length);
      items.push({ t: 'redir', v: op });
      i += op.length;
      continue;
    }
    if (c === '|' || c === '&' || c === ';' || c === '(' || c === ')') {
      flush();
      const two = c + n;
      if (two === '&&' || two === '||' || two === '|&' || two === ';;') {
        items.push({ t: 'op', v: two === '|&' ? '|' : two });
        i += 2;
      } else {
        items.push({ t: 'op', v: c });
        i++;
      }
      continue;
    }
    if (c === '$' || c === '*' || c === '?' || c === '[' || c === '{') splits = true;
    word += c;
    started = true;
    i++;
  }
  flush();
  return { items, nested, opaque, whole, loose };
}

/** The command word of the stage that holds the item at `k`: its first word that is not a redirect's target or `NAME=value`. */
function stageWord(items: readonly Item[], k: number, lineStart: number): string {
  let from = k;
  while (from > lineStart && items[from - 1]?.t !== 'op') from--;
  for (let j = from; j < k; j++) {
    const it = items[j] as Item;
    if (it.t !== 'w' || items[j - 1]?.t === 'redir' || /^[A-Za-z_][A-Za-z0-9_]*=/.test(it.v)) continue;
    return it.v;
  }
  return '';
}

/** PowerShell keywords after which "(" opens a condition or an expression, not a command's argument (0.67.0). */
const PS_KEYWORDS = new Set(['if', 'elseif', 'while', 'foreach', 'for', 'switch', 'until', 'do', 'catch', 'trap', 'param', 'function', 'filter', 'workflow', 'data', 'return', 'throw', 'exit', 'break', 'continue', 'using', 'in']);

function lexPowerShell(s: string): Lexed {
  const items: Item[] = [];
  const nested: string[] = [];
  const opaque: string[] = [];
  let word = '';
  let started = false;
  // the first word of the statement being read, so "(" after a command's name is read as its argument (0.67.0)
  let statement: string | null = null;
  const flush = (): void => {
    if (started) {
      items.push({ t: 'w', v: word });
      if (statement === null) statement = word.toLowerCase();
    }
    word = '';
    started = false;
  };
  const argument = (): boolean => !started && statement !== null && !PS_KEYWORDS.has(statement) && items[items.length - 1]?.t === 'w';
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    const n = s.charAt(i + 1);
    if (c === ' ' || c === '\t' || c === '\r') {
      flush();
      i++;
      continue;
    }
    if (c === '\n') {
      flush();
      items.push({ t: 'op', v: ';' });
      statement = null;
      i++;
      continue;
    }
    if (c === '`') {
      if (n === '\n') {
        i += 2;
        continue;
      }
      word += n;
      started = true;
      i += 2;
      continue;
    }
    if (c === '<' && n === '#') {
      const end = s.indexOf('#>', i + 2);
      i = end === -1 ? s.length : end + 2;
      continue;
    }
    if (c === '#' && !started) {
      const end = s.indexOf('\n', i);
      i = end === -1 ? s.length : end;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      while (j < s.length) {
        if (s.charAt(j) === "'" && s.charAt(j + 1) === "'") {
          word += "'";
          j += 2;
          continue;
        }
        if (s.charAt(j) === "'") break;
        word += s.charAt(j);
        j++;
      }
      started = true;
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s.charAt(j) !== '"') {
        const d = s.charAt(j);
        if (d === '`') {
          word += s.charAt(j + 1);
          j += 2;
          continue;
        }
        if (d === '$' && s.charAt(j + 1) === '(') {
          const cap = captureBalanced(s, j + 2, '(', ')');
          nested.push(cap.inner);
          word += s.slice(j, cap.end);
          j = cap.end;
          continue;
        }
        word += d;
        j++;
      }
      started = true;
      i = j + 1;
      continue;
    }
    if (c === '$' && n === '(') {
      const cap = captureBalanced(s, i + 2, '(', ')');
      nested.push(cap.inner);
      word += s.slice(i, cap.end);
      started = true;
      i = cap.end;
      continue;
    }
    // A parenthesised argument or an array subexpression is one argument whose value PowerShell passes (0.67.0); its
    // inside is still read as commands.
    if ((c === '(' && argument()) || (c === '@' && n === '(' && !started)) {
      const open = c === '@' ? i + 2 : i + 1;
      const cap = captureBalanced(s, open, '(', ')');
      nested.push(cap.inner);
      word += s.slice(i, cap.end);
      started = true;
      i = cap.end;
      continue;
    }
    if (c === '>' || (c === '<' && n !== '#')) {
      if (started && /^[\d*]+$/.test(word)) {
        word = '';
        started = false;
      } else {
        flush();
      }
      const m = /^(>>|>&1|>&2|>|<)/.exec(s.slice(i));
      const op = m ? m[1] ?? c : c;
      items.push({ t: 'redir', v: op });
      i += op.length;
      continue;
    }
    if (c === '|' || c === ';' || c === '(' || c === ')' || c === '{' || c === '}' || (c === '&' && n === '&')) {
      flush();
      statement = null;
      const two = c + n;
      if (two === '&&' || two === '||') {
        items.push({ t: 'op', v: two });
        i += 2;
      } else {
        items.push({ t: 'op', v: c });
        i++;
      }
      continue;
    }
    word += c;
    started = true;
    i++;
  }
  flush();
  return { items, nested, opaque };
}

function lexCmd(s: string): Lexed {
  const items: Item[] = [];
  let word = '';
  let started = false;
  const flush = (): void => {
    if (started) items.push({ t: 'w', v: word });
    word = '';
    started = false;
  };
  let i = 0;
  while (i < s.length) {
    const c = s.charAt(i);
    const n = s.charAt(i + 1);
    if (c === ' ' || c === '\t' || c === '\r' || c === ',') {
      flush();
      i++;
      continue;
    }
    if (c === '\n') {
      flush();
      items.push({ t: 'op', v: ';' });
      i++;
      continue;
    }
    if (c === '^') {
      word += n;
      started = true;
      i += 2;
      continue;
    }
    if (c === '"') {
      const end = s.indexOf('"', i + 1);
      const stop = end === -1 ? s.length : end;
      word += s.slice(i + 1, stop);
      started = true;
      i = stop + 1;
      continue;
    }
    if (c === '<' || c === '>') {
      if (started && /^\d$/.test(word)) {
        word = '';
        started = false;
      } else {
        flush();
      }
      const op = c === '>' && n === '>' ? '>>' : c;
      items.push({ t: 'redir', v: op });
      i += op.length;
      continue;
    }
    if (c === '&' || c === '|' || c === '(' || c === ')') {
      flush();
      const two = c + n;
      if (two === '&&' || two === '||') {
        items.push({ t: 'op', v: two });
        i += 2;
      } else {
        items.push({ t: 'op', v: c === '&' ? ';' : c });
        i++;
      }
      continue;
    }
    word += c;
    started = true;
    i++;
  }
  flush();
  return { items, nested: [], opaque: [] };
}

function lex(s: string, shell: ShellKind, top: boolean): Lexed {
  if (shell === 'powershell') return lexPowerShell(s);
  if (shell === 'cmd') return lexCmd(s);
  return lexPosix(s, top);
}

interface Stage {
  words: string[];
  redirects: Redirect[];
  pipeIn: boolean;
}

interface Pipeline {
  stages: Stage[];
  /**
   * Whether the pipeline runs in the shell that runs the line, every time (0.67.0): one stage, after the start or a
   * ";" (or a new line), before the end, ";", "&&" or "||", outside parentheses and outside every if, while, until,
   * for, select, case, function or { } block, and not itself opening one.
   */
  plain: boolean;
  /** The subshells the pipeline sits in: one number for each "(" open around it, outermost first. */
  parens: number[];
}

/** Words that open and close a block, read at the start of a stage (0.67.0). */
const BLOCK_OPENS = new Set(['if', 'while', 'until', 'for', 'select', 'case', '{', 'function', 'coproc']);
const BLOCK_CLOSES = new Set(['fi', 'done', 'esac', '}']);
const PLAIN_AFTER = new Set([';', '&&', '||', 'end']);

function group(items: Item[]): Pipeline[] {
  const pipelines: Pipeline[] = [];
  let pipeline: Stage[] = [];
  let stage: Stage = { words: [], redirects: [], pipeIn: false };
  let pendingRedir: string | null = null;
  let pendingBody: string | undefined;
  let parens = 0;
  const open: number[] = [];
  let opened = 0;
  let blocks = 0;
  let before = ';';
  let clear = true;
  const endStage = (): void => {
    if (stage.words.length > 0 || stage.redirects.length > 0) pipeline.push(stage);
  };
  const endPipeline = (after: string): void => {
    if (pipeline.length > 0) {
      const first = pipeline[0]?.words[0] ?? '';
      const plain = clear && before === ';' && PLAIN_AFTER.has(after) && pipeline.length === 1 && !RESERVED.has(first) && !BLOCK_OPENS.has(first);
      pipelines.push({ stages: pipeline, plain, parens: open.slice() });
    }
    pipeline = [];
  };
  for (const it of items) {
    if (it.t === 'w') {
      if (pendingRedir !== null) {
        stage.redirects.push(pendingBody !== undefined ? { op: pendingRedir, target: it.v, body: pendingBody } : { op: pendingRedir, target: it.v });
        pendingRedir = null;
      } else {
        if (stage.words.every((w) => RESERVED.has(w) || BLOCK_OPENS.has(w))) {
          if (BLOCK_OPENS.has(it.v)) blocks++;
          else if (BLOCK_CLOSES.has(it.v)) blocks--;
        }
        stage.words.push(it.v);
      }
    } else if (it.t === 'redir') {
      pendingRedir = it.v;
      pendingBody = it.body;
    } else if (it.v === '|') {
      endStage();
      stage = { words: [], redirects: [], pipeIn: true };
    } else {
      endStage();
      endPipeline(it.v);
      if (it.v === '(') {
        parens++;
        open.push(opened++);
      } else if (it.v === ')') {
        parens--;
        open.pop();
      }
      before = it.v;
      clear = parens === 0 && blocks === 0;
      stage = { words: [], redirects: [], pipeIn: false };
    }
  }
  endStage();
  endPipeline('end');
  return pipelines;
}

const RESERVED = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}', 'time', 'esac', 'function', 'coproc']);
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'fish', 'busybox-sh']);
const PS_SHELLS = new Set(['powershell', 'pwsh']);
const SIMPLE_WRAPPERS = new Set(['nohup', 'builtin', 'unbuffer', 'busybox', 'time', 'noglob', '&', 'start-process-wrapper']);

/** The openmorals options that take the next word as their value (`--file X`), as the CLI reads its arguments. */
export const OPENMORALS_VALUE_FLAGS: ReadonlySet<string> = new Set(['--shell', '--bylaws', '--hook-command', '--tail', '--file', '--root', '--older-than', '--pack', '--agent', '--cases', '--guard', '--run', '--save', '--since', '--until', '--model', '--limit']);

/** The subcommand of openmorals arguments, found as the CLI finds it: the first word that is not an option or an option's value. */
export function openmoralsSubcommand(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--') return args[i + 1];
    if (a.startsWith('--')) {
      if (!a.includes('=') && OPENMORALS_VALUE_FLAGS.has(a)) i++;
      continue;
    }
    if (a.startsWith('-')) continue;
    return a;
  }
  return undefined;
}

/**
 * Whether a word is built when the shell runs it, so its text here is not what the program gets (0.64.0): it holds a
 * command substitution or a backtick, or a variable left as written (`$X`, `${X}` and the special ones for POSIX
 * shells; `$x`, `${x}` and `$(...)` for PowerShell; `%X%`, `!X!` and a batch argument for cmd). Since 0.67.0 also a
 * file-name pattern or a brace (`appro?e`, `[a]pprove`, `ap*`, `appr{o,}ve`, `{a..b}`) for POSIX shells, a
 * parenthesised value or a splat (`('ap'+'prove')`, `@a`, `@(...)`) for PowerShell, and a `for` variable (`%i`,
 * `%%i`) for cmd.
 */
export function builtAtRunTime(word: string, shell: ShellKind): boolean {
  if (shell === 'cmd') return /%[^%\s]+%|![^!\s]+!|%~?[0-9*]|%%?~?[A-Za-z]/.test(word);
  if (shell === 'powershell') return /\$[A-Za-z_{(?^$]|^[(@]|@\(/.test(word);
  return /\$[A-Za-z_{(0-9@*#?$!-]|`|[*?[]|\{[^{}]*(,|\.\.)[^{}]*\}/.test(word);
}

const OM_PACKAGE_RUNNERS = new Set(['npx', 'bunx', 'pnpx']);
const OM_PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const OM_PACKAGE_EXEC = new Set(['exec', 'x', 'dlx']);
const OM_PACKAGE = /^openmorals(@[^\s/]*)?$/;
const OM_SCRIPT_RUNNERS = /^(node|nodejs|bun|deno|tsx|ts-node)[\d.]*$/;
const OM_ENTRY = /(^|\/)openmorals(@[^/]*)?\/(dist\/)?src\/cli\.(m?js|ts)$|(^|\/)node_modules\/\.bin\/openmorals$/;
const OM_MAX_SCRIPT_WORDS = 32;

/**
 * The arguments openmorals is given by a command, when the words alone show it: `openmorals ...` by any path, its built
 * entry point run directly or by a script runner (`node .../openmorals/dist/src/cli.js ...`), a package runner
 * (`npx openmorals ...`, `npm exec openmorals ...`) or `python -m openmorals ...`. Null otherwise. A source checkout
 * found only by its package.json is not seen here; the self-protect guard asks about `run` started that way.
 */
export function openmoralsArgs(first: string, args: readonly string[]): string[] | null {
  const name = cmdName(first);
  if (name === 'openmorals' || OM_ENTRY.test(first.replace(/\\/g, '/'))) return args.slice();
  if (/^python[\d.]*$|^py$/.test(name)) {
    const m = args.indexOf('-m');
    return m !== -1 && args[m + 1] === 'openmorals' ? args.slice(m + 2) : null;
  }
  const runner = OM_SCRIPT_RUNNERS.test(name) && !(OM_PACKAGE_MANAGERS.has(name) && OM_PACKAGE_EXEC.has(args[0] ?? ''));
  if (runner) {
    for (let i = 0; i < args.length && i < OM_MAX_SCRIPT_WORDS; i++) {
      const w = (args[i] ?? '').replace(/\\/g, '/');
      if (!w.startsWith('-') && OM_ENTRY.test(w)) return args.slice(i + 1);
    }
    return null;
  }
  let from = -1;
  if (OM_PACKAGE_RUNNERS.has(name)) from = 0;
  else if (OM_PACKAGE_MANAGERS.has(name) && OM_PACKAGE_EXEC.has(args[0] ?? '')) from = 1;
  if (from === -1) return null;
  for (let i = from; i < args.length; i++) {
    const w = args[i] ?? '';
    if (w === '--') continue;
    if (OM_PACKAGE.test(w)) {
      let rest = args.slice(i + 1);
      if (OM_PACKAGE.test(rest[0] ?? '')) rest = rest.slice(1);
      return rest[0] === '--' ? rest.slice(1) : rest;
    }
    if (OM_SCRIPT_RUNNERS.test(w)) return openmoralsArgs(w, args.slice(i + 1));
    if (w === '-p' || w === '--package') {
      i++;
      continue;
    }
    if (!w.startsWith('-')) return null;
  }
  return null;
}

interface Ctx {
  depth: number;
  vars: Map<string, string>;
  aliases: Map<string, string>;
  out: SimpleCommand[];
  opaque: string[];
  /** Words the shell passes as one word, and words it may split or expand (0.70.0), from every POSIX text read. */
  whole: Set<string>;
  loose: Set<string>;
  /** Set for `parseSettled` (0.67.0): the variables read as their value are only the settled ones, per shell text. */
  settled?: Settled;
  /** Where the next command runs, and the folders `pushd` saved. */
  at: RunsIn;
  pushed: RunsIn[];
}

interface Settled {
  /** The whole line, where every naming of a variable is counted. */
  text: string;
  /** The line holds something that can set a variable without naming it, so no variable is settled. */
  poisoned: boolean;
  /** The settled variables of the shell text being read. */
  vars: Map<string, string>;
}

/** Commands and forms that set a variable, or run text that may, possibly by a name built at run time (0.67.0). */
const SETS_VARIABLES = /(?<![\w$-])(?:eval|source|declare|typeset|local|export|readonly|read|mapfile|readarray|getopts|let|unset|alias|enable|trap|vared|integer|float|zparseopts|IFS)(?![\w-])|\bprintf\b[^;&|\n]*\s-v|<<|(?:^|[;&|({`\n])\s*\.\s/;

/** Variables the shell sets itself, or whose value changes how a line is read. */
const SHELL_VARIABLES = new Set(['RANDOM', 'SRANDOM', 'SECONDS', 'LINENO', 'EPOCHSECONDS', 'EPOCHREALTIME', 'BASHPID', 'HISTCMD', 'PPID', 'UID', 'EUID', 'PWD', 'OLDPWD', 'GROUPS', 'FUNCNAME', 'SHLVL', 'REPLY', 'OPTARG', 'OPTIND', 'IFS', 'BASH_COMMAND', 'BASH_SUBSHELL', 'BASH_REMATCH', 'COLUMNS', 'LINES', 'path', 'argv', 'status', 'pipestatus']);

/** A value the shell passes on as one word, unchanged, when the variable is used unquoted. */
const SETTLED_VALUE = /^[A-Za-z0-9_.,:@%+=/-]+$/;

/** How many times a line names a variable other than by reading it as `$NAME` or `${NAME}`. */
function namings(text: string, name: string): number {
  let n = 0;
  for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, 'g'))) {
    const i = m.index;
    if (text.charAt(i - 1) === '$') continue;
    if (text.slice(i - 2, i) === '${' && text.charAt(i + name.length) === '}') continue;
    n++;
  }
  return n;
}

/**
 * Records the variables a pipeline settles (0.67.0): a plain pipeline of assignments only, each the one naming of its
 * variable in the whole line, to a value the shell passes on as one unchanged word, in a line with nothing that can set
 * a variable without naming it.
 */
function settle(p: Pipeline, st: Settled): void {
  const words = p.stages[0]?.words ?? [];
  if (!p.plain || st.poisoned || words.length === 0) return;
  const pairs: [string, string][] = [];
  for (const w of words) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(w);
    if (m === null) return;
    pairs.push([m[1] ?? '', m[2] ?? '']);
  }
  for (const [name, value] of pairs) {
    if (!SHELL_VARIABLES.has(name) && SETTLED_VALUE.test(value) && namings(st.text, name) === 1) st.vars.set(name, value);
  }
}

function expandVars(w: string, vars: Map<string, string>): string {
  if (!w.includes('$')) return w;
  return w.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m: string, a: string | undefined, b: string | undefined) => {
    const key = a ?? b ?? '';
    const v = vars.get(key);
    return v === undefined ? m : v;
  });
}

function shellSplit(w: string): string[] {
  let out = [w];
  if (/\$\{?IFS\}?/.test(w)) out = w.replace(/\$\{?IFS\}?/g, ' ').split(/\s+/).filter((x) => x !== '');
  return out.flatMap((x) => (/^\{[^{}]*,[^{}]*\}$/.test(x) ? x.slice(1, -1).split(',') : [x]));
}

function skipOptions(words: string[], start: number, withArg: Set<string>): number {
  let i = start;
  while (i < words.length) {
    const w = words[i] ?? '';
    if (w === '--') return i + 1;
    if (!w.startsWith('-') || w === '-') return i;
    if (withArg.has(w)) i += 2;
    else i += 1;
  }
  return i;
}

// --- the folder each command runs in -----------------------------------------------------------------------

const START: RunsIn = { chains: [[]], unknown: null };
const FOLDER_CHANGERS: ReadonlySet<string> = new Set(['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location']);
const FOLDER_PUSHERS: ReadonlySet<string> = new Set(['pushd', 'push-location']);
const FOLDER_POPPERS: ReadonlySet<string> = new Set(['popd', 'pop-location']);
/** A folder word whose value only running the line shows: a substitution. A variable stays for the reader, who may know it. */
const FOLDER_AT_RUN_TIME = /`|\$\(|<\(/;
/** The most folders followed for one command; past it the folder is unknown. */
const MAX_FOLDERS = 8;

/** `at` with `word` read from each of its folders: added to them for a `cd`, which may fail (`keep`), or in their place. */
function steppedTo(at: RunsIn, word: string, name: string, keep: boolean): RunsIn {
  if (at.unknown !== null) return at;
  if (word === '-') return { chains: at.chains, unknown: `${name} - returns to a folder the line does not name` };
  if (word === '' || FOLDER_AT_RUN_TIME.test(word)) return { chains: at.chains, unknown: `${name} goes to a folder built at run time` };
  const next = at.chains.map((c) => [...c, { word, by: name }]);
  const all: (readonly FolderStep[])[] = [];
  const seen = new Set<string>();
  for (const c of keep ? [...at.chains, ...next] : next) {
    const k = c.map((x) => x.word).join('\0');
    if (!seen.has(k)) {
      seen.add(k);
      all.push(c);
    }
  }
  if (all.length > MAX_FOLDERS) return { chains: at.chains, unknown: 'the line changes folder too many times to follow' };
  return { chains: all, unknown: null };
}

/** The folder a `cd`-like command names: a word, `-`, or null when it names none. */
function folderWordOf(args: readonly string[], shell: ShellKind): string | null {
  let end = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (!end && a === '--') {
      end = true;
      continue;
    }
    if (!end && shell !== 'posix' && /^-(path|literalpath)$/i.test(a)) return args[i + 1] ?? '';
    if (!end && a !== '-' && (a.startsWith('-') || (shell === 'cmd' && /^\/[A-Za-z]$/.test(a)))) continue;
    return a;
  }
  return null;
}

/** Where the shell is after `c`, a command that changes folder (`cd`, `pushd`, `popd` and their PowerShell names). */
function folderAfter(ctx: Ctx, name: string, args: readonly string[], shell: ShellKind): void {
  if (FOLDER_POPPERS.has(name)) {
    const back = ctx.pushed.pop();
    ctx.at = back !== undefined ? back : ctx.at.unknown !== null ? ctx.at : { chains: ctx.at.chains, unknown: `${name} returns to a folder the line does not name` };
    return;
  }
  if (!FOLDER_CHANGERS.has(name)) return;
  let word = folderWordOf(args, shell);
  if (FOLDER_PUSHERS.has(name)) ctx.pushed.push(ctx.at);
  if (word === null) {
    if (shell === 'cmd' && name !== 'pushd') return;
    if (FOLDER_PUSHERS.has(name)) {
      if (ctx.at.unknown === null) ctx.at = { chains: ctx.at.chains, unknown: `${name} with no folder swaps to one the line does not name` };
      return;
    }
    word = '~';
  }
  // A `HOME` or `CDPATH` the line sets moves `cd ~` or `cd name` where the line says: followed, or unknown when the value
  // is built at run time.
  const value = (k: string): string | null => {
    const v = (ctx.vars.get(k) ?? '').replace(/^(["'])(.*)\1$/s, '$2');
    return /[`$]/.test(v) || v === '' ? null : v;
  };
  if (shell === 'posix' && /^~(?=$|\/)/.test(word) && ctx.vars.has('HOME')) {
    const home = value('HOME');
    if (home === null) {
      if (ctx.at.unknown === null) ctx.at = { chains: ctx.at.chains, unknown: `${name} goes to a home folder the line sets at run time` };
      return;
    }
    word = `${home.replace(/\/+$/, '')}${word.slice(1)}`;
  }
  if (shell === 'posix' && ctx.vars.has('CDPATH') && !/^([/~.]|\$)/.test(word)) {
    const path = value('CDPATH');
    if (path === null) {
      if (ctx.at.unknown === null) ctx.at = { chains: ctx.at.chains, unknown: `${name} may go through a CDPATH the line sets at run time` };
      return;
    }
    const from = ctx.at;
    const each = [...path.split(':').filter((e) => e !== '').map((e) => `${e.replace(/\/+$/, '')}/${word}`), word].map((w) => steppedTo(from, w, name, true));
    const lost = each.find((x) => x.unknown !== null);
    if (lost !== undefined) ctx.at = lost;
    else {
      const all = new Map<string, readonly FolderStep[]>();
      for (const x of each) for (const c of x.chains) all.set(c.map((st) => st.word).join('\0'), c);
      ctx.at = all.size > MAX_FOLDERS ? { chains: from.chains, unknown: 'the line changes folder too many times to follow' } : { chains: [...all.values()], unknown: null };
    }
    return;
  }
  ctx.at = steppedTo(ctx.at, word, name, true);
}

/** A program's own option that runs it in another folder: `git -C`, `make -C`/`--directory`, `npm --prefix`/`-C`, `pnpm -C`/`--dir`, `yarn`/`bun --cwd`. */
function ownFolders(name: string, args: readonly string[]): string[] {
  const out: string[] = [];
  const short = name === 'git' || name === 'make' || name === 'gmake' || name === 'npm' || name === 'pnpm' ? '-C' : null;
  const longs = name === 'make' || name === 'gmake' ? ['--directory'] : name === 'npm' ? ['--prefix'] : name === 'pnpm' ? ['--dir'] : name === 'yarn' || name === 'bun' ? ['--cwd'] : [];
  if (short === null && longs.length === 0) return out;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--') break;
    if (name === 'git' && !a.startsWith('-')) break;
    if (a === short || longs.includes(a)) {
      out.push(args[i + 1] ?? '');
      i++;
    } else if (short !== null && name === 'make' && a.startsWith(short) && a.length > 2) out.push(a.slice(2));
    else {
      const long = longs.find((l) => a.startsWith(`${l}=`));
      if (long !== undefined) out.push(a.slice(long.length + 1));
    }
    if (name === 'git' && (a === '-c' || a === '--git-dir' || a === '--work-tree' || a === '--namespace')) i++;
  }
  return out;
}

/** `at` moved by a program's own options (`ownFolders`), each read from the one before. */
function movedBy(at: RunsIn, name: string, words: readonly string[]): RunsIn {
  if (at.unknown === null && words.length > MAX_FOLDERS) return { chains: at.chains, unknown: `${name} changes folder more than ${MAX_FOLDERS} times` };
  let to = at;
  for (const w of words) to = steppedTo(to, w, name, false);
  return to;
}

function parseInto(text: string, shell: ShellKind, ctx: Ctx, bulk: boolean, via: string[], sameShell = false): void {
  if (ctx.depth >= MAX_DEPTH) {
    ctx.opaque.push('command nesting is too deep to inspect');
    return;
  }
  ctx.depth++;
  const lexed = lex(text, shell, ctx.depth === 1);
  for (const o of lexed.opaque) ctx.opaque.push(o);
  // Only the line's own words count as passed whole: a text the line hands to eval, `sh -c` or the like may have had a
  // variable put into it before it is read, so its quotes may not be the line's.
  if (ctx.depth === 1) for (const w of lexed.whole ?? []) ctx.whole.add(w);
  for (const w of lexed.loose ?? []) ctx.loose.add(w);
  for (const inner of lexed.nested) parseInto(inner, shell, ctx, false, via);
  // Settled variables belong to one shell text: another shell, a subshell or a substitution starts with none (0.67.0).
  const outer = ctx.settled?.vars;
  if (ctx.settled !== undefined) ctx.settled.vars = new Map<string, string>();
  // A text another shell, a subshell or a substitution reads starts where the line is, and its `cd` stays inside it;
  // text `eval` or an alias hands to this same shell moves it.
  const atBefore = ctx.at;
  const pushedBefore = ctx.pushed.slice();
  const inside: number[] = [];
  const saved: { at: RunsIn; pushed: RunsIn[] }[] = [];
  for (const pipeline of group(lexed.items)) {
    if (shell === 'posix') {
      let k = 0;
      while (k < inside.length && k < pipeline.parens.length && inside[k] === pipeline.parens[k]) k++;
      while (inside.length > k) {
        inside.pop();
        const back = saved.pop();
        if (back !== undefined) {
          ctx.at = back.at;
          ctx.pushed = back.pushed;
        }
      }
      while (inside.length < pipeline.parens.length) {
        saved.push({ at: ctx.at, pushed: ctx.pushed.slice() });
        inside.push(pipeline.parens[inside.length] ?? -1);
      }
    }
    const before: SimpleCommand[] = [];
    let prevMain = -1;
    for (const stage of pipeline.stages) {
      const start = ctx.out.length;
      const vars = ctx.settled !== undefined ? ctx.settled.vars : ctx.vars;
      // A redirect's target is read with the same variables as the words (an earlier `D=.claude/agents` in the line);
      // a here-document's closing word is not a target.
      const redirects = stage.redirects.map((r) => (r.op.startsWith('<<') || !r.target.includes('$') ? r : { ...r, target: expandVars(r.target, vars) }));
      handleStage(stage.words.map((w) => expandVars(w, vars)).flatMap((w) => (shell === 'posix' ? shellSplit(w) : [w])), redirects, stage.pipeIn, shell, ctx, bulk, via, before);
      for (const c of ctx.out.slice(start)) before.push(c);
      // An inner pipeline set its own; what is left reads this pipe.
      if (stage.pipeIn) for (let k = start; k < ctx.out.length; k++) if (ctx.out[k]?.pipeIn === true && ctx.out[k]?.pipeFrom === undefined) (ctx.out[k] as SimpleCommand).pipeFrom = prevMain;
      prevMain = stageMain(ctx.out, start);
    }
    if (ctx.settled !== undefined && shell === 'posix') settle(pipeline, ctx.settled);
  }
  if (ctx.settled !== undefined && outer !== undefined) ctx.settled.vars = outer;
  if (!sameShell) {
    ctx.at = atBefore;
    ctx.pushed = pushedBefore;
  } else if (saved.length > 0) {
    ctx.at = saved[0]?.at ?? ctx.at;
    ctx.pushed = saved[0]?.pushed ?? ctx.pushed;
  }
  ctx.depth--;
}

/** The stage's own command: the last one emitted with the fewest wrappers (nested ones carry their wrapper in `via`). */
function stageMain(out: readonly SimpleCommand[], start: number): number {
  let best = -1;
  for (let k = start; k < out.length; k++) if (best === -1 || (out[k]?.via.length ?? 0) <= (out[best]?.via.length ?? 0)) best = k;
  return best;
}

function emit(ctx: Ctx, name: string, args: string[], redirects: Redirect[], shell: ShellKind, pipeIn: boolean, bulk: boolean, via: string[], path?: string): void {
  const c: SimpleCommand = { name, args, redirects, shell, pipeIn, bulk, via };
  if (path !== undefined) c.path = path;
  const own = ownFolders(name, args);
  const at = own.length > 0 ? movedBy(ctx.at, name, own) : ctx.at;
  if (at !== START) c.at = at;
  if (ctx.depth === 1) LINE_ITSELF.add(c);
  ctx.out.push(c);
  // A `cd` the shell itself runs moves what comes after it; one started by a wrapper (`sudo cd`, `xargs cd`) runs as a
  // program of its own and moves nothing, but it is followed all the same: the stricter reading.
  folderAfter(ctx, name, args, shell);
}

/** Commands read from the line's own words, not from a text the line hands to a program to read again (0.70.0). */
const LINE_ITSELF = new WeakSet<SimpleCommand>();

/** Wrappers that start the command from its words as they are, with no shell reading them again (0.70.0). */
const ARGV_WRAPPERS = new Set(['sudo', 'doas', 'run0', 'env', 'nohup', 'time', 'command', 'exec', 'nice', 'ionice', 'stdbuf', 'caffeinate', 'chrt', 'taskset', 'timeout', 'chroot', 'setsid', 'xargs', 'find', 'openmorals run']);

/**
 * Whether a command's words are the line's own words, as the shell passes them (0.70.0): read from the line itself, not
 * from a text given to `sh -c`, `eval`, `ssh` or the like (where a variable is put into the text before it is read
 * again, so it can add words or commands), and started directly or by wrappers that pass its words on unchanged.
 */
export function readFromLine(c: SimpleCommand): boolean {
  return LINE_ITSELF.has(c) && c.via.every((v) => ARGV_WRAPPERS.has(v) || v.startsWith('xargs -I '));
}

/** Builtins that set a variable from `NAME=value` words, as a plain assignment does. */
const DECLARES: ReadonlySet<string> = new Set(['export', 'declare', 'typeset', 'local', 'readonly']);

function decodePowerShellBase64(b64: string): string | null {
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return null;
  const text = Buffer.from(b64, 'base64').toString('utf16le');
  return text.length > 0 ? text : null;
}

function handleStage(
  inWords: string[],
  redirects: Redirect[],
  pipeIn: boolean,
  shell: ShellKind,
  ctx: Ctx,
  bulkIn: boolean,
  viaIn: string[],
  earlier: SimpleCommand[],
): void {
  // `env -C` and `sudo -D` move only the command they start, and whatever it runs.
  const before = ctx.at;
  const moved = { by: false };
  handleStageIn(inWords, redirects, pipeIn, shell, ctx, bulkIn, viaIn, earlier, moved);
  if (moved.by) ctx.at = before;
}

function handleStageIn(
  inWords: string[],
  redirects: Redirect[],
  pipeIn: boolean,
  shell: ShellKind,
  ctx: Ctx,
  bulkIn: boolean,
  viaIn: string[],
  earlier: SimpleCommand[],
  moved: { by: boolean },
): void {
  let words = inWords.slice();
  let bulk = bulkIn;
  // `env -C`, `sudo -D`: the folders the command they start runs in, each read from the one before.
  const chdirs: string[] = [];
  const takeChdirs = (): void => {
    if (chdirs.length === 0) return;
    ctx.at = movedBy(ctx.at, 'env', chdirs);
    chdirs.length = 0;
    moved.by = true;
  };
  // Words after `openmorals run --` are a program and its arguments, not shell text: no alias applies to them.
  let argv = false;
  const via = viaIn.slice();
  for (const r of redirects) {
    if (r.op === '<<<' && words.length > 0 && POSIX_SHELLS.has(cmdName(words[0] ?? ''))) {
      parseInto(r.target, 'posix', ctx, bulk, via.concat(cmdName(words[0] ?? '')));
    }
  }
  for (let guard = 0; guard < 64 && words.length > 0; guard++) {
    takeChdirs();
    const first = words[0] ?? '';
    if (shell === 'posix' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) {
      const eq = first.indexOf('=');
      ctx.vars.set(first.slice(0, eq), first.slice(eq + 1));
      words = words.slice(1);
      continue;
    }
    if (shell === 'powershell' && /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(first) && words[1] === '=') {
      ctx.vars.set(first.slice(1), words.slice(2).join(' '));
      words = [];
      break;
    }
    const name = cmdName(first);
    // `export D=...` and the like set the variable too; the command itself is kept, as before.
    if (shell === 'posix' && DECLARES.has(name)) for (const w of words.slice(1)) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(w);
      if (m !== null) ctx.vars.set(m[1] ?? '', m[2] ?? '');
    }
    if (RESERVED.has(name) && shell === 'posix') {
      words = words.slice(1);
      continue;
    }
    // cmd runs the command after `do` (of a `for`), after `else`, and after the condition of an `if` (0.67.0).
    if (shell === 'cmd' && (name === 'do' || name === 'else')) {
      words = words.slice(1);
      continue;
    }
    if (shell === 'cmd' && name === 'if') {
      words = words.slice(cmdIfCondition(words));
      continue;
    }
    if (name === 'for' || name === 'select' || name === 'case') {
      words = [];
      break;
    }
    if (SIMPLE_WRAPPERS.has(name) || name === '.' && shell === 'powershell') {
      via.push(name);
      words = words.slice(1);
      continue;
    }
    if (name === 'command' || name === 'exec') {
      via.push(name);
      words = words.slice(skipOptions(words, 1, new Set(['-a'])));
      continue;
    }
    if (name === 'sudo' || name === 'doas' || name === 'run0') {
      via.push(name);
      const end = skipOptions(words, 1, new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U', '-T', '--user', '--group', '--chdir']));
      if (name !== 'doas') for (let k = 1; k < end; k++) {
        const w = words[k] ?? '';
        if (w === '-D' || w === '--chdir') chdirs.push(words[k + 1] ?? '');
        else if (w.startsWith('--chdir=')) chdirs.push(w.slice(8));
      }
      words = words.slice(end);
      continue;
    }
    if (name === 'env') {
      via.push(name);
      let i = 1;
      while (i < words.length) {
        const w = words[i] ?? '';
        if (w === '-S' || w === '--split-string') {
          parseInto(words.slice(i + 1).join(' '), 'posix', ctx, bulk, via);
          words = [];
          break;
        }
        if (w === '-C' || w === '--chdir') chdirs.push(words[i + 1] ?? '');
        else if (w.startsWith('--chdir=')) chdirs.push(w.slice(8));
        else if (/^-C./.test(w)) chdirs.push(w.slice(2));
        if (w === '-u' || w === '-C' || w === '--unset' || w === '--chdir') i += 2;
        else if (w.startsWith('-')) i++;
        else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) i++;
        else break;
      }
      if (words.length === 0 || i >= words.length) break;
      words = words.slice(i);
      continue;
    }
    // `watch` hands its words to `sh -c` joined by spaces (unless `-x`/`--exec`), so they are read as shell text (0.47.0).
    // They are also read as a program and its arguments, as before, so the change can only add what a guard sees. A long
    // option may be any unique prefix of its name, as getopt_long takes it (`--ex` is `--exec`).
    if (name === 'watch' && shell === 'posix') {
      via.push(name);
      let i = 1;
      let exec = false;
      while (i < words.length) {
        const w = words[i] ?? '';
        if (w === '--') {
          i++;
          break;
        }
        if (!w.startsWith('-') || w === '-') break;
        const one = launcherOption(words, i, WATCH);
        if (one.unknown !== null) ctx.opaque.push(`watch is given an option this check does not know (${one.unknown}), so the command it starts cannot be read`);
        if (one.seen.includes('x') || one.seen.includes('exec')) exec = true;
        i = one.next;
      }
      words = words.slice(i);
      // Joined, the words read the same as the program and its arguments unless one holds a space or a shell character.
      if (!exec && words.some((w) => /[\s;&|<>()$`'"\\*?~#!{}[\]]/.test(w))) {
        parseInto(words.join(' '), 'posix', ctx, bulk, via);
      }
      if (words.length === 0) break;
      continue;
    }
    // `script` runs a command under a pseudo-terminal (0.64.0), so the command is judged as if written alone. The script
    // command itself is still listed with all its words. Only `script` by name or from a bin folder: `./script` is a
    // project's own program.
    if (name === 'script' && shell === 'posix' && (first === 'script' || /\/bin\/script$/.test(first))) {
      const read = scriptCommand(words);
      for (const text of read.texts) parseInto(text, 'posix', ctx, bulk, via.concat(name));
      for (const argv of read.argvs) handleStage(argv, [], pipeIn, shell, ctx, bulk, via.concat(name), earlier);
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    // Programs that run a command in a terminal session or a pseudo-terminal of their own (0.67.0): tmux, screen,
    // expect and socat. What they run is judged as if written alone; the program itself is still listed with all its
    // words. A form not read here leaves only that listing, and the self-protect guard asks when its words name
    // openmorals.
    if (shell === 'posix' && SESSION_RUNNERS.has(name)) {
      const read = name === 'tmux' ? tmuxCommands(words) : name === 'screen' ? screenCommand(words) : name === 'expect' ? expectCommands(words) : socatCommands(words);
      for (const text of read.texts) parseInto(text, 'posix', ctx, bulk, via.concat(name));
      for (const argv of read.argvs) handleStage(argv, [], pipeIn, shell, ctx, bulk, via.concat(name), earlier);
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    // PowerShell's Start-Process (and its aliases) starts a program with the arguments it is given (0.67.0).
    if (shell === 'powershell' && (name === 'start-process' || name === 'saps' || name === 'start')) {
      const argv = startProcessArgv(words);
      if (argv !== null) handleStage(argv, [], pipeIn, shell, ctx, bulk, via.concat(name), earlier);
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    // `source <(...)` and `. <(...)` run what the inner command prints; it is read when that is a printer (0.67.0).
    if (shell === 'posix' && (name === 'source' || name === '.') && (words[1] ?? '').startsWith('<(')) {
      readSubstitutedScript(words[1] ?? '', ctx, bulk, via.concat(name));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    // Each launcher reads its own options (0.70.0): a flag taken as having a value would hide the command after it
    // (`caffeinate -i openmorals approve`), and an option not in its table asks, as its arity is not known here.
    const launcher = LAUNCHERS.get(name);
    if (launcher !== undefined) {
      via.push(name);
      const read = launcherOptions(words, launcher);
      if (read.unknown !== null) ctx.opaque.push(`${name} is given an option this check does not know (${read.unknown}), so the command it starts cannot be read`);
      words = words.slice(read.next);
      if (name === 'taskset' && !read.seen.includes('p') && !read.seen.includes('pid')) words = words.slice(1);
      if (name === 'chrt' && words.length > 0 && /^\d+$/.test(words[0] ?? '')) words = words.slice(1);
      continue;
    }
    if (name === 'timeout' && shell === 'posix') {
      via.push(name);
      const i = skipOptions(words, 1, new Set(['-s', '-k', '--signal', '--kill-after']));
      words = words.slice(i + 1);
      continue;
    }
    if (name === 'chroot') {
      via.push(name);
      const i = skipOptions(words, 1, new Set(['--userspec', '--groups']));
      words = words.slice(i + 1);
      continue;
    }
    if (name === 'xargs' || name === 'parallel') {
      via.push(name);
      bulk = true;
      const i = skipOptions(words, 1, new Set(['-I', '-J', '-L', '-n', '-P', '-d', '-E', '-s', '-a', '--max-args', '--max-procs', '--delimiter', '-j', '--jobs']));
      // The string xargs replaces with each word it reads (0.67.0), kept in `via` so a guard can tell which words of
      // the command are filled in at run time: `-I R`, `-IR`, `-J R` (BSD), `-i` and `--replace` (`{}` unless given).
      const replace = name === 'parallel' ? '{' : xargsReplace(words.slice(1, i));
      if (replace !== null) via.push(`${name} -I ${replace}`);
      words = words.slice(i);
      const sep = words.indexOf(':::');
      if (sep !== -1) words = words.slice(0, sep);
      if (words.length === 0) words = ['echo'];
      continue;
    }
    const alias = argv ? undefined : ctx.aliases.get(first);
    if (alias !== undefined && shell === 'posix') {
      ctx.aliases.delete(first);
      parseInto([alias, ...words.slice(1)].join(' '), 'posix', ctx, bulk, via.concat('alias'), true);
      ctx.aliases.set(first, alias);
      words = [];
      break;
    }
    if (name === 'alias' && shell === 'posix') {
      for (const a of words.slice(1)) {
        const eq = a.indexOf('=');
        if (eq > 0) ctx.aliases.set(a.slice(0, eq), a.slice(eq + 1));
      }
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    // `openmorals run [options] -- <command> [args]` starts <command> from its words, never through a shell, so the words
    // after the first "--" are judged as the command they start (0.44.0).
    const om = openmoralsArgs(first, words.slice(1));
    if (om !== null && om[0] === 'run') {
      const end = om.indexOf('--');
      if (end === -1) {
        if (!om.includes('--help') && !om.includes('-h')) ctx.opaque.push('openmorals run is given no "--", so the command it would start cannot be read');
      } else {
        emit(ctx, name, words.slice(1), [], shell, pipeIn, bulk, via);
        via.push('openmorals run');
        argv = true;
        words = om.slice(end + 1);
        if (words.length === 0) ctx.opaque.push('openmorals run names no command after "--"');
        const inner = cmdName(words[0] ?? '');
        if (inner === 'for' || inner === 'select' || inner === 'case') ctx.opaque.push(`openmorals run starts a program named ${inner}, which a shell reads as a keyword`);
        continue;
      }
    }
    if (INTERPRETERS.has(name.replace(/[\d.]+$/, ''))) {
      const flag = words.findIndex((w, k) => k > 0 && /^(-c|-e|-E|--eval|-p|--print|-r)$/.test(w));
      const code = flag === -1 ? null : words[flag + 1];
      if (code !== undefined && code !== null) {
        const re = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(code)) !== null) {
          const lit = m[2] ?? '';
          if (/\s/.test(lit)) parseInto(lit, 'posix', ctx, bulk, via.concat(name));
        }
      }
      break;
    }
    if (name === 'wsl') {
      via.push(name);
      let i = 1;
      while (i < words.length) {
        const w = words[i] ?? '';
        if (w === '-e' || w === '--exec' || w === '--') {
          i++;
          break;
        }
        if (['-d', '-u', '--distribution', '--user', '--cd'].includes(w)) i += 2;
        else if (w.startsWith('-')) i++;
        else break;
      }
      words = words.slice(i);
      shell = 'posix';
      continue;
    }
    if (name === 'ssh') {
      const i = skipOptions(words, 1, new Set(['-p', '-i', '-l', '-o', '-F', '-J', '-L', '-R', '-D', '-b', '-c', '-E', '-e', '-m', '-O', '-Q', '-S', '-W', '-w', '-B']));
      const remote = words.slice(i + 1);
      if (remote.length > 0) parseInto(remote.join(' '), 'posix', ctx, bulk, via.concat('ssh'));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    if ((name === 'kubectl' || name === 'oc') && words.includes('exec') && words.includes('--')) {
      parseInto(words.slice(words.indexOf('--') + 1).join(' '), 'posix', ctx, bulk, via.concat(name));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    if ((name === 'docker' || name === 'podman') && (words[1] === 'exec' || words[1] === 'run')) {
      const i = skipOptions(words, 2, new Set(['-e', '-u', '-w', '--env', '--user', '--workdir', '-v', '--volume', '--name', '--entrypoint', '-p', '--network', '--env-file', '--platform', '--mount']));
      const inner = words.slice(i + 1);
      if (inner.length > 0) parseInto(inner.join(' '), 'posix', ctx, bulk, via.concat(name));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    if (name === 'eval' || name === 'invoke-expression' || name === 'iex') {
      parseInto(words.slice(1).join(' '), shell === 'posix' ? 'posix' : 'powershell', ctx, bulk, via.concat(name), true);
      words = [];
      break;
    }
    if (POSIX_SHELLS.has(name)) {
      let i = 1;
      let script: string | null = null;
      while (i < words.length) {
        const w = words[i] ?? '';
        if (w === '--') {
          i++;
          break;
        }
        if (/^-[A-Za-z]*c[A-Za-z]*$/.test(w) || w === '--command') {
          script = words[i + 1] ?? '';
          break;
        }
        if (w.startsWith('-') || w.startsWith('+')) {
          if (w === '-o' || w === '+o' || w === '--rcfile' || w === '--init-file') i += 2;
          else i++;
          continue;
        }
        break;
      }
      if (script !== null) {
        parseInto(script, 'posix', ctx, bulk, via.concat(name));
      } else if (i >= words.length && pipeIn) {
        inspectPipedScript(earlier, 'posix', ctx, bulk, via.concat(name));
      } else if ((words[i] ?? '').startsWith('<(')) {
        // a shell reading the output of a process substitution as its script (0.67.0), read as a pipe into it is
        readSubstitutedScript(words[i] ?? '', ctx, bulk, via.concat(name));
      }
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    if (PS_SHELLS.has(name)) {
      let i = 1;
      let script: string | null = null;
      while (i < words.length) {
        const w = words[i] ?? '';
        const lw = w.toLowerCase();
        if (!w.startsWith('-') && !w.startsWith('/')) {
          script = words.slice(i).join(' ');
          break;
        }
        if (lw === '-c' || (lw.startsWith('-co') && '-command'.startsWith(lw))) {
          script = words.slice(i + 1).join(' ');
          break;
        }
        if (lw === '-e' || lw === '-ec' || (lw.startsWith('-en') && '-encodedcommand'.startsWith(lw))) {
          const decoded = decodePowerShellBase64(words[i + 1] ?? '');
          if (decoded === null) ctx.opaque.push('PowerShell -EncodedCommand could not be decoded');
          else parseInto(decoded, 'powershell', ctx, bulk, via.concat(name));
          script = null;
          i = words.length;
          break;
        }
        if (lw === '-f' || (lw.startsWith('-fi') && '-file'.startsWith(lw))) {
          i = words.length;
          break;
        }
        if (['-executionpolicy', '-ex', '-ep', '-windowstyle', '-w', '-workingdirectory', '-wd', '-configurationname', '-outputformat', '-o', '-inputformat', '-if', '-psconsolefile', '-version', '-v', '-settingsfile'].includes(lw)) i += 2;
        else i++;
      }
      if (script !== null) parseInto(script, 'powershell', ctx, bulk, via.concat(name));
      else if (i >= words.length && pipeIn && words.length === 1) inspectPipedScript(earlier, 'powershell', ctx, bulk, via.concat(name));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    if (name === 'cmd') {
      const idx = words.findIndex((w, k) => k > 0 && /^\/[ck]$/i.test(w));
      if (idx !== -1) parseInto(words.slice(idx + 1).join(' '), 'cmd', ctx, bulk, via.concat('cmd'));
      else if (pipeIn) inspectPipedScript(earlier, 'cmd', ctx, bulk, via.concat('cmd'));
      emit(ctx, name, words.slice(1), redirects, shell, pipeIn, bulk, via);
      return;
    }
    break;
  }
  takeChdirs();
  if (words.length === 0) {
    if (redirects.length > 0) emit(ctx, '', [], redirects, shell, pipeIn, bulk, via);
    return;
  }
  let name = cmdName(words[0] ?? '');
  let args = words.slice(1);
  const glued = /^(del|erase|rd|rmdir|format)(\/.*)$/i.exec(words[0] ?? '');
  if (glued) {
    name = (glued[1] ?? '').toLowerCase();
    args = (glued[2] ?? '').split(/(?=\/)/).concat(args);
  }
  if (name === 'find') {
    for (let i = 0; i < args.length; i++) {
      const a = args[i] ?? '';
      if (a === '-exec' || a === '-execdir' || a === '-ok' || a === '-okdir') {
        let j = i + 1;
        while (j < args.length && args[j] !== ';' && args[j] !== '+') j++;
        const inner = args.slice(i + 1, j);
        if (inner.length > 0) handleStage(inner, [], false, shell, ctx, true, via.concat('find'), []);
        i = j;
      }
    }
  }
  if (name === 'git' && args.includes('-c')) {
    for (let i = 0; i < args.length; i++) {
      const v = args[i + 1] ?? '';
      if (args[i] === '-c' && /^alias\./i.test(v)) {
        const body = v.slice(v.indexOf('=') + 1).replace(/^!/, '');
        parseInto(body, 'posix', ctx, bulk, via.concat('git-alias'));
      }
    }
  }
  if (name.includes('$') || name.includes('`') || (shell === 'powershell' && /^@?\(/.test(words[0] ?? ''))) {
    ctx.opaque.push(`the command name is computed at run time (${words[0] ?? ''})`);
  }
  const word = words[0] ?? '';
  emit(ctx, name, args, redirects, shell, pipeIn, bulk, via, glued === null && /[\\/]/.test(word) && !/^[a-z]+:\/\//i.test(word) ? word : undefined);
}

/** True when the parser found this command only inside a string literal of a program in another language (`python -c`, `node -e`): a guess, not shell text. */
export function fromInterpreterText(c: SimpleCommand): boolean {
  return c.via.some((v) => INTERPRETERS.has(v.replace(/[\d.]+$/, '')));
}

/**
 * The options of a program that starts the command after them (0.70.0). `flags` are short options with no value,
 * `values` short options that take one (attached or the next word), `optional` short options whose value can only be
 * attached; `long` the long options, any unique prefix of which getopt_long takes. `digits`: `-5` is an option (nice's
 * old form). Sources: the macOS manuals of caffeinate, nice and stdbuf, and the util-linux and procps manuals of ionice,
 * chrt, taskset and watch (man7.org, read 8 Dec 2026).
 */
interface LauncherTable {
  readonly flags: string;
  readonly values: string;
  readonly optional?: string;
  readonly long: readonly { name: string; value: boolean }[];
  readonly digits?: boolean;
}

const HELP_LONG = [
  { name: 'help', value: false },
  { name: 'version', value: false },
] as const;

const WATCH: LauncherTable = {
  flags: 'bcCefgprtwxhv',
  values: 'nqs',
  optional: 'd',
  long: [
    { name: 'beep', value: false },
    { name: 'color', value: false },
    { name: 'no-color', value: false },
    { name: 'chgexit', value: false },
    { name: 'differences', value: false },
    { name: 'equexit', value: true },
    { name: 'errexit', value: false },
    { name: 'exec', value: false },
    { name: 'follow', value: false },
    { name: 'interval', value: true },
    { name: 'no-rerun', value: false },
    { name: 'no-title', value: false },
    { name: 'no-wrap', value: false },
    { name: 'precise', value: false },
    { name: 'shotsdir', value: true },
    ...HELP_LONG,
  ],
};

const LAUNCHERS: ReadonlyMap<string, LauncherTable> = new Map<string, LauncherTable>([
  ['nice', { flags: '', values: 'n', long: [{ name: 'adjustment', value: true }, ...HELP_LONG], digits: true }],
  [
    'ionice',
    {
      flags: 'thV',
      values: 'cnpPu',
      long: [
        { name: 'class', value: true },
        { name: 'classdata', value: true },
        { name: 'pid', value: true },
        { name: 'pgid', value: true },
        { name: 'uid', value: true },
        { name: 'ignore', value: false },
        ...HELP_LONG,
      ],
    },
  ],
  [
    'stdbuf',
    {
      flags: '',
      values: 'ioe',
      long: [
        { name: 'input', value: true },
        { name: 'output', value: true },
        { name: 'error', value: true },
        ...HELP_LONG,
      ],
    },
  ],
  ['caffeinate', { flags: 'dimsu', values: 'tw', long: [] }],
  ['watch', WATCH],
  [
    'chrt',
    {
      flags: 'ofrbideGORampvhV',
      values: 'TPDUX',
      long: [
        { name: 'other', value: false },
        { name: 'fifo', value: false },
        { name: 'rr', value: false },
        { name: 'batch', value: false },
        { name: 'idle', value: false },
        { name: 'deadline', value: false },
        { name: 'ext', value: false },
        { name: 'reclaim-grub', value: false },
        { name: 'deadline-overrun', value: false },
        { name: 'reset-on-fork', value: false },
        { name: 'all-tasks', value: false },
        { name: 'max', value: false },
        { name: 'pid', value: false },
        { name: 'verbose', value: false },
        { name: 'sched-runtime', value: true },
        { name: 'sched-period', value: true },
        { name: 'sched-deadline', value: true },
        { name: 'clamp-min', value: true },
        { name: 'clamp-max', value: true },
        ...HELP_LONG,
      ],
    },
  ],
  [
    'taskset',
    {
      flags: 'acphV',
      values: '',
      long: [{ name: 'all-tasks', value: false }, { name: 'cpu-list', value: false }, { name: 'pid', value: false }, ...HELP_LONG],
    },
  ],
]);

/** Reads the one option word at `i` (which starts with "-" and is not "--"): the next index, the options named, and the first unknown one. */
function launcherOption(words: readonly string[], i: number, table: LauncherTable): { next: number; seen: string[]; unknown: string | null } {
  const w = words[i] ?? '';
  const seen: string[] = [];
  if (w.startsWith('--')) {
    const bare = w.slice(2).split('=')[0] ?? '';
    const hits = table.long.filter((o) => o.name.startsWith(bare));
    const opt = hits.find((o) => o.name === bare) ?? (hits.length === 1 ? hits[0] : undefined);
    if (opt === undefined || bare === '') return { next: i + 1, seen, unknown: w };
    seen.push(opt.name);
    return { next: i + (opt.value && !w.includes('=') ? 2 : 1), seen, unknown: null };
  }
  if (table.digits === true && /^-\d+$/.test(w)) return { next: i + 1, seen, unknown: null };
  for (let k = 1; k < w.length; k++) {
    const c = w.charAt(k);
    seen.push(c);
    if (table.values.includes(c)) return { next: i + (k === w.length - 1 ? 2 : 1), seen, unknown: null };
    if ((table.optional ?? '').includes(c)) return { next: i + 1, seen, unknown: null };
    if (!table.flags.includes(c)) return { next: i + 1, seen, unknown: `-${c}` };
  }
  return { next: i + 1, seen, unknown: null };
}

/** Reads a launcher's options from words[1]: the index of the first word after them, the options named, the first unknown one. */
function launcherOptions(words: readonly string[], table: LauncherTable): { next: number; seen: string[]; unknown: string | null } {
  let i = 1;
  const seen: string[] = [];
  let unknown: string | null = null;
  while (i < words.length) {
    const w = words[i] ?? '';
    if (w === '--') return { next: i + 1, seen, unknown };
    if (!w.startsWith('-') || w === '-') break;
    const one = launcherOption(words, i, table);
    seen.push(...one.seen);
    unknown ??= one.unknown;
    i = one.next;
  }
  return { next: i, seen, unknown };
}

/** script(1)'s short options that take a value: util-linux `-c -E -B -I -O -T -m -o`, BSD and macOS `-t -T`. */
const SCRIPT_SHORT_VALUE = new Set(['c', 'E', 'B', 'I', 'O', 'T', 'm', 'o', 't']);

/** util-linux script(1)'s long options; `--timing` takes its file only after "=". */
const SCRIPT_LONG: readonly { name: string; value: boolean }[] = [
  { name: 'append', value: false },
  { name: 'command', value: true },
  { name: 'echo', value: true },
  { name: 'return', value: false },
  { name: 'flush', value: false },
  { name: 'force', value: false },
  { name: 'log-io', value: true },
  { name: 'log-in', value: true },
  { name: 'log-out', value: true },
  { name: 'log-timing', value: true },
  { name: 'logging-format', value: true },
  { name: 'output-limit', value: true },
  { name: 'quiet', value: false },
  { name: 'timing', value: false },
  { name: 'help', value: false },
  { name: 'version', value: false },
];

/**
 * The command a `script` line runs (0.64.0), read both ways where the two versions differ: shell text given with `-c`
 * or `--command` (util-linux); the words after the file name (BSD and macOS: `script [-aeFkqr] [-t time] [file
 * [command ...]]`), past a "--" there (util-linux: `script [options] [file] -- command`); and, when "--" ends the
 * options, every word after it (util-linux, no file). `-t` takes the next word only when it is a number (the BSD
 * interval; util-linux takes its file only attached). A long option may be any unique prefix of its name.
 */
function scriptCommand(words: readonly string[]): { texts: string[]; argvs: string[][] } {
  const texts: string[] = [];
  const argvs: string[][] = [];
  let i = 1;
  let dashes = false;
  while (i < words.length) {
    const w = words[i] ?? '';
    if (w === '--') {
      dashes = true;
      i++;
      break;
    }
    if (!w.startsWith('-') || w === '-') break;
    if (w.startsWith('--')) {
      const eq = w.indexOf('=');
      const bare = w.slice(2, eq === -1 ? undefined : eq);
      const hits = SCRIPT_LONG.filter((o) => o.name.startsWith(bare));
      const opt = hits.find((o) => o.name === bare) ?? (hits.length === 1 ? hits[0] : undefined);
      const takes = opt?.value === true && eq === -1;
      if (opt?.name === 'command') {
        const value = eq !== -1 ? w.slice(eq + 1) : words[i + 1];
        if (value !== undefined) texts.push(value);
      }
      i += takes ? 2 : 1;
      continue;
    }
    let step = 1;
    for (let k = 1; k < w.length; k++) {
      const c = w.charAt(k);
      if (!SCRIPT_SHORT_VALUE.has(c)) continue;
      const attached = w.slice(k + 1);
      let value: string | undefined;
      if (attached !== '') value = attached;
      else if (c !== 't' || /^\d+(\.\d+)?$/.test(words[i + 1] ?? '')) {
        value = words[i + 1];
        step = 2;
      }
      if (c === 'c' && value !== undefined) texts.push(value);
      break;
    }
    i += step;
  }
  const rest = words.slice(i);
  let after = rest.slice(1);
  if (after[0] === '--') after = after.slice(1);
  if (after.length > 0) argvs.push(after);
  if (dashes && rest.length > 0) argvs.push(rest);
  return { texts, argvs };
}

/** cmd's `if [/i] [not] <condition> <command>`: the index of the first word of the command (0.67.0). */
function cmdIfCondition(words: readonly string[]): number {
  let i = 1;
  if (/^\/i$/i.test(words[i] ?? '')) i++;
  if (/^not$/i.test(words[i] ?? '')) i++;
  const w = (words[i] ?? '').toLowerCase();
  if (w === 'exist' || w === 'errorlevel' || w === 'defined' || w === 'cmdextversion') return i + 2;
  if (/^(==|equ|neq|lss|leq|gtr|geq)$/i.test(words[i + 1] ?? '')) return i + 3;
  return i + 1;
}

/** The string xargs replaces in the command's words (0.67.0), from its options, or null when it only appends. */
function xargsReplace(options: readonly string[]): string | null {
  for (let k = 0; k < options.length; k++) {
    const o = options[k] ?? '';
    if (o === '-I' || o === '-J') return options[k + 1] ?? '{}';
    if (/^-[IJ]./.test(o)) return o.slice(2);
    if (o === '-i' || o === '--replace') return '{}';
    if (o.startsWith('-i')) return o.slice(2);
    if (o.startsWith('--replace=')) return o.slice('--replace='.length);
  }
  return null;
}

/** Programs read as running a command in a session or pseudo-terminal of their own (0.67.0). */
const SESSION_RUNNERS = new Set(['tmux', 'screen', 'expect', 'socat']);

interface WrapperRead {
  /** Shell text the program runs. */
  texts: string[];
  /** Programs with their arguments the program starts directly. */
  argvs: string[][];
}

/** tmux's commands, by full name, with their short options that take a value (from the tmux manual, 0.67.0). */
const TMUX_VALUES: Readonly<Record<string, string>> = {
  'new-session': 'cefFnstxy',
  'new-window': 'ceFnt',
  'split-window': 'ceFlpt',
  'respawn-pane': 'cet',
  'respawn-window': 'cet',
  'run-shell': 'cdt',
  'display-popup': 'bcdehsStTwxy',
  'pipe-pane': 't',
  'if-shell': 't',
  'send-keys': 'cNt',
};
const TMUX_ALIASES: Readonly<Record<string, string>> = { new: 'new-session', neww: 'new-window', splitw: 'split-window', respawnp: 'respawn-pane', respawnw: 'respawn-window', run: 'run-shell', popup: 'display-popup', pipep: 'pipe-pane', if: 'if-shell', send: 'send-keys' };
/** Key names send-keys reads as keys, not as text to type. */
const TMUX_KEY = /^(Enter|KPEnter|Escape|Tab|BTab|Space|BSpace|Up|Down|Left|Right|Home|End|NPage|PPage|PageUp|PageDown|PgUp|PgDn|IC|DC|F\d{1,2}|[CMS]-.+|\^.)$/i;

/**
 * The commands a tmux line runs (0.67.0): the shell command of new-session, new-window, split-window, respawn-pane,
 * respawn-window, display-popup, run-shell, pipe-pane and if-shell, the text send-keys types (key names left out), and
 * the shell command of the global `-c`. Commands joined by ";" are each read.
 */
function tmuxCommands(words: readonly string[]): WrapperRead {
  const texts: string[] = [];
  let i = 1;
  while (i < words.length) {
    const w = words[i] ?? '';
    if (w === '--') {
      i++;
      break;
    }
    if (!w.startsWith('-') || w === '-') break;
    let step = 1;
    for (let k = 1; k < w.length; k++) {
      const c = w.charAt(k);
      if (!'LSfTc'.includes(c)) continue;
      const attached = w.slice(k + 1);
      const value = attached !== '' ? attached : words[i + 1];
      if (attached === '') step = 2;
      if (c === 'c' && value !== undefined) texts.push(value);
      break;
    }
    i += step;
  }
  const rest = words.slice(i);
  const commands: string[][] = [[]];
  for (const w of rest) {
    if (w === ';') commands.push([]);
    else commands[commands.length - 1]?.push(w);
  }
  for (const cmd of commands) {
    const full = TMUX_ALIASES[cmd[0] ?? ''] ?? cmd[0] ?? '';
    const values = TMUX_VALUES[full];
    if (values === undefined) continue;
    const flags = new Set<string>();
    let j = 1;
    while (j < cmd.length) {
      const w = cmd[j] ?? '';
      if (w === '--') {
        j++;
        break;
      }
      if (!w.startsWith('-') || w === '-') break;
      let step = 1;
      for (let k = 1; k < w.length; k++) {
        const c = w.charAt(k);
        flags.add(c);
        if (!values.includes(c)) continue;
        if (k === w.length - 1) step = 2;
        break;
      }
      j += step;
    }
    const args = cmd.slice(j);
    if (args.length === 0) continue;
    if (full === 'send-keys') {
      if (!flags.has('H') && !flags.has('X')) texts.push(args.filter((a) => flags.has('l') || !TMUX_KEY.test(a)).join(' '));
    } else if (full === 'run-shell') {
      if (!flags.has('C')) texts.push(args[0] ?? '');
    } else if (full === 'if-shell') {
      if (!flags.has('F')) texts.push(args[0] ?? '');
    } else if (full === 'pipe-pane') {
      texts.push(args[0] ?? '');
    } else {
      texts.push(args.join(' '));
    }
  }
  return { texts, argvs: [] };
}

/**
 * The command a screen line runs (0.67.0): the program and its arguments after the options (`screen -dm cmd ...`),
 * unless the line only reattaches or lists; the text `-X stuff` types; and the program `-X screen` starts.
 */
function screenCommand(words: readonly string[]): WrapperRead {
  let i = 1;
  let attach = false;
  while (i < words.length) {
    const w = words[i] ?? '';
    if (!w.startsWith('-') || w === '-') break;
    if (w === '-X') {
      const rest = words.slice(i + 1);
      if (rest[0] === 'stuff') return { texts: [rest.slice(1).join(' ').replace(/\\n|\\r|\^M|\^J/g, '\n')], argvs: [] };
      if (rest[0] === 'screen') return { texts: [], argvs: rest.length > 1 ? [rest.slice(1)] : [] };
      return { texts: [], argvs: [] };
    }
    if (['-ls', '-list', '-wipe', '-version', '-help', '-v', '-Q'].includes(w)) return { texts: [], argvs: [] };
    if (w === '-Logfile') {
      i += 2;
      continue;
    }
    let step = 1;
    for (let k = 1; k < w.length; k++) {
      const c = w.charAt(k);
      if ('rRx'.includes(c)) attach = true;
      if (!'cehpSstT'.includes(c)) continue;
      if (k === w.length - 1) step = 2;
      break;
    }
    i += step;
  }
  const argv = words.slice(i);
  return { texts: [], argvs: !attach && argv.length > 0 ? [argv] : [] };
}

/**
 * What an expect line runs (0.67.0): in the script of each `-c`, the program of every `spawn` (past its options), and
 * the command of every `exec` and `system`; Tcl's braces are read as quotes. A script file is not read.
 */
function expectCommands(words: readonly string[]): WrapperRead {
  const texts: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const w = words[i] ?? '';
    if (!w.startsWith('-')) break;
    if (w !== '-c') continue;
    const script = (words[i + 1] ?? '').replace(/[{}]/g, "'");
    i++;
    for (const line of script.split(/[;\n]/)) {
      const m = /^\s*(spawn|exec|system)\s+(.*)$/s.exec(line);
      if (m === null) continue;
      let body = m[2] ?? '';
      if (m[1] === 'spawn') body = body.replace(/^(?:\s*-(?:noecho|console|nottycopy|nottyinit|pty|open|leaveopen)\b|\s*-ignore\s+\S+)*/, '');
      texts.push(body);
    }
  }
  return { texts, argvs: [] };
}

/** What a socat line runs (0.67.0): the program of an `EXEC:` address and the shell command of a `SYSTEM:` one. */
function socatCommands(words: readonly string[]): WrapperRead {
  const texts: string[] = [];
  const argvs: string[][] = [];
  for (const w of words.slice(1)) {
    const m = /^(exec|system):([^,]*)/i.exec(w);
    if (m === null) continue;
    const body = m[2] ?? '';
    if ((m[1] ?? '').toLowerCase() === 'system') texts.push(body);
    else {
      const argv = body.split(/\s+/).filter((x) => x !== '');
      if (argv.length > 0) argvs.push(argv);
    }
  }
  return { texts, argvs };
}

/** Start-Process's parameters that take a value (any unique prefix is accepted, as PowerShell does). */
const START_PROCESS_VALUES = ['filepath', 'argumentlist', 'args', 'workingdirectory', 'verb', 'windowstyle', 'credential', 'redirectstandardinput', 'redirectstandardoutput', 'redirectstandarderror', 'environment'];
const START_PROCESS_SWITCHES = ['wait', 'passthru', 'nonewwindow', 'loaduserprofile', 'usenewenvironment', 'whatif', 'confirm'];

/**
 * The program and arguments a Start-Process line starts (0.67.0): `-FilePath` or the first positional word, with the
 * words of `-ArgumentList` (or the second positional word) split at commas and spaces, as the program's command line
 * is split. Null when no program is named.
 */
function startProcessArgv(words: readonly string[]): string[] | null {
  let file: string | undefined;
  const args: string[] = [];
  const positional: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const w = words[i] ?? '';
    if (!w.startsWith('-') || w.length < 2) {
      positional.push(w);
      continue;
    }
    const bare = w.slice(1).toLowerCase().replace(/:.*$/, '');
    const attached = w.includes(':') ? w.slice(w.indexOf(':') + 1) : undefined;
    const hits = START_PROCESS_VALUES.filter((p) => p.startsWith(bare));
    const exact = START_PROCESS_VALUES.includes(bare) ? bare : hits.length === 1 ? hits[0] : undefined;
    if (exact === undefined) {
      if (!START_PROCESS_SWITCHES.some((p) => p.startsWith(bare))) positional.push(w);
      continue;
    }
    const value = attached ?? words[i + 1];
    if (attached === undefined) i++;
    if (value === undefined) continue;
    if (exact === 'filepath') file = value;
    else if (exact === 'argumentlist' || exact === 'args') args.push(value);
  }
  if (file === undefined) file = positional.shift();
  if (args.length === 0 && positional.length > 0) args.push(...positional);
  if (file === undefined) return null;
  return [file, ...args.flatMap((a) => a.split(/[\s,]+/)).filter((a) => a !== '')];
}

/**
 * The script a shell reads from a process substitution, `bash <(...)` or `source <(...)` (0.67.0): read as the text the
 * inner command prints when it is a printer. Any other inner command is left to the guards that judge it.
 */
function readSubstitutedScript(word: string, ctx: Ctx, bulk: boolean, via: string[]): void {
  const inner = word.slice(2, word.endsWith(')') ? -1 : undefined);
  const scratch: Ctx = { ...ctx, out: [], opaque: [] };
  parseInto(inner, 'posix', scratch, bulk, []);
  const sources = scratch.out.filter((c) => !c.via.some((v) => v === 'find'));
  if (sources.length > 0 && sources.every((c) => PRINTERS.has(c.name))) inspectPipedScript(sources, 'posix', ctx, bulk, via);
}

const INTERPRETERS = new Set(['python', 'python3', 'py', 'node', 'nodejs', 'perl', 'ruby', 'php', 'bun', 'deno', 'lua', 'Rscript', 'osascript']);

const PRINTERS = new Set(['echo', 'printf', 'write-output', 'write-host', 'print']);

function inspectPipedScript(earlier: SimpleCommand[], shell: ShellKind, ctx: Ctx, bulk: boolean, via: string[]): void {
  const sources = earlier.filter((c) => !c.via.some((v) => v === 'find'));
  if (sources.length === 0) {
    ctx.opaque.push('a shell reads commands from a pipe whose source is not visible');
    return;
  }
  for (const src of sources) {
    if (PRINTERS.has(src.name)) {
      const text = src.args.filter((a) => !/^-[neE]+$/.test(a)).join(' ').replace(/\\n/g, '\n');
      parseInto(text, shell, ctx, bulk, via);
    } else {
      ctx.opaque.push(`a shell runs commands piped from '${src.name}', whose output is not visible before it runs`);
    }
  }
}

export function parseCommand(text: string, shell: ShellKind = 'posix'): ParsedCommand {
  const ctx: Ctx = { depth: 0, vars: new Map<string, string>(), aliases: new Map<string, string>(), out: [], opaque: [], whole: new Set<string>(), loose: new Set<string>(), at: START, pushed: [] };
  parseInto(text, shell, ctx, false, []);
  return remember({ text, shell, commands: ctx.out, opaque: ctx.opaque }, ctx);
}

/** For each parse, the words the shell passes as one word whatever their variables hold (0.70.0). */
const ONE_WORD = new WeakMap<ParsedCommand, ReadonlySet<string>>();

function remember(parsed: ParsedCommand, ctx: Ctx): ParsedCommand {
  const one = new Set<string>();
  for (const w of ctx.whole) if (!ctx.loose.has(w)) one.add(w);
  ONE_WORD.set(parsed, one);
  return parsed;
}

/**
 * Whether the shell passes `word` (an argument of a command of `parsed`) on as exactly one word, whatever its variables
 * and substitutions hold (0.70.0): POSIX text where each of them is inside double quotes and none is "$@" or an
 * array's [@], and no other place in the line has the same word unquoted. False when not known, so a caller asks.
 */
export function oneWordAtRunTime(parsed: ParsedCommand | null | undefined, word: string): boolean {
  if (parsed === null || parsed === undefined || parsed.shell !== 'posix') return false;
  return ONE_WORD.get(parsed)?.has(word) === true;
}

/**
 * `parseCommand`, reading a variable as its value only where the line shows the shell uses that value (0.67.0): one
 * plain assignment earlier in the same shell text, the only time the line names that variable, to a value passed on as
 * one unchanged word, in a line with nothing that can set a variable without naming it (`eval`, `source`, `declare`,
 * `export`, `read`, `printf -v`, `IFS` and the like). Every other variable stays as written (`$X`), so a guard can see
 * the word is built at run time. PowerShell variables always stay as written. For the guards that must not read a
 * value the shell may not use; `parseCommand` keeps its reading for the rest.
 */
export function parseSettled(text: string, shell: ShellKind = 'posix'): ParsedCommand {
  const settled: Settled = { text, poisoned: SETS_VARIABLES.test(text), vars: new Map<string, string>() };
  const ctx: Ctx = { depth: 0, vars: new Map<string, string>(), aliases: new Map<string, string>(), out: [], opaque: [], whole: new Set<string>(), loose: new Set<string>(), settled, at: START, pushed: [] };
  parseInto(text, shell, ctx, false, []);
  return remember({ text, shell, commands: ctx.out, opaque: ctx.opaque }, ctx);
}
