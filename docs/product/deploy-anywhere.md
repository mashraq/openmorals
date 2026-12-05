# Where openmorals can run, and what it gives on each platform

Written 5 Dec 2026 for 0.48.0. Platform facts name a source, read on 5 Dec 2026; hosts change quickly. Every idea below is **Proposed**: nothing here is built or promised beyond what the linked docs already describe.

## The honest promise

openmorals is not the same thing on every platform, and it should not pretend to be. What it can offer everywhere is one rule file judging actions wherever an action can be seen:

- **Before the action runs**, where the host waits for an answer: a pre-tool hook ([adapters.md](../adapters.md), [host-settings.md](../host-settings.md)).
- **Inside your own program**, where your code calls `guardCall`, `openmorals guard --json` or Python `guard()` and obeys the answer ([embedding.md](../embedding.md)).
- **At the merge**, where nothing waits for an answer: `diff-class` as a required check ([merge-verdict.md](../merge-verdict.md)).
- **As advice**, where nothing else is possible: a skill or instructions file the model reads and may ignore. That is never the guard ([ADR 0004](../adr/0004-enforcement-outside-the-model.md)).

Chat apps, mobile apps and cloud personal agents (Claude.ai chat, ChatGPT, the Gemini app and others) give users no place to put a check in front of an action today. There, openmorals can only offer advice and a scan of what you install (`openmorals scan`, [scanner.md](../scanner.md)); the app's own confirmations decide.

## By kind of platform

| Kind | Examples | Best route | What it really gives |
|---|---|---|---|
| Coding agents on your machine with an adapter | Claude Code (run live), Codex CLI, Gemini CLI, opencode, OpenClaw | the built adapter's pre-tool hook | enforcement, weakened where the host lets a tool run when a hook fails or does not honour "ask" |
| Coding agents with documented hooks and no adapter yet | Copilot CLI, VS Code agent, Cursor, Grok Build, Qwen Code, Kimi Code CLI, Factory Droid, Antigravity | none yet (see the ideas below) | none yet, except where the host reads the Claude Code hook file |
| Coding agents in the cloud | Claude Code on the web, Copilot cloud agent, Codex cloud | the repository's hook where the host loads it (today only Claude Code's hook); everywhere, the merge check | enforcement in some sessions; the merge check covers all of them; your user-level rule file is not on the cloud machine |
| Claude desktop tasks (Cowork) | Cowork | a Claude plugin carrying the hook (proposed, below) | enforcement if the hook can start in the session (to be tested) |
| Chat, mobile and personal agents | Claude.ai chat, ChatGPT, Gemini app | skills as advice; `scan` before you install | advice only |
| Notebooks | Google Colab | `pip install openmorals` once published ([distribution.md](../distribution.md)), and call `guard()` before each tool in your agent code | your program enforces it |
| Agent frameworks | Claude Agent SDK, OpenAI Agents SDK, LangGraph, CrewAI, Google ADK, Vercel AI SDK | the framework's pre-tool callback calling `guard()` | as strong as the callback |
| Eval and observability platforms | Arize AX and Phoenix, any OpenTelemetry backend | `openmorals judge`, proposed below; today, call `guard()` from your own evaluator | scoring, after the fact |
| CI and git | GitHub Actions, any CI, pre-commit | `diff-class` and `scan` on the change | a merge gate for every agent that opens a pull request |

One finding worth knowing now: some agents read another host's hook file. VS Code's agent reads a repository's `.claude/settings.json`, so the Claude Code hook that `openmorals init` writes may also be started by it, with its own tool names and its own handling of "ask" and failures.

## Ideas under consideration (Proposed)

| Idea | What it would do |
|---|---|
| `doctor` names every agent that will start the hook | report which other agents read the installed hook file, and how each treats ask and a hook error |
| A per-host answer table | for each host: what happens to allow, ask, deny and a hook error, printed by `init` |
| A Claude plugin | one install that carries the hook to Claude Code and Cowork, and the skills (as advice) to Claude chat |
| A floor under AI merge approvers | check an AI approval policy file against `diff-class`, and flag rules that would let an AI alone approve a change to CI, agent configuration, secrets or dependencies |
| `openmorals judge` | a read-only scorer for recorded tool calls (JSONL or OpenTelemetry agent spans), so eval platforms and recorded cloud runs can be scored with the same rules; writes nothing to your own log |
| A pre-commit entry | `scan` and `diff-class` on staged changes |
| Cloud setup snippets | install the hook in cloud sessions, and have `doctor` say when your user-level rule file is absent |
| One adapter for Claude-shaped hosts | Copilot, Qwen Code, Factory Droid and Grok Build share Claude Code's hook shape |
| A local MCP interceptor | judge MCP tool calls on any host, over stdio, with no network listener |

Not planned: a guard written in bash (it cannot parse shell safely and would be a second engine), a hosted service that chat apps call, an orchestrator or "agent OS", or a model that can allow actions ([ADR 0001](../adr/0001-a-guard-layer-not-a-factory-platform-or-standard.md), [ADR 0016](../adr/0016-no-proxy-or-gateway-for-now.md), [ADR 0007](../adr/0007-reviewer-can-only-escalate.md)).

## Sources

- Claude Code hooks: https://code.claude.com/docs/en/hooks.md
- Claude Code cloud environments: https://code.claude.com/docs/en/cloud-environments.md
- Claude plugin support across platforms: https://claude.com/docs/plugins/platform-support.md
- Codex hooks: https://learn.chatgpt.com/docs/hooks
- ChatGPT developer mode and MCP apps: https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-apps-in-chatgpt
- GitHub Copilot hooks: https://docs.github.com/en/copilot/concepts/agents/hooks
- VS Code agent hooks: https://code.visualstudio.com/docs/agent-customization/hooks.md
- Antigravity hooks: https://antigravity.google/docs/hooks?tab=ide
- Qwen Code hooks: https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/
- Kimi Code CLI hooks: https://moonshotai.github.io/kimi-code/en/customization/hooks
- Gemini Agent in Gemini Apps: https://support.google.com/gemini/answer/16596215
- Colab MCP server: https://developers.googleblog.com/en/announcing-the-colab-mcp-server-connect-any-ai-agent-to-google-colab/
- Phoenix code evaluators: https://www.arize.com/docs/phoenix/evaluation/server-evals/code-evaluators.md
- Arize AX online code evaluators: https://arize.com/docs/ax/concepts/evaluators/online-code-evaluators.md
- Vercel AI SDK tool approvals: https://ai-sdk.dev/docs/agents/tool-approvals.md
