# Where openmorals fits

Written 4 Dec 2026 for 0.45.0. The landscape below moves quickly; each claim names its source, read on that date. Nothing here was installed or benchmarked against openmorals.

## The design in one page

```
   you (approve an ask, merge, send)
        ▲
   ┌────┼───────────────────────────────────────────────────────────────┐
   │ agent host: Claude Code, Codex CLI, Gemini CLI, opencode, OpenClaw │
   │   model ──► tool call ──► hook ──► openmorals decide()             │
   │                                    allow / ask / deny + reason     │
   │   rules: openmorals.yaml (your user file is a floor; a project     │
   │          file and packs can only tighten it)                       │
   └──────────────────────────────┬─────────────────────────────────────┘
                                  ▼
             audit log ─► audit and oversight reports
             case rows ─► openmorals eval (scores its own guards)
             diffs ─► openmorals diff-class (may this merge unread?)
```

- **One rule file you own** (`openmorals.yaml`), the same under every host it supports.
- **One decision function** that answers allow, ask or deny before a tool runs, names the rule and the reason, and builds the reason from the parsed action, not from what the agent says it is doing.
- **No model and no network on the decision path.** An optional model reviewer can only make an answer stricter ([ADR 0007](../adr/0007-reviewer-can-only-escalate.md)).
- **Fails closed**: when it cannot judge, it asks ([ADR 0005](../adr/0005-fail-closed-ask-on-error.md)). It never grants a permission the host would not ([ADR 0009](../adr/0009-never-grant-permission-the-host-would-not.md)).
- **Evidence at the merge**: `diff-class` and the test-integrity checks read a diff from any agent, including agents that expose no hook ([merge-verdict.md](../merge-verdict.md)).
- **A score of its own guards** with `openmorals eval`, which is a regression check against its own case rows, not a catch rate on attacks nobody wrote down ([eval.md](../eval.md)).

Around that core: trash and restore instead of delete, a scanner for skills and MCP configs before install, the taint judge (untrusted input, private data and an outward send meeting in one session), twelve packs that only tighten, a one-command OS sandbox, and `guardCall` (Preview) for agents built on an SDK. The full list is in [features.md](features.md); the four layers it touches (learn, guard, review, score) are in [layers.md](layers.md).

Team features (one floor members cannot loosen, enforced in CI, reports across members) live in a separate package ([ADR 0003](../adr/0003-apache-2-core-and-a-separate-team-package.md)). The rule for what is in this repository: if one person on one machine needs it to be safe, it is here.

## What else is out there, by kind

| Kind | Examples (Dec 2026) | What it covers | How openmorals relates |
|---|---|---|---|
| The host's own controls | Claude Code permissions, hooks, auto mode and managed settings; Codex approval policy, sandbox and hooks; Gemini and Antigravity CLI settings | Everything for that one host, often with a second model that approves actions | Runs inside them and only adds friction. Use them first ([comparison.md](../comparison.md)). |
| Enterprise suites | Microsoft Agent 365: Defender discovers local agents including Claude Code and GitHub Copilot CLI, with runtime Audit or Block mode for both, generally available on Windows (Ignite, Nov 2026) | Org-wide discovery, identity, data loss prevention, admin consoles | Different buyer and scope. openmorals is local, open and per user; it has no console. |
| Open-source hook guards | `destructive_command_guard`, `ptuf`, `termaxa`, `cc-safety-net`, `fazhi`, `ccgate`, `hookwise`, Apache Magpie `agent-guard`, the Microsoft Agent Governance Toolkit, APort's Open Agent Passport guard | Asking or blocking risky shell commands before they run; some add policy languages or signed audit | The closest neighbours. openmorals adds a user floor across five hosts (one run live), failing closed, flows across calls (taint), undo, install scanning, merge evidence and its own score. Several of the others are simpler, and some fail open on a timeout or a parse error by design. |
| Agent-security companies | discovery, posture and runtime policy for agents across devices, cloud and SaaS | Organisations, managed centrally | openmorals is not a managed service. |
| Software factories and agent platforms | Factory, Warp's Oz, Devin, OpenHands | Running many agents and harnesses end to end | A factory is a place openmorals can run (a host, or `guardCall` in an SDK), not something it replaces ([software-factories.md](../software-factories.md); [ADR 0001](../adr/0001-a-guard-layer-not-a-factory-platform-or-standard.md)). |
| Evaluation and observability | LangSmith, Braintrust, Arize, Galileo | Grading and tracing an agent's work | openmorals grades only its own guards. |
| Standards in progress | OWASP's Agent Control Standard (announced Sept 2026: how agent platforms expose middleware hooks and how safety policies are enforced through them); the Open Agent Passport spec | A common way to describe runtime controls | openmorals writes no standard of its own; it reads and tests the open formats that exist rather than competing with them ([ADR 0001](../adr/0001-a-guard-layer-not-a-factory-platform-or-standard.md)). |

