# What is changing for agents, and what openmorals is considering

Written 5 Dec 2026 for 0.46.0. Every idea below is **Proposed**: nothing here is built or promised. The facts each name a source, read on 4 or 5 Dec 2026; this area moves quickly. For where openmorals stands today, see [where-it-fits.md](where-it-fits.md).

## Four changes that matter to a guard

1. **Hooks often fail open.** In Codex, a hook error or timeout can let the tool run; in Google's Gemini API managed agents a crashed hook counts as allow; Grok Build allows on failure unless `failClosed` is set; and since November Claude Code in Code Mode no longer denies on a hook error unless `"onFailure": "block"` is set. A guard is only as strong as these flags.
2. **Skills and MCP travel; hooks do not.** Agent Skills runs on more than 70 platforms and now sits at the Agentic AI Foundation. Agent Plugins 1.0 leaves hooks out on purpose; the Agentic AI Foundation says they lack "consistent semantics or security models across clients". Each host keeps its own hook schema, and "ask" is the least portable answer (Codex's pre-tool hook does not support it; Antigravity has the richest set).
3. **Agents run longer, in the cloud, and pay for things.** Anthropic reports a tester running Claude Opus 5.5 unattended for more than 18 hours, and one session directing a dozen others; OpenAI and Meta have shipped always-on agents with their own computer, and some pay with a wallet; Stripe Link approves each purchase today, with per-task budgets planned.
4. **In one benchmark, the harness mattered more than the model.** In OverEager-Bench, across four coding agents, the permissive harnesses had out-of-scope action rates of 5.4–27.7%, against 0.2–4.5% for the one that asks first; the paper finds the harness mattered more than the model.

## What this means for openmorals

openmorals judges actions, not words, so it already works with any model. What varies is the host. The same engine is reached through the host's hook where there is one, through `guardCall` or `openmorals guard --json` inside programs ([embedding.md](../embedding.md)), through `openmorals run` around a host ([run-command.md](../run-command.md)), and through the merge checks where there is no hook at all ([merge-verdict.md](../merge-verdict.md)). A skill can carry and explain the guard, but a skill is text the model may ignore, so it is never the guard itself ([ADR 0004](../adr/0004-enforcement-outside-the-model.md)).

## Ideas under consideration (Proposed)

| Idea | What it would do |
|---|---|
| Host-safety check | `doctor` already reports whether each host's hook is installed and how the host treats a failed hook; it would also report whether the host honours ask and whether managed settings can turn user hooks off, cover more hosts, and offer to set the fail-closed flag where the host has one, only on your yes |
| Scan more package formats | the scanner already reads `SKILL.md` and Claude Code plugin manifests; it would also read Agent Plugins 1.0, Antigravity and Codex plugin manifests |
| Replay a rule change | re-judge your audit log under a proposed rule file and show which past actions would now be asked about or refused, without changing the log |
| A published answer table | for each host: what happens to allow, ask, deny and a hook error, and what openmorals sends instead |
| Antigravity | a hook entry for Antigravity CLI through `openmorals guard --json`, after more live runs |
| A work order as a mandate | an approved order declares scope, budget and expiry, so a long run needs one approval up front rather than many; deny rules never change |
| Decisions as OpenTelemetry spans | each decision written as a span to a local file, so tracing tools can show it; the GenAI conventions have no attributes for approvals yet |
| A cross-host score | the same scripted tasks run through each host, with and without the guard, scored by the final state of the workspace, misses published |

Outside what we consider ours: an agent identity or payment system, a simulation environment, a model that can allow actions (the optional reviewer can only make an answer stricter, [ADR 0007](../adr/0007-reviewer-can-only-escalate.md)), an LLM gateway or a hosted console ([ADR 0001](../adr/0001-a-guard-layer-not-a-factory-platform-or-standard.md), [ADR 0016](../adr/0016-no-proxy-or-gateway-for-now.md)).

## Sources

- Codex hooks: https://learn.chatgpt.com/docs/hooks
- Gemini API agent hooks: https://ai.google.dev/gemini-api/docs/agent-hooks
- Antigravity hooks: https://antigravity.google/docs/hooks.md
- Grok Build hooks: https://docs.grok.com/build/agents-window/hooks
- Claude Code v2.1.329 notes (Classmethod): https://dev.classmethod.jp/en/articles/20261120-cc-updates-v2-1-329/
- Agent Skills at the Agentic AI Foundation: https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation
- Agent Plugins 1.0: https://vercel.com/blog/introducing-agent-plugins and https://aaif.io/blog/from-skills-and-tools-to-portable-agent-plugins
- Claude Opus 5.5: https://anthropic.com/news/claude-opus-5-5
- OpenAI DevDay 2026: https://openai.com/index/devday-2026-recap/
- Meta Muse: https://about.fb.com/news/2026/09/introducing-muse
- OverEager-Bench: https://arxiv.org/html/2605.18583
- Stripe Link for agents: https://stripe.com/blog/helping-personal-agents-shop-more-intelligently-and-reliably-with-link
- OpenTelemetry GenAI agent spans: https://raw.githubusercontent.com/open-telemetry/semantic-conventions-genai/main/docs/gen-ai/gen-ai-agent-spans.md
