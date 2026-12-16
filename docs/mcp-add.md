# The mcp-add guard: adding an MCP server or a plugin

An MCP server or a plugin runs code with your agent's rights, in this session and every later one. Once it has loaded, a hook judges each of its calls, but the server's own start-up and what it does inside itself are not calls the hook sees. The moment to look is before it is added. The `mcp-add` guard asks then, when the agent is the one adding it.

It is on by default and has two rules:

- **`mcp-add.command`**: an agent's shell command that adds an MCP server or a plugin, with a command the host's own page names (the table below).
- **`mcp-add.config`**: an agent's own write to a file a host reads MCP servers from, by the Write or Edit tool or by the shell.

Both ask. The reason names what is added and where it comes from, for example:

```
claude mcp add adds the Claude Code MCP server 'db', from 'npx -y @bytebase/dbhub'; once added it runs code with the agent's rights in later sessions, so check where it comes from
```

## The commands

Only commands found on the host's own page are listed. Each is kept in the folder table (`src/hosts/folders.ts`, the `mcpAdds` field of each agent) with the page and the day it was read. Pages marked "copy" were read as a stored copy of that day, because the site could not be reached directly.

| Host | Commands that ask | Page, read |
| --- | --- | --- |
| Claude Code | `claude mcp add`, `claude mcp add-json`, `claude mcp add-from-claude-desktop` | [mcp.md](https://code.claude.com/docs/en/mcp.md), 16 Dec 2026 |
| Claude Code | `claude plugin install` (also `plugins`, `i`), `claude plugin enable`, `claude plugin marketplace add` | [plugins/cli-reference.md](https://code.claude.com/docs/en/plugins/cli-reference.md), 16 Dec 2026 |
| Gemini CLI | `gemini mcp add`, `gemini mcp enable` | [docs/tools/mcp-server.md](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md), 16 Dec 2026 |
| Gemini CLI | `gemini extensions install`, `gemini extensions link`, `gemini extensions enable` | [docs/extensions/reference.md](https://github.com/google-gemini/gemini-cli/blob/main/docs/extensions/reference.md), 16 Dec 2026 |
| GitHub Copilot CLI | `copilot mcp add`, `copilot mcp enable` | [add-mcp-servers](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers), copy of 8 Dec 2026 |
| GitHub Copilot CLI | `copilot plugin install`, `copilot plugin marketplace add` | [plugins-finding-installing](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-finding-installing), copy of 22 Nov 2026 |
| Codex | `codex mcp add` (the page shows it with `--url`; its plugins page names no command) | [extend/mcp](https://learn.chatgpt.com/codex/extend/mcp), copy of 10 Dec 2026 |
| opencode | `opencode mcp add`, `opencode plugin add` | [mcp-servers](https://opencode.ai/docs/mcp-servers/) and [plugins](https://opencode.ai/docs/plugins/), copies of 15 Dec 2026 |

A command is caught however it is run:

- directly, by path (`/usr/local/bin/claude`), or with `.exe` on Windows;
- through `env`, `sudo`, `timeout`, `bash -c '...'` and the other wrappers the shell parser unwraps;
- through a package runner: `npx`, `bunx`, `pnpx`, `npm exec`, `pnpm dlx`, `yarn dlx`, `bun x`, when the package's last part is the program's name or starts with it and a dash (`@anthropic-ai/claude-code`, `@google/gemini-cli`, `@github/copilot`);
- with up to a few options before the subcommand (`claude --debug mcp add ...`).

It does not ask on what adds nothing: `mcp list`, `mcp get`, `mcp remove`, `mcp login` and `auth`, `plugin list`, `uninstall`, `disable`, `details`, `validate`, `marketplace list`, `extensions update`, `mcp serve`, and any of the add commands with `--help`. Removing a server is not this guard's business; removing OpenMorals' own hook is the self-protect guard's.

## A source already on disk is scanned

When what is added comes from a folder already on this machine, the reason adds the scanner's highest finding there:

- a stdio server started by a script (`claude mcp add local -- node ./tools/srv/index.js`): the script's folder;
- a JSON entry whose `command` or `args` name a script (`claude mcp add-json`);
- a local marketplace or extension (`claude plugin marketplace add ./plugins`, `gemini extensions install ./ext`, `gemini extensions link ./ext`, `claude plugin install x --marketplace ./plugins`).

```
claude plugin marketplace add adds the Claude Code plugin marketplace, from './plugins'; the scanner's highest finding in 2 files in '/work/app/plugins' is critical (exec.pipe-to-shell, 'fmt/hooks/run.sh line 1': ...)
```

The folder is read, never run, with the same rules as `openmorals scan` ([scanner.md](scanner.md)). It is read within bounds, so a hook call stays quick: at most 300 files, 4 MiB in all and 512 KiB a file, 8 folders deep. `.git` is skipped, and a link inside the folder is not followed. When a bound cut the scan short, the reason says "the first N files". A finding does not change the decision; it is there for you to read before you answer. A package fetched at run time (`npx -y some-server`), a remote address and a marketplace on GitHub are not on disk and are not scanned. Run `openmorals scan` on a copy if you want to look first.

## A direct write to a host's MCP file

An agent can skip the command and write the server into the file the host reads. That asks too, on the files the folder table already names for the MCP column of [`openmorals loads`](loads.md):

| File | Read by |
| --- | --- |
| `.mcp.json` | Claude Code, GitHub Copilot CLI |
| `~/.claude.json` | Claude Code |
| `~/.copilot/mcp-config.json` | GitHub Copilot CLI |
| `.gemini/settings.json` | Gemini CLI |
| `.codex/config.toml` | Codex |
| `.grok/config.toml` | Grok Build |
| `.vibe/config.toml` | Mistral Vibe |

A file is matched by its last parts in any folder, letter case folded, so `sub/.mcp.json` asks as well. The writes seen are the Write and Edit tools, a redirect (`>`, `>>`), `tee`, `cp`, `mv`, `install`, `ln`, `sed -i`, `perl -i`, `dd of=`, PowerShell's `Set-Content` and `Out-File`, and a path named in inline code (`python -c`); the same list the learn guard reads. Reading the file, or copying it elsewhere, does not ask. `touch` does not ask. Writes to `.gemini/settings.json` and `.codex/config.toml` already asked under self-protect, since they also hold hooks; now both guards ask.

## Settings

```yaml
guards:
  mcp-add:
    decision: ask   # the default; deny refuses instead; allow switches it off
```

The key belongs to this guard alone: switching self-protect off leaves it on. A project file can make it stricter (`deny` over your `ask`), never looser. `openmorals packs add` merges it as a decision and keeps the stricter one.

## What it does not see

- **A person at a terminal.** No hook fires when you type `claude mcp add` yourself. That is by design: the guard judges the agent.
- **A host's own menu.** `/plugin`, `/plugin marketplace add`, `/mcp add` and `/mcp search` inside Claude Code or Copilot CLI are typed by you and handled by the host, not sent through the hook. A plugin installed from a host's menu is not seen.
- **Updates.** `claude plugin update`, `gemini extensions update` and a marketplace refresh change installed code without adding a name. They are not asked about.
- **Writes from inside a program.** A script that edits `.mcp.json` when run, or an MCP server that installs another, is not seen.
- **Session flags.** `claude --mcp-config file.json`, `--plugin-dir` and `--plugin-url` load servers or plugins for one child session; they are not asked about here.
- **Hosts and commands not in the table.** Codex's plugin commands (its page names none), Cursor, Devin, Kiro and the other agents in the table have no command listed, because their pages were not read for one or name none. A direct write to their MCP file is caught where the table names that file.
- **What is installed later.** Nothing checks that the code installed is the code that was scanned, or that a marketplace serves the same plugin tomorrow. A hash check of the installed code is planned.
- **The host's own commands may change.** Each command comes from a page read on the day shown. A host that renames a command, or adds one, is not caught until the table is updated. No row has been checked in a live run.
