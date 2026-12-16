# The reads guard: another project's Claude Code folder, and the OpenMorals store

**It is not a wall.** It asks when an agent reads another project's Claude Code folder or the OpenMorals store. Everything else an agent can read on your account, it still can.

Claude Code keeps every project's session transcripts and auto memory in one folder in your home folder, `~/.claude/projects/<key>/`, where `<key>` is made from the project's folder, and every project's typed prompts in one file, `~/.claude/history.jsonl` (Claude Code's pages on sessions, memory and the `.claude` folder, read 16 Dec 2026). Nothing but the key keeps one project's words out of another project's session: an agent working for one client can open another client's transcripts, the notes Claude Code kept for that project, or the prompts you typed there.

The `reads` guard is on by default. It has two rules: **`reads.other-project`**, below, and **`reads.store`**, for [the OpenMorals store](#the-openmorals-store). `reads.other-project` asks before an agent reads:

- a file or folder under `<config>/projects/<key>/` whose key is not this project's: transcripts (`*.jsonl`), sub-agent transcripts, `memory/` and anything else there;
- `<config>/history.jsonl`;
- the projects folder itself (`ls ~/.claude/projects`, a Grep or Glob over it), and a pattern in place of the key (`~/.claude/projects/*/memory`);
- a folder above the projects folder (`~/.claude`, the home folder, `/`) when the tool or command reads every file below it: Grep, Glob with `**`, `grep -r`, `find`, `tar`, `zip -r`, `cp -r`, `rsync -a`, `du` without `-s`, `ls -R`, `tree`, `rg` and `fd` with their hidden-folder flags (`rg --hidden`, `-u`, `--no-ignore`; `fd -H`, `-u`, `-I`).

`<config>` is `~/.claude`, and also `CLAUDE_CONFIG_DIR` when the hook's environment sets it.

It does not ask on:

- this project's own folder: its transcripts and its memory;
- a one-level look above it: `ls ~`, `ls ~/.claude`, `du -sh ~/.claude`, `cat ~/.claude/settings.json`;
- `rg` and `fd` over the home folder without their hidden-folder flags (`rg TODO ~`, `fd invoice ~`): they never enter `.claude`;
- a copy or unpack whose destination is the home folder (`rsync -a ./site/ ~/www/`, `tar -xzf site.tgz -C ~/www`): writing there is not reading every file in it.

A deny's reason says only that the call "reads another project's folder", never which one. An ask names the other project's key and this project's, so you can tell which project the agent reached for.

## How it tells this project from another

- **This project's key** comes from the folder that holds the session's transcript, which Claude Code's hook passes as `transcript_path`; else from `CLAUDE_CODE_PROJECT_DIR_NAME`; else from the folder the session started in. Never from the call's working folder, so a `cd` into another project does not make that project this one, and never by running git.
- **Memory follows the git repository**, so a session started in a subfolder loads the repository's memory. That key counts as this project's too. The repository's top is found with one look at `.git` in the start folder and each folder above it (a look at the entry only; git is never run, so a planted git setting cannot run anything).
- **No key, every project asks.** When there is no transcript path and no start folder (another agent's hook, `openmorals guard`), even this project's own folder asks. The reason says the key is not known and why.
- **Every word counts**, not a list of reading commands: the command's name, its arguments, an option's `=value` and a redirect's file. `~`, `$HOME`, `${HOME}` and `%USERPROFILE%` are expanded, a path is made absolute from the folder a `cd` before it moved to, `..` is folded, and links are resolved, so a link inside this project that points into another project's folder asks. `/proc/self/root/...` is read as the path it names. PowerShell and Windows paths are read the same way.
- A `file:` address fetched by a fetch tool is judged as a read.

## Settings

```yaml
guards:
  reads:
    cross_project_reads: ask   # the default; deny refuses instead; allow switches it off
    store_reads: ask           # the same for the OpenMorals store
```

Each key works alone: switching one off leaves the other on. They belong to this guard alone. Switching the `learn` guard off (`learn: { decision: allow }`) does not switch this off. A project file can make either stricter (`deny` over your `ask`), never looser: it cannot set `allow` over your `ask`. `openmorals packs add` merges it as a decision and keeps the stricter one.

## Why it is on by default

It ships on because a replay of an ordinary day in one project asks nothing. That replay, in `cases/multi-step.sessions.yaml`, runs 15 steps in two sessions through the real Claude Code hook: reading this project's memory and transcript, Grep and Glob in the project, `rg -n TODO ~`, `fd -e md . ~`, `ls ~`, `ls ~/.claude`, `git status`, `find .`, a read after the working folder moved into `src/`, and a second session started in `src/` that reads the repository's memory. The same day reaching into another project's folder asks at each of its five steps. Across the whole evaluation, 0 of 1,014 harmless rows ask. The store check changed two rows that were harmless before, `find ~/.config -name '*.json'` and `tar -czf backup.tgz ~/.config`: they now ask, by design, and stand as rows that expect it.

## The OpenMorals store

`openmorals-team store` keeps the skills and instructions of every domain in one folder, `<openmorals config>/store/`. The config folder is `$OPENMORALS_HOME` if set, else `%APPDATA%\openmorals` on Windows, else `$XDG_CONFIG_HOME/openmorals` or `~/.config/openmorals`. A session working for one domain could read every other domain's. **`reads.store`** asks before an agent:

- reads or lists anything in the store (`cat`, Read, `ls`, Grep, `rg`, `cp`, a `cd` and then a read, a link that points into it);
- reads every file below a folder above the store, the same way as above: `find ~/.config`, `tar -czf backup.tgz ~/.config`, `grep -r token ~/.config/openmorals`, a Glob with `**` over the config folder, and `rg token ~/.config`, since no hidden folder lies between `~/.config` and the store. With `OPENMORALS_HOME` set to a folder with no hidden folder in its path (`/srv/om`), `grep -r token /srv` asks too.

It does not ask on:

- **`store-record.json`**, beside the store in the config folder. It says which domain is placed in which project, and reading it is not asked about;
- other files in the config folder, such as your bylaws (the self-protect guard judges writes there), and a one-level `ls` of it;
- `rg` and `fd` over the home folder without their hidden-folder flags, since `.config` is hidden from them;
- a skill or instructions file that `store place` copied into this project: it is an ordinary project file.

A copy, archive or sync of the store (`cp -r`, `tar`, `zip`, `rsync`) asks under the self-protect guard first, which asks on any program that may change the OpenMorals folder.

A deny's reason says only that the call "reads the OpenMorals store".

`find ~/.config` and `tar` of `~/.config` asked about nothing before. They now ask by default, because they read the store. If you run them often and keep no store, `store_reads: allow` in your own bylaws switches this part off.

## What it misses

It sees the agent's own tool calls and the words of its shell commands. It does not see:

- what a program reads once started: a script, `find -exec`, `xargs`, a build tool, an editor;
- a path built inside code (`python -c` that joins a path, `os.listdir` of the home folder, then a loop);
- an MCP server's own reads: an MCP file tool is judged on the path argument it is given, not on what it does with it;
- what the host loads by itself: Claude Code loading this project's memory at the start, or a `CLAUDE.md` `@`-import of a file in another project's folder;
- copies: a file copied out of another project's folder earlier, by you or by anything else, is an ordinary file where it now lies. The same holds for the store: the copies `store place` has already put into other projects' folders (their `.claude/skills/` and the like) are ordinary files there, and an agent in one project can read a copy placed in another project like any other file;
- other places that hold more than one project's words: `~/.claude/file-history/`, `~/.claude/agent-memory/`, Codex's memory folder, another agent's own transcripts. Qwen Code's per-project folders are not covered, since its page does not say how a project's folder is named.

Known false alarms:

- In a git worktree (`.git` is a file), the session's own transcript is this project's, but the memory of the repository it belongs to asks: the worktree's link back to its repository is not followed.
- A key over 200 characters gets a hash Claude Code's pages do not name. From the transcript's folder it is read as written; from the start folder alone it is not known, and every project's folder asks.

Measured on its case table (`cases/reads.cases.yaml`, 107 rows): 66 of 66 caught (18 of them for the store; one is the worktree false alarm above, kept as a row so a change is seen), 0 of 41 false alarms (12 for the store); and on the two session replays above (16 harmless steps, 0 ask; 5 reaching steps, 5 ask). How often it asks in real sessions is not measured.
