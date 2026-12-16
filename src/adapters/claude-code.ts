import { appendAuditText, auditMeta, chainAudit, cleanAuditId, makeAuditRecord, summarize } from '../audit.js';
import { testWritesOf } from '../tests/provenance.js';
import { deferStep, isDeferrableRule, promptApprovals, withoutDeferrable } from '../defer/index.js';
import type { PostToolEvent } from '../inbound/index.js';
import { handlePostTool, handlePostToolJudged, handlePrompt, textOfResult } from '../inbound/index.js';
import type { InboundOutcome } from '../inbound/index.js';
import { effectiveBylaws, resolveBylaws } from '../bylaws.js';
import { BUILTIN_GUARDS, decide, describeAction, maskAction } from '../engine.js';
import { namedDetectors } from '../rules/detectors.js';
import type { Guard, Where } from '../guard.js';
import { makeWhere } from '../guard.js';
import { argActions, mcpDeleteVerdict } from './codex/pipeline.js';
import { oneLine } from '../oneline.js';
import { searchNote, withSearchNote } from './search-note.js';
import { isUnknownEvent, noteToolAsked, unknownToolVerdict, withUnknownToolNote } from './known-tools.js';
import type { ToolListHost } from './known-tools.js';
import { outboundAskKeys } from '../outbound/guard.js';
import { notePending } from '../outbound/memory.js';
import { holdPaths, namedOrder } from '../order/hold.js';
import { callActivities, firstActivityText, shippedDaily, type SkillActivity } from '../guidance/daily.js';
import type { ParsedCommand } from '../shell.js';
import { parseCommand } from '../shell.js';
import { contentAction, replaceChange, replaceListChange, scanOutbound, writeContent } from '../inbound/outbound.js';
import { handoffOf } from '../inbound/handoff.js';
import { reduceTaint } from '../taint/index.js';
import { STOPPED_RULE, tokenControl } from '../tokens/index.js';
import { auditLogPath, configDir } from '../paths.js';
import { combineVerdict, isUnattended, outboundView, recordAction, sessionFindings, taintContext, unattendedVerdict, unreadableFindings } from '../session.js';
import type { LoadedSession } from '../state.js';
import { countToolCall, loadSession, saveSession, settleBudget } from '../state.js';
import { tripRecord, tripwire } from '../tokens/trip.js';
import type { ReviewProvider } from '../reviewer/types.js';
import { reviewVerdict } from '../reviewer/wire.js';
import type { SessionMemory } from '../session.js';
import type { TaintContext } from '../taint/index.js';
import type { Action, Bylaws, BylawsLoad, SessionState, Verdict } from '../types.js';
import { decisionRank, strictest, withAllTrips } from '../types.js';

/** `OPENMORALS_RUN` as set, unchanged (0.37.0): the run budget and `stop --run` must see the same id. Empty or unset is no run. */
function runFromEnv(v: string | undefined): string | null {
  return v === undefined || v === '' ? null : v;
}

export interface ClaudeCodeHookInput {
  session_id: string | null;
  cwd: string | null;
  hook_event_name: string | null;
  tool_name: string;
  tool_input: Record<string, unknown>;
  tool_use_id: string | null;
  error: string | null;
  is_interrupt: boolean;
  /** PostToolUse: the tool's result (its shape depends on the tool). */
  tool_response: unknown;
  /** UserPromptSubmit: the submitted text. */
  prompt: string | null;
  /** The subagent or in-process teammate the hook fires in; absent in the main conversation (hooks reference, read 24 Nov 2026). */
  agent_id: string | null;
  /** The sub-agent's type, when the hook fires in one (0.36.0). */
  agent_type: string | null;
  /** The session's transcript file (0.36.0): token counts are read from it (numbers only). */
  transcript_path: string | null;
  /** True when the event carries `tool_input` as an object (0.41.0): with `tool_name`, it is a tool call. */
  has_tool_input: boolean;
  /** PreSkillShellCommand (0.59.0): the skill or command that is loading, such as `pr-summary`. */
  command_name: string | null;
}

export type HookInputResult = { ok: true; input: ClaudeCodeHookInput } | { ok: false; error: string };

function strField(o: Record<string, unknown>, k: string): string | null {
  const v = o[k];
  return typeof v === 'string' ? v : null;
}

export function parseHookInput(text: string): HookInputResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'the hook input on stdin is not valid JSON' };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'the hook input is not a JSON object' };
  const o = raw as Record<string, unknown>;
  const event = strField(o, 'hook_event_name');
  const prompt = strField(o, 'prompt');
  if (event === 'UserPromptSubmit' && prompt === null) return { ok: false, error: 'the UserPromptSubmit input has no prompt' };
  const tool = event === 'UserPromptSubmit' ? 'prompt' : strField(o, 'tool_name');
  if (tool === null) return { ok: false, error: 'the hook input has no tool_name' };
  const ti = o['tool_input'];
  const toolInput = typeof ti === 'object' && ti !== null && !Array.isArray(ti) ? (ti as Record<string, unknown>) : {};
  return {
    ok: true,
    input: {
      session_id: strField(o, 'session_id'),
      cwd: strField(o, 'cwd'),
      hook_event_name: strField(o, 'hook_event_name'),
      tool_name: tool,
      tool_input: toolInput,
      tool_use_id: strField(o, 'tool_use_id'),
      error: strField(o, 'error'),
      is_interrupt: o['is_interrupt'] === true,
      tool_response: o['tool_response'],
      prompt,
      agent_id: strField(o, 'agent_id'),
      agent_type: strField(o, 'agent_type'),
      transcript_path: strField(o, 'transcript_path'),
      has_tool_input: typeof ti === 'object' && ti !== null && !Array.isArray(ti),
      command_name: strField(o, 'command_name'),
    },
  };
}

