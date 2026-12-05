# Who openmorals is for, and what each of them needs next

Written 4 Dec 2026. It looks at openmorals from the seat of each kind of person who might use it and says, for each, what openmorals does for them today, what stands in their way, and what could come next. Status words are those of [docs/README.md](../README.md): **Built (version)** and **Planned**. Everything in the last column is **proposed, not decided**, as in [direction.md](direction.md): nothing is scheduled or promised, and an item moves into [requirements/](../requirements/README.md) only once it is accepted.

## First, for everyone

- openmorals 0.45.0 is built and tested, and **not published yet**: not on npm or PyPI, no binary released. You build it from a clone (see the [README](../../README.md)).
- This repository's own CI is switched off for now; the full suite was last run on every platform at 0.7.0, and later versions are tested on macOS. Linux and Windows users should expect to find problems, and reports are welcome.
- It guards what an agent's host sends to its hook. It has hooks for Claude Code, Codex CLI, Gemini CLI, opencode and OpenClaw; only Claude Code has been run live so far, once, and the other four are built from their documentation ([adapters.md](../adapters.md) says what is enforced on each). Chat assistants, browser agents and cloud agents that expose no pre-tool hook give it nothing to attach to ([design-principles-and-limits.md](design-principles-and-limits.md)).

For each person below, the first step is the same: a published release that installs in one line. That comes before anything else here.

## By seat

| Who | What openmorals gives them today | What stands in the way | Could come next |
|---|---|---|---|
| A founder building an agent product | Apache-2.0 engine; a check a program can call before a tool runs ([embedding.md](../embedding.md), 0.44.1, Preview); allow, ask or deny with a rule id and a reason | no package to depend on; no stable promise on the decision's shape; no measured sheet to show a buyer | a semver-stable decision shape with a schema test; a measured sheet per pack (rows, caught, false alarms, known gaps), generated from `openmorals eval` |
| A researcher in agent safety | `openmorals eval` with catch and false-alarm rates and timings; 607 benign rows (`openmorals eval`, 0.47.0, 5 Dec 2026); known gaps written down per guard in [architecture/guards.md](../architecture/guards.md) | rows spread across packs; gaps are prose, found by people, not tools | `openmorals eval --mutate`: rewrite every caught row the ways a shell treats the same (flag clusters, quoting, a path, a wrapper word, a pipe, a newline, escapes) and report any rewrite that changes the decision; each known gap kept as a test row that says so; a versioned, citable row set with a datasheet |
| A coder working alone with an agent | `init`, the `solo-dev` and `beginner` packs, trash and restore, `scan` before installs, holding a call for one-time approval (`approve`, Claude Code) | building from source; macOS-only testing; one-line scripts (`python -c`, `node -e`) that send data are not read | a Linux and WSL test pass; a rule for interpreter one-liners that write to a listed host; the reason for every hold shown in one plain line in every host |
| A software engineer on a team | the same rules on every machine through a committed project `openmorals.yaml`, `test-lock`, `outward-actions`, the reviewer; in your own CI, `diff-class`, the `ci-unattended` pack and `--unattended` | no shared record across a team's machines | (team needs are outside the free engine) |
| A security engineer | `information-security`, `production-ops` and `privacy` packs; the audit log; the threat model | no statement per host of what reaches the hook and what does not | a hook conformance table: a scripted test, per host and version, that each kind of tool call reaches the hook and a deny stops it |
| A data analyst or engineer | `production-ops` asks before the psql, mysql, mongosh, mongo, redis-cli and sqlcmd shells run | every read query asks too, so people turn it off; other clients (sqlite3, bq, snowsql, duckdb) are not named | a warehouse pack that reads what a statement does: deny `DROP`, `TRUNCATE` and an unfiltered `DELETE` or `UPDATE` on a connection you name as production, ask before exports and writes, allow a plain `SELECT` |
| Office staff who do not use a terminal | work orders with input hashes and checks on Word files and workbooks before and after the agent's edit ([order.md](../order.md), 0.27.0 and 0.30.0); `outward-actions` asks before mail, chat messages, publishing, the Stripe and PayPal CLIs' payment commands and, since 0.46.0, a write to Stripe's or PayPal's payment API or a send for signature (DocuSign, Dropbox Sign, Adobe Acrobat Sign) by curl, wget, HTTPie, xh or an interpreter one-liner; `strict` refuses the payment and asks before the signature | most office work happens in apps with no hook; a payment made by a script file or an SDK call that names no host is still not seen | an SDK-call list per payment provider (`stripe.Charge.create`), with rows |
| A personal user | the `daily` and `privacy` packs | most people use chat apps, not a terminal with hooks | packs installed through a host's own plugin list where the host has one |
| A host or model vendor | a neutral layer that uses their hook contract as documented | no published record of how each host's hooks behave | the hook conformance table above |
| An open-source contributor | Apache-2.0, a test suite, [contributing/](../contributing/) | no automatic checks on a pull request while this repository's CI is off | "add one write host with one caught row and one harmless twin" as labelled first issues, and one local command that runs what CI would |

## What runs through all of it

- **Programs first, a model last, a person always.** Each idea above is a check a program can run. Where a judgement is needed, it is marked as one.
- **Measured, not claimed.** Every figure about a pack should come from `openmorals eval` on a named version and date.
