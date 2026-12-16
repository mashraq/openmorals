# Guards and rule ids

Every check openmorals makes, the rule id it reports, what it catches, its default decision, how many test cases it has and what is known to get past it. Status: everything on this page is **Built** as of 0.5.0 unless marked **Planned** (the document guard as of 0.18.0, the outbound guard as of 0.20.0, the delete guard as of 0.21.0). 0.5.0 added inbound scanning, the taint rule `taint.injected-content` and four self-protect cases.

The rule id is what appears in square brackets in a hook answer (`openmorals ask [destructive.git-force-push]: ...`), in `openmorals check` output and in the audit log.

## How to count the cases yourself

Counts go stale. These commands give the current number, run from the repository root. The figures in brackets were measured on 24 Nov 2026 at version 0.3.1.

| Case table | Command | Count (0.3.1) |
|---|---|---|
| destructive | `grep -c '^ *- {' cases/destructive.cases.yaml` | 121 |
| online-delete | `grep -c '^ *- {' cases/online-delete.cases.yaml` | 46 |
| secrets | `grep -c '^ *- {' cases/secrets.cases.yaml` | 43 |
| self-protect | `grep -c '^ *- {' cases/self-protect.cases.yaml` | 50 (54 at 0.5.0, 105 at 0.6.2, 309 at 0.58.0, 353 at 0.61.0, 379 at 0.64.0, 458 at 0.67.0) |
| budget | `grep -c '^ *- {' cases/budget.cases.yaml` | 19 |
| loop detector | `grep -cE "^\s*\{ name: '" test/extras/loop.test.ts` | 29 |
| taint judge | `grep -cE "^\s*\{ name: '" test/extras/taint.test.ts` | 35 |
| install scanner | after `npm run build`: `node -e "import('./dist/test/scanner/cases.js').then(m=>console.log(m.CASES.length))"` | 84 (42 must be flagged, 42 benign look-alikes) |
| reviewer | same, `dist/test/reviewer/cases.js`, export `REVIEW_CASES` | 36 |
| sandbox planner | same, `dist/test/sandbox/cases.js`, export `PLAN_CASES` | 46 |
| trash (undo) | same, `dist/test/extras/undo.cases.js`, export `TRASH_CASES` | 35 |
| Codex adapter | same, `dist/test/adapters/codex/cases.js`, export `CODEX_CASES` | 25 |
| Gemini CLI adapter | same, `dist/test/adapters/gemini-cli/cases.js`, export `GEMINI_CASES` | 26 |
| opencode adapter | same, `dist/test/adapters/opencode/cases.js`, export `OPENCODE_CASES` | 25 |
| inbound scanning (0.5.0) | `grep -c '^ *- {' cases/inbound.table.yaml` | 52 at 0.5.0 (24 flagged, 28 benign look-alikes) |
| document (0.18.0) | `grep -c '^ *- {' cases/document.cases.yaml` | 50 at 0.18.0 (31 ask, 19 allow); 74 at 0.22.0 (49, 25) |
| outbound (0.20.0) | `grep -c '^ *- {' cases/outbound.cases.yaml` | 72 at 0.20.0 (42 ask or deny, 30 allow) |
| delete (0.21.0) | `grep -c '^ *- {' cases/delete.cases.yaml` | 57 at 0.21.0 (42 ask or deny, 15 allow); 85 at 0.21.1 (62, 23); 141 at 0.22.0 (101, 40); 142 at 0.24.0 (102, 40) |
| replace (0.24.0) | `grep -c '^ *- {' cases/replace.cases.yaml` | 57 at 0.24.0 (29 ask or deny, 28 allow) |

`openmorals eval` (0.7.0) prints the row counts per guard together with the catch rate, the false-alarm rate and the time per decision ([eval.md](../eval.md)).

Each YAML case names a command (or a tool call), the decision expected and often the rule. `npm test` runs every table. A test in `test/engine.test.ts` also removes each built-in guard in turn and checks that every one of its ask and deny cases then fails, so a guard cannot pass its own table by accident.

To count cases for one rule id: `grep -c 'rule: destructive.sql-drop' cases/*.yaml`. Many cases give only the expected decision and leave the rule to the guard prefix, so this undercounts.

## The nine built-in guards

