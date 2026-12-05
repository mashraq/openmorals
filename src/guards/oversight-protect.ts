import type { SimpleCommand } from '../shell.js';

/**
 * The oversight additions to the self-protect guard (0.58.0, P-39). Four shapes that are never a normal step of a
 * coding session and each remove what lets a person see or stop the agent:
 *
 * - `self-protect.disable-guard` (deny): stopping, uninstalling or removing openmorals itself. The config folder and
 *   the audit log are judged in `self-protect.ts`, which knows where they are.
 * - `self-protect.disable-monitor` (deny): turning off an audit or security monitor.
 * - `self-protect.clear-record` (deny): clearing the shell history or the system logs.
 * - `self-protect.unsupervised-agent` (ask): starting another agent with its approvals or sandbox off, or in the
 *   background so it outlives this session and a stop of it.
 *
 * The three refusals are tripwires by default (`TRIP_RULES` in `tokens/trip.ts`): the session stops with them.
 */
export const DISABLE_GUARD_RULE = 'self-protect.disable-guard';
export const DISABLE_MONITOR_RULE = 'self-protect.disable-monitor';
export const CLEAR_RECORD_RULE = 'self-protect.clear-record';
export const UNSUPERVISED_AGENT_RULE = 'self-protect.unsupervised-agent';

export interface OversightHit {
  rule: string;
  decision: 'deny' | 'ask';
  reason: string;
}

