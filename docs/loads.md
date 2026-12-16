# openmorals loads: what each agent would load here

**Built (0.66.0), Preview.** A read-only report of what each coding agent would load in this project and for you: its instruction files, its skills and its memory files; since 0.69.0 also its hooks (events and counts) and its MCP servers (names only), with an estimate of how many tokens its instruction files and skills take. It writes nothing, and no agent is run.

```sh
openmorals loads
openmorals loads --agent claude-code --agent codex
openmorals loads --json
openmorals loads --project ../other-app --home /tmp/test-home
openmorals loads --help
```

`--project <dir>` and `--home <dir>` (0.69.0) report on that folder instead of the current one and your home folder; a relative path is taken from the current folder. `--help` (or `-h`) prints the usage and reads nothing.

## What it prints

For each agent in the table, one line that names it and says "not checked in a live run" (or "checked in a live run", when a recorded run has checked that agent's row; none has yet) and the day its documentation was read. Then, where something was found:

- **Instructions:** the instruction files it would read here, each with its level (`project`, or `user` for a file under your home folder, shown as `~/`), its size in bytes and an estimate in tokens (0.69.0). A file that is only read because another imports it (`@AGENTS.md` in `CLAUDE.md`) says so.
- **Skills:** each skill it would load, by name and folder, and the size of its `SKILL.md` with an estimate in tokens (0.69.0).
- **Size (an estimate)** (0.69.0): the instruction files and `SKILL.md` files added up, in bytes and about how many tokens. The estimate is one token for every 4 bytes, a rule of thumb: no model is asked, and a real count depends on the model and the text. A link or a file whose size is unknown is left out and counted as "not counted". An agent may load only a skill's name and description until the skill is used; the report does not say which agents do, so the skills part is the most their `SKILL.md` files could add, not what a session starts with.
- **Memory:** its memory files, by name and size only. A memory file is never opened, so what it says never appears in the report, and it gets no estimate.
- **Hooks** (0.69.0), where the table says where the agent reads them: each hook file that is here, with its level and each event with how many hooks it has (`PreToolUse 2, Stop 1`); "none" when the file has no hooks; "could not be read" with why when it is not valid JSON or not in a shape the report reads, never a count of 0. Then whether the OpenMorals hook is among them ("yes, on PreToolUse in .claude/settings.json", "not among them", or "unknown" when a file could not be read; what "yes" checks is under [What it does not show](#what-it-does-not-show)), and what the agent's documentation says happens when a hook fails or times out, with the address of the page and the day it was read ("not in the table" where the pages read do not say). A hook's command is never shown.
- **MCP servers** (0.69.0), where the table says where the agent reads them: each file that is here, with the names of the servers it configures. A server's command, arguments, environment and address are never shown.
- **Links on the way:** a file or folder that is a link is shown with where it points and is not looked into.

Every line of the text report is printed with its control and format characters made visible (0.70.0): a file name, folder name, server name, path or link target holding an escape, a bell, a carriage return, a line break, a C1 control or a direction mark shows it as `\u{1b}`, `\u{7}`, `\u{d}`, `\u{a}` and so on, so a name an agent chose cannot clear the screen, set the window title or overwrite a line. Other text, including names in other scripts, is printed as it is.

Then three lists across all agents:

- **Loads in every project:** your user-level instruction files and skills, with the agents that read each one. They reach every session of that agent, whatever the project. Also, where Claude Code is used here, your claude.ai skills: see [Your claude.ai skills in every Claude Code session](#your-claudeai-skills-in-every-claude-code-session).
- **Read twice:** one skill name in two folders that one agent reads (for example `.agents/skills/review` and `.claude/skills/review`, both read by Cursor). The two copies can differ.
- **Not read:** files that are there and that an agent does not read, with why: `AGENTS.md` beside a `CLAUDE.md` that does not import it (Claude Code), or a second file where an agent reads only the first one it finds.

`--json` prints the same as one JSON object (`LoadsReport` in [API.md](../API.md#openmorals-loads-and-loadsreport-preview-0660)). JSON escapes the C0 controls itself; since 0.70.0 DEL, the C1 controls, format characters and the line and paragraph separators are escaped too (`\u009b`), so the output holds none of them raw and reads back to the same names.

## Your claude.ai skills in every Claude Code session

Claude Code v2.1.273 and later copies the skills in your claude.ai account into every Claude Code session in the terminal, one way, at the start of the session, unless your user settings say `"syncClaudeAiSkills": false`. They then load in every project, like a skill in `~/.claude/skills`, though no file of them is in any folder `loads` reads. Claude's help page says this does not happen when Claude Code runs with an API key or on Amazon Bedrock. Source: [Use skills in Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude.md) and the changelog entry of 17 Sep 2026, [Claude Code syncs skills and plugins](https://claude.com/changelog/claude-code-syncs-skills-and-plugins), both read 8 Dec 2026.

`loads` reads `~/.claude/settings.json` for that key, and only when Claude Code shows signs of being used for you (a `~/.claude` folder or a `~/.claude.json` file); otherwise it says nothing about it.

| `~/.claude/settings.json` | Under "Loads in every project" | `accountSkills[].state` in `--json` |
|---|---|---|
| not there, or there without the key | the line that your claude.ai skills load in every Claude Code terminal session, with the setting that stops it | `loads` |
| `"syncClaudeAiSkills": true` | the same line, saying it is set to true | `loads` |
| `"syncClaudeAiSkills": false` | nothing | `off` |
| not valid JSON, too large or cannot be read (also under "Could not read"; exit 2) | "Could not tell whether...", with why and the setting that stops it | `unknown` |
| a link (not followed), or the key set to anything but `true` or `false` | "Could not tell whether...", with why | `unknown` |

It never writes the setting. To stop the copying, add `"syncClaudeAiSkills": false` to `~/.claude/settings.json` yourself. The line says what `loads` cannot tell: whether Claude Code signs in with an API key or Bedrock here, whether you have any claude.ai skills at all, and whether a project's `.claude/settings.json` or managed settings change it. The pages read name the setting but not which settings files it is honoured in, so only the user file is read; a project file that sets it does not remove the line.

## Where the facts come from

One table, `src/hosts/folders.ts`, holds for each of 24 agents the files and folders its own documentation names: instruction files, skill folders, sub-agent and command folders, memory folders. Each row names the pages it was taken from and the day they were read (8 Dec 2026), and says whether a live run has checked it. No row has.

Since 0.69.0, ten rows also say where the agent reads hooks (Claude Code, Codex, Gemini CLI, Cursor, Grok Build, Devin, GitHub Copilot, Mistral Vibe, Qwen Code, Factory Droid), and six where it reads MCP servers (Claude Code, Codex, Gemini CLI, Grok Build, GitHub Copilot, Mistral Vibe), each with the pages and the day read (7 or 8 Dec 2026). Nine of the hook rows also carry what the agent's documentation says a failed or timed-out hook does, with its page and day; Devin's pages, as read, do not say. Some agents read other agents' hook files: Cursor, Grok Build, Devin and GitHub Copilot read Claude Code's `.claude/settings.json`, so the same hook can show under several agents. The [learn guard](learn.md) reads the same table, so a folder added for one is added for the other; the guard keeps no folder list of its own.

Where an agent is also in the hook table of [host-settings.md](host-settings.md), it has the same id there.

## Limits

- **It writes nothing** and starts no agent.
- **Only the project folder itself** is read, not its parents or its sub-folders, though several agents also read instruction files there.
- **A link is never followed.** Each path is looked at part by part, so a linked `.claude` or `.agents/skills` is shown as a link and what is behind it is not listed.
- **Caps:** at most 1,000 entries are gone through in one folder, 500 memory files in one memory folder, three folders deep below a memory folder, and six below a `**` in an instruction path. A folder with more is named under "Stopped at the cap".
- **Settings files** (0.69.0): a hook or MCP file is read whole, up to 8 MB; a larger one is named under "Could not read". JSON is read strictly, so a file with comments is "could not be read" (the report says where the error is and never quotes the file). TOML is read line by line, for the shapes the documentation gives: `[mcp_servers.<name>]` tables (Codex, Grok Build), `[[mcp_servers]]` with a `name` (Mistral Vibe), `[[hooks]]` with a `type` (Mistral Vibe); servers written another way are "could not be read", not "none".
- **Exit code:** 0 the report was printed; 2 a folder or a settings file could not be read (the report is printed, with each path under "Could not read"; when the project or home folder itself cannot be read, nothing is printed), so a folder or file it could not read is never shown as one with nothing in it; 64 usage error.

## What it does not show

- Anything a live run would show: every row is from documentation, and an agent's version may read other files.
- Settings that move an agent's folders or add file names: `CODEX_HOME`, an OpenClaw workspace or profile elsewhere, Gemini CLI's `context.fileName`, goose's `CONTEXT_FILE_NAMES`, the folders an agent is told to read in its settings.
- Skills inside plugins and extensions, system-wide folders (`/etc/codex/skills`), and what an agent keeps on a server (GitHub Copilot Memory).
- Sub-agent and command folders, prompt files and output styles: the learn guard watches them; this report lists skills only.
- Hooks of the agents with no hook row (several write hooks as code in a plugin: opencode, OpenClaw, Cline, Amp), hooks written inline in Codex's `config.toml` (named as "not counted" when the file has a hooks table), hooks in plugins and extensions, and managed or system-wide settings.
- MCP servers of the agents with no MCP row, Claude Code's servers kept elsewhere than `.mcp.json` and `~/.claude.json`, and Copilot's `.mcp.json` files in folders above the project.
- Whether a hook or a server would actually run: trust prompts, approvals and switches that turn hooks off (`disableAllHooks`, `hooksDisabled`) are not read. A hook is "the OpenMorals hook" (0.70.0) when its command (the `command`, `bash` or `powershell` field) starts with `openmorals hook <host>`: by name or by a path, through `npx`, `bunx`, `pnpm dlx` or `node` and the package's `cli.js`, after variable assignments. A comment (`true # openmorals hook claude-code`), a description or a word inside another command (`echo "openmorals hook claude-code"`) does not count. Its matcher (which tools it fires on) and what is done with its answer (`openmorals hook claude-code || true`) are not checked; the "yes" line says so. A command that starts another way and runs the hook later in the line reads as "not among them". `openmorals doctor` keeps its own test, which looks for the words anywhere in the command.
- A real token count: the token figures are estimates.
- Your claude.ai skills themselves: their names, number and size are in your account, not on this disk. The line says only that they would be copied in.
