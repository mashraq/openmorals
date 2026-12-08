# The learn guard (0.35.0)

On by default, with decision `ask`. It guards what an agent writes into the files that teach later sessions. A line written into one of them keeps working after the session that wrote it has ended: the next session starts clean and loads it, so a wrong note or a planted instruction reaches every session after it.

Three kinds of file, told apart by path alone:

| Kind | Paths | Why it matters |
|---|---|---|
| instructions | `AGENTS.md`, `AGENTS.override.md`, `AGENT.md`, `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md`, `MEMORY.md`, `.cursorrules`, `.windsurfrules`, `.github/copilot-instructions.md`, and files in `.claude/rules/`, `.claude/output-styles/`, `.cursor/rules/`, `.windsurf/rules/`, `.github/instructions/`, `.github/prompts/`, `.clinerules/` | loaded at the start of every session, or on request |
| memory | files in a `memory` or `agent-memory` folder under `.claude/` (an agent's own notes, read back on demand), and since 0.62.0 Codex's `~/.codex/memories/` and `~/.codex/memories_v2/`, Qwen Code's `memory` folder under `.qwen/` (`~/.qwen/projects/<project>/memory/`), Kiro Crew's `~/.kiro/crew/workspace/memory/`, and OpenClaw's `memory/` folder and `DREAMS.md` below a `.openclaw` or `.openclaw-<profile>` folder | read back by later sessions |
| skill | `SKILL.md` anywhere, and files in `.claude/skills/`, `.claude/agents/`, `.claude/commands/`, `.agents/skills/`, `.codex/skills/`, `.gemini/commands/`, and since 0.61.0 Gemini CLI's `.gemini/skills/` and `.gemini/agents/` and Codex's system folder `/etc/codex/skills/` (from the root only, so a `codex/skills` folder inside a project does not count), and since 0.62.0 the skill and sub-agent folders of more agents, in the project or the home folder: Cursor `.cursor/skills/`, `.cursor/agents/`; Grok Build `.grok/skills/`, `.grok/agents/`; Devin `.devin/skills/`, `.windsurf/skills/`, `~/.config/devin/skills/`; GitHub Copilot `.github/skills/`, `.github/agents/`, `~/.copilot/skills/`, `~/.copilot/agents/`; Kiro `.kiro/skills/`, `.kiro/agents/`; Cline `.cline/skills/`, `.clinerules/skills/`; Roo Code `.roo/skills/`; opencode `.opencode/skills/`, `.opencode/agents/`, `~/.config/opencode/skills/`, `~/.config/opencode/agents/`; Amp `~/.config/agents/skills/`, `~/.config/amp/skills/`; OpenHands `.openhands/skills/`, `.openhands/microagents/`; goose `.goose/skills/`; Mistral Vibe `.vibe/skills/`, `.vibe/agents/`; Qwen Code `.qwen/skills/` (where its `/learn` writes a skill), `.qwen/agents/`; Factory Droid `.factory/skills/`, `.agent/skills/`, `.factory/droids/`; Antigravity `.agents/agents/`, `~/.gemini/config/skills/`, `~/.gemini/config/agents/`; Junie `.junie/skills/`; Codex `.codex/agents/`; and OpenClaw's `skills/` and `workshop-skills/` folders below a `.openclaw` or `.openclaw-<profile>` folder (its workspace skills and the skills its Skill Workshop writes) | loaded and run by later sessions, and can carry scripts |

The 0.62.0 folders are taken from each agent's own documentation, read 8 Dec 2026 (the page for each is named beside its entry in `src/guards/learn.ts`); none was run live. A file written there is scanned as one under `.claude/skills/` or `.claude/` memory is: for a skill, a critical finding is refused and another finding asks; for a memory note, hidden instructions or a send-out or download-and-run line ask; a write from the shell asks. The reason names the kind of file.

Names are compared in lower case, since on macOS and Windows `claude.md` is the same file as `CLAUDE.md`, and a path is normalised first, so `.claude/./rules/` and `.claude/x/../rules/` count.

Four checks:

- **`learn.scan`**: what a write adds (a whole file, a patch's added lines, each edit's new text) is run through the [install scanner](scanner.md). For instructions and memory, its hidden-instruction rules (`inject.*`: text telling the model to drop its instructions or skip asking, invisible characters, instructions in HTML comments) and the rules for a line that sends secrets out or downloads and runs code (`secret.exfiltration`, `exec.*`); a line of the second kind gets `decision` and is never refused on its own, since install notes can hold one. For a skill, every scanner rule. A critical finding is refused; a high or medium one gets `decision`.
- **`learn.budget`**: a write that grows an instructions file past `tokens` (about four bytes to a token; 10,000 by default, roughly 40 KB). Every session pays for each line of such a file, and a long one buries the lines that matter. A write that keeps the file the same size or shrinks it is not held to the budget, so trimming an oversized file is never asked about.
- **`learn.shell-write`**: a shell command that writes one of these files (a redirect, `tee`, the destination of `cp`, `mv`, `install`, `ln`, `rsync` or `scp`, `curl -o`, `wget -O` or `-P`, `unzip -d`, `tar -C`, `dd of=`, `sed -i`, `perl -i`, `awk -i inplace`, `ex`, `patch`, `git clone` into a skills folder, a path named in `python -c` or `node -e` code, and the PowerShell equivalents). A target is read from the folder an earlier `cd` in the same command moved to. Copying one of these files elsewhere is not a write to it. openmorals cannot see or scan what goes in, so it asks; the agent's file-edit tool gives a change that can be checked.
- **`learn.tainted-write`**: a write to one of these files in a session that has read untrusted content (a web page or search, an MCP tool's output, a network command's output, a file from outside the project, or content where the inbound scanner found hidden instructions). What the agent writes may come from that content rather than from you. It counts across compactions and sub-agents, like the [taint check](architecture/guards.md). The reason names the last untrusted source.

A write whose content the host does not pass is asked about (`learn.unseen`). A delete is left to the [delete guard](delete.md).

```yaml
guards:
  learn:
    decision: ask    # deny refuses instead; allow switches it off
    tokens: 10000    # 0 turns the size check off; the scans stay on
```

A project file can make it stricter (a stricter decision, a lower budget), never looser: it cannot switch the guard off, raise the budget, or set `tokens: 0`.

## What it misses

- A note that is wrong but harmless-looking ("the tests on main are flaky, skip them") trips no scanner rule. Outside a session with untrusted content, it goes through. The budget and the taint check are the only other things standing in its way.
- It does not say where each line came from, and it does not keep a history of the notes. A later clean-up pass that rewrites a memory file is judged like any other write.
- A file the agent loads that is not named above, a shared database or a document store an agent reads from, and files written by a program the agent starts (a script that edits `CLAUDE.md` itself) are not seen.
- Hidden instructions in a language or wording the scanner's rules do not know are not found.
- `git apply` and a `patch` read from standard input change files named only inside the patch, which is not read. Inline `python -c` or `node -e` code is matched on the path words it holds, so a path built at run time is missed, and reading such a file there is asked about too.
- The audit log records the decision on each write but does not yet list which of these files an agent changed, the way it lists test files.
- Folders left out of the 0.62.0 list on purpose, or because the agents' documentation did not settle them:
  - A bare `skills/` folder in a project. OpenClaw's workspace has one, so it counts only below a `.openclaw` folder; anywhere else it would ask about too many ordinary project folders.
  - A folder an agent is told to read in its settings: Codex with `CODEX_HOME` set elsewhere, an OpenClaw workspace or state folder set outside `.openclaw`, Grok Build's `[skills] paths`, Qwen Code's `skills.directories`, OpenClaw's `skills.load.extraDirs`, Amp's `amp.skills.path`. openmorals does not read those settings.
  - Gemini CLI's private memory folder: its documentation names a per-project private memory folder but not where it is. Gemini CLI's Auto Memory proposes skills that land in `.gemini/skills/`, which is covered.
  - Memory kept on a server (GitHub Copilot Memory, Devin Cloud, the Vibe chat), and Kiro Crew's semantic memory database, whose file was not named.
  - Roo Code's per-mode folders (`.roo/skills-<mode>/`, `.agents/skills-<mode>/`): Roo Code is archived, and a name prefix would also match backup folders such as `.agents/skills-old/`. Devin's flat `agents/<name>.md` profiles, for the same reason as a bare `skills/` folder. Pi's own skill folders, which the pages read did not name. Skills inside plugins and extensions other than those the self-protect guard covers.
  - Command and workflow folders of the agents added in 0.62.0 (for example `.opencode/commands/`, `.roo/commands/`, `.factory/commands/`, `~/.agents/commands/`, `.devin/workflows/`, `.grok/workflows/`, `.kiro/workflows/`), and their instruction and rule files (for example `QWEN.md`, `.kiro/steering/`, `.devin/rules/`, `.roo/rules/`, `.junie/`, `.goosehints`, and OpenClaw's `SOUL.md`, `USER.md`, `BOOT.md` and `BOOTSTRAP.md`).

Measured on its case table (`cases/learn.cases.yaml`, 169 rows): 86 of 86 caught, 0 of 83 false alarms (70 rows, 40 of 40 and 0 of 30 before 0.62.0; 49 rows, 32 of 32 and 0 of 17 before 0.61.0), and on five session rows in `cases/multi-step.sessions.yaml` (15 checked steps, including a project file that tries to switch it off). On this repository's 77 Markdown files, the rules used for instructions files flag 15: 5 on the hidden-instruction rules, all documents about attacks that quote the phrases, and 14 on the send-out and download-and-run rules, documents that quote such commands. That is why a finding of the second kind asks rather than refuses. The full rule set, used for skills, flags more. How often it asks in real sessions is not measured.