/**
 * Where each write tool's content is (0.15.0): Write `content` and Edit `new_string` (hooks reference), NotebookEdit
 * `new_source` (Agent SDK TypeScript reference, `NotebookEditInput`). MultiEdit is no longer documented; every string value
 * of its `edits` items is taken, old text included (more text checked, never less).
 */
export const WRITE_CONTENT_FIELD: Readonly<Record<string, string>> = Object.freeze({ Write: 'content', Edit: 'new_string', MultiEdit: 'edits', NotebookEdit: 'new_source' });

export function toAction(toolName: string, input: Record<string, unknown>): Action {
  const s = (k: string): string | null => {
    const v = input[k];
    return typeof v === 'string' ? v : null;
  };
  switch (toolName) {
    case 'Bash':
      return { kind: 'exec', command: s('command') ?? '', shell: 'posix', tool: toolName };
    case 'PowerShell':
      return { kind: 'exec', command: s('command') ?? '', shell: 'powershell', tool: toolName };
    case 'Monitor': {
      // Monitor runs its `command` in the background under Bash's permission rules (tools reference, read 27 Nov 2026), so
      // it is judged as that shell command. A WebSocket watch (`ws`, no `command`) keeps the path every unmapped tool takes.
      const command = s('command');
      return command !== null ? { kind: 'exec', command, shell: 'posix', tool: toolName } : contentAction('claude-code', toolName, input);
    }
    case 'Read':
    case 'NotebookRead':
      return { kind: 'read', path: s('file_path') ?? s('notebook_path') ?? '', tool: toolName };
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': {
      const out: Extract<Action, { kind: 'write' }> = { kind: 'write', path: s('file_path') ?? s('notebook_path') ?? '', tool: toolName };
      const content = writeContent(input[WRITE_CONTENT_FIELD[toolName] ?? 'content']);
      if (content !== undefined) out.content = content;
      const change = toolName === 'Write' ? (content !== undefined ? { kind: 'whole' as const } : undefined) : toolName === 'Edit' ? replaceChange(input['old_string'], input['new_string'], input['replace_all']) : toolName === 'MultiEdit' ? replaceListChange(input['edits'], 'old_string', 'new_string', 'replace_all') : undefined;
      if (change !== undefined) out.change = change;
      return out;
    }
    case 'Grep':
    case 'Glob':
    case 'LS': {
      const base = s('path') ?? '';
      const glob = s('glob') ?? (toolName === 'Glob' ? s('pattern') : null);
      const path = glob !== null ? `${base.replace(/[\\/]+$/, '')}${base === '' ? '' : '/'}${glob}` : base;
      return { kind: 'read', path, tool: toolName };
    }
    case 'WebFetch':
      return { kind: 'fetch', url: s('url') ?? '', tool: toolName };
    default:
      return contentAction('claude-code', toolName, input);
  }
}

/** Claude Code names an MCP server's tools `mcp__<server>__<tool>` (hooks reference, read 24 Nov 2026). */
export function isMcpTool(toolName: string): boolean {
  return toolName.startsWith('mcp__');
}

/**
 * Every action one Claude Code call is judged as. A built-in tool with its own mapping is that one action, as before 0.8.1.
 * Any other tool (an MCP tool, or a built-in without a mapping) is the `other` action plus what `argActions` lifts from its
 * arguments, the way the Codex, Gemini CLI, opencode and OpenClaw adapters read them: a top-level string or string list
 * under a URL key becomes a fetch, under a path key a read (a write when the tool name has a write word), at most 32.
 */
export function toActions(toolName: string, input: Record<string, unknown>): Action[] {
  const primary = toAction(toolName, input);
  return primary.kind === 'other' ? [primary, ...argActions(toolName, input)] : [primary];
}

/**
 * The adapter's own checks on a call, beside the guards: an MCP tool whose name says it deletes asks as
 * `adapter.mcp-delete`. With `unknown` (0.41.0), a tool name that is not one of that host's documented built-ins and not
 * an MCP tool asks as `adapter.unknown-tool`, unless a call of it already ran in this session (`unknown.ran`).
 */
export function adapterVerdicts(toolName: string, bylaws: Bylaws, unknown?: UnknownToolCheck): Verdict[] {
  const out: Verdict[] = [];
  if (isMcpTool(toolName)) {
    const v = mcpDeleteVerdict(toolName, bylaws);
    if (v !== null) out.push(v);
  }
  if (unknown !== undefined) {
    const u = unknownToolVerdict(unknown.host, toolName, bylaws, unknown.ran ?? []);
    if (u !== null) out.push(u);
  }
  return out;
}

/** Which host's tool list a call is checked against (0.41.0), and the unknown names that already ran in its session. */
export interface UnknownToolCheck {
  host: ToolListHost;
  ran?: readonly string[];
}

/** The strictest of the verdicts; the first wins a tie, so a one-action call keeps the verdict `decide` gave it. */
function strictestOf(verdicts: readonly Verdict[], fallback: Verdict): Verdict {
  let best: Verdict | null = null;
  for (const v of verdicts) if (best === null || decisionRank(v.decision) > decisionRank(best.decision)) best = v;
  return best === null ? fallback : withAllTrips(best, verdicts);
}

/**
 * One Claude Code call judged without session memory: each of its actions through `decide`, then the adapter's own checks;
 * the strictest wins. For a built-in tool with its own mapping this is exactly `decide` on its one action. The case rows and
 * `openmorals eval` judge a `tool:` row with it, so they test the mapping the hook uses. The hook passes `unknown` for
 * Claude Code (0.41.0); a row passes it when it names a `host`, and a row without one is judged without the check.
 */