A per-product fact sheet of guardrail libraries, classifiers, gateways and sandboxes is in [comparison.md](../comparison.md).

## Where it fits

openmorals is useful in three places, and only there:

1. **One rule file that holds across agents.** If you use more than one coding agent, or want the same rules on every machine, the hosts' own settings do not carry over to each other. Your `openmorals.yaml` does.
2. **Evidence at boundaries you own.** The merge check and the test-integrity checks work on any diff, wherever it was written, including by agents in a vendor's cloud that expose no hook.
3. **A guard you can audit.** Every decision is plain code with its test rows; known limits are listed in [design-principles-and-limits.md](design-principles-and-limits.md) and next to each feature. A classifier or an approver model cannot give you that.

## When you may not need it

- You use one host, its own permissions and sandbox are set the way you want, and you do not need the same rules elsewhere. The host's controls already cover the common mistakes.
- You need an organisation-wide console, identity and data loss prevention. That is an enterprise suite's job.
- Your agent runs where no hook is offered (a chat assistant, a browser agent, a cloud agent). Only the merge checks apply there.
- You want protection from an agent that sets out to get round its rules. A hook reads tool calls, not what a program it starts does; only an OS sandbox closes that ([design-principles-and-limits.md](design-principles-and-limits.md)).

## What is not settled yet

- Only Claude Code has been run live, once ([live-runs](../live-runs/README.md)); the other four adapters are built from their documentation. "The same under every agent" is designed for, not yet shown.
- It is not published to npm or PyPI, and no binary has been released ([distribution.md](../distribution.md)).
- How much the hosts' own modes already stop of what the guards ask about has not been measured. That number decides how much the tool-call guard adds on its own.

## Sources

- Microsoft Agent 365 at Ignite 2026: https://techcommunity.microsoft.com/blog/agent-365-blog/whats-new-in-microsoft-agent-365-ignite-2026/4571753
- Apache Magpie agent-guard: https://magpie.apache.org/docs/tools/agent-guard/readme
- Open Agent Passport, "Before the Tool Call": https://arxiv.org/html/2603.20953v1
- OWASP Agent Control Standard: https://genai.owasp.org/agent-control-standard/
- Factory, "From coding agents to software factories": https://factory.com/news/software-factory
- `destructive_command_guard`: https://github.com/Dicklesworthstone/destructive_command_guard
- Host controls compared product by product: [comparison.md](../comparison.md)
- Other hook guards (search results, not each read): https://docs.rs/crate/ptuf/0.4.1 ; https://docs.rs/crate/termaxa ; https://www.greptile.com/grepository/kenryu42/cc-safety-net/docs/hook-routing-and-tool-adapters ; https://forum.cursor.com/t/fazhi-a-pretooluse-hook-that-stops-deletes-and-git-push-without-asking-open-source-mit/177351 ; https://pkg.go.dev/github.com/tak848/ccgate@v0.8.0 ; https://docs.rs/crate/hookwise/1.0.1
- Microsoft Agent Governance Toolkit: https://opensource.microsoft.com/blog/2026/04/02/introducing-the-agent-governance-toolkit/
