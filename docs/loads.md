# openmorals loads: what each agent would load here

**Built (0.66.0), Preview.** A read-only report of what each coding agent would load in this project and for you: its instruction files, its skills and its memory files; since 0.69.0 also its hooks (events and counts) and its MCP servers (names only), with an estimate of how many tokens its instruction files and skills take. It writes nothing, and no agent is run.

```sh
openmorals loads
openmorals loads --agent claude-code --agent codex
openmorals loads --json
openmorals loads --project ../other-app --home /tmp/test-home
openmorals loads --machine
openmorals loads --help
```

`--project <dir>` and `--home <dir>` (0.69.0) report on that folder instead of the current one and your home folder; a relative path is taken from the current folder. `--help` (or `-h`) prints the usage and reads nothing.

## What it prints

For each agent in the table, one line that names it and says "not checked in a live run" (or "checked in a live run", when a recorded run has checked that agent's row; none has yet) and the day its documentation was read. Then, where something was found:

- **Instructions:** the instruction files it would read here, each with its level (`project`, or `user` for a file under your home folder, shown as `~/`), its size in bytes and an estimate in tokens (0.69.0). A file that is only read because another imports it (`@AGENTS.md` in `CLAUDE.md`) says so.
- **Skills:** each skill it would load, by name and folder, and the size of its `SKILL.md` with an estimate in tokens (0.69.0).
- **Size (an estimate)** (0.69.0): the instruction files and `SKILL.md` files added up, in bytes and about how many tokens. The estimate is one token for every 4 bytes, a rule of thumb: no model is asked, and a real count depends on the model and the text. A link or a file whose size is unknown is left out and counted as "not counted". An agent may load only a skill's name and description until the skill is used; the report does not say which agents do, so the skills part is the most their `SKILL.md` files could add, not what a session starts with.
- **Memory:** its memory files, by name and size only. A memory file is never opened, so what it says never appears in the report, and it gets no estimate. Where an agent keeps one memory folder per project (Claude Code, Qwen Code), only this project's folder is listed, never another project's; a `Memory folder:` line says which folder and why, or a `Memory not listed:` line says why none is (see [Claude Code's memory: which folder is this project's](#claude-codes-memory-which-folder-is-this-projects)).
- **Hooks** (0.69.0), where the table says where the agent reads them: each hook file that is here, with its level and each event with how many hooks it has (`PreToolUse 2, Stop 1`); "none" when the file has no hooks; "could not be read" with why when it is not valid JSON or not in a shape the report reads, never a count of 0. Then whether the OpenMorals hook is among them ("yes, on PreToolUse in .claude/settings.json", "not among them", or "unknown" when a file could not be read; what "yes" checks is under [What it does not show](#what-it-does-not-show)), and what the agent's documentation says happens when a hook fails or times out, with the address of the page and the day it was read ("not in the table" where the pages read do not say). A hook's command is never shown.
- **MCP servers** (0.69.0), where the table says where the agent reads them: each file that is here, with the names of the servers it configures. A server's command, arguments, environment and address are never shown.
- **Links on the way:** a file or folder that is a link is shown with where it points and is not looked into.

Every line of the text report is printed with its control and format characters made visible (0.70.0): a file name, folder name, server name, path or link target holding an escape, a bell, a carriage return, a line break, a C1 control or a direction mark shows it as `\u{1b}`, `\u{7}`, `\u{d}`, `\u{a}` and so on, so a name an agent chose cannot clear the screen, set the window title or overwrite a line. Other text, including names in other scripts, is printed as it is.

Then three lists across all agents:

- **Loads in every project:** your user-level instruction files and skills, with the agents that read each one. They reach every session of that agent, whatever the project. Also, where Claude Code is used here, your claude.ai skills: see [Your claude.ai skills in every Claude Code session](#your-claudeai-skills-in-every-claude-code-session).
- **Read twice:** one skill name in two folders that one agent reads (for example `.agents/skills/review` and `.claude/skills/review`, both read by Cursor). The two copies can differ.
- **Not read:** files that are there and that an agent does not read, with why: `AGENTS.md` beside a `CLAUDE.md` that does not import it (Claude Code), or a second file where an agent reads only the first one it finds.

`--json` prints the same as one JSON object (`LoadsReport` in [API.md](../API.md#openmorals-loads-and-loadsreport-preview-0660)). JSON escapes the C0 controls itself; since 0.70.0 DEL, the C1 controls, format characters and the line and paragraph separators are escaped too (`\u009b`), so the output holds none of them raw and reads back to the same names.

## Which agents on this machine run unguarded: `--machine` (Preview, unreleased)

```sh
openmorals loads --machine
openmorals loads --machine --json
openmorals loads --machine --agent codex --home /tmp/test-home
```

For every agent in the table, one line: whether it is **found** in your home folder, and for each one found, whether its **user settings run the OpenMorals hook** and whether that hook **fails closed**. The report ends with one plain line naming the agents found that run unguarded.

- **Found** means a file or folder that the agent's documentation names in your home folder, and that only that agent writes, is there: `~/.claude.json` or `~/.claude/projects` for Claude Code, `~/.codex/config.toml` for Codex, `~/.gemini/settings.json` for Gemini CLI, `~/.grok/config.toml` for Grok Build, `~/.copilot/settings.json` or `~/.copilot/mcp-config.json` for GitHub Copilot, `~/.vibe/config.toml`, `~/.qwen/settings.json` or `~/.qwen/projects`, `~/.factory/settings.json`. It does not mean the agent is installed or that you use it: an old install, another program or a person may have made it. A skills folder or an instruction file never counts, nor a folder that holds one, because an installer makes those for every agent it knows: a home with only `~/.claude/skills`, `~/.codex/skills`, `~/.copilot/skills` and `~/.kiro/skills` finds no agent. Where the table names no such file for an agent, it is "not checked", never guessed: today Cursor, Devin, Cline, Roo Code, opencode, Amp, Zed, Kiro, OpenHands, goose, OpenClaw, Antigravity, Junie, Pi, Continue and Muse Code. Each place is looked at with lstat, part by part: a link is shown with its target and never followed. A place that could not be looked at (a link on the way, an error) makes the agent "not known".
- **OpenMorals hook in user settings**: the agent's user-level hook files, read as `loads` reads them, and the same test: a hook whose command starts with `openmorals hook <host>` (its matcher is not checked). "yes" names the events and the file; "switched off" when the hook is there but a switch in those same files turns it off (Claude Code's `"disableAllHooks": true` in `~/.claude/settings.json`, Qwen Code's `"disableAllHooks": true`, Copilot's `"disableAllHooks": true` in that hook file, Factory Droid's `"hooksDisabled": true`); "no" names the files read or looked for; "not known" when a file could not be read, is a link, sits behind a link, sits in a folder with more than 1000 entries (only the first 1000 are read; exit 2), or holds hooks `loads` does not count, such as Codex hooks written inline in `~/.codex/config.toml` (exit 2 for a file that could not be read); "none shown" where the table names no user-level hook file for that agent. Some agents read another agent's files: Cursor reads `~/.claude/settings.json`, so a Claude Code hook there shows under Cursor too.
- **Fails closed**: judged from the same user-level hook files, opened once with lstat and never through a link, by `openmorals doctor`'s rule for that agent. Nothing else is read: not `~/.claude/settings.local.json`, `~/.github/hooks` or any other file that is a project's when doctor runs in a project. "yes" when the agent's switch is on the OpenMorals hook on each event doctor checks (Claude Code's `"onFailure": "block"` on the hook entry that covers every tool, on PreToolUse, UserPromptSubmit and PreSkillShellCommand where the hook is on them; Grok Build's `"failClosed": true`; Factory Droid's and Qwen Code's `"onFailure": "block"`; Mistral Vibe's `strict = true`). "no" when a failed or timed-out hook lets the call run: an entry without the switch, and always Codex, Gemini CLI and GitHub Copilot, whose documentation gives no setting to change that (Copilot runs the call when its hook times out). "not checked" when no hook is running to check, openmorals has no reading of the agent, or a hook folder was cut.
- **The last line**: "Run unguarded (found here, and no OpenMorals hook in their user settings): ...", with "(hooks switched off)" after an agent whose switch turns the hook off; then any agent found for which no user-level hook file is known, so no OpenMorals hook can be added in user settings; then the agents for which it is not known, each with the reason (a link not followed, a file not read, Codex's inline hooks not counted, a folder with more entries than were read); then those whose hook is registered but fails open. Or "No agent found here runs without the OpenMorals hook in its user settings", or "Nothing found". Unguarded here means in every project that does not add the hook itself: `openmorals init` writes it into a project's own settings, and `openmorals doctor` in that project shows it.

It never reads a project, a memory folder or `~/.claude.json` (only whether it is there), never lists a project's name or key, starts no agent or other program, and writes nothing. It reads no environment variable and no managed (system-wide) settings: `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `COPILOT_HOME` are not followed, so an agent kept elsewhere is not seen, and a managed setting that switches hooks off is not seen either. The default home folder is your system's, which on Linux and macOS is `HOME`. `--home <dir>` reports on that folder instead; `--agent` keeps only the agents named; `--project` is a usage error. Exit 0 when the report was printed, whatever it finds; 2 when a place or a settings file could not be read, or a hook folder has more entries than are read (the report says which); 64 usage error. The JSON shape is in [API.md](../API.md#openmorals-loads---machine-and-loadsmachinereport-preview-unreleased).

## Your claude.ai skills in every Claude Code session

Claude Code v2.1.273 and later downloads the skills enabled on your claude.ai account at the start of each terminal session signed in with that account, one way, into `~/.claude/skills/synced/`, so they load in every project. They include skills your organisation provides there and Anthropic's own (such as `pdf`). Among others, it does not do this with only an API key; with `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` or `apiKeyHelper` set; with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` set; with telemetry off and `ANTHROPIC_BASE_URL` at a host other than Anthropic's; through a Claude apps gateway; on Amazon Bedrock or another provider; in bare mode or with `--safe-mode`; or with a `--setting-sources` list that leaves out `user`. An organisation can turn it off for everyone with the "Plugins and skills" setting on claude.ai. `"syncClaudeAiSkills": false` stops it. Sources: Claude Code's [settings](https://code.claude.com/docs/en/settings.md) page (its table of exceptions to settings precedence), the [settings reference](https://code.claude.com/docs/en/settings-reference.md), the [skills](https://code.claude.com/docs/en/skills.md) page and Claude's help page [Use skills in Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude.md), all read 16 Dec 2026.

Where Claude Code shows signs of being used for you (its config folder, `~/.claude.json`, or `CLAUDE_CONFIG_DIR` set), `loads` reads the key from three files:

| File | Does Claude Code take `false` from it? |
|---|---|
| `settings.json` in Claude Code's config folder: `~/.claude/settings.json`, or the folder `CLAUDE_CONFIG_DIR` names (a full path, by the same rule as the memory folder below; not read with `--home`) | yes: every project |
| `.claude/settings.local.json` in the project | yes: this project only |
| `.claude/settings.json` in the project | no: the settings page says a `false` there is ignored; read only to say so |

The settings page says a `false` from the user file, the project-local file, managed settings or `--settings` is honoured even over a managed `true`, and the reference says `true` is the same as not set. So nothing read can turn the copying back on over a `false`, and `loads` decides:

| What it finds | Under "Loads in every project" | `accountSkills[].state` |
|---|---|---|
| `false` in a file Claude Code takes it from | nothing | `off` |
| no such `false`, and each of those files is missing, has no key, or says `true` | "They may load in every Claude Code terminal session", with the setting that stops it | `may` |
| no such `false`, and one of those files is a link (not followed), cannot be read, is not valid JSON (also under "Could not read"; exit 2), or holds a value that is not `true` or `false` (the string `"false"` included), or `CLAUDE_CONFIG_DIR` is set but not a full path | "Could not tell whether they load...", with why | `unknown` |

A missing key is "may", never "loads": the copying is on by default for sessions signed in with a claude.ai account, but `loads` cannot see how Claude Code signs in. It is never "off" either.

The text report gives two lines: whether they may load (or why it could not tell) with any copies already downloaded, and where the `false` goes. For example:

```
  claude-code: your claude.ai skills may load in every Claude Code terminal session (Claude Code v2.1.273 and later copies them in at the start of a session signed in with a claude.ai account; no settings file read here sets syncClaudeAiSkills to false); downloaded copies found in ~/.claude/skills/synced: pdf (5120 bytes), xlsx (4210 bytes) (names and sizes only, never opened; ...).
    To stop it, set "syncClaudeAiSkills": false in ~/.claude/settings.json (every project; it also moves the downloaded copies to ~/.claude/skills/.trash) or .claude/settings.local.json (this project only; it stops them loading and leaves the downloaded copies); what was read and what was not checked: --json and docs/loads.md.
```

- **Downloaded copies.** `loads` lists each `<name>/SKILL.md` in the downloaded folder by name and size, by `lstat` only: it never opens them, and a link is shown and not followed. They are what the last sync left, not what the next session gets (the account, the organisation or a toggle on claude.ai can change that), so with none there the line says `loads` cannot name them and points to `/skills` in Claude Code, which lists them under "claude.ai sync". The folder is looked for below Claude Code's config folder, so `CLAUDE_CONFIG_DIR` moves it. Claude Code's pages, as read 16 Dec 2026, name `~/.claude/skills/synced/` and do not say whether `CLAUDE_CONFIG_DIR` moves it; they say the variable moves your settings, history and plugins, and synced plugins go to `plugins/synced/` beside it, so `loads` follows the variable. With a `CLAUDE_CONFIG_DIR` that is not a full path, nothing is listed. In `--json`: `downloadedFolder`, `downloaded` (`[]` when none; null when it could not be listed) and `downloadedWhy`.
- **What a `false` does to them** (settings reference, `syncClaudeAiSkills`, read 16 Dec 2026): from any honoured file, Claude Code stops downloading and stops loading the copies. In user or managed settings it also moves them to `~/.claude/skills/.trash/`; in `.claude/settings.local.json` the files stay where they are. The same page says `true` is the same as not set.
- **A `false` in the shared `.claude/settings.json`**: the stop line adds that it is ignored for this key.
- **`CLAUDE_CONFIG_DIR` not a full path**: the user file cannot be found, so the stop line says "or your user settings.json".
- **In `--json` only**: what cannot be checked (`cannotCheck`: the sign-in and the cases above, the organisation's switch on claude.ai, the version), what is not read (`notRead`: managed settings and `--settings` files), each settings file read with what it found (`files`), whose skills come with them (`includes`), and the pages and the day read.

It never writes a settings file and never opens a downloaded skill.

## Claude Code's memory: which folder is this project's

Claude Code keeps each project's auto memory in `~/.claude/projects/<key>/memory/` (or under `CLAUDE_CONFIG_DIR`). Up to 0.70.0 the report listed every folder there, so run in one project it printed other projects' memory file names. Now it lists only this project's folder, worked out as Claude Code's pages say (sessions and memory pages, read 16 Dec 2026):

- **The key** is the folder's full path with every character that is not a letter or digit replaced by `-`: `/Users/ann/My Project.v2` becomes `-Users-ann-My-Project-v2`. Letters outside A to Z are read as dashes too (`café` becomes `caf-`); the page says "non-alphanumeric" and does not settle this.
- **Memory follows the git repository:** every subfolder and worktree of one repository shares one memory folder. The report never runs git. It looks for a `.git` entry in the project folder and in each folder above it: a `.git` folder marks the repository's top folder, and that folder's key is used, so a report run in `packages/web` lists the memory of the repository it is in. With no `.git` anywhere above, the project folder's own key is used.
- **A git worktree or submodule** (its `.git` is a file) uses the memory of the repository it belongs to, which cannot be found without git. The report lists nothing there and says "could not tell". Run it from the repository's main folder to see that memory.
- **A key over 200 characters**: Claude Code cuts it and adds a hash its pages do not name, so nothing is listed and the line says why.
- **`CLAUDE_CONFIG_DIR`** moves the folder looked in; one outside your home folder is named and not looked in. **`CLAUDE_CODE_PROJECT_DIR_NAME`**, set beside it, names the folder, as Claude Code does. With `--home`, neither is read: they describe this machine's home, not the one named.
- **Qwen Code** also keeps a memory folder per project (`~/.qwen/projects/<name>/memory/`), but its page does not say how the name is made, so none is listed and a line says so.

The same rule is exported for other programs as `claudeProjectKey` and `claudeMemoryKey` ([API.md](../API.md#this-projects-claude-code-key-preview-0701)).

## Where the facts come from

One table, `src/hosts/folders.ts`, holds for each of 24 agents the files and folders its own documentation names: instruction files, skill folders, sub-agent and command folders, memory folders. Each row names the pages it was taken from and the day they were read (8 Dec 2026), and says whether a live run has checked it. No row has.

Since 0.69.0, ten rows also say where the agent reads hooks (Claude Code, Codex, Gemini CLI, Cursor, Grok Build, Devin, GitHub Copilot, Mistral Vibe, Qwen Code, Factory Droid), and six where it reads MCP servers (Claude Code, Codex, Gemini CLI, Grok Build, GitHub Copilot, Mistral Vibe), each with the pages and the day read (7 or 8 Dec 2026). Nine of the hook rows also carry what the agent's documentation says a failed or timed-out hook does, with its page and day; Devin's pages, as read, do not say. Some agents read other agents' hook files: Cursor, Grok Build, Devin and GitHub Copilot read Claude Code's `.claude/settings.json`, so the same hook can show under several agents. The [learn guard](learn.md) reads the same table, so a folder added for one is added for the other; the guard keeps no folder list of its own.

Where an agent is also in the hook table of [host-settings.md](host-settings.md), it has the same id there.

## Limits

- **It writes nothing** and starts no agent.
- **Only the project folder itself** is read, not its parents or its sub-folders, though several agents also read instruction files there. The one exception: each folder above it is checked for a `.git` entry (never opened), to find which Claude Code memory folder is this project's.
- **A link is never followed.** Each path is looked at part by part, so a linked `.claude` or `.agents/skills` is shown as a link and what is behind it is not listed.
- **Caps:** at most 1,000 entries are gone through in one folder, 500 memory files in one memory folder, three folders deep below a memory folder, and six below a `**` in an instruction path. A folder with more is named under "Stopped at the cap".
- **Settings files** (0.69.0): a hook or MCP file is read whole, up to 8 MB; a larger one is named under "Could not read". JSON is read strictly, so a file with comments is "could not be read" (the report says where the error is and never quotes the file). TOML is read line by line, for the shapes the documentation gives: `[mcp_servers.<name>]` tables (Codex, Grok Build), `[[mcp_servers]]` with a `name` (Mistral Vibe), `[[hooks]]` with a `type` (Mistral Vibe); servers written another way are "could not be read", not "none".
- **Exit code:** 0 the report was printed; 2 a folder or a settings file could not be read (the report is printed, with each path under "Could not read"; when the project or home folder itself cannot be read, nothing is printed), so a folder or file it could not read is never shown as one with nothing in it; 64 usage error.

## What it does not show

- Anything a live run would show: every row is from documentation, and an agent's version may read other files.
- Settings that move an agent's folders or add file names: `CLAUDE_CONFIG_DIR` (read only for the claude.ai skills line and Claude Code's per-project memory folder; Claude Code's other user files, such as `~/.claude/CLAUDE.md`, `~/.claude/skills` and the hooks in `~/.claude/settings.json`, are looked for under `~/.claude`), `CODEX_HOME`, an OpenClaw workspace or profile elsewhere, Gemini CLI's `context.fileName`, goose's `CONTEXT_FILE_NAMES`, the folders an agent is told to read in its settings.
- Skills inside plugins and extensions, system-wide folders (`/etc/codex/skills`), and what an agent keeps on a server (GitHub Copilot Memory).
- Sub-agent and command folders, prompt files and output styles: the learn guard watches them; this report lists skills only.
- Hooks of the agents with no hook row (several write hooks as code in a plugin: opencode, OpenClaw, Cline, Amp), hooks written inline in Codex's `config.toml` (named as "not counted" when the file has a hooks table), hooks in plugins and extensions, and managed or system-wide settings.
- MCP servers of the agents with no MCP row, Claude Code's servers kept elsewhere than `.mcp.json` and `~/.claude.json`, and Copilot's `.mcp.json` files in folders above the project.
- Whether a hook or a server would actually run: trust prompts, approvals and switches that turn hooks off (`disableAllHooks`, `hooksDisabled`) are not read. A hook is "the OpenMorals hook" (0.70.0) when its command (the `command`, `bash` or `powershell` field) starts with `openmorals hook <host>`: by name or by a path, through `npx`, `bunx`, `pnpm dlx` or `node` and the package's `cli.js`, after variable assignments. A comment (`true # openmorals hook claude-code`), a description or a word inside another command (`echo "openmorals hook claude-code"`) does not count. Its matcher (which tools it fires on) and what is done with its answer (`openmorals hook claude-code || true`) are not checked; the "yes" line says so. A command that starts another way and runs the hook later in the line reads as "not among them". `openmorals doctor` keeps its own test, which looks for the words anywhere in the command.
- A real token count: the token figures are estimates.
- Your claude.ai skills themselves: which ones the account sends is decided on claude.ai at the start of a session. The line says only that they may be copied in, and names the copies an earlier session left, by name and size. Claude Code's plugins from claude.ai, which sync under their own key (`syncClaudeAiPlugins`), are not reported.
- Where Claude Code is started in a subfolder or a worktree, it reads `.claude/settings.local.json` at the repository root or the main checkout; `loads` reads the one in the project folder it is given.
- Which Claude Code memory a session really loads where git would decide it: a worktree or submodule ("could not tell"), `GIT_DIR` and other git settings, a project path through a link (keyed as given; Claude Code may use the resolved path), and the settings that move or switch off auto memory (`autoMemoryDirectory`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY`), which are not read.
- Codex's memory folders (`~/.codex/memories`, `memories_v2`) are listed but not under "Loads in every project": its memories page, read 16 Dec 2026, says where they are kept but not that every project uses them.