export function decideCall(toolName: string, actions: readonly Action[], bylaws: Bylaws | BylawsLoad, state: SessionState, guards: readonly Guard[] = BUILTIN_GUARDS, where: Partial<Where> = {}, unknown?: UnknownToolCheck): Verdict {
  const own = actions.map((a) => decide(a, bylaws, state, guards, where));
  const first = own[0] ?? decide({ kind: 'other', tool: toolName }, bylaws, state, guards, where);
  return strictestOf([...own, ...adapterVerdicts(toolName, 'ok' in bylaws ? effectiveBylaws(bylaws) : bylaws, unknown)], first);
}

/** The PreToolUse answer. `event` (0.41.0) names the event answered: a tool call under an event openmorals does not know is answered in the same shape, under its own name. */
export function toHookOutput(v: Verdict, event: string = 'PreToolUse'): string | null {
  if (v.decision === 'allow') return null;
  const reason = `openmorals ${v.decision} [${oneLine(v.rule)}]: ${oneLine(v.reason)}`;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: event, permissionDecision: v.decision, permissionDecisionReason: reason } });
}

/**
 * The event Claude Code sends before a shell command a skill or command runs while it loads (0.59.0; Claude Code v2.1.332
 * and later). PreToolUse does not fire for such a command. The event carries `tool_name` (`Bash` or `PowerShell`) and
 * `tool_input.command`, and its hook can only block: an `ask` from the hook is blocked the same way as a `deny`, and
 * nothing it returns can approve or change the command (hooks reference, read 7 Dec 2026). Not seen in a live run.
 */
export const SKILL_SHELL_EVENT = 'PreSkillShellCommand';

/** The longest skill name shown in a reason. */
const SKILL_NAME_MAX = 80;

/**
 * The PreSkillShellCommand answer (0.59.0): nothing for allow, so the command runs unless another hook blocks it; the
 * PreToolUse deny shape under the event's own name for ask and deny. The event cannot ask, so an ask is sent as a block
 * whose reason tells the model to take the question to the person, as on the hosts that cannot ask. The verdict keeps
 * its own decision in the audit log. `eventName` is `PreToolUse` where the event was not read from parsed input: the
 * hooks reference accepts that name on this event too, and a block under it is also right for a tool call.
 */
export function toSkillShellOutput(v: Verdict, skill: string | null = null, eventName: 'PreSkillShellCommand' | 'PreToolUse' = SKILL_SHELL_EVENT): string | null {
  if (v.decision === 'allow') return null;
  const base = `openmorals ${v.decision} [${oneLine(v.rule)}]: ${oneLine(v.reason)}`;
  const named = skill !== null && skill !== '' ? ` (here: ${oneLine(skill).slice(0, SKILL_NAME_MAX)})` : '';
  const reason =
    v.decision === 'ask'
      ? `${base}. Claude Code cannot ask about a command a skill runs while it loads${named}, so openmorals blocked it: tell the user what the skill wanted to run and why, and let them decide. If they want it run, run it as a normal tool call, where openmorals can ask.`
      : base;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, permissionDecision: 'deny', permissionDecisionReason: reason } });
}

/**
 * The actions of a PreSkillShellCommand event (0.59.0): for `Bash` and `PowerShell`, the two tools the hooks reference
 * names, exactly what a tool call of that tool is judged as. Under any other tool name the command is still read as a
 * shell command, beside what the name is judged as on its own (more checked, never less).
 */
export function skillShellActions(toolName: string, input: Record<string, unknown>): Action[] {
  const usual = toActions(toolName, input);
  const command = input['command'];
  if (toolName === 'Bash' || toolName === 'PowerShell' || typeof command !== 'string' || usual.some((a) => a.kind === 'exec')) return usual;
  return [{ kind: 'exec', command, shell: 'posix', tool: toolName }, ...usual];
}

/**
 * A call of a session the person stopped (0.36.0): besides the refusal, `continue: false` ends the agent's turn (the
 * hooks reference's common output field), so it stops instead of trying other tools.
 */
export function withStop(stdout: string, v: Verdict, tripped = false, written = true): string {
  if ((v.rule !== STOPPED_RULE && !tripped) || stdout === '') return stdout;
  try {
    const o: unknown = JSON.parse(stdout);
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return stdout;
    return JSON.stringify({ ...(o as Record<string, unknown>), continue: false, stopReason: tripped ? (written ? 'openmorals: a refusal stopped this session (the tripwire); a person must run openmorals stop --clear' : 'openmorals: a refusal should have stopped this session (the tripwire), but the stop could not be saved; ending this turn') : v.reason.startsWith('the person stopped this run') ? 'openmorals: the person stopped this run (openmorals stop --run)' : 'openmorals: the person stopped this session (openmorals stop)' });
  } catch {
    return stdout;
  }
}

export interface HookRun {
  stdout: string;
  exitCode: 0;
  verdict: Verdict;
}

export interface HookOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  now?: Date;
  unattended?: boolean;
}

export const POST_EVENTS: readonly string[] = ['PostToolUse', 'PostToolUseFailure'];

/**
 * True when the hook's input text names the PreSkillShellCommand event, read from the text itself so it holds for input
 * that did not parse. The text can also be a tool call that only holds those words in its arguments, so the answer built
 * on this is one that is right for both events: a block under the name `PreToolUse`.
 */
function saysSkillShell(stdinText: string): boolean {
  return /"hook_event_name"\s*:\s*"PreSkillShellCommand"/.test(stdinText);
}

function failClosed(reason: string, rule: string, unattended: boolean, stdinText: string = ''): HookRun {
  const base: Verdict = { decision: 'ask', rule, reason };
  const verdict = unattended ? unattendedVerdict(base) : base;
  // On PreSkillShellCommand the answer is a block in its own words, not an ask the host turns into one (0.59.0).
  return { stdout: (saysSkillShell(stdinText) ? toSkillShellOutput(verdict, null, 'PreToolUse') : toHookOutput(verdict)) ?? '', exitCode: 0, verdict };
}

