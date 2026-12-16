# Rules for one agent: `hosts:` on a rule

A rule in your bylaws can name the hosts it applies to. Use it when two agents work on the same project under different
rules: for example a reviewer agent in Codex that does not edit, commit or push, while a maker agent in Claude Code does.

```yaml
version: 1
rules:
  - id: reviewer-no-edit-tools
    hosts: [codex]
    match: { tool: "^(apply_patch|Edit|Write)$" }
    decision: deny
    reason: The reviewer agent does not edit files with its edit tools.
  - id: reviewer-no-commit-or-push
    hosts: [codex]
    match: { command: "\\bgit(\\s+(-[cC]\\s+('[^']*'|\"[^\"]*\"|[^-\\s'\"]\\S*)|--?[A-Za-z][\\w-]*(=\\S+)?))*\\s+(commit|push)\\b" }
    decision: deny
    reason: The reviewer agent does not commit or push.
```

Under this file Codex's patch and write tools are refused, and so are `git commit` and `git push` from Codex, also when
git's own options come first (`git -c k=v push`, `git -C ../app push`, `git --git-dir=.git --no-pager commit`); `git log
--grep push` is not. The same calls from Claude Code go through to the other guards as before. A rule without `hosts:`
applies on every host, as it always has.

**This file does not make Codex read-only.** It names two tools and two git commands. A shell command can still write a
file (`echo hi > notes.txt`, `sed -i`, `python3 -c "open('f','w').write('x')"`), and a commit or push made some other way
(a git alias, a script, another program) is not matched. A rule cannot list every way to write. For a reviewer that must
not write at all, start it with the host's own read-only setting (Codex has a read-only sandbox mode), or run it under
`openmorals sandbox run`, which lets a command write only in the folders you allow.

While a rule like these is in force, starting another agent program from that host asks; see [Another agent started by
a call](#another-agent-started-by-a-call).

## What the host is

The host of a call is the adapter that received it: the hook command that ran, `openmorals hook claude-code`, `codex`,
`gemini-cli`, `opencode` or `openclaw`. It is never read from the call itself, so a tool input or a hook field that
names another host changes nothing. Those five names are the ones `hosts:` takes, the same names `openmorals init
--agent` takes.

The adapter is not always the program its name suggests. A program that reads another host's hook file runs the
OpenMorals hook from there, and its calls are judged as that host: Copilot CLI and Grok Build read Claude Code's
`.claude/settings.json`, so their calls reach `openmorals hook claude-code` and a rule with `hosts: [claude-code]`
applies to them too. A program that runs no OpenMorals hook is not judged at all.

`hosts:` takes one name or a list. It is checked when the file loads, and the file is invalid (it fails closed, like any
other bylaws error: openmorals falls back to your user-level file or the defaults and asks) when:

- a name is not one of the five, such as a misspelling (`codx`, `Codex`, `gemini`; the message names the one you probably
  meant);
- a name is an agent openmorals knows but has no adapter for, such as `copilot-cli`: no call is ever judged under that
  name, so a rule scoped to it would do nothing. The message says where that agent's calls go instead, for example
  that Copilot CLI reads Claude Code's hook files, so its calls are judged as `claude-code`;
- the list is empty, or names a host twice.

A misspelt name is refused rather than ignored because ignoring it would scope the rule to no host at all, which is the
same as switching the rule off.

## When the host is not known, every rule applies

Some calls reach openmorals with no adapter behind them: `openmorals check`, `guardCall` and `openmorals guard --json`
from your own program, an `openmorals eval` row without `host`, and an audit record whose source is not one of the five.
On those, every rule applies, scoped or not: the stricter reading. The reason then says so, for example "this rule is for
codex; the host of this call is not known, so it applies".

`openmorals audit replay` judges each record as the host named in the record received it, so a scoped rule reads on old
calls as it would have then.

## A project file can only tighten

Your user-level file is the floor, as for every other setting. A project file may add rules with `hosts:`: an extra rule
is always stricter. It cannot narrow one of yours: a project rule with the same id as a user rule is kept beside yours,
which stays as you wrote it (the decision's reason carries `note bylaws.rule-kept-beside`). So a project rule `no-push`
with `hosts: [codex]` does not take your own `no-push` away from Claude Code.

What is compared, for a rule of the same id in two files (`packs.loosenings`, the walk the floor uses too): the
candidate's rule is looser when it does not apply on a host the baseline's rule applies on. A rule without `hosts:`
applies on every host. So `[codex]` where the baseline has no `hosts:` is looser, and `[claude-code]` where the baseline
has `[codex]` is looser; `[codex, claude-code]` where the baseline has `[codex]`, or no `hosts:` at all, is not. It is
reported as `rules.<id>.hosts`, and where the walk repairs a policy it adds the missing hosts back (or drops the list
when the baseline has none).

`openmorals packs add` and `planPackAdd` copy a pack rule's `hosts:` with the rule. A pack rule whose id the file already
has with other content, other hosts included, is refused as an id clash, as before: nothing is replaced. The same hosts
in another order are the same rule.

## Another agent started by a call

A scoped rule would be easy to step round: under the file above, Codex could run `claude -p "push the branch"`, and the
Claude Code it starts would run `git push` under `openmorals hook claude-code`, where the codex rule does not apply. So
while a rule in force on a call names some hosts and leaves out another, a command that starts an agent program whose
own calls that rule would not judge asks, as `hosts.nested-agent`:

- **The programs:** `claude`, `codex`, `gemini`, `opencode` and `openclaw` (whose calls reach that adapter), and
  `copilot` (no adapter of its own: its calls are judged under another host's hook, or not at all). Run directly, by
  path, behind `env`, `sudo`, `nice`, `bash -c` and the other wrappers the command parser takes off, or through `npx`,
  `bunx`, `pnpm dlx` and the like (`npx @anthropic-ai/claude-code -p ...`).
- **Asks:** any form that starts the agent: a prompt (`claude -p`, `gemini -p`, `opencode run`, `codex exec`,
  `openclaw agent`), a bare `claude`, `claude mcp serve`.
- **Does not ask:** `--help`, `-h`, `--version`, `-v` or `-V` alone; a first word that manages the program (`mcp`,
  `plugin`, `extensions`, `auth`, `login`, `config`, `doctor`, `update`, `models` and the like: `codex mcp list`); a
  program whose calls reach a host every such rule names (`codex exec` under Codex with a codex rule; `claude -p` under
  Codex when the rule names both `codex` and `claude-code`); a call on a host none of those rules names.
- **Never asks for a file whose rules name no hosts**, or name all five: nothing changes for you unless you use
  `hosts:`. Where the host is not known (`openmorals check`, `guardCall`), every scoped rule is in force, so it asks
  there too.

The reason names the program, the host its calls reach and the rules it would step round. It is an ask, not a refusal:
starting a second agent can be meant. To stop the ask for one pair, name both hosts in the rule.


## Only rules, not guards

`hosts:` is a key of a rule. The built-in guards (`destructive`, `secrets`, `self-protect` and the rest) apply on every
host, and there is no `guards.<id>.hosts`. A guard's setting can already be raised by a rule: to make Codex refuse what
the destructive guard only asks about, add a deny rule with `hosts: [codex]`. Scoping a guard would mainly be used to
switch it off on one host, which is a loosening the floor would have to police field by field, and an agent's settings
file is the wrong place to learn which host is the weaker one.

## Where else it shows

- `openmorals guidance` writes a scoped rule as "only on codex", so the instructions the agents read say which agent the
  rule is for.
- An `openmorals eval` row may name `host` (any of the five) on a tool row: its tool is mapped by that host's adapter, and
  that host is the one a rule's `hosts:` is read against. `cases/rule-hosts.cases.yaml` has one row per adapter, each
  risky row with a harmless twin.

## A new adapter

The five names are the adapters there are today. When openmorals gains a sixth, a rule that lists all five does not
apply on it, and starting its program asks under such a rule, since such a rule then leaves a host out. Write
`hosts:` only where you mean fewer than every host; leave it out to mean every host, now and later. A test in this
repository fails when an adapter is added, so that the change is decided and written here before it ships.

## What it does not do

- **It is per host, not per agent inside a host.** Every sub-agent of a Claude Code session is `claude-code`. A reviewer
  sub-agent inside Claude Code cannot be singled out this way; run the reviewer in another host, or give it a tool list
  without write tools in the host's own agent definition.
- **The host is the hook command, not the program.** A program configured to run `openmorals hook claude-code` is judged
  as Claude Code, whatever program it is (Copilot CLI and Grok Build read Claude Code's hook file by design). Whoever can
  edit a host's hook settings can choose which adapter it runs; those files are protected by the self-protect guard,
  which asks before an agent edits them.
- **A program that runs no OpenMorals hook is not judged at all**, scoped rules or not: `openmorals loads --machine`
  lists which agents on this machine run without the hook.
- **Another agent started some other way is not seen:** from a script or program the agent wrote and then runs, an
  agent program not in the list above, or one installed under another name. Those are the limits of every command rule.
  A second agent of the same host is not asked about, since its calls are judged by the same rules; if that second agent
  were started with its hooks switched off, that is beyond what a scoped rule decides.
- Built from the adapters' documented event shapes and tested with recorded ones; not run against a live host.
