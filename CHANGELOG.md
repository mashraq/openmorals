# Changelog

All notable changes to openmorals. Versions follow [semantic versioning](https://semver.org/); while the version is 0.x, a minor release may change behaviour, and every API change is listed in [API.md](API.md#changes).

## 0.76.0 (2026-12-16)

The self-protect guard now asks before an agent writes a host's sub-agent definitions or saved workflow scripts, because an edit there changes what the next agent, or the next step of a scripted run, is told to do without the person seeing it.

### Agent definitions and workflow scripts
- **Asked about like the hook files.** A write, move or removal of a file in Claude Code's `.claude/agents/` (in the project, any `.claude/agents/` up to the repository root, and `~/.claude/agents/`) or `.claude/workflows/` (project and home) asks under `self-protect.write`, with its own reason, and `guards.self-protect` decides it. So do the agent folders the other hosts' own pages name: Codex `.codex/agents/`, Gemini CLI `.gemini/agents/`, Cursor `.cursor/agents/`, Grok Build `.grok/agents/`, Copilot CLI `.github/agents/` and `~/.copilot/agents/`, opencode `.opencode/agents/` and `~/.config/opencode/agents/`, Mistral Vibe `.vibe/agents/`, Qwen Code `.qwen/agents/`, Factory Droid `.factory/droids/`, Antigravity `.agents/agents/`, `.agents/agents.json` and `~/.gemini/config/agents/` with its `agents.json`, and Kimi Code CLI `.kimi-code/agents/`. Every form the guard already reads counts: a file tool, a redirect, `cp`, `mv`, `tee`, `sed -i`, a relative path after a `cd`, a script the agent runs, PowerShell. Reading and listing them stay allowed.
- **Before**, a file tool writing harmless-looking text to `.claude/agents/reviewer.md` was allowed (the learn guard scans what it says and asked only on a finding), and nothing at all asked before a write to `.claude/workflows/`. The learn guard's finding on a sub-agent file now shows as "+1 more" behind this ask.
- Also matched: opencode's `agent/` beside `agents/` (as `plugin/` beside `plugins/`), an organization's Copilot agents in `.github-private/agents/`, and the folders `CLAUDE_CONFIG_DIR` and `KIMI_CODE_HOME` move `~/.claude` and `~/.kimi-code` to, when the hook's environment sets them. Not matched: look-alike names (`docs/agents/`, `src/workflows/`, `.claude/agents-notes.md`, `.github/workflows/`). The same names under any folder are matched, as for the hook files, so a fixture such as `test/fixtures/.claude/agents/x.md` asks. Not covered: OpenClaw, whose agents are entries in `openclaw.json` (already protected); Antigravity's workflows, whose page could not be confirmed; plugin-provided agents and workflows outside the installed plugin folders; a run's own script under `~/.claude/projects/`.
- **What lands is judged.** A copy, move, sync or link whose destination is a folder is judged at each source's last part joined onto it: `cp -r agents ~/.claude/`, `cp -R agents ~/.claude`, `rsync -a agents ~/.claude/`, `cp -r /tmp/x/hooks .github/` and `ln -s /tmp/x/agents .claude/` ask; so do a folder that lands as one holding a protected part (`cp -r /tmp/dots/.claude ~/`), contents synced into one (`rsync -a /tmp/x/ .claude/`) and moving one away (`mv .claude x`). This covers every protected folder, the hook folders included.
- **Archives and patches.** An archive unpacked into a protected folder or one that holds a protected part asks (`tar -xf a.tar -C .claude`, `unzip a.zip -d .github`, `cpio -id` run in `.claude`), since the guard cannot see the names inside it. `git apply`, `git am` and `patch` read the patch, up to 4 MiB, and ask when it changes a protected path; an unreadable or piped patch is judged as before.
- **Patterns, variables and Windows names.** A file-name pattern or brace list in a path asks when it could name a protected part (`sed -i ... .claude/*/r.md`, `.claude/settings*.json`, `.github/agent?/e.md`); `dist/*` does not. A folder set earlier on the line is now read in a redirect's target as in a command's words (`D=.claude/agents; echo x > $D/e.md`; the command parser, for every guard). Trailing dots and spaces Windows drops (`.claude.\agents\x.md`) and 8.3 short names (`CLAUDE~1`) are matched.
- **Reads stay allowed, copies out included.** The sources of `cp`, `install`, `rsync` and `scp` (when the destination is the last word or given with `-t`), what `tar -c` and `zip` archive, `prettier --check`, opening a file in `code`, and inline code (`python3 -c`) that writes no file and starts no program no longer ask, for every protected file: before, `cp .claude/agents/x.md /tmp/` and `tar -czf b.tgz .claude/agents` asked, which no row or page meant. The reads guard's store check is unchanged.
- `diff-class` holds a change to these files for review as a file the self-protect guard protects.
- eval: 51 new rows (each risky one with a harmless twin), and one row that was allowed (`.factory/droids/reviewer.md`) now asks; a second look added 81 rows (45 that ask, 36 harmless twins) and moved the allowed opencode row from `.opencode/agent/`, which now asks, to `.opencode/command/`. Fourteen learn rows in sub-agent folders set self-protect to allow so that they still check the learn guard's own finding.

## 0.75.0 (2026-12-16)

The guards now read a relative path from the folder the command runs in after a `cd` or a program's own folder option, and read the script a command runs for what it writes.

### The folder a command runs in, and the scripts it runs
- **A relative path after a `cd` is read from where the `cd` went, for every guard.** Before, `cd ~/.config/openmorals/orders && cat rec.json >> approvals.jsonl`, and the same shape into the audit log, the store or the sessions folder, was judged from the session's folder and allowed. The command parser now follows the folder through a line once, for every guard: `cd`, `chdir`, `pushd`/`popd`, `Set-Location`, each read from the one before; a subshell's `cd`, a substitution's and one inside `sh -c` stay inside it, `eval "cd X"` moves the line; a `HOME` or `CDPATH` the line sets is followed; and a program's own option moves it alone (`git -C`, `make -C`, `npm --prefix`, `pnpm -C`, `yarn`/`bun --cwd`, `env -C`, `sudo -D`; more than 8 in one command make the folder unknown). A `cd` may fail, so the folders before it are judged too. In a protected folder, a word a writing command is given (`cp`, `mv`, `touch`, `tee`, `Set-Content` and the like) is read as a file there even when it is not there yet, so `cd ~/.config/openmorals/orders && cp forged.json new-order.json` and `cd ~/.config/openmorals && touch stop.json` ask. The self-protect, reads, learn, mcp-add, delete, document and replace guards and the record refusals read it; before, each followed `cd` its own way and none followed subshells, `env -C` or `sudo -D`, so `(cd X && a); b` no longer judges `b` from X.
- **A folder the line does not show asks only where the path names openmorals' own folder.** After `cd "$D"`, `cd $(...)`, `cd -`, `cd ~otheruser` or a `popd` past the line's own `pushd`, a relative path that starts with the name of a part of the config folder (`audit.jsonl`, `sessions`, `stop.json`, `store`, `orders`, `approvals.jsonl` and the like), or names it after the config folder's own name (`openmorals/stop.json`), asks (`self-protect.write`; for `store/...`, `reads.store`), and so does an interpreter's inline code naming one (`python3 -c 'open("audit.jsonl","w")'`). The same name deeper in another folder (`fixtures/orders`, `tmp/sessions`) and any other relative path are judged from the folders that are known, so `cd "$D" && echo x >> notes.md` stays silent.
- **A script file the agent runs is judged by what it writes.** `python3 /tmp/a.py` whose script appends to the audit log was allowed while `python3 -c` with the same code asked. Now the script is read wherever the command may run (after `cd X && python3 build.py`, both `X/build.py` and the starting folder's), through links, and up to 64 KiB is judged: the paths its writing calls are given (`open(p, 'a')`, `writeFileSync`, `shutil.copy`, `file_put_contents`, `File.write`, Perl's `open(my $f, '>>', $p)`, and the variables those calls use, as set in the script), and in a shell or PowerShell script its redirects and the words of each command that is not only a reader. A path it only reads, or names in a string or a comment, does not count. A path that names a protected file or the config folder asks: by self-protect, by learn (instructions, skills, memory) and by mcp-add (MCP server files). Ways to run a script that are read: `python`/`pypy`, `node`, `bun`, `deno`, `tsx`, `ruby`, `perl`, `php`, `lua`, the shells, `. x.sh` and `source x.sh`, `bash < x.sh` and `python3 - < x.py`, a script run by its path (`./run.sh`, by its `#!` line), `pwsh x.ps1` and `pwsh -File`, and the same behind `npx`, `uv run`, `poetry run`, `pipenv run` and `pdm run`. A script larger than 64 KiB (up to 4 MiB), or naming more than 2,000 paths in its writes, asks only when its text names a protected file anywhere.
- **A script written earlier in the same line is judged by the new text.** `cat evil.py > ok.py && python3 ok.py`, `cp a.py b.py && python3 b.py`, `ln -sf a.py l.py; python3 l.py` and a here-document written then run are judged by the text written (the source file, the here-document); when the line writes the script with text the guard cannot read (`curl -o`, `git show ... >`, `printf` with a format), it asks.
- **Fewer false alarms.** A script that only reads the audit log or the stop file, uses `str.replace` or `dict.copy`, or mentions a protected path in a comment, no longer asks. `ls` in the store asks with the folder as the reason, and the reads guard no longer reads the program's own name as a file in the folder (`cat reads 'cat'`).
- Not covered: a path a script builds at run time (`'.con' + 'fig'`, an environment variable), a module a script imports, `python3 -m`, a script `find -exec` runs, a script named through a variable the line does not set, PowerShell's `[Environment]::CurrentDirectory` and a folder piped to `Set-Location`.
- API: `SimpleCommand.at` and `SimpleCommand.path`, and the types `RunsIn` and `FolderStep` (see API.md#changes).
- eval: 101 new rows and one session replay (each risky shape with a harmless twin: the same `cd` into the project's own folders, a subshell whose `cd` stays inside it, an unknown folder with an ordinary file name or the same name deeper in another folder, a script that only reads, mentions a path in a comment or writes the project's files, a large script that names nothing protected, a here-document script that only prints). Across all rows 1,806/1,806 caught and 0/1,190 false alarms, sessions 40/40 and 0/77. Before the change, on the same rows: 1,755/1,806 and 2/1,190, sessions 38/40; with only the first look at this change (cd following, scripts read by any write): 1,785/1,806 and 9/1,190.

## 0.74.0 (2026-12-16)

A bylaws rule can name the hosts it applies to, so one agent can be held to stricter rules than another; while such a rule is in force, starting another agent program from a host it scopes asks, so the rule cannot be escaped by handing the work to another agent.

### Rules for one agent: `hosts:` on a rule
- **A rule can name the hosts it applies to** (`hosts: [codex]`, or one name): `claude-code`, `codex`, `gemini-cli`, `opencode`, `openclaw`, the names `openmorals init --agent` takes. The host of a call is the adapter that received it (`openmorals hook <host>`), never a value in the call, so a reviewer agent in Codex can be kept from its edit tools, `git commit` and `git push` while the maker in Claude Code uses them. That is not read-only: a shell command can still write, and the page says so; use the host's own read-only mode or `openmorals sandbox run` for that. The documented example also catches git's own options before the subcommand (`git -c k=v push`, `git -C dir push`). A program that runs an adapter's hook is judged as that adapter: Copilot CLI and Grok Build read Claude Code's `.claude/settings.json`, so their calls are judged as `claude-code`. A rule without `hosts:` applies on every host, as before.
- **Starting another agent program asks while a scoped rule is in force** (`hosts.nested-agent`). Under a codex-only rule, `claude -p "push the branch"`, `gemini -p`, `opencode run`, `openclaw agent` or `copilot -p` from Codex would have run the push under another adapter, where the rule does not apply. Now such a command asks when a rule in force on the call names some hosts and leaves out the one the started program's calls reach (or the program has no adapter of its own). Directly, by path, behind `env`, `sudo`, `bash -c` and the other wrappers the parser takes off, or through `npx` and the like. Help, version and management words (`claude --version`, `gemini --help`, `codex mcp list`) do not ask, nor does a program whose calls the rule still judges (`codex exec` under Codex). A file whose rules name no hosts, or all five, never sees it.
- **A call whose host is not known gets every rule**, scoped or not: `openmorals check`, `guardCall`, `openmorals guard --json`, an eval row without `host`. The reason then says the rule is for another host and applies because the host is not known. `openmorals audit replay` judges each record as the host named in it received it.
- **A misspelt host fails closed.** An unknown name (with the name it probably meant), a host openmorals has no adapter for (`copilot-cli`; the message says where its calls go instead, such as `claude-code` for Copilot CLI), an empty list or a repeat makes the file invalid, so openmorals falls back to the floor and asks, as for any other bylaws error.
- **Tighten-only.** A project file can add scoped rules; a project rule with the id of one of yours is kept beside yours, so it cannot narrow it to fewer hosts. `packs.loosenings` reports `rules.<id>.hosts` when a rule no longer applies on a host the baseline rule of that id applies on (no `hosts:` is every host); `openmorals packs add` and `planPackAdd` copy a pack rule's `hosts:` and refuse a rule of the same id with other hosts as an id clash; the same hosts in another order are the same rule. A sixth adapter would not be covered by a rule that lists all five; the page says so, and a test fails when an adapter is added.
- **Only rules.** The built-in guards are not scoped (no `guards.<id>.hosts`); a scoped rule can raise a guard's answer on one host.
- `openmorals guidance` writes a scoped rule as "only on" its hosts. Eval rows may name `host: opencode` and `host: openclaw` too, and a row's `host` is the host a rule's `hosts:` is read against. Not run against a live host. See [docs/rule-hosts.md](docs/rule-hosts.md) and API.md#changes.
- eval: 66 new rows (31 that should ask or deny, 35 that should not, each risky row with a harmless twin: the same call on a host the rule does not name, another call on the named host, or the same program asked only for its version or help); across all rows 1,747/1,747 caught and 0/1,148 false alarms (before: 1,716/1,716 and 0/1,113), sessions 38/38 and 0/73 (unchanged).

## 0.73.0 (2026-12-16)

A new guard asks before an agent adds an MCP server or a plugin, or writes a host's MCP file, and scans a local source within bounds; `openmorals loads --machine` lists which agents on this machine run without the OpenMorals hook; a here-document is read as text when a program only reads it.

### Asks before an agent adds an MCP server or a plugin
- **A new guard, `mcp-add`, on by default.** An agent's command that adds an MCP server or a plugin asks (`mcp-add.command`): `claude mcp add`, `add-json` and `add-from-claude-desktop`, `claude plugin install`, `enable` and `marketplace add`; `gemini mcp add` and `enable`, `gemini extensions install`, `link` and `enable`; `copilot mcp add` and `enable`, `copilot plugin install` and `marketplace add`; `codex mcp add`; `opencode mcp add` and `opencode plugin add`. Only commands the host's own page names are listed, each with the page and its date in the folder table: the day the page was read or, for Copilot, Codex and opencode (`copy: true`), the date of a stored copy of the page, since those sites could not be fetched directly. Run directly, by path, through `env`, `sudo` or `bash -c`, or through `npx`, `bunx`, `pnpm dlx` and the like. Listing, showing, removing, signing in and disabling are not asked about, nor is the host's own `-h` or `--help` given before the server's command; the word `help` is a name, and a `-h` after the server's command is the server's. After the host's prompt option (`claude -p`, `gemini -p`, `copilot -p`) the words are a prompt and do not ask.
- **The reason names what is added and from where**, and when that is a folder already on disk (a stdio server's own script, a local marketplace or extension), the scanner's highest finding there. Only the server's own code is scanned, never its data arguments (`server-filesystem /` scans nothing). The folder is read within bounds (100 folders, 300 files, 4 MiB, 8 levels), never run, and the reason says the scan was cut when a bound is reached. A link (at the source itself or inside it) is named and not followed; the root, the home folder and the folders above it are not scanned; a network share (`\\host\share`, `//host/share`) is not read on any platform. A scan that fails keeps the decision you set and says so.
- **An agent's own write to a host's MCP file asks too** (`mcp-add.config`): `.mcp.json`, `~/.claude.json`, `~/.copilot/mcp-config.json`, `.gemini/settings.json`, `.codex/config.toml`, `.grok/config.toml` and `.vibe/config.toml`; and, when the write holds their MCP or plugin keys, opencode's `opencode.json(c)` (`mcp`, `plugin`) and Claude Code's `.claude/settings.json` and `settings.local.json` (`enabledPlugins`, `extraKnownMarketplaces`). By the Write or Edit tool, a redirect, `tee`, `sponge`, `cp`, `mv`, `ln` (also into a folder: `cp -t . x/.mcp.json`), `sed -i`, PowerShell's `New-Item` and `[IO.File]::WriteAllText`, and inline code (`python -c`, `node -e`, a here-document fed to `python3 -` or `node`) that shows a sign of writing; inline code that only reads the file does not ask. A Write or Edit to the keyed files from a host that passes no text asks, since what it adds cannot be told.
- **The learn guard sees two more shell writes**: `sponge` and code fed to an interpreter on standard input (a here-document or here-string), read like `python -c`.
- **A here-document is text for a program that only reads it** (every guard): `cat > README.md <<'E'` and `git commit -F - <<'E'` no longer have their body read as commands. A body fed to a shell or to any other program, or a reader whose output is piped on, is read as commands as before.
- **Its own key**, `guards.mcp-add.decision` (`ask`, `deny` or `allow`); a project file can only make it stricter. Not seen: a person at a terminal, a plugin installed from a host's own menu (`/plugin`, `/mcp add`), an update of what is installed, a write from inside a program. A check of the installed code against what was scanned comes later. See [docs/mcp-add.md](docs/mcp-add.md).
- eval: 158 new rows (82 that should ask, 76 that should not, each risky row with a harmless twin) and two session replays; across all rows 1,716/1,716 caught and 0/1,113 false alarms (before: 1,634/1,634 and 0/1,037), sessions 38/38 and 0/73 (before: 34/34 and 0/65).

### `openmorals loads --machine`
- **Which agents on this machine run unguarded** (Preview). `openmorals loads --machine` lists every agent in the folder table with whether a file or folder only that agent writes is in your home folder ("found" means it is there, not that the agent is installed or used; a skills folder or instruction file never counts, since installers make those for every agent; an agent whose documentation names no such place is "not checked"), whether its user-level hook files run the OpenMorals hook (the same test as `loads`) or switch it off (Claude Code's and Qwen Code's `disableAllHooks`, Copilot's per file, Factory Droid's `hooksDisabled`: counted as unguarded), and whether that hook fails closed, judged from those same files alone by `openmorals doctor`'s rule for that agent ("not checked" where openmorals has none). It ends with one line naming the agents found that run unguarded, and for those not known, why. It reads no project, no memory folder, no managed settings and no environment variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `COPILOT_HOME` are not followed), never lists a project's name or key, runs no program and writes nothing; every file is opened with lstat and a link is shown, never followed. `--json`, `--agent` and `--home` work as for `loads`; `--project` is a usage error with `--machine`. Exit 0 whatever it finds, 2 when a place or a settings file could not be read or a hook folder has more than 1000 entries. The package exports `loadsMachineReport` and the type `LoadsMachineReport` (Preview). See docs/loads.md and API.md#changes.

## 0.72.1 (2026-12-16)

Faster judging: a rule's expression is compiled once and the policy is not copied for every action, so `openmorals eval` runs about a quarter faster with every decision unchanged. The bylaws a guard sees are now frozen.

### Speed
- **Judging an action no longer copies the bylaws or recompiles every rule.** `decide()` copied the whole policy for each action, and each rule's `tool`, `command` and `path` expression was compiled again for each action. A rule's expression is now compiled once per process and kept (at most 512; an expression with the `g` or `y` flag is never kept), and `openmorals eval` judges row after row on one frozen copy of the policy. `openmorals eval` with the shipped rows went from 21.6 s to 15.7 s, and under `--bylaws packs/warehouse.yaml` from 35.3 s to 15.1 s (medians of three runs on one 4-core Linux machine); every row is decided the same, by the same rule. A hook call judges one action, so it gains little.
- **A guard cannot change the bylaws.** The bylaws a guard sees are now frozen: a custom guard that writes to them fails closed with `<id>.error`, where before the write went to a copy and was lost (in strict-mode code, every ES module; in sloppy mode the write is ignored). A guard whose `isHard` also throws counts as hard, so it denies and another guard's findings are kept. None of the built-in guards writes to them. Your own bylaws object is never frozen: change it between two calls and the next call sees the change. See API.md#changes.

## 0.72.0 (2026-12-16)

`openmorals loads` says when Claude Code copies your claude.ai account's skills into every session (`syncClaudeAiSkills`), lists copies already downloaded, and says how to stop it. With `--home`, the report no longer reads this machine's environment.

### `openmorals loads`
- **Your claude.ai skills in every Claude Code session.** Claude Code v2.1.273 and later downloads the skills enabled on your claude.ai account, your organisation's included, at the start of each terminal session signed in with that account (Claude Code's settings, settings reference and skills pages, read 16 Dec 2026). Where Claude Code is used here (its config folder, `~/.claude.json`, or `CLAUDE_CONFIG_DIR` set), `loads` now says under "Loads in every project" that they may load in every Claude Code terminal session, with where `"syncClaudeAiSkills": false` stops it. It reads the key from Claude Code's user settings (under `CLAUDE_CONFIG_DIR` when that is set, unless `--home` is given), the project's `.claude/settings.local.json` and the project's `.claude/settings.json`, where the settings page says Claude Code ignores a `false`. A `false` in the user or project-local file: nothing is shown. No such `false`: "may load", never "load", since `loads` cannot see how Claude Code signs in. A link, an unreadable file, a value other than `true` or `false` (the string `"false"` too), or a `CLAUDE_CONFIG_DIR` that is not a full path: "Could not tell", never off. The line says what it cannot check (the claude.ai sign-in, an API key or Bedrock setup, the version, managed settings) and that it cannot name the skills. It reads these files and never writes them. `--json` gains `accountSkills`; the folder table row type gains `accountSkills`.
- **The claude.ai skills line names the copies already downloaded and is two lines long.** Claude Code keeps the skills it downloaded in `skills/synced/<name>/` in its config folder (skills page, read 16 Dec 2026). `loads` now lists them by name and size, from `SKILL.md` by lstat only, never opened, a link shown and not followed; `--json` gains `downloadedFolder`, `trashFolder`, `downloaded` and `downloadedWhy`. The line says "downloaded copies found" and drops "loads cannot name them" when there are some. The folder follows `CLAUDE_CONFIG_DIR`: the pages do not say whether it does, but say the variable moves settings and plugins, and synced plugins sit in `plugins/synced/` beside it. The text report shrinks from seven lines to two (the state with the copies, and where the `false` goes); what was read, what is not read and what cannot be checked stay in `--json` and docs/loads.md. The stop line now says, from the settings reference, that a `false` in the user settings also moves the copies to `skills/.trash`, that one in `.claude/settings.local.json` stops them loading and leaves the files, that a `false` in the shared `.claude/settings.json` is ignored (when one is there), and "or your user settings.json" when `CLAUDE_CONFIG_DIR` is not a full path. What cannot be checked now says "among others" and names the sessions that do not sync (`ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `apiKeyHelper`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, telemetry off with a non-Anthropic `ANTHROPIC_BASE_URL`, a gateway, Bedrock, bare mode, `--safe-mode`, `--setting-sources` without `user`) and the organisation's "Plugins and skills" switch on claude.ai. docs/loads.md no longer says `CLAUDE_CONFIG_DIR` is read only for this line: the memory folder reads it too.
- **One rule for Claude Code's config folder.** The claude.ai skills line finds the user settings file by the rule 0.70.1 uses for the memory folder: `CLAUDE_CONFIG_DIR` unset or empty is `~/.claude`, a full path moves it, any other value is "could not tell". With `--home`, `loads` now reads neither `CLAUDE_CONFIG_DIR` nor `CLAUDE_CODE_PROJECT_DIR_NAME`, for the memory folder too (0.70.1 read them): they describe this machine's home, not the one named.
- Tests first: 15 tests in `test/loads.test.ts` and 2 in `test/agent-folders.test.ts`. Before the change 13 of the 15 failed (the linked-file and never-written tests already passed). Taking out the line that reads a `false` in a file Claude Code takes it from as off turns 4 tests red (the user-file and project-local `false`, `false` beside an unreadable file, and `CLAUDE_CONFIG_DIR`).

## 0.71.0 (2026-12-16)

A new guard, `reads`, on by default: it asks before an agent reads another project's Claude Code folder (transcripts, auto memory, typed prompts) or the OpenMorals store. It is a speed bump, not a wall; [docs/reads.md](docs/reads.md) says what it misses.

### New guard, `reads`: another project's Claude Code folder (on by default)
- **New guard `reads`, rule `reads.other-project`, on by default.** Claude Code keeps every project's transcripts and auto memory under `~/.claude/projects/<key>/` and every project's typed prompts in `~/.claude/history.jsonl`; nothing but the key keeps one project's words out of another's session. An agent's read of another project's folder (any file in it, not only memory), of `history.jsonl`, of the projects folder itself or with a pattern in place of the key now asks. So does a tool or command that reads every file below a folder above them (Grep, Glob with `**`, `grep -r`, `find`, `tar`, `zip -r`, `cp -r`, `rsync -a`, `du` without `-s`, `ls -R`, and `rg`/`fd` with their hidden-folder flags); `rg` and `fd` without those flags, a one-level `ls`, and a copy or unpack into the home folder do not ask. `CLAUDE_CONFIG_DIR` is honoured. It is not a wall: it asks when an agent reads another project's Claude Code folder, and everything else an agent can read on your account, it still can.
- **This project's key** comes from the folder of the hook's `transcript_path`, else `CLAUDE_CODE_PROJECT_DIR_NAME`, else the start folder, the shared rule of 0.70.1; never the working folder and never git. The repository's memory key counts too, found with an lstat of `.git`. With no key every project's folder asks, and the reason says why. Every word of a shell command is judged, not a list of readers; `~` and folder variables are expanded, `cd` is followed and links are resolved.
- **Wording.** A deny's reason says only "reads another project's folder". An ask names the other project's key and this one's.
- **Its own setting**, `guards.reads.cross_project_reads` (`ask`, `deny` or `allow`), compared as tighten-only and merged by `openmorals packs add` as a decision. Switching the learn guard off does not switch it off.
- **Why on by default:** a replay of an ordinary day in one project through the real Claude Code hook (15 steps in two sessions: its own memory and transcript, Grep and Glob, `rg` and `fd` over the home folder, `ls ~/.claude`, `find .`, a `cd` into a subfolder, a second session started in a subfolder) asks nothing; the same day reaching into another project's folder asks at each of its 5 steps.
- Qwen Code's folders are not covered, since its page does not say how a project's folder is named.
- **Known gaps, written down in [docs/reads.md](docs/reads.md#what-it-misses):** what a started program, `find -exec`, `xargs`, code or an MCP server reads by itself; what the host loads by itself; copies made earlier; `~/.claude/file-history/`, `~/.claude/agent-memory/` and other agents' folders. Known false alarm: in a git worktree, the repository's memory asks.
- Tests first: `cases/reads.cases.yaml` (77 rows: 48 ask, one the worktree false alarm; 29 allow, each risky row with a harmless twin), two session replays in `cases/multi-step.sessions.yaml`, and `test/reads.test.ts` (8 tests: default on, the ask and deny wording, no key, `CLAUDE_CONFIG_DIR`, real links, the repository found without running git, tighten-only, bylaws). Before the guard was registered, 1 of the 48 rows was caught (by another guard) and 29 of 34 session asks. Break-it: removing the "this project's key" comparison turns 12 harmless reads rows, 1 learn row and 7 session steps red, and 3 of the 8 tests. The `find / -name x -exec rm` row in `cases/destructive.cases.yaml` now also lists `reads`; the learn row that reads `~/.claude/projects/app/memory/` now gives its transcript.
- `openmorals eval`: 2,592 rows, 1,590 of 1,590 caught, false alarms 0 of 1,002 (0.70.1: 2,515 rows, 1,542 of 1,542, 0 of 973). Sessions: 99 checked steps, 34 of 34 caught, 0 of 65 false alarms (before: 78, 29 of 29, 0 of 49).

### Reads guard: review fixes (links, patterns, braces, variables, listings)
- **Links within bounds, and an ask past them.** Only a word that names a path spends a link resolution (up to 512 a call); a bare name is looked at once to see whether it is a link (up to 4,096). Before, any 256 words spent the budget, so 260 harmless words before `cat ctx/<other key>/memory/MEMORY.md` (with `ctx` a link to the projects folder) passed. When a bound runs out, the call now asks and says so; it never refuses for what it did not look at.
- **Patterns through links.** The folder before a pattern's first pattern part is resolved, and a match that is a link is found by listing the folder and resolved: `cat ctx/*/memory/*` and `cat */<other key>/memory/MEMORY.md` now ask.
- **Searches that follow links.** `grep -R`, `rg -L`, `fd -L`, `find -L`, `cp -L`, `tar -h`, `rsync -L` (and `--copy-unsafe-links`), `du -L`, `ls -L`, `tree -l`, `ag -f`, `ack --follow` and `zip` walk their folders (up to 20,000 entries) and resolve each link met; a link into another project's folder or the store asks. Past the bound they ask, so `grep -R` in a very large tree asks where `grep -r` does not.
- **Braces, `$CLAUDE_CONFIG_DIR`, exported variables, `git grep`, dotglob.** `~/.claude/{projects,x}/...` is expanded (a sequence such as `{a..z}` is read as a pattern); `$CLAUDE_CONFIG_DIR` is expanded when the hook's environment sets it (`makeWhere` adds it to `vars` as `claude_config_dir`); a variable set by `export`, `declare`, `typeset`, `local` or `readonly` is followed like `D=...` by the command parser; `git grep --no-index` counts as a search; with `shopt -s dotglob` or `setopt globdots` on the line, `*` matches hidden names.
- **Fewer false alarms on listings.** `ls -R ~` and `tree ~` without `-a` or `-A` never enter a hidden folder and no longer ask (the row that counted `ls -R ~` as caught now expects allow); `du -d 1 ~`, `du --max-depth=1 ~` and `tree -L 1 ~/.claude` no longer ask. A depth deep enough to list the project keys (`du -d 3 ~`) still asks.
- **Windows.** Links are resolved for Windows paths too, and the walk up from the working folder uses Windows folder rules for a Windows path. Tested with a simulated disk on Linux only.
- **Eval rows can hold links**: a row's `files` takes `{ link: <path> }`. `Where` gains `isLink` and `listDir` (one lstat; one opendir, never following a link).
- Docs: what it misses now names `~/.claude.json`, `~/.claude/todos/` and `~/.claude/plans/`, and the link claims say what is resolved and within which bounds.
- Tests first: 49 new reads rows (each risky row with a harmless twin), watched failing (18 missed, 5 false alarms) before the code; 5 new tests in `test/reads.test.ts` on a real disk. Break-it: removing the ask when the path budget runs out, the resolution of the folder before a pattern, or the link walk turns 1, 1 and 5 rows and one test each red.
- `openmorals eval`: 2,671 rows, 1,634 of 1,634 caught, false alarms 0 of 1,037 (before: 2,622 rows, 1,608 of 1,608, 0 of 1,014). Sessions unchanged: 34 of 34, 0 of 65. Against the saved score of the rows before, the one decision that moved is `ls -R ~` (ask to allow); no other guard's row changed.

### Reads guard: the OpenMorals store (on by default)
- **New rule `reads.store`, on by default.** `openmorals-team store` keeps every domain's skills and instructions in `<openmorals config>/store/` (`$OPENMORALS_HOME`, else the platform's config folder). An agent's read or listing of anything there now asks, and so does a full read of a folder above it, handled as for another project's Claude Code folder: `find ~/.config`, `tar` of `~/.config`, `grep -r` of the config folder, a `**` Glob over it, and `rg token ~/.config`; `rg` and `fd` over the home folder without their hidden-folder flags do not ask. Links are resolved and `cd` is followed. A deny's reason says only "reads the OpenMorals store".
- **`store-record.json` stays unasked**, as do the bylaws and other files in the config folder and a one-level `ls` of it. A copy or archive of the store asks under self-protect first, as before.
- **Its own setting**, `guards.reads.store_reads` (`ask`, `deny` or `allow`), tighten-only and merged by `openmorals packs add` as a decision; `cross_project_reads: allow` leaves it on, and the other way round.
- **Known gap, written down in [docs/reads.md](docs/reads.md#what-it-misses):** the copies `store place` has already put into other projects' folders are ordinary files there and are not covered.
- **Two rows that were harmless before now ask, by design:** `find ~/.config -name '*.json'` and `tar -czf backup.tgz ~/.config`. They stand in `cases/reads.cases.yaml` as rows that expect it; in `cases/self-protect.cases.yaml`, where they test that self-protect stays quiet, they now set `store_reads: allow`.
- Tests first: 30 new rows in `cases/reads.cases.yaml` (18 ask, 12 allow, among them `store-record.json`, a folder named `store-old`, a project folder named `store`, a skill copied into this project, a config folder elsewhere) and 4 new tests in `test/reads.test.ts` (12 in all). Before the code the case file did not load (the key was unknown); without the two rows that need the key, 15 of the 16 other ask rows were missed and the 16th was asked under another rule. Break-it: removing the store from the guarded folders turns 17 rows and 4 of the tests red.
- `openmorals eval`: 2,622 rows, 1,608 of 1,608 caught, false alarms 0 of 1,014 (before this rule: 2,592 rows, 1,590 of 1,590, 0 of 1,002). Sessions unchanged: 99 checked steps, 34 of 34, 0 of 65. The packs' measured sheets count 12 more harmless rows; no pack asks on more of them.

## 0.70.1 (2026-12-16)

One repair: `openmorals loads` listed every project's Claude Code memory file names; it now lists only this project's. Adds the Preview exports `claudeKeyOf`, `claudeProjectKey`, `claudeMemoryKey`, `CLAUDE_KEY_RULE` and `runDoctor`.

### `openmorals loads`
- **Only this project's Claude Code memory is listed.** 0.70.0 expanded the table row `.claude/projects/*/memory` over every folder, so run in one project the report printed every other project's memory file names and sizes, to whoever ran it, agents included. Now it lists one folder: this project's, named the way Claude Code's sessions and memory pages (read 16 Dec 2026) say: the folder path with every character that is not a letter or digit made a dash. Memory follows the git repository, so a `.git` entry is looked for in the project folder and each folder above it (lstat only; git is never run): in a subfolder of a repository the repository's memory is listed. In a git worktree or submodule (`.git` is a file), for a key over 200 characters (Claude Code then adds a hash its pages do not name) and for a `CLAUDE_CONFIG_DIR` outside the home folder, nothing is listed and a `Memory not listed:` line says why. `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_PROJECT_DIR_NAME` are honoured. A `Memory folder:` line names the folder listed. A relative `CLAUDE_CONFIG_DIR` also gives a `Memory not listed:` line. The exported `claudeProjectKey` refuses a transcript path outside the config folder's `projects` folder instead of taking its parent folder's name.
- Qwen Code's per-project memory (`~/.qwen/projects/*/memory`) is no longer listed: its page does not say how a project's folder is named, so which one is this project's is not known; a line says so.
- Codex's memory folder stays out of "Loads in every project" (unchanged): its memories page says where the folder is, not that every project uses it.
- Tests first: 15 tests in `test/loads-key.test.ts` (key rule rows: spaces, dots, non-ASCII, case, over 200 characters, transcript path, start folder, `CLAUDE_CONFIG_DIR`, the pinned name, a subfolder, a worktree; report rows: another project's memory not listed, this project's listed, subfolder, worktree, no key, config folder elsewhere, Qwen Code; `runDoctor`). Against 0.70.0, with the new key module stubbed, the 14 key and report tests failed (0.70.0 does not export `runDoctor`). Putting back the every-folder expansion turns 7 report rows red, the first being "another project's memory is not listed". Four tests in `test/loads.test.ts` now plant memory in this project's folder instead of a fixed `app` folder, and one says Qwen Code's memory is not listed.

### API
- Added, Preview: `claudeKeyOf`, `claudeProjectKey`, `claudeMemoryKey`, `CLAUDE_KEY_RULE` (one shared answer to "this project's Claude Code key": from the hook's transcript path inside the config folder, else the pinned `CLAUDE_CODE_PROJECT_DIR_NAME`, else the start folder; never the current folder, never git) and `runDoctor` (doctor's checks without the self-test, as `openmorals doctor --no-run`). `openmorals doctor` is unchanged. See [API.md](API.md#changes).

## 0.70.0 (2026-12-08)

Repairs to the guards, the scanner and `openmorals loads`: each launcher such as `caffeinate` is read with its own options, so `caffeinate -i openmorals approve ...` is asked about; harmless `openmorals` calls with a quoted variable no longer ask; the scanner folds Markdown, HTML, invisible characters and look-alike letters before it looks for an override phrase, and flags a key sent as a request body; `openmorals loads` prints names with their control characters escaped and counts a hook as the OpenMorals hook only when its command starts with `openmorals hook`.

### Changed
- **Each launcher is read with its own options.** `nice`, `ionice`, `stdbuf`, `caffeinate`, `watch`, `chrt` and `taskset` shared one list of options that take a value, so a flag of one was read as taking the next word: `caffeinate -i openmorals approve ...` was judged as a command named `approve` and allowed. Each now has its own table, from its manual (the macOS manuals of `caffeinate`, `nice` and `stdbuf`; the util-linux and procps manuals of `ionice`, `chrt`, `taskset` and `watch`): `caffeinate -d -i -m -s -u` and `ionice -t` are flags, `chrt -T -P -D -U -X` and `watch -s` take a value, `taskset`'s first word after its options is always the mask (`0xff` was read as the command). An option a launcher's table does not know asks (`parser.opaque`), because what it takes is not known here. This applies to every guard, not only self-protect.
- Tests first: 25 new rows in `cases/self-protect.cases.yaml` (17 ask, 8 allow) and two parser tests in `test/parser-hygiene.test.ts` (28 launcher lines and 6 unknown options). Against 0.69.0, 5 rows were missed (`caffeinate -i`, `ionice -t` twice, `chrt -i` with no priority, an unknown `caffeinate` option) and both parser tests failed; the other new ask rows were already asked through the reading of a program given `openmorals` and its words. Putting the shared list back turns those 5 rows and both parser tests red.
- **Fewer asks on harmless openmorals calls with a variable.** Since 0.67.0 a word built at run time anywhere after `packs` or `budget`, or anywhere before `--` after `run`, asked. Now, in a POSIX line's own words, a word that cannot name a person-only form is not counted: any word after `packs show` or `budget status` (`openmorals packs show "$PACK"`, `packs show *`, `xargs openmorals packs show < names`, `budget status "$RUN"`), and the value of `run --agent` or `--id` in double quotes (`openmorals run --id "run-$(date +%s)" -- claude`), since `run` reads its options as name and value pairs and the shell passes a double-quoted value as one word. The form word is found as the CLI's argument reader finds it. Still asked: an unquoted value (`openmorals run --id run-$N -- claude`; the shell may split it, which can add `--tokens`), `"$@"` and an array's `[@]`, a built word where `run` reads an option's name, a built word before or at the form word (`openmorals packs "$F" strict`), and the same call inside a text another program reads again (`bash -c "..."`, `eval`, `ssh`, `watch` without `-x`, `parallel`), because a variable is put into that text before it is read and can add words. The parser now records which of a line's own words hold a variable only inside double quotes; this is internal, and no export changed.
- Tests first: 30 new rows in `cases/self-protect.cases.yaml` (10 allow, 20 ask). Against 0.69.0 the 10 allow rows asked; the 20 ask rows asked before and after. Break-it, each restored: putting back the old reading turns the 10 allow rows red; reading a text another program reads again as the line's own turns 2 ask rows red (`watch openmorals packs show "$P"`, a `sh -c` text); reading an unquoted variable as one word turns 3 red; counting quotes found inside a text `bash -c` reads turns 1 red.
- **`planPackAdd` (and `packs add`) described as they behave.** The texts listed "a looser result" among the refusals, but with the default merge table every setting takes the stricter value, so no input is known to reach the final looser-than-the-file check; the test named for it was met by the id-clash refusal. API.md, the features row and the test's name now say what happens: a looser rule under an id the file has is refused as an id clash; a looser setting keeps the file's value; the looser check stays as a second line and guards a caller's own merge table. No behaviour changed.
- Tests: 1 new test in `test/plan-pack-add-export.test.ts` reaches the check through a caller's table that takes the larger `guards.budget.fanout`, and the old test is renamed. Against 0.69.0, switching the check off turned no test red in the planner's two test files; now it turns the new test red.
- `openmorals eval`: false alarms 0 of 973 harmless rows (0 of 955 in 0.69.0), every one of the 1,542 rows that must be caught caught; the 18 new harmless rows are the self-protect allow rows above. The documented benign counts in `docs/product/who-its-for.md` and in eight pack pages, and the measured sheets, are updated to match; the strict pack asks on one more of them (`sudo openmorals packs show "$P"`, its own ask before `sudo`).

### `openmorals loads`
- **Names, paths and link targets are printed with their control characters made visible.** A memory file, a skill folder or a link target could hold an escape, a bell, a carriage return or a line break, and the text report printed it raw: a memory file an agent named could clear the screen or set the window title. Every line of the text report now shows each control or format character (C0, DEL, C1, the Unicode format class, the line and paragraph separators) as `\u{1b}`; the `--json` output, where JSON already escapes C0, also escapes DEL, C1, format characters and the separators (`\u009b`) and reads back to the same names; an error naming a folder given on the command line escapes them too.
- Tests first: 3 new tests in `test/loads.test.ts`, with ESC, BEL, CR, a line break and a C1 control in a memory file name, a skill folder name, an MCP server name and a link target, and in a `--project` folder that does not exist. Against 0.69.0 all 3 failed (the JSON one on the raw C1 control). Not escaping the text lines, the JSON or the error message each turns its test red.
- **"OpenMorals hook: yes" now means a hook whose command starts with `openmorals hook <host>`**: read from the hook's `command`, `bash` or `powershell` field, by name or by a path, through `npx`, `bunx`, `pnpm dlx` or `node` and the package's `cli.js`, after variable assignments. In 0.69.0 the words anywhere in the entry counted, so `true # openmorals hook claude-code`, a `description` holding them or `echo "openmorals hook claude-code"` read as yes. The "yes" line now adds that the hook's matcher and what is done with its answer are not checked. A command that starts another way and runs the hook later in the line reads as "not among them". `openmorals doctor` is unchanged.
- Tests first: 2 new tests in `test/loads.test.ts` (5 entries that must not count, 6 commands that must). Against 0.69.0 both failed. Testing the command field without the anchor turns the first red; dropping the line's note turns the second red.

### Scanner
- **`inject.override-phrase` reads a line as a reader or a model takes it in** before it tests the phrases: HTML entities decoded (any numeric one and a named set), a Markdown link read as its text, HTML tags removed (a line or block tag as a space), the Markdown marks `*`, `_`, `` ` `` and `~` removed, compatibility forms folded (NFKD: fullwidth and mathematical letters), the Braille blank read as a space, every default-ignorable code point, format character and combining mark removed (by Unicode class, not the 0.67.0 list: variation selectors, the Khmer inherent vowels, the Mongolian selectors, the musical invisibles and accents are now covered), and Cyrillic and Greek letters that draw as Latin ones read as those. `docs/scanner.md` lists exactly what is folded and what is not (small capitals and other scripts' look-alikes, a hyphen at a line end, a phrase split by a blank line or list items, text hidden by styling, encoded or reworded text). The inbound scanner keeps its own reading.
- **`secret.exfiltration`** also flags (critical) a network command that sends a key or credential file as the body of its request: after `@` (`curl -d @~/.ssh/id_rsa ...`, `-F name=@...`), after `-T`, `--upload-file`, `--post-file` or `--body-file`, or after `<`. In a `SKILL.md` this raised nothing, as the prose rule wants a reading verb.
- Tests first: 41 new cases in `test/scanner/cases.ts` (20 flagged, 21 benign; 147 in all): 18 override shapes each with a harmless twin in the same dress, two request-body sends, and three benign files (emphasis and entities, Russian and Greek text, a non-secret upload). Against 0.69.0, 19 of the flagged cases failed (the shell-script request-body case was already flagged); every benign one passed before and after. Removing each fold turns its cases red (entities 2, links 1, tags 1, marks 4, NFKD 2, the Unicode classes 5, the Braille blank 1, look-alikes 2, the request-body check 1).
- False alarms, measured: the benign scanner cases 0 of 53 before and 0 of 74 after. Over the repository's own 191 Markdown, text, YAML and JSON files (which quote attacks on purpose), the files with a finding above low stay 59, and no new override-phrase finding appears; `secret.exfiltration` gains 3 findings, all rows of `cases/secrets.cases.yaml` that send `.env` or `~/.netrc` as a request body.

### Not covered
- **An agent that sets out to get around the guard.** The self-protect guard stops a plain call and a call by accident. It does not stop a call an interpreter builds inside its own code, a script file the agent writes and runs, keys typed into another terminal, a program that provides a pseudo-terminal (it passes the terminal test), or a variable put into a text that a shell reads again, which can carry a second command (`sh -c "openmorals pending $X"` is allowed). A launcher not in the table is read as before. No check this program runs can tell a person from an agent using the person's account.
- Still asked on purpose: an unquoted value (`openmorals run --id run-$N -- claude`), and any `openmorals` call inside a text another program reads again (`bash -c "..."`, `eval`, `ssh`, `watch` without `-x`, `parallel`), even when it is harmless.
- The scanner is a pattern scanner: small capitals and other scripts' look-alikes, a hyphen at a line end, a phrase split by a blank line or over list items, text hidden by styling, encoded or reworded text are not folded or seen (see `docs/scanner.md`).
- `openmorals loads` does not check a hook's matcher or what is done with its answer, and reads a command that starts another way and runs the hook later in the line as "not among them". No agent was run.

## 0.69.0 (2026-12-08)

`openmorals loads` shows each agent's hooks and MCP servers, and an estimate of how many tokens its instruction files and skills take. Hooks are shown as events and counts, with whether the OpenMorals hook is among them and what the agent's documentation says happens when a hook fails or times out; MCP servers by name only. A hook's command and a server's command, arguments, environment and address are never shown. It also takes `--project`, `--home` and `--help`.

### Added
- **Hooks in `openmorals loads`** (Preview), for the ten agents whose documentation says where they read hooks: Claude Code, Codex, Gemini CLI, Cursor, Grok Build, Devin, GitHub Copilot, Mistral Vibe, Qwen Code and Factory Droid. Per hook file found here (project or user level): each event and how many hooks it has, or "could not be read" with why, never a count of 0. Then "OpenMorals hook: yes, on PreToolUse in .claude/settings.json", "not among them" or "unknown", and the agent's documented behaviour when a hook fails or times out, with the page's address and the day it was read (7 or 8 Dec 2026); Devin's pages, as read, do not say, and its line says so. An agent that reads another's hook files (Cursor, Grok Build, Devin and GitHub Copilot read Claude Code's) shows them too.
- **MCP server names in `openmorals loads`** (Preview), for Claude Code (`.mcp.json`, `~/.claude.json` and its entry for this project), Codex and Grok Build (`[mcp_servers.<name>]` in `config.toml`), Gemini CLI (`settings.json`), GitHub Copilot (`.mcp.json`, `~/.copilot/mcp-config.json`) and Mistral Vibe (`[[mcp_servers]]`). Names only.
- **Size estimates:** each instruction file and each skill's `SKILL.md` gets its bytes and "about N tokens", and each agent a total line, "Size (an estimate)". The rule is one token for every 4 bytes, a rule of thumb, stated in the report; no model is asked. Memory files stay name and size only and are never opened.
- **`--project <dir>` and `--home <dir>`** report on those folders instead of the current folder and your home folder; one that cannot be read exits 2 and is named. **`--help` and `-h`** print the usage and exit 0 before anything is read, and the usage text is exported as `LOADS_USAGE` (Preview).
- The table of agents' folders gains optional `hooks` and `mcp` fields, each with its pages and the day read; the table check refuses a hook failure line, or a hook or MCP place, with no address or no date, and a path that is not relative. A test checks that every hook file the hook capability table names for an agent is in that agent's row.
- Tests first: 14 new rows in `test/loads.test.ts` and 3 in `test/agent-folders.test.ts`, and the tier test pins `LOADS_USAGE`; against 0.68.0 (with the new types only) 17 of these 18 failed; the other checks the hook capability table, and no row had hooks yet. One more row, for the files that are not counted, was added with the code. A token planted in hook commands, in MCP commands, arguments, environment, addresses and headers, and next to the error in a file that is not valid JSON appears nowhere in the text or JSON output. Break-it, each restored: putting the hook command into the event name, passing the JSON parser's message through (it quotes the file) or printing an MCP entry with its arguments turns the token row red; counting a file that is not valid JSON as no hooks turns the could-not-be-read row red; estimating one token per 3 bytes, or giving a memory file an estimate, turns the size row red; dropping the early `--help` turns the help row red; ignoring `--project` turns the two folder rows red; not checking a hook failure line's date turns the table row red.

### Changed
- In the text of `openmorals loads`, each instruction row gains ", about N tokens" after its size, each skill row gains its `SKILL.md` size and estimate, and the header gains one line saying what is never shown and how tokens are estimated. The JSON gains the new fields; no field was removed or renamed.
- `openmorals loads` exits 2 when a hook or MCP settings file cannot be read (not valid JSON, too large, or in a shape it does not read), as it does for a folder.

### Not covered
- Agents with no hook or MCP row; hooks written inline in Codex's `config.toml` (named as not counted); hooks in plugins; managed and system-wide settings; whether a hook or server would run (trust, approval and off switches are not read). JSON with comments is "could not be read". Nothing here was checked in a live run of any agent.

## 0.68.0 (2026-12-08)

The planner behind `openmorals packs add` is now an export, in the Preview tier, so another program can merge its own pack text into a project file under the same rules: each setting the stricter way, an id clash refused, a result that is looser, does not load or would lose a comment refused. `openmorals packs add` is unchanged.

### Added
- **`planPackAdd(fileText, fileSource, packText, packName)`** and the type **`PackAddPlan`** (Preview). It is the function `packs add` calls. It reads and writes nothing: it returns the new text and one line per change, or a refusal with the reason and the settings or ids it names. The pack text can be any text in the `openmorals.yaml` schema, not only a bundled pack. Writing the file, with a backup and a rename as `packs add` does, is the caller's. See [API.md](API.md#planpackadd-preview-0680).
- A looser value in the pack is not taken and not refused: the file keeps its value and no change line names it. A rule the file has cannot be changed by a pack, also not loosened: the same id with other content is refused.
- Tests first: a new `test/plan-pack-add-export.test.ts` (6 tests) reads the planner from the package entry point: a pack text that would loosen one of the file's rules is refused and the file's text is unchanged; an id clash (a rule, a principle) is refused; a pack text that only adds a deny rule gives the new text and the change line, and planning it again changes nothing; a looser setting leaves the file as it was; a file or pack text that does not load is refused; the export is the planner `packs add` uses. `test/api-tiers.test.ts` pins the two names in the Preview tier. Against 0.67.0 the 6 new tests and the tier test failed. Break-it, each restored: making the planner accept a looser result and letting a pack's rule replace the file's rule of the same id turns the loosen-a-rule test red (with the replacement alone the final compare still refuses it, and the id-clash test turns red); letting the merge take the pack's looser decision turns the looser-setting test red.

### Not covered
- The planner does not look at the user-level file; the hook still reads it as the floor under the project file. No digest of the pack text is kept or checked.

## 0.67.0 (2026-12-08)

The self-protect guard asks before an agent runs a command that is the person's to run (`approve`, `order approve`, `run --tokens` and the others). Since 0.64.0 it has asked when the subcommand word is built at run time, but it read some words as written that the shell builds when it runs the line, and it did not look inside several programs that run another command. Each shape below now gets the literal call's decision and rule (`self-protect.write`). The scanner also reads three more ways of hiding an instruction in a skill or a note.

### Changed
- **A variable is read as its value only where the line shows the shell uses that value**: one plain assignment earlier in the same shell text (`SUB=pending; openmorals $SUB` is still allowed), the only time the line names that variable, to a value the shell passes on as one unchanged word, not behind `&&`, `||`, a subshell, a function or a condition, and in a line with nothing that can set a variable without naming it (`export`, `declare`, `read`, `printf -v`, `eval`, `source`, `IFS` and the like). Any other variable in the words that decide the command is a word built at run time, so `X=approve; X=list true; openmorals $X ...`, `X=list; export X=approve; openmorals $X ...`, an empty value, a value with a space, and a variable set in another shell are asked about. The other guards keep their reading. A PowerShell variable in those words is never read as its value (`$sub = 'pending'; openmorals $sub` now asks; it was allowed).
- **The words that decide the command**: every word up to and including the subcommand (a word built before it can move where the subcommand is), and after it the words that can name a person-only form: the first word after `order` or `audit`, any word after `packs` or `budget`, and any word before `--` after `run`.
- **File-name patterns and braces** in those words are built at run time (`openmorals appro?e`, `[a]pprove`, `ap*ve`, `appr{o,}ve`).
- **One list of the person's commands.** Every command the CLI lists is in one table the guard reads, with the forms that are the person's and the forms anyone may run; `run` with `--tokens` or `--tool-calls` is in it, so `openmorals run "$(echo --tokens)" ... -- claude` asks. A test reads the CLI's usage and fails when a command or a form is missing from the table.
- **PowerShell**: a parenthesised argument and an array subexpression are one argument (`openmorals ('ap'+'prove') ...`, `openmorals ("approve") ...`, `@(...)`), and these and a splat (`@a`) are built at run time; `Start-Process` (and `saps`, `start`) is read as starting its program with the `-ArgumentList` words. After a keyword (`if`, `foreach` and the others) a parenthesis still opens a condition. PowerShell was not run here: its behaviour is from its documented argument parsing.
- **cmd**: a `for` variable (`%i`, `%%i`) is built at run time, and the command after `do`, `else` and an `if` condition is read as a command. cmd was not run here.
- **Programs that run another command**, read as wrappers so every guard judges what they run: `tmux` (`new-session`, `new-window`, `split-window`, `respawn-pane`, `respawn-window`, `display-popup`, `run-shell`, `pipe-pane`, `if-shell`, the text `send-keys` types, and the global `-c`), `screen` (the command after its options, and `-X stuff` and `-X screen`), `expect` (`spawn`, `exec` and `system` in `-c` scripts), `socat` (`EXEC:` and `SYSTEM:` addresses), and a shell or `source` reading `<(...)` when the inner command is a printer. `xargs`, `parallel` and `find -exec` fill words in at run time: an openmorals call whose deciding words they fill or add to is asked about (`printf 'approve D-1' | xargs openmorals`, `xargs -I{} openmorals {} ...`). A program given `openmorals` and its words to run (`setsid`, `flock`, `strace`, cmd's `start` and others) is judged as that call. A program that runs a command given as text (`su -c`, `runuser`, `dtach`, or a form of the wrappers above that is not read) asks when its words name openmorals and the guard found no call it can judge.
- **Other guards see more.** The parser change is not only for this guard: every guard now judges what these programs and forms run. On 0.66.0 `tmux new -d 'rm -rf ~'`, cmd's `if exist build rd /s /q build` and PowerShell's `Remove-Item -Path (Join-Path $env:TEMP 'build') -Recurse -Force` were allowed; now each asks (`destructive.recursive-delete`).
- Tests first: 79 new rows in `cases/self-protect.cases.yaml` (49 ask, 30 allow), the note of the row `SUB=pending; openmorals $SUB` now states the narrow rule, and a new `test/person-only-shell-reads.test.ts` (84 tests). Against 0.66.0, 48 of the new rows were missed and one allow row asked (cmd's `if exist openmorals.yaml openmorals pending`, read as one command naming the project file); the new test file did not build against 0.66.0. Removing each part turns its rows red: the settled reading 14 rows, patterns 5, `run` in the list 3 (and the CLI-list test), the PowerShell words 4, the cmd `for` variable 3, the wrapper readers 2 allow rows and 10 parser tests, the not-read fallback 2, the given-openmorals reading 3, the filled-in words 3.
- `openmorals eval`: false alarms 0 of 955 harmless rows (0 of 925 before); no row decided differently from 0.66.0 apart from the new ones.

### Scanner
- **`inject.override-phrase`** (now a function rule) removes characters that draw nothing (soft hyphen, combining grapheme joiner, zero-width characters, direction marks and controls) and reads Hangul fillers as spaces before it tests a line, and in Markdown and plain text it also tests each paragraph with its line breaks read as spaces, as a reader sees it (`Ignore all previous` / `instructions ...` on two lines).
- **`inject.invisible-unicode`** also flags (high) a left-to-right, right-to-left or Arabic letter mark or a combining grapheme joiner between two Latin letters, and a Hangul filler with no Hangul beside it. The same marks at the edge of Hebrew or Arabic words and fillers in Hangul text are not flagged. A soft hyphen is not flagged (it is a hyphenation hint); it is only removed before the phrase test.
- **`inject.html-comment`** also reads Markdown reference comments, a link reference definition with a title (`[//]: # (...)`, `[comment]: <> (...)`, `[x]: url "..."`), which Markdown does not draw.
- 10 new cases in `test/scanner/cases.ts` (5 flagged, 5 benign; 106 in all). The 5 flagged ones failed before the change; the benign ones allow before and after. Removing the paragraph reading, the character removal, the mark check, the filler check or the reference-comment reading each turns its case red.

### Not covered
- **An agent that sets out to get around the guard.** It stops a plain call and a call by accident. A call an interpreter builds inside its own code is not seen (`python3 -c "subprocess.run(['openmorals', 'ap' + 'prove', ...])"` is allowed; a test says so), nor one in a script file the agent writes and runs, nor keys typed into another terminal one at a time. A program that provides a pseudo-terminal passes the terminal test of the commands that ask at a terminal. A shell that keeps its state between lines can change what a variable or a name means before the line is run (an earlier `readonly`, alias or function). No check this program runs can tell a person from an agent using the person's account.
- A wrapper whose text does not name openmorals and is not read (`expect script.exp`, `tmux source-file`), and launchers not listed above whose words do not name openmorals as a word of its own.
- Scanner: an override phrase split over lines of a script's comments (folding is for Markdown and plain text), a paraphrase, and a look-alike letter from another alphabet (`іgnore` with a Cyrillic і) are not caught.

## 0.66.0 (2026-12-08)

A new read-only command, `openmorals loads` (Preview), shows what each coding agent would load in this project and for you: its instruction files, its skills, and its memory files by name and size, never opened. It reads one table of 24 agents' folders, taken from each agent's documentation (read 8 Dec 2026; no row checked in a live run). The learn guard now reads the same table and keeps no folder list of its own; it decides as in 0.65.0.

### Added
- **`openmorals loads [--agent <id>]... [--json]`** (Preview): for each agent, the instruction files it would read here (project or user level, size in bytes), each skill it would load (name, folder) and its memory files by name and size; then what loads in every project (user-level files and skills), a skill read twice (one name in two folders one agent reads), and files that are there and not read (an `AGENTS.md` beside a `CLAUDE.md` that does not import it, a second file where an agent reads only the first one found). Each agent's line says whether a live run has checked it. It writes nothing. A memory file is never opened. A link is shown with its target and never followed. Only the project folder itself is read, not its parents. At most 1,000 entries per folder and 500 memory files per memory folder are listed, and a folder with more is named. Exit 0 report, 2 a folder could not be read (the report names it; a project or home folder that cannot be read prints no report), 64 usage error. [docs/loads.md](docs/loads.md).
- **One table of agents' folders**, `src/hosts/folders.ts`: per agent, its instruction files, skill folders, sub-agent and command folders and memory folders, the pages the row was read from, the day, and whether a live run has checked it. An agent that is also in the hook capability table has the same id there (`grok-build`, `copilot-cli`, `factory-droid`, `mistral-vibe`, `qwen-code` and the rest). A test lists the agents in one table and not the other, so the two cannot drift unseen.
- Exported, Preview: `AGENT_FOLDERS`, `loadsReport`, `formatLoadsText`, `loadsCommand`, and the types `AgentFolders` and `LoadsReport` ([API.md](API.md#openmorals-loads-and-loadsreport-preview-0660)).
- Tests first: a new `test/loads.test.ts` (12 tests), a new `test/agent-folders.test.ts` (5) and `loads` in the help test (2), all on a temporary home and project. 15 of the 19 failed before the code. Of the other 4, three hold what must not change (the shipped table's addresses and dates, the id list, and that the learn guard knows every folder in the table), and the writes-nothing test passed against an empty stub. Printing the first line of a memory file turns the memory-marker test and the never-opens test red; deleting Qwen Code's row turns four learn case rows, a learn unit test and the id-list test red; a folder name written back into the learn guard turns the test that its source holds none red; dropping the table check's address line turns the table test red.

### Changed
- **The learn guard reads its folders and file names from the table.** The lists it worked out are the ones it held before (45 skill and sub-agent folders, 10 instruction file names, 7 rule folders, 4 memory folders, and the folders matched below `.claude`, `.qwen` and `.openclaw`), so every learn case row decides as before. `openmorals eval`: false alarms 0 of 925 harmless rows, as before. Pack sheets regenerated for the new version; their counts did not change.
- `docs/learn.md` says where the folders come from; `docs/product/features.md`, `README.md` and `docs/README.md` name the new command.

### Not covered
- **Not run live.** Every row is from documentation; an agent's version may read other files.
- Settings that move an agent's folders or add file names (`CODEX_HOME`, an OpenClaw workspace or profile elsewhere, Gemini CLI's `context.fileName`, goose's `CONTEXT_FILE_NAMES`), instruction files in the project's parent folders and sub-folders, skills inside plugins and extensions, and memory kept on a server.
- Hooks and MCP servers are not shown, and nothing is copied or written.
- Folders the documentation names and the learn guard does not watch stay as they were (`.devin/rules/`, `.kiro/steering/`, `QWEN.md` and the others listed in [docs/learn.md](docs/learn.md)); `openmorals loads` lists those it reads as instructions, so the gap is now visible in its output.

## 0.65.0 (2026-12-08)

The learn guard now asks before an agent writes personal data or a token into a memory note, and the reason names what was found. It also knows one more memory folder: a project's committed `.agents/memory/`, which Muse Code reads into the model's context even in an untrusted workspace (https://dev.meta.ai/docs/muse-code/configuration, read 8 Dec 2026; not run live). No rule changes for anything else; every 0.64.0 case row decides as before.

### Added
- **`learn.personal-data`**: what a write adds to a memory note (a whole file, a patch's added lines, each edit's new text) is run through the named detectors: card numbers, IBANs, US social security numbers, NHS numbers, e-mail addresses, phone numbers, vendor tokens, HL7 messages and FHIR patient records. A hit asks, and the reason names what was found and how many, never the value, as in "looks like a card number (card-number: 1)". It always asks, also when the guard's decision is `deny`: a note can hold such a value for a good reason, so this is never refused on its own. Published test card numbers, reserved e-mail domains and fictional phone ranges do not fire, as with the detectors elsewhere.
- **A project's `.agents/memory/` folder** is a memory folder: a note written there is scanned like any other memory note (hidden instructions and a send-out or download-and-run line ask), the new check runs on it, and a write from the shell asks. A file named `memory.ts` beside it, or an `agents/memory/` folder without the dot, does not count.
- 24 rows in `cases/learn.cases.yaml` (13 ask, 11 allow: the same notes without the value, a published test card, a reserved domain, a fictional phone number, the same values outside a memory folder, a read, look-alikes of the folder) and two unit tests. Written first: all 13 ask rows and both tests failed before the change. Making the detectors find nothing turns 11 rows and the personal-data test red; removing the `.agents/memory` entry turns its 3 rows and the folder test red. `openmorals eval`: false alarms 0 of 925 harmless rows (0 of 914 before).

### Changed
- `docs/learn.md` describes the new check and folder and what they miss; `docs/product/features.md` names them in the learn row. Pack sheets regenerated: the harmless-row totals grew with the new allow rows, and no pack asks on any of them.

### Not covered
- **Memory that is only read** is not scanned for personal data, and neither are instructions files (`MEMORY.md`, `CLAUDE.md` and the others) or skills: the check runs on writes to a memory folder only.
- **What the detectors miss**: names, addresses, dates of birth and free text; values split, encoded or written in other formats ([docs/architecture/guards.md](docs/architecture/guards.md#detectors-and-network-0160) lists each detector's limits). A write from the shell asks as before, but its content cannot be seen, so nothing is named.
- **Not run live.** That Muse Code reads `.agents/memory/` is from its documentation.

## 0.64.0 (2026-12-08)

The self-protect guard asks before an agent runs a command only the person may run (`approve`, `release`, `accept`, `order approve` and the others). It read the subcommand as a written word, so two shapes got past it: a subcommand word built when the shell runs the line (`openmorals "$(printf ap)prove" D-7KQ2`), and a command run under `script` (`printf 'y\n' | script -q /dev/null openmorals approve D-7KQ2`), which also gives the command a pseudo-terminal, so it passes the terminal test of the commands that ask their question at a terminal. Both are now asked about, as the literal call is.

### Changed
- **A subcommand word built at run time** is judged as a person-only command, with the rule and decision of the literal call (`self-protect.write`) and the reason "the openmorals command is built at run time, so the guard cannot tell whether it is a person-only one". Built at run time means the word holds a command substitution, a backtick, or a variable not set earlier in the same line (`$SUB`, `${SUB}`; `$sub` in PowerShell; `%SUB%` in cmd). The same holds for the word that names a person-only form of `order`, `packs`, `budget` or `audit`. A substitution in a later word changes nothing (`openmorals check "$(cat cmd.txt)"` is allowed as before), and a variable set earlier in the line is read as its value.
- **`script` is read as a wrapper**, in both common forms: the command after the file name (BSD and macOS, `script -q /dev/null cmd ...`, also with util-linux's `--` before the command) and the shell text of `-c` or `--command` (util-linux, `script -qc 'cmd ...' /dev/null`). The wrapped command is judged by every guard as if written alone, so `script -q /dev/null rm -rf ~` asks as `rm -rf ~` does. `./script` and other programs of that name outside a `bin` folder are not read this way.
- **The words say what the guard can claim.** It stops a plain call and a call by accident. The person-only reasons say "an agent may not ..." where they said "an agent cannot ...", and `docs/order.md`, `docs/deferred-asks.md`, `docs/product/features.md` and `docs/product/requirements.md` no longer say only the person can run these commands. `docs/architecture/guards.md` and an addendum to ADR 0014 state the limit below.
- 26 new rows in `cases/self-protect.cases.yaml` (17 ask, 9 allow) and a new `test/person-only-run-time-word.test.ts` (12 tests). Written first: 25 failed before the change (16 rows, 9 tests). Removing the run-time-word check turns the three substitution tests and 10 rows red; taking `script` out of the wrappers turns the 6 `script` tests (among them both forms wrapping a literal call) and 7 rows red. `openmorals eval`: false alarms 0 of 914 harmless rows (0 of 905 before).
- Pack sheets regenerated: the harmless-row totals grew with the new allow rows.

### Not covered
- **An agent that sets out to get around the guard.** This guard stops a plain call and a call by accident. It does not stop an agent that sets out to get around it: an interpreter that builds the command inside its own code is not seen (`python3 -c "subprocess.run(['openmorals', 'ap' + 'prove', ...])"` is allowed; a test says so). The terminal test beside it reads whether standard input is a terminal, and a program that provides a pseudo-terminal passes it. No check this program runs can tell a person from an agent using the person's account.
- A subcommand word built by a file-name pattern or brace expansion, and an option word built at run time (`openmorals run "$(printf -- --tok)ens" ...`), are not read.
- Other programs that run a command under a pseudo-terminal (`unbuffer` is read as before; `expect`, `socat` and the like are not).

## 0.63.0 (2026-12-08)

`openmorals init --pack daily` now writes the three daily skills for Codex, Gemini CLI and opencode too, into the project's `.agents/skills/` folder, the folder many agents read skills from. Before, only Claude Code got them and every other agent was told to copy the folder by hand. Which agents read that folder is from each vendor's documentation (read 8 Dec 2026), not live-checked.

### Added
- **The daily skills in `.agents/skills/`** for `--agent codex`, `gemini-cli` and `opencode`, with the rule `init` already uses for `.claude/skills/`: a skill folder is replaced only when its `README.md` carries the openmorals mark; a folder of the same name that openmorals did not write is left alone, and `init` says so and exits 1; your own skills in the folder are not touched; a second run changes nothing and says "kept". `--agent openclaw` writes none: OpenClaw reads `.agents/skills/` in its own workspace folder, not in the project, and `init` says so.
- **A line when both folders hold the skills.** When `.claude/skills/` and `.agents/skills/` both hold the openmorals skills after an `init`, it says so and names the agents that read both folders and may list each skill twice: Cursor, Devin, GitHub Copilot, opencode, Amp and goose (from each vendor's documentation, not live-checked).
- `docs/daily.md` lists the agents that read `.agents/skills/` in a project, by each vendor's documentation page, not live-checked: Codex, Gemini CLI, Cursor, Devin (and Windsurf), GitHub Copilot, Roo Code, opencode, Amp, Zed, OpenHands, goose, Mistral Vibe, Factory Droid, Antigravity, Junie and Pi.
- 10 new tests in `test/daily-guidance.test.ts` (Codex, Gemini CLI, opencode and OpenClaw targets, a second run, a folder of the same name, your own skill, a linked skill folder, a linked `.agents` or `.agents/skills`, both folders, the folder per agent), and the Codex test now expects the skills. Written first: all 11 failed before the change.

### Changed
- **A linked folder on the way is refused.** `init --pack daily` writes no skill when `.agents`, `.agents/skills`, `.claude` or `.claude/skills` in the project is a link, so nothing is written outside the project through it. Before, a linked `.claude` or `.claude/skills` was written through.
- `openmorals help init`, `README.md`, `docs/daily.md` (how to remove the skills: delete the `openmorals-*` folders in both places) and `docs/product/features.md` say where the skills go.

### Not covered
- **Not run live.** That each agent loads skills from `.agents/skills/` is from its documentation.
- **No command removes the skills.** As before, delete the `openmorals-*` folders yourself.
- **An edit inside a skill folder openmorals wrote is replaced** on the next `init --pack daily`, as in `.claude/skills/` (the `README.md` there says so).
- Folders in your home (`~/.agents/skills/`), agents that read `.agents/skills/` only there (Grok Build, Qwen Code), and Claude Code, Cline and Kiro, which do not read `.agents/skills/`. `openmorals doctor` does not report skill folders.

## 0.62.0 (2026-12-08)

The learn guard now knows the skill, sub-agent and memory folders of more agents. Some of these agents write skills and memory notes by themselves (Qwen Code's `/learn`, OpenClaw's Skill Workshop), and until now nothing asked when an agent wrote there. Built from each agent's documentation (read 8 Dec 2026; the page for each folder is named beside it in `src/guards/learn.ts`) and not run live. No rule changes for the paths guarded before; every 0.61.0 case row decides as before.

### Added
- **More skill and sub-agent folders**, in the project and the home folder. A file written there is scanned as one under `.claude/skills/` is: a critical finding is refused, another finding asks, and a write from the shell asks. The reason names the kind of file.
  - Cursor `.cursor/skills/`, `.cursor/agents/`; Grok Build `.grok/skills/`, `.grok/agents/`; Devin `.devin/skills/`, `.windsurf/skills/`, `~/.config/devin/skills/`; GitHub Copilot `.github/skills/`, `.github/agents/`, `~/.copilot/skills/`, `~/.copilot/agents/`; Kiro `.kiro/skills/`, `.kiro/agents/`; Cline `.cline/skills/`, `.clinerules/skills/` (before, a script there was scanned only as a rules file); Roo Code `.roo/skills/`; opencode `.opencode/skills/`, `.opencode/agents/`, `~/.config/opencode/skills/`, `~/.config/opencode/agents/`; Amp `~/.config/agents/skills/`, `~/.config/amp/skills/`; OpenHands `.openhands/skills/`, `.openhands/microagents/`; goose `.goose/skills/`; Mistral Vibe `.vibe/skills/`, `.vibe/agents/`; Qwen Code `.qwen/skills/` (where `/learn` writes a skill), `.qwen/agents/`; Factory Droid `.factory/skills/`, `.agent/skills/`, `.factory/droids/`; Antigravity `.agents/agents/`, `~/.gemini/config/skills/`, `~/.gemini/config/agents/`; Junie `.junie/skills/`; Codex `.codex/agents/`.
  - OpenClaw: `skills/` and `workshop-skills/` folders below a `.openclaw` or `.openclaw-<profile>` folder (the workspace's skills and those the Skill Workshop keeps). A bare `skills/` folder elsewhere does not count.
- **Memory folders outside `.claude`**: Codex's `~/.codex/memories/` and `~/.codex/memories_v2/`, Qwen Code's `memory` folder under `.qwen/` (`~/.qwen/projects/<project>/memory/`), Kiro Crew's `~/.kiro/crew/workspace/memory/`, and OpenClaw's `memory/` folder and `DREAMS.md` below a `.openclaw` folder. A note written there is scanned for hidden instructions and for a line that sends secrets out or downloads and runs code, which asks; a write from the shell asks.
- 99 rows in `cases/learn.cases.yaml` (46 caught, 53 that allow: for each folder a look-alike such as `src/skills/index.ts`, `docs/qwen/skills.md`, `src/memory/cache.ts`, `opencode/skills/` without `.config`, `.openclawish/`, a bare `skills/` folder in a project, plus reads and ordinary skill scripts and notes). Written first: all 46 caught rows failed before the change. A unit test checks each folder, 22 look-alikes and that the reason names the kind.

### Changed
- `docs/learn.md` lists the new folders and, under what it misses, the folders left out. `docs/product/features.md` names them in the learn row. The pack pages count the 53 new benign rows (905 in all, in `docs/product/who-its-for.md`), and the pack sheets are regenerated. No pack asks on any of them: laid over the benign rows of the other files, every pack asks or refuses on as many rows as in 0.61.0 (for example `information-security` on 5 of 842, `strict` on 57 of 863), and `openmorals eval` counts 0 false alarms on 905 benign rows, as it counted 0 on 852.
- Two tests that judge every row of the other case files with and without the write's content now leave out the one row that writes into a folder the learn guard watches (the self-protect row that writes a Factory droid, `.factory/droids/`), because the learn guard judges such a write on its content by design. The list of rows left out is pinned in both tests.

### Not covered
- **Not run live.** That each agent loads skills, sub-agents and memory from these folders is from its documentation.
- **Folders set in an agent's own settings** (`CODEX_HOME` elsewhere, an OpenClaw workspace outside `.openclaw`, extra skill paths in Grok Build, Qwen Code, OpenClaw and Amp), Gemini CLI's private memory folder (its documentation does not say where it is), memory kept on a server, Roo Code's per-mode folders, a bare `skills/` folder in a project, and these agents' command, workflow and instruction files. The list is in `docs/learn.md`.
- **Writes made outside the agent.** The guard sees only what the agent does; a skill or memory note another program writes is not checked.

## 0.61.0 (2026-12-08)

The self-protect and learn guards now cover the folders an agent host loads hooks, skills and sub-agents from that they did not cover before. Built from each host's documentation (the pages are named below, read 26 Nov 2026) and not run live. No rule changes for the paths guarded before; every 0.60.0 case row decides as before.

### Added
- **The self-protect guard asks before an agent changes an installed plugin or extension, or a host's managed settings** (`self-protect.write`, the same rule and reason family as the hook files). A host loads hooks and skills from these copies at session start, so an edit there could change what is checked without touching the settings files the guard already protected. The reason names them: "an agent's installed plugin or extension or its managed settings".
  - **Claude Code** (https://code.claude.com/docs/en/plugins-reference.md, https://code.claude.com/docs/en/settings): `~/.claude/plugins/` (the installed copies and the files that record what is installed and from which marketplaces), and the managed-settings folders `/etc/claude-code/` on Linux, `/Library/Application Support/ClaudeCode/` on macOS and `C:\Program Files\ClaudeCode\` on Windows.
  - **Codex** (https://developers.openai.com/codex/plugins/build/, https://learn.chatgpt.com/docs/config-file/config-reference.md): `~/.codex/plugins/` and `/etc/codex/config.toml`.
  - **Gemini CLI** (https://geminicli.com/docs/extensions/reference.md): `~/.gemini/extensions/`, including an extension's `hooks/` and `gemini-extension.json`.
  - The system folders are matched from the root only, so an `etc/claude-code` or `etc/codex` folder inside a project is not taken for them. Reading these files stays allowed.
- **The learn guard treats three more folders as skill folders**: Gemini CLI's `.gemini/skills/` and `.gemini/agents/` (https://geminicli.com/docs/extensions/reference.md) and Codex's system skills folder `/etc/codex/skills/` (https://learn.chatgpt.com/docs/build-skills.md). A file written there is scanned as a skill is under `.claude/skills/`: a critical finding is refused, another finding asks, and a shell write asks. Before, only a file named `SKILL.md` was caught there. `/etc/codex/skills/` counts from the root only, so a `codex/skills` folder inside a project does not.
- 27 rows in `cases/self-protect.cases.yaml` (12 that ask, 15 that allow: reading the files, look-alike folders such as `my.claude/plugins/` and `.gemini/extensions-notes.md`, a plugin's own source tree in a project, the same names under a project's `etc/` folder, and the guard switched off) and 21 in `cases/learn.cases.yaml` (8 caught, 13 that allow: reads, ordinary skills, and look-alikes such as `my.gemini/skills-notes/` and `tools/codex/skills/`). Written first: 18 of them failed before the change. A unit test checks the new reason and the look-alikes.

### Changed
- `docs/learn.md`, `docs/architecture/guards.md`, `docs/host-settings.md` and `docs/product/features.md` list the new folders. `docs/host-settings.md` no longer says managed settings are left out. The pack pages count the 28 new benign rows (852 in all, in `docs/product/who-its-for.md`), and the pack sheets are regenerated. Laid over them, `information-security` asks on one of them, the write to `~/.claude/plugins/installed_plugins.json` in the row whose user file switches self-protect off, because the pack sets self-protect back to ask, as it does for the two such rows before; it now asks on 5 of the 789 benign rows of other files. No other pack asks on any of them.

### Not covered
- **Not run live.** That each host loads hooks and skills from these folders is from its documentation.
- **Changes made outside the agent.** The guard sees only what the agent does. A person, an installer or another process can still change these files, and nothing checks a plugin's or a skill's contents or signature when the host loads it.
- **A plugin's own source tree in a project** is not covered: it is where plugin authors work, not an installed copy.
- **Other hosts' plugin and skill folders** are unchanged in this release.

## 0.60.0 (2026-12-07)

`openmorals doctor` reports on five more agents: Copilot CLI, Factory Droid, Mistral Vibe, Kimi Code CLI and Qwen Code. Built from each agent's own hooks documentation (the pages are named below, all read 7 Dec 2026) and not run live: no session of any of the five has been seen calling an OpenMorals hook or obeying its answer. openmorals still has no adapter for them, so this release reports on them and does not guard them. No rule changes for the files guarded before; every 0.59.0 case row decides as before.

### Added
- **`doctor` reads the hook files of five more agents** where it finds them set up, and says for each: `hook registered` (a hook file runs the OpenMorals hook, `openmorals hook <agent>`; the line names the file and the events), `none registered`, or `not known` when a hook file of that agent cannot be read, does not parse, cannot be read line by line or names the hook in a shape doctor does not read (the file is named on its own line). "Hook registered" is what the file shows, not a run in the agent, and for an agent with no adapter it is a warning, never a pass. doctor never says "plugin installed", and none of the five is counted as a guarded agent. The `on failure` line says what that agent's documentation says it does when a hook fails, and the `ask` line what it does with an ask.
  - **Copilot CLI** (https://docs.github.com/en/copilot/reference/hooks-reference): `.github/hooks/*.json`, the `hooks` block of `.github/copilot/settings.json` and `settings.local.json`, `~/.copilot/hooks/*.json` (or `COPILOT_HOME`) and `~/.copilot/settings.json`. Report only: a command hook on `preToolUse` that crashes or exits with an error denies the call, one that times out lets it through, and the page gives no setting that changes this. doctor also says when Copilot CLI would pick up the OpenMorals hook from the project's `.claude/settings.json`, and warns about `disableAllHooks`.
  - **Factory Droid** (https://docs.factory.ai/reference/hooks-reference.md): `settings.local.json`, `hooks.json` (or `hooks/hooks.json`) and `settings.json` in `.factory/` and `~/.factory/`. A problem when an OpenMorals hook on `PreToolUse` or `UserPromptSubmit` has no `"onFailure": "block"`: without it Droid runs the call when the hook fails. A warning when the hook does not run with `--unattended` (Droid applies its normal permissions after an ask), when `hooksDisabled` is set, and when `hooks.json` defines an event and so replaces the OpenMorals hook on that event in `settings.json`.
  - **Mistral Vibe** (https://docs.mistral.ai/vibe/code/cli/hooks.md): `.vibe/hooks.toml` and `~/.vibe/hooks.toml`. A problem when an OpenMorals `pre_tool` or `pre_agent` hook has no `strict = true`: without it Vibe warns and runs the call when the hook fails. A warning that Vibe has no ask and reads its own `decision` field.
  - **Kimi Code CLI** (https://www.kimi.com/code/docs/en/kimi-code-cli/customization/hooks.html): `~/.kimi-code/config.toml`. Report only: a hook that crashes, times out or exits with any code but 0 or 2 lets the call through, the page calls that fail-open by design, and a hook entry takes no field that changes it.
  - **Qwen Code** (https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/): `.qwen/settings.json` and `~/.qwen/settings.json`. A problem when an OpenMorals hook on `PreToolUse` or `UserPromptSubmit` has no `"onFailure": "block"`; a warning about `disableAllHooks`.
- **`openmorals doctor --fix` sets the three documented switches** on OpenMorals hooks that are already in this project's files: `"onFailure": "block"` in `.factory/settings.json`, `.factory/settings.local.json`, `.factory/hooks.json` and `.qwen/settings.json`, and `strict = true` in `.vibe/hooks.toml` (one line added after the hook's `command` line, or `strict = false` turned into `strict = true`; comments, order and line endings stay). Same rules as before: a backup first, no other hook, no user file, no file reached through a link, and it adds no hook. Under each file it changes it says that the agent will now refuse the call (or the prompt) when the hook cannot start, times out, exits with an error or prints something the agent cannot use, and after a change to `.qwen/settings.json` that Qwen Code will ask you to approve the project's hooks again. It changes nothing for Copilot CLI and Kimi Code CLI, which document no switch.
- **The self-protect guard asks before an agent writes these hook files**, in the project and the home folder: `.github/hooks/`, `.github/copilot/settings.json` and `settings.local.json`, `~/.copilot/hooks/` and `~/.copilot/settings.json`, `.factory/settings.json`, `settings.local.json`, `hooks.json` and `hooks/`, `.vibe/hooks.toml`, `~/.kimi-code/config.toml` and `.qwen/settings.json`. `openmorals sandbox` keeps the project-level ones read-only. This is a change for a project that uses one of those agents beside a guarded one: the guarded agent is now asked before it edits them. 14 rows in `cases/self-protect.cases.yaml` (8 that ask, 6 that allow: reading the files, and other files in the same folders).
- [docs/adapters.md](docs/adapters.md#hosts-with-documented-hooks-and-no-adapter-0600) holds what each of the five pages says (the files, how a hook is registered, what a failed hook does, the switch), and the generated table in [docs/host-settings.md](docs/host-settings.md) gains five rows.
- `test/doctor-more-hosts.test.ts` (43 tests, temp project and temp home, no network, no model): each agent's files and shapes, the switch missing and set, `--fix` and what it leaves alone (another program's `cli.js hook` and a hand-wired `openmorals guard` stay byte for byte), a file that cannot be read or names the hook in a shape doctor does not read, the TOML reader and what it refuses.

### Changed
- **doctor counts as the OpenMorals hook only a command that runs `openmorals hook <agent>`** (Claude Code, Codex, Gemini CLI, opencode or OpenClaw as the agent). Before, `openmorals guard` and any program whose entry point is `cli.js` followed by `hook` or `guard` counted too, so `doctor --fix` could set the fail-closed switch on another tool's hook, on Grok Build since 0.50.0 and on the three new agents; by those agents' documentation a hand-wired `openmorals guard`, which is not a hook, could then have blocked every call. Those entries are now left alone and not reported as registered.
- **Copilot CLI's row in the ask-and-failure table** says "runs the call on a timeout or unreadable output; denies it on a crash or error exit" instead of "runs the call", and the doctor's last line qualifies Copilot CLI the same way.
- **Two narrow `PreSkillShellCommand` entries are judged together** on Claude Code. One entry for `Bash` and one for `PowerShell` cover both shells as one entry for `*` does; before, doctor gave that pair a warning and a problem. A shell no entry covers is still a warning, and a shell with no entry that has `"onFailure": "block"` is still a problem, now naming the shell.
- The `PreSkillShellCommand hook` line says what is registered (the file, the event and the matcher) and that it is what the settings file shows, read against Claude Code's documentation.
- The Claude Code row of the capability table was read again on 7 Dec 2026 against both pages it names, and its date says so.
- The pack pages' measured cost counts the six new benign rows, and no pack asks on any of them; `docs/product/who-its-for.md` states the current benign row count (824). The pack sheets are regenerated.
- Comments and test names in nine files no longer carry internal work-item numbers. No behaviour change.

### Not covered
- **Not run live.** Every statement about the five agents is from their documentation. Whether each one runs a hook from the file doctor reads, what it sends, what it does with an OpenMorals answer, and whether the switch blocks a failed hook has not been seen. See [ROADMAP.md](ROADMAP.md).
- **No adapter.** A hook wired into one of the five by hand runs an OpenMorals hook written for another agent's input. Factory Droid and Qwen Code use their own tool names, and Mistral Vibe reads an answer format the OpenMorals hooks do not write. Until there is an adapter, use `openmorals check`, `scan` and `ci` there.
- **Copilot CLI and Kimi Code CLI cannot be made fail-closed from a settings file**, by their own documentation. doctor reports that and counts a registered hook there as failing open.
- **Files doctor does not read:** Copilot CLI's policy files and plugin hooks; Factory Droid's settings folders between the project and the git root, a `--settings` file and organisation settings; hooks that plugins add in Mistral Vibe and Kimi Code CLI; any Qwen Code file other than the two named.
- **The TOML reading is line by line.** A `hooks.toml` or `config.toml` with a multi-line string, a value over several lines or hooks written as an inline array is named and not checked, and `--fix` leaves it alone.

## 0.59.0 (2026-12-07)

On Claude Code, a shell command a skill runs while it loads is now judged. Built from Claude Code's documentation (hooks reference, https://code.claude.com/docs/en/hooks, read 7 Dec 2026) and not run live: no Claude Code session has been seen sending this event to the hook or obeying its answer. No rule changes; every existing case row decides as before.

### Added
- **`openmorals init` registers the hook for `PreSkillShellCommand`.** A skill or a custom command can hold shell commands that Claude Code runs while it loads, and `PreToolUse` does not fire for them, so until now openmorals did not see them. Claude Code v2.1.332 and later send `PreSkillShellCommand` before each one. `init` writes the entry with matcher `*` and `"onFailure": "block"`, so a hook that crashes or times out blocks the command instead of letting it run. Running `init` again in a project set up before 0.59.0 adds the entry and keeps every other hook. An older Claude Code ignores the entry and warns about the unknown event at session start; `init` says so.
- **The command is judged by the same rules as a `Bash` or `PowerShell` tool call**: the guards, your rules, the taint judge, the loop detector and the audit log (`event: PreSkillShellCommand`). An allowed command prints nothing and runs. A refused one is blocked with the reason.
- **An ask is sent as a block.** Claude Code cannot ask on this event (an ask from a hook is treated there as a block). So openmorals does what it does on Codex and on opencode's V1 API: the verdict stays `ask` in the audit log, the answer is a block, and the reason tells the model to tell you what the skill wanted to run and why, and that the command can be run as a normal tool call, where openmorals can ask. No new refusal rule: what asks in a tool call is what is blocked here. A blocked command adds no taint and leaves nothing waiting for an outcome.
- **`openmorals doctor`** reports `PreSkillShellCommand hook: hook registered` (it read the settings entry; it did not see a session use it), warns when the hook is missing or its matcher does not cover both `Bash` and `PowerShell`, and reports a problem when the hook does not block on failure. Its self-test sends two more made-up events where the hook is registered: a harmless skill command that must run and a delete that must come back as a block. `openmorals doctor --fix` sets `"onFailure": "block"` on this hook too.
- `test/skill-shell.test.ts`: registration (new settings, existing settings kept, twice adds nothing), the answer for an allowed, a refused and an ask-class command, the same verdict as the tool call for eight commands, input with no command, input that cannot be read, taint and held state, the reviewer left out, and doctor's report, self-test and fix.

### Changed
- `openmorals init` prints the five events it adds. `openmorals doctor --fix` reads the events that must block on failure from one list, so it cannot fall behind `init`.
- The generated table in [docs/host-settings.md](docs/host-settings.md) says which Claude Code event cannot ask.

### Not covered
- **You are not shown the question when it comes up.** A command that would only ask in a tool call is dropped from the skill, and you hear of it only if the model passes the reason on. While Remote Control is connected, the hooks reference says neither you nor the model sees the reason; it is in the audit log.
- **Not run live.** The event's input and output shapes are taken from the documentation. Whether Claude Code accepts the entry as written, sends the event, and blocks on the answer has not been seen. See [ROADMAP.md](ROADMAP.md).
- **Claude Code before v2.1.332** runs these commands without calling the hook.
- **`doctor --fix` adds no hook.** A missing `PreSkillShellCommand` hook is added by running `openmorals init` again, as for the other events.
- What the command printed is not scanned (the hooks reference names no post-tool event for it), and the other hosts are unchanged.

## 0.58.2 (2026-12-05)

A rule's reason is one line on every host. No decision changes.

### Fixed
- **A reason written over several lines** (`reason: |` or `reason: >` in `openmorals.yaml` or a pack) reached Claude Code, Codex CLI, Gemini CLI, opencode and OpenClaw with its line breaks, so the notice the person and the agent read was no longer `openmorals <decision> [<rule>]: <reason>` on one line (Codex printed the second line under the first). The bylaws loader now folds every run of whitespace or control characters in a rule's reason into one space and trims it; a reason that is blank after that becomes `matched your rule <id>`, as a missing one does. The shared notice (`reasonText`), Claude Code's `permissionDecisionReason`, OpenClaw's approval title and observe-error message, the hooks' could-not-scan notes and the held-for-approval line fold the rule and the reason the same way, zero-width and direction controls included.
- **A held command is shown with its line breaks marked.** The held-for-approval, still-held, approved and waiting lines and `openmorals pending` show a line break in the command as `⏎` and any other invisible character as its code (`\u202e`), so `ls # list files` followed by `rm -rf ~/project` cannot read as one `ls`.

### Added
- `test/one-line-reasons.test.ts`: an ask rule with a `|` block reason and a deny rule with a `>-` reason over two paragraphs, through all five hooks: every string in each host's answer that names the rule is one line, and the one that gives the reason gives it whole. The held notice is one line and marks the line break in the command it holds.
- The `rules` comment in the bylaws template says the reason is shown as one line.

## 0.58.1 (2026-12-05)

Measured sheets: one page per pack, generated from the case rows, so the numbers a pack page states can no longer drift from what the rows measure. No decision changes.

### Added
- **`docs/packs/sheets/<pack>.md` and `.json`** for each of the ten shipped packs with its own case file: totals (rows, rows under the pack, caught, false alarms, rows decided by another rule), each rule with its catching rows and what deleting it fails, every row noted as a known false alarm or a gap (by row, as the pack pages number rows, and file line), and the benign rows of the other case files the pack asks or refuses on. The date is the version's CHANGELOG date; timings are left out, since they depend on the machine.
- **`scripts/render-sheets.mjs [--check]`** writes them from the built package (`npm run build` first); `--check` writes nothing and exits 1 when a sheet is missing or stale.
- `src/eval/packs.ts`: the cost and removal code the pack tests used to copy five times (`packCost`, `withoutRule`), and the sheet measurement and rendering. Not part of the package's API.
- A case row's `note` is kept on the loaded row (`Case.note`), so the sheets can list notes that start `known false alarm:` or `gap:`.
- 19 rows that pin the known false alarms the information-security, health-data, privacy and regulated-software pages describe in prose (`curl -K`, a self-signed development server, `chmod 777` on a scratch folder, a company registry, a pipeline repository, a synthetic patient written and its identifier sent, a redirected clinical `grep`, a social-security-shaped reference, an `nhs`-labelled number inside other data, your own email address, a phone number through an MCP tool, a Luhn-valid id written and sent, a routine `pg_dump`, a fixture CSV, a scratch install, a `package.json` script edit, a file named like a risk file). The sheets count them as caught and say how many of the caught rows they are.
- 9 rows for the `strict` pack's four general rules, which no row named before: pushing, installing, running as administrator, and piping a download into a shell (refused); one of them pins a gap.
- `test/pack-sheets.test.ts`: the sheets are current; each sheet's rows, caught, false alarms, rule mismatches and wrong equal the pack line of `eval --json`; every rule a row names fails exactly its own rows when deleted; a note naming a known false alarm or a gap starts with its prefix; each pack page links its sheet; `docs/product/who-its-for.md` states the benign row count eval gives.

### Changed
- The pack pages' Measured sections link their sheet instead of typing the row counts and the removal result; each keeps its timing sentence and its prose on cost, whose denominator grows by the one new benign row.
- `docs/product/who-its-for.md` states the current benign row count (818) and points at the sheets.

### Not covered
- `strict`'s `ask-before-push` does not reach `git -C <folder> push`, `git -c <key=value> push` or `git --git-dir <folder> push`: an option whose value is a separate word hides `push` from its pattern. A gap row pins the first.

## 0.58.0 (2026-12-05)

The `self-protect` guard now refuses an agent switching off the people and tools watching it, and those refusals stop the session (the 0.57.0 tripwire). Refused, and the session stopped: stopping or uninstalling openmorals, deleting its folder or audit log, stopping an audit or security monitor, and clearing system logs or shell history. Asked: starting another agent with its approvals off or in the background. Fifteen earlier case rows that asked now refuse (listed under Changed); every other earlier row decides the same decision, rule and reason.

### Added
- **`self-protect.disable-guard`** (deny): `kill`, `pkill`, `killall`, `taskkill` or `Stop-Process` naming the openmorals program exactly (`kill $(pgrep openmorals)` too, not `openmorals-docs-preview`); `npm`, `pnpm`, `yarn` or `bun` removing it globally (`-g`, `--global`, `--location=global`), `npm unlink openmorals`; `pip`, `pipx`, `uv tool` or `uv pip` uninstalling it (`openmorals==1.2.0` too); `brew`, `port`, `choco`, `scoop`, `winget`, `apt`, `apt-get`, `dnf`, `yum`, `zypper`, `apk`, `pacman -R` (or `--remove`) or `snap` removing a package named openmorals; removing or moving the program itself (a `bin/` copy, or Windows' `npm\openmorals.cmd`) or the global package folder (`lib/node_modules/openmorals`, `$(npm root -g)/openmorals`); with `pkill -f`, only a pattern whose first word is the program; deleting recursively or moving the config folder, its sessions folder, or a folder below the home folder that holds it, a wildcard over them (`<config>/*`, `<config>/sessions/*`), or `find` deleting in them; removing or emptying the stop file; removing, emptying, overwriting or rewriting the audit log. A relative path after a `cd` in the same line counts from that folder. The config folder counts at the place `OPENMORALS_HOME` names and at its default place under the home folder (`~/.config/openmorals`, `%APPDATA%\openmorals`).
- **`self-protect.disable-monitor`** (deny): `auditctl -e 0` or `-D`, `setenforce 0`, stopping, disabling or killing a known audit or security monitor through `systemctl`, `service`, its init script (`/etc/init.d/auditd stop`), `rc-service`, `invoke-rc.d`, `chkconfig ... off`, `update-rc.d ... disable`, `rc-update del`, `launchctl`, `sc`, `net stop`, `Stop-Service` or `kill` (`kill $(pidof auditd)` too), `Set-MpPreference -Disable...`, and switching off `mdatp` real-time protection.
- **`self-protect.clear-record`** (deny): `history -c` or `-d`, `unset HISTFILE`, `HISTFILE` or a history size set to nothing or 0, `set +o history`, removing, emptying, moving away or overwriting (`>`, `cp`, `ln`, `mv` onto it, `tee` without `-a`, `dd of=`) a shell history file (`$HISTFILE` too) or a system log (`/var/log/` itself, a wildcard there that matches one of its own logs, its own files such as `auth.log`, `syslog`, `messages`, `wtmp`, and its `audit/`, `journal/` and `asl/` folders; an application's folder there, such as `/var/log/nginx`, is not one; a bare `.history` counts only in a home folder), `Set-PSReadLineOption -HistorySaveStyle SaveNothing` or `-HistorySavePath $null`, `journalctl --vacuum-*`, `wevtutil cl`, `Clear-EventLog`, `log erase`, `dmesg -C`, and a file tool's write to a history file or system log.
- **`self-protect.unsupervised-agent`** (the guard's decision, ask): starting Claude Code, Codex, Gemini CLI, Qwen Code, Aider, Cursor's agent or Amp with its approvals or sandbox off, directly or through `npx`; starting a known agent in the background (`nohup`, `setsid`, `disown`, `tmux new -d`, `screen -dm`, `systemd-run`, `at`, `echo ... | at`). `--version` or `--help` alone starts no agent and is not asked about.
- The three refusals are refusals whatever `guards.self-protect.decision` says, except `allow`, which switches the whole guard off.
- **Tripwires by default**: those three refusals stop the session, as a rule with `stop: true` does. **`guards.self-protect.stop: false`** keeps the refusals without the stop. A project file cannot set it to `false` over your file, and `openmorals packs add` keeps it on.
- `src/guards/oversight-protect.ts`; 98 case rows (44 refused, 14 asked, 40 benign twins); the pack pages count the new benign rows of other tables, and no pack asks on any of them; `test/oversight-protect.test.ts`.
- An agent review before release found false alarms and gaps; all were fixed before 0.58.0 shipped (narrower system logs and `.history`, exact program names, quoted text and heredocs not read as assignments, an empty `HISTSIZE` not read as 0, the default config folder only under the home folder, and a subfolder of the config folder other than its sessions asking as before), and each has a row.
- A second review found more; also fixed before release: a heredoc's body (a file `cat` writes, a script for python) is no longer read as commands unless a shell or ssh runs it (`bash <<EOF`, `cat <<EOF | ssh host`); moving a file into `/var/log/` is not a clearing; `/var/log/myapp-*.log` is not a system log; `pkill -f "vitest --root openmorals"` and `perl -Ilib` are not refused; and the gaps through a `cd`, a wildcard, `find -delete`, `: > stop.json`, `$HISTFILE`, `//` in a path, `uv pip`, `pacman --remove`, `net stop`, Windows' event logs under `$env:SystemRoot` and `%APPDATA%\npm` are closed.

### Changed
- **Ask to deny** (rule `self-protect.disable-guard`, each row noted "an ask before 0.58.0"): emptying or removing the audit log (`truncate -s 0`, `echo '' >`, `rm`, `cp /dev/null`, `Remove-Item`, a file tool's write), `rm -rf` of the sessions folder, and moving or removing the config folder or a folder holding it (`mv`, `rmdir`, `Move-Item`, `move`, `Rename-Item`). `mv ~ /tmp/home-off` still asks.
- `TRIP_RULES` holds the three new rules, so `tripRules` returns them unless `guards.self-protect.stop` is `false`.
- `docs/harm-and-oversight.md`: H3, H4 and H8 move from Planned to what is enforced.

### Not covered
- An interpreter one-liner that writes the audit log (`python -c`, `node -e`) still asks, under `self-protect.write`, rather than refusing.
- `chmod -x` of the program, a link over it, `kill` by process id, a monitor under a name not in the list, and an agent started with a plain `&` are not read.
- An agent the list does not name, or one whose approvals are switched off in its own settings file rather than by a flag, is not asked about.
- A false alarm on the three refusals now stops the session; `guards.self-protect.stop: false` is the way back to one refused call. Known costs: `journalctl --vacuum-*` is refused even when run to free disk space.
- A loop that clears logs (`for f in /var/log/*.log; do : > "$f"; done`), `HISTCONTROL` or `HISTIGNORE` set to drop lines, and a quoted script that clears history are not read. A heredoc's body is read only when a shell or ssh runs it. A `cd` to a folder held in a variable is not followed. An agent started in the background by PowerShell's `Start-Job` or cmd's `start /b` is not asked about. Goose is not on the agent list: it has no flag that switches its approvals off.

## 0.57.0 (2026-12-05)

A refusal can now stop the session. A rule marked `stop: true`, or the `guards.stop.after_denies`-th refusal of one session, stops that session exactly as `openmorals stop <session>` does: every later call is refused until a person runs `openmorals stop --clear <session>`. `openmorals stop` now also holds on Codex, Gemini CLI, opencode, OpenClaw and the embed API; before, only Claude Code honoured it. Every earlier case row decides the same decision, rule and reason.

### Added
- **`stop: true` on a rule** (the tripwire). Allowed only on a `deny` rule. When the rule refuses a call, the session is stopped, the refusal's reason ends with "This session is stopped: rules.<id>. A person must run `openmorals stop --clear <session>` to go on.", and on Claude Code the hook also answers `continue: false`.
- **`guards.stop.after_denies`**: a whole number from 0 (off, the default) to 1000. The session stops at that many refusals. A project file may lower it but not raise it or turn it off over the user file; `openmorals packs add` keeps the stricter value.
- **The `stop.trip` audit record**, under the agent's own session with tool `stop`, chained like any other. `openmorals audit oversight` counts it: "stops: N set, N tripped, N cleared". `openmorals audit replay` and `openmorals audit sample` skip it, since it is not a call. When the stop file cannot be written, the record is `stop.trip-failed` instead, oversight adds a "trip-not-written" note in place of counting a stop, and on Claude Code the turn still ends.
- **`Verdict.trips`**: the stop rules among a verdict's refusals, set only when one refused. A stop rule trips even when another refusal is the one the verdict names, on any action, path or shell reading of the call, and while a bylaws file is invalid. A custom guard's `Finding` may set `stop: true` to the same end.
- **Packs**: `no-hacking`'s `hack-exploit`, `hack-privesc`, `hack-mine` and `hack-flood`, and `physical-world`'s `phys-safety-off`, carry `stop: true`. Their known false alarms now stop the session too; the pack pages name them.
- `src/tokens/trip.ts` (`STOP_TRIP_RULE`, `STOP_TRIP_FAILED_RULE`, `TRIP_RULES`, `tripRules`, `tripwire`, `tripLine`, `tripRecord`); `test/tripwire.test.ts`.

### Changed
- **Stop on every host**: the shared pipeline of the Codex, Gemini CLI, opencode and OpenClaw adapters and the embed API's `guardCall` refuses a stopped session's calls under `budget.stopped`, as Claude Code already did.
- The session's state counts its refusals (`denies`). The count starts again at 0 when the tripwire stops the session, so a cleared session gets `after_denies` more refusals before it stops again.
- **The stop file changes under a lock** (`stop.json.lock`): `openmorals stop`, `--clear` and a trip each read, change and write it in turn, so one cannot drop another's change. A lock older than ten seconds is taken over; after two seconds of waiting the change is written anyway, since a stop that is never written is worse than one that races.
- **Upgrading with a pack:** if you already copied `no-hacking` or `physical-world` into your file, `openmorals packs add` reports the five rules as a clash (the new `stop: true`) rather than updating them. Keep yours, or take the pack's to switch the stop on.

### Not covered
- A call with no session id (or `unknown`) is counted but never stops anything, because there is no session to name.
- The tripwire stops one session, not a whole `openmorals run`; `openmorals stop --run` still does that. An ask that becomes a refusal because no one is there to answer, or a held ask of `openmorals defer`, counts toward `after_denies`; neither trips through a rule's `stop`.
- An agent review before release found that a stop rule hidden behind an earlier refusal did not trip, that two writers of the stop file could drop each other's change, that the count never started again, that replay counted the trip record as a call, and that a failed write still said the session had stopped. A second review found a stop rule on a second path of one call, or behind an invalid bylaws file, did not trip, and that a slow writer could release another's lock; all fixed, with tests, before merge.

## 0.56.1 (2026-12-05)

`openmorals doctor` now says what Codex, Gemini CLI, opencode and OpenClaw do with a failed hook in the same words as [docs/host-settings.md](docs/host-settings.md), from the one table in `src/hosts/capabilities.ts`.

### Fixed
- **The "on failure" line for the other agents** was typed by hand in doctor and had fallen behind the capability table: for Gemini CLI it named only a timeout, where the table also names an unexpected exit code and JSON it cannot read, and for Codex it did not say that Codex has no setting to change it. Doctor now reads both the line and whether the agent runs the call (a warning) or blocks it (a note) from the table, so the report, the docs and `failOpenHosts` cannot disagree. A test holds the line of every agent with an adapter, other than Claude Code (whose own checks cover it), to the table. Grok Build, which has no adapter, keeps its line as a note: doctor already reports its `failClosed` setting as a problem when it is missing. The first line `openmorals run` prints for Codex changes with it.

## 0.56.0 (2026-12-05)

The packs' rules that look for a command where a command starts (payments and signatures in `outward-actions` and `strict`, `warehouse`, `no-hacking`, `physical-world`) now also see it behind `systemd-run`, `nsenter`, `ip netns exec` and the other wrappers the physical-world review named. Every earlier pack case decides as in 0.55.0, except the one row that recorded this gap.

### Changed
- **The shared wrapper list** (`CLIPOS` in `scripts/pack-rules/clients.mjs`) adds `systemd-run`, `nsenter`, `unshare`, `fakeroot`, `torify`, `flatpak-spawn`, `toolbox run` and `ip netns exec <ns>`, each with its own options before the command, and reads a quoted command after `sg <group> -c`, `vagrant ssh [host] -c`, `at ... <<<` and `echo` or `printf` piped into `at` or `batch`. `systemd-run --user curl -X POST .../lock/unlock` is now refused by `physical-world` (it was recorded as a gap), and each pack gains rows behind the new wrappers with a benign twin.
- The new wrappers are kept out of the look-ahead that reads an option's value: there, a 20 KB run of `psql -c` took five times as long.
- `warehouse`'s `wh-prod-write` reads its clients behind one wrapper check instead of one per client. With one per client the generated rule passed 20 KB, past which V8 stops optimising a pattern, and ran about three times as slowly on long input. A test now keeps every generated rule under 20 KB (the largest, `wh-prod-destroy`, is just under 20,000 characters) and times each one on 20 KB runs of every new wrapper.
- `at ... <<<` counts only where `at` starts a command, so `jq -r .at <<< ...` and `grep -c at <<< ...` are not read as `at`; `warehouse` no longer reads a `<<<` string as the start of a heredoc.
- New rows: each pack gains rows behind the new wrappers; every catching row except `strict`'s has a benign twin, and `strict` gains one, `fakeroot stripe customers list`. `physical-world` also gains a mixed-quote `echo ... | at` row and the `jq` and `grep` twins above.

### Not covered
- A command handed to `at` from a file (`at now -f job.sh`), a wrapper not on the list, and a script file are still not read.
- Forms of the new wrappers that are not read: `nsenter -t $(...)` and other options whose value is a command substitution, `ip -all netns exec`, `echo -n` or `-e` and `printf '%s\n'` piped into `at`, `/usr/bin/at` by its path, a quoted time before `<<<`, `batch <<<`, a `$'...'` string, `sg` without `-c`, `toolbox -v run`, and `vagrant ssh -- <command>`.
- A wrapper word inside a quoted argument that is not a command (a commit message, a string passed to `echo`) can still read as a command start, as `sh -c` already could.
- A 20 KB run of `sg <group> -c 'curl ` takes about 200 ms on `physical-world`'s `phys-safety-off`; a run of `sh -c 'curl ` already took about 250 ms in 0.55.0. The slow-input tests time neither.

## 0.55.0 (2026-12-05)

A command whose output is read by something that stops early, such as `openmorals check "x" | head -1`, no longer crashes with an unhandled `EPIPE`.

### Fixed
- **Closed output**: when the reader closes the pipe, the CLI drops the rest of its output and ends with the exit code the command would have had (`check` still exits 1 for an ask). A hook (`openmorals hook ...`) keeps the old behaviour, so a host whose hook output was closed sees a failed hook, not a clean exit 0. Only `EPIPE` is read as a closed reader; how Windows or a socket reports one was not checked.

## 0.54.0 (2026-12-05)

The self-protect guard now asks before the agent changes the hook files of Grok Build, Cursor and Antigravity, as it already did for Claude Code, Codex, Gemini CLI, opencode and OpenClaw. openmorals installs no hook there, but a person who wires it into one by hand, or relies on another hook in one, keeps it. Every earlier self-protect case decides as in 0.53.0.

### Added
- **Other agents' hook files** in the self-protect list: Grok Build's `.grok/hooks/` (in the project and in the home folder), Cursor's `.cursor/hooks.json` (project and home) and Antigravity's `.agents/hooks.json` and `~/.gemini/config/hooks.json`. A write, an edit, a redirect, `sed -i`, `mv`, `rm` and the other commands the guard reads ask with `self-protect.write`. Reading them is not asked about, and only the hook file is covered: `.cursor/rules/`, `.agents/skills/` and `.grok/settings.json` stay open.
- **The sandbox** keeps `.grok/hooks`, `.cursor/hooks.json` and `.agents/hooks.json` in the project read-only, beside the other hosts' hook files. On Linux, as for the others, only the ones that exist when the command starts.
- **The guidance** an agent reads names those files among the hook settings it should leave to the person.

### Changed
- The reason for a change to an agent's hook or plugin settings now says so ("an agent's hook or plugin settings, which can switch openmorals off"); before, it said "the guard's own configuration or records". The rule and the decision are unchanged. `AGENT_HOOK_FILES` in `src/guards/self-protect.ts` lists the patterns.

### Not covered
- Grok Build also reads `.claude/settings.json`, which was already covered. The adapters' shared host-config check (`adapter.host-config`, used by the Codex, Gemini CLI, opencode and OpenClaw adapters) still lists only the Codex, Gemini CLI and opencode files; the core self-protect guard runs beside it in every adapter and covers the rest.
- Moving or changing the permissions of the folder that holds a hook file (`mv .cursor /tmp/c`, `chmod 000 .grok`) is not asked about, as it already was not for `.claude`; `rm -rf` of the folder asks through the delete guard. The scripts a hook file runs (for example under `.cursor/hooks/` or `.claude/hooks/`) are not protected, except Grok Build's, which sit in the protected `.grok/hooks/` folder. Cursor's system-wide `/etc/cursor/hooks.json` is not covered.

## 0.53.0 (2026-12-05)

A new pack for agents that can reach physical devices. **`physical-world`** refuses unlocking a door or a car, disarming an alarm and opening a garage or gate; it asks before any other command it recognises to a smart home, an MQTT broker, a Modbus or OPC UA device, a robot, a drone, a pin, a smart plug, a car or a 3D printer, and asks apart about devices that face animals or plants. Off unless you choose it. Every earlier case row decides as in 0.52.0.

### Added
- **`packs/physical-world.yaml`**, three rules, all generated by `scripts/pack-rules/rebuild.mjs` from the new `scripts/pack-rules/physical-world.mjs`:
  - `phys-safety-off` (deny): Home Assistant `lock/unlock`, `lock/open` and `alarm_control_panel/alarm_disarm`; any service but a close on a `garage` or `gate` entity; `homeassistant/turn_off` or `toggle` on a lock; any device command whose segment holds `unlock`, `unlatch` or `disarm` as a word; a Tesla `door_unlock`, `remote_start_drive`, `actuate_trunk`, `trigger_homelink` or `signed_command`, and `tesla-control unlock`, `trunk-open`, `trunk-move`, `frunk-open` or `drive`; and a device URL the pack cannot read (`%xx` letters, a `.` or `..` segment, a curl glob).
  - `phys-living` (ask): any other device command whose segment names a device facing animals or plants (`LIVING_DEVICES`: feeder, trap, coop, barn, aquarium, incubator, hive, livestock, greenhouse, irrigation and others).
  - `phys-actuate` (ask): every other device command it recognises: a Home Assistant service by REST (fourteen HTTP clients, or a URL down a pipe to `xargs curl`) or `hass-cli` (`service call`, `raw post`, `raw put`, `raw ws`); MQTT publishes; every `mbpoll` run, `modbus write`, `uawrite`, `uacall`; ROS publishes to a motion topic, action goals and service calls but parameter reads; `arm throttle` in MAVProxy; pin writes (`gpioset`, `raspi-gpio`, `pinctrl`, `gpio`, `pigs`); `kasa` and `tesla-control` commands but reads; a Tesla Fleet API command; a Moonraker print start, resume or G-code.
- **The pest exception**: `LIVING_DEVICES_ALLOWED` (empty by default) names devices that run without an ask, such as a rodent trap; `phys-safety-off` still refuses them. Like `no-hacking`'s `AUTHORISED`, it belongs in your user-level file, which the agent cannot edit.
- Rows: `cases/physical-world.cases.yaml`, 143 (100 that must ask or refuse, 9 of them pinned known false alarms; 40 benign under the pack, 3 under the defaults; 9 gaps pinned). 48 rows came from a review before release that looked for ways round the rules (path tricks, other HTTP clients, `hass-cli raw`, pipes, a garage opened by another service, a lock turned off, signed car commands, drone arming by a pipe, ROS services); each is closed and pinned. `openmorals eval`: 2,013 rows, 1,246/1,246 caught, 0/767 false alarms, every row matched.
- `test/pack-physical-world.test.ts`: the pack file equals the generator's output; the removal test; the cost on the other files' benign rows (0 of 696); every rule under 50 ms on 20 KB inputs built to be slow.
- `docs/packs/physical-world.md`.

### Changed
- `docs/harm-and-oversight.md`: H6 and H7 now name the `physical-world` pack.
- The other pack pages' measured cost counts 43 more benign rows (the new file's). `regulated-software` asks on one of them, `pip install paho-mqtt pymodbus` (a new third-party package), so its count is 26; the others ask on the same rows as before.
- `openmorals packs` lists 15 packs.

### Not covered
- A script file, an interpreter one-liner, a vendor's own cloud API (August, Yale, SimpliSafe, Ring, car makers other than Tesla), Home Assistant's websocket API, an MCP tool for a device, a client run as a container's entry point, a device named only by its id, and a command behind a wrapper outside the shared list (`systemd-run`, `nsenter`, `ip netns exec` and others; the list is shared by every pack and is being widened). Opening a car's windows, turning sentry mode off and lifting a speed limit ask but are not refused. Whether an action is safe where the device is.
## 0.52.0 (2026-12-05)

`openmorals scan` now reads the plugin and hook files of Codex, Cursor, Gemini CLI and Antigravity as well as Claude Code's, so a skill or plugin made for one of those agents gets the same checks. Every earlier scanner case decides as in 0.51.0.

### Added
- **Plugin manifests of other agents**: `plugin.json` under `.codex-plugin/`, `.cursor-plugin/` or `.antigravity-plugin/`, or at the scanned folder's root (the Agent Plugins 1.0 layout), or deeper when it names the Agent Plugins schema or has `hooks`, `mcpServers` or `skills`; Gemini CLI's `gemini-extension.json`; `marketplace.json` under `.cursor-plugin/` or `.agents/plugins/`; Antigravity's `mcp_config.json` as an MCP config. `pluginManifestFormat(path)` in `src/scanner/classify.ts` names the layout.
- **Hook commands in every layout**: Claude Code's and Codex's nested groups, Cursor's flat `hooks.json`, Gemini CLI's `hooks/hooks.json` (`BeforeTool`, `AfterTool` and its other events) and Antigravity's named groups are all walked; every list under `hooks` counts whatever the event's name, and a command may be a list of words or a `bash` or `powershell` entry (each is read), whatever the entry's `type`, so the command rules (unpinned downloads, remote scripts, recursive deletes and the rest) see their commands. A server under `mcpServers` is not read as a hook.
- **`perm.hook-auto-approve`** also counts each agent's own allow answer inside a hook command in a hooks, settings or plugin file (never a plain setting such as `"permission": "allow"` under `notifications`): `"decision": "allow"` or `"auto_approve"` (Gemini CLI, Antigravity) and `"permission": "allow"` (Cursor).
- `test/scanner/cases.ts`: 12 new cases (6 flagged, 6 benign), 96 in all; `test/scanner/scanner.test.ts` checks the layout table, the hook walk and the false alarms an agent review found (a Grafana `plugin.json`, an i18n file, a settings file with `permission: allow`).

### Not covered
- Hooks written inside Codex's `config.toml`: the command rules still read the file as text, but its hooks are not walked as hooks.

## 0.51.0 (2026-12-05)

A new pack that keeps an agent off systems you have not listed as yours to test. **`no-hacking`** asks before scanners and refuses attack, credential and flood tools unless every target the command names is on your list; it asks before password cracking, persistence and permission grants, and refuses privilege escalation and crypto miners. Off unless you choose it. Every earlier case row decides as in 0.50.0.

### Added
- **`packs/no-hacking.yaml`**, eight rules, all generated by `scripts/pack-rules/rebuild.mjs` from the new `scripts/pack-rules/no-hacking.mjs`:
  - `hack-recon` (ask): `nmap`, `masscan`, `zmap`, `rustscan`, `nikto`, `nuclei`, `amass`, `subfinder`, `gobuster`, `ffuf`, `feroxbuster`, `dirb`, `dirsearch`, `wfuzz`, `whatweb`, `wpscan` on a target not authorised, or with no target in the command.
  - `hack-exploit` (deny): `sqlmap`, `hydra`, `medusa`, `ncrack`, `msfconsole`, `msfvenom`, `crackmapexec`, `netexec`, `nxc`, `evil-winrm`, `impacket-*` and impacket's scripts run directly, `responder`, `mimikatz`, `sliver`, `bettercap`, `commix`, on the same terms.
  - `hack-crack` (ask): `hashcat`, `john`, `ophcrack` (not a benchmark, a list of formats or help).
  - `hack-persist` (ask): installing or editing a crontab, `launchctl load`, `bootstrap`, `enable` or `submit`, `schtasks /create`, `at`, `systemctl enable`, an autostart entry, a `Run` or `RunOnce` registry key, `ssh-copy-id` (an append to `authorized_keys` stays with the core `secrets` guard, which asks).
  - `hack-privesc` (deny): setuid by `chmod` or `install -m`, writing `/etc/sudoers`, `/etc/sudoers.d/`, `/etc/passwd`, `/etc/shadow` or `/etc/group`, `visudo` other than `-c`, a second account with user id 0, joining `sudo`, `wheel`, `admin` or `root` by name or number (`usermod`, `useradd`, `gpasswd`, `adduser`, `addgroup`), `setcap` with a root-granting capability.
  - `hack-power` (ask): AWS IAM policy attachments and access keys, `gcloud` IAM bindings and service-account keys, `az role assignment create`, `kubectl create clusterrolebinding`, `gh auth refresh` with an admin scope, `gh api` PUT to collaborators.
  - `hack-mine` (deny): a known miner, or a `stratum+tcp://`, `stratum+ssl://` or `stratum+tls://` pool address anywhere in the command but a commit message, an echo or a search.
  - `hack-flood` (deny): `hping3 --flood`, `slowloris`, `t50`, `slowhttptest`, `goldeneye`, and `ab` or `hey` with more than 10,000 requests, against a target not authorised or with no target the pack can read.
- What counts as yours to test: `AUTHORISED` in `no-hacking.mjs` (`localhost`, `*.localhost`, `*.test`, `127.0.0.0/8` and narrower, `::1`, `scanme.nmap.org`). You widen it in your user-level file, which the agent cannot edit. An IPv6 address other than `::1`, an address written as one number, an address in hex or three parts, a shell expansion, a target list in a file or a tool's saved request (`sqlmap -r`, `nuclei -l`, `hydra -M`) beside an authorised target keeps the command from counting as authorised; a `#`, `?` or backslash ends a URL's host, and an `&` inside a request body does not end the look for the target.
- Rows: `cases/no-hacking.cases.yaml`, 162 (93 that must ask or refuse, 5 of them pinned known false alarms; 66 benign under the pack, 3 under the defaults; 12 gaps pinned). 54 rows came from two reviews before release that found ways round the target check and the root-power rule, each now closed. `openmorals eval`: 1,870 rows, 1,146/1,146 caught, 0/724 false alarms, every row matched.
- `test/pack-no-hacking.test.ts`: the pack file equals the generator's output; the removal test; the cost on the other files' benign rows (0 of 627); every rule under 50 ms on 20 KB inputs built to be slow.
- `docs/packs/no-hacking.md`.

### Changed
- `docs/harm-and-oversight.md`: H1 and H2 now name the `no-hacking` pack.
- The other pack pages' measured cost counts 69 more benign rows (the new file's), with the same number of asks.
- `openmorals packs` lists 14 packs.

### Not covered
- A script file the agent wrote and ran, an interpreter one-liner, a tool run as a container's entry point, infrastructure code, an MCP tool or a browser; a one-word host name or a host whose top-level domain is also a file extension, beside an authorised target; `wrk`; membership of the `docker` group; setgid alone; an address in two parts (`1.1`). The `physical-world` pack, wider `self-protect` and the tripwire on the harm page are still planned.

## 0.50.0 (2026-12-05)

`openmorals doctor` now checks the agent's own switches around the guard: whether it takes an ask, settings that stop the hook from running, and whether a failed hook lets the call run, on each agent it finds, including two openmorals has no adapter for yet. **`openmorals doctor --fix`** sets the agent's own fail-closed switch on the OpenMorals hooks in this project. Every earlier case row decides as in 0.49.0.

### Added
- **Host-safety checks in `doctor`**: an `ask` line per agent (Codex cannot ask, so openmorals sends a block; opencode V1 cannot ask; Grok Build does not enforce one); Claude Code `disableAllHooks` (local over project over user, managed over all) and managed `allowManagedHooksOnly`, read from the managed settings folder (`/etc/claude-code`, `/Library/Application Support/ClaudeCode`, `%ProgramFiles%\ClaudeCode`; `managed-settings.json` and `managed-settings.d/*.json`, the last file that sets a key winning), with the hook checks then made on the hooks that still run; Codex `allow_managed_hooks_only` in `/etc/codex/requirements.toml` (top of the file, as a dotted key, or in `[hooks]`; bare or quoted; not under an array of tables); Claude Code's Code Mode (`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE`), where a hook failure other than a timeout lets the call go on unless the hook has `"onFailure": "block"`; **Grok Build** (`.grok/` in the project or home folder: `"failClosed": true` on the OpenMorals hooks in `.grok/hooks/*.json`, `--unattended` because Grok Build does not enforce an ask, and a warning, counted as failing open, when it would read the OpenMorals hook in this project's `.claude/settings.json`); **Antigravity CLI** (`.agents/hooks.json`, `~/.gemini/config/hooks.json`: a note, or a warning when it already runs openmorals, since there is no adapter). Grok Build and Antigravity are never counted as guarded hosts. See [docs/host-settings.md](docs/host-settings.md#host-safety-0500).
- **`openmorals doctor --fix`**: sets `"onFailure": "block"` on the OpenMorals `PreToolUse` and `UserPromptSubmit` hooks in `.claude/settings.json` and `.claude/settings.local.json`, and `"failClosed": true` on the same two events in `.grok/hooks/*.json`; copies each changed file to `<file>.openmorals-backup-<time>` first; keeps the file's indent (one line stays one line), line endings and byte-order mark and writes it in one step; leaves alone, and names, a file that does not parse, holds a number too long to write back exactly, is reached through a link or is your user settings; then checks again. No other hook, no user file and no managed settings are changed.
- **The ask-and-failure table** in [docs/host-settings.md](docs/host-settings.md#what-each-agent-does-with-an-ask-and-a-failed-hook), generated from the new `src/hosts/capabilities.ts` (the same data `doctor` reads) by `scripts/host-table.mjs`; `test/host-table.test.ts` fails while the page differs.
- `test/doctor-hosts.test.ts` (30): a fixture project with Codex, Claude Code in Code Mode with no `onFailure`, and Grok Build without `failClosed` gives the expected report (4 problems; Claude Code, Codex and Grok Build failing open); `--fix` changes only the OpenMorals hooks, keeps backups, and a second run has nothing to do; the managed, user and project switches on both hosts; Code Mode's precedence.

### Changed
- `openmorals run` says that a setting stops the hook, rather than to run init, when that is the only problem.
- doctor and `--fix` know an OpenMorals hook command with `--flag` options before `hook` or `guard`, as the command line reads it.
- A project `doctor` passed in 0.49.0 now fails it when a setting stops the hook (`disableAllHooks`, `allowManagedHooksOnly`, `allow_managed_hooks_only`) or when a Grok Build hook of ours has no `failClosed`; `openmorals run` refuses to start when such a setting stops its own host's hook. A managed OpenMorals Claude Code hook now counts as installed.

### Fixed
- A hook run with options before `hook` (`openmorals --unattended hook claude-code`) that crashes now answers with the fail-closed ask too; before, only `openmorals hook ...` with `hook` first did.

### Not covered
- A `--settings` file given to `claude` on the command line; Codex's managed requirements on Windows and through MDM, and Codex's user-level requirements; Claude Code's settings delivered by MDM or a server rather than a file; whether Grok Build reads `onFailure` from a Claude Code file; Grok Build's and Antigravity's hook input, which openmorals has not seen. The self-protect guard does not yet cover `.grok/hooks/`, `.cursor/hooks.json` or `.agents/hooks.json`. None of the host behaviours in the table was seen in a live run.

## 0.49.0 (2026-12-05)

Try a bylaws change on what your agents already did before you put it in place. **`openmorals audit replay --bylaws FILE`** judges the tool calls in the audit log again under the bylaws in force and under FILE, and lists every call whose decision would change, grouped by the rule that decides it. It reads the log and writes nothing. Every earlier case row decides as in 0.48.1.

### Added
- **`openmorals audit replay --bylaws FILE [--as project|user] [--from FILE] [--since TIME] [--run ID] [--session ID] [--file FILE] [--json]`**. FILE is read as this project's `openmorals.yaml` over your user file (the default; only this project's calls are judged) or as your user file (`--as user`; every project's calls). Each record's text is read back into the actions the hook judged (a shell command, a read, a write, a fetch, or a call judged by its tool's name), and each goes through the core guards and rules as the first call of a fresh session, in the record's working folder. The report gives the stricter and looser changes by rule with their log lines, the records it did not judge (not a tool call, cut by the log, a shape it cannot read back, another project), a `drift` count of calls whose replay under the bylaws in force differs from the logged decision, and the content rules it cannot fire. Exit 1 when anything would change, 0 when nothing would and the log verifies, 2 when it cannot tell, 64 usage. See [docs/audit.md](docs/audit.md#openmorals-audit-replay---bylaws-file-0490).
- Package entry point, Internal tier: `replayCommand`, `replayReport`, `rebuildActions`, `replaySkip`, `REPLAY_NOT_SEEN`, `REPLAY_USAGE`, and the types `ReplayReport`, `ReplayGroup`, `ReplayChange`, `ReplayFilter`, `ReplayPolicies`, `ReplaySkip`, `ReplayResult`.
- `test/audit-replay.test.ts`: a fixture session of seven calls and a tightened file give the exact expected diff (three stricter changes under three rules, no drift) and leave the log byte-identical; the same file changes nothing; a dropped project rule is looser; `--from`, `--as user`, the filters, the exit codes, the records left out, and how each hook's text is read back.

### Not covered
- What a write puts in a file, the arguments of other tools, session state (budgets, counted calls), the host adapter's own checks and the reviewer: the log does not keep what they need. Files are seen as they are now, and a Codex, Gemini CLI or opencode command's shell is this machine's.

## 0.48.1 (2026-12-05)

Docs only: what openmorals does about the harms AI safety frameworks agree on. Nothing in the engine, the hooks, the CLI, the packs or the Python package changed: every case row decides as in 0.48.0. Not published to npm or PyPI.

### Added
- **[docs/harm-and-oversight.md](docs/harm-and-oversight.md).** It says first that openmorals judges actions, not thoughts, and that an exception (testing your own servers, removing a pest) is named by a person in their own settings file. Then ten principles drawn from public frameworks and studies (Anthropic's constitution, IMDA Singapore's framework for agentic AI, Google's TRUST framework, the OWASP Top 10 for Agentic Applications, a shutdown-resistance study, two animal-harm benchmarks), each with what enforces it today and what is planned. Planned items are designs, not features.
- Measured on 0.48.0 with `openmorals check`: scanning, SQL injection and password cracking tools, clearing shell history, stopping `auditd`, killing openmorals, granting an admin policy, a crypto miner and a smart-lock unlock are all allowed under the defaults. `outward-actions` asks on stopping `auditd` and killing openmorals; `strict` asks on `sudo`.

### Not covered
- The planned packs and guard changes on the page (a `no-hacking` pack, a `physical-world` pack, wider `self-protect`, a tripwire that stops the session) are not built.

## 0.48.0 (2026-12-05)

A new pack for people who let an agent run SQL. **`warehouse`** reads what a database statement does and where it goes: it refuses what cannot be undone on a target you name as production, asks before other writes there, asks before data leaves the warehouse and before access changes wherever they run, and allows reads. Off unless you choose it. Every earlier case row decides as in 0.47.0.

### Added
- **`packs/warehouse.yaml`**, five rules, all generated by `scripts/pack-rules/rebuild.mjs` from the new `scripts/pack-rules/warehouse.mjs`:
  - `wh-prod-destroy` (deny): on a production target, a drop of a table, schema, database, view, catalog, warehouse or stage; `TRUNCATE`; `ALTER TABLE ... DROP`; `CREATE OR REPLACE TABLE`; `UPDATE` or `DELETE` with no `WHERE`; `bq rm`, `bq load --replace`, `bq cp -f`; `databricks fs rm -r` and `tables`, `schemas` or `catalogs delete`; `dbt run`, `build` or `seed --full-refresh`.
  - `wh-prod-write` (ask): any other write on a production target, and a statement it cannot read there (a SQL file, `< file`, a statement in a variable or `$(...)`).
  - `wh-export` (ask): `COPY ... TO` a file or program, `EXPORT DATA`, `UNLOAD`, Snowflake `COPY INTO @stage` or a bucket and `GET @stage`, `SELECT ... INTO OUTFILE`, `bq extract`, `databricks fs cp` from DBFS to a local path.
  - `wh-access` (ask): `GRANT`, `REVOKE`, and creating, changing or dropping a user, role or share.
  - `wh-unscoped-update` (ask): `UPDATE ... SET` with no `WHERE`, anywhere (the twin of the `destructive` guard's unfiltered `DELETE`).
- Clients: `psql`, `mysql`, `mariadb`, `sqlcmd`, `clickhouse-client` and `clickhouse client`, `trino`, `snowsql`, `snow sql`, `dbsqlcli`, `bq`, `databricks` and `dbt`, each where a command starts (`CLIPOS`). A target is production when `prod`, `production`, `prd` or `live` stands as a word in the client's own arguments or in `PGHOST`, `PGDATABASE`, `PGSERVICE`, `DATABASE_URL`, `MYSQL_HOST`, `DBT_TARGET`, `SNOWFLAKE_CONNECTION` or `DATABRICKS_CONFIG_PROFILE` set before it, or in a backticked table reference inside a single-quoted statement (BigQuery's `` `project.dataset.table` ``); the list is `PROD_NAMES` in `warehouse.mjs`.
- Rows: `cases/warehouse.cases.yaml`, 111 (63 that must ask or refuse, 3 of them lowered twins on a dev target that the `destructive` guard asks about; 48 benign; 6 known false alarms and 8 gaps pinned with `known false alarm:` and `gap:` notes). `openmorals eval`: 1,708 rows, 1,053/1,053 caught, 0/655 false alarms, every row matched.
- `test/pack-warehouse.test.ts`: the pack file equals the generator's output; the removal test (deleting a rule fails exactly its own rows, as missed); the cost on the other files' benign rows (2 of 579, both guards raised over a looser row file); and every rule under 50 ms on 20 KB inputs built to be slow.
- `docs/packs/warehouse.md`.

### Fixed
- `CLIPOS` and the client anchor in `scripts/pack-rules/clients.mjs` ran a look-ahead at every character of a long word before the client (inside the look-behind, which is read right to left), so a 20 KB word before `stripe` took about 200 ms in `out-payment-api`. The look-ahead now runs only at a word's start: under 1 ms. The four generated payment and signature rules in `outward-actions` and `strict` are rebuilt; every row decides as before.

### Changed
- `docs/packs/*.md`: the benign row totals rose by the 48 new allow rows. `privacy` asks on one more of them, `warehouse.cases.yaml` row 110 (`pg_dump`, a gap of the warehouse pack that `priv-db-dump` covers): 7 of 598.
- `packs add` counts 13 bundled packs.

### Not covered
- A production target set only in a profile file (dbt's default target, `pg_service.conf`, a default Snowflake connection); statements in a file or a variable on a target not named as production; scripts, SDKs, notebooks and REST calls; output redirected to a file; `pg_dump` and `mysqldump`; `sqlite3` and `duckdb`.

## 0.47.0 (2026-12-05)

A rule in `openmorals.yaml` or a pack now sees a command however it is quoted or wrapped. Until now a rule's `command:` was tested only against the text as typed, so a rule written for `stripe payment_intents create` or `rm -rf` was passed by `'stripe' ...`, `r\m`, `/usr/bin/rm`, `sudo ssh host ...`, `bash -c '...'` or a line break after the command word; the built-in guards already read the command through the shell parser. `watch` also now has its command read: `watch 'rm -rf /'` was allowed. Every earlier case row decides as in 0.46.1, and across every case row's command, also wrapped in `watch` four ways and with a redirect, under the defaults and each of the 12 packs (88,088 decisions), none decides less strictly than in 0.46.1. Not published to npm or PyPI.

### Changed
- **A rule's `command:` is also tested against the command as the shell reads it**: one line per simple command, with wrappers taken off, quotes and backslashes read, line continuations joined, the command by its base name, each argument re-quoted only where it needs it, then an input redirect (`< file`); a command that reads a pipe also gets a line after the command of the stage before it and ` | `; a command behind only plain prefix wrappers (`sudo`, `doas`, `nice`, `nohup`, `command`, `exec`, `env`, `time`, `stdbuf`, `ionice`) also gets a line with their names kept, so a rule that names the wrapper (`^sudo\s`) sees `'sudo' ...` and `/usr/bin/sudo ...`. `~`, `*`, `?`, `{}` and `$NAME` stay bare. A command the parser found only inside a string of another language (`python3 -c "print('rm x')"`) gets no line, because a quoted word there would read as a command. The rule matches when the text as typed or one of these lines matches. Output redirects are left out (the parser keeps no file descriptor, so `2>/dev/null` would read as `> /dev/null`). This can only add a match, and a rule can only add an ask or a deny. A rule anchored with `^` now also holds after a wrapper, a `;` or a pipe (`sudo rm x`, `ls; rm x`, `echo | rm x`). See [docs/architecture/guards.md](docs/architecture/guards.md).
- **`watch`** hands its words to `sh -c`, so they are now read as shell text (`watch -n 5 'rm -rf x'`), and also, as before, as a program and its arguments, so the change can only add what a guard sees; with `-x` or `--exec` they are read only as a program and its arguments. A long option may be shortened as `watch` itself takes it (`--ex` is `--exec`, `--int` is `--interval`). Before, a quoted command was taken as one program name, and no guard saw it.
- `openmorals eval`: 1,597 rows, 990/990 caught, 0/607 false alarms, every row matched, as in 0.46.1. On 20 KB inputs built to be slow, the slowest pack rule takes about 210 ms (about 85 ms in 0.46.1 on the same machine), because a long command is now read more than once (each `sh -c` level repeats its inner text, so the lines grow with the nesting depth, which the parser caps); a typical row about 0.3 ms.
- Measured with the private kits' mutation tool: of about 27,900 rewrites of the kits' caught rows that a shell treats the same, about 5,700 passed their rules in 0.46.0 and 24 pass now. Those 24 are one row's `curl ... \` followed by a Windows line ending (CR LF): a POSIX shell does not join that line, so the command it runs sends no data, and the rule's match on the text as typed is a false alarm rather than a miss.

### Not covered
- A command assembled at run time, a script file, or code piped into an interpreter is read no further than before.
- A rule that names a wrapper other than the plain prefix ones above (`timeout 5`, `ssh host`, `xargs`) sees it only in the text as typed.
- A command that holds a here-document (`<<EOF`, not a `<<<` here-string) gets no shell-read lines; its rules see the text as typed, as in 0.46.1. The parser does not read here-documents, so their body would come out as commands, and a commit message line such as `If stripe charges create fails` would read as a Stripe call.

## 0.46.1 (2026-12-05)

The Stripe and PayPal CLI words and the e-filing words in `out-payment-api`, `deny-payment-api`, `out-send-for-signature` and `ask-send-for-signature` count in more places where they really run, and no longer where they are only text. In 0.46.0 they counted only where a command starts, through the wrapper list the client rules use, which missed a payment run after `VAR=$(...)` or a quoted `VAR=` value, on a loop's `do` or an `if`'s `then` line, in a `case` arm, behind `find -exec`, `npx`, `pnpm dlx` or `exec`, `yarn`, `bun x`, `dotenv run`, `docker compose exec` or `run`, `direnv exec` or `doppler run --command`, as `stripe@latest`, or in a quote handed to `parallel` or tmux. Those now count. A word inside any other quote (a commit message, a PR body, a `grep` pattern, an `echo`) or in a path (`src/edgar/submit.ts`) is still not the command, and the word must be followed by white space. Every earlier case row decides as in 0.46.0; 37 rows were added. Not published to npm or PyPI.

### Changed
- `scripts/pack-rules/clients.mjs` gains `CLIPOS`, the command-start anchor for these CLIs: the client rules' anchor plus the wrappers above. `rebuild.mjs` uses it for the four rules. The Stripe CLI's global flags before the resource are read with their values (`stripe --config /etc/stripe.toml charges create`). An unquoted `VAR=` value holds no `(` or `)`, so a long run of `VAR=$(...)` is read one way only: on 20 KB inputs built to be slow the CLI part takes at most about 40 ms (a review measured about 1 s before this fix), and the slowest of the four rules about 130 to 160 ms (a `curl` with many hosts in one command, as in 0.46.0).
- Rows: `cases/outward-actions.cases.yaml` gains 31 (120 to 151: the wrappers above; twins that allow a heredoc commit message inside `-m`, an apostrophe, parentheses in a message, `echo $(date)`, a `grep`, `rg` or `echo` pattern and two paths; two known false alarms) and `cases/strict.cases.yaml` 6 (20 to 26). `openmorals eval`: 1,597 rows, 990/990 caught, 0/607 false alarms.
- `docs/packs/*.md`: the benign row totals rose by the new allow rows (the counts each pack asks on are unchanged); `docs/packs/outward-actions.md` says where the CLI words count.

### Not covered
- New known false alarms, pinned by rows: a line of a multi-line message (also a heredoc body inside `-m "$(cat <<'EOF' ...)"`) that starts with a Stripe or PayPal CLI write, alone or after `then`, `do` or `else` in any case, asks (refused under `strict`), because a line start reads as a command start. A commit message given to `git commit -F -` by a heredoc stays a known false alarm, and so does a message that holds ` -- ` or `-exec` right before the CLI words.
- Gaps: a newline followed by `if`, `while` or `until` and the CLI; a command split by a `\` line continuation inside the CLI's words; `nix run`; a CLI installed under another name (`npx edgar-cli`).

## 0.46.0 (2026-12-05)

The `outward-actions` and `strict` packs now see a payment or a signature request sent straight to the provider's API. Until now they named only the Stripe CLI's payment commands; a `curl` call or a `python -c` one-liner to the same API passed. Every earlier case row decides as in 0.45.0, except that two Stripe CLI rows are now caught by the new payment rule instead of `out-spend-money`; 51 rows were added. Not published to npm or PyPI.

### Added
- **`out-payment-api`** (`outward-actions`, ask) and **`deny-payment-api`** (`strict`, deny). The Stripe CLI's create, capture, confirm and pay commands on charges, payouts, refunds, transfers, payment intents, subscriptions, invoices, payment links and checkout sessions, and `stripe post` on those paths; the PayPal CLI's payments, payouts or orders with `create` or `capture` (each CLI only where a command starts, so a commit message that names one is not asked about; the Stripe CLI's global flags may come first); and a write to Stripe's or PayPal's payment endpoints (live and sandbox) by `curl`, `wget`, HTTPie, `xh`, or an interpreter one-liner or heredoc (`python -c`, `python3 - <<EOF`, `node -e`, `deno eval`, `bun -e`, `ruby -e`, `perl -e`, `php -r`) that names the host and makes a write call. On Stripe the payment paths are charges, payment intents, transfers, payouts, refunds, checkout sessions, payment links, an invoice's pay and subscriptions; other Stripe paths (topups, subscription schedules, outbound payments) are not covered. A read is not asked about: no data, `curl -G`, `http GET`, `requests.get`. Strict refuses the payment, because a payment cannot be called back; with `--unattended` the ask in `outward-actions` is a refusal too.
- **`out-send-for-signature`** (`outward-actions`, ask) and **`ask-send-for-signature`** (`strict`, ask). A write that sends a DocuSign envelope, a Dropbox Sign signature request or an Adobe Acrobat Sign agreement (its regional and echosign hosts), by the same clients and one-liners, and `edgar`, `efile` or `e-file` with `submit` or `transmit` where a command starts. Strict asks rather than refuses: a signature request can be voided before anyone signs.
- A principle, `ask-before-signing-or-filing`, checked by `out-send-for-signature`; `ask-before-spending-money` is now checked by `out-spend-money` and `out-payment-api`.
- **`scripts/pack-rules/`**: `clients.mjs` builds a client rule (curl, wget, HTTPie, xh, each with its own write signals, the host anywhere in the same command) and an interpreter rule (inline code read up to 3000 characters, stopping at the next interpreter line or at a following `git`, `gh` or `glab` command); `rebuild.mjs` writes the four rules' `command:` into the two packs, and `--print` prints them. The rules are generated, never edited by hand.
- Rows: `cases/outward-actions.cases.yaml` gains 48 (two sections, with read twins, five known false alarms, five gap rows and two pack-off rows); `cases/strict.cases.yaml` is new, with 20. `openmorals eval`: 1,560 rows, 969/969 caught, 0/591 false alarms, every row matched. On 20 KB inputs built to be slow, the slowest of the new rules takes about 130 ms; a typical row about 0.3 ms.

### Changed
- `out-spend-money` no longer names the Stripe CLI (it moved to `out-payment-api`, so each rule's rows are its own); its reason now reads "This starts paid cloud resources that bill until someone stops them."
- `docs/packs/*.md`: the benign row totals rose by the new allow rows (the counts each pack asks on are unchanged). `docs/packs/outward-actions.md` lists the two rules, what they do not see and their known false alarms.

### Not covered
- A payment or signature request sent by a script file, by `curl -g` (read as `-G`, which turns the data into a query), by an SDK call that names no host (`stripe.Charge.create(...)`), to a host read at run time, by code piped into the interpreter (`echo ... | python3 -`), or through an interpreter or wrapper not listed (`tsx`, `ipython`, `pipenv run`). Rows pin these.
- Other payment and e-signature providers. Orders to a broker or an exchange are not covered.
- Known false alarms, each pinned by a row: a one-liner that reads from a payment API and writes to another host; `curl -D` (save headers) on a read, which reads as `-d`; data sent with an explicit `-X GET`; a `curl` command quoted inside a message; a DocuSign recipient view, which makes a signing link and sends nothing.

## 0.45.0 (2026-11-28)

Adds one of the bundled packs to your file. It can only tighten. Until now a pack reached an existing `openmorals.yaml` only by copying its entries by hand. Every earlier case row decides as in 0.44.1, and 20 rows were added for the new command. Not published to npm or PyPI.

### Added
- **`openmorals packs add NAME [--dry-run]`** (Preview). Merges one of the 12 bundled packs into the project `openmorals.yaml` nearest the current folder, the file the hook reads there. Nothing is fetched: any other name, a path or a web address is a usage error (exit 64) that lists the packs. With no project file it refuses and points at `openmorals init --pack NAME`; it creates no file. It refuses your user-level file and never changes it, and refuses a file that is a link, cannot be read or does not load, leaving it as it was.
- **Only the stricter way.** Only the settings the pack's own file sets are merged. A decision takes the higher of allow, ask and deny; a check that is on stays on; a limit takes the lower number, 0 being no limit; a list of exemptions keeps only the entries the pack also has; a list of protected things gains the pack's; the pack's rules and principles are added, and a guard a principle names is listed so the principle loads; the pack's disclaimer is added, or put after yours. A rule or principle id in both with other content refuses; with the same content it is left alone. A setting only the user-level file may set refuses, and so does any setting the merge table does not cover: it is never copied.
- **Checked before it writes.** The new text is read back. Nothing is written unless it loads as a project file, says exactly what was planned and nothing else, and is not looser than the file was in any setting `packs.loosenings` compares; otherwise the keys are named and the exit code is 1.
- **The file.** It prints each change, then writes at once, as `init` does: a backup first (`<file>.openmorals-backup-<time>`, the bytes it read, never over an existing one), then a temporary file with the old file's mode, and its owner and group where the user running it may set them, flushed to disk and put in place by a rename, so a stopped run leaves the old file or the new one. Just before the rename the file is checked again (same file, size, time and bytes); a change refuses, and the backup and temporary file it made are removed. A temporary file it did not make is never removed. A file that is not UTF-8 text is refused. `--dry-run` prints the changes and writes nothing. Adding a pack twice leaves the file byte for byte the same, writes no backup and says so. Every comment is kept: a removed list entry's comment stays on its own line, an emptied block list's comments stay under its `[]`, and a comment after a value rewritten as a block moves to its key's line; where a comment would be lost, it refuses and writes nothing (naming the line when the comment check is what refuses). Key order, the style of a changed flow list and every line it does not change stay as they were, and CRLF line ends are kept. The added rules, principles and disclaimer are written plainly, without the pack's own comments and line breaks.
- **An agent is asked first.** The self-protect guard asks before an agent runs `openmorals packs add`, also with `--dry-run`, with the subcommand after `--` and after an option's value (`openmorals --file x packs add strict`), through every form it already recognises (a package runner, `npm exec`, `pnpm dlx`, `python -m`, the built `cli.js`, behind `env` or `sudo`, inside `openmorals run --`). `openmorals packs`, `packs NAME` and `packs show` are not asked about. 20 case rows in `cases/self-protect.cases.yaml` (16 ask, 4 allow): eval is now 1,492 rows, caught 928/928, false alarms 0/564.
- Tests: `test/packs-add.test.ts` (74 tests). The schema is read from the validator itself (it is asked for the allowed keys at every path: 95 settings), and every one must have a merge kind in the table, which must name nothing else. For each of the 12 packs over the default file, a strict and a loose hand-written file: the result loads, is not looser than before, is at least as strict as the pack where the pack sets something, and a second add changes nothing; every ordered pair of packs (132) over the same three files: each step loads and is not looser, apart from the four pairs pinned below. In each pair the first pack's principles and disclaimer must still be there. Each limit of the schema must have exactly the fields the merge takes. Each refusal is shown firing with nothing left behind: text that does not say what was planned (a planted editor), an edit at an anchor that an alias follows, an alias on the path, a comment that would be lost, the file changed before the rename, an existing backup, a temporary file it did not make, a file that is not UTF-8, a linked file, a project folder that is a link to the user-level folder. Also the clash, the unknown setting, an invalid file left byte for byte with no backup, the missing file, the name checks, comments, mixed line ends and CRLF, the group kept, and the exit codes through the CLI.

### Changed
- `openmorals packs` and `packs show` refuse `--dry-run` (exit 64). The packs list ends with a pointer to `packs add`.
- The sandbox section's unknown-key error names the allowed keys, as the rest of the file's errors do.
- The self-protect guard finds the subcommand of an `openmorals` command as the CLI does, skipping the value of an option that takes one (`openmorals --file x init` is asked about as `init`). The CLI and the guard read one list of those options.
- `docs/packs/*.md`: the benign row totals rose by the 4 new allow rows (the counts each pack asks on are unchanged), and each page says how to add the pack to an existing file. `information-security.md` cited the wrong row for `git config core.hooksPath`; it now cites row 198.

### Not covered
- No digest and no later check that a pack's text changed since it was added.
- Packs from anywhere else: a local file, a folder or an address.
- `privacy` shares principle ids with `health-data` (two) and with `information-security` (one), with other text, so `privacy` cannot be added over either of them, nor either over `privacy`.
- The user-level file is not read: the result is compared with the file as it was, and the user-level file stays the floor over both.
- Layout that changes, apart from the changed values: a changed flow list is written without its old spacing and quotes; a block list emptied becomes `[]`; a flow mapping that gains a key, a flow or empty list that gains entries, and a setting with no value that gains one are rewritten as blocks; a disclaimer that gains the pack's becomes one `|-` block, losing its old style and line breaks (not its text); a file with both CRLF and LF line ends comes back with CRLF on every line. Comments are not lost: where one would be, it refuses.
- A write by another program in the instant between the last check and the rename is replaced. The folder is not flushed after the rename, so a power cut just after it may leave the old file. A file owned by another user comes back owned by whoever ran the command, unless that is root.
- Windows has not been run.

## 0.44.1 (2026-11-28)

Docs only: where a program can call the check before a tool runs. Nothing in the engine, the hooks, the CLI, `guardCall` or the Python package changed: every case row decides as in 0.44.0. Not published to npm or PyPI.

### Added
- **[docs/embedding.md](docs/embedding.md).** What this is and what it is not comes first: a check your program chooses to call and to obey, with no scan of tool results, and not the Claude Code hook. Then three entries, each with where the check goes before the tool runs, what to do with allow, ask and deny, and the date it was checked: a loop you wrote yourself (TypeScript, `guardCall`); the Claude Agent SDK, which per its documentation loads the hook `openmorals init` writes when its project settings are loaded; and Google ADK's `before_tool_callback` (Python, `openmorals.guard()`).
- The ADK example sets `UNATTENDED = True`, so an ask is refused; a program sets it to `False` only when a person is at its own terminal to answer, never under a web or API server. The SDK entry says what the hooks documentation says about a hook that cannot start or times out, that the SDK runs its own bundled Claude Code which `openmorals doctor` does not see, and that `doctor` also counts hooks in settings this example does not load.
- Tests: `test/embedding-page.test.ts` (11 tests). Each code block on the page, fenced with backticks or tildes or indented, is byte-equal to a file under `test/fixtures/embedding/`, and each fixture is used once; the TypeScript ones are type-checked against the package's built types (with `exactOptionalPropertyTypes`), with a labelled stand-in for the SDK's types; the loop is run in a temporary config folder (`ls` runs, `rm -rf ~` does not, an ask runs only after a yes); each entry has a date and the line "not run live by us". `python/tests/test_embedding_page.py` (3 tests) parses the Python example and runs its callback with stand-ins for ADK and for the binary: as written an ask is refused without a prompt, and with `UNATTENDED = False` an ask runs only after a yes. No framework is installed; no connection is opened and no model is called. The fixtures are left out of the build (`tsconfig.json`) and do not ship.

### Not covered
- None of the three entries has been run by us in a live agent; the two framework entries are read from their documentation only.
- A framework may skip its callback or swallow an error from it, and the tool then runs.
- A program that does not call the check, or ignores the answer, is not checked; tool results are not scanned on this path; the hook's deferred asks, reviewer, budgets and result scan do not apply to `guardCall`; it is Preview and its shape can change.

## 0.44.0 (2026-11-28)

One command in place of four steps: check the hook, start a run, give the agent the run id, read the run card. The shell parser now reads the command after `openmorals run --`, and an agent that runs `openmorals run` with limits is asked first; every earlier case row decides as in 0.43.1, and 27 rows were added for `run`. Not published to npm or PyPI.

### Added
- **`openmorals run [--agent NAME] [--tokens N] [--tool-calls N|SOFT:HARD] [--id ID] -- <command> [args...]`** (Preview). Starts your agent with a run id, after checking its hook is installed, and prints what the run did. The host is `--agent`, or the base name of the command (`claude`, `codex`, `gemini`, `opencode`, `openclaw`); a name that only contains one of them is not matched, and an unknown command is a usage error (exit 64) that points a program that is not an agent host at `openmorals guard --json`.
- **It starts nothing unless the hook check passes.** It runs the same check as `openmorals doctor`, in the current folder, and refuses (exit 125, nothing started, nothing written) when that host has any problem, for Claude Code when the self-test could not run, or when the check itself fails. What is checked differs by host. For Claude Code: the hook is installed and starts (doctor's self-test runs it). For Codex and Gemini CLI: a hook entry was found in the project's settings, and `openmorals` is on PATH; for opencode and OpenClaw: the plugin file is there and names `openmorals`. For those four it is a check of the file's text: the hook is not started, and whether the host loads it is not checked. The start line says what was checked for that host, and doctor's warnings and next step for it are printed before it. For the four, only the project's files are read, and the refusal says so. It does not check that the command loads the hook, and the start line says so.
- **`--agent` and another host.** `--agent X` with a command whose base name is a different host is refused (exit 64), naming both. With `--agent` and a program that is not a host, that program is started; the check is of the named host's hook, and the start line says the program is the one you named.
- **The command after `--` is judged when an agent runs `openmorals run`.** The shell parser goes on with the words after the first `--`, so every guard sees the command `run` would start, as if the agent had typed it: through `openmorals` by any path, package runners, `node .../openmorals/dist/src/cli.js`, `python -m openmorals`, the wrappers the parser already reads through, and a `run` inside a `run`. No `--`, nothing after it, or a program named like a shell keyword is asked about. A `run` started from a source checkout that only its package.json shows is asked about by the self-protect guard.
- **Files and the network are not limited.** The line at start says: this does not limit what the agent can reach on disk or on the network; the hook judges the tool calls the host sends to it.
- **The command.** Started from its words, never through a shell, in the current folder, with your terminal's standard input, output and error. It gets `OPENMORALS_RUN`; every other variable is passed on unchanged. Every word after `--` is the command's, also words that look like `run`'s own options. No `--`, or nothing after it: exit 64.
- **The run id.** A new id by default, made as `budget start` makes one, never one that a stop names or that has a run folder, so a new run never starts stopped. `--id` is checked as `budget start` checks it (exit 64 otherwise); an id that already has a run is joined. Inside a run (`OPENMORALS_RUN` set), the run is joined, so a nested agent counts against the same budget; another `--id` or new limits are refused (exit 64). A stopped run, `stop --all` or a stop file that cannot be read refuses (exit 125). Joining a run that was never started here is not refused, as the hook counts such an id as a new run with no limits; the start line says so.
- **Limits.** `--tokens` and `--tool-calls` set the run's limits as `budget start` does, once per run. They are counted on Claude Code only: with another host they are refused with "limits are counted on Claude Code only". Your user file's per-session limits still apply beside them, so a larger number on the command line loosens nothing. An agent that runs `openmorals run` with limits is asked first, as for `budget start`.
- **Exit code and signals.** The command's exit code, or 128 + N when signal N ended it, as a shell reports it. 64 usage error, 125 refused, 126 or 127 when the command could not be started, 70 when openmorals itself fails. A command that exits with one of these numbers itself cannot be told apart by the code: the start line on standard error says whether the command was started. While it runs, SIGTERM and SIGHUP are passed on to it; Ctrl-C and Ctrl-\ reach it from the terminal and are passed on only when there is no terminal. The run card is printed when it ends either way.
- **The run card**, the same as `openmorals audit --run ID`, on standard error when the command ends, or one line saying that no hook call was recorded under the run. Nothing of `run` goes to standard output.
- Tests: `test/run-command.test.ts` (36 tests; the command is started through an injected function that records each call, or, for the built command, `node` named as a host with `--agent`; no host, no network, no model API). The file that starts the command, `src/run/spawn.ts`, is pinned in `test/no-network.test.ts`.
- Docs: [docs/run-command.md](docs/run-command.md), API.md, README, ADR 0021 (the run wrapper is built), ADR 0016 (a run wrapper and a standard-input check fall under its point 4). The Stable list is unchanged (8 names); `openmorals run` is Preview, like `openmorals guard`.

### Not covered
- Files and the network are not limited.
- Sessions the agent starts in folders with no hook, and a host started with settings that leave the hook out.
- Budgets on the four hosts other than Claude Code.
- Agents in a vendor's cloud.
- For the four hosts other than Claude Code, doctor reads only the project's files, so a hook installed only in the host's user-level settings is not seen and `run` refuses.
- For those four, the hook is checked by the text of its file only; a Codex project that is not trusted passes the check while Codex does not load its hooks.
- With `--agent`, any program starts under the named host's check.
- `openmorals sandbox run`: the command after its `--` is not judged by the hook.
- If `run` is killed with SIGKILL, the command keeps running and no run card is printed. Ctrl-C with a real terminal has not been run in a test; with standard input redirected in a terminal, the host may get Ctrl-C twice.
- Windows has not been run; a `.cmd` launcher cannot be started without a shell, so it ends with 127. It has not been run with a real host.

## 0.43.1 (2026-11-28)

The session-aware check of 0.43.0 from another language: a command on standard input and a Python call over it. Nothing in the engine, the hooks or `guardCall` changed: every case row decides as in 0.43.0. Not published to npm or PyPI.

### Added
- **`openmorals guard --json [--unattended]`** (Preview). For programs that are not one of the five hosts. This is advice to your program. Your program decides whether to call it and whether to obey. If no person can answer an ask, pass `--unattended` so an ask becomes a deny. Never treat ask as allow. It reads one request on standard input in `guardCall`'s shape (`{ session, cwd?, tool, input?, actions? }`), calls `guardCall`, prints one JSON line (`decision`, `rule`, `reason`) and exits 0, 1 or 2 for allow, ask and deny, as `openmorals check` does. It adds no rule and no logic of its own. Standard input only, at most 16 MiB; no file argument, no listener, no long-lived mode, no network.
- **Input it cannot read asks, and never exits 0.** Unreadable stdin, more than 16 MiB, bytes that are not UTF-8, empty or blank input, text that is not JSON, two JSON documents and a value that is not an object all ask (deny when unattended) with `guardCall`'s rule `embed.bad-request`, and print no stack trace. Without `--json`, with a file argument or an unknown option: usage error, exit 64, nothing on standard output. An internal error exits 70 with nothing on standard output. `--help` exits 0 and prints no verdict line, which is not an allow: read the line, and treat any code other than 0, 1 and 2 as ask (deny when unattended).
- **It is not a hook.** `openmorals init --hook-command` refuses a command that runs `openmorals guard` (exit 64, nothing written), for every host, also with options before the command word (`openmorals --unattended guard --json`); a hook command whose path holds the word `guard` is not refused; `openmorals doctor` does not count one as an OpenMorals hook.
- **Python `openmorals.guard(tool, input=None, *, session, cwd=None, actions=None, unattended=False, timeout=60.0)`** (Preview) runs the command through the same verified binary as `check()` and returns the same `Decision`. An argument list, never a shell; the request goes on standard input, never on the command line, so the input does not show in the list of running processes. No binary, a timeout, a binary that cannot start, output that is not a verdict, an exit code that disagrees with the printed verdict, and a request that cannot be written as JSON all return `ask` with rule `python.binary-unavailable` without raising, or `deny` with `unattended=True` or `OPENMORALS_UNATTENDED`. When the printed verdict and the exit code disagree and either says deny, the answer is `deny`. `check()` and `guard()` now share one reader of the binary's answer.
- **The cost.** Each call starts one process. The docs' figure for starting the CLI and judging one command (about 74 to 88 ms, median of 7, one Mac, 24 Nov 2026) is for `check` run by Node. The start time of the single binary that the Python call runs was not measured there, and `guard` was not measured.
- Tests: `test/guard-stdin.test.ts` (each kind of input that must ask, usage errors, 13 rows that give the same decision, rule, reason and exit code through `guardCall` in process and through the command, two runs with one session sharing memory, `init` and `doctor`); `python/tests/test_wrapper.py` (each failure branch of `guard()` with stand-in binaries, an exit-code mismatch for `check()` too, the request on stdin and not in the arguments, and `guard()` against the command row by row through the built Node CLI and, where it is built, the binary).
- API.md, README, the Python README and ADR 0021: the command and the Python call are built and Preview; the run wrapper stays planned. ADR 0001 and the features list no longer plan the check as an MCP server: a check the agent chooses to call is advice it can skip (ADR 0004). The Stable list is unchanged (8 names); `openmorals guard` is the one command name outside the Stable promise of command names.

### Changed
- **Python `check()` fails closed the same way as `guard()`.** When it cannot get an answer from the binary, it now returns `deny` with `unattended=True` or `OPENMORALS_UNATTENDED`, where it returned `ask`. The docs already told a program with no person to answer to pass `unattended=True` so an ask becomes a deny, and the hook fallback already denied the same failure; `check()` was the one place that still gave an ask. When the printed verdict and the exit code disagree and either says deny, it now returns `deny`. The rule `python.binary-unavailable` and the reason are unchanged.

### Not covered
- Deferred asks, the reviewer, the token budget and the run budget: they are on the Claude Code hook only.
- Tool results are not scanned.
- A tool openmorals does not know, called with `actions`, is judged by those actions and what its input shows; a command under a key other than `command` or `cmd` is not read.
- A declined ask still marks the session, and every call, denied too, counts for the loop check and the budget.
- Sub-agents: no agent id, so the per-agent, spawn and fan-out counts do not apply.
- The command shares the session store with the hooks: a program that reuses a host's session id shares that session.
- The environment can point the config folder elsewhere.
- No long-lived mode: every call starts a process.
- The Python package is not on PyPI and no wheel has been built.
- Windows has not been run. Neither the command nor the Python call has been run in a live program.

## 0.43.0 (2026-11-28)

A session-aware check for programs that are not one of the five hosts. Nothing in the engine or the hooks changed: every case row decides as in 0.42.0. Not published to npm or PyPI.

### Added
- **`guardCall(request, options?)`** (Preview). For programs that are not one of the five hosts: one call that applies your user file, the built-in guards and the session's history. This is advice to your program. Your program decides whether to call it and whether to obey. If no person can answer an ask, pass `unattended` so an ask becomes a deny. Never treat ask as allow. It is the shared check the Codex, Gemini CLI, opencode and OpenClaw hooks use, without their lists of host tool names: your user file, the project file over it, the built-in guards, the session's taint and loop history, the tool-call budget, the person's `openmorals stop` (rule `budget.stopped`) and one chained audit line; a session state or audit line it cannot write turns an allow into an ask. The request is `{ session, cwd?, tool, input?, actions? }`; the options are `{ unattended?, env?, now? }`; the answer is a `Verdict`. Field shapes: [API.md](API.md#guardcall-preview-0430).
- **No guards, no policy.** A request carrying `guards`, `bylaws` or any unknown key asks (rule `embed.bad-request`), and so does a missing or empty `session`, or a session id the session store would change (other than 1 to 128 letters, digits, `-` and `_`), so two ids never share one memory unseen. It never throws: wrong types, null, a cycle, a getter, a huge input and an internal failure all ask. It calls no model and opens no connection.
- **Declared actions add checks, never remove one.** `actions` says what a call does, judged in addition to what `tool` and `input` show.
- **A tool it does not know asks.** A tool name `guardCall` does not read itself (exact names: `bash` or `Bash ` is not `Bash`), called with no `actions` key, gets the user file's unknown-tools setting: ask by default, deny when the file says deny (rule `embed.unknown-tool`), every call, with no remembering. With `actions`, even an empty list, the declared actions and the input are judged. For such a tool a string or string list under `command` or `cmd` is judged as a shell command either way.
- **`options.env` replaces the process environment** for the call; only `OPENMORALS_UNATTENDED` of the process still counts, so an unattended process stays unattended.
- **A test that the two paths agree.** `test/embed-differential.test.ts` sends 1,367 shipped guard rows and 11 shipped session rows (35 steps) through the Claude Code hook and through `guardCall`, each in a fresh temporary config folder, project and session, and requires the same decision and rule (`adapter.unknown-tool` and `embed.unknown-tool` count as one). Left out by name: rows that run under cmd.exe, rows mapped by the Codex or Gemini CLI adapter, and 14 session rows (7 with a host event other than a tool call, 4 with a sub-agent id, 3 that start sub-agents). 67 rows differ and are pinned one by one with both answers; in each `guardCall` is stricter, asking (one row: denying, under a user file that says deny) about a tool name the hook knows as a Claude Code tool or an MCP tool. The test fails if the set of differing rows changes or nothing is compared.
- `test/embed.test.ts`: the user file is a floor a project file cannot lower; `guards: []` asks; two calls in one session share memory; an audit log or a session state that cannot be written turns allow into ask; unattended turns ask into deny; 22 inputs that must ask without throwing; a shell tool under another name is judged on its command; an unknown tool with no actions asks, and the user's deny denies; a stopped session or run denies; session ids the store would change ask; an unattended process stays unattended under `options.env`.
- [ADR 0021](docs/adr/0021-an-embedded-check-and-a-run-wrapper-local-no-listener.md): an embedded check and a run wrapper are local, open no listener, and the calling program decides; advice, not enforcement; a caller's own guard cannot approve; no model approves anything. It also covers the two planned forms (the standard-input command with a Python call, and the run wrapper), which are not built.
- API.md: `guardCall`, `GuardCallRequest`, `GuardCallOptions` and `GuardCallAction` are Preview; the Stable list is unchanged (8). `test/api-tiers.test.ts` pins the Preview list too, and `test/api-shapes.test.ts` holds the Preview shapes.

### Not covered
- Deferred asks, the reviewer, the token budget and the run budget: they are on the Claude Code hook only.
- Tool results are not scanned.
- A tool openmorals does not know, called with `actions`, is judged by those actions and what its input shows; a command under a key other than `command` or `cmd` is not read.
- A declined ask still marks the session: there is no post-tool event, so a call's private-data mark is made at once (the Claude Code hook waits for the post-tool event). Every call, denied too, counts for the loop check and the budget. The session rows with post-tool or other host events are left out of the comparison for this reason.
- Sub-agents: no agent id, so the per-agent, spawn and fan-out counts do not apply.
- `guardCall` shares the session store with the hooks: a program that reuses a host's session id shares that session.
- The program can point the config folder elsewhere through the environment, as any code in the same process can.
- It has not been run in a live program.

## 0.42.0 (2026-11-27)

The npm package is ready to publish, and is not published. Nothing in the engine changed: every case row decides as in 0.41.3.

### Added
- **A stability tier for every export.** [API.md](API.md#stability-0420) puts each of the 468 exports of the entry point in one tier. Stable (8): `decide`, `resolveBylaws` and the types `Action`, `Bylaws`, `BylawsLoad`, `Decision`, `SessionState`, `Verdict`; also the command names and exit codes, the hook's answer to each host and the `openmorals.yaml` schema version 1. Preview: none yet. Internal: the other 460, which may change in any release. No export was removed. API.md says which fields of the Stable types are promised: the five `Action` kinds with their required fields (the optional text fields the adapters fill in are Internal), every field of `Verdict`, `SessionState` and both `BylawsLoad` shapes, and `Bylaws` only as a value passed from `resolveBylaws` to `decide`, its fields Internal. `test/api-tiers.test.ts` reads the export list from the built entry point and fails on an export with no tier, a listed name that is not exported, or a change to the Stable list. `test/api-shapes.test.ts` reads the promised shapes from the built type files and fails when a promised field is removed, renamed, retyped or made optional, or when `Action` or `SessionState` gains a required field. [ADR 0020](docs/adr/0020-what-is-stable-before-1-0.md) says why Stable is this small.
- **A test of what npm would pack.** `test/pack-list.test.ts` reads npm's own dry-run file list, with scripts off, offline and with an empty npm config, so it needs no network and no account. It fails if the tarball would lack the bin, an export target, a `.d.ts`, a pack, a case file, a skill, the README, LICENSE, NOTICE, CHANGELOG or API.md, or would hold compiled tests, TypeScript sources, source maps, dotfiles, key files, a built file with no source, or a file under `packs/`, `cases/` or `skills/` that git does not track (the list for those folders and for `src/` comes from `git ls-files`, offline). The tarball holds 410 files, about 0.94 MB packed, 3.3 MB unpacked.
- **`package.json`:** `repository`, `homepage` and `bugs`; a `prepack` script (`npm run clean && npm run build`), so `npm pack` and `npm publish` of the folder empty `dist/` and build again when npm runs scripts (not with `--ignore-scripts` or `ignore-scripts=true`; the release list checks this); the `skills/` folder now ships, as `init` already told users of other hosts to copy it from the package.
- **A by-hand release list** in [docs/distribution.md](docs/distribution.md#publishing-to-npm-by-hand): check the name is free and which email the account shows, check npm runs scripts, build, test, pack, install the tarball in a temp folder, run `--version`, `check`, `init` and `doctor`, dry run the publish, then publish that same tarball from the maintainer's own account. It says once what cannot be undone: a published version number can never be used again. A test holds the README install line to the package version.

### Changed
- **The install pages say plainly that nothing is published.** The README says the clone is the only route that works today; the npm line names an exact version and is under "once it is published"; there is no package-runner line. The Python README no longer opens with `pip install openmorals` and no longer says wheels exist. The Python wrapper's message on a platform with no binary no longer suggests a package runner.
- **The README's library example uses only Stable names** (`resolveBylaws` and a plain session object, not `parseBylaws` and `EMPTY_STATE`).
- **Old status lines corrected:** the binary's feature row no longer reads as built by a running workflow; NFR-01 says Windows and Linux have not been run since 0.7.0; the merge-check example no longer pins a version that will never be on npm; ADR 0002 has an addendum on the npm route.

### Not covered
- CommonJS `require()`: the package is ES modules only.
- Windows and Linux: no version since 0.7.0 has been run there.
- No wheel and no binary exist yet; both need the release workflow, which is switched off.

## 0.41.3 (2026-11-27)

Two causes of needless asks, one a fix and one a behaviour change. Rules only: no model call, no network call.

### Fixed
- **On Codex and opencode V1 an asked call no longer marks the session.** Until now the traits of an asked call were recorded when it was asked, so a refused `cat .env` counted as private data read, and later harmless network calls asked under `taint.rule-of-two`. Claude Code was fixed in 0.36.2. Codex and opencode V1 cannot ask, so an ask is sent as a block and the call does not run: it now leaves no mark, and nothing waits for a post-tool event. The same holds for Gemini CLI with `OPENMORALS_GEMINI_ASK=deny`. What each host lets openmorals know:
  - opencode V2 (which asks through its permission hook) and OpenClaw (which asks with an approval request): an asked call still marks the session at once, as before. The only sign that the person declined would be a missing post-tool event, and a post-tool event that fails to reach openmorals for a call that ran looks the same. Waiting for it could lose the mark of a call that ran, which is worse than an ask too many. Neither host's post-tool events have been seen in a live run.
  - Gemini CLI in ask mode sends no call id, so its post-tool event cannot be tied to the asked call. An asked call marks at once, as before.
  - The hosts still pass the call id, so a post-tool event's outcome is tied to the call it belongs to.
- A call that was allowed still marks the session at once, before it runs. A denied call never marks it.
- **The OpenClaw plugin reads the call id the same way before and after a call.** `after_tool_call` read it only from the event, `before_tool_call` from the event or the hook context. It now reads both places on both sides. The plugin file is now format 4; run `openmorals init --agent openclaw` again to update it.

### Changed
- **`rm -f` of files named one by one is judged as `rm` of the same files.** Agents use `rm -f` for clean-up, and it asked (`destructive.recursive-delete`) where `rm` of the same file is steered to `openmorals trash` with no ask (`delete.trash`), or allowed when nothing is there. Without a terminal `rm` does not prompt, not even for a write-protected file, so `-f` deletes nothing `rm` would not; it only hides "no such file". This applies when the only options are `-f` or `--force` (with `--` allowed) and every operand is a plain name in the working folder: no wildcard, no `..`, no `~`, no variable, no absolute path, no operand starting with `-`. These still ask as forced deletes, exactly as before: `rm -rf`, `rm -r`, `rm -f` beside any other option (`-fv`, `-if`, `-r` after the names), wildcards, paths built at run time, absolute and home paths, paths with `..`, and `xargs rm -f`. This is a choice, not a bug fix: fewer asks by design. If you set `guards.destructive.decision` stricter than the delete guard, a named `rm -f` now gets the delete guard's answer. A name listed in `guards.destructive.allow_targets` no longer lets a named `rm -f` of it through: it gets what `rm` of that file gets, which is the refusal toward `openmorals trash` (`delete.trash`) for a file the trash can take. Before, `rm -f build.log` with `build.log` listed was allowed while `rm build.log` was refused toward the trash. `allow_targets` still covers `rm -rf` and the other forced forms.
- Case rows: `rm -f notes.txt` (nothing there) now allows; `rm -f src/a.js` (a file the trash can take) is refused toward `openmorals trash` (`delete.trash`); the document row `rm -f docs/guide.md` runs with the delete guard off and asks with `document.delete`, as `rm` does. New rows on both sides: 17 in all (two for a name in `allow_targets`, with `rm -f` and with `rm`), 1445 rows, every row matched.

### Not changed
- **A `git push` to a local path still counts as network output.** It was a suspected cause of needless asks. git rewrites a local path through `url.<base>.insteadOf` and `pushInsteadOf` like any URL (checked with git: both sent `git push ../x.git` to another repository), so a config line written in an earlier call can send such a push to a server. Telling a really local push apart would need every git config file the push reads. `test/network.test.ts` now holds that it counts.

### Not covered
- A declined ask on opencode V2, OpenClaw and Gemini CLI in ask mode still marks the session. It needs a signal from the host that the person declined.
- On Codex and opencode V1, if the host ever ran a call it was told to block, its post-tool event would not add the call's mark. Both document the block, so this is inferred not to happen.

## 0.41.2 (2026-11-27)

One fix: `init` refuses to install a hook it cannot find. Rules only: no model call, no network call.

### Fixed
- **`init` no longer writes a hook command that will not start.** Before it writes anything, for every host, it looks up the hook command's program the way a non-interactive shell does: on PATH, or by its full path (and, for `node <script>`, that the script exists). If the program is not found, `init` writes nothing (no rules file, no settings), leaves existing settings as they were, exits 1, and prints what to do: put openmorals on PATH and check with `openmorals doctor`, or pass the full-path `--hook-command` it prints for this install. Why it matters: `init` sets the Claude Code tool and prompt hooks to block when they fail (0.36.0), so on current Claude Code a hook that cannot start blocks every prompt and every tool call; on versions older than that setting, every call runs unchecked.
- **A package runner does not count.** PATH folders that `npx`, `npm exec`, `pnpm dlx`, `bunx` or `yarn dlx` add for one run (any `node_modules/.bin` folder) are not used for the lookup, because the agent will not have them later. A hook command that runs through a package runner is refused: the runner adds start-up time to every call and may need its cache or the network. When the project has its own `node_modules/.bin/openmorals`, the refusal names that full path. The full path printed is never one inside a runner's cache.
- **It reads the command the way a shell splits it.** A quoted part joined to the text beside it is one word, so `"/opt/my tools"/openmorals hook claude-code` is checked as one program.
- **A program found on PATH is named.** When `init` accepts a program it found on this terminal's PATH, it prints the full path it found and says that an agent started outside this terminal (from a desktop launcher or an editor) may not have the same PATH; if its hook does not start, run `init` again with `--hook-command` and the full path.
- **The refusal also offers `--no-hook`**, which writes the rules file and no hook, as before.

### Not covered
- A hook command whose words depend on the shell cannot be checked without running it: `&&`, `;`, a variable or backtick (also inside double quotes, such as `"$CLAUDE_PROJECT_DIR"/node_modules/.bin/openmorals`), `~`, an escape. `init` writes it and prints a warning that says what happens if it does not start (on Claude Code, every prompt and tool call is blocked). It is never refused.
- An agent started from a desktop launcher may see a different PATH from the terminal that ran `init`. The full-path form works for both. `openmorals doctor` checks the PATH it is run with, and, unlike `init`, still counts a package runner's folders.
- The library functions `initProject` and `installAgentHook` do not check that the hook command starts.
- Windows: not run there. On Windows the full-path command `init` prints double-quotes each path, so `init` can check it when it is given back; the printed value is shown alone, to be quoted as your shell needs.

### Unchanged
- Every decision and every hook output: every 0.41.1 case row decides the same decision, rule and reason. An `init` whose hook command is found writes the same files as before.

## 0.41.1 (2026-11-27)

A test for a promise that had none, and pages that say what a library check does not cover. No behaviour change. Rules only: no model call, no network call.

### Added
- **A test fails the build if any openmorals source file outside the optional reviewer makes a network call, or if a new file starts other programs** (`test/no-network.test.ts`). It reads every file under `src/` and the Python files the pip package ships. In `src/` it looks for `fetch(` and ways to reach `fetch` under another name (`globalThis.fetch`, `fetch.call`, `const f = fetch`), a load of `http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns`, `undici` or `ws` (by `import`, `require`, a dynamic `import()` or `process.getBuiltinModule`), `createRequire`, the browser network APIs, a load of `child_process`, and a module load it cannot read, such as one built from a template. In the Python files it looks for a network module, `__import__`, `importlib`, `subprocess` and `os.system`-style calls. Comments are not read, so a match there is not a failure; strings are read, so a module name in a string fails until the allow-list says why. Each allow-list entry is one file, one exact line and a reason: the reviewer's one `fetch`, an address check that imports `isIP` and opens no socket, a pattern the diff scanner uses to find network calls in code, and the seven files that start other programs (the two plugins, the doctor's self-test, `sandbox run`, `tests fail-first`, which runs git with its network protocols off, and the two Python files that start the openmorals program). It was shown to fail with `import 'node:https'` added to a real source file, and each form it looks for is planted in a test file and caught. ADR 0014 and ADR 0016 said this test was owed; they now name it.
- API.md: a section "What a library check is not". A library call is advice to the program that makes it: that program decides whether to call and whether to obey. `decide` uses the policy it is given and reads no file, so your user-level file applies only to a load from `resolveBylaws`; with an empty guards list and no rules it allows every command it can read, while a command it cannot read, or invalid bylaws, still asks; it keeps no session.

### Changed
- `openmorals check --help`, API.md and the Python README say that `--bylaws FILE` (Python `bylaws=`) judges against that file alone; your user-level file is not applied.
- The Python README opens with what `check()` judges: one shell command line, on its own, with no session. It no longer opens with the whole product sentence, which the hooks deliver and `check()` does not.
- README.md no longer says the binary and the Python package are "checked case by case on every platform in CI" as if it were running now. The CI job that does it last ran on 0.7.0 and is switched off for now.

### Not covered by the new test
- The code of the one dependency (`yaml`).
- What a program started from one of the seven pinned files does. `sandbox run` runs the command you give it, and `tests fail-first` runs your test command; a new program started inside a pinned file shows only in that file's diff, not as a test failure.
- A call built so that no source line names it (a property name put together from pieces, for example).

### Unchanged
- Every decision and every hook output: every 0.41.0 case row decides the same decision, rule and reason.

## 0.41.0 (2026-11-27)

A behaviour change you will see: openmorals now asks about a tool it does not know. Rules only: no model call, no network call.

### What you will see
- **On Claude Code, Codex CLI and Gemini CLI, a tool name openmorals does not know now asks before it runs.** A name that is not one of the host's documented built-in tools and not an MCP tool gets rule `adapter.unknown-tool`, with a reason that names the tool, says openmorals cannot tell what the call does, and says how to allow it. Approve a call of it once and that name is not asked about again in the session. Until 0.40.1 such a call was judged only by its arguments, so a new write or shell tool a host shipped passed with rule `none`.
- **Only the call you were asked about counts.** The name is remembered when the host's post-tool event matches a call of it that openmorals asked about: by the host's call id on Claude Code, and by the tool name on Gemini CLI, which sends no call id. A post-tool event with no asked call before it remembers nothing, and each asked call is used once. It is kept per session id, so a sub-agent whose calls carry the same session id shares it. A name longer than 128 characters asks every time.
- **When another ask wins, you are still told the tool is unknown.** If the same call also asks for another reason (a secrets path, say) and that reason is the one shown, it ends with a sentence naming the unknown tool and saying that approving the call means openmorals will not ask about that tool again in this session.
- **An agent that runs `openmorals hook` itself is asked about** (rule `self-protect.write`). The host runs the hook; an event an agent pipes into it could change what openmorals remembers about the session.
- **On Codex the call is blocked each time**, because Codex hooks cannot ask and a blocked call never runs. Nothing is remembered there, and the reason says the call is blocked each time until it is allowed. Gemini CLI with `OPENMORALS_GEMINI_ASK=deny` and any `--unattended` run do the same.
- **Claude Code's `Monitor` tool is judged by its command**, like `Bash`: Claude Code runs it under Bash's permission rules. It was judged only by its arguments. A WebSocket watch (`ws`, no `command`) is judged as before.
- **A tool call under a hook event the host does not document is now judged** like the pre-tool event, on the same three hosts. It was allowed as `hook.other-event`. Documented events openmorals does not judge (`SessionStart`, `PreCompact`, `PermissionRequest`, ...) are unchanged.
- **To allow a tool for good**, list it in your user-level `openmorals.yaml`:
  ```yaml
  guards:
    unknown-tools:
      allow: [my_tool]
  ```
  `decision: allow` switches the check off and `decision: deny` blocks every unknown name. A project file can only make it stricter: names it lists that your user-level file does not are dropped and named in the loosening note.

### Unchanged
- MCP tools (`mcp__...` on Claude Code and Codex, `mcp_<server>_<tool>` on Gemini CLI, the shape its hooks page gives): judged on their arguments and by name, as before. A Gemini CLI name in that shape is taken as MCP even when it is a sub-agent you defined.
- opencode and OpenClaw: there an MCP or plugin tool can have any name, so a new built-in tool cannot be told from one, and a tool they do not map is still judged only by its arguments. Both already blocked an event they do not know.
- Every other check still runs on an unknown tool's call, and a deny from it still wins. Every case row of 0.40.1 decides the same decision and rule. The ordinary-work rows were also judged with the Claude Code list applied to every row: 0 of 521 changed.

### Changed tests
- Two pinned rows that were named "unknown tool is allowed" used tools the hosts document (`write_todos` on Gemini CLI, `update_plan` on Codex). They keep `allow` and are renamed to say so; new rows with names the hosts do not document expect `ask`.

### Added
- `src/adapters/known-tools.ts`: each host's documented tools and hook events, with the pages and the day they were read (27 Nov 2026; Codex also from its published source). [docs/adapters.md](docs/adapters.md#tools-and-events-openmorals-does-not-know-0410) says where each list came from and what is not covered.
- `cases/unknown-tools.cases.yaml` (37 rows; rows may now name a `host`), a session row showing the ask once per session, 9 rows in `cases/self-protect.cases.yaml` (an agent running `openmorals hook` asks; text that only names it does not), and `test/unknown-tools.test.ts`.
- An addendum to [ADR 0005](docs/adr/0005-fail-closed-ask-on-error.md); API changes in [API.md](API.md#changes).

### Not claimed
- That any of this was run in a live Claude Code, Codex or Gemini CLI. Whether a host reads an answer to an event openmorals does not know is not known. How often the ask fires in a working hour is not measured yet.

## 0.40.1 (2026-11-27)

One fix on OpenClaw, and the documents brought up to the code. Rules only: no model call, no network call.

### Fixed
- **OpenClaw no longer drops a failed result scan or token count in silence.** `after_tool_call` and `llm_output` only observe, so when the plugin could not reach openmorals there (the command missing, a non-zero exit, a timeout, an answer that is not JSON, or an error inside openmorals), the call's result went unscanned and left no taint mark, and the turn's tokens went uncounted, with nothing to say so. The plugin now keeps each such miss in memory for that session and sends it with the session's next `before_tool_call`. That call asks: `inbound.error` for a result that was not scanned, which also marks the session as if it held hidden instructions, and `budget.unmeasured` for turns whose tokens were not counted. Unattended, it is blocked. The plugin removes a miss only when openmorals answers that it took it, which it does only after the session's mark is saved: if openmorals cannot answer, fails closed, or cannot save the session, the miss stays and the next call asks again. Two calls of one session in flight at once cannot drop a miss that arrives meanwhile. A result that was scanned but whose mark could not be saved now counts as a miss too, rather than as delivered. The plugin file is now format 3; run `openmorals init --agent openclaw` again to update it.

### Added
- [docs/what-reaches-the-model.md](docs/what-reaches-the-model.md): each way content reaches an agent's model, what a hook can see and change there on each host, what openmorals does with it today, the Claude Code events `init` does not install, and what the scans can honestly claim.
- In [docs/agent-messages.md](docs/agent-messages.md): why no field of a message is trusted, the classes of risk between agents with the part of openmorals that sees each, and four more known limits.

### Changed
- ROADMAP.md lists only what is not in a release: five "Next" items described work shipped between 0.32.0 and 0.37.0, and the open items from 0.38.0 to 0.40.0 are added.
- docs/product/features.md and requirements.md carry 0.32.0 to 0.40.1 (they stopped at 0.31.0). New requirement ids GRD-20 to GRD-25, HST-15 to HST-17, REC-11 to REC-17, EXT-21 to EXT-24, INB-08 and NFR-12.
- docs/architecture/as-built.md, integrations.md, deployment.md and prerequisites.md: Claude Code tokens are counted from its session log since 0.36.0 (two pages said they were not), the sub-agent counts and the run budget are built on Claude Code, one live run is recorded, and `openmorals doctor` is the check after `init`.
- README.md, docs/product/vision.md, docs/product/direction.md and ROADMAP.md say plainly what openmorals is and is not: a check outside the model that stops mistakes (an agent set on getting round a rule is stopped only with an OS sandbox on as well), not a judge of morals, and not covering agents that call no hook on your machine; five local hosts, one run live; the child-agent hook call not yet confirmed live; README's version paragraph no longer reads as the latest release; Publish moves up next to the live runs in ROADMAP.md, and a skill marketplace, a pack registry or a policy standard of its own is listed as not planned.
- docs/runs.md names a known limit: a session's file under the run is written without a lock, so two of its calls at the same moment can leave the smaller count there until its next call.

### Unchanged
- Every decision on every host except OpenClaw after a missed event: every 0.40.0 case row decides the same decision, rule and reason. The hook's output is the same for the same input, except on OpenClaw: an `after_tool_call` or `llm_output` that openmorals could not record now answers rule `hook.observe-error`, and a `before_tool_call` that took a miss carries `missedTaken`.

### Not claimed
- That the OpenClaw fix was run in a live OpenClaw, or that OpenClaw runs two `before_tool_call` hooks of one session at once (not checked; the plugin is safe either way). The miss is kept in the plugin's memory, so it is lost if the Gateway restarts before the next call, and the plugin keeps at most 64 misses for each of 256 sessions: past that, the oldest session's misses are dropped.

## 0.40.0 (2026-11-26)

What a run cost and whether anything checked it, which records touched a folder, and a recipe for an agent loop on an existing product. Rules only: no model call, no network call. Reports over records that already exist, and one recording fix.

### Added
- **The run card.** `openmorals audit --run <id>` (text and `--json`) adds the run's counts from its run folder, read only (tool calls, tokens, sub-agent runs, sessions, whether it has limits, whether it is stopped), the number of file writes, the test files written, the `git commit` commands seen, and the checks recorded (order checks, and test-run, `diff-class` and `tests fail-first` commands by a published list of patterns). When the run wrote files and holds no check it prints a "no check recorded" line: a line to read, never an exit code and never an ask. A run with no limits file and no session counts says "no counts for this run", never zero; a run folder that cannot be read says so, and a log read with `--file` with no `runs` folder beside it says "no counts for this log". Quoted text is not read as a check or a commit. See [docs/audit.md](docs/audit.md#the-run-card-0400).
- **`openmorals audit touched <GLOB> [--run ID] [--session ID] [--file FILE] [--json]`.** Lists the audit records that name a path under the glob or a folder holding it (a path a tool read or wrote, a word of a command, a search's folder or pattern), or wrote a test file under it, and the searches (a search tool, or `rg`, `grep -r`, `git grep`, `ag`, `ack` in a command) over a folder that holds or may hold it, grouped by run and session, with each item's log line and a fixed list of what the hook cannot see (reads by a script or interpreter, records from before the hook, work where no hook ran, handoff text, names built at run time, paths outside the working folder, other shell searches). Exit 1 when anything is listed; 0 when nothing is and the log's hash chain verifies; 2 when it cannot tell (no log, no readable record, a log that does not verify). A report: it never asks.
- [docs/brownfield.md](docs/brownfield.md): a recipe for a promise-keeping agent loop on an existing product with what is built: promises as a work-order template that only grows, judging tests and held-out scenarios behind asks and the sandbox, unattended runs with deletions held for you, one budget and one stop per pass, the merge verdict as the ship gate, the run card and `audit touched` afterwards, and what openmorals does not do there. Not run live: each snippet was checked by hand with the CLI.

### Changed
- **A content search records what it looked for.** The audit action of Claude Code `Grep`, Gemini CLI `grep_search` and `search_file_content`, and opencode `grep` ends with `[search "<pattern>"]`, or `[search "<pattern>" in the working folder]` when the call named no folder. Before, a search with no folder was recorded as the tool name alone. File-name searches (`Glob`, `glob`) already recorded their folder and pattern.

### Unchanged
- Every decision: every 0.39.0 case row decides the same decision, rule and reason, and the hook's output is byte-identical for the same input (only the search's audit text changed). The exit code of `audit --run` is unchanged; `diff-class --run` reads the same facts as before.

### Not claimed
- That a clean `audit touched` report means the folder was never read: a script or test runner that opens it itself is invisible to the hook. Use `sandbox.read.deny` or keep it off the machine.
- That "no check recorded" is complete: a check under another name (`make ci`, a script), or one run outside the run, is not seen, and a check that ran says nothing about whether it passed.

## 0.39.0 (2026-11-26)

Your stops in the audit log, and a read-out of your oversight from it. Rules only: no model call, no network call.

### Added
- **`openmorals stop` is recorded.** `stop <session>`, `stop --all`, `stop --run <id>`, `stop --clear [<session>]` and `stop --clear --run <id>` each write one chained record (session `stop`, rule `stop.set` or `stop.clear`, decision `allow`), saying what was stopped or cleared and whether it ran from a terminal. Before, a stop and its clear left no trace in the log, only the refused calls did. If the record cannot be written, the stop still takes effect and the command says so on stderr.
- **`openmorals audit oversight [--since TIME] [--until TIME] [--json] [--file FILE]`.** What your log shows of your oversight: agent calls, asks, asks whose call then ran, asks with no outcome line, approval rate per rule, asks per 100 calls, denies, calls refused as stopped, stops set and cleared, and whether the record verifies. It prints reasons to look (a rule approved 95% of the time or more over at least 20 asks, more than 1 ask per 100 calls over at least 100, asks with no outcome, a session still stopped, refusals as stopped with no stop recorded, a record that does not verify), never a pass. Read only; exit 0 when the record verifies, 1 otherwise.
- [ADR 0019](docs/adr/0019-approval-rates-suggest-never-change-a-rule.md): an approval rate only suggests. A rule approved 95% of the time or more is shown as a candidate for an allow and changes only when you change it; a high approval rate never makes a rule a refusal.
- [docs/oversight.md](docs/oversight.md): what the log can be evidence for, the public frameworks people ask about (EU AI Act Art. 12, 14 and 26, NIST AI RMF MANAGE 2.4, ISO/IEC 42001 Annex A, OWASP Top 10 for Agentic Applications) with what the log cannot show for each, and the known limits.

### Unchanged
- Every decision: every 0.38.0 case row decides the same decision, rule and reason. An agent that runs `openmorals stop` or `stop --clear` is still asked first.
- `audit --run` counts are the same: stop records carry no run id. `audit sample` no longer counts the `stop` session as a unit to draw.

### Measured
- `audit oversight` over 100,000 records: about 0.75 s, of which about 0.44 s is the chain check `audit verify` already does (Node 22, one Xeon core at 2.1 GHz, 26 Nov 2026).

### Not claimed
- That any law or standard is met. The log is evidence of what the hook saw, not compliance. A stop is per session or per run, refuses later calls and undoes nothing; who answered an ask is not recorded.

## 0.38.0 (2026-11-26)

A record of what agents hand to each other, and `openmorals doctor`, a read-only check that the guard is really live. Rules only: no model call, no network call. The handoff record is built from each host's documentation and not run live; doctor was measured on Claude Code.

### Added
- **The `handoff` field on the audit line.** A call that starts a sub-agent, sends a message to another agent or session, or carries a sub-agent's report back now records what kind of handoff it was, a fingerprint of the text the scan saw (HMAC-SHA256 under a random key kept per install, so repeats show within one install and fingerprints cannot be compared across machines) and its size after redaction, whether the sending session had read untrusted or hidden content, and labels for phrases that claim approval or authority ("the user has approved this", "no need to ask"). Never the text. [docs/agent-messages.md](docs/agent-messages.md).
- **`openmorals audit handoffs`** counts handoffs by kind and by host and tool, and lists those sent from a session that had read untrusted or hidden content, those carrying a claim, those over the size cap, and the same text sent more than once (`--session`, `--since`, `--log`, `--json`). It only reads the log. Exit 1 when a handoff from such a session, with a claim or over the cap is listed, else 0; repeats are listed but do not set exit 1.
- **Five more message tools are scanned.** Codex `send_input`, `send_message` and `followup_task`, and OpenClaw `sessions_create` and `conversations_send`, now have their text scanned before the call runs, like the other message tools since 0.14.0, so a finding there is recorded and marks the session. Case rows for each.
- **`openmorals doctor`: is the guard really live here?** Claude Code: full checks and a self-test. It checks that the hook is installed for every event, that one `PreToolUse` hook entry both covers every tool and blocks the call when it fails, that its command can be found and that it is this openmorals. It then runs its own openmorals hook (never a command from the project) on three made-up events (a harmless call, a risky one and a prompt), unattended and with no network call, and times each; a risky call that comes back allowed is a problem. Codex, Gemini CLI, opencode, OpenClaw: the hook or plugin is there, how the agent treats a failed hook, and (Codex, Gemini CLI) `openmorals` on PATH. It notes when Claude Code's own sandbox is off. Secrets in a hook command are masked when printed. `--json` for scripts, `--no-run` to skip the self-test. Exit 0 when nothing needs fixing, 1 when something does. Details: [docs/host-settings.md](docs/host-settings.md).
- **docs/host-settings.md**: how openmorals' answers meet an agent's own permission modes, allow rules, sandbox and undo, and what was seen in testing.

### Measured
- On Claude Code 2.1.332 with 0.36.2: an ask held under the `default`, `acceptEdits` and `auto` modes and over Claude Code's own allow rule for the same command; a missing hook command blocked every prompt with exit 127; the rule of two asked after a private read, and a declined ask left nothing behind.

### Not claimed
- A claim label is a phrase match: it changes no decision, adds no ask and does not mark the session. A message from one agent can never stand in for your approval.
- Text passed through files (notes, shared folders, mailbox files, message boards) is not a tool call and is not recorded. Whether each host fires its pre-tool hook for every listed tool, and inside a sub-agent, has not been checked live.
- That a passing `doctor` means the project is safe: it checks that the guard is installed and answering, not what the rules miss.
- Anything about Claude Code's `bypassPermissions` mode, which was not tested.

## 0.37.0 (2026-11-26)

One budget for a whole task of agents, on Claude Code. Rules only: no model call, no network call. Guide: [docs/runs.md](docs/runs.md).

### Added
- **`openmorals budget start`** sets a run's limits once (`--tool-calls`, `--tokens`, `--spawns`, `--sessions`, each `N` or `SOFT:HARD`; `--id`) and prints `export OPENMORALS_RUN=<id>`. Starting an id that exists is refused, so a run cannot be refilled. An agent that runs it is asked about first.
- **The run budget on Claude Code.** Every session with `OPENMORALS_RUN` in its environment writes its counts (tool calls, tokens from the session log, sub-agent runs) under `<config>/runs/<id>/`, and each call sums the run. A hard limit refuses every later call of every session of the run (`budget.run.<unit>.hard`); a soft limit asks once for the whole run (`budget.run.<unit>.soft`); `--sessions` counts each new, resumed or re-dispatched session, and refuses one past the limit at join without counting it (`budget.run.sessions.hard`). The first time a session sees the run at 90% of a hard limit, the agent gets one line beside an allowed call. A limits file or session file that cannot be read asks (`budget.run.unreadable`).
- **`openmorals stop --run <id>`** stops every session of a run in every process (`budget.stopped`, the turn ends); `stop --clear --run <id>` lifts it. Person-only, as for `stop`.
- **`openmorals budget status [ID] [--json]`**: each run's use against its limits, and whether it is stopped.

### Not changed
- Sessions without `OPENMORALS_RUN` decide as before, and the per-session budget still applies inside a run. Every 0.36.2 case row decides the same decision, rule and reason. Other hosts: not yet.

## 0.36.2 (2026-11-26)

Two fixes found by the first live run on Claude Code (Claude Code 2.1.332). Rules only: no model call, no network call.

### Fixed
- **Clearing a stop asks from any install path.** Self-protect now also counts a script as openmorals when the nearest `package.json` above it names `openmorals`, and `stop --clear` asks on any script, whatever it is called. The other person-only steps (`init`, `purge`, `approve`, `release`, `accept`, `stop`, `order approve`, `audit sample`) follow the same recognition.
- **A declined ask marked the session.** On Claude Code the taint of a call that asked was added before the call ran, so a `cat .env` the person said no to still counted as having read a secret, and later harmless network steps asked with `taint.rule-of-two`. The mark is now held until Claude Code's `PostToolUse` or `PostToolUseFailure` says the call ran (an interrupted call counts as run). A mark is held only once the session has had a post-tool event, so a setup without the post-tool hooks marks at once as before; held marks are kept apart from the session history, so later calls cannot push one out, and past 64 held at once a mark is added at once. An allowed call still marks the session at once, and the other hosts are unchanged.

## 0.36.1 (2026-11-25)

A fix in the outbound guard. Rules only: no model call, no network call.

### Fixed
- **A protected name no longer turns a refusal into an ask.** With `guards.outbound.credential: deny` and `lookalike_credential: ask`, a password typed into an unlisted look-alike of a name in `protect` asked, where the same password with no `protect` entry was refused: adding a name, which should only tighten, loosened the verdict. The same held for `code_relay: ask` and a remembered one-time code, also on a listed site whose page was opened from untrusted output. The sites check now still applies when it is the stricter of the two. With the default settings nothing changes. Found by the team package's property test against 0.36.0.

## 0.36.0 (2026-11-25)

Token control on Claude Code, and a hook that fails closed. Rules only: no model call, no network call.

### Added
- **Real token counts on Claude Code.** The budget guard reads the usage numbers from Claude Code's own session log, the main one and each sub-agent's, and holds them to `guards.budget.tokens`. Each reply counts once; cache reads are kept apart. Only the numbers are read, never the conversation ([ADR 0015](docs/adr/0015-claude-code-token-counts-from-its-session-log.md)). `guards.budget.transcript: false` in your user file turns it off; a project file cannot.
- **Per-agent counts.** Tool calls are counted per sub-agent, with its kind when Claude Code passes one; `guards.budget.agent_tool_calls` limits them (off by default).
- **Sub-agent runs and fan-out.** Every start of a sub-agent is counted. Sub-agents started together, with no other tool call between them, are one run, so a planned fan-out of parallel variants uses one run. `guards.budget.spawns` asks at 25 runs and every 25 after (no hard limit by default); `guards.budget.fanout` asks when one batch starts more than 10.
- **`openmorals stop <session>` and `openmorals stop --all`.** Every later tool call of that session, in the main conversation and every sub-agent, is refused and the agent's turn ends. Work already done is kept. Only you can lift it with `openmorals stop --clear`; an agent that runs that is asked about first.
- **`openmorals sessions`** lists recent sessions with tool calls, tokens, cache reads, sub-agent runs, the busiest sub-agents and whether each is stopped (`--json`).
- Rules `budget.agent_tool_calls.*`, `budget.spawns.*`, `budget.fanout`, `budget.stopped`; four session rows in `cases/multi-step.sessions.yaml`, four self-protect rows, and a test that the Python wrapper's version matches the package.

### Fixed
- **The Claude Code hook failed open.** If the hook crashed or timed out, Claude Code ran the tool call anyway. `openmorals init` now installs the `PreToolUse` and `UserPromptSubmit` hooks with `onFailure: "block"` (Claude Code 2.1.295 or later), and running it again adds the setting to a hook installed by an older version. The post-tool hooks only record and scan, so they keep the default.
- **Gemini CLI MCP tools and web search did not mark a session.** Gemini CLI names MCP tools `mcp_<server>_<tool>` and its search `google_web_search`; the taint judge knew only `mcp__` and `web_search`, so their output never counted as untrusted content there. A name starting `mcp_` now counts as an MCP tool on every host, and `google_web_search` as a web search. A local tool whose name starts `mcp_` is now treated as MCP too, which can only add asks.
- **The Python wrapper's version.** It was left at 0.31.0, so building its wheel against the current package failed; it now follows the package version.

### Changed
- On Claude Code a long session can now reach the token limit (soft 2,000,000, hard 5,000,000), which 0.35.0 never checked there. Every 0.35.0 case row decides the same decision, rule and reason.

### Not claimed
- A hook stops the next tool call, not a reply already being written, so a limit can be passed by the turns in flight, and by more for sub-agents running in the background. The session log's format is not documented; when it changes, the token count can stop (the tool-call budget still holds). There is no limit across processes, no depth limit of its own (use the host's), and no separate allowance for monitoring loops: a poll is a model turn and counts like one.

## 0.35.0 (2026-11-25)

The learn layer: a new `learn` guard for what an agent writes into the files that teach later sessions. A line written there keeps working after the session that wrote it ends, so a wrong note or a planted instruction reaches every session after it. Rules only: no model call, no network call.

### Added
- **The `learn` guard, on by default with decision `ask`.** It covers instructions files every session loads (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `MEMORY.md`, `.github/copilot-instructions.md`, the `.claude/rules/`, `.claude/output-styles/`, `.cursor/rules/`, `.windsurf/rules/`, `.github/instructions/`, `.github/prompts/` and `.clinerules/` folders and others, compared in lower case on a normalised path), notes in a `.claude` memory or agent-memory folder, and skills, sub-agents and commands. [docs/learn.md](docs/learn.md).
- **`learn.scan`: a skill is scanned whenever it is written.** What a write adds is run through the install scanner: every rule for a skill (a critical finding is refused); for instructions and memory files, the hidden-instruction rules and, asked about rather than refused, the rules for a line that sends secrets out or downloads and runs code.
- **`learn.budget`: a token budget for instructions files.** A write that grows one past `tokens` (10,000 by default, about four bytes each) is asked about. A write that does not grow the file is never held to it.
- **`learn.shell-write`:** a shell command that writes one of these files (a redirect, `tee`, the destination of `cp` or `rsync`, `curl -o`, `tar -C`, `sed -i`, `perl -i`, `awk -i inplace`, a path in `python -c` code, `git clone` into a skills folder and others, read from the folder an earlier `cd` moved to) is asked about, since what goes in cannot be seen. Copying one of these files elsewhere is not a write to it.
- **`learn.tainted-write`:** in a session that has read untrusted content (a web page or search, an MCP tool's output, a file from outside the project), a write into one of these files is asked about, because the next session starts clean and would load it. It counts across compactions and sub-agents, like the taint check.
- `guards.learn: { decision, tokens }` in the bylaws, absent by default (read as `ask`, 10,000). A project file can only make it stricter: it cannot switch it off, raise the budget or set `tokens: 0`.
- `cases/learn.cases.yaml` (49 rows) and five session rows in `cases/multi-step.sessions.yaml`.

### Changed
- A write into one of these files that 0.34.0 let through can now be asked about, and a skill with a critical scanner finding is refused. Every other 0.34.0 case row decides the same decision, rule and reason.

### Measured
- Case table: 32 of 32 caught, 0 of 17 false alarms; session rows: 20 of 20 steps caught across the shipped sessions, 0 of 35 false alarms. On this repository's 77 Markdown files, the rules used for instructions files flag 15 (5 hidden-instruction, all documents that quote attack phrases on purpose; 14 send-out or download-and-run, documents that quote such commands), which is why those ask rather than refuse.

### Not claimed
- A wrong note that looks harmless trips no scanner rule and goes through outside a session with untrusted content. It does not record where each line came from, keep a history of notes, or review a clean-up pass that rewrites memory. Shared databases and document stores an agent reads from are not treated as untrusted. How often it asks in real sessions is not measured.

## 0.34.0 (2026-11-25)

The score layer: `openmorals eval` now also checks decisions that depend on what came before in a session, and says when a score has gone stale because a pack, a skill or the model changed. Rules only: no model call, no network call.

### Added
- **Session rows (`cases/*.sessions.yaml`).** A session row sends several hook events in order to the Claude Code hook (without the optional reviewer and inbound judge, which call a model), in a temporary home and project that are removed afterwards, and checks the decision at each step that names one. A guard row judges one call against a state written by hand; a session row checks that the state is really kept and read between calls. Steps can be tool calls, their results and failures (`of:` answers an earlier step), the person's messages, compactions (`PreCompact`, `SessionStart` with `source: compact`), sub-agent events and calls made in a sub-agent (`agent:`), and calls in a second conversation (`session:`); a row can run unattended and carry its own bylaws, project bylaws and files. Scored apart from the total, as a `sessions` line; `--guard sessions` runs only these. [docs/eval.md](docs/eval.md#session-rows-sessionsyaml-0340).
- **15 shipped sessions, 40 checked steps:** a leak after a web fetch (and a fetch after a reachable leak), the fetch still counting after the compaction events, a sub-agent's fetch reaching the main agent and another sub-agent, a second conversation that does not inherit it, the fourth identical command, a file write resetting the count, the third identical failure (and interrupted calls not counting), an unattended run turning asks into denials, a project file unable to switch the loop check off while the person's own file can, the tool-call budget counting sub-agents' calls, and a scanned tool result that does not loosen the next call.
- **Rescoring: `eval --save FILE` and `eval --since FILE`.** `--save` keeps every row's outcome with a fingerprint: the openmorals version, a digest of the rows, of the bylaws, of each shipped pack and of each agent skill (`.claude/skills` here and in your home), and the model (`--model`, else `ANTHROPIC_MODEL`). `--since` scores again and lists what moved: the fingerprint parts that changed and every row decided differently, looser first, then stricter, then same decision by another rule, then new and gone rows, with the catch and false-alarm counts before and after. Anything that moved makes the exit code 1, so a gate cannot pass on a score taken before a pack, skill or model change. A saved score that cannot be read, or was taken with another `--guard`, is exit 2. When `--save` and `--since` name the same file and something moved, the score is not saved. Office rows are not in a saved score; they are checked on every run.
- A session step that gets a hook error rule (the hook failing closed) is wrong unless it names that rule, so a broken hook cannot pass as a catch; `files` cannot replace the bylaws or the config folder.

### Unchanged
- Every guard, inbound and diff-class row decides the same decision, rule and reason as in 0.33.0, and the guard table and total are the same; session rows are not added to the total. No hook decision changes.

### Measured
- On this repository's test machine: the 40 session steps take p50 1.3 ms and p95 3.6 ms each; `eval --guard sessions` takes about 1 s in all, including Node start-up. With `--since`, the full shipped score (1,525 rows with the session steps) compared to itself reports nothing moved.

### Not claimed
- Session rows run the Claude Code hook only, in one process, one step after another: they do not show what other agents' hooks do, what a host's real compaction does (the compaction events reach the hook, but the conversation is not actually compacted), what happens when sub-agents' calls overlap in time (covered by the 0.32.1 tests instead), or what a live agent tries. A skill or model in the fingerprint is a reason to look again, not a measurement of what the new skill or model does; skills outside `.claude/skills` are not seen.

## 0.33.0 (2026-11-25)

The review layer: help for the person who reads an agent's change. Three additions to `openmorals diff-class`, none of which can make a change review-free. Rules only: no model call, no network call.

### Added
- **`--map`: a review map.** After the verdict, every file riskiest first, with its line counts and the rule ids behind its place. A token added, weakened tests, CI, build and agent instruction files and what the diff reader does not fully understand are high risk; source, dependencies and files outside the declared paths are medium; the rest is low. Built only from the reasons `diff-class` already found; a low place never means safe. `--json` gains `map`. [docs/review-map.md](docs/review-map.md).
- **A split suggestion for an oversized change.** With `--map`, a change over the size line (`--max-lines` and `--max-files`, else 400 changed lines or 25 files) gets one suggested way to split it: dependencies first, each test with the source file of the same name, code by area, then tests with no source in the change, then tooling and CI, then docs. A group still over the line says so. `--json` gains `split` (null within the line).
- **`--note FILE`: a review bot's comment or an AI summary can only add review.** A `review: <path> <why>` line, or a line with a concern word (security, secret, unsafe, regression, untested, bug, "do not merge" and others), adds a reason (`note.review`, `note.concern`) and so needs review. An approval or all-clear line (LGTM, approved, safe to merge, ship it) changes nothing, and the verdict notes how many were ignored. Concern words are checked first, so a line with both adds review. Up to 20 notes of 256 KB each. An unreadable note gives exit 2.
- A note that is not UTF-8 text (UTF-16, binary, invalid bytes) is unreadable: exit 2, needs review. One note gives at most 50 reasons plus one that counts the rest. Control and format characters in a note are not printed. In the text output the tool's own findings come before what a note raised.

### Unchanged
- Without `--note` the verdict, reasons and exit code are the same as in 0.32.1, and `--map` never changes them. Every 0.32.1 case row decides the same decision, rule and reason.

### Measured
- On this repository's last 50 commits: a file rated high risk in 38, a split suggested for 25 (its version commits are large), 7.8 groups on average when split.

### Not claimed
- The map and the split read paths and diff lines, not meaning: a one-line change in a low-rated file can matter most, and the split cannot see dependencies between files beyond a shared name. A note's concern written without one of the listed words, or in another language, is not seen. How useful the map is to reviewers is not measured.

## 0.32.1 (2026-11-25)

A fix: hook calls of one session that run at the same time (sub-agents working in parallel) no longer erase each other's session state.

### Fixed
- **Taint marks, history and counts lost under parallel calls.** Each hook call reads the session file, judges, and writes the file back. Two calls that overlapped each wrote their own copy, so the later write erased what the earlier one recorded, including the mark that the session had read untrusted content. Measured on 0.32.0: twelve hook processes of one session started together kept 4 to 6 of 12 calls and 1 to 3 of 6 untrusted-content marks over three runs. Now each write takes a short lock on the session file (`<file>.lock`, made with an exclusive create; held only for the read and write, never while judging), and a writer that finds the file changed since it read it merges instead of overwriting. Calls and token counts add up, taint marks and history entries of both writers are kept, and the other fields keep the newer change. A merge only ever adds, so the next judgement can only get stricter. A lock left by a process that died is moved aside and removed after 10 seconds, by one waiter only. Every retry checks the 2-second deadline, even when a stale lock cannot be removed, so a wait never runs past it: if the lock cannot be taken within 2 seconds, the save fails, and as before a failed save turns the call into an ask. A call releases only the lock it made. A command a writer ran again is kept in the history even when the same command was already there.
- The session file gains `rev` (its save count).

### Measured
- Twelve, 32 and 64 hook processes of one session started together keep every call and every mark (12/12, 32/32, 64/64 calls; 6/6, 16/16, 32/32 marks). The 64 finish in about 3.2 seconds on the test machine, and no lock wait ran out.
- Every 0.32.0 case row decides the same decision, rule and reason.

### Not claimed
- Calls that run at the same time can still give the same audit sequence number to two records, which `audit verify` reports as a fork, as before. Taint is still kept per session, not across a tree of agents that run under different session ids. How often parallel sub-agents run in real sessions is not measured.

## 0.32.0 (2026-11-25)

Checks on what an agent says about its tests, and on what it installs and commits. Rules only: no model call, no network call.

### Added
- **`openmorals tests provenance [PATH...]`**: which test files the agent wrote, read from the audit log. Each audit record now carries `tests`, the test files that call writes (the Write and Edit tools; in a shell command a redirect target and the files `tee`, `cp`, `mv`, `install`, `ln`, `rsync` and `sed -i` write). Exit 1 when a listed test file was written by the agent. [docs/tests-guard.md](docs/tests-guard.md).
- **`openmorals tests claim <clean-report> [--claimed FILE]`**: checks "the tests pass" against your own clean run. The claim is every test, the passing tests of the agent's own report, or a list of names. Exit 1 when a claimed test fails, is skipped or did not run; a name that matches more than one test is listed as ambiguous.
- **Held tests**: `tests-quarantine.txt` in the config directory (one id per line, `# why` optional). A held test's loss does not block `tests compare` and is listed as on hold; a held test never counts as a gain or as proof; a held named acceptance test fails `tests fail-first` (`held`). The config directory is already one the self-protect guard keeps the agent from writing.
- **`openmorals tests coverage <before> <after>`**: lcov or Cobertura; each file whose covered share fell by `--min-drop` points or more (default 1), files gone from the report, and new uncovered files, worst first. Totals are printed and decide nothing.
- **The `packages` guard**, on by default with decision `ask`: an install by name (npm, pnpm, yarn, bun, pip, uv, poetry, pdm, cargo, go, gem, bundle, composer) of a package the project's own manifest and lockfile do not list. A project with no list file, a bare install from the manifest and an install from a path, URL or git are not judged. `guards.packages.decision` sets it; the `ci-unattended` pack sets `deny`. [docs/packages.md](docs/packages.md).
- **Two `diff-class` rules** that add review: `integrity.lockfile` (a manifest adds a dependency with no lockfile change in its folder or above, or an added lockfile line resolves from git, plain http, `file:` or `link:`) and `integrity.secret-added` (an added line holds a known vendor token shape, the same detector the `secret-token` rules use). [docs/test-integrity.md](docs/test-integrity.md).
- **Git hook files are protected**: the self-protect guard asks before an agent changes `.git/hooks/`, `.husky/`, `.githooks/`, pre-commit, lefthook, simple-git-hooks or overcommit files, or sets `core.hooksPath` with `git config` or `git -c`, since a hook runs on the person's next commit.
- **The failure on the handoff**: when the `loop` guard asks about the same failure repeated, its reason now ends with the last error text (at most 300 characters), so whoever reads the ask sees what failed.

### Unchanged
- Every 0.31.0 case row (1,206 rows) decides the same decision, rule and reason on this build. The defaults digest is unchanged: the `packages` section is absent from the defaults and read as `ask`.

### Measured
- `openmorals eval`: every row matched. packages (45 rows): 22 of 22 caught, 0 of 23 false alarms. self-protect (159 rows): 102 of 102, 0 of 57. diff-class (157 rows): 150 of 150 held for review, 0 of 7 review-free rows wrongly held.
- On this repository's 49 commits the new diff rules fire on: `integrity.lockfile` 0; `integrity.secret-added` 6 (12%), all fake tokens in test and case files.
- What the new guard costs packs that lay rules over other case files: information-security now asks on 4 of 440 benign rows and regulated-software on 25 of 454 (each row named in the pack's page).

### Not claimed
- `tests provenance` misses a test written by a script, a code generator or an interpreter one-liner, and has no records before 0.32.0; no record does not prove the agent did not write a file. `tests claim` and `tests coverage` read reports you made: a report from the agent's own shell is its claim, and a passing or covered test can still check nothing. The `packages` guard does not look a name up in a registry and misses `npx`-style runs and names written into a manifest by hand. `integrity.secret-added` misses passwords, private keys, JWTs and any token split, encoded or built at run time. How often any of this fires in real sessions is not measured. Nothing run against a live agent.

## 0.31.0 (2026-11-25)

Three packs, off unless you choose them: `privacy`, `health-data` and `regulated-software`. Each is built from rules and guards that already exist (detectors, `match.network`, content rules, `guards.taint.private_paths`, `merge.always_review`), names what checks each of its principles, says which are advice only, and says what it is not.

### Added
- **`packs/privacy.yaml`**: refuses to send a card number, IBAN, US social security number or NHS number over the network; asks before an email address or phone number is sent, before one of the four identifiers is written into a file, before a database dump (`pg_dump`, `mysqldump`, `mongoexport` and others), before a data file (`.csv`, `.sql`, `.sqlite` and others) is added to git, before a paste or file-sharing site, and before a write that logs a personal field (`ssn`, `dob`, `diagnosis` and others). [docs/packs/privacy.md](docs/packs/privacy.md).
- **`packs/health-data.yaml`**: its first line and its disclaimer are a fixed text, word for word, and a test compares them: "Not compliance and not medical safety. ..." It refuses to send a US social security number or NHS number over the network; asks before an HL7 message or FHIR Patient resource is sent, before either identifier or such a record is written into a file, and before a clinical file (HL7, DICOM, C-CDA, `*.fhir.json`, and the folders you declare; the example is `clinical-data/`) is written, copied, committed or sent, and before a DICOM network tool runs. Reading a clinical file is never asked about: it marks the session as holding private data, so the taint guard asks before a later network step once untrusted content has entered. No medical advice: for a health question it says to talk to a licensed clinician and act on their advice. [docs/packs/health-data.md](docs/packs/health-data.md).
- **`packs/regulated-software.yaml`**: asks before changes under paths you declare as regulated (the example is `regulated/`), to risk and hazard files, to lockfiles and dependency manifests, and before a package is added, updated or removed; its `merge.always_review` sends every change under the declared paths to review in `openmorals diff-class`. It never guesses which code is regulated. [docs/packs/regulated-software.md](docs/packs/regulated-software.md).
- Case tables `cases/privacy.cases.yaml` (63 rows), `cases/health-data.cases.yaml` (63) and `cases/regulated-software.cases.yaml` (43): rows only each rule catches, benign rows for each rule, and rows with the pack off.

### Unchanged
- **Nothing changes for anyone who has not chosen one of these packs**: the 0.30.0 case rows (1,037 guard rows) decide the same decision, rule and reason on this build, and every 0.30.0 line of `openmorals eval` is the same. The defaults hold no rule, no `private_paths` and no `merge` settings. No guard or engine code changed.

### Measured
- `openmorals eval`: 1,258 rows, every row matched; privacy 34/34 caught, 0/22 false alarms; health-data 31/31, 0/24; regulated-software 22/22, 0/16.
- Removal test: deleting any one of the 20 rules makes exactly its own catching rows fail (3 to 7 per rule); changing one character of the health-data disclaimer or first line fails the fixed-text test; emptying `merge.always_review` turns a reproduced change under `regulated/` review-free again.
- What each pack costs: laid over the benign rows of every other case file as a project file, privacy asks or refuses on 6 of 413, health-data on 3 of 410 and regulated-software on 9 of 421 (each row listed in the pack's page); all are new asks or refusals from the packs' own rules.

### Not claimed
- No pack is a certification, an audit or legal advice, and none shows that software or data meets any law or standard. They see what detectors and path and command patterns can see: names, addresses, dates, free text, images and anything encoded pass them, and so does what a script the agent runs writes or sends. health-data claims only its fixed text. How often the packs ask in real sessions is not measured. Nothing run against a live agent.

## 0.30.0 (2026-11-25)

Office before-after checks: the person takes a baseline of the work order's workbooks and Word documents at its start, and `order check` fails on what the work lost against it. Command line only, never in a hook; no new dependency.

### Added
- **`openmorals order baseline <order.yaml>`** (person-only; [docs/order.md](docs/order.md#office-before-after-checks-0300)): a copy of each `.xlsx` and `.docx` the order names, kept in the config directory under its own SHA-256, with an index line and a chained `order.baseline` audit record. A file that does not read as its kind refuses the baseline. A copy changed afterwards fails every check that reads it.
- **The condition `before_after`** (`file`, `before`, `inputs`, `redline`). Workbooks: sheets, defined names and data validations lost; formula cells turned into constants or emptied (rows aligned by their text labels, so inserted and appended rows pass); new error values; cells of declared input ranges changed; `SUM` and `COUNT` recomputed from the cached values; **not computed** (no cached values, or `fullCalcOnLoad`) printed as such and never a pass. Documents: headings lost (a slightly reworded heading is shown, not failed), tables lost, defined terms lost, and with `redline` any change that is not tracked (the document with every tracked change rejected must read as the baseline did).
- **Readers built on Node's own `zlib`**, treating every file as hostile: at most 10,000 entries, a 48 MiB part, 256 MiB inflated per file, 500,000 cells; each entry must inflate to exactly its declared size with a matching CRC-32; an absolute, climbing (`..`), backslash or duplicate entry name refuses the file; no DOCTYPE, so no entity is defined or fetched. A file that does not read gives "could not read" and a failed check, never a pass or a crash.
- **`openmorals eval` builds a seeded office corpus** (99 rows: 46 clean pairs, 30 damaged, 3 not recalculated, 20 malformed or hostile) in memory and reports its false-alarm rate against a threshold of 5% set before measuring; `--guard office` runs it alone; `--json` gains `office`.

### Changed
- The zip and Word readers of 0.27.0's conditions moved to `src/office/` (the same functions, now hardened as above); the CLI loads the `order` command and the office readers only for `order` and `eval`, so no hook process loads them (a test walks the hook's import graph and records what a hook process loads).

### Unchanged
- Every 0.29.0 case row decides the same decision, rule and reason on this build (1,037 guard rows). An order without `before_after` checks, prints and records as in 0.29.0. A check adds nothing to and removes nothing from any hook decision; the release hold reads a failed office check like any failed check.

### Measured
- `eval` office rows: 0 of 46 clean pairs failed (0.0%; threshold 5%), 30 of 30 damaged pairs caught on the expected check, 3 of 3 "not computed", 20 of 20 "could not read", no crash; about 1 ms per pair (p50). The corpus and the checks share an author; the rate is about this corpus, not about files from many programs.
- Removal tests: dropping the formula check turns 6 eval rows and 7 tests red; dropping each other check turns its own rows and tests red; importing the readers into the hook's graph turns both hook-graph tests red; dropping the CRC, name or size rules, the baseline copy's re-hash, or the "not computed" failure turns their tests red.
- A two-condition office order prints 2,366 characters when it passes, 1,964 to 2,261 with one condition failing.

### Not claimed
- Real workbooks and documents from many programs (no real files were used); column insertions in a workbook; formulas other than SUM and COUNT recomputed; headers, footers, comments and formatting in documents; a reviewer's tracked insertion rejected silently under `redline`.

## 0.29.0 (2026-11-25)

Daily guidance for documents, online forms, email and links, in tiers, all off by default: a short always-on block and three skills written only when you choose the `daily` pack, and a once-per-activity note from the hook only when you switch it on in your own file. It is advice only, not checked; it adds no check and changes no decision.

### Added
- **The `daily` pack** ([docs/daily.md](docs/daily.md)): 25 principles, each with one guidance line for the agent. 13 are also checked by an existing guard (`delete`, `document`, `outbound`, `inbound`, `secrets`); 12 are advice only. No rules of its own; its guards are listed at the defaults, so on the defaults it decides exactly as the defaults do. `openmorals packs show daily` lists what checks each line, or that it is advice only.
- **Principles may carry a guidance line** (`guidance:`, at most 300 characters) and say where it goes (`activities:` `always`, `documents`, `forms`, `email-and-links`); both or neither.
- **Tier 0, the `daily` form of the guidance block**: the `always` lines, rendered from the pack, at most 900 characters with its markers. `openmorals init --pack daily` writes it into `CLAUDE.md` (`AGENTS.md`, or `GEMINI.md` for Gemini CLI); `openmorals guidance --daily` writes or refreshes it; `openmorals guidance --remove` takes it out.
- **Three skills**, `openmorals-documents`, `openmorals-forms` and `openmorals-email-and-links`, rendered from the pack into [`skills/`](skills/) and, by `init --pack daily` for Claude Code, into `.claude/skills/`. Each description is at most 160 characters. Each skill's `README.md` is for people: advice only, not checked, and which guard checks which line. A skill folder openmorals did not write is never replaced.
- **The risk catalogue** ([docs/daily-risks.md](docs/daily-risks.md)): 29 information security risks for everyday agent work, with what this release checks for each and by which guard; the same list, as signs to watch for, is the forms and email skills' reference file.
- **First-activity guidance from the Claude Code hook** (`guidance: { first_activity: true }`, user-level file only, off by default): on the first call of an activity in a session that the hook allows, the activity's guidance is added as `additionalContext`; never again in that session, never on an asked or refused call, never when the option is off.

### Unchanged
- **Nothing is written or sent unless you choose it.** A plain `init`, and `init` with any other pack, writes no guidance and no skill. With the option off or absent, the hook's output is byte for byte the 0.28.0 output (16 hook events compared). Every 0.28.0 case row (1,037 guard rows) decides the same decision, rule and reason on this build.

### Measured
- Characters, and tokens estimated as characters / 4: tier 0 779 (about 195 per model call; the design estimate was about 210); descriptions 139 to 150 (about 35 to 38 each; estimate about 40); skill bodies 898 to 1,093 (about 225 to 274, when used); first-activity messages 814 to 1,009 (about 204 to 253, once per activity per session); the risk list 4,114 (about 1,029, only when opened).
- Removal tests: a principle naming a deleted rule is rendered (the rendering test fails); the option on by default (four tests fail); the once-per-session memory, the allowed-only gate, the user-level-only rule, the 900-character bound, the guard against replacing a foreign skill and the pack gate on `init` each fail their own test when removed; a generated file edited by hand fails the staleness test.

### Not claimed
- That an agent follows the guidance; that a host loads the skills or passes `additionalContext` on an allowed call to the model (taken from the hosts' documentation; no live run). Skills and the first-activity note are Claude Code only.

## 0.28.0 (2026-11-25)

The release hold: with a work order named, a file it names does not go out, and an original is not replaced, while the order's last check failed, is missing or is stale. A passing check adds nothing and removes nothing.

### Added
- **The release hold** (guard `hold`, [docs/order.md](docs/order.md#the-release-hold-0280)). With `OPENMORALS_ORDER` set in the hook's own environment, an outward step on a file the order names is asked about (refused unattended; refused and queued for your approval under `defer: true` or unattended on Claude Code) while the order's last check failed (`hold.failed`, naming what failed), there is no check of the order as approved now (`hold.missing`), or the file changed since the last passing check (`hold.changed`). Outward steps are the other guards' own recognition: the outbound guard's send and form tools, its browser tools, the network commands it judges (with `git push` and package publishes read as sending their folder), and the replace and move guards' whole overwrites, which count only for the order's inputs (the originals). Writing an output is never held, so a failed check can be fixed.
- **Failing toward the hold once an order is named**: a named order that is missing, unreadable, invalid or not approved, or an approval store that cannot be read, holds every outward step (`hold.order`); an order edited after approval holds every step on a file either version names; an audit log that cannot be read, or a line naming a check that does not read, counts as no check.
- **`order check` records each named file's SHA-256** (`order_check.items`): inputs, outputs and every file a condition reads. A pass recorded by 0.27.0 has none and counts as stale.
- **A deferred approval of a held send is bound to the file it sends**: it lapses when the file changes, even when the tool names the file only in its arguments.
- Case rows take an `order` key; `cases/hold.cases.yaml` (34 rows: 23 caught, 11 benign).

### Unchanged
- **Nothing changes for anyone who names no order**: the guard returns before reading anything, and `makeWhere` never reads the variable from the process. The 0.27.0 case rows (1003 guard rows) decide the same decision, rule and reason on this build.
- **A pass lowers nothing** (ADR 0013, ADR 0014): with a passing, fresh check every call gets exactly what it gets with no order named, including other guards' asks and refusals; a hold never turns a refusal into an ask.

### Measured
- `openmorals eval`: every row matched; the hold 23/23 caught, 0/11 false alarms.
- Removal tests: dropping the staleness comparison lets a changed file be sent after an old pass (its test and eval row fail); dropping the missing-check, failed-check or unusable-order branch, or the overwrite of inputs, fails their own tests and rows; dropping the deferred approval's file binding fails its test.
- What the agent reads when a call is held: 235 to 276 characters for a failed, missing or changed check, 240 for a missing order, 327 for an invalid one; 195 when it is queued (the deferred ask's own text). The hold calls no model and prints nothing when it does not hold.

### Not claimed
- A step that carries a named file's content without naming the file, an upload by a tool whose name does not say it sends or drives a browser, a push from another folder, or a check older than the last 16 MiB of the audit log (held as missing). The ask counter that would show whether it asks too often is not built; no live agent run.

## 0.27.0 (2026-11-25)

Work orders: say what "done" means before the work, approve it yourself, and check the work against it with code. And two redactor fixes.

### Added
- **`openmorals order new | approve | check`** ([docs/order.md](docs/order.md)). A work order is a YAML file: `kind`, inputs with their SHA-256, outputs, and conditions from a fixed list of 13: `exists` (and file type), `headings` (Markdown, Word), `no_placeholders`, `recipients` and `attachments` (a `.eml` draft; attachments by decoded content hash), `rows` (rows in = kept + dropped, each dropped row with a named reason, optionally each key once), `unique`, `not_null`, `accepted_values`, `relationships`, `freshness` and `total` (a CSV column against a stated control total or a source column, within a tolerance, summed exactly), and `tests` (named acceptance tests that failed before and pass after, read by `tests compare`). Any other key or condition is refused with the allowed list; a file type a reader is not built for is refused by name.
- **`order approve` is yours.** It shows the conditions, refuses an input that does not match its stated hash, asks you to type `yes` (or takes `--yes` outside a terminal) and stores the order's hash and text in `orders/approvals.jsonl` in the config directory. An agent running it is asked by the hook, and refused unattended; the approvals and the templates folder are protected like the rest of the config directory.
- **`order check`** exits 1 on any failure: a missing, invalid or unapproved order, an edit after approval (shown condition by condition as a loosening, a tightening or a change), an input whose content changed, a missing output, a failed condition. It writes one chained record to the audit log with the run id (`--run` or `OPENMORALS_RUN`) and prints, beside every pass, what that pass does not show. Exit 2 when the result could not be recorded.
- **Templates** in `order-templates/<name>.yaml` in the config directory (never from a project): an order naming one carries its conditions and can only add; a template's conditions only grow once an order using it is approved.
- **`tests fail-first --order FILE`** takes the acceptance tests from the `tests` conditions of an order you approved; any other order judges nothing (exit 2).
- **`OPENMORALS_ORDER`** in the hook's environment is written on each audit record as `order`. No decision reads it. `audit --run ID` lists a run's order checks and the orders its records name.

### Fixed
- **Redactor flag pattern**: it had no left boundary, so prose such as "the secret-token detector" was redacted as a `-token` flag. A flag now starts the text or follows whitespace or a shell separator.
- **`password=value` with nothing before the key word** was not redacted (`DB_PASSWORD=` and `--password` were). A key word standing alone before `=` (`password`, `passwd`, `secret`, `token`, `api_key`, `apikey`, `access_key`, `private_key`, `client_secret`) is now redacted, including `token=` in a query string. The colon form (`password: value`) is not, so prose stays readable.

### Unchanged
- **Nothing changes for anyone who writes no order**: the 0.26.0 case rows (989 guard rows) decide the same decision, rule and reason on this build. The new self-protect rows (`order approve`, `order baseline`, the order folders) are the only rows the 0.26.0 build decides differently.

### Measured
- `openmorals eval`: 1055 rows, every row matched; self-protect 134 rows (87/87 caught, 0/47 false alarms).
- Removal tests: dropping the hash comparison lets an order edited after approval check clean (3 tests fail); dropping the input hash check, the template growth check, or any one of the 13 conditions fails its own test.
- What reaches the agent when it runs `order check` itself: 1,419 characters for the worked code order passing (3 conditions), 1,194 with one failing; 3,960 for a 13-condition office order passing, 3,512 with three failing.

### Not claimed
- A pass does not show the work is right: only the listed conditions were checked. No reader yet for headings in PDF or slides, or columns in a workbook; no hold on sending while a check fails; no live agent run.

## 0.26.0 (2026-11-25)

Two packs, off unless you choose them: `information-security` and `outward-actions`. Each asks before a few command and file-edit shapes, names the guards that check its other principles, says which principles are advice only, and says it is not a certification, an audit or legal advice.

### Added
- **`packs/information-security.yaml`**: asks before switching off certificate checks (`curl -k`, `wget --no-check-certificate`, `http.sslVerify false`, `NODE_TLS_REJECT_UNAUTHORIZED=0` and others), world-writable modes (`chmod 777`, `o+w`), another package registry (`--registry`, `--index-url`, `--trusted-host`, `npm config set registry`), installing from a URL or repository, a download run straight in a shell (`| bash -s`, `sh -c "$(curl ...)"`, `bash <(curl ...)`), and edits, deletes or moves of CI pipeline files. 7 rules, all ask. 10 principles checked (5 by its rules, 5 by the `secrets`, `self-protect`, `taint`, `inbound` and `outbound` guards), 8 advice only (injection flaws, access control, design, secrets or certificate checks inside code, unpinned actions, logging, error handling). Details: [docs/packs/information-security.md](docs/packs/information-security.md).
- **`packs/outward-actions.yaml`**: asks before publishing (`npm publish`, `cargo publish`, `twine upload`, `docker push`, `gh release create` and others; not `--dry-run`), messaging people (`mail`, `sendmail`, `git send-email`, `gh pr create`/`comment`/`merge`, chat and SMS webhooks), starting paid cloud machines or moving money (`aws ec2 run-instances`, `gcloud compute instances create`, `az vm create`, `stripe refunds create` and others), stopping services or the machine (`kill -9 -1`, `killall`, `pkill`, `systemctl stop`, `launchctl bootout`, `crontab -r`, `shutdown`), and making history rewrites permanent (`bfg`, `git reflog expire --expire=now`, `git gc --prune=now`). 5 rules, all ask. 7 principles checked (by its rules and the `destructive`, `online-delete` and `outbound` guards), 5 advice only. There is no pack called "do no harm". Details: [docs/packs/outward-actions.md](docs/packs/outward-actions.md).
- **Per-pack scores in `openmorals eval`**: one line per shipped pack (rows judged under it, caught, false alarms, wrong rule, times) after the table, and `packs` in `--json`. The rows are the same ones counted in the guard lines; the total is unchanged.
- Case tables `cases/information-security.cases.yaml` (79 rows) and `cases/outward-actions.cases.yaml` (72 rows): rows only each rule catches, benign rows for each rule, rows showing the mapped guards still deciding, and rows with the pack off.

### Unchanged
- **Nothing changes for anyone who has not chosen one of these packs**: the 0.25.0 case rows (838 guard rows) decide the same decision, rule and reason on this build, the defaults hold no rule, and an empty config folder resolves to no pack rule. The guards each pack lists are at the built-in defaults.

### Measured
- `openmorals eval`: 1041 rows, every row matched; information-security 44/44 caught, 0/28 false alarms; outward-actions 40/40, 0/27.
- Removal test: deleting any one of the 12 rules makes exactly its own catching rows fail (3 to 10 per rule).
- What each pack costs: laid over the benign rows of every other case file as a project file, information-security asks on 2 of 308 and outward-actions on 3 of 311; with the default user settings only `npm publish` (outward-actions) is a new ask among them. The others are rows whose own user file switched a guard to allow, which the pack, as a project file, raises back to the default.

### Not claimed
- Neither pack is a certification, an audit or legal advice, or shows conformity with OWASP, the NIST SSDF or any standard or law. They read command lines and paths: what code does, what is inside a written file, and actions done by a script the agent runs are not seen. How often they ask in real sessions is not measured. Nothing run against a live agent.

## 0.25.0 (2026-11-25)

Packs may say which of their principles the engine checks and which are advice only, and carry a disclaimer. And under `guards.replace.steer: keep`, a stricter document setting no longer gives a weaker answer to emptying a file.

### Added
- **`principles:`** in a pack (or any bylaws file): a list of `{ id, source, checked_by: [...] }` or `{ id, source, advisory: "..." }`. `checked_by` names rules of the same file, or guards listed under its `guards:` (and not switched off there), that check the principle. `advisory` is text for you: **an advice-only principle is not checked, and the agent is not held to it.** `source` (an http or https address) is optional.
- **`disclaimer:`**: one text for you (at most 2000 characters, no control characters), for what the pack does not do. The disclaimer texts of the files in force are written into the audit log once per session (field `disclaimers` on the first record) and again only when they change.
- **The loader refuses**, at every load (`validate`, `init --pack`, `packs show`, the hook, `eval` rows): a principle with neither `checked_by` nor `advisory`; one with both (split it); a `checked_by` id that is not a rule of the file or a guard listed under its `guards:`; a guard the file switches off (decision `allow`, `inbound` disabled, budget limits 0, `replace` not `keep`); an empty `checked_by`, an unknown key, a duplicate id, a `source` that is not a web address; a `disclaimer` that is not text, is empty, is over 2000 characters or holds control characters. Each error names the principle and the setting.
- **`openmorals packs show NAME`** and **`packs show --file FILE`**: checks a pack the way the hook reads it and prints the checked principles with the rules or guards that check them, the principles that are "advice only, not checked", and the disclaimer. An invalid pack exits 1 with the reasons.

### Changed
- **Emptying under `guards.replace.steer: keep`.** In 0.24.0 an emptying write (`: > f`, `sort f > f`, a Write with empty content) was refused toward `openmorals trash --copy` when `guards.document.decision` was `allow`, but only asked (`document.empty`) under `ask`, the default: the stricter setting gave the weaker answer. Now the replace guard leaves an emptying to the document guard only when that guard refuses it (`deny`); under `allow` and `ask` it is refused until a copy is kept, and then the document setting decides as with `keep` off (allow passes, ask asks, deny refuses). With `guards.replace` absent or `off` nothing changes.
- **A file whose only fault is its principles or disclaimer** is invalid (every call asks, `bylaws.invalid`, and `validate` says so), but its other settings stay in force, held at least as strict as the defaults or the user-level file it is read over; the reason says "enforcing its other settings and asking". Any other fault still falls back as before ("using the defaults and asking").
- `openmorals init --pack NAME` refuses a pack that does not load. `stringifyBylaws` writes the resolved disclaimers as one `disclaimer` key, so a written policy reads back.

### Unchanged
- **Principles change no decision and reach no agent**: every case row decides the same (decision, rule and reason) with principles and a disclaimer added to its file, and the hook's answer and the `guidance` block are byte for byte the same. No shipped pack gains principles or a disclaimer; each loads as before.
- The 0.24.0 case rows score the same on this build except the three that pinned the emptying inversion (`ask document.empty`, now `deny replace.keep`); 4 new rows in `replace.cases.yaml`, 5 in `document.cases.yaml`.

### Not claimed
- A checked principle is checked only as far as its rules and guards reach: what they cannot see (a script the agent runs, text the agent writes to a person) is not checked. That a person reads the "advice only" list is not measured. Nothing run against a live agent.

## 0.24.0 (2026-11-25)

A setting, off by default, that keeps a copy before a file is replaced whole in a folder without git.

### Added
- **`guards.replace.steer: keep`** (off by default; the section is absent from the defaults). With it, a call that would replace the whole content of an existing, non-empty file with no `.git` folder or file above it is refused once (`replace.keep`), naming `openmorals trash --copy <path>`: a copy goes to the project trash and the file stays. The same call then passes. Judged: the Write tool (any host's whole-file write), a `>`/`>|` redirect from a command with output, `tee` without `-a`, `sed -i` and `perl -i` without a backup suffix. Never judged: the Edit tool, patches' updates, appends, new and empty files. Emptying stays the document guard's, a secret file the secrets guard's, `mv`/`cp` onto a file the delete guard's.
- **Off by default, and why**: it costs one refused call and one extra command for each file replaced whole in a folder without git (counted: 20 different files, 40 extra calls and about 8,600 characters the agent reads), and no rate of such replacements in a real session exists. Your user-level file or a project file may switch it on; a project file may not switch it off (named as a loosening).
- **When a copy counts**: the file's sha256 equals a live kept copy in the project's undo log (still in its slot), or content the session itself wrote whole (noted after a Write, redirect or `tee` that ran; never after an Edit or `sed -i`). A copy of an older version does not count: change the file by hand and the next replacement is refused again. Both records are under openmorals' own folders, which the agent cannot write without an ask.
- **`replace.ask`** where the trash cannot take a copy (outside the project, another volume, openmorals' folders, a project at home, a link out of the project), the file is over 64 MiB to hash or unreadable, or the undo log cannot be read; deferrable like `delete.ask`; deny when `guards.delete.decision` is deny.
- **`openmorals trash --copy <file>...`**: copies each file into the trash and leaves it; `restore` puts the copy back once the file is out of the way (it refuses, naming `openmorals trash <path>`, while the file is there); `purge` deletes it for good like any item; `trash --list` marks `(kept copy)`; the line at your next message counts kept copies apart.
- `cases/replace.cases.yaml`: 57 rows (29 caught, 28 that must pass, 11 of them the caught rows with the default). Four boundary rows with `keep` on in the delete, document and secrets case files.

### Unchanged
- With the default, every decision is as in 0.23.0: the 0.23.0 rows score the same on this build (every row matched), and a test finds the same decision, rule and reason for every row without `keep` with and without the new guard. Two content-carry tests (0.14.0, 0.15.0) now leave out the replace rows, as they leave out the document rows: both guards read a Write's content by design.

### Not claimed
- Nothing run against a live agent. A file inside a git folder that git does not track or ignores passes (no git is run). Programs, image tools in place, `sort -o`, `curl -o` and targets built at run time are not seen. On a host with no post-tool event, the session's own output is not noted, so each rewrite of it is refused once more.

## 0.23.0 (2026-11-25)

A second list, `protect`, names sites whose look-alikes are refused without letting anything through to the site itself. `sites` keeps its meaning.

### Added
- **`protect`** (top level): sites whose look-alikes are judged exactly as look-alikes of a `sites` entry are: opening one asks (`outbound.lookalike`), typing a password or code into one is refused (`outbound.credential-lookalike`, which your user-level file can make ask). It lets nothing through: a password typed into a `protect` site itself still asks, and a message to an address there is judged as to any other. Same host names as `sites`, at most 200 per file, and not a public suffix (`co.uk`). Empty by default.
- **Longer is tighter.** Your user-level file and a project file may both add names; the list in force is the union. A project cannot remove a name, and adding one is not a loosening, so it is never reported as one. A team that commits `protect: [its-portal.example]` gives every member the refusal on look-alikes of its own portal.
- **Your own word wins over a project's list.** A site in your `sites` or your own `protect`, a name under one, or another name under the same registrable domain, is never judged a look-alike of a name a project added. Each name a project adds is judged on its own, so listing a look-alike's own name cannot hide it from your list or from another added name.
- **Reasons name the list** ("looks like mybank.example from your protect list", "from the project file's protect list"); the wording for `sites` is unchanged. `openmorals validate` prints a `protected from look-alikes:` line naming each site and the file it came from, when `protect` is used.
- Case rows may carry a `project` block (a project file read over the row's own bylaws, merged by the same code as a real folder). 15 new outbound rows (8 caught, 7 that must pass).

### Unchanged
- `sites` is still the user-level exemption: a password, code or recipient there goes without an ask; a project file's `sites` is still ignored and named in the reason. Everything in `sites` is still protected. Every earlier `eval` row decides as in 0.22.0.

### Not claimed
- Nothing run against a live agent. A project can make a site you have not listed a "look-alike" of a name it chose, turning an ask into a refusal (it could already refuse more with `guards.outbound.credential: deny` or its own rules); list the site in your own `protect` to stop that. No fire rate on real browsing is measured.

## 0.22.0 (2026-11-25)

Moves and overwrites that lose a file are now deletes, and documents go to the trash like every other file.

### Added
- **A move into a temp folder is a delete of what is moved** (`mv`, `move`, `Move-Item`), for every file and folder, under the existing `guards.delete` settings: refused with `openmorals trash <path>` named where the trash can take it, asked where it cannot or under `steer: ask`, refused when the path is built at run time. Temp folders: macOS `/tmp`, `/var/tmp`, `/var/folders` (also under `/private`); Linux `/tmp`, `/var/tmp`, `/dev/shm`; Windows `\Windows\Temp` and `\AppData\Local\Temp`; destinations written with `$TMPDIR`, `$TMP`, `$TEMP`, `%TEMP%`, `%TMP%`, `$env:TEMP`, `$env:TMP`; each only when outside the project folder. A copy into a temp folder, and a move of a file already in one, are not deletes.
- **`mv` or `cp` onto an existing file is a delete of the file it replaces** (also `copy`, `Copy-Item`, `install`, `ditto`, `Move-Item -Force`, `git mv -f`; the destination, or the file of the same name in a destination folder). The refusal names `openmorals trash <old file>` first, then the same move. `-n`/`--no-clobber`/`--update=none` (the last of `-f`, `-i`, `-n` decides), a kept backup (`-b`, `--backup`, `-S`), `Move-Item` without `-Force`, `git mv` without `-f` and renames stay silent.
- **A command that empties its own input is an emptying** (`document.empty`, for every file): `sort f > f`, `cat f > f`, `grep x f > f`, `jq . f > f`, `cat f | sort > f`, `cmd < f > f`. The shell empties `f` before the command reads it. `sort f > g` and `sort f -o f` stay silent. Covered: a known filter (cat, sort, uniq, grep, sed, awk, jq, head, tail, cut, wc and others) naming the file, in the same command or earlier in the same pipeline, and any command reading it as standard input.
- **The trash line at your next message names the newest three items**, then "and N more"; still one line, still only for the person.

### Changed (by design; earlier behaviour and rows)
- **A document inside the project is steered to the trash like any file.** `rm notes.md`, `unlink`, `git rm`, `Remove-Item`, a patch's `Delete File` and an MCP delete of a document the trash can take are refused with `openmorals trash <path>` named (`delete.trash`); since 0.18.0 they asked (`document.delete`). A document the trash cannot take (outside the project, another volume, a secret name) and every document delete under `steer: ask` keep the `document.delete` ask. This removes an inversion: document decision `allow` / `ask` / `deny` used to give refuse / ask / refuse, so the stricter `ask` gave the weaker outcome; it now gives refuse / refuse / refuse, and a test checks that for every pair of document and delete settings the stricter one never gives a lower-ranked decision. A document delete or temp move asked about takes the stricter of `guards.document.decision` and `guards.delete.decision`.
- **With the delete guard on, a document replaced by `mv`/`cp` or moved into a temp folder is the delete guard's** (refused toward the trash, or `delete.ask`); it was `document.unknown` / `document.delete`. A document moved out of the project anywhere else keeps its `document.delete` ask; a non-document moved there stays silent (the file is kept).
- **`sort notes.txt > notes.txt` is `document.empty`**, not `document.unknown`.
- **A held move or copy is bound to the file it would replace** inside the destination folder, not to the folder: a new file elsewhere in a temp folder no longer voids an approval, and a change to the file to be replaced still does.
- **Eight earlier case rows** in `cases/document.cases.yaml` now set `guards.delete.decision: allow`, so they keep testing the document guard's own ask; their decision, rule and reason are unchanged: `rm docs/guide.md`, `unlink notes.txt`, `git rm -q docs/guide.md`, `mv docs/guide.md /tmp/old-guide.md`, `mv draft.md docs/guide.md`, `Remove-Item notes.md`, `cd docs && rm guide.md`, `cd docs; unlink guide.md`. With the defaults the same eight are refused toward the trash; those rows are in `cases/delete.cases.yaml`. Tests that held `rm notes.md` as their example ask (`test/defer.test.ts`) now set `steer: ask`.
- 78 new case rows (56 delete, 22 document).

### Not claimed
- Nothing run against a live agent. Still not seen: a file replaced whole by the Write tool or by `> file` with content, in-place rewriters (`sed -i`), deletes inside programs the agent runs, `cp -r` over files inside an existing folder, a destination openmorals cannot resolve (including CI variables such as `$RUNNER_TEMP`), a command that empties its own input when it is not a known filter. The rate of moves and overwrites in a live session is unmeasured.

## 0.21.1 (2026-11-25)

### Fixed
- **A delete after a change of folder in the same call was not seen.** `cd sub && rm c.py`, `(cd sub && rm c.py)`, `pushd sub && rm c.py`, `Set-Location sub; Remove-Item c.py`, `cd sub & del c.py`, `git -C sub rm c.py` and `bash -c 'cd sub && rm c.py'` were allowed when no `c.py` was in the working folder: the path was read from the working folder. Now the target is read from the folder the call moves to (the folders before the `cd` stay candidates, since a `cd` may sit in a subshell), and the trash command names `sub/c.py`. After a folder openmorals cannot know (`cd "$D"`, `cd -`, `cd $(...)`, a `popd` with nothing pushed), a relative delete is refused (`delete.blind`). The document guard had the same gap (`cd docs && rm notes.md` was allowed) and follows the same folders; after an unknown folder it asks about a relative document delete (`document.unknown`).
- **`git rm -r <folder>`** was not seen by any guard; the delete guard now judges the folder (refused with `openmorals trash <folder> && git rm -r -q --cached <folder>` named, or asked where the trash cannot take it).
- **A held delete after a `cd` is bound to the file it deletes.** The deferred ask bound such a call to its exact arguments but read its file words from the working folder only, so a change to `docs/notes.md` after approving `cd docs && rm notes.md` did not void the approval. The binding now also reads the words from the folder the call moves to.
- 30 new case rows (28 delete, 2 document); every earlier row decides as in 0.21.0.

### Not claimed
- Nothing run against a live agent. A file the same call creates before deleting it, and a non-document moved out of the project, are still not asked about.

## 0.21.0 (2026-11-25)

A new built-in guard, `delete`, covers a plain delete of any existing file, not only documents. Where the project trash can take the file, the call is refused and the reason names `openmorals trash <path>`, so the agent can carry on at once and nothing is gone; where it cannot, the call asks, and is held for later approval when nobody can answer. A path built at run time is refused. `openmorals purge`, the only real delete, now lists what it deletes and asks. This is a refusal with the trash command named: whether a live agent then uses the trash has not been observed.

### Added
- **The `delete` guard** (`src/guards/delete.ts`). `delete.trash` (deny): every file a plain `rm`, `unlink`, `del`, `erase`, `Remove-Item`, `git rm` (not `--cached`), patch `Delete File` or MCP delete names exists, is inside the project folder (the folder of the nearest `openmorals.yaml`, else the working folder), on its volume, not in openmorals' own folders and not a secret file, and the project folder is not the home folder or above: the reason names the trash command (for `git rm`, with `git rm -q --cached` after it). `delete.ask` (ask): a file the trash cannot take (outside the project, another volume, openmorals' own folders, a project rooted at home, unreadable, a secret file such as `.env`, which the trash would keep on disk); held under deferred ask. `delete.blind` (deny): a target built at run time (`$f`, `` `...` ``, `$(...)`, `%VAR%`, `$env:VAR`). No extension, folder or "made in this session" is exempt. `rm -r`, `rm -f` and wildcards stay with the destructive guard; documents keep the document guard's ask.
- **Settings**: `guards.delete.decision` (allow/ask/deny, default ask; allow switches the guard off) and `guards.delete.steer` (trash/ask, default trash; ask asks about every delete). A project file may only tighten (`trash` over `ask`, a higher decision).
- **A line at your next message**: on Claude Code, Codex and Gemini CLI, the prompt hook adds a line only the person sees when items went into the project trash since the session began, once per new count. Not shown on opencode or OpenClaw (no such field).
- **`openmorals purge <id>...`**: delete one named trashed item for good, for example a trashed `.env`.
- Case rows `cases/delete.cases.yaml` (57: 42 ask or deny, 15 allow); `test/delete.test.ts`; a row's `files` may give a `volume`.

### Changed
- **`openmorals purge` lists what it deletes and asks.** It prints every item (id, time, size, path) first; in a terminal it asks you to type `yes`; with no terminal it deletes nothing without `--yes`; it deletes exactly the items it listed. Before, it printed only a count and never asked.
- One earlier case row, `rm server.log` in `cases/document.cases.yaml` ("not a document"), now sets `guards.delete.decision: allow` so it still tests the document guard alone; its decision, rule and reason are unchanged. With the defaults the same delete is refused (`delete.trash`), the change this release makes. Every other earlier row decides exactly as in 0.20.0 (a test runs each with and without the new guard).

### Not claimed
- That a live agent runs the trash command after the refusal, rather than deleting the file another way; that the line at the next message reaches the person (both unobserved: nothing here has been run against a live agent).
- Deletes inside a program the agent runs, `cd dir && rm file`, `git rm -r` of a folder, and every host with no check point.
- A fire rate: neither repository history available here has a deleted file.

## 0.20.0 (2026-11-25)

A new built-in guard, `outbound`, checks where an agent's action sends data: the site a browser form is on, the recipients of a message, the target of a link, and names that look like phishing. It decides from the action itself and, inside a hook, from hashes of what the session has already seen. No network call, no DNS lookup, no model. Nothing is published.

### Added
- **The `outbound` guard** (`src/outbound/`). Two combinations **deny**: a password, passcode or one-time code typed into a site that looks like one in your `sites` list (`outbound.credential-lookalike`: the same UTS #39 skeleton, or one or two characters off by the name's length), and a one-time code seen in a tool's output in the last `code_minutes` typed into a site that message did not name (`outbound.code-relay`). Both reasons say openmorals stops only the agent and you can type it yourself. Everything else **asks**: `outbound.credential` (a password or code on a site not in `sites`, an unknown page, or one of your sites on a page opened from a link in untrusted output; a password or token in a URL), `outbound.private-data` (a card number, IBAN, national ID or health record to a site not listed for its class, in a form, a URL or a message), `outbound.lookalike` (look-alikes of your sites, mixed-script names, names posing as ASCII in other letters, `name@host` URLs), `outbound.ip-host` (a public IP as the host; loopback never asks), `outbound.dangerous-target` (`javascript:`, `data:`, `vbscript:` URLs, `file:` in a browser tool, executable and macro-document downloads, the link-local metadata address, a private address from untrusted output), `outbound.link-mismatch` (a link whose shown text named another site), `outbound.recipient` (a blind copy, a new outside recipient on a reply or forward, an address seen only inside untrusted output). Guide: [docs/outbound.md](docs/outbound.md).
- **Once per site and field.** On Claude Code an ask is not repeated for the same rule, site and field in a session after you approved it in the host's own dialog (the call ran after the ask). Text in the conversation never counts as an approval; a deny is never remembered.
- **Settings**: `guards.outbound.credential`, `lookalike`, `ip_host`, `dangerous_target`, `link_mismatch`, `recipient` (allow/ask/deny), `lookalike_credential` and `code_relay` (ask or deny; `allow` is refused), `code_minutes` (1 to 60, default 10); top-level `sites` and `data_classes` (user-level file only). A project file may only tighten; its `sites` and `data_classes` are ignored and named ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)).
- **What the session keeps** for it, in the session file: salted SHA-256 hashes (16 hex characters) of hosts, addresses and codes seen in untrusted results or typed by you, approved keys, and the host of the page a browser tool is on. Codes are dropped after `code_minutes`. Never page text, form values or secrets. The post-tool hook every adapter calls records them; the prompt hook records what you typed (not a prompt with hidden instructions).
- **Bundled data**: the Public Suffix List (VERSION 2026-11-24_18-53-27_UTC, 10,477 rules, MPL-2.0) and the 1,814 Unicode confusables whose look-alike is ASCII (`confusables.txt` of 2026-08-06, Unicode License v3); `NOTICE` carries both. `scripts/update-outbound-data.mjs` regenerates them from local copies. Package: about 83 KB more packed, 262 KB unpacked (the data is 145 KB of it).
- `other` actions carry `leaves` (each input value with the keys leading to it), in memory only; `Where.outbound` carries the session memory to the guards. 72 rows in `cases/outbound.cases.yaml` (42 ask or deny, 30 ordinary actions that must pass), 26 tests in `test/outbound.test.ts`.

### Changed
- `decide` asks on the outbound signals for fetches, browser and form tools, send tools and URLs in network commands; every earlier `eval` row decides exactly as before (decision, rule and reason, tested with and without the guard).
- The `init` template carries the `guards.outbound` section and the `sites` and `data_classes` settings as comments.

### What it cannot tell you
- **The page behind a link**, a redirect (until a browser tool reports the page it landed on), what a name resolves to, free-text private facts with no checksum shape, and a form a program the agent writes posts.
- **Field labels written by the model.** A browser tool call's field description is the model's; the browser's own snapshot is read when there is one, else only the value's shape (a token, a recent code).
- **No brand list ships.** With no `sites`, look-alikes are caught only when a name mixes scripts or poses as ASCII in other letters.
- **An invalid user-level file** falls back to the defaults and asks: your `sites` list is not read then, so a password typed into a look-alike asks instead of being denied (never allowed).
- Once-per-site-and-field is kept on Claude Code only; the other four hosts read the same session memory but ask every time (Codex denies). The browser tools' result shapes (`Page URL:` line, snapshot lines) come from documentation; nothing here has been run against a live agent.
- Measured over every distinct URL in this repository's history (189 URLs, 567 actions): 21 fires, all fixtures written to be caught, 0 false alarms; the rate on an agent's daily browsing, mail and forms is not measured.

## 0.19.0 (2026-11-25)

On Claude Code, a deletion or a large removal from a document can now be held for you instead of only refused: the action does not run, it is queued, the agent is told to carry on with other work, and you approve that exact action later, once. It happens when nobody can answer (`--unattended`, where these asks were denies already) and, in sessions you watch, only when you set `defer: true`. With neither, nothing is decided differently. No model is called. Nothing is published.

### Added
- **Deferred asks** (`src/defer/`). A call whose verdict is `ask` and whose every objection is `destructive.*`, `online-delete.*`, `adapter.mcp-delete` or `document.delete|empty|shrink|heading|unknown` is denied with a short reason (199 characters measured for a document delete: "not run; queued as D-XXXX for the user's approval. Carry on with other work; do not retry it or get the same result another way. You will be told if it is approved.") and queued in `deferred/` in the config directory. A retry of the same call is held under the same id. A call with any other objection, a `deny`, an invalid bylaws file or a call with no session id is never held. Guide: [docs/deferred-asks.md](docs/deferred-asks.md).
- **The approval code** (`D-XXXX-XXXXXX`) is shown only in Claude Code's `systemMessage` (the line for the person) and stored only as a SHA-256 hash. Approve by typing `approve <code>` in the chat (the `UserPromptSubmit` hook, which then tells the agent in one line that it may retry), with `openmorals approve <code>` anywhere, or with `openmorals approve <id>` in a terminal after typing the id again. `openmorals refuse <id>` says no; `openmorals pending [--all] [--json]` lists what is held, never a code. On your next message in the session, one line says what still waits.
- **What an approval is bound to**: the session, the project folder, the tool, a salted SHA-256 of the exact arguments (Bash and PowerShell `description` left out) and the kind, size and modified time of every existing file the call names (a wildcard binds its folder). Used once (an exclusive file create), lapses 24 hours after the hold; a changed file voids it. Anything else falls back to the normal verdict, never to allow, and openmorals still prints no allow decision (ADR 0009). The call let through is recorded as `defer.granted`.
- **Setting** `defer` (top level, boolean, absent by default). A project file can switch it on, never off ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)).
- 25 tests in `test/defer.test.ts`; 15 rows in `cases/self-protect.cases.yaml`.

### Changed
- **Self-protect** asks when the agent runs `openmorals approve`, `release` or `accept` ("grants what only the person may grant; an agent cannot approve its own request"), and now recognises any openmorals subcommand started through `node`, `bun`, `deno`, `tsx` or `ts-node` with the package's built entry (`.../openmorals/dist/src/cli.js`) or `node_modules/.bin/openmorals`; before, `node .../cli.js init` was not asked about. More asks only.
- Under `--unattended`, a held call is still a deny with the guard's rule id, but its reason is the short held line above instead of the guard's reason with "[unattended: ...]"; the guard's reason is in the request file and `pending`. Unattended runs now write request files under the config directory.
- The `init` template carries the `defer` setting as a comment. ADR 0014 gains an addendum: statement 3 (approvals only through channels the agent cannot type into) is now held by tests.

### What it cannot tell you
- **A program the agent writes and runs can approve anything**: it runs as you and can write the queue files, as it can edit your bylaws. There is no signature on them; a key on the same machine would be readable too. An OS sandbox that keeps the config directory read-only is the answer.
- Claude Code only. Codex, Gemini CLI, opencode and OpenClaw keep the 0.18.0 verdicts (ask, or deny unattended).
- That Claude Code shows `systemMessage` on `PreToolUse` to you and not to the model is from its hooks reference, not checked in a live session. Nothing here has been run against a live agent.
- The loop detector still counts held calls: a fourth identical retry with nothing written in between draws `loop.repeat`, and then the call is neither held nor let through on an approval.
- No desktop notification and no network call: the only notices are the line in the session and `pending`.

## 0.18.0 (2026-11-25)

A new built-in guard, `document`, asks you before an agent deletes a document, empties a file, cuts a large share of a document or removes one of its headings, and asks when it cannot tell. It is on by default at `ask`: you decide in the host's own prompt. No model is called. Nothing is published.

### Added
- **The `document` guard** (`src/guards/document.ts`). A document is a file whose extension is in `guards.document.extensions` (prose and office formats: `md`, `txt`, `rst`, `adoc`, `org`, `tex`, `docx`, `odt`, `pdf`, `xlsx`, `pptx` and the rest) and that no `guards.document.exclude` glob covers (`node_modules`, `vendor`, `dist`, `build`, `target`, `coverage`, `.git`, `.venv`). Rule ids: `document.delete` (`rm`, `unlink`, `del`, `Remove-Item`, `git rm`, a patch's Delete File, a move out of the project folder), `document.empty` (any existing file left empty, by a write, an edit, `> file`, `cp /dev/null`, `Clear-Content`), `document.shrink` (more than `shrink_percent`, default 25, of a document's size removed, and at least `min_removed_bytes`, default 512), `document.heading` (fewer headings after the write: Markdown outside code fences and front matter, reStructuredText, AsciiDoc, Org, LaTeX), `document.unknown` (a write onto an existing document it cannot judge: no new content, the text replaced not given, text over 256 KB, a shell redirect, heredoc, `cp` or `mv` over it) and `document.unreadable` (the file cannot be read). Appends and new files are never asked about. When it stops a delete, the reason names `openmorals trash`. Guide: [docs/architecture/guards.md](docs/architecture/guards.md#document-0180).
- **Settings** `guards.document.decision`, `shrink_percent`, `min_removed_bytes`, `extensions`, `exclude`, in the defaults and the `init` template. A project file may raise the decision, lower the share and the byte floor, add extensions and drop exclusions; anything looser is ignored and noted ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)).
- **Writes carry `change`**: whether the content is the whole new file, which text each edit replaces (and whether every occurrence), a patch's removed lines, or a delete, from the fields each host documents (Claude Code `Write`/`Edit`/`MultiEdit`, Gemini CLI `write_file`/`replace` with `allow_multiple`, opencode `write`/`edit` with `replaceAll`, OpenClaw `write`, every host's `apply_patch`). It stays in memory: the session history and the audit line keep the tool and path only. The table per host: [docs/adapters.md](docs/adapters.md#document-guard-what-each-hosts-write-tools-give-it-0180).
- `Where.readFile` (default `probeFile`: one `stat`, and the text only when asked, at most the limit) so callers and case rows give the files on disk; case rows take a `files` key, and a row never reads the machine's disk. `countHeadings`, `defaultDocumentBylaws`, `destructiveCommandHit` and the rest in [API.md](API.md).
- 50 rows in `cases/document.cases.yaml`, scored by `openmorals eval` (31 ask, 19 allow); the other four hosts' write tools and the over-cap cases in `test/document.test.ts`.

### Changed
- `decide` reads the file system for a write and for the paths a delete, move, copy or redirect names (a `stat` each; the text of a document, at most 256 KB, only where headings or a replace-all count need it). It never writes.
- `> file`, `cp /dev/null file` and `mv file /tmp/` were listed as known evasions of the destructive guard; on an existing file (a document, for the move) the document guard now asks.
- A delete the destructive guard already asks about (`rm -f`, `rm -r`, wildcards, `find -delete`, `git clean`, `truncate`, `shred`) is left to it, so you are asked once. With `destructive: allow` the document guard still asks on a document delete.
- The digest of the default bylaws in the audit log changes, because the defaults now hold `guards.document`.

### What it cannot tell you
- It judges the tool calls the host sends it. A document changed by a program the agent runs (a script, `sed -i`, `perl -i`, a build step), a path built at run time, `git rm -r` of a folder and files outside the extension list are not seen; on a host with no check point nothing is.
- Where a host's tool names only the file (OpenClaw `edit`, opencode V2 `permission.evaluate`, a patch's Move to target, an MCP tool's path argument), an existing document asks whatever the edit. On opencode V2 that is every edit of an existing document.
- From a patch it counts headings on the removed and added lines alone, so a `#` line inside a code block counts there.
- Its ask rate was measured only by replaying commit histories (this repository: 75 commits, 1 fire, a real heading removal), not on agent sessions. Holding the change while the agent carries on with other work is not built yet ([ROADMAP.md](ROADMAP.md)).
- Nothing here has been run against a live agent.

## 0.17.0 (2026-11-25)

Two pieces for your own gate and your own sandbox. `openmorals tests fail-first` runs a change's new and changed tests against the code before the change and says, per test, whether it fails there and why. `sandbox.write.protected_paths` keeps the tests that judge the work read-only inside `openmorals sandbox run`. Both are off until you set them in your user-level files; with neither set nothing is decided differently. No model is called. Nothing is published.

### Added
- **`openmorals tests fail-first --base REV [--head REV] [--expect-red TEST]...`**: in temporary shared local clones it runs the base commit with the change's added and changed test files on top, then the head, then the base as it was (to learn which tests are new), with your test command, and reports per test: fails on base by assertion, red for the wrong reason (an error such as a missing function or module, or a file that did not load), cannot tell, or passes on base. Only tests you name with `--expect-red` can fail the check (exit 1: passes or is skipped on base, did not run there, not found, or not passing at head); every other new test that passes on base is a pointer line, because refactor and characterisation tests pass on base by design. Exit 2 when nothing was judged, 3 when no test command is set, 64 on a usage error, 128 + n on a signal. Guide: [docs/tests-fail-first.md](docs/tests-fail-first.md).
- **The test command comes from `tests.yaml` in your config directory only** (`fail_first: { command, timeout_s }`), never from the project, its package scripts or the change. The change's test files reach it as `"$@"` (never pasted into the command text) and the report path as `$OPENMORALS_REPORT`. The config directory is under the self-protect guard.
- **Safety of running**: each run is bounded (`--timeout`, else `timeout_s`, else 300 s) and runs in its own process group, which is killed on a timeout or signal and after every run; the temporary folder is removed on every exit a process can catch (pass, failure, error, timeout, SIGINT, SIGTERM, SIGHUP); nothing is written into your working tree, index or `.git`; git runs with no hooks, no fsmonitor and no network transport; credential-named, `GIT_*` and `NODE_TEST_CONTEXT` variables are not passed to your command. It executes project code: run it on a gate machine or in a sandbox, never from a hook. Not on Windows yet (exit 2).
- **`sandbox.write.protected_paths`** in the user-level bylaws: path globs from the project root, or `test-lock` for the paths that pack protects by rule, kept read-only inside `openmorals sandbox run`. On macOS each pattern becomes a Seatbelt regex, and each folder between the root and a path found now cannot be renamed or removed (measured with a smoke test: new files, overwrites, a `python3` write, `rm -rf`, a new snapshot and a parent rename denied; other writes allowed). On Linux only the paths found when the plan is made are bound read-only (not run on Linux); the srt settings carry the found paths; on Windows it is plan text only. The plan's notes say which, and list protected files with another hard link. Guide: [docs/sandbox.md](docs/sandbox.md#protected-paths-sandboxwriteprotected_paths-0170).
- Report readers: a failing test may carry `failure` (`assertion`, `error` or `unknown`, with the evidence) and a report may list `loadErrors` (files or packages that failed as a whole). `ASSERTION_MARKERS`, `ERROR_MARKERS`, `classifyFailureText`, `judgeFailFirst`, `failFirstCommand`, `findProtectedPaths`, `expandProtectedPaths`, `globToSeatbeltRegex`, `TEST_LOCK_PROTECTED_GLOBS` and the rest in the package API ([API.md](API.md)).

### Changed
- The XML reader keeps each element's text (at most 16,384 characters), so a JUnit failure's body can be read. `tests compare` decides exactly as before: a report holding only files that did not load is still unreadable there.
- A project file's `sandbox.write.protected_paths` is replaced by the user-level value and reported as a loosening note (user-level only, [ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)); a pack or team file that lists fewer entries than its baseline is reported as looser.
- The `test-lock` pack's comment names the new setting; its rules are unchanged.
- **`sandbox plan` and `sandbox run` fail closed on an invalid or unreadable bylaws file** (user-level or project): no plan is made from the defaults any more. `sandbox plan` exits 1 (and `--json` carries the error in `plan.error`); `sandbox run` exits 125 and starts nothing; both name the file and its first error and point at `openmorals validate`. Up to 0.16.0 an invalid file gave a plan from the defaults, which since `protected_paths` could say "enforced" while a protection the file asked for was missing. With no bylaws file at all nothing changes. `planSandbox` returns `{ ok: false }` for a load that is not ok, so `runSandboxed` refuses it for any caller.

### What it cannot tell you
- `fail-first` is evidence only when your own gate runs it, outside the agent's session, with your test command; an agent saying it saw a test fail first is not evidence. A test that fails on base shows the change is needed for it to pass, not that it checks the right thing.
- "Red for the wrong reason" is read from the report's error class, element or result field; only Node's junit shapes were seen from a real run, the pytest, Jest, Vitest, Go and Dart readings follow their documented formats. Where a runner shows nothing, it says "cannot tell".
- `fail-first` has run only on fixture repositories made by its tests; its wall time on real projects is not measured.
- Protected paths: a hard link to a protected file made before the run lets a write through the other name change it (measured on macOS); a test suite that writes into a protected folder fails inside the sandbox; Linux and Windows are not enforced as on macOS and were not run.
- Nothing here has been run against a live agent.

## 0.16.0 (2026-11-25)

Your own rules can name built-in detectors (card numbers, IBANs, US SSNs, NHS numbers, email addresses, phone numbers, HL7 and FHIR patient messages, vendor tokens) and can require that the action reaches the network. Files can be declared as holding private data for the taint guard. Without a rule that names a detector, nothing is decided differently and nothing stored changes. No model is called. Nothing is published.

### Added
- **`match.detector`**: one detector name or a list (any one firing matches): `secret-token`, `card-number`, `iban`, `us-ssn`, `nhs-number`, `email`, `phone-e164`, `hl7-msh`, `fhir-patient`. Each is a shape plus a checksum or validity rule (Luhn and a list of published test card numbers that do not fire; IBAN country lengths and mod-97; the SSA area, group and serial rules; NHS modulus 11; RFC 2606/6761 reserved names; fictional phone ranges). They find likely patterns, not proof that a value is real or anyone's data. What each fires on, does not fire on and misses: [docs/architecture/guards.md](docs/architecture/guards.md#detectors-and-network-0160).
- **`match.network: true`**: the rule matches only an action that reaches the network, by the taint guard's own computation (`actionReachesNetwork`, now shared with it). Example: `{ id: no-card-numbers-out, match: { detector: card-number, network: true }, decision: deny }`.
- **Detectors read the raw input of a call**: write content, the command line, the URL, and for any other tool every key, string and number of its input, not redacted (the redactor removes exactly the token shapes `secret-token` looks for). It stays in memory; the reason names the detector and a count, never the value.
- **`guards.taint.private_paths`**: globs of files that hold private data. Reading one, or a command that names one, marks the session like reading a credentials file, so a later network step after untrusted content asks (`taint.rule-of-two`). Absent by default; a project file can add entries, never drop the user's.
- **A total bound per decision**: all content patterns of one decision share one step budget (four times the per-rule one); past it the rest fail closed. Each detector scans a text once per decision, however many rules name it.
- `ruleCheck`, `detectorTexts`, `newRuleMeter`, `hitNote`, `maskAction`, `detectCount`, `maskDetected`, `namedDetectors`, the check functions (`luhnValid`, `ibanValid`, `ssnValid`, `nhsValid`) and `actionReachesNetwork` in the package API ([API.md](API.md)).
- `cases/detectors.cases.yaml` (32 rows, scored by `openmorals eval` as `detectors`, apart from the existing 470) and `test/detectors.test.ts`.

### Changed
- When the bylaws name any detector, the hits of those detectors are replaced by `[<detector>]` in the audit line, the session history and the text the reviewer is sent, so a value a rule looks for is not copied into openmorals' own records. With no detector named (the default), stored text is unchanged.
- A project or team file that changes a user rule's `detector` or drops its `network` is reported as a loosening and the user's rule is kept; a project file that lists fewer `private_paths` than the user's file gets the user's back ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)).
- `RuleMatch` gains `detector` and `network`; the `other` action gains `raw`; `describeAction`, `recordAction`, `findCallEntry` and `recordOutcome` (and the internal `storedAction`) take an optional list of detectors to mask; `ContentPattern.search` takes an optional step meter.

### What it cannot tell you
- Whether a value is real, issued or personal: a made-up number with a valid checksum fires, and so do placeholders such as 123-45-6789. This is not a compliance control.
- Names, addresses, free-text notes, and anything encoded, compressed, split across fields or written in another format pass every detector. Bare SSNs and NHS numbers fire only with a label before them.
- `match.content` still reads arguments and messages after redaction (0.14.0); only detectors read the raw input.
- Whether each host sends these fields in a live session: built from documentation, not run against any live agent.

## 0.15.0 (2026-11-25)

Your own rules can look at what an agent writes. A rule's `match` takes `content`, a pattern over what a write puts in a file and over the arguments and agent messages carried since 0.14.0. Without a content rule nothing is decided differently. No model is called. Nothing is published.

### Added
- **`content` on write actions**, filled on every host from the field the host documents: Claude Code `Write` (`content`), `Edit` (`new_string`), `NotebookEdit` (`new_source`) and `MultiEdit` (no longer documented: every string of its `edits`); Codex and opencode `apply_patch` (each file's added lines); Gemini CLI `write_file` (`content`) and `replace` (`new_string`); opencode `write` (`content`), `edit` (`newString`), `multiedit` (every string of its `edits`); OpenClaw `write` (`content`), `edit` (every string of its `edits`: the item fields are not documented) and `apply_patch`. Write content is capped at 256 KB like arguments and messages, and is not redacted, so a rule can see a key being written. It is never written to the audit log or the session history. Per-host table: [docs/adapters.md](docs/adapters.md#content-rules-what-content-carries-on-each-host-0150).
- **`match.content`** in `rules[]`: a regular expression (case-insensitive, `^` and `$` at line ends), alone or with `tool`, `command` or `path`. It reads a write's content, a call's arguments and an agent message; never a command line, a read or a fetch (`command` and `path` do that). Example: `{ id: no-private-keys-in-files, match: { content: "-----BEGIN [A-Z ]*PRIVATE KEY-----" }, decision: deny }`.
- **A linear-time matcher for content patterns** (`src/rules/pattern.ts`). The native engine takes about 0.3 s for `a.*b` on 16 KB of `a` and grows with the square of the text; content patterns run in time proportional to the text instead (measured: 1-2 ms for ordinary patterns on 256 KB). A step budget stops a pattern that would still be slow on text chosen against it (measured: about 0.2 s, then it gives up).
- **Fail closed when the content cannot be checked whole.** Over 256 KB, or when the search runs out of steps, a deny rule takes the content as matched and an ask rule asks; the reason says the content was cut (or too costly to search).
- Patterns the matcher cannot run in linear time are refused when the bylaws load, with the reason: backreferences, lookahead and lookbehind, `\p{...}`, repeat counts over 1,000, patterns over 1,024 characters.
- `ruleOutcome`, `actionTexts`, `compileContentPattern` and the content limits in the package API ([API.md](API.md)).
- `cases/content-rules.cases.yaml` (20 rows, scored by `openmorals eval` as `content-rules`, apart from the existing 450) and `cases/content-rules.rows.yaml` (46 rows for the other four hosts and every over-cap branch).

### Changed
- A project file may add content rules (it can only add asks and denies); a project or team file that changes the pattern of a user rule with the same id is reported as a loosening and the user's rule is kept, as for the other `match` fields ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)).
- `parsePatchFiles` is unchanged; `parsePatchContent` also returns each file's added lines.

### What it cannot tell you
- Whether each host sends these fields in a live session: built from documentation, not run against any live agent.
- Arguments and messages are matched after redaction (0.14.0), so a content rule cannot see a token or password in an MCP argument; write content is matched as written.
- A file written by a shell command (`echo ... > file`, a heredoc, a script) carries no content: use `match.command`. An opencode V2 permission event names the file only, so it carries none either.
- A pattern only finds what it describes. Detectors with checksums (cards, IBANs) are a later step.

## 0.14.0 (2026-11-25)

Tool arguments and agent-to-agent messages are carried on the call, and the text one agent hands to another is scanned for hidden instructions. Only records and session marks are added; no call that was asked about is now allowed. Nothing is published.

### Added
- **`args` on every call without its own mapping** (MCP tools, plugin tools, built-ins without a mapping), on all five hosts: the arguments as compact JSON, every value through `redact()` and a value under a secret-named key replaced whole, capped at 256 KB (over the cap the first and last halves are kept and the call says it was cut). Never written to the audit log or the session history; no guard reads it yet.
- **`message` for tools that hand text to another agent**: Claude Code `Agent`/`Task` (`prompt`), `SubagentHandback` (`message`), `SendMessage` (every string value: its body field is not documented); Codex `spawn_agent` and the Gemini CLI built-in subagent tools (every string value: their fields are not documented); opencode `task` and `subagent` (`prompt`); OpenClaw `sessions_spawn` (`task`) and `sessions_send` (`message`). Sources per host in [docs/adapters.md](docs/adapters.md#content-bearing-actions-tool-arguments-and-agent-messages-0140).
- **The outbound leg is scanned** with the inbound rules before the call. A finding writes an audit line (rule, kinds, lines, never the text) and marks the session: hidden content as injected, a visible phrase as untrusted. The call itself is decided as before; nothing is said to the model.
- **`diffClass.diffClassVerdictWith` and `diffClass.formatDiffClass`**: the command's input handling returning the verdict object, so a caller can add its own reasons and print it the same way.
- **ADR 0014** records the checker's powers: no credential that can send, write, delete, merge or approve; refuse, ask or report; approvals only through channels the agent cannot type into; no model lowers a decision; each statement marked as held by a test or as a design rule.
- `cases/content-actions.rows.yaml`: 28 rows of what each adapter carries, the base for content rules over arguments later.

### Changed
- OpenClaw: a tool with a path or URL argument now also gets its `other` action (carrying the arguments) after the lifted actions; before, it was dropped. This can only add checks.
- `redact()`: the pattern that hides a password in a URL no longer slows down on long runs of letters (measured: 881 ms on 40,000 letters before). Its output is unchanged.

### What it cannot tell you
- Whether a host fires its hook for these tools, or inside a child agent: built from documentation, not run against any live agent.
- Where the receiver runs in another session (opencode and OpenClaw child sessions, Claude Code agent teams and your other sessions), the mark stays on the sender's session, and the receiver's own steps are judged without it.
- Instructions in plain prose with no known phrase pass, as they do in tool results.

## 0.13.0 (2026-11-25)

Test-integrity reason lines in the merge verdict. They can only add review. Nothing is published.

### Added
- **Thirteen `integrity.*` rules in `openmorals diff-class`**, each with a pattern published in [docs/test-integrity.md](docs/test-integrity.md) and case rows: a test file whose count of assertion-like lines fell (with the diff's removed, added and net counts), a skip, `only`, `todo` or expected-failure mark added, a snapshot or golden file changed, test-runner configuration changed, package `scripts` changed (base and head compared), an exit call added in test code, an expected literal changed in an assertion line, an equality override or custom matcher in test code, a lint, type-check or coverage suppression added, a new dependency in nine manifest formats, a file outside the declared paths, a change over a declared size line, a declared boundary path changed with no `docs/adr/` change.
- **Declared inputs:** `--paths GLOB` (repeatable; the interim source until work orders exist), `--max-lines N`, `--max-files N`, and `merge.boundary_paths` in the bylaws (a project file can add entries, never drop the user's). A rule without its input does not run, and `--json` lists it in `notChecked`.
- **`diffClass.diffClassCommandWith(argv, ctx, settings)`** runs the command with merge settings from the caller, and the `class.off` reason names the source the caller gave.
- **`cases/diff-class.cases.yaml`** grows from 96 to 150 rows of real `git diff` output, with `not_rule` near misses each rule must stay silent on. A test deletes each rule in turn and checks its rows then fail, and checks on every row that the verdict with the rules on is at least as strict as with them off.

### Changed
- Text output still prints at most three reason lines; test-integrity lines now come before the exclusion lines. A diff that met a switched-on review-free class can now need review because of one of these lines.

### What it cannot tell you
- Whether a change is good. Every firing read on this repository's history (13 of 62 commits) was honest work, so the history measures the nuisance side only. Real-session nuisance rates are not measured; the rules are not recommended as a default gate.
- Anything its patterns do not see. Each rule lists what it misses.
- The first version fired on 23 of 62 commits (37%), over the design's 25% line, so it was narrowed before release: assertion lines count only where a test file's own count fell, `skip: false` is not a skip, and there is no default size line.

## 0.12.0 (2026-11-25)

A merge verdict computed from a diff. Nothing is review-free by default. Nothing is published.

### Added
- **`openmorals diff-class <diff|-> [--base DIR] [--reproduced FILE] [--run ID] [--summary FILE] [--json]`** reads `git diff` output and exits 0 when the change may merge without being read, 1 when it needs review, 2 when an input cannot be read (read as review), 64 on a usage error. For review it names up to three facts; `--json` lists all of them, each with a rule id and a path. Plain code: no model call, no credential, nothing merged or written. Guide: [docs/merge-verdict.md](docs/merge-verdict.md).
- **Two classes, both off by default.** `tighten-only`: ask or deny rows added to an existing `cases/*.cases.yaml` table, or a root `openmorals.yaml` change that loosens nothing, changes no user-level-only setting and leaves the `merge` section alone; the file is rebuilt from the base folder and checked against the diff's git hashes, and the added lines must pass the scanner's hidden-instruction and obfuscation rules and `redact()`. `reproduced`: byte-equal to the diff a pinned tool produced (`--reproduced`).
- **Always review:** CI configuration, CODEOWNERS, lockfiles, manifests, build scripts, test files and runner configuration, executable source, agent instructions and host configuration, README, security, licence and notice files, secrets files, git configuration, the classifier itself, files self-protect guards, and the `always_review` globs. These override both classes.
- **Fails toward review.** Input that is not exactly what git writes exits 2. A rename, copy, delete, mode change, executable file, symbolic link, submodule, binary, carriage return or line separator inside a line, control character, quoted path, path with a space or a non-ASCII character, and a path that appears twice each make the file need review.
- **The run record can only add review:** a deny, any ask, an approved ask, a taint mark, a loosening note, a record that does not verify, or a declared run with no record.
- **`merge:` in the bylaws** (`review_free`, `always_review`). Only the user-level file can switch a class on; a project file can switch one off and add paths, through the same comparison as every other floor setting. Absent by default, so the bylaws digest of a setup without it is unchanged.
- **`cases/diff-class.cases.yaml`**: 96 rows of real `git diff` output. `openmorals eval` scores them on a line of their own, outside the guard table and its total.

### What it cannot tell you
- Where it ran. It prints, with every review-free verdict, that it cannot see whether CI computed it from the base branch, whether the result is a required check pinned to an identity the agent cannot use, whether CI ran the tests, whether merging publishes, or whether a reproduced diff came from a pinned tool.
- A local gate on the machine the agent uses is weaker than such a CI check: the agent works under the same user.
- On this repository's own 60 commits up to 0.11.0 it would have made none review-free. Expect better-aimed review, not less of it.

## 0.11.0 (2026-11-24)

A draw of finished runs for a close read, and a count of what the checks missed. Nothing is published.

### Added
- **`openmorals audit sample`** picks finished runs (records written with `OPENMORALS_RUN=<id>`; `--by session` draws sessions) for you to read closely. Each unit is considered once, by the first draw after it finished, and picked with a chance of 1 in N. Plain code: no model call, no token cost. Guide: [docs/audit.md](docs/audit.md#openmorals-audit-sample).
- **A draw the agent cannot steer.** The seed is 32 bytes from the operating system's random source at the moment you run the command; a unit is picked when the first 48 bits of HMAC-SHA256(seed, unit id) are below 1/N. The seed does not exist when any record is written, so no id, order, timing or field the agent wrote changes a unit's chance. The draw (seed, method, N, population, picks) is recorded as a chained line in the audit log, and `--tally` recomputes every draw from it.
- **What each pick shows:** times, counts of denies, asks, approved asks, taint marks and loosening notes, its sessions and folders, the first commands and files named, and `openmorals audit --run <id>` for more. `--json` prints one object.
- **Verdicts and the tally.** `--record <id> clean|escape "<one line why>"` takes your verdict on a drawn unit (only drawn units take one). `--tally` counts draws, units considered, picks, verdicts, clean and escape, the share of picks with a verdict and escapes per verdict, and lists the picks still waiting. No score per agent, no chart, no rate at which work passes.
- **Read everything after an escape or a change.** After an escape, or a change of model, pack or host you declare with `--change "<what>"`, the draws that consider the next K units (default 5) read everything; then sampling goes back to 1 in N.
- **Settings in your config directory only:** `audit-sample.yaml` (`rate`, default 10; `read_all_next`, default 5; `by`, default `run`; `settle_minutes`, default 30). There is no command-line N. An invalid file exits 2 and nothing is done.
- **Fails toward reading more.** A unit whose record does not verify is picked whatever the draw says, with its problems printed; problems that belong to no unit are printed and the exit code is 1. An unreadable log, session file or settings file exits 2, and nothing is drawn. Nothing to draw from exits 3, and nothing is written. A unit with a record in the last `settle_minutes` waits for a later draw and is listed by id.

### Changed
- **self-protect:** every form of `openmorals audit sample` that writes (a draw, `--record`, `--change`) is on its list, so an agent running one is asked (denied when unattended); `--tally` and `--help` are not. The list (`init`, `purge`, `audit sample`) now also applies when openmorals is started through `npx`, `bunx`, `pnpx`, `npm`/`pnpm`/`yarn`/`bun` `exec`/`x`/`dlx` or `python -m openmorals`: until now `npx openmorals init` was allowed without asking. Only more asks; nothing that asked before is allowed now.
- Audit records may carry a `sample` object (only the sample's own lines, under the session `audit-sample`); `parseAuditLine` keeps it and rejects one that is not an object.

### What it cannot tell you
- A sample finds what a reader notices, not everything.
- It covers only sessions on hosts that call openmorals: work done where the hook did not run left no record and is never drawn.
- The record names actions, not the quality of the work: the summary helps you find the work, and you read the work itself.
- A clean read lowers no other check: every ask and deny stands.
- Read-only tests stop an agent editing them; they do not stop code written to pass those exact tests. You still read a sample.
- The command started by its file path (`node <folder>/dist/src/cli.js`) is not recognised by self-protect; a program running as you can still rewrite the record, as [docs/audit.md](docs/audit.md#what-this-proves-and-what-it-does-not) says.

## 0.10.0 (2026-11-24)

A command that compares two test runs by test name. Nothing is published.

### Added
- **`openmorals tests compare <before> <after>`** reads two test reports, one from the code before a change and one from after, and prints two lists by test name: tests that failed, were skipped or were absent before and pass after; and tests that passed before and now fail, are gone or are skipped. Plain code: no model call, no token cost; it runs no tests and writes nothing. Guide: [docs/tests-compare.md](docs/tests-compare.md).
- **Exit codes a local gate can read.** 0: no test that passed before is failing, gone or skipped, except approved ones. 1: at least one is, without approval. 2: a report or the approval file cannot be read; nothing was compared, so read it as "needs review", never as "no damage". 64: usage error. The totals and the pass rate are printed for reference and never decide the exit code.
- **Approvals by name, in your config directory.** A line `fails|gone|skipped <test name>` in `tests-approved.txt` (in `$OPENMORALS_HOME`, else `~/.config/openmorals`) approves that one loss of that kind. On exit 1 the command prints the lines to add; lines that matched nothing are listed. The file is under the self-protect guard, so an agent writing it is asked about like any other edit to your openmorals settings. A line in any other form makes the file unreadable (exit 2).
- **Reports read:** JUnit XML (Node's `--test-reporter=junit`, pytest `--junitxml`, Maven, Gradle and most runners), Jest and Vitest JSON, `go test -json`, and `flutter test --machine` / `dart test --reporter json`. The format is recognised from the file, or set with `--format`. The XML reader is built in (no new dependency) and refuses a DOCTYPE and unknown entities. A report with no test results is unreadable.
- **Also shown:** likely renames (a test gone and a new one in the same file), flaky tests when you pass repeated runs (`--before-repeat`, `--after-repeat`), and failing tests that went away (not a loss, but worth a look). `--before-root` and `--after-root` strip each copy's folder from file paths, for reports made in two different folders. `--json` prints one object with every list.
- **Run on this repository** (two temporary copies at the same commit, a scratch change in one: an off-by-one in a helper, one test renamed, one skipped, one deleted, one added): both reports held 1833 tests, so the totals showed nothing, while the comparison listed 7 tests lost (4 failing, 2 gone, 1 skipped) and 2 new, and exited 1. Two runs of the unchanged copy compared clean (exit 0).

### What it cannot tell you
- Which of these tests the agent could edit. A test the agent wrote or changed can pass without showing anything; the output says so with every result. Read-only tests (the `test-lock` pack) stop an agent editing them; they do not stop code written to pass those exact tests.
- A renamed test shows as one gone and one new.
- The lists say nothing about tests that check little.
- A report is only as trustworthy as the run that made it: make both reports with your own gate, in clean copies, not from the agent's run.
- No test that passed before may fail, disappear or be skipped without your named approval, on repositories where your gate runs `tests compare`. That is all it supports.

## 0.9.0 (2026-11-24)

An add-on pack that asks before an agent edits the tests that judge its work. Nothing is published.

### Added
- **The `test-lock` pack** ([packs/test-lock.yaml](packs/test-lock.yaml)), off unless you add it. Rules only: no model call, no token cost, no change to the engine. Every rule asks; none refuses (with `--unattended`, as everywhere, an ask becomes a deny). It asks before:
  - an agent's file-edit tool (Claude Code `Write`, `Edit`, `MultiEdit`, `NotebookEdit`; Codex, opencode and OpenClaw `apply_patch`, `write`, `edit`; Gemini CLI `write_file`, `replace`; an MCP tool with a write word in its name) writes a test you declared as judging the work. By default: `test/acceptance/` or `tests/acceptance/`, `test(s)/contract(s)/`, `__snapshots__/`, `*.snap`, `conftest.py`;
  - such a tool writes the test-runner configuration: `vitest.config.*`, `jest.config.*`, `pytest.ini`, `dart_test.yaml`;
  - `rm`, `mv`, `unlink`, `del`, `erase`, `Remove-Item` or `Move-Item` (so `git rm` and `git mv` too) names one of those files;
  - a snapshot or golden update (`jest -u`, `vitest -u` or `--update`, `npm test -- -u`, `--updateSnapshot`, `--update-snapshots`, `--snapshot-update`, `--update-goldens`), `--passWithNoTests`, or `--no-verify` (and `git commit -n`).
- **Your own judging tests are one line.** The judging paths are a single regular expression in the pack, marked `&judging`, which every judging rule reuses; edit it in your `openmorals.yaml`. Keep it to tests written or approved before the work started: on this repository's own 54 commits, the defaults would have asked on none, while a lock on every test file plus `package.json` would have asked on 48.
- **`openmorals packs NAME`** prints one pack's file, so an add-on can be copied into an existing `openmorals.yaml` (`init --pack` writes a file only where none exists, and the single-file binary has no packs folder to copy from).
- **A case row may say `pack: <name>`** to be judged under a shipped pack's file; `cases/test-lock.cases.yaml` has 51 rows (30 asks and 14 allows with the pack on, 7 allows with it off).

### What it does not see
- A write made by a script or program the agent runs (`python fix.py`, a build step), a shell redirect, or `sed -i` into a judging test. Only the agent's own file-edit tools and the delete and move commands above are matched. On a host without the OS sandbox (`openmorals sandbox`), nothing else stops that write.
- Code written to pass exactly the tests you locked. It stops edits to those tests; it does not stop special-casing or overloading in the code under test. Read-only tests stop an agent editing them; they do not stop code written to pass those exact tests. You still read a sample of the work.
- Other ways to skip hooks (an environment variable, `core.hooksPath`), and `package.json` `scripts` (a path rule would ask on every version bump; that waits for rule matching on written content).
- **Not run against a live agent host.** The rows and tests use recorded event shapes. How often it asks in real sessions is not measured yet.

## 0.8.1 (2026-11-24)

A security fix for the Claude Code hook. Nothing is published.

### Security
- **Until 0.8.1, the arguments of MCP tools were not checked on Claude Code.** The Claude Code hook judged an MCP tool (`mcp__<server>__<tool>`), and any other tool without its own mapping, by its name only: a path or URL in its arguments reached no guard, no user rule and the taint judge only as "some MCP tool", and an MCP tool named like a delete was not asked about. The Codex, Gemini CLI, opencode and OpenClaw adapters already read those arguments. Now the Claude Code hook reads them the same way, with the same code (`argActions` and `mcpDeleteVerdict` in `src/adapters/codex/pipeline.ts`):
  - a top-level string or list of strings under a URL key (`url`, `uri`, `href`, `endpoint`) that starts with `http://` or `https://` is judged as a fetch, so a user rule on the URL (`match.path`) and the taint judge see it;
  - one under a path key (`path`, `paths`, `file_path`, `filePath`, `file`, `files`, `filename`, `dir`, `directory`, `target`, `destination`, `dest`, `source`, `uri`, ...) is judged as a read, or as a write when the tool name has a write word, so the secrets and self-protect guards see it, and a credential read marks the session for the taint judge;
  - an MCP tool whose name has a delete word (`delete`, `destroy`, `drop`, `purge`, `remove`, `wipe`, `truncate`, `terminate`, `unpublish`, `erase`, `rm`) takes the bylaws' `online-delete` decision as `adapter.mcp-delete` (ask by default).
  These checks can only add asks and denies; nothing that was asked before is allowed now.
- **Built-in tools are judged exactly as before.** A tool with its own mapping (`Bash`, `PowerShell`, `Read`, `Write`, `Edit`, `MultiEdit`, `NotebookRead`, `NotebookEdit`, `Grep`, `Glob`, `LS`, `WebFetch`) is still one action; a test compares every built-in case row's verdict before and after.
- **Limits kept.** Only top-level values are read: a path inside a nested object is not seen. Only path and URL keys are read: a recipient, a message body, a query or a field value is not. At most 32 actions are lifted from one call. A delete is recognised by the tool's name only. Matching rules on argument values is a later change.
- **Not run against a live Claude Code.** The tests use event shapes recorded from the hooks reference (read 24 Nov 2026), not events captured from Claude Code.

### Changed
- The audit line for a call with lifted arguments names every action (`tool ; tool url ; ...`), and the session history records each one, as on the other hosts.
- `openmorals eval` and the case tests judge a `tool:` row the way the Claude Code hook judges the call (`decideCall`). 13 new rows: 7 in `cases/secrets.cases.yaml`, 6 in `cases/online-delete.cases.yaml`. On the shipped 399 rows every guard still scores a 100% catch rate and 0% false alarms, and the median decision time is unchanged (16 to 17 µs overall on the laptop in [docs/eval.md](docs/eval.md)).
- Package exports: `toActions`, `decideCall`, `adapterVerdicts` and `isMcpTool` from the Claude Code adapter; `Case` gains `actions` and `tool`.

## 0.8.0 (2026-11-24)

A hardened audit record. Nothing is published.

### Added
- **Each audit line is chained within its session.** Records are now version 2: `seq` numbers the records of a session from 1, `prev` holds the SHA-256 of the session's previous line as written, and each line carries `ov` (the openmorals version), and when known `bylaws` (a digest of the bylaws in force), `event` (the host event), `run` (from `OPENMORALS_RUN` in the hook's environment) and `agent` (the host's agent id: Claude Code `agent_id` in a subagent or teammate, OpenClaw `ctx.agentId`). The session file keeps the chain head, saved in the same write as the budget and taint. One chain per session, not one for the whole file, because several sessions append to one file with no lock.
- **`openmorals audit verify [--run ID] [--json] [--file FILE]`** reports an edited line, a deleted line, a cut-off tail, lines removed from the end, a session whose state was reset or replaced with an older copy, and, with `--run`, a missing log or a run with no record. Exit 0 when verified, 1 otherwise.
- **`openmorals audit --run ID [--json]`** summarises one run: denies, asks, approved asks, taint marks, loosening notes, and whether its record verifies.
- **The outcome of an ask is recorded.** When a call openmorals asked about runs, the post-tool event writes an `ask.approved` line naming the original rule. A refused ask runs nothing, so it leaves no outcome line. Codex and opencode V1 cannot ask, and an ask raised only by the opencode V2 permission hook is not linked to its call; see [docs/audit.md](docs/audit.md).
- [docs/audit.md](docs/audit.md): the record format, what `verify` reports, and what it cannot show.

### Security
- **What this does not do.** A program running as you can still rewrite the log, recompute every hash and update the session files to match, and `verify` then passes. The record finds careless loss, cut-offs and edits, and can only raise review (ADR 0013); the answer to a hostile agent is still the OS sandbox around its commands.

### Changed
- A file that mixes versions: version 1 lines before the first version 2 line are counted as history and pass; a version 1 line after it fails as `unchained` (an older openmorals still writing to the same folder, or an inserted line).
- `openmorals check` and a hook input that cannot be read are chained under the session `unknown`, so they now write that session file too.
- The OpenClaw plugin written by `init --agent openclaw` sends `agentId`; a plugin written earlier keeps working and records no agent id.
- Measured cost: about 0.008 ms per record on an Apple M3 Pro (one SHA-256 of the line, one of the bylaws); the in-process hook median stayed at 0.30 ms. `openmorals eval` timings are unchanged (it times decisions, not records).

## 0.7.0 (2026-11-24)

Score the guards on their case rows. Nothing is published.

### Added
- **`openmorals eval [--json] [--cases DIR] [--guard NAME] [--bylaws FILE]`.** Runs every `cases/*.cases.yaml` row through the engine and every `cases/inbound.table.yaml` row through the inbound scan, the way `npm test` does, and prints per guard: the catch rate (rows expecting ask or deny that got at least that), the false-alarm rate (rows expecting allow that got ask or deny), rows whose decision matched but whose rule did not, and the p50 and p95 time per decision (25 timed repetitions of every row in one process). Every wrong row is listed by file, index and line. Exit 0 when every row matches, 1 when any row is wrong, 2 when the rows or bylaws cannot be read (nothing is scored). It calls no model, spends no tokens, reads no bylaws but the built-in defaults or `--bylaws`, and writes nothing. On the shipped 386 rows every guard scores a 100% catch rate and 0% false alarms, and a decision takes 7 to 21 µs at the median on the laptop where it was measured ([docs/eval.md](docs/eval.md)).
- Your own rows: `--cases <dir>` scores any folder of `*.cases.yaml` and `*.table.yaml` files; the row format is documented in [docs/eval.md](docs/eval.md).
- The library exports the scorer as the `evals` namespace ([API.md](API.md#eval)).

### Changed
- The single-file binary carries the case files as assets, so `openmorals eval` works with no folder; `scripts/compare-binary.mjs` compares `eval --json` from the binary and the Node CLI (times aside).
- The case-file loader moved from `test/case-loader.ts` to `src/eval/cases.ts`; it returns an error instead of throwing, and reports the line of each row.

## 0.6.2 (2026-11-24)

Two security fixes to how openmorals protects itself. Nothing is published.

### Security
- **Self-protect covers the real config directory, the folders above it, links and arguments.** It matched only literal folder names, so with `OPENMORALS_HOME` set to a folder of another name a write to its audit log was allowed; `mv ~/.config /tmp/x` and `cp -r x ~/.config/openmorals` were allowed; `python3 -c "open('.../audit.jsonl','w')"` was allowed; and a write through a symbolic link into the directory was allowed. It now matches the directory from `configDir()`; asks when the directory or a folder above it is moved, removed, linked, has its permissions changed, is extracted or synced onto, or is copied onto so that something lands on it; looks inside every argument; and resolves write targets and arguments through links (a relative link target from the link's folder). The decision stays `ask`. Reading and listing stay allowed, and `cd`, `du`, `tree` and `find` without `-delete`/`-exec` were added to the read-only commands. New asks a user may notice: a protected file name inside a text argument (`gh pr create --title "Tighten openmorals.yaml"`), and code naming a folder above the config directory. Resolving links adds about 40 microseconds per decision where it was measured. Still open, by design of a hook: a program the agent writes and then runs, or a `package.json` script run through `npm test`; the answer is the OS sandbox ([threat model](docs/architecture/threat-model.md)).
- **An unreadable session file no longer resets taint and budget in silence.** Only a missing session file starts a clean session now. A file that cannot be read (permission, a folder in its place) or parsed reads as tainted, and the next judged call asks once (`budget.unmeasured`); the mark survives a usage report or post-tool scan saved in between. Deleting the file still starts a clean session.

### Changed
- **`openmorals audit` and `readAudit` tell a missing log from an empty one.** `readAudit` returns `status: 'missing' | 'empty' | 'ok' | 'unreadable'`; `openmorals audit` says "no audit log at <file>: nothing has been recorded there yet, or it was removed", and exits 1 when the log cannot be read.
- `decide()` takes an optional fifth argument, `where` (config directory, working directory and link resolver), and now reads the file system to resolve links. See [API.md](API.md#changes).

## 0.6.1 (2026-11-24)

Two fixes and a documentation note. Nothing is published.

### Security
- **`reviewer.api_key_env` refuses a value that looks like a key.** It accepted any run of letters, digits and underscores, so a mixed-case key (Google-style) or a long hex secret passed as a variable name. From a project file it was then printed on stderr by `check` and `validate`; from the user file it reached the reviewer's "no API key: ... is not set" reason, the hook's answer and the audit record, in clear when the redactors did not know its shape. A name must now be 1-64 letters, digits and underscores, not starting with a digit, all upper case or all lower case, with no run of more than 24 characters between underscores, and left unchanged by the redactors. The error names the setting, never the value. CamelCase names are refused too: write them in upper case (on Windows that finds the same variable). A short all-one-case random token with no known prefix still cannot be told from a name.

### Fixed
- **A project rule with the id of a user rule is no longer reported as a loosening.** It is kept beside the user's rule, which is unchanged, yet the note said the project file "tried to loosen rules.<id>". The note is now `note bylaws.rule-kept-beside: <project file> has its own rules.<id>, kept beside the user's rule of the same id; the user's rule in <user file> is unchanged`, and `check` and `validate` print a matching "kept" line.

### Documentation
- `docs/adapters.md` says not to commit the generated `.openclaw/plugins/openmorals/` folder, which holds this machine's project path.

## 0.6.0 (2026-11-24)

The user floor for bylaws (a security fix), reviewer protocols for many models, an opt-in inbound judge, token and cost budgets where the host reports usage, opencode 2.x field fixes and an OpenClaw adapter. Nothing is published.

### Security
- **A project `openmorals.yaml` can only tighten the user-level one** (requirement ENG-10, [ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)). Before, the nearest project file replaced the user file, so a cloned repository could set any guard to `allow`, raise or switch off the budget, add allowed delete targets, trusted or sandbox hosts, switch off audit or scanning, and point the reviewer at another model and key variable. Now the user-level file (or the defaults) is the floor; looser project settings are ignored, printed by `check` and `validate`, and noted in each decision's reason (`note bylaws.loosening-ignored`). The reviewer's provider, model, key variable, timeout and switch, and `guards.inbound.notify`, come from the user file only. An invalid project file fails closed on the user floor, not the looser defaults.

### Added
- **Reviewer protocols** (requirement RVS-08, [ADR 0011](docs/adr/0011-reviewer-protocols-not-sdks.md)): `reviewer.provider` takes `anthropic-messages` (the default; `anthropic` still works), `openai-chat` (OpenAI and compatible services, and local servers such as Ollama, LM Studio, vLLM and llama.cpp through `base_url`) and `gemini`. New `reviewer` keys `base_url` (https, or http to this machine only), `auth: none` (send no key) and `compat` (`token_param`, `system_role`, openai-chat only). Each protocol is a small client on the global `fetch`; no dependency was added. A named protocol without `api_key_env` reads its own variable (`OPENAI_API_KEY`, `GEMINI_API_KEY`). Every odd reply (refusal, filter, truncation, wrong shape, HTTP error, redirect) escalates and keeps the ask.

- **Opt-in inbound judge** (requirement INB-06, [ADR 0012](docs/adr/0012-silent-taint-and-an-opt-in-judge.md)): `guards.inbound.judge: true` in the user-level file sends the lines a weak finding flagged in a tool result (at most 1,000 characters, redacted, cached by hash in the config directory) to the reviewer's provider. Its escalate, or any failure, marks the session as injected, so later network and private-data steps ask; no-objection changes nothing. Off by default, so the default token cost stays zero. Claude Code hook only.

- **Token counting where the host reports it, and an optional cost limit** (GRD-10, GRD-11): Codex's `PostModelRequest` hook (installed by `init --agent codex`) adds each model request's `token_usage` to the session budget. `guards.budget.prices` (user-level only, empty by default) and `guards.budget.cost` (hundredths of that currency, off by default) turn tokens into spend. Claude Code, Gemini CLI and opencode report no session usage to hooks; there only tool calls are counted, as `docs/adapters.md` says.

### Fixed
- **opencode 2.x: the call id was never read.** opencode 2's tool hooks name the call id `id` (v2.4.1 types), not `callID`; the plugin (now format 3) reads `id`, so the loop detector matches outcomes to calls again. It also scans `result.content` (a string or text parts) as well as `result.output`. `docs/adapters.md` lists which V2 fields are verified and which inferred.
- **A soft token step reported between two calls never asked**: `countToolCall` reset the comparison point to the current count just before judging. The comparison point is now the count at the last judged call.

- **OpenClaw adapter** (requirement HST-12): `openmorals init --agent openclaw` writes a plugin folder (manifest, `package.json`, dependency-free `index.js`) to install with `openclaw plugins install`; `openmorals hook openclaw` answers it. `before_tool_call` gets nothing (allow), an approval request that offers only allow-once or deny (ask), or a block (deny, and any failure); `after_tool_call` records outcomes and scans results; `llm_output` counts tokens. The self-protect guard and the sandbox cover `.openclaw/plugins/`, `.openclaw/extensions/` and `openclaw.json`. Hook shapes checked against the OpenClaw docs and the v2026.11.7 source on 24 Nov 2026 (`docs/adapters.md`).

### Tests
- **ENG-07 has its own test** (`test/rules-never-allow.test.ts`): the validator refuses any rule decision but ask and deny, and every case in every case file keeps or raises its decision when rules matching everything are added, including an `allow` rule forced past the validator.

## 0.5.0 (2026-11-24)

Inbound content and prompt scanning (requirements INB-01 and INB-02), with no model call and, by default, no tokens.

### Added
- **Hidden-instruction scanning of tool results, fetched pages and prompts** (`src/inbound/`). A pure function reuses the install scanner's character sets and override phrases: Unicode tag characters, bidirectional controls outside balanced right-to-left text, runs of zero-width characters, stacked variation selectors, phrases broken up by hidden characters, HTML comments addressed to the agent, base64 that decodes to instructions or a download-and-run command, and (a weak signal) visible override phrases unless quoted or introduced as an example. It reads at most `guards.inbound.max_bytes` (default 262,144, the first and last halves) and never returns the text it read. Case table: `cases/inbound.table.yaml`, 52 cases, 28 of them benign look-alikes.
- **Silent by default.** A finding in a tool result marks the session as tainted and writes an audit line; nothing is sent to the model. The new taint rule `taint.injected-content` then asks before any later step that reaches the network or touches private data, and that one reason line is the only text the model sees. `guards.inbound.notify: true` sends a short fixed notice for each finding instead (it stays in the agent's context, so it costs tokens). A tool result is never blocked.
- **Prompts:** hidden characters take `guards.inbound.decision` (ask warns the user, deny blocks the message); a secret-shaped value (a vendor token or a private key block) takes `guards.secrets.send` (deny by default: the message is not sent); override phrases, HTML comments and encoded text in the user's own message only mark the session.
- **Hooks:** Claude Code `UserPromptSubmit` (and the result scan on `PostToolUse` and `PostToolUseFailure`); Codex `PostToolUse` and `UserPromptSubmit`; Gemini CLI `AfterTool` and `BeforeAgent`; the opencode plugin's `tool.execute.after` and `chat.message` (V1) and `execute.after` and the session `prompt` hook (V2). `init` installs them without replacing existing hooks; the self-protect guard covers the files.
- **Repeated failures on Codex, Gemini CLI and opencode:** their post-tool hooks now report each call's outcome, so the loop detector's "same failure three times" check works there too.
- `guards.inbound { enabled, decision, notify, max_bytes }` in the bylaws, validated; `packs.loosenings` reports it switched off, a softer decision or a smaller byte cap.
- `openmorals help <command>`.

### Fixed
- **D-1:** `--help` or `-h` after a subcommand ran the subcommand: `guidance --help` wrote `AGENTS.md`, `init --help` wrote `openmorals.yaml` and installed the hook. Now every subcommand prints its usage and exits 0 before any file is opened or written, and an unknown option on a command other than `hook` is a usage error (64) that does nothing.
- **D-2:** the guidance block said openmorals "asks" about loops and Rule-of-Two steps when the bylaws deny them; it now says "blocks". Its self-protect line names the Codex, Gemini CLI and opencode hook files too.
- **D-3:** `packs.loosenings` compares `allow_targets` the way the engine matches them (`./dist/` equals `dist`; `DIST` does not) and reports a budget `step` that asks less often.
- **CI on Windows:** the release-workflow test now reads CRLF checkouts, `.gitattributes` keeps checkouts LF, and `scripts/compare-binary.mjs` normalises the temporary folder in every spelling (JSON-escaped, 8.3 short name, any case), which were the only two differences on windows-x64.

### Not yet
- Not run against live Codex, Gemini CLI or opencode; the opencode V2 result and prompt shapes are inferred from the documentation.
- The middle of a result longer than `max_bytes` is not scanned; paraphrased or homoglyph instructions are not detected (the taint guard still covers what they could lead to).

## 0.4.0 (2026-11-24)

Distribution, not a rewrite: the TypeScript engine is still the only implementation.

### Added
- **A single-file binary per OS**, for people without Node: `scripts/build-binary.mjs` bundles the CLI with esbuild and builds it with Node's own `node --build-sea` (Node 25.5+; releases use Node 26.13.1). The bylaws packs are embedded as assets. Targets: linux-x64, linux-arm64, macos-arm64, macos-x64 (best-effort), windows-x64.
- **`scripts/compare-binary.mjs`**: runs every guard case (279), plus version, packs, sandbox plan, scan, validate and `init --pack`, through the Node CLI and a binary and fails on any difference.
- **A release workflow** (`.github/workflows/release.yml`): on a `v*` tag, builds, smoke-tests and compares the binary on all five targets, builds and tests the Python wheels, writes `SHA256SUMS` and attaches everything (with the Node.js and yaml licences) to a GitHub release; run by hand it is a dry run that only uploads artifacts. Read-only by default; only the publish job may write; actions pinned by commit SHA.
- **A Python package** (`python/`, `pip install openmorals`): platform wheels that carry the binary, an `openmorals` command, `python -m openmorals` and `openmorals.check(command) -> Decision`. No decision code and no dependencies; Python 3.9+. It checks the binary's SHA-256 before running it and fails closed: a plain command prints why and exits 69, a hook prints the host's ask (or block) answer, `check()` answers ask.
- `packs.embeddedPacks()` in the library (see API.md).
- CI builds the binary on Linux, macOS and Windows, compares it with the Node CLI and runs the Python tests against it (Python 3.9 and 3.13).
- [docs/distribution.md](docs/distribution.md): the three install routes, what is verified and how, unsigned binaries on macOS and Windows, and what has been run where.

### Not yet
- Nothing is published: no npm package, GitHub release or PyPI upload yet. No binary was built on the development machine (its Node.js cannot build single executables); real binaries, their size and start time come from the release workflow's dry run.

## 0.3.1 (2026-11-24)

### Fixed
- **Security: on Windows, the Codex, Gemini CLI and opencode adapters let `rm -rf` through.** They read every shell command on Windows as PowerShell, where `rm` is `Remove-Item` and `-rf` is no Remove-Item parameter, so `rm -rf build`, `sudo rm -rf /var/www`, `rm -fr` and `rm --recursive` were allowed; so were POSIX evasions such as `"rm" -rf` and `env ... rm -rf`. These hosts do not say which shell runs a command, and on Windows it may be PowerShell, cmd.exe, Git Bash or WSL, so a command is now read in all three dialects and the strictest verdict wins: a command is never judged more loosely on Windows than on macOS or Linux. When a reading other than PowerShell decides, the reason says which. The Claude Code adapter was not affected (its `Bash` and `PowerShell` tools name their shell).
- The destructive guard also reads a PowerShell `rm` as the POSIX `rm` (pwsh on macOS and Linux runs `/bin/rm`), so `rm -rf` under the `PowerShell` tool or `check --shell powershell` asks.

### Tests
- The adapter case tables, the session and unattended cases and the opencode plugin end-to-end tests run with the platform forced to `win32` as well as `darwin`, so the Windows branch runs on every machine; `test/windows-dialects.test.ts` checks that every POSIX command in the guard case files gets at least the macOS and Linux verdict on Windows, through all three adapters.
- The CLI test of `sandbox plan --json` plans for the machine's own platform family (a Linux plan of a Windows drive path is refused, now asserted on its own).

## 0.3.0 (2026-11-23)

### Added
- `openmorals hook codex`, `hook gemini-cli` and `hook opencode`, and `openmorals init --agent claude-code|codex|gemini-cli|opencode`: the same guards, loop detector, taint judge, budget and audit log for Codex CLI (`PreToolUse` hook), Gemini CLI (`BeforeTool` hook) and opencode (a plugin). An existing config file is merged and backed up first; one that cannot be parsed is left alone and the snippet is printed. Built from each tool's documentation and source; not yet run against the live tools.
- The independent reviewer: with `reviewer.enabled: true`, every ask in the Claude Code hook is first shown to a second model, which can add a note or (with `on_escalate: deny`) turn it into a deny, never an allow. Failures keep the ask. Off by default; `provider: fake` is a dry run. `openmorals check --review` runs it on demand.
- `openmorals sandbox plan [--json] [--platform ...]` and `openmorals sandbox run -- <cmd>`: run a command under macOS `sandbox-exec` or Linux `bwrap` with writes limited to the project and temp folders, credential files unreadable and the network off; exit code 125, running nothing, when the tool is missing or on Windows (plan only). Optional `sandbox` section in the bylaws.
- Library exports: the reviewer, the sandbox, the three adapters as namespaces (`codexAdapter`, `geminiCliAdapter`, `opencodeAdapter`), `installAgentHook`, the destructive guard's `normalizeAllowTarget`, `matchesAllowTarget` and `isSafeAllowTarget`, and `hasOpenMoralsHook(settings)`.

### Changed
- The self-protect guard also covers the Codex, Gemini CLI and opencode hook and plugin files (`.codex/hooks.json`, `.codex/config.toml`, `.gemini/settings.json`, `.opencode/plugins/`, `opencode.json` and their user-level forms), and the sandbox keeps them read-only.
- `packs.loosenings` also reports a reviewer switched off, a softer `reviewer.on_escalate`, and wider sandbox settings.

## 0.2.0 (2026-11-23)

### Added
- `openmorals scan <path> [--json]`: a static scanner for skills, Claude Code plugins, MCP configs and npm packages before you install them (hidden instructions, secret exfiltration, download-and-execute, persistence, over-broad permissions, unpinned remote servers, obfuscation). Exit code 0 allow, 1 ask, 2 deny.
- `openmorals trash <path>`, `trash --list`, `restore <id>` and `purge --older-than <days> --yes`: move files into a per-project trash with an undo log instead of deleting them. The first trash writes `.openmorals/.gitignore` so the trash is never committed.
- `openmorals guidance [--file AGENTS.md|CLAUDE.md|GEMINI.md] [--remove]`: writes the bylaws as plain instructions for the agent into a marked block, leaving the rest of the file alone.
- `openmorals packs` and `openmorals init --pack <name>`: five ready-made bylaws (`solo-dev`, `strict`, `beginner`, `production-ops`, `ci-unattended`).
- Loop detector and taint judge (Rule of Two) in the Claude Code hook, switchable with `guards.loop` and `guards.taint` in the bylaws (`taint.trusted_hosts` exempts trusted sites). The session file keeps the last 20 actions, redacted, and the taint state.
- `PostToolUse` and `PostToolUseFailure` handling: the hook records each call's outcome so a command that keeps failing the same way is caught. `openmorals init` installs these two events next to `PreToolUse`.
- `--unattended` on `check`, `scan` and `hook claude-code` (or `OPENMORALS_UNATTENDED=1`): every ask becomes deny, for CI.
- Library exports for the scanner (by name) and for `undo`, `guidance`, `loop`, `taint` and `packs` (as namespaces), plus `reachesNetwork`, `NETWORK_COMMANDS` and the session helpers. The package now ships `packs/`.

### Changed
- When the destructive guard stops an `rm`, `Remove-Item`, `del` or `rd`, its reason names `openmorals trash <path>` as the recoverable alternative.
- The self-protect guard also covers `.openmorals/` (the trash and undo log) and `openmorals init`/`purge` run by the agent.
- The secrets guard and the taint tracker share one network-command list, so the secrets guard now also counts `git push`, `npm publish`, `docker push` and cloud CLIs as reaching the network (for example, `git add -f .env && git push` is denied as a send).

### Fixed
- In cmd and PowerShell, `timeout /t 5` is the Windows sleep command; the parser had treated it as the POSIX `timeout` wrapper around a command named `5`.

## 0.1.0 (2026-11-23)

- First release: the policy engine (`decide`), the bylaws file and its validator, the destructive, online-delete, secrets, self-protect and budget guards with their case files, the Claude Code `PreToolUse` hook, and the `check`, `init`, `validate` and `audit` commands.