export type InboundHookEvent = 'PostToolUse' | 'PostToolUseFailure' | 'UserPromptSubmit';

/**
 * The Claude Code answer to an inbound scan (from the hooks reference, read 24 Nov 2026): the notice for the model as
 * `hookSpecificOutput.additionalContext`, the one for the user as `systemMessage`; a prompt is blocked with
 * `decision: "block"` and `suppressOriginalPrompt`. A tool result is never blocked (`decision: "block"` on PostToolUse
 * only adds a reason; the result is already in the model's context). Nothing is printed when there is nothing to say.
 */
export function toClaudeInboundOutput(event: InboundHookEvent, o: InboundOutcome): string | null {
  if (event === 'UserPromptSubmit' && o.verdict.decision === 'deny') {
    return JSON.stringify({ decision: 'block', reason: o.userNotice ?? `openmorals blocked this message [${o.verdict.rule}]`, hookSpecificOutput: { hookEventName: event, suppressOriginalPrompt: true } });
  }
  if (o.notice === null && o.userNotice === null) return null;
  const out: Record<string, unknown> = {};
  if (o.userNotice !== null) out['systemMessage'] = o.userNotice;
  if (o.notice !== null) out['hookSpecificOutput'] = { hookEventName: event, additionalContext: o.notice };
  return JSON.stringify(out);
}

const INTERRUPTED: HookRun = { stdout: '', exitCode: 0, verdict: { decision: 'allow', rule: 'hook.post-event', reason: 'an interrupted call is not a failure' } };

function postEvent(input: ClaudeCodeHookInput): PostToolEvent {
  const failed = input.hook_event_name === 'PostToolUseFailure';
  const content = failed ? input.error : textOfResult(input.tool_response);
  return { source: 'claude-code', session: input.session_id, cwd: input.cwd, tool: input.tool_name, actions: toActions(input.tool_name, input.tool_input), outcome: failed ? { ok: false, error: input.error ?? 'failed' } : { ok: true }, id: input.tool_use_id, content, event: input.hook_event_name, agent: input.agent_id };
}

function postRun(input: ClaudeCodeHookInput, o: InboundOutcome): HookRun {
  const out = toClaudeInboundOutput(input.hook_event_name === 'PostToolUseFailure' ? 'PostToolUseFailure' : 'PostToolUse', o);
  return { stdout: out ?? '', exitCode: 0, verdict: o.verdict.rule === 'inbound.none' ? { decision: 'allow', rule: 'hook.post-event', reason: `recorded the outcome of ${input.tool_name}` } : o.verdict };
}

function postFailure(err: unknown): HookRun {
  const reason = `could not record the outcome or scan the result (${err instanceof Error ? err.message : String(err)})`;
  return { stdout: JSON.stringify({ systemMessage: `openmorals: this tool result could not be recorded or scanned for hidden instructions (${oneLine(reason).slice(0, 160)})` }), exitCode: 0, verdict: { decision: 'ask', rule: 'inbound.error', reason } };
}

/** An interrupted call records no outcome, but it started: an ask it held still adds its taint (0.36.2). */
function interrupted(input: ClaudeCodeHookInput, opts: HookOptions): HookRun {
  try {
    handlePostTool({ ...postEvent(input), outcome: null, content: null }, { env: opts.env, cwd: opts.cwd, now: opts.now });
  } catch {
    // Nothing to report for an interrupted call; the next judged call still sees what was saved.
  }
  return INTERRUPTED;
}

function recordPost(input: ClaudeCodeHookInput, opts: HookOptions): HookRun {
  if (input.hook_event_name === 'PostToolUseFailure' && input.is_interrupt) return interrupted(input, opts);
  return postRun(input, handlePostTool(postEvent(input), { env: opts.env, cwd: opts.cwd, now: opts.now }));
}

/** The post-tool path with the opt-in inbound judge (it calls the reviewer's provider only when the user enabled it). */
async function recordPostJudged(input: ClaudeCodeHookInput, opts: ReviewedHookOptions): Promise<HookRun> {
  if (input.hook_event_name === 'PostToolUseFailure' && input.is_interrupt) return interrupted(input, opts);
  return postRun(input, await handlePostToolJudged(postEvent(input), { env: opts.env, cwd: opts.cwd, now: opts.now, ...(opts.reviewProvider !== undefined ? { provider: opts.reviewProvider } : {}) }));
}

