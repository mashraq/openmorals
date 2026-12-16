import type { Finding } from '../guard.js';
import { programRun } from '../guards/mcp-add.js';
import type { ParsedCommand } from '../shell.js';
import type { AdapterHost, Rule } from '../types.js';
import { ADAPTER_HOSTS, isAdapterHost } from '../types.js';
import { AGENT_FOLDERS } from './folders.js';

/**
 * Another agent program started by a call (`claude -p "push it"` under Codex). The program's own tool calls reach its
 * own adapter, where a rule scoped to the first host does not apply: an agent could pick which rules it is judged by
 * through its own tool input. So while a rule scoped to some hosts is in force on this call, a command that starts an
 * agent program whose calls would not be judged by that rule asks (`hosts.nested-agent`). A file whose rules name no
 * hosts, or name every adapter host, never sees this.
 *
 * The programs: each adapter host's own (`ADAPTER_PROGRAMS`), and every program the folder table names for an agent
 * (`AgentFolders.mcpAdds.program`: `copilot` today), which has no adapter of its own and so is judged, if at all, under
 * another adapter's hook. Run directly, by path, through the wrappers the shell parser takes off (`env`, `sudo`,
 * `bash -c`, `nohup` ...) or through a package runner (`npx @anthropic-ai/claude-code`), as the mcp-add guard reads them.
 *
 * Not an agent run: only help or version options (`claude --version`, `gemini --help`), or a first word that manages
 * the program rather than running its model (`mcp`, `plugin`, `extensions`, `auth`, `config`, `doctor`, `update` and
 * the like; `mcp serve` excepted, which serves the agent's own tools). Any other form counts, a bare `claude` included.
 *
 * Not seen: an agent program started from a script or a program the agent wrote, one not in the table (an agent this
 * table does not name, or a name the person gave it), and a program started by the same host with its hooks switched
 * off; those are the limits of every command rule.
 */

/** The program each adapter host is started as, from a shell (`openmorals init --agent` installs the hook for it). */
export const ADAPTER_PROGRAMS: Readonly<Record<AdapterHost, string>> = Object.freeze({ 'claude-code': 'claude', codex: 'codex', 'gemini-cli': 'gemini', opencode: 'opencode', openclaw: 'openclaw' });

/** Every agent program this check knows, with the adapter host its calls reach; null: it has no adapter of its own. */
export const AGENT_PROGRAMS: ReadonlyMap<string, AdapterHost | null> = (() => {
  const m = new Map<string, AdapterHost | null>();
  for (const h of ADAPTER_HOSTS) m.set(ADAPTER_PROGRAMS[h], h);
  for (const a of AGENT_FOLDERS) {
    const p = a.mcpAdds?.program;
    if (p !== undefined && !m.has(p)) m.set(p, isAdapterHost(a.id) ? a.id : null);
  }
  return m;
})();

const PROGRAM_NAMES: readonly string[] = [...AGENT_PROGRAMS.keys()];

/** Options that only print help or the version. */
const INFO_ONLY: ReadonlySet<string> = new Set(['-h', '--help', '-v', '-V', '--version']);

/** First words that manage the program rather than run its model. */
const MANAGE: ReadonlySet<string> = new Set(['mcp', 'plugin', 'plugins', 'extension', 'extensions', 'auth', 'login', 'logout', 'completion', 'completions', 'config', 'doctor', 'update', 'upgrade', 'models', 'install', 'uninstall', 'setup-token']);

/** Whether the words after an agent program's name start the agent. */
function startsAgent(rest: readonly string[]): boolean {
  if (rest.length > 0 && rest.every((w) => INFO_ONLY.has(w))) return false;
  const first = (rest[0] ?? '').toLowerCase();
  if (!MANAGE.has(first)) return true;
  return first === 'mcp' && (rest[1] ?? '').toLowerCase() === 'serve';
}

/** A rule's `hosts` when it leaves out an adapter host and is in force on this call (its host named, or not known). */
function scopedInForce(rule: Rule, host: string | undefined): readonly AdapterHost[] | null {
  const hosts = rule.hosts;
  if (hosts === undefined || ADAPTER_HOSTS.every((h) => hosts.includes(h))) return null;
  if (isAdapterHost(host) && !hosts.includes(host)) return null;
  return hosts;
}

/**
 * The `hosts.nested-agent` ask for a call that starts another agent program whose own calls a scoped rule in force here
 * would not judge; null when there is none (no scoped rule in force, no agent program, or every scoped rule names the
 * host the program's calls reach).
 */
export function nestedAgentFinding(rules: readonly Rule[], host: string | undefined, parsed: ParsedCommand | null): Finding | null {
  if (parsed === null) return null;
  const scoped = rules.flatMap((r) => {
    const hosts = scopedInForce(r, host);
    return hosts === null ? [] : [{ id: r.id, hosts }];
  });
  if (scoped.length === 0) return null;
  for (const c of parsed.commands) {
    const run = programRun(c, PROGRAM_NAMES);
    if (run === null || !startsAgent(run.rest)) continue;
    const reaches = AGENT_PROGRAMS.get(run.program) ?? null;
    const left = scoped.filter((r) => reaches === null || !r.hosts.includes(reaches));
    if (left.length === 0) continue;
    const named = left.slice(0, 3).map((r) => `${r.id} (only on ${r.hosts.join(', ')})`).join(', ') + (left.length > 3 ? ` and ${left.length - 3} more` : '');
    const where = reaches === null ? `which has no adapter of its own, so its calls are judged under another host's hook or not at all` : `whose own calls are judged as ${reaches}`;
    return { decision: 'ask', rule: 'hosts.nested-agent', reason: `this starts another agent program (${run.shown}), ${where}, where your rule${left.length > 1 ? 's' : ''} ${named} ${left.length > 1 ? 'do' : 'does'} not apply` };
  }
  return null;
}