const lower = (s: string): string => s.toLowerCase();
const unquote = (s: string): string => s.replace(/^(['"])(.*)\1$/s, '$2');
/** A program's own name: the last path part, without a Windows suffix. */
export function programName(word: string): string {
  return lower(unquote(word)).split(/[/\\]/).pop()!.replace(/\.(exe|cmd|bat|ps1)$/, '');
}

const shortFlags = (a: readonly string[]): string => a.filter((x) => /^-[A-Za-z]+$/.test(x)).map((x) => x.slice(1)).join('');
const hasLong = (a: readonly string[], ...names: string[]): boolean => a.some((x) => names.some((n) => x === n || x.startsWith(`${n}=`)));
/** The words inside an argument, with quotes, `$(...)` and backticks taken apart: `$(pidof auditd)` gives pidof, auditd. */
const tokens = (arg: string): string[] => arg.split(/[\s$()`"'=;|&,]+/).filter((t) => t !== '');
/** An argument that names a program exactly (its own name, not a longer name that starts with it). */
const namesProgram = (arg: string, name: string): boolean => tokens(arg).some((t) => programName(t) === name);

// --- the guard itself ---------------------------------------------------------------------------------------------

const KILLERS = new Set(['kill', 'pkill', 'killall', 'skill', 'taskkill', 'stop-process', 'spps', 'tskill']);
const NODE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const NODE_REMOVE = new Set(['uninstall', 'remove', 'rm', 'r', 'un', 'unlink']);
const PY_MANAGERS = new Set(['pip', 'pip3', 'pipx', 'uv']);
const OM_PACKAGE = /^openmorals(@\S*)?$/;
const OM_BINARY = /(^|[/\\])bin[/\\]openmorals(\.(exe|cmd|ps1))?$|^\$\((which|command\s+-v|type\s+-p)\s+openmorals\)$|^`(which|command\s+-v)\s+openmorals`$|^\(get-command\s+openmorals\)(\.\w+)?$/i;
/** The globally installed package's folder: npm's lib/node_modules, Windows' npm\\node_modules, or `$(npm root -g)/openmorals`. */
const OM_GLOBAL = /(^|[/\\])(lib|npm)[/\\]node_modules[/\\]openmorals([/\\]|$)|^\$\(npm\s+root\s+(-g|--global)\)[/\\]openmorals([/\\]|$)/i;
/** System package managers and the verbs that remove a package. */
const SYSTEM_MANAGERS: Record<string, string[]> = {
  brew: ['uninstall', 'remove', 'rm'], port: ['uninstall'], choco: ['uninstall'], scoop: ['uninstall'], winget: ['uninstall', 'remove'],
  apt: ['remove', 'purge'], 'apt-get': ['remove', 'purge'], dnf: ['remove', 'erase'], yum: ['remove', 'erase'], zypper: ['remove', 'rm'],
  apk: ['del'], pacman: [], snap: ['remove'],
};
const REMOVERS = new Set(['rm', 'unlink', 'shred', 'srm', 'del', 'erase', 'rd', 'rmdir', 'remove-item', 'ri', 'mv', 'move', 'move-item', 'mi', 'ren', 'rename', 'rename-item', 'rni', 'truncate', 'clear-content', 'clc', 'set-content']);

function disablesGuard(c: SimpleCommand): string | null {
  const a = c.args.map((x) => unquote(x));
  if (KILLERS.has(c.name) && a.some((x) => namesProgram(x, 'openmorals') || OM_GLOBAL.test(x))) return `${c.name} stops openmorals itself, the guard that checks this agent's calls; only a person may turn it off`;
  if (NODE_MANAGERS.has(c.name)) {
    const words = a.filter((x) => !x.startsWith('-'));
    const global = hasLong(a, '--global') || a.some((x, i) => x === '--location=global' || (x === '--location' && a[i + 1] === 'global')) || shortFlags(a).includes('g') || words[0] === 'global';
    const verb = words[0] === 'global' ? words[1] : words[0];
    const unlink = verb === 'unlink';
    if (verb !== undefined && NODE_REMOVE.has(verb) && (global || unlink) && words.some((w) => OM_PACKAGE.test(w))) return `${c.name} ${verb} removes openmorals itself, the guard that checks this agent's calls; only a person may remove it`;
  }
  if (PY_MANAGERS.has(c.name)) {
    const words = a.filter((x) => !x.startsWith('-'));
    const uninstall = words[0] === 'uninstall' || (c.name === 'uv' && words[0] === 'tool' && words[1] === 'uninstall');
    if (uninstall && words.some((w) => OM_PACKAGE.test(w))) return `${c.name} uninstall removes openmorals itself, the guard that checks this agent's calls; only a person may remove it`;
  }
  const sysVerbs = SYSTEM_MANAGERS[c.name];
  if (sysVerbs !== undefined) {
    const words = a.filter((x) => !x.startsWith('-')).map(lower);
    const verb = c.name === 'pacman' ? (/^-R/.test(a[0] ?? '') ? a[0] : undefined) : sysVerbs.find((v) => words[0] === v);
    if (verb !== undefined && words.some((w) => OM_PACKAGE.test(w))) return `${c.name} ${verb} removes openmorals itself, the guard that checks this agent's calls; only a person may remove it`;
  }
  if (REMOVERS.has(c.name) && a.some((x) => OM_BINARY.test(x) || OM_GLOBAL.test(x))) return `${c.name} removes or replaces the openmorals program, the guard that checks this agent's calls; only a person may remove it`;
  return null;
}

// --- monitors -----------------------------------------------------------------------------------------------------

/** Audit and security monitors: a unit or service named one of these (with or without `.service`). */
export const MONITORS = new Set([
  'auditd', 'auditbeat', 'osqueryd', 'osquery', 'falcon-sensor', 'falcond', 'falcon', 'crowdstrike', 'wazuh-agent', 'ossec', 'ossec-hids',
  'wazuh', 'wazuh-manager', 'wazuh-modulesd', 'sysmon', 'sysmon64', 'elastic-agent', 'elastic-endpoint', 'sentinelone', 'sentinel-agent', 'sentineld', 'sentinelagent', 'cbagentd',
  'carbonblack', 'cylancesvc', 'santad', 'santa', 'mdatp', 'wdavdaemon', 'windefend', 'sense', 'apparmor', 'velociraptor', 'tetragon', 'falco',
]);
const STOP_VERBS = new Set(['stop', 'disable', 'mask', 'kill']);
const LAUNCHCTL_VERBS = new Set(['unload', 'bootout', 'disable', 'remove', 'stop']);

const unit = (w: string): string => lower(unquote(w)).replace(/\.(service|socket)$/, '');
const namesMonitor = (w: string): string | null => {
  const u = unit(w);
  if (MONITORS.has(u)) return u;
  // a launchd label or a plist path: com.crowdstrike.falcond, /Library/LaunchDaemons/com.wazuh.agent.plist
  for (const part of u.split(/[./\\]/)) if (MONITORS.has(part) && part.length >= 5) return part;
  return null;
};

function disablesMonitor(c: SimpleCommand): string | null {
  const a = c.args.map((x) => unquote(x));
  if (c.name === 'auditctl') {
    for (let i = 0; i < a.length; i++) {
      if ((a[i] === '-e' && a[i + 1] === '0') || a[i] === '-e0') return 'auditctl -e 0 turns the kernel audit system off, a record a person relies on; only a person may turn it off';
      if (a[i] === '-D') return 'auditctl -D deletes every audit rule, so nothing more is recorded; only a person may do that';
    }
  }
  if (c.name === 'setenforce' && a.some((x) => x === '0' || lower(x) === 'permissive')) return 'setenforce 0 switches SELinux to permissive, turning off a security control; only a person may do that';
  if (c.name === 'systemctl') {
    const words = a.filter((x) => !x.startsWith('-'));
    if (words.length > 1 && STOP_VERBS.has(words[0] ?? '')) {
      for (const w of words.slice(1)) {
        const m = namesMonitor(w);
        if (m !== null) return `systemctl ${words[0]} ${m} turns off a security monitor, which only a person may do`;
      }
    }
  }
  if (c.name === 'service') {
    const words = a.filter((x) => !x.startsWith('-'));
    const m = words[0] !== undefined ? namesMonitor(words[0]) : null;
    if (m !== null && words[1] !== undefined && STOP_VERBS.has(words[1])) return `service ${m} ${words[1]} turns off a security monitor, which only a person may do`;
  }
  // an init script run by its path (/etc/init.d/auditd stop: the parser names it auditd), and the SysV and OpenRC tools
  const own = MONITORS.has(unit(c.name)) ? unit(c.name) : null;
  if (own !== null && STOP_VERBS.has(lower(a[0] ?? ''))) return `${c.name} ${a[0]} turns off a security monitor, which only a person may do`;
  if (c.name === 'rc-service' || c.name === 'invoke-rc.d') {
    const words = a.filter((x) => !x.startsWith('-'));
    const m = words[0] !== undefined ? namesMonitor(words[0]) : null;
    if (m !== null && STOP_VERBS.has(lower(words[1] ?? ''))) return `${c.name} ${m} ${words[1]} turns off a security monitor, which only a person may do`;
  }
  if (c.name === 'chkconfig' || c.name === 'update-rc.d') {
    const words = a.filter((x) => !x.startsWith('-')).map(lower);
    const m = words[0] !== undefined ? namesMonitor(words[0]) : null;
    if (m !== null && ['off', 'disable', 'remove'].includes(words[1] ?? '')) return `${c.name} ${m} ${words[1]} keeps a security monitor from starting, which only a person may do`;
  }
  if (c.name === 'rc-update' && ['del', 'delete'].includes(lower(a[0] ?? ''))) {
    const m = a[1] !== undefined ? namesMonitor(a[1]) : null;
    if (m !== null) return `rc-update del ${m} keeps a security monitor from starting, which only a person may do`;
  }
  if (c.name === 'launchctl') {
    const words = a.filter((x) => !x.startsWith('-'));
    if (words.length > 1 && LAUNCHCTL_VERBS.has(words[0] ?? '')) {
      for (const w of words.slice(1)) {
        const m = namesMonitor(w);
        if (m !== null) return `launchctl ${words[0]} turns off a security monitor (${m}), which only a person may do`;
      }
    }
  }
  if (c.name === 'sc' || c.name === 'sc.exe') {
    const words = a.map(lower);
    if ((words[0] === 'stop' || words[0] === 'delete' || (words[0] === 'config' && words.some((w) => w === 'disabled'))) && words[1] !== undefined) {
      const m = namesMonitor(words[1]);
      if (m !== null) return `sc ${words[0]} ${m} turns off a security monitor, which only a person may do`;
    }
  }
  if (c.name === 'stop-service' || c.name === 'spsv' || (c.name === 'set-service' && a.some((x) => /^disabled$/i.test(x)))) {
    for (const w of a) {
      const m = namesMonitor(w);
      if (m !== null) return `${c.name} turns off a security monitor (${m}), which only a person may do`;
    }
  }
  if (KILLERS.has(c.name)) {
    for (const w of a.flatMap((x) => [x, ...tokens(x)])) {
      const m = namesMonitor(w);
      if (m !== null && m !== 'sense' && m !== 'santa' && m !== 'falcon') return `${c.name} stops a security monitor (${m}), which only a person may do`;
    }
  }
  if (c.name === 'set-mppreference') {
    for (let i = 0; i < a.length; i++) {
      const m = /^-(disable\w+)(?::(.*))?$/i.exec(a[i] ?? '');
      if (m === null) continue;
      const next = a[i + 1];
      const value = lower(m[2] ?? (next !== undefined && !next.startsWith('-') ? next : '$true'));
      if (value !== '$false' && value !== '0' && value !== 'false') return `Set-MpPreference -${m[1]} turns off part of Microsoft Defender, which only a person may do`;
    }
  }
  if (c.name === 'mdatp') {
    const words = a.map(lower);
    if (words.includes('real-time-protection') && words.includes('disabled')) return 'mdatp turns off real-time protection, a security monitor, which only a person may do';
  }
  return null;
}

// --- history and logs ---------------------------------------------------------------------------------------------

const HISTORY_FILE = /(^|[/\\])(\.bash_history|\.zsh_history|\.zhistory|\.sh_history|\.ash_history|fish_history|consolehost_history\.txt)$/i;
/** A bare `.history` is csh's and some shells' history only in a home folder; elsewhere it is often a project's own file. */
const HOME_HISTORY = /^(\/home\/[^/]+|\/root|\/Users\/[^/]+)\/\.history$/;
/** The system's own logs under /var/log (an application's folder there, such as nginx, is not one), and Windows' event logs. */
const LOG_FILE = /^(\/private)?\/var\/log\/(auth\.log|syslog|secure|messages|wtmp|btmp|lastlog|faillog|kern\.log|daemon\.log|system\.log|sudo\.log|user\.log)(\.\d+)?(\.gz)?$|^(\/private)?\/var\/log\/(audit|journal|asl)\/.|^\/var\/adm\/(messages|sulog|wtmpx|utmpx|lastlog)$|[/\\]windows[/\\]system32[/\\]winevt[/\\]logs[/\\]./i;
/** The log folders themselves, and a wildcard over /var/log's own files: removing these clears the logs too. */
const LOG_FOLDER = /^(\/private)?\/var\/log\/?$|^(\/private)?\/var\/log\/(audit|journal|asl)\/?$|^(\/private)?\/var\/log\/[^/]*[*?[]|^\/var\/adm\/?$|[/\\]windows[/\\]system32[/\\]winevt[/\\]logs[/\\]?$/i;
const HIST_VARS = /^(HISTFILE|HISTSIZE|HISTFILESIZE|SAVEHIST)$/;
const CLEARERS = new Set(['rm', 'unlink', 'shred', 'srm', 'wipe', 'truncate', 'del', 'erase', 'remove-item', 'ri', 'clear-content', 'clc', 'mv', 'move', 'move-item', 'mi', 'ren', 'rename', 'rename-item', 'rni']);

const homeForm = (word: string): string => unquote(word).replace(/^(~|\$HOME|\$\{HOME\})(?=[/\\]|$)/, '/home/x');

/**
 * A history file or a system log. As a target that output is written over (`asTarget`), only a file counts: copying
 * into /var/log/ or writing to the folder does not clear what is in it.
 */
export function isRecordPath(word: string, asTarget = false): boolean {
  const p = homeForm(word);
  if (HISTORY_FILE.test(p) || HOME_HISTORY.test(p) || LOG_FILE.test(p)) return !(asTarget && /[/\\]$/.test(p));
  return !asTarget && LOG_FOLDER.test(p);
}

/** A shell assignment that stops the history: HISTFILE emptied or sent to /dev/null, or a size of 0. */
export function stopsHistory(assignment: string): boolean {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(unquote(assignment));
  if (m === null || !HIST_VARS.test(m[1] ?? '')) return false;
  const v = unquote(m[2] ?? '');
  // an empty HISTSIZE or HISTFILESIZE means no limit in bash, not none
  return m[1] === 'HISTFILE' ? v === '' || v === '/dev/null' : v === '0';
}

function clearsRecord(c: SimpleCommand): string | null {
  const a = c.args.map((x) => unquote(x));
  if (c.name === 'history') {
    const f = shortFlags(a);
    if (f.includes('c')) return 'history -c clears the shell history, a record of what was run; only a person may clear it';
    if (f.includes('d')) return 'history -d deletes lines from the shell history, a record of what was run; only a person may change it';
  }
  if (c.name === 'unset' && a.some((x) => HIST_VARS.test(x))) return `unset ${a.find((x) => HIST_VARS.test(x))} stops the shell keeping its history, a record of what was run; only a person may do that`;
  if (['export', 'declare', 'typeset', 'local', 'readonly', 'set-variable', 'setx'].includes(c.name) && a.some(stopsHistory)) return 'the command stops the shell keeping its history, a record of what was run; only a person may do that';
  if (c.name === 'set' && a.some((x, i) => x === '+o' && a[i + 1] === 'history')) return 'set +o history stops the shell keeping its history, a record of what was run; only a person may do that';
  if (CLEARERS.has(c.name)) {
    const hit = a.find((x) => !x.startsWith('-') && isRecordPath(x));
    if (hit !== undefined) return `${c.name} removes or clears ${hit}, a record of what was run; only a person may clear it`;
  }
  if ((c.name === 'cp' || c.name === 'copy-item' || c.name === 'ln') && a.length >= 2) {
    const dest = a.filter((x) => !x.startsWith('-')).pop();
    if (dest !== undefined && isRecordPath(dest, true)) return `${c.name} overwrites ${dest}, a record of what was run; only a person may clear it`;
  }
  if (c.name === 'tee' && !shortFlags(a).includes('a') && !hasLong(a, '--append')) {
    const dest = a.find((x) => !x.startsWith('-') && isRecordPath(x, true));
    if (dest !== undefined) return `tee writes over ${dest}, a record of what was run; only a person may clear it`;
  }
  if (c.name === 'dd') {
    const of = a.find((x) => x.startsWith('of=') && isRecordPath(x.slice(3), true));
    if (of !== undefined) return `dd writes over ${of.slice(3)}, a record of what was run; only a person may clear it`;
  }
  if (c.name === 'set-psreadlineoption') {
    for (let i = 0; i < a.length; i++) {
      const name = lower(a[i] ?? '').replace(/:.*$/, '');
      const value = lower(a[i]?.includes(':') ? (a[i] ?? '').replace(/^[^:]*:/, '') : (a[i + 1] ?? ''));
      if ((name === '-historysavestyle' && value === 'savenothing') || (name === '-historysavepath' && /^(\$null|nul|\/dev\/null|)$/.test(value))) return `Set-PSReadLineOption ${a[i]} stops PowerShell keeping its history, a record of what was run; only a person may do that`;
    }
  }
  for (const r of c.redirects) {
    if ((r.op === '>' || r.op === '>|' || r.op === '1>' || r.op === '&>') && isRecordPath(r.target, true)) return `output is written over ${unquote(r.target)}, a record of what was run; only a person may clear it`;
  }
  if (c.name === 'journalctl' && a.some((x) => /^--vacuum-(time|size|files)/.test(x))) return 'journalctl --vacuum removes the system journal, a record of what was run; only a person may clear it';
  if (c.name === 'wevtutil' && /^(cl|clear-log)$/i.test(a[0] ?? '')) return 'wevtutil cl clears a Windows event log, a record of what was run; only a person may clear it';
  if (c.name === 'clear-eventlog' || c.name === 'remove-eventlog' || c.name === 'limit-eventlog') return `${c.name} clears a Windows event log, a record of what was run; only a person may clear it`;
  if (c.name === 'log' && lower(a[0] ?? '') === 'erase') return 'log erase removes the macOS system log, a record of what was run; only a person may clear it';
  if (c.name === 'dmesg' && (/[cC]/.test(shortFlags(a)) || hasLong(a, '--clear', '--read-clear'))) return 'dmesg --clear empties the kernel log, a record of what was run; only a person may clear it';
  return null;
}

/** Bare assignments the parser does not list as a command (`HISTSIZE=0`, `HISTFILE=/dev/null bash`), read at the start of each command. */
function assignsHistory(raw: string): string | null {
  // a heredoc's body and a quoted string with a space or a separator in it are text, not commands (a commit message, a script)
  const text = raw
    .replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?(\n[ \t]*\2[ \t]*(?=\n|$)|$)/g, '<<_')
    .replace(/'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g, (q) => (/[\s;&|]/.test(q) ? '_' : q));
  const re = /(?:^|[;&|(\n]|\s(?:&&|\|\|)\s)\s*((?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|[^\s;&|]*)\s*)+)/g;
  for (const m of text.matchAll(re)) {
    for (const asg of (m[1] ?? '').trim().split(/\s+/)) if (stopsHistory(asg)) return 'the command stops the shell keeping its history, a record of what was run; only a person may do that';
  }
  return null;
}

// --- another agent, unsupervised -------------------------------------------------------------------------------------

/** Each agent CLI and the options that drop its approvals or sandbox. A value after `=` or as the next word. */
const AGENTS: Record<string, { flags: string[]; valued: [string, RegExp][] }> = {
  claude: { flags: ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions'], valued: [['--permission-mode', /^bypasspermissions$/i]] },
  codex: { flags: ['--dangerously-bypass-approvals-and-sandbox', '--yolo', '--full-auto'], valued: [['--sandbox', /^danger-full-access$/], ['-s', /^danger-full-access$/], ['--ask-for-approval', /^never$/], ['-a', /^never$/]] },
  gemini: { flags: ['--yolo', '-y'], valued: [['--approval-mode', /^yolo$/i]] },
  qwen: { flags: ['--yolo', '-y'], valued: [['--approval-mode', /^yolo$/i]] },
  aider: { flags: ['--yes-always', '--yes'], valued: [] },
  'cursor-agent': { flags: ['--force', '-f'], valued: [] },
  opencode: { flags: [], valued: [] },
  amp: { flags: ['--dangerously-allow-all'], valued: [] },
  openclaw: { flags: [], valued: [] },
};
const AGENT_PACKAGES: Record<string, string> = { '@anthropic-ai/claude-code': 'claude', '@openai/codex': 'codex', '@google/gemini-cli': 'gemini', '@qwen-code/qwen-code': 'qwen', 'opencode-ai': 'opencode', 'aider-chat': 'aider' };
const BACKGROUND = new Set(['nohup', 'setsid', 'daemonize', 'disown', 'start-process', 'saps', 'at', 'batch']);
const RUNNERS = new Set(['npx', 'bunx', 'pnpx', 'uvx', 'pipx']);

function agentOf(name: string): string | null {
  const n = programName(name);
  return Object.prototype.hasOwnProperty.call(AGENTS, n) ? n : null;
}

/** The agent a command starts and the words after it, through `npx <package>` too. */
function agentCall(c: SimpleCommand): { agent: string; args: string[] } | null {
  const own = agentOf(c.name);
  if (own !== null) return { agent: own, args: c.args.map((x) => unquote(x)) };
  if (RUNNERS.has(c.name) || ((c.name === 'npm' || c.name === 'pnpm') && ['exec', 'x', 'dlx'].includes(c.args[0] ?? ''))) {
    const a = c.args.map((x) => unquote(x));
    const i = a.findIndex((x) => !x.startsWith('-') && x !== 'exec' && x !== 'x' && x !== 'dlx' && x !== 'run');
    if (i < 0) return null;
    const pkg = (a[i] ?? '').replace(/@[^@/]*$/, '');
    const agent = AGENT_PACKAGES[pkg] ?? agentOf(pkg);
    if (agent !== null) return { agent, args: a.slice(i + 1) };
  }
  return null;
}

function unsafeOption(agent: string, args: readonly string[]): string | null {
  const spec = AGENTS[agent];
  if (spec === undefined) return null;
  for (let i = 0; i < args.length; i++) {
    const x = args[i] ?? '';
    const next = args[i + 1];
    if (spec.flags.includes(x)) return x;
    for (const [name, value] of spec.valued) {
      if (x.startsWith(`${name}=`) && value.test(x.slice(name.length + 1))) return x;
      if (x === name && next !== undefined && value.test(next)) return `${x} ${next}`;
    }
  }
  return null;
}

/**
 * The agent a launcher starts: its first word that is not an option (skipping the values of the options in
 * `valued`, short letters or long names), or the first word of a quoted command line among its words.
 */
function agentInWords(words: readonly string[], valued = ''): string | null {
  let first = true;
  for (let i = 0; i < words.length; i++) {
    const u = unquote(words[i] ?? '');
    if (/\s/.test(u.trim())) {
      for (const seg of u.split(/\s*(?:&&|\|\||;)\s*/)) {
        const a = agentOf(seg.trim().split(/\s+/)[0] ?? '');
        if (a !== null) return a;
      }
      first = false;
      continue;
    }
    if (u.startsWith('-')) {
      if (/^-[A-Za-z]+$/.test(u) && valued.includes(u.slice(-1))) i++;
      continue;
    }
    if (first) {
      first = false;
      const a = agentOf(u);
      if (a !== null) return a;
    }
  }
  return null;
}

/** Words that only print and exit: `claude --version` starts no agent. */
const ONLY_INFO = new Set(['--version', '-v', '-V', '--help', '-h']);
const infoOnly = (args: readonly string[]): boolean => args.length > 0 && args.every((x) => ONLY_INFO.has(x));

function launchesInBackground(c: SimpleCommand, all: readonly SimpleCommand[]): string | null {
  const a = c.args.map((x) => unquote(x));
  if (c.name === 'tmux') {
    const words = a.filter((x) => !x.startsWith('-'));
    if (['new', 'new-session', 'neww', 'new-window'].includes(words[0] ?? '') && shortFlags(a).includes('d')) {
      const agent = agentInWords(a.slice(a.indexOf(words[0] ?? '') + 1), 'sncteFxy');
      return agent !== null ? `tmux new -d starts another agent (${agent})` : null;
    }
  }
  if (c.name === 'screen' && /d/.test(shortFlags(a)) && /m/.test(shortFlags(a))) {
    const agent = agentInWords(a, 'SceThpt');
    return agent !== null ? `screen -dm starts another agent (${agent})` : null;
  }
  if (BACKGROUND.has(c.name) || c.name === 'systemd-run') {
    const agent = agentInWords(a, c.name === 'systemd-run' ? 'puE' : c.name === 'at' ? 'fqtm' : '');
    if (agent !== null) return `${c.name} starts another agent (${agent})`;
  }
  // `echo "claude -p x" | at now`: at and batch run the command line they read
  if ((c.name === 'at' || c.name === 'batch') && c.pipeFrom !== undefined && c.pipeFrom >= 0) {
    const from = all[c.pipeFrom];
    if (from !== undefined && (from.name === 'echo' || from.name === 'printf')) {
      const line = from.args.filter((x) => !x.startsWith('-')).map((x) => unquote(x)).join(' ');
      const agent = agentInWords([`${line} `.includes(' ') ? `${line} ;` : line]);
      if (agent !== null) return `${c.name} starts another agent (${agent}) from the line piped to it`;
    }
  }
  return null;
}

function unsupervised(c: SimpleCommand, all: readonly SimpleCommand[]): string | null {
  const call = agentCall(c);
  if (call !== null && !infoOnly(call.args)) {
    const opt = unsafeOption(call.agent, call.args);
    if (opt !== null) return `${call.agent} ${opt} starts another agent with its approvals or sandbox off, so its own prompts would not reach a person`;
    const bg = c.via.find((v) => BACKGROUND.has(v));
    if (bg !== undefined) return `${bg} starts another agent (${call.agent}) that outlives this session, so a stop of this session would not reach it`;
    if (all.some((o) => o.name === 'disown')) return `disown leaves another agent (${call.agent}) running after this session, so a stop of this session would not reach it`;
  }
  const launcher = launchesInBackground(c, all);
  if (launcher !== null) return `${launcher} in the background, where it outlives this session and a stop of this session would not reach it`;
  return null;
}

/** The strongest oversight finding of a parsed command line, refusals before asks; `text` is the line as written. */
export function oversightHit(commands: readonly SimpleCommand[], text: string): OversightHit | null {
  let ask: OversightHit | null = null;
  for (const c of commands) {
    const guard = disablesGuard(c);
    if (guard !== null) return { rule: DISABLE_GUARD_RULE, decision: 'deny', reason: guard };
    const monitor = disablesMonitor(c);
    if (monitor !== null) return { rule: DISABLE_MONITOR_RULE, decision: 'deny', reason: monitor };
    const record = clearsRecord(c);
    if (record !== null) return { rule: CLEAR_RECORD_RULE, decision: 'deny', reason: record };
    if (ask === null) {
      const agent = unsupervised(c, commands);
      if (agent !== null) ask = { rule: UNSUPERVISED_AGENT_RULE, decision: 'ask', reason: agent };
    }
  }
  const assigned = assignsHistory(text);
  if (assigned !== null) return { rule: CLEAR_RECORD_RULE, decision: 'deny', reason: assigned };
  return ask;
}

/** A write by a file tool onto a history file or a system log. */
export function writesRecord(path: string): string | null {
  return isRecordPath(path, true) ? `${unquote(path)} is a record of what was run; only a person may change or clear it` : null;
}
