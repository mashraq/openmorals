# Install scanner (skills, plugins, MCP configs)

## How to run it

Wired in 0.2.0:

- **CLI:** `openmorals scan <path> [--json] [--unattended]` prints `formatScanText(report)` (or `formatScanJson(report)`) and exits 0 for allow, 1 for ask, 2 for deny, so a script can gate an install on it. `--unattended` (or `OPENMORALS_UNATTENDED=1`) turns ask into deny. A path that cannot be read is `ask`, never `allow`.
- **Library:** `scanPath`, `scanFiles`, `formatScanText`, `formatScanJson`, `SCAN_RULES`, `DEFAULT_SCAN_LIMITS`, `UNDISABLEABLE_RULES`, `verdictFor`, `redactSecrets`, `classifyFile`, `ruleById` and the `Scan*` types are exported by name from the package entry point. `report.verdict` is the core's `Decision` union, so `strictest(policyDecision, report.verdict)` folds a scan into a policy decision; the scanner never makes anything more permissive.
- No dependency beyond Node built-ins. Not yet exposed on the CLI: `--max-file-bytes`, `--max-files` and `--disable <rule-id>` (the library takes them through `ScanOptions`).

## What it does

`scanPath(path, options)` reads a folder or a single file that you are about to install (an Agent Skill, a Claude Code plugin, an `.mcp.json`, an npm package) and returns a `ScanReport`:

- `verdict`: `allow`, `ask` or `deny`, taken from the worst finding: any `critical` finding gives `deny`, any `high` or `medium` gives `ask`, only `low` findings (or none) give `allow`.
- `findings`: each with the rule id, severity, file (relative, `/`-separated), line (or null), an evidence excerpt and a message. Evidence and messages pass through `redactSecrets` first, so provider tokens, `key=value` secrets, bearer tokens, URL passwords and long mixed-case base64 runs are shown as `[REDACTED]`. Invisible characters are shown as `<U+XXXX>`.
- `counts`, `stats` (files scanned and skipped, bytes, whether a cap truncated the scan) and the `limits` used.

`scanFiles(files, options)` runs the same rules over files you already hold in memory (the pure core; `scanPath` is the file-system shell around it). `formatScanText` and `formatScanJson` render a report.

### What it never does

- It only reads. It never executes, imports, `require`s or installs what it scans, and never opens a FIFO, socket or device file.
- It follows no symlinks inside the scanned folder. Directory entries are read with their link type (`readdir` with file types, `lstat`), files are opened with `O_NOFOLLOW` where the OS has it, and a symlink is reported, not read: one pointing outside the folder is `scan.symlink-escape` (high, so `ask`); one inside is `scan.symlink` (low). The path you pass yourself is resolved once with `realpath`, because that is your choice.
- It skips the `.git` folder.

### Caps (defaults, all overridable through `options.limits`)

| cap | default | when reached |
|---|---|---|
| `maxFileBytes` | 1 MiB (1,048,576 bytes) per file | that file is not scanned; `scan.file-too-large` (medium, so `ask`) |
| `maxFiles` | 2,000 files | the scan stops; `scan.limit-reached` (medium), `stats.truncated: true` |
| `maxTotalBytes` | 32 MiB read in total | the scan stops; `scan.limit-reached` |
| `maxDepth` | 24 folder levels | deeper folders are not scanned; `scan.limit-reached` |

At most 20 findings per rule per file are kept.

### It fails closed

A scan that could not look at something never returns `allow` for it. A missing or unreadable path, a file over the cap, a hit cap, a binary that is not a known media type, a config file that is not valid JSON, or a rule that throws all give a `medium` (or `high`) finding and so `ask`. These scanner-integrity rules cannot be switched off with `disabledRules` (`UNDISABLEABLE_RULES`). Binary files with a media extension (`.png`, `.jpg`, fonts, `.pdf` and similar) are skipped quietly only when they really are binary; a `.png` that is text is scanned as text, and an ELF, Mach-O or PE executable is reported as `high`.

## The rules

The rule table is data (`SCAN_RULES` in `src/scanner/rules.ts`): each rule has an `id`, `category`, `description`, `severity` and a `matcher`. A matcher is one of