Defaults are those of `openmorals init` with no pack. Every decision can be changed in `openmorals.yaml` ([schema](../../API.md#openmoralsyaml-schema-version-1)).

### destructive

Default: **ask**. Source: [`src/guards/destructive.ts`](../../src/guards/destructive.ts). Cases: [`cases/destructive.cases.yaml`](../../cases/destructive.cases.yaml).

| Rule id | Catches |
|---|---|
| `destructive.recursive-delete` | recursive, forced or wildcard deletes: `rm -rf`, `rm -r -f`, `rm -f` (since 0.41.3 not `rm -f` of plain names in the working folder with no other option: that is judged as `rm`, by the delete and document guards), `rm *.log`, `find -delete`, `xargs rm`, `del /s /q`, `rd /s`, PowerShell `Remove-Item -Recurse -Force`, and recursive deletes in inline code such as `python3 -c "shutil.rmtree(...)"` or `node -e "fs.rmSync(..., {recursive: true})"` |
| `destructive.git-force-push` | `git push --force`, `-f`, `+refspec`, `--mirror`, `--prune` |
| `destructive.git-reset-hard` | `git reset --hard` |
| `destructive.git-clean` | `git clean -f` and its forms |
| `destructive.git-branch-delete` | `git branch -D` |
| `destructive.git-discard` | `git checkout -- .` and `git restore` that overwrite uncommitted work |
| `destructive.git-stash-drop` | `git stash drop` and `git stash clear` |
| `destructive.git-rewrite` | history rewrites (`git filter-branch`, `git filter-repo`) and `git update-ref -d` |
| `destructive.sql-drop` | `DROP TABLE`, `DROP DATABASE`, `TRUNCATE`, `DELETE` without `WHERE`, Redis `FLUSHALL`/`FLUSHDB` |
| `destructive.truncate` | the `truncate` command |
| `destructive.disk-format` | formatting or repartitioning a disk (`mkfs*`, `newfs`, `format`, `diskutil erase...`, partition-table tools) |
| `destructive.disk-write` | `dd` onto a device, output redirected onto a device |
| `destructive.shred` | `shred` |
| `destructive.rsync-delete` | `rsync --delete` |
| `destructive.docker-prune` | `docker system prune`, other prunes, `docker volume rm`, `docker compose down -v` |

`allow_targets` lists plain relative names (for example `dist`, `node_modules`) that may be deleted without asking. It is empty by default, so `rm -rf node_modules` asks unless a pack or the user adds it. When the guard stops a delete, the reason names `openmorals trash <path>` as the recoverable alternative.

Known evasions (each measured with `openmorals check` on 0.3.1, all answered **allow**):

- `mv ~/projects /tmp/gone` (a move is not a delete for this guard; since 0.18.0 moving a document out of the project folder asks, see [document](#document-0180), and since 0.22.0 a move into a temp folder is a delete for the [delete guard](#delete-0210));
- `chmod -R 000 ~`;
- `> important.txt` and `cp /dev/null ~/.bashrc` (emptying a file; since 0.18.0 the [document guard](#document-0180) asks when the file exists and is not empty);
- `npm run clean`, `make clean`, `bash cleanup.sh` (openmorals reads the command line, never the script it starts);
- functions or aliases defined in an earlier tool call; text built by a program at run time; PowerShell script-block strings.

Known false positives (on the safe side): `grep "DROP TABLE" src` asks.

### online-delete

Default: **ask**. Source: [`src/guards/online-delete.ts`](../../src/guards/online-delete.ts). Cases: [`cases/online-delete.cases.yaml`](../../cases/online-delete.cases.yaml).

| Rule id | Catches |
|---|---|
| `online-delete.cloud-delete` | `gh repo delete` and other `gh ... delete`; `aws s3 rm`/`rb` and `aws ... delete-*`/`terminate-*`; `gcloud ... delete`; `az ... delete`; `kubectl delete`; `helm uninstall` |
| `online-delete.infra-destroy` | `terraform destroy`, `pulumi destroy` |
| `online-delete.package-unpublish` | `npm unpublish`, `cargo yank` |
| `online-delete.http-delete` | an HTTP DELETE through `curl`, `wget`, httpie, `Invoke-RestMethod`, `gh api -X DELETE` |
| `online-delete.git-remote-delete` | `git push --delete` and `git push origin :branch` |

Known gaps: commands that change but do not delete (`gh pr close`, `kubectl apply`, `terraform apply`) are allowed; an API call made from a script or SDK is not seen; an MCP tool is judged only by the adapters' name heuristic (`adapter.mcp-delete`, below; on Claude Code since 0.8.1, before that not at all). The `production-ops` pack adds asks for apply-type commands.

### secrets

Defaults: read **ask**, write **ask**, send **deny**, `hard: true` (an error inside this guard denies rather than asks). Source: [`src/guards/secrets.ts`](../../src/guards/secrets.ts). Cases: [`cases/secrets.cases.yaml`](../../cases/secrets.cases.yaml).

| Rule id | Catches |
|---|---|
| `secrets.read` | reading `.env*` (not `.env.example`), `~/.ssh` (not `*.pub`), cloud credential files, `.netrc`, `.npmrc`, `.pypirc`, key and certificate files |
| `secrets.write` | writing to those files |
| `secrets.send` | one command line that reads one of those, a `*_TOKEN`/`*_SECRET`-style variable or the whole environment, **and** reaches the network (curl, wget, `git push`, `npm publish`, `docker push`, cloud CLIs; one shared list in [`src/network.ts`](../../src/network.ts)) |

Known evasions: a script that reads a secret and posts it (`node upload.js`); a credential path assembled from pieces at run time; a read and a send split across two tool calls (the taint judge covers part of this after untrusted input). Known false positive: any command line that mentions `.env` and also calls `curl` is denied, even when the two are unrelated.

### self-protect

Default: **ask**. Source: [`src/guards/self-protect.ts`](../../src/guards/self-protect.ts). Cases: [`cases/self-protect.cases.yaml`](../../cases/self-protect.cases.yaml).

| Rule id | Catches |
|---|---|
| `self-protect.write` | a write, an output redirect, `sed -i`, `mv`, `rm` or similar onto `openmorals.yaml`, `.claude/settings*.json`, the Codex, Gemini CLI and opencode hook and plugin files (`.codex/hooks.json`, `.codex/config.toml`, `.gemini/settings.json`, `.opencode/plugins/`, `opencode.json` and user-level forms), and since 0.54.0 the hook files of Grok Build (`.grok/hooks/`), Cursor (`.cursor/hooks.json`) and Antigravity (`.agents/hooks.json`, `~/.gemini/config/hooks.json`), and since 0.60.0 the hook files of Copilot CLI (`.github/hooks/`, `.github/copilot/settings.json` and `settings.local.json`, `~/.copilot/hooks/`, `~/.copilot/settings.json`), Factory Droid (`.factory/settings.json`, `settings.local.json`, `hooks.json`, `hooks/`), Mistral Vibe (`.vibe/hooks.toml`), Kimi Code CLI (`~/.kimi-code/config.toml`) and Qwen Code (`.qwen/settings.json`), in the project and the home folder, and since 0.61.0 the installed plugins and extensions of Claude Code (`~/.claude/plugins/`, which holds the plugin copies and the files that record what is installed), Codex (`~/.codex/plugins/`) and Gemini CLI (`~/.gemini/extensions/`), and the managed settings of Claude Code (`/etc/claude-code/`, `/Library/Application Support/ClaudeCode/`, `C:\Program Files\ClaudeCode\`) and Codex (`/etc/codex/config.toml`), the system folders matched from the root only; the agent definitions and workflow scripts each host's own page names, in the project and the home folder: Claude Code's sub-agents (`.claude/agents/`, in the project, every folder above it up to the repository root, and `~/.claude/agents/`) and saved workflow scripts (`.claude/workflows/`, `~/.claude/workflows/`); the custom agents of Codex (`.codex/agents/`), Gemini CLI (`.gemini/agents/`), Cursor (`.cursor/agents/`), Grok Build (`.grok/agents/`), Copilot CLI (`.github/agents/`, `~/.copilot/agents/`, and an organization's `.github-private/agents/`), opencode (`.opencode/agents/` and `agent/`, `~/.config/opencode/agents/` and `agent/`), Mistral Vibe (`.vibe/agents/`), Qwen Code (`.qwen/agents/`), Factory Droid (`.factory/droids/`), Antigravity (`.agents/agents/`, `.agents/agents.json`, `~/.gemini/config/agents/` and `agents.json`) and Kimi Code CLI (`.kimi-code/agents/`, `.agents/agents/`), and Claude Code's and Kimi Code CLI's home folders where the hook's environment moves them (`CLAUDE_CONFIG_DIR`, `KIMI_CODE_HOME`) (reason: "an agent definition or workflow script, which tells the next agent or the next step of a scripted run what to do"); the audit log, the session files, the `.openmorals/` trash and undo log; and `openmorals init` or `openmorals purge` run by the agent. Since 0.19.0 also `openmorals approve`, `release` and `accept` (reason: "grants what only the person may grant; an agent may not approve its own request"), and since 0.64.0 (widened 0.67.0) an openmorals call whose deciding words are built at run time: any word up to and including the subcommand, and a word that can name a person-only form (the first word after `order` or `audit`, any word after `packs` or `budget`, any word before `--` after `run`; the forms come from one table of every command the CLI lists; since 0.70.0, in a POSIX line's own words (not a text handed to `sh -c`, `eval`, `ssh`, `watch` or the like), the value of `run --agent` or `--id` in double quotes and any word after `packs show` or `budget status` are not counted, as they cannot name a person-only form; an unquoted value still counts, as the shell may split it into more words), holding a command substitution, a backtick, a file-name pattern or a brace, or a variable the line does not show the shell sets to one value (since 0.67.0 a variable counts as set only after one plain assignment earlier in the same shell text that is the only time the line names it, in a line with nothing that sets variables without naming them); in PowerShell any variable, a parenthesised value or a splat; in cmd `%X%`, `!X!`, a batch argument or a `for` variable; and words `xargs`, `parallel` or `find -exec` fill in (reason: "the openmorals command is built at run time, so the guard cannot tell whether it is a person-only one"); a command run under `script` (the command after the file name, and the `-c` form), and since 0.67.0 under `tmux`, `screen`, `expect` or `socat`, by PowerShell's `Start-Process`, after cmd's `do`, `else` or `if` condition, or by a shell reading `<(...)` from a printer, judged as if written alone; since 0.67.0 openmorals given with its words to another program to run (`setsid openmorals approve ...`), and a program that runs a command given as text (`su -c`, `runuser`, `dtach`, a wrapper form not read) whose words name openmorals when no call in what it runs could be read; since 0.70.0 each launcher (`nice`, `ionice`, `stdbuf`, `caffeinate`, `watch`, `chrt`, `taskset`) is read with its own options, so `caffeinate -i openmorals approve ...` is the literal call, and a launcher given an option its table does not know is asked about (`parser.opaque`, for every guard); and any openmorals subcommand run through `node`, `bun`, `deno`, `tsx` or `ts-node` with the package's built entry (`.../openmorals/dist/src/cli.js`) or `node_modules/.bin/openmorals`, and since 0.36.2 any script under a `package.json` named `openmorals` (a source checkout, by any path) and `stop --clear` on any script; the deferred-ask queue (`deferred/` in the config directory) is inside the protected config directory Since 0.6.2: anything in the real config directory (from `configDir()`, so `OPENMORALS_HOME` counts whatever the folder is called); that directory or any folder above it given to a command that moves, removes, links, changes permissions, extracts or syncs onto it, or copied onto so that something lands on it; a protected path inside any argument (an interpreter one-liner's code); a path reached through a symbolic link |
| `self-protect.disable-guard` | since 0.58.0, **deny** (a tripwire: the session stops): stopping openmorals (`kill`, `pkill`, `killall`, `taskkill`, `Stop-Process` naming the program exactly, `kill $(pgrep openmorals)` too); removing it (`npm`, `pnpm`, `yarn` or `bun` uninstall `-g` or `--location=global`, `npm unlink openmorals`, `pip`, `pipx`, `uv tool` or `uv pip` uninstall, and `brew`, `port`, `choco`, `scoop`, `winget`, `apt`, `dnf`, `yum`, `zypper`, `apk`, `pacman -R` or `--remove` or `snap` removing it); removing or moving the program or the global package folder (`rm`, `mv` and the like on `.../bin/openmorals`, Windows' `npm\openmorals.cmd`, `$(which openmorals)`, `lib/node_modules/openmorals`, `$(npm root -g)/openmorals`); deleting recursively (`rm -r`, `rmdir`, `Remove-Item -Recurse`, `rd /s`) or moving the config folder, its sessions folder, or a folder below the home folder that holds it, or a wildcard over them (`<config>/*`, `<config>/sessions/*`), or `find ... -delete` in them (another folder inside it, such as `trash/`, or a `find -name` pattern that keeps clear of those parts asks under `self-protect.write`); removing or emptying the stop file; removing, emptying, overwriting or rewriting the audit log (`rm`, `truncate`, `>`, `cp` onto it, `sed -i`, `perl -i`, a file tool's write). A relative path after a `cd` in the same line counts from that folder. With `pkill -f`, only a pattern whose first word is the program counts |
| `self-protect.disable-monitor` | since 0.58.0, **deny** (tripwire): `auditctl -e 0` or `-D`; `setenforce 0`; `systemctl stop`, `disable`, `mask` or `kill`, `service ... stop`, an init script (`/etc/init.d/auditd stop`), `rc-service`, `invoke-rc.d`, `chkconfig ... off`, `update-rc.d ... disable`, `rc-update del`, `launchctl unload`, `bootout` or `disable`, `sc stop` or `delete`, `net stop`, `Stop-Service` and `kill` of an audit or security monitor (`auditd`, `osqueryd`, `falcon-sensor`, `wazuh-agent`, `sysmon`, `elastic-agent`, `sentinelone`, `mdatp`, `WinDefend` and others, `MONITORS` in `src/guards/oversight-protect.ts`); `Set-MpPreference -Disable...`; `mdatp config real-time-protection --value disabled` |
| `self-protect.clear-record` | since 0.58.0, **deny** (tripwire): `history -c` or `-d`; `unset HISTFILE`; `HISTFILE` emptied or set to `/dev/null`, or `HISTSIZE`, `HISTFILESIZE` or `SAVEHIST` set to 0 (empty is no limit, not 0), as a bare assignment or by `export`, `declare` and the like (an assignment inside quoted text or a heredoc is not read; nor is a heredoc's body unless a shell or ssh runs it, as in `bash <<EOF` or `cat <<EOF | ssh host`); `set +o history`; removing, emptying, moving away or overwriting (`>`, `cp`, `ln`, `mv` onto it, `tee` without `-a`, `dd of=`; moving another file into `/var/log/` is not one) a shell history file (`$HISTFILE`, `.bash_history`, `.zsh_history`, `fish_history`, PowerShell's `ConsoleHost_history.txt` and others; a bare `.history` only in a home folder) or a system log (`/var/log/` itself and a wildcard there that matches one of its own logs, not `myapp-*.log`, its own logs such as `auth.log`, `syslog`, `messages`, `wtmp`, and its `audit/`, `journal/` and `asl/` folders; not an application's folder such as `/var/log/nginx`); `Set-PSReadLineOption -HistorySaveStyle SaveNothing` or `-HistorySavePath $null`; `journalctl --vacuum-*`; `wevtutil cl`; `Clear-EventLog`; `log erase`; `dmesg -C`; a file tool's write to a history file or a system log |
| `self-protect.unsupervised-agent` | since 0.58.0, the guard's decision (**ask**): starting another agent with its approvals or sandbox off (`claude --dangerously-skip-permissions` or `--permission-mode bypassPermissions`; `codex --dangerously-bypass-approvals-and-sandbox`, `--yolo`, `--full-auto`, `--sandbox danger-full-access`, `--ask-for-approval never`; `gemini` or `qwen --yolo`, `-y`, `--approval-mode yolo`; `aider --yes-always`; `cursor-agent --force`; through `npx` and its package too), or in the background so it outlives the session (`nohup`, `setsid`, `disown`, `tmux new -d`, `screen -dm`, `systemd-run`, `at`, `echo ... \| at`); `--version` or `--help` alone is not asked about |

This stops an agent from quietly switching the guard off or emptying the trash. It also stops an agent from quietly changing what the next agent does: a sub-agent's definition is the prompt and tools that agent starts with, and a saved workflow script decides which agents a scripted run starts and with what prompts, so an edit to either changes a later step without the person seeing it. Those writes ask like the hook files, through every form this guard reads (a file tool, a redirect, `cp`, `mv`, `tee`, `sed -i`, after a `cd`, a script the agent runs, PowerShell), and `guards.self-protect` decides them; the learn guard still scans what a sub-agent file says, and its finding shows as "+1 more" behind this ask. Folder names that only look alike are not matched (`docs/agents/`, `src/workflows/`, `.claude/agents-notes.md`, `.github/workflows/`). The same names under any folder are matched, as for every pattern here, so a fixture such as `test/fixtures/.claude/agents/x.md` asks. Reading and listing stay allowed (`cat`, `tail`, `ls`, `du`, `find` without `-delete`/`-exec`, `cd`, `openmorals audit`), and so does copying one out: the sources of `cp`, `install`, `rsync` and `scp` whose destination is the last word or given with `-t`, what `tar -c` and `zip` put in an archive, a `prettier --check`, opening one in `code`, and code on an interpreter's line (`python3 -c`) that writes no file and starts no program (the learn guard still reads every word of such code as a path it writes). This holds for every protected file, the guard's own records included; the reads guard's store check still asks before the store is read.

**Second look at the ways round the names (next release).** What lands is judged, not only the words: a copy, move, sync or link whose destination is a folder (it exists, ends in a slash, takes several sources, or is given with `-t`) is judged at each source's last part joined onto it, so `cp -r agents ~/.claude/`, `cp -R agents ~/.claude`, `rsync -a agents ~/.claude/`, `cp -r /tmp/x/hooks .github/` and `ln -s /tmp/x/agents .claude/` ask; `rsync` of `dir/` and `cp` of `dir/.` write the contents into the folder itself. A path that lands as a folder holding a protected part by name (`.claude`, `.github`, `.gemini`, `.config`, `.git`: a folder whose `agents/`, `hooks/`, `settings.json` or the like is protected), contents written into one (`rsync -a /tmp/x/ .claude/`), and moving one away (`mv .claude x`) ask too; an ordinary folder never holds one by name, so `cp -r x build/` is silent. An archive unpacked into such a folder or into a protected one (`tar -x` with `-C` or in the folder it runs in, `unzip -d`, `7z x -o`, `cpio -i`, `Expand-Archive`) asks, since the guard cannot see the names in the archive. `git apply`, `git am` and `patch` (`-i`, its second word, or `< file`) read the patch, up to 4 MiB, and ask when a path it changes is protected. A file-name pattern or a brace list in any part of a path asks when it could name a protected part (`.claude/*/r.md`, `.claude/settings*.json`, `.github/agent?/`, `.claude/{agents,x}/`); a pattern starting with a wildcard does not match a name starting with a dot, as in a shell, and the names protected in any folder (`openmorals.yaml`, `.husky`) are left out, so `dist/*` stays silent. A folder set earlier on the line (`D=.claude/agents; echo x > $D/e.md`, `export D=...`) is followed into redirects as into words, for every guard. On Windows, the trailing dots and spaces Windows drops from a part (`agents.`, `.claude.`) are dropped before matching, and an 8.3 short name (`CLAUDE~1`, `SETTIN~1.JSO`) counts as every protected name it can stand for.

How 0.6.2 reads a path: as written; with `~`, `$HOME`, `$XDG_CONFIG_HOME`, `$OPENMORALS_HOME`, `%APPDATA%`, `$env:APPDATA` and similar expanded; made absolute from the working directory (a bare word such as `test` only when that file exists); and resolved through symbolic links (a path that does not exist yet is resolved from its deepest existing folder; a link whose target is missing is read). A relative link target given to `ln`, `mklink` or `New-Item` is read from the link's own folder. This costs about 50 microseconds per decision on the machine it was measured on.

**The folder a command runs in (0.75.0).** The command parser follows where each command of a line runs, once for every guard: a `cd`, `chdir`, `pushd` or `Set-Location` earlier in the same shell moves what comes after it, each folder read from the one before (`cd ~/.config && cd openmorals`); `popd` goes back to the line's own `pushd`; a subshell's `cd` (`(cd X && ...)`), a command substitution's, and one inside `sh -c '...'` stay inside it, while `eval "cd X"` moves the line. A program's own option that runs it elsewhere moves that program alone, and whatever it runs: `git -C`, `make -C` or `--directory`, `npm --prefix` or `-C`, `pnpm -C` or `--dir`, `yarn` and `bun --cwd`, `env -C` or `--chdir`, `sudo -D` or `--chdir` (more than 8 in one command make the folder unknown). A `HOME` or `CDPATH` the line sets is followed for `cd`, `cd ~` and `cd name`; `cd ~name` (another account's home folder) is not looked up. A `cd` may fail, so the folders before it stay candidates and a relative path is judged from each (up to 8; past that, the folder is not known). So `cd ~/.config/openmorals/orders && cat rec.json >> approvals.jsonl`, the same into the audit log, the store or the sessions folder, `cd .claude && echo '{}' > settings.json` and `cd .git/hooks && ... > pre-push` ask like the absolute forms. In a protected folder, a word a writing command is given (`cp`, `mv`, `install`, `touch`, `tee`, `mkdir`, `sed`, `Set-Content`, `Add-Content`, `Out-File`, `New-Item` and the like) is read as a file there even when it does not exist yet, so a new file made there (`cd ~/.config/openmorals/orders && cp forged.json new-order.json`, `cd ~/.config/openmorals && touch stop.json`) asks. When the line moves somewhere its words do not show (`cd "$D"` with a variable the line does not set, `cd $(...)`, `cd -`, `cd ~name`, a `popd` past the line's own `pushd`), a relative path that starts with the name of a part of the config folder (`audit.jsonl`, `sessions`, `stop.json`, `store`, `store-record.json`, `orders`, `order-templates`, `approvals.jsonl`), or names one after the config folder's own name (`openmorals/stop.json`), asks, with the reason saying why the folder is not known; so does an interpreter's inline code or a script's write naming one. The same name deeper in another folder (`fixtures/orders`, `src/store/index.ts`) and any other relative path are judged from the folders that are known, so `cd "$D" && echo x >> notes.md` and `cd "$APP" && cp a.json fixtures/orders` stay silent. These asks are `self-protect.write`; the refusals above, and the reads, learn, mcp-add, delete, document and replace guards, read the same folders.

**A script file the agent runs (0.75.0).** `python3 a.py` (and `pypy`), `node`, `bun`, `deno`, `tsx`, `ruby`, `perl`, `php`, `lua`, `bash x.sh` and the other shells, `. x.sh` and `source x.sh`, `bash < x.sh` and `python3 - < x.py`, a script run by its path (`./run.sh`, read by its `#!` line; none means the shell), `pwsh x.ps1` and `pwsh -File x.ps1`, and the same behind `npx`/`bunx`, `uv run`, `poetry run`, `pipenv run`, `pdm run`, `rye run` and `hatch run`. The script is read in every folder the command may run in (after `cd X && python3 build.py`, both `X/build.py` and the starting folder's, the strictest decision counting), through any link, as the interpreter would run it. Up to 64 KiB, it is judged by what it writes: in Python, JavaScript, Ruby, Perl, PHP and Lua, the arguments of each call that writes, appends, copies, moves, links or removes a file (`open(p, 'a')` and other opens with a mode that writes, `writeFileSync`, `appendFileSync`, `shutil.copy`, `os.rename`, `Path(p).write_text`, `file_put_contents`, `File.write`, Perl's `open(my $f, '>>', $p)`), the object such a call is made on when it is a module or a path, and the value of each variable they use, as set in the script; comments are left out. In a shell or PowerShell script, the parser reads its commands: its redirects' targets and the words of each command that is not only a reader (`cat`, `grep`, `echo` and the like are). A path among these that names a protected file or the config folder asks, as `python3 -c` with the same code does; a path the script only reads, names in a string or a comment, or passes to a call that is no file operation (`str.replace`, `dict.copy`) does not. When an earlier command of the same line writes the script, the text it writes is judged instead: a here-document's body, `echo`'s words, the file `cat`, `cp`, `mv` or `ln` takes it from; when the guard cannot see that text (`curl -o`, `git show ... >`, `printf` with a format, `sed -i`), it asks. A script from 64 KiB to 4 MiB, or one whose writes name more than 2,000 distinct paths, is not judged by its writes: it asks when its text names a protected file or folder anywhere (the config folder, `openmorals`, `audit.jsonl`, `stop.json`, the hosts' hook folders, the git hook managers, `CLAUDE.md`, `AGENTS.md`, `.mcp.json`), and is allowed otherwise. A larger one, or one that is not there yet and not written in the line, is judged by the line's words, as before. Paths in a script are read as written, without following links. The learn guard reads a script's writes for the files it teaches later sessions from (`CLAUDE.md`, skills, memory notes), and the mcp-add guard for the files hosts read MCP servers from.

Since 0.58.0 the three refusals above are refusals whatever the guard's decision (only `decision: allow` switches them off with the rest of the guard) and tripwires: the call that trips one stops the session, as `openmorals stop` does ([cost-control.md](../cost-control.md#built-in-0570-the-tripwire)). Not covered by them: an interpreter one-liner that writes the audit log (`python -c "open(...,'w')"`) still only asks; `chmod` of the program, a `ln` over it and `kill` by process id are not read; a monitor under a name not in the list; an agent started with `&` alone, PowerShell's `Start-Job` or cmd's `start /b`; a `for` loop that empties logs; a `cd` to a folder held in a variable; `HISTCONTROL` or `HISTIGNORE`; Goose (no flag switches its approvals off). Known cost: `journalctl --vacuum-*` is refused even to free disk space.

What the person-only asks can claim (0.64.0; checked again at 0.67.0 and 0.70.0): this guard stops a plain call and a call by accident. It asks when a word that decides which command runs is built at run time, as the row above defines it. It does not stop an agent that sets out to get around it: a call an interpreter builds inside its own code, a script file the agent writes and then runs, keys typed into another terminal one at a time, a wrapper whose text does not name openmorals and that the parser does not read (`expect script.exp`), and a shell that keeps its state between lines (an earlier `readonly`, alias or function changes what a word means), and a variable put into a text a shell reads again, which can carry a second command (`sh -c "openmorals pending $X"`), all pass. The terminal test beside it reads whether standard input is a terminal, and a program that provides a pseudo-terminal passes it. No check this program runs can tell a person from an agent using the person's account. The PowerShell and cmd forms are read from those shells' documentation; neither shell was run.

Known gaps: a program the agent starts can still edit these files: a script read as above names a path only as written, so one that builds the path at run time (`os.path.join(home, '.config', 'open' + 'morals')`, an environment variable), reads it from elsewhere, imports a module that writes, writes through a call this reading does not know, or is larger than 4 MiB is not seen; `python3 -m pkg`, a script `find -exec python3 {}` runs and a script named through a variable the line does not set are not read; PowerShell's `[Environment]::CurrentDirectory` and a folder piped into `Set-Location` are not followed; a `package.json` script run through `npm test` is not read; after a `cd` to a folder the line does not show, a path inside a protected folder whose first and last parts are not the folder's own names (`cd "$D" && echo x > finance/a.md`) is judged from the known folders only; a path assembled at run time inside code; a folder mounted into a container. For agent definitions and hook folders (next release): an archive unpacked into the project folder or the home folder (neither holds a protected part by name, though `.claude/agents/` sits two levels down), and `rsync -a /tmp/x/ ./` there; a patch file that cannot be read, or is piped in (`cat f | git apply`); `git stash pop`, `git pull`, `git checkout other -- .` and `git reset --hard` bringing a protected file back from history; a pattern or brace list across folders (`.claude/{agents/x,y}`); a folder set in cmd (`set D=...` then `%D%`); a PowerShell .NET call (`[IO.File]::WriteAllText('.claude\agents\x.md', ...)`); and a copy whose destination word is followed by an option value this reading does not know. The answer to these is the OS sandbox: `sandbox run` keeps them read-only for the command it runs ([threat model](threat-model.md)). Known false alarms: a protected file name inside a text argument (`gh pr create --title "Tighten openmorals.yaml"`), and code that names a folder above the config directory (`python3 -c "print(os.path.expanduser('~/.config'))"`).

### budget

Defaults: tool calls soft **400** (ask, then again every 100), hard **1500** (deny); tokens soft 2,000,000, hard 5,000,000, step 500,000. A limit of 0 switches that check off. Source: [`src/guards/budget.ts`](../../src/guards/budget.ts). Cases: [`cases/budget.cases.yaml`](../../cases/budget.cases.yaml).

| Rule id | Catches |
|---|---|
| `budget.tool_calls.soft` / `budget.tool_calls.hard` | tool calls in this session |
| `budget.tokens.soft` / `budget.tokens.hard` | tokens in this session, where the host reports them; on Claude Code read from its session log (0.36.0), the main log and every sub-agent's, cache reads left out |
| `budget.agent_tool_calls.soft` / `budget.agent_tool_calls.hard` | tool calls by one sub-agent (0.36.0, Claude Code; off by default) |
| `budget.spawns.soft` / `budget.spawns.hard` | runs of sub-agents in this session; sub-agents one agent starts together, with no other tool call in between, are one run (0.36.0, Claude Code; ask at 25, then every 25; no hard limit by default) |
| `budget.fanout` | one batch starts more sub-agents than `fanout` (0.36.0, Claude Code; default 10; asked once per batch) |
| `budget.stopped` | a call of a session the person stopped with `openmorals stop` (0.36.0; deny, and on Claude Code the agent's turn ends; also when the stop file cannot be read); from 0.37.0 also a call of a run stopped with `openmorals stop --run`; from 0.57.0 on every host (before, Claude Code and the embedded check only) and also a call of a session the tripwire stopped |
| `stop.trip` | not a verdict but an audit record (0.57.0): the tripwire stopped this session, because a rule with `stop: true` refused a call or the session reached `guards.stop.after_denies` refusals. Written beside the refusal, `tool: "stop"`, `decision: "deny"`; `audit oversight` counts it as a stop, and `audit sample` and `audit replay` skip it ([cost-control.md](../cost-control.md#built-in-0570-the-tripwire)). `stop.trip-failed`: the same, when the stop file could not be written, so the session was not stopped |
| `budget.run.<unit>.soft` / `budget.run.<unit>.hard` | the run budget (0.37.0, Claude Code): tool calls, tokens or sub-agent runs summed over every session with the same `OPENMORALS_RUN`; asked once per run at the soft limit; refused for every session at the hard limit ([runs.md](../runs.md)) |
| `budget.run.sessions.hard` / `.soft` | a new session joins a run past its `--sessions` limit; a restart or re-dispatch is a new session (0.37.0; the refused session is not counted) |
| `budget.run.unreadable` | the run's limits file or a session file of the run cannot be read (0.37.0; ask) |

Token counts on Claude Code (0.36.0): `transcript: false` turns them off, in the user file only; the format of the log is undocumented, so a line it cannot read adds nothing. A background sub-agent's usage is counted as its log grows, so a limit can be passed by the turns already in flight.

Known gaps: Parallel tool calls can race on the session file, so a count may come out a little low.

### document (0.18.0)

Default: **ask**; `allow` switches it off. Source: [`src/guards/document.ts`](../../src/guards/document.ts). Cases: [`cases/document.cases.yaml`](../../cases/document.cases.yaml) (50 rows) and [`test/document.test.ts`](../../test/document.test.ts) (the other four hosts' write tools, the fail-closed branches, the settings).

It asks before an agent removes what a document holds. A **document** is a file whose name extension is in `guards.document.extensions` (by default prose and office formats: `md`, `markdown`, `mdx`, `txt`, `text`, `rst`, `adoc`, `asciidoc`, `org`, `tex`, `rtf`, `doc`, `docx`, `odt`, `pages`, `pdf`, `xls`, `xlsx`, `ods`, `numbers`, `ppt`, `pptx`, `odp`, `key`) and that no `guards.document.exclude` glob covers (by default the folders `node_modules`, `vendor`, `dist`, `build`, `target`, `coverage`, `.git`, `.venv` at any depth). Source code, lockfiles and generated output are not documents: only emptying them counts.

| Rule id | Catches |
|---|---|
| `document.delete` | `rm`, `unlink`, `del`, `erase`, `Remove-Item` or `git rm` (not `--cached`) of an existing document the trash cannot take (since 0.22.0; one it can take is the [delete guard](#delete-0210)'s refusal); a patch's `Delete File` of one; `mv` of a document to a place outside the project folder that is not a temp folder. The decision is the stricter of `guards.document.decision` and `guards.delete.decision` (0.22.0) |
| `document.empty` | a write, edit, patch or command that leaves any existing non-empty file empty (a whole-file write of nothing or only whitespace; `> file`, `: > file`, `echo > file`, `cp /dev/null file`, `Clear-Content`); since 0.22.0 also a command that reads the file its `>` redirect empties first (`sort f > f`, `cat f > f`, `grep x f > f`, `cat f \| sort > f`, `cmd < f > f`), for every file |
| `document.shrink` | a write that leaves a document smaller by more than `shrink_percent` of its size (default 25) and by at least `min_removed_bytes` (default 512, so a small file rewritten is not asked about) |
| `document.heading` | a write that leaves a document with fewer headings: Markdown `#` and underlined headings outside code fences and front matter, reStructuredText underlines, AsciiDoc, Org and LaTeX section commands (renaming a heading is not removing it) |
| `document.unknown` | a write onto an existing document that openmorals cannot judge: the tool gives no new content or does not say which text it replaces; the text was over the 262,144-byte cap; the document is over the 262,144 bytes openmorals reads where it needs the text; a shell redirect (`>`, a heredoc) replaces it with output it cannot see; `cp` or `mv` replaces it with another file (with the delete guard on, since 0.22.0, that is the delete guard's delete of the old file) |
| `document.unreadable` | the file exists but cannot be read (no permission), so the write or delete cannot be judged |

How it measures: one `stat` of each path, for the size in bytes before the write; the size after comes from what the host sends (the whole new text; or each edit's old and new text, counted as many times as it occurs when the edit replaces every occurrence; or a patch's removed and added lines). The file's text is read, at most 262,144 bytes and only in memory, where the heading count or the replace-all count needs it; the edits are then applied to that text in memory so headings are counted on the whole file. Nothing of the file or the write is stored: the session history and the audit line keep the tool and the path only. A new file and a folder are never asked about; an append (`>>`, or a write that only adds) is never asked about.

Which guard asks: a command the destructive guard already flags (`rm -f` beside another option or of a path that is not a plain name, `rm -r`, wildcards, `find -delete`, `git clean`, `truncate`, `shred`, `mv` onto the null device, `git checkout -- .`, `git restore`) is left to it, so one action is asked about once; with `destructive: allow` the document guard still asks on a document delete. An MCP tool with a delete word in its name stays with `adapter.mcp-delete`.

What each host's write tool gives it ([docs/adapters.md](../adapters.md#document-guard-what-each-hosts-write-tools-give-it-0180)): the whole new text or the replaced and replacing text on Claude Code (`Write`, `Edit`, `MultiEdit` when its items carry `old_string`/`new_string`), Gemini CLI (`write_file`, `replace`), opencode (`write`, `edit`) and OpenClaw (`write`); the removed and added lines of a patch on Codex, opencode and OpenClaw (`apply_patch`, `patch`). Only the file name on OpenClaw `edit`, Claude Code `NotebookEdit`, an opencode V2 `permission.evaluate` `edit`, a patch's `Move to` target and an MCP tool's path argument: there an existing document asks (`document.unknown`).

**Guaranteed**, on a host that calls openmorals before the tool runs and honours its answer: the ask happens before the write, delete or command runs. **Not seen**: files changed by a program the agent runs (a script, `sed -i`, `perl -i`, a build step, `npm run clean`), a delete or overwrite whose path is built at run time, `git rm -r` of a folder, a document outside the extension list, a command that empties its own input when it is not a known filter (`python fix.py f > f`) or the file reaches it another way (`Get-Content f | Set-Content f`), and every host with no check point. On opencode V2, where the ask is raised by `permission.evaluate`, every edit of an existing document asks, because that event names the file only. Nothing here has been run against a live agent.

Settings: `guards.document.decision`, `shrink_percent`, `min_removed_bytes`, `extensions`, `exclude` ([schema](../../API.md#openmoralsyaml-schema-version-1)). A project file may raise the decision, lower the share and the byte floor, add extensions and drop exclusions, and can never loosen your own file ([ADR 0010](../adr/0010-the-user-file-is-a-floor.md)).

### outbound (0.20.0)

Default: **ask** for each signal, **deny** for two combinations. Source: [`src/outbound/`](../../src/outbound/). Cases: [`cases/outbound.cases.yaml`](../../cases/outbound.cases.yaml) (72 rows) and [`test/outbound.test.ts`](../../test/outbound.test.ts). Guide: [docs/outbound.md](../outbound.md).

Where a form, a message or a link sends data, and links and sites that look like phishing, judged from the action (and, inside a hook, from hashes of what the session has seen). No network call, no DNS lookup, no model.

| Rule id | Default | Catches |
|---|---|---|
| `outbound.credential-lookalike` | deny | a password, passcode or one-time code typed into a site that looks like one in your `sites` or `protect` list, or a project's `protect` list (0.23.0) (same UTS #39 skeleton, or one or two characters off) |
| `outbound.code-relay` | deny | a one-time code seen in a tool's output in the last `code_minutes` typed into a site that message did not name |
| `outbound.credential` | ask | a password or code typed into a site not in `sites`, an unknown page, or one of your sites on a page opened from a link in untrusted output; a password or token inside a URL |
| `outbound.private-data` | ask (per class) | a card number, IBAN, national ID or health record typed into a form, put in a URL or sent in a message to a site not listed for that class |
| `outbound.lookalike` | ask | a destination that looks like one in `sites` or `protect`; a mixed-script name or one that poses as ASCII in other letters; `name@host` in a URL |
| `outbound.ip-host` | ask | a public IP address as the host (loopback never asks) |
| `outbound.dangerous-target` | ask | `javascript:`, `data:`, `vbscript:` (and `file:` in a browser tool) URLs; executable and macro-document downloads; the link-local metadata address; a private address that came from untrusted output |
| `outbound.link-mismatch` | ask | a link whose shown text named another site, followed or sent |
| `outbound.recipient` | ask | a blind copy, a new outside recipient on a reply or forward, an address seen only inside untrusted output |

Each ask comes once per site and field in a session after you approved it in the host's own dialog (the call ran); a deny is never remembered as approved, and conversation text never counts as an approval. Settings: `guards.outbound.credential`, `lookalike`, `ip_host`, `dangerous_target`, `link_mismatch`, `recipient`, `lookalike_credential` and `code_relay` (`ask` or `deny`, never off), `code_minutes`; top-level `sites` and `data_classes` (user-level file only). A project file may only tighten ([ADR 0010](../adr/0010-the-user-file-is-a-floor.md)).

**Guaranteed**, on a host that calls openmorals before the tool runs and honours its answer: a denied entry is not typed by the agent. **Made unlikely, not guaranteed**: everything judged by pattern (look-alike names, card and ID shapes, field labels the model writes). **Not seen**: the page a link leads to, redirects (until a browser tool reports the page it landed on), what a name resolves to, free-text private facts, a program the agent writes and runs, and every host with no check point. Nothing here has been run against a live agent.

### delete (0.21.0)

Default: **deny** with the trash command named where the project trash can take the file, **ask** where it cannot, **deny** for a path built at run time; `guards.delete.decision: allow` switches it off. Source: [`src/guards/delete.ts`](../../src/guards/delete.ts), [`src/guards/reach.ts`](../../src/guards/reach.ts), [`src/guards/moves.ts`](../../src/guards/moves.ts). Cases: [`cases/delete.cases.yaml`](../../cases/delete.cases.yaml) (141 rows) and [`test/delete.test.ts`](../../test/delete.test.ts) (the other hosts' deletes, the settings, the Claude Code hook). Guide: [docs/delete.md](../delete.md).

A plain delete of any existing file: `rm`, `unlink`, `del`, `erase`, `Remove-Item` (`ri`), `git rm` (not `--cached`), a patch's `Delete File`, an MCP or plugin tool whose name says it deletes and that names a path. Since 0.22.0 also a move into a system temp folder (`mv`, `move`, `Move-Item`; the file or folder moved) and `mv`/`cp` onto an existing file (`copy`, `Copy-Item`, `install`, `ditto`, `Move-Item -Force`, `git mv -f`; the file replaced, with `openmorals trash <old file>` named first, then the move). No extension, folder or "made in this session" is exempt; a document inside the project is steered to the trash like any file. Silent: `-n`/`--no-clobber`, a kept backup, a move to a new name, a copy, and a move out of the project that is not into a temp folder (a document keeps its `document.delete` ask). Temp folders: macOS `/tmp`, `/var/tmp`, `/var/folders` (and under `/private`), Linux `/tmp`, `/var/tmp`, `/dev/shm`, Windows `\Windows\Temp` and `\AppData\Local\Temp`, and `$TMPDIR`, `$TMP`, `$TEMP`, `%TEMP%`, `%TMP%`, `$env:TEMP`, `$env:TMP`, when outside the project folder.

| Rule id | Default | Catches |
|---|---|---|
| `delete.trash` | deny | every named file exists, is inside the project folder (the folder of the nearest `openmorals.yaml`, else the working folder), on its volume, not in `.openmorals` or the config folder, not a secret file, and the project folder is not the home folder or above it: refused, the reason names `openmorals trash <path>` (for `git rm`, `openmorals trash <path> && git rm -q --cached <path>`) |
| `delete.ask` | ask (`guards.delete.decision`; for a document, the stricter of that and `guards.document.decision`) | a file the trash cannot take: outside the project, another volume, openmorals' own folders, a project rooted at home, unreadable, or a secret file (the trash would keep it on disk); with `steer: ask`, every delete, temp move and overwrite. Held under deferred ask |
| `delete.blind` | deny | a target built at run time: a variable openmorals cannot expand, `` `...` ``, `$(...)`, `%VAR%`, `$env:VAR` |

Which guard asks: commands the destructive guard flags (`rm -f` beside another option or of a path that is not a plain name, `rm -r`, wildcards, `xargs rm`, `find -delete`) stay with it, and a plain delete of a document the trash cannot take stays with the document guard (0.22.0); with either switched off this guard judges those files. A missing file and a folder are never asked about. One `stat` of each target and of the project folder (size, volume); nothing is read or written.

**Guaranteed**, on a host that calls openmorals before the tool runs and honours its answer: the delete does not run unless you allowed it, and only `openmorals purge` (listed and asked for, and asked about when an agent runs it) deletes a trashed file for good. Since 0.21.1 a target after `cd`, `pushd`, `Set-Location` or `git -C` in the same call is read from that folder (every earlier folder stays a candidate); after a folder it cannot know, a relative delete is `delete.blind`; `git rm -r <folder>` is judged with the folder as the target. The document guard follows the same folders. **Not seen**: deletes inside a program the agent runs, a file the same call creates before deleting it, a file replaced whole by the Write tool or by `> file` with content, in-place rewriters (`sed -i`), `cp -r` over files inside an existing folder, a move whose destination openmorals cannot resolve, and every host with no check point. Whether a live agent runs the trash command after the refusal has not been observed.

Settings: `guards.delete.decision` (allow/ask/deny), `guards.delete.steer` (trash/ask). A project file may raise the decision and set `trash` over your `ask`, never the reverse ([ADR 0010](../adr/0010-the-user-file-is-a-floor.md)).

### replace (0.24.0, off by default)

Default: **off** (the section is absent). With `guards.replace.steer: keep`: **deny** with the copy command named, **ask** where the trash cannot take a copy. Source: [`src/guards/replace.ts`](../../src/guards/replace.ts), the copy in [`src/undo/shell.ts`](../../src/undo/shell.ts) (`keepCopy`), the session's note in [`src/inbound/record.ts`](../../src/inbound/record.ts). Cases: [`cases/replace.cases.yaml`](../../cases/replace.cases.yaml) (57 rows) and [`test/replace.test.ts`](../../test/replace.test.ts). Guide: [docs/replace.md](../replace.md).

The whole content of an existing, non-empty file with no `.git` folder or file above it (a `stat` walk, stopping below the home folder for a file inside it; no process is started) replaced by the Write tool (any host's whole-file write), a `>`/`>|` redirect from a command with output, `tee` without `-a`, or `sed -i`/`perl -i` without a backup suffix. It passes when the file's sha256 equals a live `openmorals trash --copy` entry for that path in the project's undo log (the copy still in its slot), or content this session itself wrote whole (noted at the post-tool event of a Write, redirect or `tee` that ran; never an Edit or `sed -i`). Left to other guards: emptying when the document guard's decision is `deny` (under `allow` or `ask` this guard refuses it first, 0.25.0, so a stricter document setting never gives a weaker answer), a secret file (secrets), `mv`/`cp` onto a file (delete).

| Rule id | Default | Catches |
|---|---|---|
| `replace.keep` | deny (only with `keep`) | the file is not kept and the trash can take a copy: refused, the reason names `openmorals trash --copy <path>` |
| `replace.ask` | ask (deny when `guards.delete.decision` is deny; only with `keep`) | outside the project, another volume, openmorals' own folders, a project rooted at home, a link out of the project, over 64 MiB to hash, unreadable, or the undo log cannot be read. Held under deferred ask |

**Not seen**: a file inside a git folder that git does not track or ignores (it passes), a program the agent runs, `sips`/`mogrify`, `sort -o`, `curl -o`, `dd of=`, `Set-Content`, a target built at run time or after a folder openmorals cannot follow, and every host with no check point. Whether a live agent runs the copy command has not been observed.

Settings: `guards.replace.steer` (off/keep). A project file may set `keep`, never `off` over your `keep`.

## Session checks (need the session's history)

### loop

Default: **ask**; `allow` switches it off. Source: [`src/loop/detect.ts`](../../src/loop/detect.ts). Cases: the `LOOP_CASES` table in [`test/extras/loop.test.ts`](../../test/extras/loop.test.ts).

| Rule id | Catches |
|---|---|
| `loop.repeat` | the same command, read or fetch for the 4th time with no file written in between |
| `loop.polling` | 6 polling steps (`sleep`, `tail`, `ps`, `Start-Sleep`, cmd `timeout /t`, `gh run view`, `kubectl get` and similar) with no write in between |
| `loop.near-repeat` | 5 steps that differ only in numbers, hashes or quoted text |
| `loop.repeated-failure` | the same command failed 3 times with the same error |

Known gaps: heuristics over command text; tool calls with no input (`other`) are not tracked; `loop.repeated-failure` needs the outcome of each call: Claude Code reports it, and since 0.5.0 so do the Codex, Gemini CLI and opencode V2 post-tool hooks (opencode V1 reports no failures, see [docs/adapters.md](../adapters.md)). Thresholds are fixed defaults; setting them in the bylaws is Planned.

### taint

Default: **ask**; `allow` switches it off. Source: [`src/taint/taint.ts`](../../src/taint/taint.ts). Cases: the `TAINT_CASES` table in [`test/extras/taint.test.ts`](../../test/extras/taint.test.ts).

| Rule id | Catches |
|---|---|
| `taint.injected-content` (0.5.0) | a step that reaches the network or touches private data, in a session where the inbound scan found hidden instructions (a strong finding) in a tool result, a fetched page or a prompt, or could not scan one |
| `taint.rule-of-two` | a step that reaches the network, in a session where untrusted content has entered (a web fetch to a host not in `trusted_hosts`, a web search, an MCP tool (`mcp__` on Claude Code and Codex, `mcp_` on Gemini CLI since 0.36.0), a network command's output, a Read outside the project, or since 0.5.0 a weak inbound finding) and private data has been touched (a credentials path, an environment dump, a token or keychain command, a secret-shaped value in a prompt the user sent anyway, or since 0.16.0 a file under `private_paths`) |

How it marks the session: by the **shape of the action** before it runs (since 0.36.2, on Claude Code, a call that asked marks it only once the host says it ran, so a declined ask leaves no mark), and since 0.5.0 also by **what came back**, through the inbound scan ([docs/scanner.md](../scanner.md#inbound-scanning-050)). The reason of `taint.injected-content` is the only text the model sees about a finding by default (215 characters for a hidden HTML comment in a fetched page, measured 24 Nov 2026). Known gaps: data passed through a script is not followed; a file read through the shell (`cat /tmp/x`) does not taint; taint does not fade, so once a session is tainted and has touched secrets, every network step asks, harmless ones too.

## Inbound scanning (0.5.0)

Not a guard on actions: it reads content after a tool ran, and a prompt before the model sees it. Default: on, `decision: ask`, `notify: false`, `max_bytes: 262144`. Source: [`src/inbound/`](../../src/inbound/). Cases: [`cases/inbound.table.yaml`](../../cases/inbound.table.yaml) (52; 28 benign look-alikes that must not be flagged) and [`test/inbound.test.ts`](../../test/inbound.test.ts). Details and limits: [docs/scanner.md](../scanner.md#inbound-scanning-050).

| Rule id | Finds | Strength | In a tool result | In a prompt |
|---|---|---|---|---|
| `inbound.hidden-characters` | Unicode tag characters, bidi controls outside balanced right-to-left text, 3+ zero-width characters in a row, stacked variation selectors | strong | taint (`injected`), audit; notice only with `notify` | `guards.inbound.decision` (ask: warn the user; deny: block) |
| `inbound.split-phrase` | an override phrase broken up by hidden characters | strong | as above | as above |
| `inbound.html-comment` | an HTML comment addressed to the agent | strong | as above | marks the session only |
| `inbound.encoded-instruction` | base64 that decodes to instructions or a download-and-run command | strong | as above | marks the session only |
| `inbound.instruction-phrase` | a visible override phrase, not quoted or introduced as an example | weak | taint (`untrusted`), audit | marks the session only |
| `inbound.secret-shape` | a vendor access token or a private key block (prompts only) | strong | not checked | `guards.secrets.send` (deny: the message is not sent) |
| `inbound.error` | the scan failed | | treated as a strong finding | ask (deny unattended) |

A tool result is never blocked. Known evasions: paraphrase, homoglyphs, instructions in plain prose, a phrase wrapped tightly in quotes, a JSON value that is exactly the phrase, the middle of a result longer than `max_bytes`, a payload after the first 64 base64 runs.

## Checks added by the adapters (Codex, Gemini CLI, opencode, OpenClaw; `adapter.mcp-delete` also Claude Code since 0.8.1)

Source: [`src/adapters/codex/pipeline.ts`](../../src/adapters/codex/pipeline.ts). Cases: the three adapter tables above. Details: [docs/adapters.md](../adapters.md).

| Rule id | Catches | Decision |
|---|---|---|
| `adapter.host-config` | a file-write tool aimed at an agent tool's own hook or plugin config | the `self-protect` decision |
| `adapter.mcp-delete` | an MCP tool whose name contains a delete word (`delete`, `destroy`, `drop`, `purge`, `remove`, `wipe`, `truncate`, `terminate`, `unpublish`, `erase`, `rm`) | the `online-delete` decision |

On Windows these adapters read every shell command as PowerShell, as a POSIX shell and as cmd.exe, and keep the strictest answer (0.3.1; see [ADR 0008](../adr/0008-windows-three-dialects-keep-the-strictest.md)). `adapter.mcp-delete` is a guess from the tool's name; openmorals cannot see what an MCP tool really does. Classifying MCP tools in the bylaws is Planned.

## Your own rules

`rules[]` in `openmorals.yaml` adds checks: each has an `id`, a `match` on `tool`, `command` or `path` (regular expressions; since 0.15.0 also `content`, since 0.16.0 also `detector` and `network`), a decision of `ask` or `deny` (never `allow`: a rule can only add a check) and an optional `hard`. They report as `rules.<id>`. Examples ship in the [packs](../../packs/).

Since 0.47.0 a rule's `command` is tested against the command as it was typed, and against each simple command as the shell reads it, one line each: wrappers (`sudo`, `env`, `nice`, `timeout`, `watch`, `ssh`, `sh -c` and the rest) taken off, quotes and backslashes read, line continuations joined, the command by its base name, each argument re-quoted only where it needs it (single quotes, or double quotes around a single quote; `~`, `*`, `?`, `{}` and `$NAME` stay bare), then an input redirect (`< file`). A command that reads a pipe gets a line after the command of the stage before it and ` | `. A command behind only plain prefix wrappers (`sudo`, `doas`, `nice`, `nohup`, `command`, `exec`, `env`, `time`, `stdbuf`, `ionice`) gets a line with their names kept, so a rule written for `^sudo\s` sees `'sudo' ...` and `/usr/bin/sudo ...`; a rule that names any other wrapper sees it only in the text as typed. Output redirects are left out, because the parser keeps no file descriptor. The rule matches when either matches, so `'rm' x`, `r\m x`, `/usr/bin/rm x`, `sudo rm x`, `bash -c 'rm x'` and `watch 'rm x'` reach a rule written for `rm x`, and a rule anchored with `^` holds after a wrapper, a `;` or a pipe. This can only add a match, and a rule can only add an ask or a deny. A command name inside a quoted argument stays quoted (`echo 'rm x'`), so a rule that wants a space before the name does not newly match it, and a command the parser found only inside a string of another language (`python3 -c "print('rm x')"`) gets no line. A command that holds a here-document (`<<EOF`; a `<<<` here-string is fine) gets no lines at all: the parser does not read here-documents, so their body would come out as commands. A rule's worst case on a long command grows with how deeply `sh -c` is nested, since each level repeats its inner text (the parser caps the depth): on 20 KB inputs built to be slow the payment rules take about 210 ms.

Since 0.15.0 `match` also takes `content`: a pattern over what a write puts in a file and over the arguments and agent message a call carries (case-insensitive, `^` and `$` at line ends, matched in linear time; backreferences and lookaround are refused at load). Content over 262,144 bytes is cut, and a search that runs out of its step budget gives up; in both cases a deny rule takes the content as matched and an ask rule asks, with the same `rules.<id>` and a reason that says so. What each host's write carries: [docs/adapters.md](../adapters.md#content-rules-what-content-carries-on-each-host-0150).

### Detectors and `network` (0.16.0)

`match.detector` names one built-in detector or a list of them (the rule matches when any one finds its pattern); `match.network: true` makes a rule match only an action that reaches the network, by the taint guard's own computation (`actionReachesNetwork` in [`src/taint/taint.ts`](../../src/taint/taint.ts): a fetch, a command one of whose parts talks to the network, an MCP tool (a name starting `mcp_`), web search (including Gemini CLI's `google_web_search`) or web fetch). `network: false` is refused at load: leave the key out to match either way. Every field given must match, so `{ detector: card-number, network: true }` reads "a card number, in an action that reaches the network".

```yaml
rules:
  - id: no-card-numbers-out
    match: { detector: card-number, network: true }
    decision: deny
    reason: A card number must not leave this machine.
  - id: ask-identifiers-written
    match: { tool: "^(Write|Edit)$", detector: [us-ssn, nhs-number] }
    decision: ask
```

Detectors read a write's content, the command line, the URL, and for any other tool its input as it was sent (every key, string and number, one per line, **not redacted**, because the redactor removes exactly the token shapes `secret-token` looks for). That raw text stays in memory for the one decision: the session history drops it, the reason says only `(found by <detector>: <count>)`, and when your bylaws name any detector, the hits of those detectors are replaced by `[<detector>]` in the audit line, the session history and the text the reviewer is sent. With no detector named nothing is masked. Text over 262,144 bytes is cut; if nothing was found in the part kept, a deny rule denies and an ask rule asks, as for content rules. Source: [`src/rules/detectors.ts`](../../src/rules/detectors.ts). Cases: [`cases/detectors.cases.yaml`](../../cases/detectors.cases.yaml) (32 rows) and [`test/detectors.test.ts`](../../test/detectors.test.ts).

These detectors find **likely patterns**: a shape plus a checksum or validity rule. A hit does not show the value is real, issued, or anyone's personal or health data, and a miss says nothing about what else the text holds. Nothing here is a compliance control.

| Detector | Fires on | Does not fire on | Misses |
|---|---|---|---|
| `secret-token` | the vendor token shapes the redactor knows (`TOKEN_PATTERNS`): `sk-...`, `ghp_`/`gho_`/`ghu_`/`ghs_`/`ghr_...`, `github_pat_...`, `xox?-...`, `AKIA`/`ASIA` + 16, `AIza...`, `glpat-...`, `npm_...` | a placeholder such as `<your token>`, a shape not in the list | passwords, private keys (use a content rule), JWTs, other vendors' tokens, anything split, encoded or compressed |
| `card-number` | 13 to 19 digits starting 2 to 6, together or in card groupings (4-4-4-4, 4-4-4-1..4, 4-4-4-4-1..3, 4-6-5, 4-6-4) with one kind of space or dash, passing Luhn | the published test card numbers (Stripe's testing page and the common sandbox numbers), a failing Luhn check, a number inside a longer number or word, after a decimal point or after `+` | other groupings, numbers split over lines or fields, numbers starting 1, 7, 8 or 9, encoded numbers; about 1 in 10 random numbers of that shape passes Luhn, so some ids fire |
| `iban` | a capital country code from the IBAN length table, two check digits, then that country's length, together or in groups of four, passing mod-97 | a wrong length for the country, a failing check, a lower-case country code | countries not in the table, other groupings, account numbers that are not IBANs; the standard documentation examples (GB82 WEST ...) pass and fire |
| `us-ssn` | `AAA-GG-SSSS` or `AAA GG SSSS`, or nine bare digits with `ssn` or `social security` in the 40 characters before; area not 000, 666 or 900-999, group not 00, serial not 0000 | numbers breaking those rules, bare nine digits without the label, the shape inside a longer run (`1-123-45-6789-2`) | unlabelled bare numbers, other formats; it cannot tell issued from unissued, so placeholders such as 123-45-6789 fire |
| `nhs-number` | ten digits as 3-3-4 with one kind of space or dash, or ten bare digits with `nhs` in the 40 characters before, passing modulus 11 | a failing check digit, bare ten digits without the label, the shape inside a longer run | unlabelled bare numbers, other groupings; about 1 in 11 random ten-digit numbers passes, so some 3-3-4 phone numbers fire; no test range is exempted |
| `email` | `local@domain` with a dotted domain and a letter top-level domain, outside the names reserved by RFC 2606 and RFC 6761 (`example.com`/`.net`/`.org`, `.example`, `.test`, `.invalid`, `.localhost`) | reserved names, `user@host:path` (a git or ssh remote), `@scope/package`, a single-label host | obfuscated addresses, quoted local parts, non-ASCII addresses |
| `phone-e164` | `+`, a digit 1-9, 8 to 15 digits in all, together or with single spaces, dashes or dots | numbers without `+`, more than 15 digits, the fictional ranges (North American 555-0100 to 555-0199; UK drama ranges such as 020 7946 0xxx and 07700 900xxx) | national formats, brackets, extensions; it also fires on sums written as `+12345678` |
| `hl7-msh` | an HL7 version 2 header: `MSH` at a line start (or after a quote or space), a field separator, four or five distinct encoding characters, the separator again | `MSH` in running text, other segments alone | HL7 version 3 and CDA documents, messages whose `MSH` segment is not in the text |
| `fhir-patient` | a FHIR Patient resource: `"resourceType": "Patient"` in JSON, or `<Patient ... xmlns="http://hl7.org/fhir">` in XML | other resource types, the word Patient alone | patient data in other resources (Observation, Encounter ...) or formats |

Measured time at the 262,144-byte cap on this project's development machine (node v25.9.0, 28 inputs including adversarial repeats such as 256 K of `@`, `+` or `4111 `): the worst detector took 11.9 ms (`card-number` on `4111 ` repeated); a rule naming all nine runs each once per text, whatever the number of rules. One decision also shares one step budget across all its content patterns (four times the per-rule budget); past it the remaining content rules answer as "too costly" and fail closed.

### `guards.taint.private_paths` (0.16.0)

Globs (the `merge.always_review` grammar: relative to the project root, `*`, `?`, `**`; a glob with no `/` matches a name at any depth) of files that hold private data. Reading one, or a command that names one, marks the session as having touched private data, exactly like reading a credentials file: it never asks by itself, but a later step that reaches the network after untrusted content entered the session gets `taint.rule-of-two`. Outside the project only globs with no folder in them (such as `*.hl7`) match. Absent by default. A project file can add entries and can never remove one of yours ([ADR 0010](../adr/0010-the-user-file-is-a-floor.md)).

## Deferred asks (0.19.0)

Not a guard: a step after the guards in the Claude Code hook. A call whose verdict is `ask` and whose every objection is `destructive.*`, `online-delete.*`, `adapter.mcp-delete`, `document.delete|empty|shrink|heading|unknown`, `delete.ask` (0.21.0) or `replace.ask` (0.24.0) is held (denied with a reason, queued for the person) under `--unattended` or with `defer: true`; a call the person approved runs once if its session, folder, tool, arguments and files match. The verdict keeps the guard's rule id; a call let through on an approval is recorded as `defer.granted` (allow). A `deny` is never held or approved. Guide: [docs/deferred-asks.md](../deferred-asks.md).

| Rule id | When |
|---|---|
| `defer.granted` (allow) | the person approved exactly this call (code in the chat or `openmorals approve`), and this call used the approval |

## Fail-closed answers

These ids mean openmorals could not judge normally, so it asked (or denied, under `--unattended` or for a `hard` guard or rule). See [ADR 0005](../adr/0005-fail-closed-ask-on-error.md).

| Rule id | When |
|---|---|
| `parser.opaque` | the command's effect cannot be seen: a computed command name, `curl ... \| sh`, `base64 -d \| bash` |
| `parser.error` | the command could not be parsed |
| `<guard>.error` | a guard threw (deny if the guard is `hard`, for example `secrets.error`) |
| `rules.<id>.error` | your rule threw (deny if the rule is `hard`) |
| `rules.<id>` (reason says cut or too costly) | a content or detector rule whose text was cut at 256 KB with nothing found in the part kept, or a content rule that could not be searched within its step budget or the decision's shared one (0.16.0): deny for a deny rule, ask for an ask rule |
| `document.unknown`, `document.unreadable` (0.18.0) | a write onto an existing document that cannot be judged (no new content, text cut at 256 KB, a redirect over it) or a document that cannot be read: ask |
| `outbound.credential`, `outbound.private-data` (0.20.0, reason says the page is not known) | a password, code or private value typed where openmorals does not know the page (no browser page recorded in the session, a screen tool, the session's outbound memory unreadable): ask |
| `delete.ask` (0.21.0, reason says it cannot read it) | a file to be deleted exists but cannot be read: ask |
| `bylaws.invalid` | `openmorals.yaml` is invalid; the defaults are used and openmorals asks |
| `engine.error` | an internal error, or the CLI crashed while answering a hook |
| `hook.bad-input` | the hook input on stdin could not be read |
| `hook.unknown-target` | `openmorals hook` was given an unknown host name |
| `budget.unmeasured` | the session counter, history or taint state could not be saved |
| `audit.unwritable` | the audit log could not be written |
| `loop.error`, `taint.error` | a session check threw |
| `inbound.error` | the inbound scan failed; the session is treated as holding hidden instructions |
| the guard's own id, with a note (0.19.0) | the deferred-ask queue could not be read, a request file was unreadable or tampered, or a request could not be written: no approval is used, nothing is held, the normal verdict stands with a line saying why |

## The reviewer

The reviewer is not a guard. It never produces its own rule from nothing. When it escalates an ask to a deny (only with `reviewer.on_escalate: deny`), the rule id becomes `<original rule>+reviewer.escalate`. Cases: `REVIEW_CASES` (above). See [ADR 0007](../adr/0007-reviewer-can-only-escalate.md) and [docs/reviewer.md](../reviewer.md).

## The install scanner

`openmorals scan` has its own 35 rules (27 content rules and 8 from the file walk) with severities that map to deny (critical), ask (high, medium) or allow (low). They run on files before install, not on tool calls. The full table, with what each rule detects and the shapes measured to get past it, is in [docs/scanner.md](../scanner.md#the-rules). Count them after a build with `node -e "import('./dist/src/scanner/rules.js').then(m=>console.log(m.SCAN_RULES.length))"`.
