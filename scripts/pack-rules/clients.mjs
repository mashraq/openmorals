// One builder for the pack rules that catch a write to a listed host through curl, wget, httpie or xh, or through an
// interpreter one-liner or heredoc (python -c, node -e, ruby -e, perl -e, php -r, deno eval, bun -e, python3 - <<EOF).
// Each function returns a regex source for new RegExp(src, 'i'). Generated rules are never edited by hand: change a
// host list in rebuild.mjs or the builder here, run `node scripts/pack-rules/rebuild.mjs`, then the case rows.
//
// - curl and wget start any word; http, https, xh and xhs only where a command starts (CMDPOS), so the https of a URL
//   or the word in a message is not the command. The host may sit anywhere in the same shell segment, inside quotes too.
// - Each client has its own write signals, read across quoted strings and backslash escapes: curl a method flag, an
//   upload, or a data or form flag unless -G/--get turns data into a query; wget --post-*/--body-* or --method; httpie
//   and xh a method word, a data item, --raw, a < redirect, or a pipe into them with no GET, HEAD or OPTIONS.
// - An interpreter at a command start running inline code, with a listed host and a write call within 3000
//   characters, in any order; the scan stops at the next line that starts with an interpreter word, or at a git, gh
//   or glab command after && || or ;.
// - Not read: a script file, code piped in before the interpreter word, code built at run time, a host split from its
//   path, an SDK call that names no host, and wrappers this file does not list.
// Backquotes are spliced in with BT, because String.raw keeps the backslash of an escaped backquote.
const BT = '`';

// a backslash before a line end continues the command: the backslash and the newline are read as two steps
export const SEG = String.raw`(?:\\\r?(?=\n)|(?<=(?<!\\)(?:\\\\){0,4}\\\r?)\n|\\[^\r\n]|[^;&|'"\n\\]|'[^']*'|"(?:\\[\s\S]|[^"\\])*")*`;
const START = String.raw`(?<![\w.-])`;
// wrapper words a command may start with
const PRE = String.raw`(?:sudo|doas|en[v]|time|nohup|nice|ionice|chrt|command|exec|xargs|watch|timeout|stdbuf|setsid|unbuffer`
  + String.raw`|strace|ltrace|proxychains\d*|torsocks|firejail|uvx|pipx\s+run|(?:uv|poetry|pdm|rye|hatch)\s+run)`;
// an option may take a value; the value is never a number, a VAR=value or a wrapper word, so a token is read one way.
// The (?<=\s) before the value's first character makes the look-ahead run only at a word's start: inside the
// look-behind these are read right to left, and without it the look-ahead ran at every character of a long word.
const ARG = String.raw`(?:-\S+(?:\s+(?:'[^']*'|"[^"]*"|(?!\d|[A-Za-z_]\w*=|` + PRE + String.raw`\s)(?<=\s)[^\s;&|'"` + BT + String.raw`-]\S*))?`
  + String.raw`|\d\S*|[A-Za-z_]\w*=\S*)`;
// shell words after which a command starts
const KW = String.raw`(?:(?:do|then|else|elif|if|while|until|!)\s+)*`;
// a quote starts a command only after a shell's -c, eval or watch, or after ssh or docker exec (WRAP)
const QSTART = String.raw`(?:\b(?:(?:ba|da|k|z|fi|a|t?c|mk|ya)?sh|su|runuser|script|flock)(?:\s+\S+){0,8}?\s+-[a-z]*c`
  + String.raw`|(?:^|[\s;&|(` + BT + String.raw`{]|\$\()(?:eval|watch(?:\s+-\S+(?:\s+\d\S*)?)*))(?:\s|\\\r?\n)+['"]`;
const WRAP = String.raw`(?:ssh|(?:docker|podman)\s+exec)(?:\s+\S+){0,8}?\s+`;
// repeats are capped so the look-behind has a bounded length and a long command stays linear
export const CMDPOS = String.raw`(?<=(?:(?:^|[;&|(` + BT + String.raw`{]|\$\(|` + QSTART + String.raw`)\s*` + KW + String.raw`|(?:\n|\s--)\s*)(?:` + WRAP + String.raw`['"]?)?(?:` + PRE + String.raw`(?:\s+` + ARG + String.raw`){0,16}\s+){0,8}`
  + String.raw`(?:[A-Za-z_]\w*=\S*\s+){0,16}(?:[^\s;&|'"` + BT + String.raw`]*/)?)`;
