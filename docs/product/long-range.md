# The long-range direction, 2027 to 2031

**Status: proposed, not decided.** Nothing on this page is scheduled or promised. Every item not marked **Built (version)** is **Planned** in the sense of [../README.md](../README.md): it may change or be dropped. What exists today is in [features.md](features.md); the nearer direction is in [direction.md](direction.md), and where openmorals can run today is in [deploy-anywhere.md](deploy-anywhere.md). Written 7 Dec 2026.

## In one line

openmorals aims to be **the rulebook you own, which any agent obeys, on any model and any host, with public evidence that it works**. It stays a guard layer outside the model ([ADR 0001](../adr/0001-a-guard-layer-not-a-factory-platform-or-standard.md)): it refuses, asks or reports ([ADR 0014](../adr/0014-the-checker-can-only-refuse-ask-or-report.md)), and no model ever approves anything.

## What we expect to change

These are the assumptions the plan rests on. Each is checked again every quarter, and the plan turns if one stops holding.

1. **Agents act for longer, with money and with devices.** A guard that judges one step at a time is not enough; it should also judge a step against what the person allowed for the whole task.
2. **Guarding agents is becoming common for organisations, but not for individuals.** What stays rare is one file a person owns, kept on their own machine, enforced the same way on competing agents, at no cost.
3. **"Show your controls" becomes a condition of buying, insuring or auditing agent work.** Records a person or a reviewer can check matter more each year.
4. **Models get safer, and an independent check outside the model stays useful.** A model's own safety and an outside rule do different jobs.
5. **Agent policy formats converge.** openmorals should read and write the common formats and offer its test corpus to them, not compete with them.

## Four horizons

| Horizon | Window | Goal | How we will know |
|---|---|---|---|
| **Ship** | to March 2027 | the free guard in outside hands | a 1.0 release candidate on npm and PyPI; live runs on three agent hosts; a full working-day run with its false asks fixed; the first outside users |
| **Earn the floor** | 2027 | people keep it on | three hosts enforced and checked by `doctor`; under one ask per hundred harmless calls over a large recorded sample; teams running the merge checks; a growing number of outside users |
| **Become the reference** | 2028 to 2029 | others test against it | the corpus or conformance rows cited by others; policy import and export with the main open formats |
| **Become infrastructure** | 2030 to 2031 | the rulebook format travels | the rule file compiled to several hosts' own permission systems; the charter and corpus held by an independent body |

Inside every horizon the order is the same: **prove on a live host, then widen.** A design may be written early; nothing is marked Built before it has run on a live agent.

## The moral layer

The first ring was built in December 2026 ([harm-and-oversight.md](../harm-and-oversight.md)). The long-range shape has three rings.

| Ring | What it holds | Built | Planned |
|---|---|---|---|
| **1. Do no harm** (refuse) | attacks on systems that are not yours, unlocking or disarming devices, switching oversight off, a stop that holds the session | `no-hacking` 0.51.0, `physical-world` 0.53.0, the tripwire 0.57.0, `self-protect` 0.58.0 | a name-list check on ordering dangerous materials; containment inside test sandboxes; the floor and the tripwire passed down to every subagent |
| **2. Ask before care** (ask) | anything touching a person's data, money, body, reputation or relationships; living beings; public posts; signatures | `privacy`, `health-data`, `outward-actions` and others | named-tool rules for payments, signatures, cloud cost and bulk sends; a record of every ask; a check against what the person allowed for the whole task |
| **3. Guard the agent itself** | the agent's rules, memory and instructions protected from being rewritten by what it reads; the agent cannot loosen its own floor | the taint judge, the `learn` guard, `self-protect`, the floor that only tightens | injection cases in the test rows; protecting identity and memory files; where each remembered line came from |

**Ring 1 is opt-in.** Every pack is off until the person turns it on, and new refusals by default stay limited to where an ask would loop ([ADR 0017](../adr/0017-refuse-only-where-an-ask-would-loop.md)).

**A charter.** The ten principles in [harm-and-oversight.md](../harm-and-oversight.md) become a versioned charter. Each principle names the rules that enforce it, the rows that test it and what it cannot cover; a principle with no enforcing rule is listed as advice, never as enforced. Exceptions (a device, target or recipient the person names in advance) live in the person's own file, which the agent cannot edit.

**Conformance levels, not a badge.** A command anyone can run would print which level holds on this machine: **L1** the hook is registered and its failure rule printed; **L1c** it also fails closed where the host allows; **L2** the packs the person chose are on and their rows pass here; **L3** a team floor is pinned and enforced at the merge; **L4** a published score and an audit export cover the period. These are facts a command prints, never a mark anyone sells.

**What it will never claim:** that an agent is moral, safe or aligned; that nothing harmful happened because no rule fired; that it reads intentions. It says which actions it saw, what it decided and what it cannot see.

## Reaching more platforms

Each platform gets the honest route its design allows, in the four kinds of [deploy-anywhere.md](deploy-anywhere.md):

- **Enforced before the action**, through a host hook: the five local hosts today, then others whose hooks are shown to block in a live run. A plugin or extension counts as advice until a live run shows its hook blocking.
- **Enforced in your program**: recipes that call `guard --json` from an approval callback, for agent platforms that offer a callback but no hook.
- **Advice**: skills and instructions where nothing can enforce.
- **After the fact**: judging exported traces, and the merge verdict.

Proof on hosts already supported comes before new adapters.

## Considered and refused

- A learned classifier that judges intent, or a paid model in the decision path.
- A hosted console of our own, for now ([ADR 0016](../adr/0016-no-proxy-or-gateway-for-now.md)).
- Our own agent, agent platform, sandbox, gateway, registry or marketplace.
- Issuing identities, or holding or moving money: we check the calls that do it.
- Reading the model's reasoning.
- A badge or seal for sale.
- A rival policy standard.
- Packs that need a fact the call does not carry.

## How scope stays coherent

A new idea is built only if the decision comes from what the call itself carries, the person owns the rule, it can be measured (including how often it asks on harmless work), its reach is described honestly, it needs no server, money or lock-in, and it is not already built. At most three new areas enter the build queue a quarter while fewer than three agent hosts have been run live.