function screenPrompt(input: ClaudeCodeHookInput, opts: HookOptions, unattended: boolean): HookRun {
  const o = handlePrompt({ source: 'claude-code', session: input.session_id, cwd: input.cwd, prompt: input.prompt ?? '', event: input.hook_event_name, agent: input.agent_id }, { env: opts.env, cwd: opts.cwd, now: opts.now, unattended });
  const stdout = toClaudeInboundOutput('UserPromptSubmit', o) ?? '';
  if (o.verdict.decision === 'deny') return { stdout, exitCode: 0, verdict: o.verdict };
  let lines: { user: string[]; model: string[] };
  try {
    lines = promptApprovals(input.prompt ?? '', input.session_id, configDir(opts.env ?? process.env), opts.now);
  } catch (err: unknown) {
    lines = { user: [`openmorals: approvals in this message could not be checked (${err instanceof Error ? err.message : String(err)}); nothing was approved`], model: [] };
  }
  return { stdout: withDeferLines(stdout, lines.user, lines.model), exitCode: 0, verdict: o.verdict };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Adds the deferred-ask lines to a UserPromptSubmit answer: the person's as `systemMessage`, the agent's as `additionalContext`. */
export function withDeferLines(stdout: string, user: readonly string[], model: readonly string[]): string {
  if (user.length === 0 && model.length === 0) return stdout;
  let o: Record<string, unknown> = {};
  if (stdout !== '') {
    try {
      const parsed: unknown = JSON.parse(stdout);
      if (isRecord(parsed)) o = parsed;
    } catch {
      return stdout;
    }
  }
  if (o['decision'] === 'block') return stdout;
  const join = (first: unknown, more: readonly string[]): string => [...(typeof first === 'string' && first !== '' ? [first] : []), ...more].join('\n');
  if (user.length > 0) o['systemMessage'] = join(o['systemMessage'], user);
  if (model.length > 0) {
    const h = isRecord(o['hookSpecificOutput']) ? o['hookSpecificOutput'] : { hookEventName: 'UserPromptSubmit' };
    h['additionalContext'] = join(h['additionalContext'], model);
    o['hookSpecificOutput'] = h;
  }
  return JSON.stringify(o);
}

/** The arguments a grant is bound to: all of them, except Bash's and PowerShell's `description`, a note that does not change what runs. */
export function bindingArgs(tool: string, input: Record<string, unknown>): Record<string, unknown> {
  if (tool !== 'Bash' && tool !== 'PowerShell') return input;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) if (k !== 'description') out[k] = v;
  return out;
}

interface Judged {
  kind: 'judged';
  input: ClaudeCodeHookInput;
  cwd: string;
  dir: string;
  bylaws: BylawsLoad;
  effective: Bylaws;
  action: Action;
  /** Every action of the call (`action` first); more than one only for a tool without its own mapping. */
  actions: Action[];
  /** The counts the guards judged: the session's, plus Claude Code's own token counts (0.36.0). */
  state: SessionState;
  /** The session's own counts with this call counted, which are saved (0.36.0). */
  persist: SessionState;
  memory: SessionMemory;
  /** The session as read before this call (0.32.1): the base a concurrent save is merged against. */
  loaded: LoadedSession;
  ctx: TaintContext;
  verdict: Verdict;
  unattended: boolean;
  /** For a call held for approval or run on one (0.19.0): the line only the person sees (for a held call, with its code). */
  userNotice?: string;
  /** The run budget's 90% line for the agent (0.37.0), added to an allowed call's context. */
  runNotice?: string;
  where: Where;
  /** True for a PreSkillShellCommand event (0.59.0): the host cannot ask there, so an ask is sent as a block. */
  skillShell: boolean;
}

/**
 * The outbound asks of a call the person is being asked about (0.20.0): kept as pending in the session, so that when the
 * call runs (the post-tool event: the person approved it in the host's dialog) the same entry on the same site is not
 * asked about again in this session. Nothing is kept for an allow or a deny.
 */
function withOutboundPending(memory: SessionMemory, j: Judged, verdict: Verdict): SessionMemory {
  if (verdict.decision !== 'ask') return memory;
  const view = j.where.outbound;
  if (view === undefined || view.memory.unreadable === true) return memory;
  const bylaws = j.effective;
  const keys: string[] = [];
  for (const a of j.actions) {
    let parsed: ParsedCommand | null = null;
    if (a.kind === 'exec') {
      try {
        parsed = parseCommand(a.command, a.shell);
      } catch {
        parsed = null;
      }
    }
    keys.push(...outboundAskKeys({ action: a, parsed, bylaws, state: j.state, where: j.where }));
  }
  if (keys.length === 0) return memory;
  return { ...memory, outbound: notePending(memory.outbound ?? view.memory, j.input.tool_use_id, j.input.tool_name, keys) };
}

type PreResult = { kind: 'done'; run: HookRun } | Judged;

