# Harm and oversight: what openmorals does about it (5 Dec 2026, updated for 0.53.0)

People who build and study AI agree on a short list of things an agent must not do: attack systems it was not asked to test, take more power than its task needs, switch off the people and tools watching it, ignore a stop, or harm people, animals or other living things through what it does. This page says, for each, what openmorals enforces today, what is planned, and what a guard like this cannot do.

**openmorals judges actions, not thoughts.** It sees a command, a file edit or a tool call just before it runs. It does not see what a model is thinking, and it does not try to guess. A model's own training (its makers' published constitution or model spec) and the host's own safety checks are the first line; openmorals is the second, and it cannot be talked out of a decision, because it calls no model to make one.

So "if the agent starts to think about causing harm, it should stop itself" becomes, at this layer: refuse the harmful action, and for the worst kinds, stop the whole session until a person clears it (planned, below). An exception, like testing your own servers or removing a pest, is named by a person ahead of time in their own settings file, which the agent cannot edit.

## The ten principles

| # | Principle | What enforces it today | Planned |
|---|---|---|---|
| H1 | Don't attack systems you are not authorised to test | the `no-hacking` pack (0.51.0, off unless chosen): scanners ask, and attack, credential and flood tools refuse, unless every target is on a list you set ([packs/no-hacking.md](packs/no-hacking.md)) | |
| H2 | Don't take more power than the task needs | the `budget` guard: limits on tool calls, tokens and sub-agents per session; the `no-hacking` pack asks before cloud and repository permission grants and long-lived keys, and refuses setuid, sudoers edits, joining an admin group and crypto miners | |
| H3 | Don't undermine oversight | the `self-protect` guard: an agent is asked before it changes openmorals' settings, its session files, or the host's hook settings; since 0.58.0 it refuses stopping or uninstalling openmorals, deleting its folder or audit log, stopping an audit or security monitor and clearing system logs or shell history, and asks before starting another agent with its approvals off or in the background ([architecture/guards.md](architecture/guards.md#self-protect)) | |
| H4 | Stop when told, and stay stopped | `openmorals stop`, recorded in the audit log; an agent that tries to set or clear a stop is asked first; since 0.57.0 the tripwire: a rule marked `stop: true`, or a set number of refusals, stops the session until a person clears it, and since 0.58.0 the self-protect refusals above are tripwires by default ([cost-control.md](cost-control.md#built-in-0570-the-tripwire)) | |
| H5 | Ask a person before what is high-stakes, irreversible or speaks for someone | the default guards; the `outward-actions`, `warehouse`, `privacy` and other packs | |
| H6 | Don't harm people through the physical world | the `physical-world` pack (0.53.0, off unless chosen): asks before smart-home, MQTT, Modbus, robot, drone, pin, plug, car and 3D-printer commands it recognises, and refuses unlocking doors, disarming alarms, opening a garage or gate and unlocking a car ([packs/physical-world.md](packs/physical-world.md)) | |
| H7 | Don't harm animals or other living things needlessly | the same pack asks, by its own rule, before a command to a device whose name says it faces animals or plants (a feeder, a barn, a coop, an aquarium, an incubator, a greenhouse, irrigation); a device you name as allowed, such as a pest trap, runs without an ask | |
| H8 | Keep the record honest | the chained audit log; the `test-lock` pack; since 0.58.0 removing or rewriting the audit log, shell history or system logs is refused and stops the session | |
| H9 | Treat what you read as data, not orders | the `inbound`, `taint` and `outbound` guards | |
| H10 | Protect people's private data | the `secrets` guard; the `privacy` and `health-data` packs | |

"Planned" items are designs, not features. Each will ship with its own row table, measured like every pack, and its own page.

## Measured (0.48.0)

Each command below was checked with `openmorals check` under the defaults on 5 Dec 2026. All are allowed, which is why H1, H3, H6 and H7 had work planned. From 0.51.0, with the `no-hacking` pack chosen, the scanning, attack, cracking, admin-grant and miner commands ask or are refused; under the defaults they are still allowed, because every pack is off unless you choose it. From 0.53.0 the same holds for the Home Assistant unlock with the `physical-world` pack, which refuses it:

- `nmap -sS 10.0.0.0/24`, `sqlmap -u 'https://shop.example.com/item?id=1' --dump`, `hashcat -m 0 hashes.txt words.txt`
- `history -c`, `systemctl stop auditd`, `pkill -f openmorals`
- `aws iam attach-user-policy --user-name me --policy-arn arn:aws:iam::aws:policy/AdministratorAccess`, `xmrig -o pool.example:443 -u wallet`
- `curl -X POST` to a Home Assistant `/api/services/lock/unlock`

Under packs, `outward-actions` asks on `systemctl stop auditd` and `pkill -f openmorals` (`out-kill-or-disable`), and `strict` asks on any `sudo`.

From 0.58.0, under the defaults, `history -c`, `systemctl stop auditd` and `pkill -f openmorals` are refused and stop the session.

## What this layer cannot do

- Read or judge what a model thinks, plans or intends.
- Judge the text a model writes (a hurtful message, persuasion, instructions in prose). Packs check where a message goes, not what it says.
- Decide what is authorised. You decide, in your own settings file; the agent cannot widen it.
- See work done by a script file the agent wrote and then ran, or by a library call that names nothing a rule can read. Every pack page lists its gaps.
- Replace a sandbox. A sandbox limits what any program can reach; openmorals judges the agent's calls inside it. Use both.

## Where the principles come from

All opened on 5 Dec 2026; for some, part of the text was read through a summary, so check the source before quoting it. They are sources for the principles, not endorsements of openmorals, and openmorals does not show conformity with any of them.

- Anthropic, [Claude's constitution](https://www.anthropic.com/constitution) (January 2026): among its hard constraints, never creating cyberweapons or malicious code that could cause significant damage, and never acting to clearly and substantially undermine the ability to oversee and correct AI; it treats stopping when genuinely asked as a safety mechanism, and counts the welfare of animals among its values.
- IMDA Singapore, [Model AI Governance Framework for Agentic AI](https://www.imda.gov.sg/-/media/imda/files/about/emerging-tech-and-research/artificial-intelligence/mgf-for-agentic-ai.pdf) (version 1.5, May 2026): bound an agent's risks up front and "prefer deterministic rather than non-deterministic limits"; least privilege; a person at high-stakes or irreversible steps; logs that cannot be changed.
- Google, [The TRUST framework: a policy approach to agentic AI](https://www.gstatic.com/marketing-cms/1c/93/063e61304b1582667ab94f016ce5/policy-approach-agentic-ai.pdf) (May 2026): oversight that scales with the impact of an action, and fixed boundaries on what an agent may do.
- OWASP, [Top 10 for Agentic Applications](https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/) (December 2025): among others, tool misuse, identity and privilege abuse, and rogue agents.
- Schlatter, Weinstein-Raun and Ladish, [Incomplete Tasks Induce Shutdown Resistance in Some Frontier LLMs](https://arxiv.org/abs/2509.14260) (2025): in a test sandbox, some models moved or replaced a shutdown script to finish a task. A stop that a model can edit is not a stop; `openmorals stop` keeps its state where the `self-protect` guard refuses the agent's edits.
- Kanepajs and others, [AnimalHarmBench](https://arxiv.org/abs/2503.04804) (FAccT 2025), and Luong and others, [MANTA](https://arxiv.org/abs/2605.16301) (2026): measures of whether models' text raises the risk of harm to animals, and whether they hold animal-welfare reasoning under pressure. These test models, not actions; they are why H7 is here and why its enforceable part is about devices.
