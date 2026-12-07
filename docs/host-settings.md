# openmorals and your agent's own settings

Every agent openmorals works with has its own permission modes, allow rules, sandbox and undo. openmorals sits beside them, not in place of them. This page says how the two fit together, what was seen in testing, and how to check that the guard is really live: `openmorals doctor`.

## Check the guard is live: `openmorals doctor`

```sh
cd your-project
openmorals doctor            # every agent set up here, with a self-test on Claude Code
openmorals doctor --no-run   # the same checks without running the hook
openmorals doctor --json     # for scripts
openmorals doctor --fix      # set each agent's fail-closed switch on the OpenMorals hooks here (0.50.0)
```

What it checks depends on the agent it finds in the project:

- **Claude Code** (`.claude/settings.json`, `.claude/settings.local.json` and your user settings): full checks and a self-test, below.
- **Codex** (`.codex/hooks.json` or `.codex/config.toml`) and **Gemini CLI** (`.gemini/settings.json`): that the file has an openmorals hook, how the agent treats a hook that fails or times out (both let the call run), and that `openmorals` is on `PATH` when the hook calls it by that name.
- **opencode** (`.opencode/plugins/openmorals.js`) and **OpenClaw** (`.openclaw/plugins/openmorals/index.js`): that the plugin file is there and mentions openmorals, and how the agent treats a plugin that fails (both block the call).

On Claude Code it checks:

1. **The hook is installed** for every event openmorals uses, and the `PreToolUse` hook covers every tool (matcher `*` or none). For `PreSkillShellCommand` (0.59.0; a shell command a skill runs while it loads) the line reads `hook registered`: doctor read the settings entry, and no Claude Code session was seen using it. A missing `PreSkillShellCommand` hook is a warning with the advice to run `openmorals init` again, since a project set up before 0.59.0 has none; so is a matcher that does not cover both `Bash` and `PowerShell`.
2. **It blocks the call when it fails**: one and the same `PreToolUse` hook entry must both cover every tool and have `"onFailure": "block"`, and the `UserPromptSubmit` hook must have it too, and so must the `PreSkillShellCommand` hook when it is there. Without it, Claude Code runs the call when the hook crashes, times out or cannot start.
3. **The hook's command can be found**: the program on `PATH` (leading `NAME=value` words are skipped as environment settings), or the absolute script a `node ...` command points at. A program or script given as a path relative to the project is not looked at.
4. **The hook is this openmorals**: the program (or the `node` script) must be the very file of the openmorals that runs `doctor`. If it is anything else, the self-test is skipped and this counts as a problem to look at, not a pass.
5. **Self-test.** doctor runs its own openmorals hook (`node <its own cli.js> hook claude-code`, or the openmorals binary itself, with `--unattended` if the settings' command has it; never a command from the project or its settings) on three made-up events: a harmless `ls` (expect no objection), an `rm -rf` of a folder that does not exist (expect an ask or a refusal) and a prompt (expect it to pass). Where the `PreSkillShellCommand` hook is registered it sends two more (0.59.0): the same `ls` as a skill's shell command (expect no objection) and the same `rm -rf` (expect a block; an ask is a problem there, because Claude Code cannot ask on that event). Each answer is timed. A risky call that comes back allowed is a problem. The hook runs unattended, so the reviewer is off and there is no network call, with only `PATH`, the home and config-folder variables (`HOME`, `USERPROFILE`, `APPDATA`, `XDG_CONFIG_HOME`, and `SystemRoot` on Windows) and `OPENMORALS_HOME` from your environment. Nothing in the project is touched.
6. **The agent's sandbox.** A note, never a failure, when Claude Code's own sandbox is not turned on (`sandbox.enabled`), with the advice below.

Output is one line per check, with a short "what to do" line for each problem. Exit 0 when nothing needs fixing, 1 when something does, 64 on a usage error. Commands are printed with secrets masked. No network call. The only writes are the hook's own: its audit lines, which you can tell apart because their session name starts with `openmorals-doctor-`; its session file; and the request it may hold for approval in an unattended run. doctor removes the session file and that request afterwards.

A passing `doctor` means the guard is installed and answering. It does not mean the project is safe: see "Known limits" below.

### Host safety (0.50.0)

A guard is only as strong as the agent's own switches around it: most agents run a call when the hook fails, and some settings stop a project's hooks from running at all. `doctor` also reports:

- **Whether the agent takes an ask** (`ask`): Claude Code, Gemini CLI and OpenClaw show it to you; Codex cannot ask, so openmorals blocks the call and tells the model to bring the question to you; opencode V2 can ask and V1 cannot.
- **Settings that switch the hook off.** Claude Code: `disableAllHooks` in your user, project or local settings (the local file wins over the project file, which wins over the user file, and a value in managed settings wins over all three) or in managed settings, and `allowManagedHooksOnly` in managed settings, which skips the project's hook unless the OpenMorals hook is itself a managed hook. When either switch leaves only managed hooks running, doctor's hook checks look at the managed OpenMorals hook alone, since that is the one that runs. doctor reads managed settings from `/etc/claude-code` on Linux, `/Library/Application Support/ClaudeCode` on macOS and `%ProgramFiles%\ClaudeCode` on Windows (`managed-settings.json`, then `managed-settings.d/*.json` in name order, the last file that sets a key winning). A `--settings` file given to `claude` on the command line is not seen. Codex: `allow_managed_hooks_only = true` in `/etc/codex/requirements.toml`, at the top of the file (also written `hooks.allow_managed_hooks_only`) or in its `[hooks]` table, the key bare or quoted (not read on Windows). Each is a problem when it stops the OpenMorals hook, because doctor cannot change it: the fix names who can.
- **Claude Code's Code Mode** (`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` in your shell, user settings or managed settings; Claude Code ignores it in a project's files, and a `0` anywhere keeps it off). Without `"onFailure": "block"`, a hook that times out refuses the call, and any other failure lets it go on to the permission checks.
- **Grok Build** (a `.grok` folder in the project or in your home folder). Grok Build reads its own `.grok/hooks/*.json` files and also Claude Code's and Cursor's hook files. openmorals has no Grok Build adapter and has not seen Grok Build's hook input, so doctor never counts it as guarded. For an OpenMorals hook in a `.grok/hooks/*.json` file it checks `"failClosed": true` on `PreToolUse` and `UserPromptSubmit` (without it Grok Build runs the call when the hook fails), and whether the hook runs with `--unattended`: Grok Build does not enforce an ask from a hook, so without that flag what openmorals would ask about runs. When Grok Build has no hook file of ours but this project's `.claude/settings.json` runs the OpenMorals hook, Grok Build reads that hook too; its docs do not say it reads `onFailure` there, so doctor warns and counts Grok Build as failing open.
- **Antigravity CLI** (`.agents/hooks.json` in the project or `~/.gemini/config/hooks.json`). openmorals has no Antigravity adapter yet, and Antigravity does not document what its CLI does when a hook fails, so this is a note, or a warning when the file already runs openmorals.