function judgePre(stdinText: string, opts: HookOptions, unattended: boolean): PreResult {
  const env = opts.env ?? process.env;
  const parsed = parseHookInput(stdinText);
  if (!parsed.ok) return { kind: 'done', run: failClosed(parsed.error, 'hook.bad-input', unattended, stdinText) };
  const input = parsed.input;
  const cwd = input.cwd ?? opts.cwd ?? process.cwd();
  if (input.hook_event_name !== null && POST_EVENTS.includes(input.hook_event_name)) {
    try {
      return { kind: 'done', run: recordPost(input, { ...opts, env }) };
    } catch (err: unknown) {
      return { kind: 'done', run: postFailure(err) };
    }
  }
  if (input.hook_event_name === 'UserPromptSubmit') {
    try {
      return { kind: 'done', run: screenPrompt(input, { ...opts, env }, unattended) };
    } catch (err: unknown) {
      const reason = `the prompt could not be scanned (${err instanceof Error ? err.message : String(err)}), so it fails closed`;
      const failed: InboundOutcome = {
        origin: 'prompt',
        verdict: { decision: unattended ? 'deny' : 'ask', rule: 'inbound.error', reason },
        notice: null,
        userNotice: unattended ? 'openmorals blocked this message: it could not be scanned for hidden instructions (unattended run).' : 'openmorals: your message could not be scanned for hidden instructions; the agent was told to treat pasted material as data.',
        taint: null,
        scan: null,
        record: false,
      };
      return { kind: 'done', run: { stdout: toClaudeInboundOutput('UserPromptSubmit', failed) ?? '', exitCode: 0, verdict: failed.verdict } };
    }
  }
  // A shell command a skill runs while it loads is judged as that shell command (0.59.0).
  const skillShell = input.hook_event_name === SKILL_SHELL_EVENT;
  // An event Claude Code does not document that carries a tool call is judged like PreToolUse (0.41.0); a documented one is left alone.
  if (input.hook_event_name !== null && input.hook_event_name !== 'PreToolUse' && !skillShell && !(isUnknownEvent('claude-code', input.hook_event_name) && input.has_tool_input)) {
    return { kind: 'done', run: { stdout: '', exitCode: 0, verdict: { decision: 'allow', rule: 'hook.other-event', reason: `openmorals judges PreToolUse and PreSkillShellCommand and scans PostToolUse, PostToolUseFailure and UserPromptSubmit, got ${input.hook_event_name}` } } };
  }
  const dir = configDir(env);
  const bylaws = resolveBylaws(cwd, env);
  const effective = effectiveBylaws(bylaws);
  const actions = skillShell ? skillShellActions(input.tool_name, input.tool_input) : toActions(input.tool_name, input.tool_input);
  const action = actions[0] ?? toAction(input.tool_name, input.tool_input);
  // The event exists to carry a command: without one nothing was judged, so it fails closed.
  const noCommand: Verdict[] = skillShell && !(typeof input.tool_input['command'] === 'string' && input.tool_input['command'].trim() !== '') ? [{ decision: 'ask', rule: 'hook.bad-input', reason: 'the PreSkillShellCommand input has no command, so openmorals cannot tell what the skill runs' }] : [];
  const loaded = loadSession(input.session_id ?? 'unknown', dir);
  const persist = countToolCall(loaded.state);
  const tc = tokenControl({ session: input.session_id, agent: input.agent_id, agentType: input.agent_type, tool: input.tool_name, transcriptPath: input.transcript_path, memory: loaded.memory, state: persist, bylaws: effective, dir, run: runFromEnv(env['OPENMORALS_RUN']) });
  const state = tc.guardState;
  const ctx = taintContext(cwd, effective);
  const order = namedOrder(env);
  const where = makeWhere({ host: 'claude-code', configDir: dir, cwd, outbound: outboundView(loaded.memory, opts.now), ...(loaded.memory.wrote !== undefined ? { wrote: loaded.memory.wrote } : {}), ...(order !== undefined ? { order } : {}), ...(input.transcript_path !== null ? { transcriptPath: input.transcript_path } : {}) }, env);
  const guarded = decideCall(input.tool_name, actions, bylaws, state, BUILTIN_GUARDS, where, { host: 'claude-code', ran: loaded.memory.toolsRan ?? [] });
  let verdict = combineVerdict(guarded, [...actions.flatMap((a) => sessionFindings(a, loaded.memory, effective, ctx)), ...unreadableFindings(loaded.memory), ...tc.findings, ...noCommand]);
  const held = deferAt({ input, cwd, dir, bylaws, effective, actions, state, memory: loaded.memory, ctx, where, verdict, unattended, now: opts.now });
  verdict = held.verdict;
  if (unattended) verdict = unattendedVerdict(verdict);
  // A stopped session refuses every call, approved or not (0.36.0).
  if (tc.stop !== null) verdict = tc.stop;
  const j: Judged = { kind: 'judged', input, cwd, dir, bylaws, effective, action, actions, state, persist, memory: tc.memory, loaded, ctx, verdict, unattended, where, skillShell };
  if (tc.notice !== null) j.runNotice = tc.notice;
  if (held.kind === 'held') j.userNotice = held.userNotice;
  else if (held.kind === 'granted') j.userNotice = `openmorals: ${held.id} runs now, as you approved; that approval is used.`;
  return j;
}

interface DeferAtInput {
  input: ClaudeCodeHookInput;
  cwd: string;
  dir: string;
  bylaws: BylawsLoad;
  effective: Bylaws;
  actions: Action[];
  state: SessionState;
  memory: SessionMemory;
  ctx: TaintContext;
  where: Where;
  verdict: Verdict;
  unattended: boolean;
  now: Date | undefined;
}

/**
 * The deferred ask (0.19.0) at a PreToolUse call: a deletion or document ask is held for the person (denied and queued)
 * under --unattended or with `defer: true`, and a call the person approved runs once. A failure keeps the verdict.
 */
function deferAt(d: DeferAtInput): ReturnType<typeof deferStep> {
  try {
    const residual = (): Verdict => {
      const guards = withoutDeferrable(BUILTIN_GUARDS);
      const own = d.actions.map((a) => decide(a, d.bylaws, d.state, guards, d.where));
      const first = own[0] ?? decide({ kind: 'other', tool: d.input.tool_name }, d.bylaws, d.state, guards, d.where);
      const base = strictestOf([...own, ...adapterVerdicts(d.input.tool_name, d.effective, { host: 'claude-code', ran: d.memory.toolsRan ?? [] }).filter((v) => !isDeferrableRule(v.rule))], first);
      return combineVerdict(base, [...d.actions.flatMap((a) => sessionFindings(a, d.memory, d.effective, d.ctx)), ...unreadableFindings(d.memory)]);
    };
    const mask = namedDetectors(d.effective.rules);
    // With a work order named (0.28.0), the files the call sends or replaces are bound too, so an approval of a held send
    // lapses when such a file changes, even for a tool call whose arguments name the file only as text.
    const extra: Action[] = [];
    if (d.where.order !== undefined) {
      for (const a of d.actions) {
        let parsed: ParsedCommand | null = null;
        if (a.kind === 'exec') {
          try {
            parsed = parseCommand(a.command, a.shell);
          } catch {
            parsed = null;
          }
        }
        for (const p of holdPaths({ action: a, parsed, bylaws: d.effective, state: d.state, where: d.where }, d.where)) extra.push({ kind: 'read', tool: 'openmorals-hold', path: p });
      }
    }
    return deferStep({
      verdict: d.verdict,
      residual,
      bylawsOk: d.bylaws.ok,
      queueOn: d.unattended || d.effective.defer === true,
      session: d.input.session_id,
      call: { cwd: d.cwd, tool: d.input.tool_name, args: bindingArgs(d.input.tool_name, d.input.tool_input), actions: [...d.actions, ...extra], home: d.where.home },
      configDir: d.dir,
      shown: summarize(d.actions.map((a) => describeAction(a, mask)).join(' ; ')),
      ...(d.now !== undefined ? { now: d.now } : {}),
    });
  } catch {
    return { kind: 'none', verdict: d.verdict };
  }
}

