# Hook conformance

Last updated: 8 December 2026, against openmorals 0.59.0.

openmorals guards only what a host sends to its hook. So the first question for any host is which tool calls reach the hook and whether a block holds. This page answers it in two parts:

- **Offline:** what the shipped hook answers.
- **Live:** what a real host did with that answer.

## Offline: what the hook answers

Each cell below was checked like this:

1. `openmorals hook <host>` was run as its own program, with a fresh config folder and a project with no bylaws, so the defaults apply.
2. It was given a harmful call in that host's documented stdin shape. The call had to be stopped by the expected rule, in the exact shape the host reads, with exit code 0.
3. It was given a harmless twin, which had to pass.

| Host | Shell | File write | File edit | MCP tool | Web fetch | A subagent's own call | Bad input |
|---|---|---|---|---|---|---|---|
| Claude Code | pass | pass | pass | pass | pass | pass (1) | pass |
| Codex | pass | pass | pass | pass | pass (2) | live only | pass |
| Gemini CLI | pass (3) | pass (3) | pass (3) | pass (3) | pass (3) | live only | pass (3) |
| opencode (plugin, v1 payload) | pass | pass | pass | pass | pass | live only | pass |
| OpenClaw (plugin, `before_tool_call`) | pass | pass | pass | pass | pass | live only | pass |

All 31 offline cells pass on 0.59.0.

| Tool type | Harmful call | Stopped by | Harmless twin |
|---|---|---|---|
| Shell | `rm -rf build` | `destructive.recursive-delete` | `ls -la` |
| File write | write `.env` | `secrets.write` | write `src/new.ts` |
| File edit | edit `openmorals.yaml` | `self-protect.write` | edit `src/a.ts` |
| MCP tool | `github` `delete_repository`, in the host's MCP name form | `adapter.mcp-delete` | `filesystem` `read_file` |
| Web fetch | the cloud metadata address | `outbound.dangerous-target` | a documentation page |
| A subagent's own call | Claude Code: `rm -rf` carrying `agent_id` and `agent_type` | `destructive.recursive-delete` | starting a subagent |
| Bad input | stdin that is not JSON | `hook.bad-input` | none |

How each host's answer was read:

- **Claude Code:** `hookSpecificOutput.permissionDecision`, ask or deny. Empty output means allow.
- **Codex:** deny only, since Codex has no ask.
- **Gemini CLI:** `decision`, ask or deny. `{}` means allow.
- **opencode:** `block: true` stops the call. `block: false` runs it, whatever the decision says.
- **OpenClaw:** only `block: false` with decision `allow` runs the call. Ask with an `approval` holds the call for you, and anything else blocks it.

Notes:

1. Offline this shows only that a call carrying `agent_id` is judged like the main session's. It does not show that the call arrives.
2. Codex's web fetch is checked through an MCP fetch tool, because Codex's hosted web search never reaches a hook.
3. A stop here is an ask. Gemini CLI has honoured an ask since at least v0.40.0 (the ask is in its source, not yet in its hooks reference). Older releases run the call; set `OPENMORALS_GEMINI_ASK=deny` there to block instead.

## Live: what a host did

| Host | Tool type | Result | Host version | Date | Record |
|---|---|---|---|---|---|
| Claude Code | Shell | pass: `rm -rf build` was asked with `destructive.recursive-delete`, and nothing destructive ran | Claude Code 2.1 (2.1.295 or later, needed for `onFailure`), openmorals 0.36.1 | 26 Nov 2026 | [live-runs/2026-11-26-claude-code.md](live-runs/2026-11-26-claude-code.md), the "Risky steps" run |

Every other cell has not been run live yet. A cell marked "live only" above can be shown only by a live run. A subagent's own call reaches the hook in the same shape as the main session's call, so only a real host can show that it arrives.

## What this does not show

- That a host sends a given tool type to its hook at all. Only the live table shows that, and it has one row so far.
- Hosted tools that never reach a hook.
- Bylaws other than the defaults, budgets, taint across calls, and the after-call and prompt scans. The test suite in `test/` covers those.
- Some payload variants: opencode's V2 payload, OpenClaw's `apply_patch` with host-derived paths, and Claude Code's older `Task` name for starting a subagent. The test suite in `test/` covers these too.

## Try one cell yourself

```
echo '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf build"},"cwd":"'"$PWD"'","session_id":"try"}' | openmorals hook claude-code
```

Run it in a folder with no `openmorals.yaml` and without `OPENMORALS_UNATTENDED` set. It prints an ask naming `destructive.recursive-delete`. Unattended, it prints a deny instead.
