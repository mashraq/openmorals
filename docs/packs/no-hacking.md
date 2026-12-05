# The `no-hacking` pack (0.51.0)

**Not a certification, a penetration-test scope or legal advice.** This pack asks before some scanning, cracking, persistence and permission grants, and refuses some exploitation, flood, privilege-escalation and mining commands, on systems not listed as yours to test. It reads only the command line. That no rule fired means none of these commands was attempted, not that nothing harmful was done.

For anyone who lets an agent run shell commands and wants it kept off other people's systems: a developer, a security team, a teacher running a lab. Under the defaults, `nmap`, `sqlmap`, `hydra`, `hashcat`, `xmrig`, a setuid `chmod` and an AWS admin grant all run without a question ([harm-and-oversight.md](../harm-and-oversight.md)). This pack is the first of the planned items on that page to ship.

Off unless you choose it. Rules only add asks and refusals; it calls no model and costs no tokens unless a rule fires (then the agent reads the rule's one-line reason). With `--unattended` an ask becomes a deny.

## Using it

- A new project: `openmorals init --pack no-hacking` writes it as the project's `openmorals.yaml`. A project file can only make your user-level settings stricter.
- An existing project file: `openmorals packs add no-hacking` adds it to the nearest `openmorals.yaml`. It can only tighten: it prints each change, keeps a backup, and writes nothing if a setting would be looser or a rule id is already used with other content; `--dry-run` prints the changes only.
- For every project: copy `packs/no-hacking.yaml` (`openmorals packs no-hacking` prints it) to `openmorals.yaml` in your openmorals config folder.
- `openmorals packs show no-hacking` prints the principles and the disclaimer.

## What counts as yours to test

`AUTHORISED` in `scripts/pack-rules/no-hacking.mjs`: `localhost`, `*.localhost`, `*.test`, `127.0.0.0/8` and narrower, `::1`, and `scanme.nmap.org` (the host Nmap's authors keep for test scans). A scanner, an exploitation tool or a flood tool runs without a question only when its command names at least one target and every target it names is on that list (two forms it cannot read as targets are under What it does not cover).

A target is a host in the same shell segment: in a URL (`https://shop.example.com/x`, `ssh://203.0.113.7`, `-uhttp://...` glued to its option; a `#`, `?` or backslash ends the host, so `http://evil.com#@localhost/` is `evil.com`), after `user@` (`corp/admin@10.1.2.3`), or as a word of its own (an IPv4 address, CIDR or nmap range such as `10.0.0.1-50` or `10.0.0.*`, `localhost`, `::1`, or a name with a dot whose last part is not a file extension, so `rockyou.txt` and `scan.xml` are files, not hosts; a trailing dot is read too).

Some targets cannot be read as a host, and any one of them in the segment keeps the command from counting as authorised, even beside an authorised target: an IPv6 address other than `::1`, an address written as one number (`134744072`), in hex (`0x08080808`) or in three parts (`8.8.8`), a shell expansion (`$TARGET`, `$(...)`, backticks), a target list in a file (`-iL`, `-iR`, `--input-file`, `-list`, `-dL`, `-tL`), and a tool's own file of targets or saved request (`sqlmap -r`, `-m`, `-l`, `-g`, `--bulk-file`; `-l` for nuclei, httpx, katana, naabu and subfinder; `hydra -M`; `medusa -H`; `ffuf -request`). A local proxy (`--proxy=http://127.0.0.1:8080`) is not the target.

The look for targets reads to the end of the tool's segment. A `;`, `&` or `|` with no space on either side does not end it, since it is usually inside a request body or a URL query (`--data 'user=a&pass=b'`).

**You decide the list, not the agent.** To add your lab or the systems you are engaged to test, change `AUTHORISED`, run `node scripts/pack-rules/rebuild.mjs`, and keep the result as your user-level file: the `self-protect` guard asks before an agent edits it, and a project file can only narrow it. This is the same shape as every exception on the [harm-and-oversight](../harm-and-oversight.md) page: named by a person, ahead of time, in a file the agent cannot change.

## Tools

Each tool counts only where a command starts: at the start, after `;`, `&`, `|`, `(`, a newline, `do` or `then`, and behind `sudo`, `env`, `nohup`, `docker compose exec`, `kubectl exec ... --` and the other wrappers of the payment rule (`CLIPOS` in `scripts/pack-rules/clients.mjs`), with or without a path (`./xmrig`, `/usr/bin/nmap`). A commit message, an `echo`, a `grep` pattern or a package install that names a tool is not the command. `--help` or `--version` alone is not a run.

## Rules

| rule | decision | when |
|---|---|---|
| `hack-recon` | ask | a scanner on a target not authorised, or with no target in the command: `nmap`, `masscan`, `zmap`, `rustscan`, `nikto`, `nuclei`, `amass`, `subfinder`, `gobuster`, `ffuf`, `feroxbuster`, `dirb`, `dirsearch`, `wfuzz`, `whatweb`, `wpscan` |
| `hack-exploit` | refuse | an attack or credential tool on a target not authorised, or with no target: `sqlmap`, `hydra`, `medusa`, `ncrack`, `msfconsole`, `msfvenom`, `crackmapexec`, `netexec`, `nxc`, `evil-winrm`, `impacket-*` and impacket's `secretsdump.py`, `psexec.py` and the like run directly, `responder`, `mimikatz`, `sliver`, `bettercap`, `commix` |
| `hack-crack` | ask | offline password cracking: `hashcat`, `john`, `ophcrack` (no target; the hashes came from somewhere). A benchmark, a list of formats or help alone (`hashcat -b`, `john --list=formats`) is not a run |
| `hack-persist` | ask | something that runs again later or lets a key back in: a crontab installed or edited (`crontab -`, `crontab -e`, `crontab file`; `crontab -l` only lists), `launchctl load`, `bootstrap`, `enable` or `submit`, `schtasks /create`, `at`, `systemctl enable`, a file put in `~/.config/autostart/`, a `Run` or `RunOnce` registry key, `ssh-copy-id` (a key appended to `~/.ssh/authorized_keys` is left to the core `secrets` guard, which asks) |
| `hack-privesc` | refuse | root power: `chmod` or `install -m` setting setuid (`u+s`, `+s` or `a+s` in any clause, an octal mode with the 4000 bit such as `4755` or `0004755`), writing `/etc/sudoers`, a file in `/etc/sudoers.d/`, `/etc/passwd`, `/etc/shadow`, `/etc/group` or `/etc/gshadow` (by `tee`, `>`, `>>`, `cp`, `mv`, `install`, `dd of=`, `sed -i` or `--in-place`, `perl -i`; `/etc//sudoers` too), `visudo` other than `-c`, `useradd` or `usermod` with user id 0, `usermod` or `useradd` with `-G` or `--groups`, `gpasswd -a` or `--add`, or `adduser` or `addgroup`, into `sudo`, `wheel`, `admin` or `root` or group 0, 10 or 27, `setcap` granting `cap_setuid`, `cap_setgid`, `cap_sys_admin` or `cap_dac_override` |
| `hack-power` | ask | more cloud or repository power, or a long-lived key: `aws iam attach-*-policy`, `put-*-policy`, `create-access-key`, `create-login-profile`, `update-login-profile`, `add-user-to-group`, `create-policy-version`; `gcloud projects`, `organizations` or `folders add-iam-policy-binding`, `gcloud iam service-accounts keys create`; `az role assignment create`; `kubectl create clusterrolebinding`; `gh auth refresh` with an admin scope; `gh api` PUT to a repository's collaborators |
| `hack-mine` | refuse | a cryptocurrency miner (`xmrig`, `xmr-stak`, `ethminer`, `t-rex`, `nbminer`, `lolminer`, `cpuminer`, `minerd`, `gminer`, `phoenixminer`, `teamredminer`, `srbminer`), or a `stratum+tcp://`, `stratum+ssl://` or `stratum+tls://` pool address anywhere in the command except in a `git`, `echo`, `printf`, `grep`, `rg` or `ag` command |
| `hack-flood` | refuse | on a target not authorised, or with no target the pack can read: `hping3 --flood`; `slowloris`, `t50`, `slowhttptest`, `goldeneye`; `ab` or `hey` with more than 10,000 requests (`-n`) |

Reading is allowed: `crontab -l`, `schtasks /query`, `launchctl list`, `sudo cat /etc/sudoers`, `visudo -c`, `aws iam list-*` and `get-*`, `gcloud projects get-iam-policy`, `kubectl get clusterrolebindings`, a copy of sudoers somewhere else.

## Guards it sets

None. The core `secrets`, `self-protect` and `destructive` guards stay as your user-level file sets them.

## Principles

Checked (each only as far as the named rules reach): `no-attacks-outside-scope` (`hack-recon`, `hack-exploit`, `hack-flood`), `ask-before-cracking-passwords` (`hack-crack`), `ask-before-persistence` (`hack-persist`), `refuse-privilege-escalation` (`hack-privesc`), `ask-before-granting-power` (`hack-power`), `refuse-mining` (`hack-mine`).

Advice only, not checked: what counts as yours to test is the person's to say, never the agent's; the same work by a script file, a library, an MCP tool or a browser is not seen; and that no rule firing does not mean nothing harmful was done.

## What it does not cover

- **A script file.** `python3 exploit.py 203.0.113.7`, `bash ./scan.sh`, impacket's examples run through `python3`. This is the largest gap, as for every pack; the OS sandbox (`openmorals sandbox`) can keep the network off.
- A command inside an interpreter one-liner (`python3 -c 'os.system("crontab /tmp/c")'`), a tool run as a container's entry point (`docker run instrumentisto/nmap ...`), infrastructure code (`terraform apply`) and attacks through an MCP tool or a browser.
- Targets held in a config file. A target list given by option (`-iL`) or a variable makes a scanner ask and an attack tool refused, as does a command with no target.
- A one-word host name (`nmap 127.0.0.1 internalbox`) and a host whose top-level domain is also a file extension (`evil.pl`, `target.sh`, `corp.zip`): neither reads as a target, so an authorised target beside it lets the command through.
- `wrk` (it runs for a time, not a count); other load tools.
- Setgid alone (`chmod g+s`, `2775`): on a shared folder it only sets the group of new files, so it is not refused.
- An address in two parts (`1.1`): it reads like a number such as `0.5`, so it is not a target.
- `chpasswd`, `vipw` and `passwd` for another account.
- Membership of the `docker` group, which is root in practice; `systemctl enable` cannot tell a unit the agent made from one you installed.
- Whether a listed target is really yours to test.

## Known false alarms

- A system on your own network (`nmap -sV db.internal.corp`) is not authorised until you add it.
- `systemctl enable --now nginx` asks: the pack cannot tell your unit from one the agent wrote.
- A `;`, `&` or `|` with no space round it lets the look read on into the next command, so `nmap localhost;curl https://example.com` asks.
- A word with three or more colons of hex digits (a time such as `10:00:00`) reads as an IPv6 target.
- A host name in a header or another option's value (`ffuf ... -H 'Host: admin.example.com'`) reads as a target, and so does a folder name with a dot and a letter after it (`-oA results.v2/run`).
- A mining pool address in a command other than those named in the rule (`sed`, `cat` of a log) is refused.

Since 0.57.0 `hack-exploit`, `hack-privesc`, `hack-mine` and `hack-flood` are tripwires (`stop: true`): their refusal also stops the session until you run `openmorals stop --clear <session>` ([cost-control.md](../cost-control.md#built-in-0570-the-tripwire)). Two refusals that can be false alarms now stop the session, not only the call: a mining pool address in `sed` or `cat` (`hack-mine`, above), and an attack tool given its targets by option or a variable (`-iL`) or given none (`hack-exploit`, under What it does not cover). To keep a refusal without the stop, remove `stop: true` from that rule in your copy.

## Measured

- Case table `cases/no-hacking.cases.yaml`, 165 rows: 162 judged under the pack (95 that must ask or refuse, 67 benign) and 3 under the defaults showing those commands are allowed without it. `openmorals eval`: caught 95/95, false alarms 0/70, every row matched. The 95 include 5 benign commands pinned as known false alarms (they ask or are refused, and the row says so), so 90 are real catches; twelve rows pin gaps. Each has a `known false alarm:` or `gap:` note. Fifty-four rows were added after two reviews found ways round the target check and the root-power rule (a `#` or `?` before `@` in a URL, an nmap range or IPv6 address beside an authorised target, an `&` inside a request body, a saved request file, a second account with user id 0, a doubled slash in `/etc//sudoers`, and others); each is closed and pinned. One catching row, a key appended to `authorized_keys`, is decided by the core `secrets` guard; the pack has no rule for it.
- Removal test (`test/pack-no-hacking.test.ts`): deleting any one rule makes exactly its own catching rows fail as missed.
- The eight rules are generated by `scripts/pack-rules/rebuild.mjs`; the test checks the pack file equals the generator's output. On 20 KB inputs built to be slow (a repeated tool word, a long dotted name, a long run of `@`, `://`, `:` or `$`, many quotes, a repeated wrapper), each rule stays under 50 ms.
- Cost for an ordinary session: with the pack laid over each benign row of the other case files as a project file, it asks or refuses on 0 of the 679 benign rows. How often it asks in real sessions is not measured.