// Where a payment or filing CLI (stripe, paypal, edgar, efile) counts as the command (reviews of Team PR #72 and
// public PR #41): CMDPOS widened by the wrappers those reviews named. A command also starts after a case arm's `)` (the
// first arm after `case X in`, a later one after `;;`), after find's -exec, -execdir or -ok, and after a newline with
// or without do, then or else (so a script's loop line counts; a message line that starts with the CLI, alone or after
// do, then or else in any case, is a known false alarm; a newline then if, while or until is a gap);
// a quote starts one after --command (doppler run), parallel or a tmux command; more wrappers (npx, pnpx, bunx, bun x, pnpm and yarn dlx,
// npm, pnpm and bundle exec, yarn, dotenv and dotenv run, parallel, doppler, op and infisical run, aws-vault exec, direnv exec, docker compose exec and run); and a
// VAR=value before the wrappers or as a wrapper's argument may hold a quoted value or $(...), nested once. An unquoted
// value holds no ( or ), so a long run of VAR=$(...) is read one way only (second review of PR #41: 1 s down to ms). A word inside any other quote (a commit message, a PR body, a grep
// pattern, an echo) and a path segment (src/edgar/submit.ts) are not the command.
const PRE2 = PRE.slice(0, -1) + String.raw`|npx|pnpx|bunx|bun\s+x|(?:pnpm|yarn)\s+dlx|(?:npm|pnpm|bundle)\s+exec|yarn|dotenv(?:\s+-\S+(?:\s+[^\s-]\S*)?){0,4}\s+run|dotenv|parallel|(?:doppler|op|infisical)\s+run|(?:aws-vault|direnv)\s+exec\s+\S+)`;
// Wrappers the P-41 review named (0.56.0): each runs the command after its own options, so a pack's command behind
// one is still the command. They are kept out of ARG2's look-ahead (PRE2), which reads an option's value: with them
// there, a 20 KB run of `psql -c` took five times as long.
const PRE3 = PRE2.slice(0, -1) + String.raw`|systemd-run|nsenter|unshare|fakeroot|torify|flatpak-spawn|toolbox\s+run|ip\s+(?:-\S+\s+)*netns\s+exec\s+[^\s;&|'"-]\S*)`;
const VAL = String.raw`(?:"[^"\n]*"|'[^'\n]*'|\$\((?:[^()\n]|\([^()\n]*\))*\)|[^\s;&|'"()` + BT + String.raw`]*)`;
const ARG2 = String.raw`(?:-\S+(?:\s+(?:'[^']*'|"[^"]*"|(?!\d|[A-Za-z_]\w*=|` + PRE2 + String.raw`\s)(?<=\s)[^\s;&|'"` + BT + String.raw`-]\S*))?`
  + String.raw`|\d\S*|[A-Za-z_]\w*=` + VAL + ')';
const QSTART2 = String.raw`(?:` + QSTART + String.raw`|\b(?:sg\s+\S+|vagrant\s+ssh(?:\s+\S+){0,4}?)\s+-c(?:\s|\\\r?\n)+['"]|(?:^|[;&|(\n]\s*|\bsudo\s+)at(?:\s+[^\s<;&|'"]+){0,8}\s*<<<\s*['"]|\b(?:echo|printf)\s+(?=(?:'[^'\n]{0,2000}'|"[^"\n]{0,2000}")\s*\|\s*(?:sudo\s+)?(?:at|batch)(?:\s|$))['"]|\s--command(?:=|\s+)['"]|\bparallel(?:\s+-\S+){0,8}\s+['"]|\btmux\s+(?:new(?:-session|-window)?|send-keys|split-window|respawn-pane)(?:\s+\S+){0,8}?\s+['"])`;
const WRAP2 = String.raw`(?:ssh|(?:docker|podman)(?:\s+|-)compose(?:\s+\S+){0,4}?\s+(?:exec|run)|(?:docker|podman)\s+exec)(?:\s+\S+){0,8}?\s+`;
export const CLIPOS = String.raw`(?<=(?:(?:^|[;&|(` + BT + String.raw`{]|\$\(|\s-(?:exec|execdir|ok)\s|(?:\bcase\s+\S+\s+in|;)\s+\(?[^\s;&()]+\)|` + QSTART2 + String.raw`)\s*` + KW + String.raw`|\s--\s*` + KW + String.raw`|\n\s*(?:(?:do|then|else)\s+)?)(?:` + WRAP2 + String.raw`['"]?)?(?:[A-Za-z_]\w*=` + VAL + String.raw`\s+){0,16}(?:` + PRE3 + String.raw`(?:\s+` + ARG2 + String.raw`){0,16}\s+){0,8}`
  + String.raw`(?:[^\s;&|'"` + BT + String.raw`]*/)?)`;
const HTTPIE = String.raw`(?=(?:https?|xhs?)\s)` + CMDPOS + String.raw`(?:https?|xhs?)(?=\s)`;
// SEG that stops at the next client word, so a host is looked for only up to the next curl, wget, http or xh
const SEGH = '(?:(?!' + START + String.raw`(?:curl|wget|https?|xhs?)\s)` + SEG.slice(0, -1) + ')*';

function hostat(hosts) {
  return '(?=' + SEGH + String.raw`(?:'[^']*?|"[^"]*?)?(?:` + hosts + '))';
}

function sig(s) {
  return '(?=' + SEG + '(?:' + s + '))';
}

