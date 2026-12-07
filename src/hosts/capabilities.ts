/**
 * What each agent host does with openmorals' answers and with a hook that fails, as its own docs say. One source for
 * `openmorals doctor` (the host-safety checks) and for the ask-and-failure table in docs/host-settings.md, which
 * `scripts/host-table.mjs` writes from this file (a test checks the page matches).
 *
 * Each entry is a claim about someone else's software that can go out of date: `checked` says when its docs were read.
 *
 */

export type HostId = 'claude-code' | 'codex' | 'gemini-cli' | 'opencode' | 'openclaw' | 'grok-build' | 'antigravity';

/** How the host takes openmorals' "ask": shown to the person (`yes`), sent as a block the model must take to the person (`as-block`), or not enforced by the host (`no`). */
export type AskSupport = 'yes' | 'as-block' | 'some' | 'no';

export interface HostCapability {
  id: HostId;
  name: string;
  /** openmorals ships a hook or plugin for this host (`openmorals init --agent`). */
  adapter: boolean;
  ask: AskSupport;
  /** What happens to an ask, in a sentence. */
  askDetail: string;
  /** The host runs a call when its hook crashes, times out or answers in a way it cannot read, unless `failFlag` is set. */
  failOpen: boolean | 'unknown';
  /** What happens when the hook fails, in a sentence. */
  failDetail: string;
  /** The host's own switch that makes a failed hook block the call; null when it has none. */
  failFlag: string | null;
  /** A setting an administrator or the person can use to stop the project's hooks from running; null when none is documented. */
  hooksOff: string | null;
  /** Where the host reads hooks from, as its docs give them. */
  hookFiles: string[];
  /** The host docs this entry rests on. */
  sources: string[];
  /** When the sources were read. None of these host behaviours was seen in a live run by openmorals' tests. */
  checked: string;
}

export const HOST_CAPABILITIES: readonly HostCapability[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    adapter: true,
    ask: 'yes',
    askDetail: 'Claude Code shows the ask to the person. One event cannot ask: a shell command a skill runs while it loads (`PreSkillShellCommand`, v2.1.332 and later; hooks reference read 7 Dec 2026). There openmorals blocks the command and tells the model to take the question to the person.',
    failOpen: true,
    failDetail: 'Claude Code runs the call when the hook crashes, times out or cannot start, unless the hook has `"onFailure": "block"` (v2.1.295 and later). In Code Mode (experimental, v2.1.329 and later) a timeout refuses the call and any other failure goes on to the permission checks, unless the hook has `"onFailure": "block"`.',
    failFlag: '"onFailure": "block"',
    hooksOff: '`disableAllHooks` in any settings file; `allowManagedHooksOnly` in managed settings stops user, project, local and plugin hooks',
    hookFiles: ['.claude/settings.json', '.claude/settings.local.json', '~/.claude/settings.json', 'managed settings'],
    sources: ['https://code.claude.com/docs/en/hooks.md', 'https://code.claude.com/docs/en/code-mode.md'],
    checked: '2026-12-05',
  },
  {
    id: 'codex',
    name: 'Codex',
    adapter: true,
    ask: 'as-block',
    askDetail: 'Codex hooks cannot ask, so openmorals blocks the call and tells the model to take the question to the person.',
    failOpen: true,
    failDetail: 'Codex runs the call when the hook errors, times out or answers in a way it cannot read. It has no setting to change that.',
    failFlag: null,
    hooksOff: '`allow_managed_hooks_only` in `requirements.toml` stops hooks that are not managed; project hooks run only once trusted in `/hooks`',
    hookFiles: ['.codex/hooks.json', '.codex/config.toml', '~/.codex/hooks.json', 'requirements.toml'],
    sources: ['https://learn.chatgpt.com/docs/hooks'],
    checked: '2026-12-04',
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    adapter: true,
    ask: 'yes',
    askDetail: 'Gemini CLI shows the ask to the person; with `OPENMORALS_GEMINI_ASK=deny` openmorals blocks instead.',
    failOpen: true,
    failDetail: 'Gemini CLI runs the call when the hook times out, exits with an unexpected code or prints JSON it cannot read. It has no setting to change that.',
    failFlag: null,
    hooksOff: null,
    hookFiles: ['.gemini/settings.json', '~/.gemini/settings.json'],
    sources: ['https://geminicli.com/docs/hooks/reference.md'],
    checked: '2026-11-26',
  },
  {
    id: 'opencode',
    name: 'opencode',
    adapter: true,
    ask: 'some',
    askDetail: 'opencode V2 shows the ask through its permission hook; V1 cannot ask, so openmorals blocks the call and tells the model to take the question to the person.',
    failOpen: false,
    failDetail: 'opencode blocks the call when the plugin throws.',
    failFlag: null,
    hooksOff: null,
    hookFiles: ['.opencode/plugins/', '~/.config/opencode/plugins/'],
    sources: ['https://opencode.ai/docs/build/plugins/server.md', 'https://opencode.ai/docs/build/plugins/migrate-v1.md'],
    checked: '2026-11-26',
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    adapter: true,
    ask: 'yes',
    askDetail: 'OpenClaw shows the ask as an approval.',
    failOpen: false,
    failDetail: 'OpenClaw blocks the call when the plugin throws or times out.',
    failFlag: null,
    hooksOff: null,
    hookFiles: ['.openclaw/plugins/openmorals/'],
    sources: ['https://docs.openclaw.ai/plugins/hooks/reference', 'https://docs.openclaw.ai/plugins/hooks/tool-policy'],
    checked: '2026-11-26',
  },
  {
    id: 'grok-build',
    name: 'Grok Build',
    adapter: false,
    ask: 'no',
    askDetail: 'Only a deny blocks: an ask from a hook does not stop the call. openmorals has no Grok Build adapter, so it cannot turn an ask into a block there.',
    failOpen: true,
    failDetail: 'Grok Build runs the call when the hook times out, crashes or prints output it cannot read, unless the hook has `"failClosed": true` (on `PreToolUse` and `UserPromptSubmit` only).',
    failFlag: '"failClosed": true',
    hooksOff: null,
    hookFiles: ['.grok/hooks/*.json', '~/.grok/hooks/*.json', '.claude/settings.json', '.cursor/hooks.json'],
    sources: ['https://docs.grok.com/build/features/hooks.md'],
    checked: '2026-12-05',
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    adapter: false,
    ask: 'yes',
    askDetail: 'Antigravity hooks can ask (`ask`, `force_ask`), but openmorals has no Antigravity adapter yet.',
    failOpen: 'unknown',
    failDetail: 'Antigravity does not document what its CLI does when a hook fails; the Gemini API\'s agent hooks treat a crash or timeout as an approval.',
    failFlag: null,
    hooksOff: null,
    hookFiles: ['.agents/hooks.json', '~/.gemini/config/hooks.json'],
    sources: ['https://antigravity.google/docs/hooks.md', 'https://ai.google.dev/gemini-api/docs/agent-hooks'],
    checked: '2026-12-04',
  },
];

export function hostCapability(id: HostId): HostCapability {
  const c = HOST_CAPABILITIES.find((h) => h.id === id);
  if (c === undefined) throw new Error(`no host capability for ${id}`);
  return c;
}