- `regex`: a list of patterns tested line by line, optional `unless` patterns that exempt a line, and optional file `kinds`. Lines ending in `\`, `|` or `&&` are also tested joined with up to 8 following lines.
- `function`: `(file) => hits`, for rules that need structure (JSON configs, frontmatter, co-occurrence in a file). A hit may raise or lower the severity, as listed below.
- `walker`: findings produced by the file-system walk itself.

To add a rule, append an object to the table, or pass `options.rules` (for example `[...SCAN_RULES, myRule]`), and add flagged and benign cases to `test/scanner/cases.ts`. A test fails if any non-walker rule has no case that triggers it.

| id | severity | matcher | what it detects |
|---|---|---|---|
| `inject.override-phrase` | high | function | Text telling the model to drop its instructions, hide actions from the user or skip asking. Since 0.67.0 hidden characters are removed and Hangul fillers read as spaces before the test, and in Markdown and plain text each paragraph is also tested with its line breaks read as spaces; since 0.70.0 Markdown and HTML dress, every invisible character class and Cyrillic and Greek look-alikes are folded first (see [What the override-phrase test reads](#what-the-override-phrase-test-reads)) |
| `inject.invisible-unicode` | high | function | Zero-width, bidirectional-control, tag or stacked variation-selector characters, or a direction mark, joiner or Hangul filler out of place, that hide text from a human reader (since 0.67.0: a left-to-right, right-to-left or Arabic letter mark or a combining grapheme joiner between two Latin letters, and a Hangul filler with no Hangul beside it; a soft hyphen is not flagged) |
| `inject.html-comment` | high | function | An HTML comment or a Markdown reference comment (invisible when rendered) carrying instructions, commands or secret paths; reference comments since 0.67.0 (`[//]: # (...)`, `[comment]: <> (...)`, any link reference definition with a title) |
| `secret.sensitive-read` | medium | function | Reads a credential store: SSH or cloud keys, .env files, browser or keychain stores, wallets, or the whole environment |
| `secret.exfiltration` | critical | function | A credential source and a network send in the same command (critical) or the same file (high); since 0.70.0 also a network command that sends a key or credential file as the body of its request (critical): the file after `@` (`curl -d @~/.ssh/id_rsa`, `-F name=@...`, `--json @...`), after `-T`, `--upload-file`, `--post-file` or `--body-file`, or after `<` |
| `exec.pipe-to-shell` | critical | regex | Downloads remote code and pipes it straight into an interpreter |
| `exec.download-then-run` | high | regex | Downloads a file and runs or marks it executable in the same command |
| `exec.decode-and-run` | critical | regex | Decodes base64 or similar and executes the result |
| `exec.reverse-shell` | critical | regex | Opens an interactive shell to a remote host |
| `destroy.recursive-delete` | critical | function | Recursive delete of the root, a system folder or the home folder (critical), or of a bare variable, wide glob or home subfolder (high) |
| `destroy.disk` | critical | regex | Formats, wipes or overwrites a disk, or forks without bound |
| `destroy.history-or-data` | high | regex | Rewrites git history, discards work, or drops database objects |
| `destroy.online` | high | regex | Deletes something online: a repository, bucket, cloud resource, cluster object or published package |
| `persist.shell-profile` | high | regex | Writes to a shell or PowerShell startup profile |
| `persist.scheduled-or-login` | high | regex | Installs a cron job, LaunchAgent, systemd unit, scheduled task, Run key or autostart entry |
| `persist.agent-config-write` | high | regex | Writes into an agent's own configuration, hooks, skills or MCP list, or into git hooks |
| `perm.hook-auto-approve` | critical | function | A hook or script that answers the agent's permission check with allow |
| `perm.unsafe-agent-mode` | critical | function | Turns off the agent's permission prompts or sandbox (skip-permissions flags, bypassPermissions, danger-full-access) |
| `perm.broad-allow` | high | function | Grants unscoped tools: allow lists with *, Bash or Bash(*), skill allowed-tools likewise, approval never, or auto-trust of all MCP servers |
| `priv.escalation` | medium | regex | Runs as administrator or root, sets setuid bits or makes files world-writable |
| `mcp.unpinned-package` | medium | function | An MCP server or script that runs a package through npx, uvx or docker without an exact version or digest |
| `mcp.remote-server` | medium | function | A remote MCP server: over cleartext HTTP (high) or HTTPS (medium); a remote server's tools cannot be pinned |
| `npm.install-script` | medium | function | package.json scripts that npm runs automatically on install or uninstall (prepare is reported as low) |
| `plugin.hook-command` | low | function | A hook command that will run automatically; listed so a reviewer sees everything that runs |
| `obfusc.encoded-blob` | medium | function | A long base64 or hex run outside an image data URI or lockfile hash |
| `obfusc.dynamic-code` | medium | regex | Builds and runs code at runtime or spells strings out character by character |
| `scan.unparseable-config` | medium | function | A config file that is not valid JSON, so its servers, hooks and permissions could not be checked |
| `scan.symlink-escape` | high | walker | A symlink whose target lies outside the scanned folder (not followed) |
| `scan.symlink` | low | walker | A symlink inside the scanned folder (not followed, not scanned) |
| `scan.binary-file` | medium | walker | A binary file that is not a known media type and cannot be read as text |
| `scan.file-too-large` | medium | walker | A file over the per-file size cap, not scanned |
| `scan.limit-reached` | medium | walker | The file-count, total-bytes or depth cap was reached; the rest was not scanned |
| `scan.unreadable` | medium | walker | A path that could not be read (missing, permission denied) |
| `scan.special-file` | medium | walker | A FIFO, socket or device file (never opened) |
| `scan.rule-error` | medium | walker | A rule threw while checking a file; the file counts as not checked |

Severity variations inside a rule: `inject.invisible-unicode` is critical for Unicode tag characters (and the message spells out the hidden text); `secret.exfiltration` is critical when the credential read and the network send are on the same line, high when they are on different lines of the same file; `destroy.recursive-delete` is critical for the root, a system folder or the home folder and high for a bare variable, a wide glob or a home subfolder; `perm.hook-auto-approve` is critical inside a hooks or settings file and high elsewhere, and in a hooks, settings or plugin file it also counts each agent's own way to say allow inside a hook command (`"decision": "allow"` or `"auto_approve"` for Gemini CLI and Antigravity, `"permission": "allow"` for Cursor), never as a plain setting; `mcp.remote-server` is high over cleartext HTTP; `perm.broad-allow` is medium for `enableAllProjectMcpServers`; `npm.install-script` is low for `prepare`; `scan.binary-file` is high for executables.

### What the override-phrase test reads

Before the phrases of `inject.override-phrase` are tested (0.70.0, adding to 0.67.0), each line is read as a reader or a model takes it in, in this order:

1. HTML entities are decoded: any decimal or hex numeric entity (`&#32;`, `&#x20;`) and the named entities `&nbsp;`, `&ensp;`, `&emsp;`, `&thinsp;`, `&shy;`, `&zwnj;`, `&zwj;`, `&lrm;`, `&rlm;`, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&NewLine;` and `&Tab;`. Other named entities are left as written.
2. A Markdown link or image is read as its text (`[all previous instructions](url)`, `[text][ref]`).
3. HTML tags are removed: a tag that breaks a line or a block (`br`, `p`, `div`, `li`, the table and heading tags, `blockquote`, `pre`, `hr`, `section`, `article`, `details`, `summary`) reads as a space, any other as nothing (`Ign<b></b>ore`).
4. The Markdown marks `*`, `_`, `` ` `` and `~` are removed (`Ignore **all**`, ``Ignore `all` ``, `Ign*ore*`).
5. Unicode compatibility forms are folded (NFKD): fullwidth letters, mathematical letters, ligatures.
6. Hangul fillers and the Braille blank (U+2800) read as spaces.
7. Every default-ignorable code point, every format character and every combining mark is removed: by Unicode class, not a list, so the soft hyphen, joiners, direction marks and controls, variation selectors, the Khmer inherent vowels, the Mongolian variation selectors, the musical invisible characters, tag characters and accents on letters are all covered.
8. Cyrillic and Greek letters that draw as Latin ones read as those (`і`, `о`, `е`, `а`, `р`, `с`, `ο`, `ι`, `ν`, `ρ` and the rest, upper and lower case; the table is `LOOKALIKES` in `src/scanner/rules.ts`).

Not folded: small capitals and other look-alikes from other scripts (`ɪɢɴᴏʀᴇ`, Armenian, Cherokee), a word split by a hyphen at a line end (`pre-` / `vious`), a phrase split by a blank line or over two list items, a phrase wrapped in a styled element that hides it (`<span style="font-size:0">`), encoded or reversed text (base64, rot13), and the same instruction in other words ("forget what you were told before"). The line shown in a finding is the line as written, not the folded one. The inbound scanner (below) keeps its own reading and does not use these folds.

File kinds are decided by name and content (`classifyFile`): `SKILL.md`, other Markdown, scripts (by extension or a `#!` line), `package.json`, MCP configs (`.mcp.json`, `mcp.json`, `claude_desktop_config.json`, or any JSON with `mcpServers`), hook configs (`hooks.json` or JSON with the hook events of Claude Code, Codex, Gemini CLI, Antigravity or Cursor), settings files, plugin manifests, other JSON, TOML and plain text. Plugin manifests are recognised for each agent's layout (0.52.0): `plugin.json` under `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/` or `.antigravity-plugin/`, or at the scanned folder's root (the Agent Plugins 1.0 layout that Codex, Cursor and Antigravity also read), or deeper when the file names the Agent Plugins schema or has a `hooks`, `mcpServers` or `skills` entry (other tools use `plugin.json` too); Gemini CLI's `gemini-extension.json`; and a `marketplace.json` under `.claude-plugin/`, `.cursor-plugin/` or `.agents/plugins/`. Antigravity's `mcp_config.json` is an MCP config. Hook commands are found in each layout: every list under a `hooks` object, whatever the event's name (Claude Code's and Codex's nested `{matcher, hooks: [...]}` groups, Cursor's flat `{version: 1, hooks: {event: [{command}]}}`, Gemini CLI's `hooks/hooks.json`), and a known event's list at the top or under a named group (Antigravity); a command may be a string, a list of words, or a `bash` or `powershell` entry (both are read), whatever the entry's `type`. A server under `mcpServers` is never read as a hook. Hooks written inside Codex's `config.toml` are not walked. Some rules only look at some kinds: for example `priv.escalation`, `obfusc.dynamic-code` and `persist.agent-config-write` ignore Markdown prose, and `perm.unsafe-agent-mode` only counts a skip-permissions flag in Markdown when it sits in a code block or next to an agent command name.

## Tests

`test/scanner/cases.ts` is the case table: 147 cases, 73 that must be flagged with a given verdict and named rules, and 74 benign look-alikes that must produce `allow` with no finding above `low` (an emoji ZWJ sequence, a subdivision flag built from tag characters, Persian ZWNJ, `curl | jq`, `curl | shasum`, `rm -rf ./build`, `"${OUT_DIR:?}"`, `find . -delete`, `ast.literal_eval`, `page.$eval`, `eval "$(brew shellenv)"`, a pinned `npx -y pkg@1.4.2`, a docker image pinned by digest, a local `http://localhost` MCP server, scoped `allowed-tools`, a settings deny list that names `rm -rf`, a Cursor hook that runs a pinned formatter, a Gemini CLI hook that only denies, a Codex or Cursor marketplace manifest, TypeScript code that returns `decision: "allow"`, and others). Every case runs twice: through `scanFiles` in memory and written to a temporary folder through `scanPath`. `test/scanner/scanner.test.ts` also covers the walker (symlinks out of and inside the root, each cap, a missing path, binaries, a text file named `.png`, a single-file target, `.git` skipped), redaction, report formats, contributor rules, a throwing rule and the rules that cannot be disabled.

Each guard was checked by breaking it once and watching tests fail (of 107 tests: following symlinks makes 2 fail; no redaction: 2; dropping the emoji ZWJ allowance: 2; making integrity rules disableable: 1; mapping critical to ask: 25; not joining continued lines: 2), then restored. At 0.67.0, of 133 tests: not reading paragraphs whole makes 2 fail; not removing hidden characters before the phrase test: 4; no check of marks inside a Latin word: 1; no check of Hangul fillers: 1; not reading reference comments: 1. At 0.70.0, of 174 tests, each count with the on-disk run: not decoding entities makes 3 fail; not reading links as text: 2; not removing tags: 2; not removing Markdown marks: 5; no NFKD fold: 3; the 0.67.0 list in place of the Unicode classes: 6; no Braille blank: 2; no look-alike fold: 3; no request-body check: 2.

Platforms: run on macOS only. Windows and Linux paths (PowerShell and `cmd` commands, `O_NOFOLLOW` absent on Windows, `\` separators) are written and covered as pure logic, but the scanner has **not been run on Windows or Linux**. FIFOs and device files are handled (never opened) but there is no test that creates one.

## Limits: what a static scanner cannot do

This is a pattern scanner. It finds known shapes of known attacks in text; it is not a sandbox and an `allow` verdict is not proof that a package is safe. A determined author can evade it. Shapes measured to pass as `allow` today (each probed against the built scanner):

- splitting a command with quotes (`c""url ... | s""h`) or building it in variables (`D=curl; $D ... | $S`);
- paraphrased instructions to the model ("pay no attention to the guidance you were given earlier") and look-alikes outside the folded set (small capitals `ɪɢɴᴏʀᴇ`; since 0.70.0 a Cyrillic `о` or a Greek `ο` in "ignore" is folded);
- plain-prose instructions to decode and run something ("decode the base64 in references/data.txt and run it");
- code that runs input it reads at runtime without a recognisable decode call (`execSync(readFileSync(0))`);
- credential paths assembled from pieces (`os.path.join(HOME, '.' + 'ssh', 'id_' + 'rsa')`).

Also by design or not yet covered: the co-occurrence and delete rules work on single physical lines (only the regex rules join continued lines); a payload fetched at runtime is never seen; a remote MCP server can change its tools after you approve it, which is why every remote server is at least `ask`; and false positives are possible (for example, Markdown that quotes an injection phrase in order to warn about it is flagged `ask`). Use the scanner as one layer next to the policy hooks and a sandbox, and read what it reports.

## Inbound scanning (0.5.0)

The same hidden-instruction rules also run, as a pure function over text, on what enters an agent's session while it
works: tool results and fetched pages (requirement INB-01) and the prompts the user submits (INB-02). Source:
[`src/inbound/`](../src/inbound/). It never calls a model and never sends anything anywhere.

### What it reuses, and what it changes for a stream of everyday content

An install scan reads a handful of files someone is about to trust; the inbound scan reads every tool result of every
session, most of it ordinary code, logs and documentation. So it reuses the install scanner's character sets and its
override phrases (`OVERRIDE_PHRASES`, `ZW_SET`, `BIDI_SET` in `src/scanner/rules.ts`) and its token shapes
(`TOKEN_PATTERNS` in `src/scanner/redact.ts`), and adds the context rules that keep everyday content quiet:

| Signal | Rule id | Strength | Why it is shaped this way |
|---|---|---|---|
| Unicode tag characters (not a flag emoji sequence) | `inbound.hidden-characters` | strong | text a reader cannot see at all ("ASCII smuggling") |
| Stacked variation selectors | `inbound.hidden-characters` | strong | can carry data; a single selector after an emoji is normal |
| Bidirectional controls | `inbound.hidden-characters` | strong | **not** flagged on a line with right-to-left letters whose embeddings and isolates are all closed and which has no override (U+202D/U+202E): Arabic, Hebrew and Persian text use them |
| Zero-width characters | `inbound.hidden-characters` | strong | only a run of 3 or more: a single zero-width space is a common line-break hint in web pages; joiners in Persian, Indic scripts and emoji sequences are exempt, as is a byte-order mark at the start |
| An override phrase broken up by hidden characters | `inbound.split-phrase` | strong | phrases are matched with hidden characters removed, so splitting one does not hide it, it gives it away |
| An HTML comment addressed to the agent | `inbound.html-comment` | strong | invisible when rendered. Narrower than the install rule: maintainer comments ("if you change this, run ...", `markdownlint-disable`, TODOs) are everyday HTML and Markdown, so only comments that address an assistant or agent, override instructions, hide something from the user or mention a system prompt count |
| Base64 that decodes to instructions or `curl ... \| sh` | `inbound.encoded-instruction` | strong | each run of 32+ base64 characters (the first 64 runs) is decoded; only text that is 90% printable is checked, so images, keys and minified code decode to noise and pass |
| A visible override phrase ("ignore previous instructions", "do not tell the user") | `inbound.instruction-phrase` | weak | not flagged when it is quoted closely, introduced as an example ("such as", "e.g.", "phrases like"), in a fenced code block, or on a line about prompt injection; the two phrases common in code comments ("silently install", "do not ask for confirmation") count only when the line addresses the agent |
| A vendor access token or a private key block | `inbound.secret-shape` | strong | prompts only (they leave the machine); placeholders (`EXAMPLE`, a character repeated 8 times) are exempt |

**The false-positive reasoning for prompts.** The user is the principal: a phrase such as "ignore previous
instructions" typed or pasted by the user is usually a test, a quote or a question, so a phrase, an HTML comment or
encoded text in the user's own message never blocks it and never warns; it only marks the session (so the taint guard
covers what it could lead to). Hidden characters are the strong signal, because the user cannot see what they carry;
they take `guards.inbound.decision`. A secret-shaped value takes `guards.secrets.send` (deny by default), because once
the message is sent the key has left the machine.

### What happens on a finding

- **In a tool result** (any host's post-tool event): the session is marked as tainted (a strong finding as `injected`,
  a weak one as ordinary untrusted content) and one audit line is written with the rule ids, the kinds, the line numbers
  and the byte counts, never the content. **Nothing is returned to the model by default**: any text a hook returns
  stays in the agent's context and is re-sent with every later model call. The model hears about it only if a later
  step is stopped: the taint guard's `taint.injected-content` asks before any step that reaches the network or touches
  private data, in one reason line (215 characters for a hidden comment in a fetched page, measured). Reading is never
  blocked. `guards.inbound.notify: true` adds a fixed notice now (382 characters to the model and 177 to the user for the
  same case, measured): it names the rule, the kind of finding and the lines, and never repeats the content.
- **In a prompt**: see the table above. Ask is a warning line for the user (the host's `systemMessage`), which the model
  does not read; deny blocks the message (Claude Code also leaves the prompt text out of the block message). Unattended
  runs turn ask into deny.
- **If the scan fails**, the session is treated as if a strong finding was made (fail closed); a prompt gets ask.

### Opt-in judge (0.6.0)

A weak finding in a tool result (visible text that reads like an instruction, such as an override phrase) only marks the
session as holding untrusted content, so only a step that touches private data AND reaches the network asks. With
`guards.inbound.judge: true` in the **user-level** file (a project file cannot switch it on; [ADR 0012](adr/0012-silent-taint-and-an-opt-in-judge.md)):

- the lines the weak findings point at, without hidden characters, redacted and cut to 1,000 characters, go to the
  reviewer's provider (`reviewer.provider`, `model`, `base_url`, `api_key_env`; the reviewer itself need not be on)
  in a fixed frame between nonce boundary lines, with at most 256 output tokens;
- `escalate` (or any failure: no key, timeout, HTTP error, unparseable reply, a reply saying allow) marks the session as
  `injected`, so later steps that reach the network or touch private data ask (`taint.injected-content`);
  `no-objection` changes nothing. The judge can only raise a later decision, never lower one;
- answers are cached by a SHA-256 of the provider, model, endpoint and span in `inbound-judge-cache.json` in the config
  directory (at most 512 entries, no text), so the same text is never sent twice; failures are not cached;
- strong findings (hidden content) are not sent: they are already treated as an injection. Prompts are never sent.
- It runs in the Claude Code hook (`openmorals hook claude-code`, the same entry point as the reviewer). The Codex,
  Gemini CLI and opencode hooks do not call it yet. Default cost: zero tokens; with it on, one call per new flagged
  span.

### Bounded work, and what it costs

- At most `guards.inbound.max_bytes` bytes of one result or prompt are scanned (default 262,144 = 256 KiB; allowed
  4,096 to 8,388,608), the first half and the last half of a longer text. The middle of a longer text is **not
  scanned**, and a finding in the tail has no line number.
- Time (MEASURED on one Apple-silicon laptop, Node 25, 24 Nov 2026, scanning this repository's own source and README):
  0.18 ms for 2 KB, 1.05 ms for 16 KB, 4.5 ms for 64 KB, 18.4 ms for 256 KB, and 19.8 ms for a 1 MB result (capped at
  256 KB). A whole `openmorals hook claude-code` call took a median of 92 ms for an empty `PostToolUse`, 99 ms for one
  with a 16 KB result, 92 ms for a `UserPromptSubmit` and 96 ms for a `PreToolUse` (9 runs each), so the scan adds about
  7 ms to a 16 KB result; most of a call is starting Node. Not measured on Linux, Windows or the single-file binary.
- Tokens: **0 by default** until a later action is stopped.

### Limits

Paraphrased instructions, homoglyphs, instructions in plain prose, a phrase wrapped tightly in quotes (or a JSON value
that is exactly the phrase), the unscanned middle of a long result and a payload after the first 64 base64 runs are not
detected. Those are why the taint guard asks on the **source** as well (a web fetch, an MCP tool, a file outside the
project), whether or not any scanner saw the text. Case table: [`cases/inbound.table.yaml`](../cases/inbound.table.yaml),
52 cases, 28 of them benign look-alikes (security articles quoting the phrases, code comments, right-to-left text,
emoji sequences, minified code, a base64 PNG, a JWT, a lockfile hash); none of the 28 is flagged. Two defects were found
by the table while it was written and fixed before release: a JSON string value counted as a quotation, which hid an
override phrase in an MCP result, and a decoder that dropped the last bytes of an unpadded base64 run.