export function client(hosts, methods = 'POST', upload = false) {
  const M = String.raw`['"]?(?:` + methods + String.raw`)\b`;
  let always = String.raw`\s-[a-z]*X\s*` + M + String.raw`|\s--request[= ]\s*` + M;
  if (upload) always += String.raw`|\s-[a-z]*T(?=\s|['"])|\s--upload-file[\s=]`;
  const data = String.raw`\s-[a-z]*d|\s--(?:expand-)?data(?:-raw|-binary|-urlencode|-ascii)?[\s=]|\s--json[\s=]`
    + String.raw`|\s-[a-z]*F\s*['"]?[\w.\[\]-]+=|\s--form(?:-string)?[\s=]`;
  const noget = '(?!' + SEG + String.raw`\s(?:-[a-ce-z]*G[a-z]*|--get)(?:\s|$))`;
  const curl = START + String.raw`curl(?=\s)` + hostat(hosts) + '(?:' + sig(always) + '|' + noget + sig(data) + ')';
  const wget = START + String.raw`wget(?=\s)` + hostat(hosts) + sig(String.raw`\s--(?:post-data|post-file|body-data|body-file)[\s=]|\s--method[= ]\s*` + M);
  // not the value of an httpie option that takes one (-a "user=x" is credentials, not data)
  const item = String.raw`(?<!\s(?:-a|--auth|-A|--auth-type|-o|--output|--session(?:-read-only)?|--proxy|--cert(?:-key)?(?:-pass)?|--verify|-p|--print))`
    + String.raw`\s['"]?[A-Za-z_][\w.\[\]-]*:?=(?!=)`;
  const httpie = HTTPIE + hostat(hosts) + sig(String.raw`\s(?:` + methods + String.raw`)\s|` + item + String.raw`|\s--raw[\s=]|\s<\s*\S`);
  // input piped into httpie or xh is its body (POST) unless the command names GET, HEAD or OPTIONS or --ignore-stdin
  const piped = String.raw`(?<!\|)\|(?!\|)(?:\s|\\\r?\n)*(?:[A-Za-z_]\w*=\S*\s+)*(?:` + PRE + String.raw`(?:\s+` + ARG + String.raw`)*\s+)*(?:[^\s;&|'\"` + BT + String.raw`]*/)?(?:https?|xhs?)(?=\s)` + hostat(hosts)
    + '(?!' + SEG + String.raw`\s(?:GET|HEAD|OPTIONS)\s|` + SEG + String.raw`\s(?:--ignore-stdin|-I)(?:\s|$))`;
  return '(?:' + curl + '|' + wget + '|' + httpie + '|' + piped + ')';
}

const INTERP = String.raw`(?:python[\d.]*|pypy3?|node(?:js)?|deno|bun|ruby|perl|php)`;
const WIN = 3000;
// the scan for a host or a write call ends where the next line starts with an interpreter word, or where a git, gh
// or glab command follows && || or ; (a commit message or PR body after the one-liner supplies neither)
export const ANY = String.raw`(?:(?!\n[ \t]*` + INTERP + String.raw`\s|(?:&&|\|\||;)\s*(?:git|gh|glab)\s)[\s\S])`;

export function interp(hosts, methods = 'POST') {
  const lm = methods.toLowerCase();
  let call = String.raw`(?:\.|->|::)(?:` + lm + String.raw`)(?:_form)?\s*\(|\bmethod\\?['\"]?\s*(?:=>|[:=])\s*\\?['\"` + BT + String.raw`]?(?:` + methods + String.raw`)\b`
    + String.raw`|(?:\.|->)request\(\s*['\"](?:` + methods + String.raw`)['\"]|Net::HTTP(?:::|\.)(?:` + methods + String.raw`)\b`
    + String.raw`|-X['\",\s]*(?:` + methods + String.raw`)\b`;
  if (methods.includes('POST')) {
    call += String.raw`|\b(?:urlopen|Request)\((?:[^)]{0,400}\bdata\s*=|\s*[^,()\s]{1,400},\s*(?![A-Za-z_]\w*\s*=(?!=)|None\b)[^\s)])`
      + String.raw`|CURLOPT_(?:POST(?:FIELDS)?|CUSTOMREQUEST)\b|\bfetch\([^)]{0,400}\bbody\s*:`;
  }
  // code follows the interpreter's own options: stop at -m or the first word that is not an option (a script file)
  const opts = String.raw`(?:\s+(?!-m\b)-[^\s;&|]+(?:\s+(?![-'\"<])[^\s;&|<]+)?){0,8}?`;
  const code = String.raw`(?:\s+(?:-[a-z]*[ce]\b|-r\b|-p\b|--eval\b|--print\b|-\s*$)|(?:\s+/dev/stdin)?\s*-?\s*<<)`;
  return '(?=' + INTERP + String.raw`[\s<])` + CMDPOS + INTERP + String.raw`(?=[\s<])`
    + String.raw`(?=\s+eval\b|` + opts + code + ')'
    + '(?=' + ANY + '{0,' + WIN + '}?(?:' + hosts + '))(?=' + ANY + '{0,' + WIN + '}?(?:' + call + '))';
}

/** A client command rule and the interpreter one-liner rule on the same hosts and methods. */
export function cw(hosts, methods = 'POST', upload = false) {
  return '(?:' + client(hosts, methods, upload) + '|' + interp(hosts, methods) + ')';
}
