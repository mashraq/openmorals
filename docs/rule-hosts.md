# Rules for one agent: `hosts:` on a rule

A rule in your bylaws can name the hosts it applies to. Use it when two agents work on the same project under different
rules: for example a reviewer agent in Codex that may only read, while a maker agent in Claude Code writes and pushes.

```yaml
version: 1
rules:
  - id: reviewer-no-writes
    hosts: [codex]
    match: { tool: "^(apply_patch|Edit|Write)$" }
    decision: deny
    reason: The reviewer agent may only read.
  - id: reviewer-no-push
    hosts: [codex]
    match: { command: "\\bgit\\s+push\\b" }
    decision: deny
    reason: The reviewer agent may not push.
```

Under this file `git push` from Codex is refused, and the same command from Claude Code goes through to the other guards
as before. A rule without `hosts:` applies on every host, as it always has.

## What the host is

The host of a call is the adapter that received it: the hook command the host's settings run, `openmorals hook
claude-code`, `codex`, `gemini-cli`, `opencode` or `openclaw`. It is never read from the call itself, so a tool input or a
hook field that names another host changes nothing. Those five names are the ones `hosts:` takes, the same names
`openmorals init --agent` takes.

`hosts:` takes one name or a list. It is checked when the file loads, and the file is invalid (it fails closed, like any
other bylaws error: openmorals falls back to your user-level file or the defaults and asks) when:

- a name is not one of the five, such as a misspelling (`codx`, `Codex`, `gemini`; the message names the one you probably
  meant);
- a name is an agent openmorals knows but has no adapter for, such as `copilot-cli`: no call of it is ever judged, so a
  rule scoped to it would do nothing;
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
has with other content, other hosts included, is refused as an id clash, as before: nothing is replaced.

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

## What it does not do

- **It is per host, not per agent inside a host.** Every sub-agent of a Claude Code session is `claude-code`. A reviewer
  sub-agent inside Claude Code cannot be singled out this way; run the reviewer in another host, or give it a tool list
  without write tools in the host's own agent definition.
- **The host is the hook command, not the program.** A program configured to run `openmorals hook claude-code` is judged
  as Claude Code. Whoever can edit a host's hook settings can choose which adapter it runs; those files are protected by
  the self-protect guard, which asks before an agent edits them.
- **A host with no adapter is not judged at all**, scoped rules or not: `openmorals loads --machine` lists which agents on
  this machine run without the hook.
- Built from the adapters' documented event shapes and tested with recorded ones; not run against a live host.
