# Who openmorals is for, and what each of them needs next

Written 4 Dec 2026 from a review that looked at openmorals from the seat of each kind of person who might use it. It says, for each, what openmorals does for them today, what stands in their way, and the free improvements proposed for them. Status words: **Built (version)**, **Planned**, **Proposed** (suggested here, not yet planned). Nothing below is a promise of a date.

## First, for everyone

- openmorals 0.45.0 is built and tested, and **not published yet**: not on npm or PyPI, no binary released. You build it from a clone (see the [README](../../README.md)).
- CI is switched off for now; the full suite was last run on every platform at 0.7.0, and later versions are tested on macOS. Linux and Windows users should expect to find problems, and reports are welcome.
- It guards what an agent's host sends to its hook: Claude Code, Codex CLI, Gemini CLI, opencode and OpenClaw. A browser the agent drives, or a desktop app with no hook, is not guarded ([design-principles-and-limits.md](design-principles-and-limits.md)).

For each person below, the first step is the same: a published release that installs in one line. That comes before anything else here.

## By seat

| Who | What openmorals gives them today | What stands in the way | Proposed next (free) |
|---|---|---|---|
| A founder building an agent product | Apache-2.0 engine; a check a program can call before a tool runs ([embedding.md](../embedding.md), 0.44.1, Preview); allow, ask or deny with a rule id and a reason | no package to depend on; no stable promise on the decision's shape; no measured sheet to show a buyer | a semver-stable decision shape with a schema test; a measured sheet per pack (rows, caught, false alarms, known gaps), generated from `openmorals eval` |
| A researcher in agent safety | `openmorals eval` with catch and false-alarm rates and timings; 564 benign rows; known gaps kept as rows | rows spread across packs; gaps found by people, not tools | `openmorals eval --mutate`: rewrite every caught row the ways a shell treats the same (flag clusters, quoting, a path, a wrapper word, a pipe, a newline, escapes) and report any rewrite that changes the decision; a versioned, citable row set with a datasheet |
| A coder working alone with an agent | `init`, the `solo-dev` and `beginner` packs, trash and restore, `scan` before installs, one-time approvals (`approve`) | building from source; macOS-only testing; one-line scripts (`python -c`, `node -e`) that send data are a known gap | a Linux and WSL test pass; a rule for interpreter one-liners that write to a listed host; the reason for every hold shown in one plain line in every host |
| A software engineer on a team | the same packs on every machine (shared files), `test-lock`, `outward-actions`, the reviewer | CI is the place a team wants proof, and CI is off here | (team needs are outside the free engine) |
| A security engineer | `information-security`, `production-ops` and `privacy` packs; the audit log; the threat model | no statement per host of what reaches the hook and what does not | a hook conformance table: a scripted test, per host and version, that each kind of tool call reaches the hook and a deny stops it |
| A data analyst or engineer | `production-ops` asks before any database client runs | every read query asks too, so people turn it off | a warehouse pack that reads what a statement does: deny `DROP`, `TRUNCATE` and an unfiltered `DELETE` or `UPDATE` on a connection you name as production, ask before exports and writes, allow a plain `SELECT` |
| Finance, accounting, purchasing and support staff | `outward-actions` asks before mail, chat messages, publishing and the Stripe CLI's payment commands | their files are spreadsheets and they do not use a terminal; a payment sent with curl, wget or httpie straight to a payment API is not named by any public pack | spreadsheet inputs read by a fixed converter (never a model), hashed on the original file; a rule that reads curl, wget, httpie and xh calls that write to payment and e-signature APIs, built from one host list, with rows for quoting, pipes and newlines |
| A personal user | the `daily` and `privacy` packs | most people use chat apps, not a terminal with hooks | packs installed through a host's own plugin list where the host has one |
| A host or model vendor | a neutral layer that uses their hook contract as documented | no published record of how each host's hooks behave | the hook conformance table above |
| An open-source contributor | Apache-2.0, a test suite, [contributing/](../contributing/) | no automatic checks on a pull request while CI is off | "add one write host with one caught row and one harmless twin" as labelled first issues, and one local command that runs what CI would |

## What runs through all of it

- **Programs first, a model last, a person always.** Each proposal above is a check a program can run. Where a judgement is needed, it is marked as one.
- **Gaps are kept as rows.** A known gap is a test row that says so, until it is closed.
- **Measured, not claimed.** Every figure about a pack should come from `openmorals eval` on a named version and date.

The proposals here are tracked in [requirements/](../requirements/README.md) once they are planned; until then they are only suggestions.
