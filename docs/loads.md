# openmorals loads: what each agent would load here

**Built (0.66.0), Preview.** A read-only report of what each coding agent would load in this project and for you: its instruction files, its skills and its memory files. It writes nothing, and no agent is run.

```sh
openmorals loads
openmorals loads --agent claude-code --agent codex
openmorals loads --json
```

## What it prints

For each agent in the table, one line that names it and says "not checked in a live run" (or "checked in a live run", when a recorded run has checked that agent's row; none has yet) and the day its documentation was read. Then, where something was found:

- **Instructions:** the instruction files it would read here, each with its level (`project`, or `user` for a file under your home folder, shown as `~/`) and its size in bytes. A file that is only read because another imports it (`@AGENTS.md` in `CLAUDE.md`) says so.
- **Skills:** each skill it would load, by name and folder.
- **Memory:** its memory files, by name and size only. A memory file is never opened, so what it says never appears in the report.
- **Links on the way:** a file or folder that is a link is shown with where it points and is not looked into.

Then three lists across all agents:

- **Loads in every project:** your user-level instruction files and skills, with the agents that read each one. They reach every session of that agent, whatever the project.
- **Read twice:** one skill name in two folders that one agent reads (for example `.agents/skills/review` and `.claude/skills/review`, both read by Cursor). The two copies can differ.
- **Not read:** files that are there and that an agent does not read, with why: `AGENTS.md` beside a `CLAUDE.md` that does not import it (Claude Code), or a second file where an agent reads only the first one it finds.

`--json` prints the same as one JSON object (`LoadsReport` in [API.md](../API.md#openmorals-loads-and-loadsreport-preview-0660)).

## Where the facts come from

One table, `src/hosts/folders.ts`, holds for each of 24 agents the files and folders its own documentation names: instruction files, skill folders, sub-agent and command folders, memory folders. Each row names the pages it was taken from and the day they were read (8 Dec 2026), and says whether a live run has checked it. No row has. The [learn guard](learn.md) reads the same table, so a folder added for one is added for the other; the guard keeps no folder list of its own.

Where an agent is also in the hook table of [host-settings.md](host-settings.md), it has the same id there.

## Limits

- **It writes nothing** and starts no agent.
- **Only the project folder itself** is read, not its parents or its sub-folders, though several agents also read instruction files there.
- **A link is never followed.** Each path is looked at part by part, so a linked `.claude` or `.agents/skills` is shown as a link and what is behind it is not listed.
- **Caps:** at most 1,000 entries are gone through in one folder, 500 memory files in one memory folder, three folders deep below a memory folder, and six below a `**` in an instruction path. A folder with more is named under "Stopped at the cap".
- **Exit code:** 0 the report was printed; 2 a folder could not be read (the report is printed, with each path under "Could not read"; when the project or home folder itself cannot be read, nothing is printed), so a folder it could not read is never shown as a folder with nothing in it; 64 usage error.

## What it does not show

- Anything a live run would show: every row is from documentation, and an agent's version may read other files.
- Settings that move an agent's folders or add file names: `CODEX_HOME`, an OpenClaw workspace or profile elsewhere, Gemini CLI's `context.fileName`, goose's `CONTEXT_FILE_NAMES`, the folders an agent is told to read in its settings.
- Skills inside plugins and extensions, system-wide folders (`/etc/codex/skills`), and what an agent keeps on a server (GitHub Copilot Memory).
- Sub-agent and command folders, prompt files and output styles: the learn guard watches them; this report lists skills only.
- Hooks and MCP servers.