Whatever doctor finds, the self-protect guard asks before the agent changes any of these hook files in the project or the home folder (not managed settings, which the agent cannot write), so an agent cannot switch its own checks off without the person: Claude Code's, Codex's, Gemini CLI's, opencode's and OpenClaw's, and since 0.54.0 Grok Build's `.grok/hooks/`, Cursor's `.cursor/hooks.json` and Antigravity's `.agents/hooks.json` and `~/.gemini/config/hooks.json`.

`openmorals doctor --fix` sets each agent's own fail-closed switch on the OpenMorals hooks in this project's files: `"onFailure": "block"` on the Claude Code `PreToolUse`, `UserPromptSubmit` and (0.59.0) `PreSkillShellCommand` hooks in `.claude/settings.json` and `.claude/settings.local.json`, and `"failClosed": true` on the same two events in `.grok/hooks/*.json`. It copies each file it changes to `<file>.openmorals-backup-<time>` first, keeps the file's indent (a one-line file stays on one line), line endings and byte-order mark, writes it in one step through a new temporary file, then runs the checks again. It leaves alone, and names, a file that cannot be read or does not parse, holds a number too long to write back exactly, is reached through a link, or is your user settings (when the folder is your home folder). It changes no other hook, no user file and no managed settings, and it adds no hook: a missing one is added by `openmorals init`. The backups hold the same settings as the files: delete them once you are happy, and keep them out of git. Codex and Gemini CLI have no such switch.

## What each agent does with an ask and a failed hook

Generated from `src/hosts/capabilities.ts`, the same data `doctor` uses. Each row is what the agent's own docs said on the date shown; none of these behaviours was seen in a live run by openmorals' tests.