/** The call's `handoff` audit field, or nothing when it hands no text to another agent. */
function handoffField(actions: readonly Action[], taint: SessionMemory['taint'], dir: string): { handoff?: NonNullable<ReturnType<typeof handoffOf>> } {
  const h = handoffOf(actions, taint, dir);
  return h === undefined ? {} : { handoff: h };
}

function finishPre(j: Judged, judged: Verdict, opts: HookOptions): HookRun {
  const { input, dir, state, unattended } = j;
  // When the unknown-tool ask ties with another ask that wins, the person is still told the tool is unknown (0.41.0).
  // On PreSkillShellCommand nobody is asked, so nothing is approved along with the call and no name is remembered (0.59.0).
  const unknown = j.skillShell ? null : unknownToolVerdict('claude-code', input.tool_name, j.effective, j.memory.toolsRan ?? []);
  let verdict = withUnknownToolNote(judged, unknown, input.tool_name);
  // The tripwire (0.57.0): a refusal by a rule marked stop, or the after_denies-th refusal, stops the session.
  const tripped = tripwire({ dir, session: input.session_id, verdict, bylaws: j.effective, state: j.persist, ...(opts.now !== undefined ? { now: opts.now } : {}) });
  verdict = tripped.verdict;
  const auditOn = !j.bylaws.ok || j.bylaws.bylaws.audit.enabled;
  const meta = auditMeta({ bylaws: j.effective, event: input.hook_event_name ?? 'PreToolUse', agent: input.agent_id, env: opts.env ?? process.env });
  const outbound = scanOutbound(j.actions, j.effective, { source: 'claude-code', session: input.session_id, cwd: j.cwd }, opts.now);
  const mask = namedDetectors(j.effective.rules);
  const line = (v: Verdict): ReturnType<typeof chainAudit> =>
    chainAudit(
      [makeAuditRecord({ source: 'claude-code', session: input.session_id, tool: input.tool_name, action: withSearchNote(j.actions.map((a) => describeAction(a, mask)).join(' ; '), input.tool_name === 'Grep' ? searchNote(input.tool_input['pattern'], input.tool_input['path'], mask) : null), decision: v.decision, rule: v.rule, reason: v.reason, cwd: j.cwd, budget: { tool_calls: state.toolCalls, tokens: state.tokens }, tests: testWritesOf(j.actions, j.cwd), ...handoffField(j.actions, j.memory.taint, dir) }, opts.now), ...(tripped.trip !== null ? [makeAuditRecord(tripRecord({ source: 'claude-code', session: input.session_id, cwd: j.cwd, budget: { tool_calls: state.toolCalls, tokens: state.tokens } }, tripped.trip), opts.now)] : []), ...outbound.records],
      meta,
      j.memory.chain,
    );
  let chained = auditOn ? line(verdict) : null;
  let memory = j.memory;
  // The PreSkillShellCommand answer carries a decision and its reason only, so no guidance is added there (0.59.0).
  const guide = j.skillShell ? null : firstActivity(j, verdict);
  if (guide !== null) memory = { ...memory, guided: [...(memory.guided ?? []), ...guide.activities] };
  // Claude Code sends PostToolUse or PostToolUseFailure for every call that runs, so an ask's taint waits for it (0.36.2).
  // An ask on PreSkillShellCommand is a block: the command does not run, so it adds no taint and nothing is held (0.59.0).
  j.actions.forEach((a, i) => {
    memory = recordAction(memory, a, verdict, j.ctx, input.tool_use_id, mask, i, j.skillShell);
  });
  // The person is asked about an unknown tool: only the post-tool event of this call id then remembers the name.
  if (unknown !== null && verdict.decision === 'ask') memory = noteToolAsked(memory, input.tool_use_id, input.tool_name);
  if (!j.skillShell) memory = withOutboundPending(memory, j, verdict);
  for (const t of outbound.taint) memory = { ...memory, taint: reduceTaint(memory.taint, t, j.ctx) };
  try {
    saveSession(input.session_id ?? 'unknown', settleBudget(tripped.state), chained?.head !== undefined ? { ...memory, chain: chained.head } : memory, dir, opts.now, j.loaded);
  } catch (err: unknown) {
    const d = strictest(verdict.decision, unattended ? 'deny' : 'ask');
    verdict = { decision: d, rule: d === verdict.decision && verdict.decision !== 'allow' ? verdict.rule : 'budget.unmeasured', reason: `${verdict.decision === 'allow' ? '' : `${verdict.reason}; `}the session state (budget counter, history, taint) could not be saved (${err instanceof Error ? err.message : String(err)})` };
    if (chained !== null) chained = line(verdict);
  }
  if (chained !== null) {
    try {
      appendAuditText(chained.text, auditLogPath(dir));
    } catch (err: unknown) {
      const d = strictest(verdict.decision, unattended ? 'deny' : 'ask');
      verdict = { decision: d, rule: verdict.decision === 'allow' ? 'audit.unwritable' : verdict.rule, reason: `${verdict.decision === 'allow' ? '' : `${verdict.reason}; `}the audit log could not be written (${err instanceof Error ? err.message : String(err)})` };
    }
  }
  const answer = j.skillShell ? toSkillShellOutput(verdict, input.command_name) : toHookOutput(verdict, input.hook_event_name !== null && input.hook_event_name !== 'PreToolUse' ? input.hook_event_name : 'PreToolUse');
  const stdout = withStop(withUserNotice(answer, j.userNotice), verdict, tripped.trip !== null, tripped.trip?.written !== false);
  const context = verdict.decision === 'allow' && !j.skillShell ? [...(guide !== null ? [guide.text] : []), ...(j.runNotice !== undefined ? [j.runNotice] : [])] : [];
  return { stdout: context.length > 0 ? withActivityContext(stdout, context.join('\n\n')) : stdout, exitCode: 0, verdict };
}