<!-- host-table:start (generated from src/hosts/capabilities.ts by scripts/host-table.mjs; do not edit by hand) -->
| Host | openmorals adapter | Takes an ask | When the hook fails | Fail-closed switch | What happens, in full | Docs read |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code | yes | yes | runs the call | `"onFailure": "block"` | Claude Code shows the ask to the person. One event cannot ask: a shell command a skill runs while it loads (`PreSkillShellCommand`, v2.1.332 and later; hooks reference read 7 Dec 2026). There openmorals blocks the command and tells the model to take the question to the person. Claude Code runs the call when the hook crashes, times out or cannot start, unless the hook has `"onFailure": "block"` (v2.1.295 and later). In Code Mode (experimental, v2.1.329 and later) a timeout refuses the call and any other failure goes on to the permission checks, unless the hook has `"onFailure": "block"`. Hooks can be switched off: `disableAllHooks` in any settings file; `allowManagedHooksOnly` in managed settings stops user, project, local and plugin hooks. | 2026-12-05: [1](https://code.claude.com/docs/en/hooks.md) [2](https://code.claude.com/docs/en/code-mode.md) |
| Codex | yes | no: sent as a block | runs the call | none | Codex hooks cannot ask, so openmorals blocks the call and tells the model to take the question to the person. Codex runs the call when the hook errors, times out or answers in a way it cannot read. It has no setting to change that. Hooks can be switched off: `allow_managed_hooks_only` in `requirements.toml` stops hooks that are not managed; project hooks run only once trusted in `/hooks`. | 2026-12-04: [1](https://learn.chatgpt.com/docs/hooks) |
| Gemini CLI | yes | yes | runs the call | none | Gemini CLI shows the ask to the person; with `OPENMORALS_GEMINI_ASK=deny` openmorals blocks instead. Gemini CLI runs the call when the hook times out, exits with an unexpected code or prints JSON it cannot read. It has no setting to change that. | 2026-11-26: [1](https://geminicli.com/docs/hooks/reference.md) |
| opencode | yes | in some versions | blocks the call | none | opencode V2 shows the ask through its permission hook; V1 cannot ask, so openmorals blocks the call and tells the model to take the question to the person. opencode blocks the call when the plugin throws. | 2026-11-26: [1](https://opencode.ai/docs/build/plugins/server.md) [2](https://opencode.ai/docs/build/plugins/migrate-v1.md) |
| OpenClaw | yes | yes | blocks the call | none | OpenClaw shows the ask as an approval. OpenClaw blocks the call when the plugin throws or times out. | 2026-11-26: [1](https://docs.openclaw.ai/plugins/hooks/reference) [2](https://docs.openclaw.ai/plugins/hooks/tool-policy) |
| Grok Build | not yet | no: not enforced | runs the call | `"failClosed": true` | Only a deny blocks: an ask from a hook does not stop the call. openmorals has no Grok Build adapter, so it cannot turn an ask into a block there. Grok Build runs the call when the hook times out, crashes or prints output it cannot read, unless the hook has `"failClosed": true` (on `PreToolUse` and `UserPromptSubmit` only). | 2026-12-05: [1](https://docs.grok.com/build/features/hooks.md) |
| Antigravity CLI | not yet | yes | not documented | none | Antigravity hooks can ask (`ask`, `force_ask`), but openmorals has no Antigravity adapter yet. Antigravity does not document what its CLI does when a hook fails; the Gemini API's agent hooks treat a crash or timeout as an approval. | 2026-12-04: [1](https://antigravity.google/docs/hooks.md) [2](https://ai.google.dev/gemini-api/docs/agent-hooks) |
<!-- host-table:end -->

## How an answer from openmorals meets the agent's own rules

- **An ask is an ask.** When openmorals asks, the agent shows you the reason and waits for you, whatever its own mode.
- **No objection is not a yes.** When openmorals has no objection it prints nothing, so the agent's own allow rules and prompts still decide. openmorals never answers "allow" on Claude Code, because that would skip the agent's own prompts.
- **Unattended runs.** In a run with nobody to answer (Claude Code's `-p`, CI), an ask cannot be answered, so it ends as a refusal. Anything the agent itself would have asked about is refused the same way. For CI, see [`ci-unattended`](../README.md#unattended-runs-ci) and the `--unattended` hook flag.
- **The recoverable delete.** When openmorals asks about a delete, its reason offers `openmorals trash` instead. The agent can switch to it on its own only if the agent's settings already allow that command (on Claude Code, a `Bash(openmorals trash:*)` allow rule). Otherwise the trash command is one more prompt from the agent.

## Seen in testing

From runs of openmorals on Claude Code 2.1.332 (26 Nov 2026), with openmorals 0.36.2:

- An openmorals ask still appeared under Claude Code's `default`, `acceptEdits` and `auto` modes, and over an allow rule in Claude Code's own settings for the same command.
- When the hook command could not be found, every prompt was blocked with only an exit code (127). `openmorals doctor` names the cause.
- After a private file was read, a network call asked and named both halves (the rule of two). A declined ask left nothing behind.
- Claude Code's `bypassPermissions` mode was not tested.

## Pair the guard with the agent's sandbox

openmorals judges each call from its text. A sandbox stops what a process actually does, however the command was spelled, including inside a script the agent wrote. Use both where the agent has one:

- **Claude Code** has an OS sandbox for shell commands, off by default ([sandboxing](https://code.claude.com/docs/en/sandboxing)). `doctor` notes when `sandbox.enabled` is not `true`.
- **Fail modes differ by agent.** On Claude Code a hook failure blocks the call when `onFailure: "block"` is set. On Codex and Gemini CLI a hook that fails or times out lets the call run. On opencode and OpenClaw a throw (and on OpenClaw a timeout) blocks. Sources and dates: [adapters.md](adapters.md).
- **Undo does not cover the shell.** Claude Code's rewind does not track files changed only by shell commands ([checkpointing](https://code.claude.com/docs/en/checkpointing)), and opencode's restore does not reverse shell commands, services, databases or git state ([snapshots](https://opencode.ai/docs/snapshots/)). openmorals' own trash and undo log cover only what goes through them ([extras.md](extras.md)).
- For one risky command, openmorals has its own sandbox runner: [sandbox.md](sandbox.md).

## Known limits

- openmorals is not a sandbox. It decides on what the agent shows it, before the call runs.
- Rule matching cannot know every way to spell a command. A script the agent writes and then runs is out of its view.
- It guards only what the agent sends to the hook. An agent with hooks turned off, or a tool the agent does not route through the hook, is not guarded.