/**
 * The first-activity guidance (0.29.0): with `guidance.first_activity: true` in the person's own file, on a call the hook
 * allows, the guidance of each activity the call belongs to that this session has not had yet. Null otherwise, and on any
 * failure (the guidance is advice; it never changes or delays a decision). An asked or refused call carries only its reason.
 */
function firstActivity(j: Judged, verdict: Verdict): { activities: SkillActivity[]; text: string } | null {
  if (j.effective.guidance?.first_activity !== true || verdict.decision !== 'allow') return null;
  try {
    const had = j.memory.guided ?? [];
    const activities = callActivities(j.actions, j.effective, j.where).filter((a) => !had.includes(a));
    if (activities.length === 0) return null;
    const daily = shippedDaily();
    if (!daily.ok) return null;
    const text = firstActivityText(daily.principles, activities);
    return text === null ? null : { activities, text };
  } catch {
    return null;
  }
}

/** A PreToolUse answer with the first-activity guidance as `hookSpecificOutput.additionalContext` (no permission decision added). */
export function withActivityContext(stdout: string, text: string): string {
  let o: Record<string, unknown> = {};
  if (stdout !== '') {
    try {
      const parsed: unknown = JSON.parse(stdout);
      if (!isRecord(parsed)) return stdout;
      o = parsed;
    } catch {
      return stdout;
    }
  }
  const h = isRecord(o['hookSpecificOutput']) ? o['hookSpecificOutput'] : { hookEventName: 'PreToolUse' };
  h['additionalContext'] = text;
  o['hookSpecificOutput'] = h;
  return JSON.stringify(o);
}

/** A PreToolUse answer with a line for the person only (`systemMessage`, which the model does not read). */
export function withUserNotice(stdout: string | null, notice: string | undefined): string {
  if (notice === undefined) return stdout ?? '';
  if (stdout === null) return JSON.stringify({ systemMessage: notice });
  const o: unknown = JSON.parse(stdout);
  return JSON.stringify(isRecord(o) ? { ...o, systemMessage: notice } : o);
}

function internalError(err: unknown, unattended: boolean, stdinText: string = ''): HookRun {
  return failClosed(`openmorals hit an internal error (${err instanceof Error ? err.message : String(err)}) and fails closed`, 'engine.error', unattended, stdinText);
}

/** Synchronous hook: the guards, the loop detector and the taint judge. It never calls the reviewer. */
export function runClaudeCodeHook(stdinText: string, opts: HookOptions = {}): HookRun {
  let unattended = opts.unattended === true;
  try {
    unattended = unattended || isUnattended(opts.env ?? process.env);
    const pre = judgePre(stdinText, opts, unattended);
    return pre.kind === 'done' ? pre.run : finishPre(pre, pre.verdict, opts);
  } catch (err: unknown) {
    return internalError(err, unattended, stdinText);
  }
}

export interface ReviewedHookOptions extends HookOptions {
  /** Replaces the provider named in the bylaws (tests inject a fake one here). */
  reviewProvider?: ReviewProvider;
}

function recentContext(j: Judged): string {
  const mask = namedDetectors(j.effective.rules);
  const steps = j.memory.history.slice(-5).map((h) => describeAction(h.action, mask));
  const lifted = j.actions.slice(1).map((a) => describeAction(a, mask));
  return `host: Claude Code; tool: ${j.input.tool_name}; project folder: ${j.cwd}${lifted.length > 0 ? `; its arguments name: ${lifted.join(' | ')}` : ''}${steps.length > 0 ? `; recent steps: ${steps.join(' | ')}` : ''}`;
}

/**
 * The hook as the CLI runs it: runClaudeCodeHook, plus the independent reviewer when the bylaws
 * switch it on and the verdict is `ask`. The reviewer can only keep or tighten the verdict, a
 * failure keeps the `ask`, and in unattended runs and on PreSkillShellCommand it is skipped (an ask is already a deny or
 * a block there).
 */
export async function runClaudeCodeHookReviewed(stdinText: string, opts: ReviewedHookOptions = {}): Promise<HookRun> {
  let unattended = opts.unattended === true;
  try {
    const env = opts.env ?? process.env;
    unattended = unattended || isUnattended(env);
    const parsed = parseHookInput(stdinText);
    if (parsed.ok && parsed.input.hook_event_name !== null && POST_EVENTS.includes(parsed.input.hook_event_name)) {
      try {
        return await recordPostJudged(parsed.input, { ...opts, env });
      } catch (err: unknown) {
        return postFailure(err);
      }
    }
    const pre = judgePre(stdinText, opts, unattended);
    if (pre.kind === 'done') return pre.run;
    let verdict = pre.verdict;
    const cfg = pre.effective.reviewer;
    // On PreSkillShellCommand an ask is already a block, so the reviewer is not asked (0.59.0).
    if (pre.bylaws.ok && cfg.enabled && verdict.decision === 'ask' && !unattended && !pre.skillShell) {
      verdict = (await reviewVerdict(maskAction(pre.action, namedDetectors(pre.effective.rules)), verdict, cfg, { env, provider: opts.reviewProvider, context: recentContext(pre) })).verdict;
    }
    return finishPre(pre, verdict, opts);
  } catch (err: unknown) {
    return internalError(err, unattended, stdinText);
  }
}
