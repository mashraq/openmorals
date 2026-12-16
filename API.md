# openmorals public API (v0.45.0)

The package entry point is `openmorals` (ESM, `dist/src/index.js`, types in `dist/src/index.d.ts`).
Everything below is exported from it. Run `npm run build` to produce `dist/`.

## Stability (0.42.0)

Before 1.0, three tiers say what you can build on. Every export of the entry point is in exactly one of them, and `test/api-tiers.test.ts` reads the export list from the built entry point and fails when an export has no tier, when a listed name is not exported, or when the Stable list changes. No export was removed to make the list. Why the Stable tier is this small: [ADR 0020](docs/adr/0020-what-is-stable-before-1-0.md).

- **Stable.** Not removed, renamed or changed in a way that breaks a caller within 0.x. A change of that kind waits for 1.0 and is named in the changelog. Adding an optional field or argument is not a break.
- **Preview.** New entry points that may change in a 0.x minor release, each change with a changelog line.
- **Internal.** Exported so the tests, the hooks and the command line can share code. May change in any release, with no notice beyond this file's change list. If you build on an Internal name, say so in an issue, and it can be considered for the Stable list.

**Stable exports:**
<!-- tier:stable -->
`decide`, `resolveBylaws`, and the types `Action`, `Bylaws`, `BylawsLoad`, `Decision`, `SessionState` and `Verdict`.
<!-- /tier:stable -->
What the Stable promise covers, type by type. A type that a Stable type names is Stable only in the part stated here, even where its name is listed as Internal below: the name may change, the shape reached through the Stable type does not.

- `decide(action, bylaws, state)`, called with three arguments. The optional fourth and fifth arguments (`guards`, `where`) take Internal types, so passing them is Internal use.
- `resolveBylaws(cwd, env?)`.
- `Decision`: the values `'allow'`, `'ask'` and `'deny'`.
- `Verdict`: the fields `decision`, `rule` and `reason`. The `rule` and `reason` texts are not promised: rule names can change and reasons are written for people.
- `SessionState`: the fields `toolCalls`, `tokens`, `prevTokens`, and the optional `cost` and `prevCost`.
- `Action`: the five kinds and their required fields: `exec` (`command`, `shell`, `tool`), `read` (`path`, `tool`), `write` (`path`, `tool`), `fetch` (`url`, `tool`), `other` (`tool`). `shell` is one of `'posix'`, `'powershell'` and `'cmd'`. The optional text fields (`content` and `change` on `write`; `args`, `message`, `raw` and `leaves` on `other`) are Internal, with the types they name (`ActionText`, `WriteChange`, `ArgLeaf`): the host adapters fill them in, and an action without them is judged on its required fields.
- `BylawsLoad`: both shapes, `{ ok: true, bylaws, source, floorSource?, ignored? }` and `{ ok: false, error, source, floor?, keptRest? }`. Each entry of `ignored` has the string fields `field`, `candidate` and `baseline`; their texts are not promised.
- `Bylaws`: Stable only as a value, the `bylaws` or `floor` of a load from `resolveBylaws`, passed to `decide` as it is. Its fields, and every type they name, are Internal: the policy grows a field in most releases. To set it, write `openmorals.yaml` (schema version 1 is Stable, below).

`test/api-shapes.test.ts` reads these shapes from the built type files and fails when a promised field is removed, renamed, retyped or made optional, when a promised value is removed, or when `Action` or `SessionState` gains a required field. Adding an optional field passes. `decide` and a library call are advice to the program that makes them; see [What a library check is not](#what-a-library-check-is-not).

**Stable, and not exports:** the command names of `openmorals help` and the exit codes each command's page states, except `openmorals guard`, `openmorals run`, `openmorals packs add` and `openmorals loads`, which are Preview ([guard](#openmorals-guard---json-and-python-guard-preview-0431), [run](#openmorals-run-preview-0440), [packs add](#openmorals-packs-add-preview-0450), [loads](#openmorals-loads-and-loadsreport-preview-0660)); the answer the hook gives each host for allow, ask and deny ([docs/adapters.md](docs/adapters.md)); the `openmorals.yaml` schema, version 1 ([below](#openmoralsyaml-schema-version-1)), where a new optional key is not a break.

**Preview exports:**
<!-- tier:preview -->
`guardCall` (0.43.0), and its types `GuardCallRequest`, `GuardCallOptions` and `GuardCallAction`. See [guardCall](#guardcall-preview-0430); the shapes are written there and held by `test/api-shapes.test.ts`.
`AGENT_FOLDERS`, `loadsReport`, `formatLoadsText` and `loadsCommand` (0.66.0), `LOADS_USAGE` (0.69.0), `loadsMachineReport` (unreleased), and the types `AgentFolders`, `LoadsReport` and `LoadsMachineReport` (unreleased). See [openmorals loads](#openmorals-loads-and-loadsreport-preview-0660).
`planPackAdd` (0.68.0) and its type `PackAddPlan`. See [planPackAdd](#planpackadd-preview-0680).
`claudeKeyOf`, `claudeProjectKey`, `claudeMemoryKey` and `CLAUDE_KEY_RULE` (0.70.1), and the types `ClaudeProjectKey`, `ClaudeMemoryKey` and `GitEntry`. See [This project's Claude Code key](#this-projects-claude-code-key-preview-0701).
`runDoctor` (0.70.1), and the types `DoctorReport` and `DoctorCheck`. See [runDoctor](#rundoctor-preview-0701).
<!-- /tier:preview -->

**Internal exports** (every other name, listed so that a new export has to be placed):
<!-- tier:internal -->
- Namespaces (19), with everything inside them: `auditSample`, `codexAdapter`, `defer`, `diffClass`, `evals`, `geminiCliAdapter`, `guidance`, `inbound`, `loop`, `office`, `openclawAdapter`, `opencodeAdapter`, `order`, `outbound`, `packs`, `review`, `taint`, `tests`, `undo`.
- Values (291): `actionTexts`, `adapterVerdicts`, `addCost`, `addTokens`, `AGENT_FOLLOW_UP`, `AGENT_NAMES`, `agentFindings`, `agentLimits`, `ALL_HOOK_EVENTS`, `appendAudit`, `appendAuditForSession`, `appendAuditText`, `applyReview`, `AUDIT_GENESIS`, `auditLineHash`, `auditLogPath`, `auditMeta`, `baseUrlProblem`, `bindingArgs`, `budgetCommand`, `buildReviewPrompt`, `BUILTIN_GUARDS`, `BYLAWS_FILENAMES`, `bylawsDigest`, `chainAudit`, `CHECK_PATTERNS`, `classifyFile`, `clearRunStop`, `clearStop`, `cloneBylaws`, `combineVerdict`, `compileContentPattern`, `compileRuleRegex`, `configDir`, `costOf`, `countAgentCall`, `countHeadings`, `countLines`, `countToolCall`, `createAnthropicProvider`, `createFakeProvider`, `createGeminiProvider`, `createOpenAIChatProvider`, `DATA_CLASSES`, `decideCall`, `decisionRank`, `DECISIONS`, `DEFAULT_BYLAWS`, `DEFAULT_BYLAWS_YAML`, `DEFAULT_DOCUMENT_EXCLUDE`, `DEFAULT_DOCUMENT_EXTENSIONS`, `DEFAULT_FANOUT`, `DEFAULT_HOOK_COMMAND`, `DEFAULT_LEARN_TOKENS`, `DEFAULT_MIN_REMOVED_BYTES`, `DEFAULT_REVIEW_MODEL`, `DEFAULT_SCAN_LIMITS`, `DEFAULT_SHRINK_PERCENT`, `defaultDeleteBylaws`, `defaultDocumentBylaws`, `defaultLearnBylaws`, `defaultSpawns`, `DELETE_STEERS`, `deleteGuard`, `DELETERS`, `describeAction`, `detectCount`, `DETECTOR_NAMES`, `DETECTORS`, `detectorTexts`, `detectSandboxTool`, `DOCUMENT_TEXT_MAX_BYTES`, `documentGuard`, `documentOwns`, `DRY_RUN_REPLY`, `effectiveBylaws`, `EMPTY_AGENTS`, `EMPTY_MEMORY`, `EMPTY_STATE`, `expandProtectedPaths`, `FAIL_CLOSED_EVENTS`, `fictionalPhone`, `findBylaws`, `findCallEntry`, `findProtectedPaths`, `formatOversight`, `formatPlanText`, `formatRunSummary`, `formatScanJson`, `formatScanText`, `formatVerify`, `globToSeatbeltRegex`, `hashFile`, `hasOpenMoralsHook`, `HELD_KEEP`, `HISTORY_KEEP`, `hitNote`, `HOST_TOOLS`, `hostPlanInputs`, `IBAN_LENGTHS`, `ibanValid`, `INBOUND_MAX_BYTES_DEFAULT`, `INBOUND_MAX_BYTES_MAX`, `INBOUND_MAX_BYTES_MIN`, `initProject`, `installAgentHook`, `INSTRUCTION_FILES`, `isAgentName`, `isCheckCommand`, `isDecision`, `isDetectorName`, `isGitCommit`, `isMcpTool`, `isSafeAllowTarget`, `isUnattended`, `isUnknownEvent`, `isUnknownTool`, `KEEP_COMMAND`, `keyEnvNameProblem`, `LABEL_WINDOW`, `learnGuard`, `learnKind`, `learnTaintFinding`, `learnTarget`, `lineUsage`, `listRuns`, `loadBylaws`, `loadSession`, `loadSessionState`, `looseningNote`, `luhnValid`, `MAIN_AGENT`, `makeAuditRecord`, `makeWhere`, `matchesAllowTarget`, `MAX_CALL_CONTENT_STEPS`, `MAX_CONTENT_PATTERN_CHARS`, `MAX_CONTENT_PROGRAM`, `MAX_CONTENT_REPEAT`, `MAX_CONTENT_STEPS`, `MAX_DETECTOR_HITS`, `MERGE_CLASSES`, `mergeClaudeSettings`, `mergeSession`, `NETWORK_COMMANDS`, `newRuleMeter`, `nhsValid`, `normalizeAllowTarget`, `noteWrote`, `opencodeCommand`, `outboundView`, `overFloor`, `OVERSIGHT_LIMITS`, `parseAuditLine`, `parseAuditText`, `parseBylaws`, `parseChain`, `parseCommand`, `parseHookInput`, `parseMemory`, `parseOversightTime`, `parseReviewReply`, `parseTaint`, `pathExists`, `planForProject`, `planSandbox`, `positional`, `POST_EVENTS`, `probeFile`, `reachesNetwork`, `readAudit`, `readRunCounts`, `readRunFile`, `readSessionHeads`, `readStop`, `readTranscripts`, `rebuildActions`, `recordAction`, `recordOutcome`, `recordUsage`, `redact`, `redactSecrets`, `REPLACE_HASH_MAX_BYTES`, `REPLACE_STEERS`, `replaceGuard`, `replacementsOf`, `replaceRank`, `REPLAY_NOT_SEEN`, `REPLAY_USAGE`, `replayCommand`, `replayReport`, `replaySkip`, `reservedDomain`, `resolveLinks`, `REVIEW_VERDICTS`, `reviewAction`, `REVIEWER_DEFAULT_KEY_ENV`, `REVIEWER_TIMEOUT_MAX_MS`, `REVIEWER_TIMEOUT_MIN_MS`, `reviewerProvider`, `reviewVerdict`, `ruleById`, `ruleCheck`, `ruleMatches`, `ruleOutcome`, `RUN_ID`, `RUN_RULE`, `RUN_UNITS`, `runClaudeCodeHook`, `runClaudeCodeHookReviewed`, `runControl`, `runDir`, `runSandboxed`, `runStatus`, `safeSessionId`, `SANDBOX_REFUSED_EXIT`, `sandboxCommand`, `saveSession`, `saveSessionState`, `SCAN_RULES`, `scanFiles`, `scanPath`, `searchNote`, `sensitiveLabel`, `SESSION_LOCK_STALE_MS`, `SESSION_LOCK_WAIT_MS`, `sessionFindings`, `sessionRows`, `sessionsCommand`, `sessionStatePath`, `settleBudget`, `shellSearchFolders`, `sizesAfter`, `SPAWN_TOOLS`, `ssnValid`, `startRun`, `steerRank`, `STOP_CLEAR_RULE`, `STOP_SESSION`, `STOP_SET_RULE`, `stopCommand`, `stopPath`, `STOPPED_RULE`, `stopRecord`, `stopRun`, `stopSessions`, `stopVerdict`, `strictest`, `stringifyBylaws`, `summarizeOversight`, `summarizeOversightText`, `summarizeRun`, `summarizeRunText`, `tailFile`, `taintContext`, `takeHeldTaint`, `TEST_CARD_NUMBERS`, `TEST_LOCK_PROTECTED_GLOBS`, `toAction`, `toActions`, `toClaudeInboundOutput`, `toHookOutput`, `tokenControl`, `TOUCHED_NOT_SEEN`, `TOUCHED_USAGE`, `touchedCommand`, `touchedReport`, `transcriptFiles`, `transcriptTotals`, `TRASH_COMMAND`, `trashRoot`, `unattendedVerdict`, `underGit`, `UNDISABLEABLE_RULES`, `UNDO_LOG_MAX_BYTES`, `UNKNOWN_TOOL_RULE`, `unknownToolVerdict`, `unreadableFindings`, `usageCounts`, `validateBylaws`, `validateSandboxSection`, `verdictFor`, `verifyAudit`, `verifyAuditText`, `VERSION`, `volumeOf`, `withDeferLines`, `withSessionLock`, `withStop`, `withUserNotice`, `WROTE_KEEP`.
- Types (165): `ActionText`, `AgentInstallOptions`, `AgentInstallResult`, `AgentName`, `AgentsMemory`, `ArgLeaf`, `AuditFields`, `AuditMeta`, `AuditReadResult`, `AuditRecord`, `AuditRecordV1`, `AuditRecordV2`, `AuditSampleData`, `AuditStatus`, `ChainedAudit`, `ChainHead`, `ClaudeCodeHookInput`, `ContentPattern`, `ContentPatternResult`, `DataClass`, `DataClassBylaws`, `DeleteBylaws`, `DeleteRule`, `DeleteSteer`, `DetectorHit`, `DetectorInfo`, `DetectorName`, `DocumentBylaws`, `DocumentRule`, `FakeBehaviour`, `FakeProvider`, `FileKind`, `FileProbe`, `Finding`, `Guard`, `GuardContext`, `HashProbe`, `HookEvent`, `HookOptions`, `HookRun`, `HostTools`, `InboundBylaws`, `InboundHookEvent`, `InitOptions`, `InitResult`, `LearnBylaws`, `LearnKind`, `Limit`, `LoadedSession`, `Loosening`, `McpAddBylaws`, `MergeBylaws`, `MergeClass`, `ModelPrice`, `OutboundBylaws`, `OversightNote`, `OversightNoteKind`, `OversightRule`, `OversightSummary`, `OversightWindow`, `ParsedCommand`, `PlanOptions`, `ProviderRequest`, `ProviderResult`, `ReadsBylaws`, `Redirect`, `ReplaceBylaws`, `ReplaceEdit`, `Replacement`, `ReplaceRule`, `ReplaceSteer`, `ReplayChange`, `ReplayFilter`, `ReplayGroup`, `ReplayPolicies`, `ReplayReport`, `ReplayResult`, `ReplaySkip`, `Review`, `ReviewedHookOptions`, `ReviewerBylaws`, `ReviewerCompat`, `ReviewerProviderName`, `ReviewOptions`, `ReviewOutcome`, `ReviewProvider`, `ReviewRequest`, `ReviewSource`, `ReviewVerdict`, `ReviewVerdictOptions`, `ReviewVerdictResult`, `Rule`, `RuleCheck`, `RuleDecision`, `RuleHit`, `RuleMatch`, `RuleMatcher`, `RuleMeter`, `RuleOutcome`, `RunControlInput`, `RunControlResult`, `RunCounts`, `RunDeps`, `RunFile`, `RunItem`, `RunLimits`, `RunNode`, `RunResult`, `RunStatus`, `RunSummary`, `RunTotals`, `RunUnit`, `SandboxBylaws`, `SandboxCommandDeps`, `SandboxCommandResult`, `SandboxPlan`, `SandboxPlatform`, `SandboxPolicy`, `SandboxSection`, `ScanFile`, `ScanFinding`, `ScanLimits`, `ScanOptions`, `ScanReport`, `ScanRule`, `ScanStats`, `ScanVerdict`, `SessionMemory`, `SessionRow`, `Severity`, `SeverityCounts`, `ShellKind`, `SimpleCommand`, `SrtSettings`, `StepMeter`, `StopFile`, `StopTarget`, `StoredHistoryEntry`, `StoredSession`, `SummarizeRunOptions`, `TailProbe`, `TokenControlInput`, `TokenControlResult`, `ToolListHost`, `TouchedFilter`, `TouchedGroup`, `TouchedHow`, `TouchedItem`, `TouchedReport`, `TouchedResult`, `TranscriptFile`, `TranscriptMemory`, `UnknownToolCheck`, `UsageCounts`, `UsageEvent`, `UsageResult`, `VerifyFileOptions`, `VerifyFinding`, `VerifyNoteKind`, `VerifyOptions`, `VerifyProblemKind`, `VerifyResult`, `Where`, `WriteChange`, `WroteWhole`.
<!-- /tier:internal -->

Not covered: the package is ES modules only; `require()` from CommonJS is not supported. The tiers cover the entry point `openmorals`; a file imported by its path inside `dist/` is Internal.

## guardCall (Preview, 0.43.0)

For programs that are not one of the five hosts: one call that applies your user file, the built-in guards and the session's history.

This is advice to your program. Your program decides whether to call it and whether to obey. If no person can answer an ask, pass `unattended` so an ask becomes a deny. Never treat ask as allow.

Where a program can call it, in a loop you wrote yourself and in two agent frameworks, with what each example has and has not been checked against: [docs/embedding.md](docs/embedding.md) (0.44.1).

```ts
import { guardCall } from 'openmorals';

const v = guardCall({ session: 'run-42', cwd: process.cwd(), tool: 'Bash', input: { command: 'rm -rf build' } });
if (v.decision !== 'allow') {
  // ask: show v.reason to a person and run the call only if they say yes; deny: do not run it.
}
```

`guardCall(request, options?)` returns a `Verdict` (`decision`, `rule`, `reason`), a new plain object each time. It runs the shared check that the Codex, Gemini CLI, opencode and OpenClaw hooks use, for one call, without their own lists of host tool names (it has its own unknown-tool check, below):

- your user file, then the project file over it (a project file can only tighten), then the built-in guards;
- the session's memory: what it has fetched and read (taint), repeated commands and failures (loop), the tool-call budget;
- the person's stop: after `openmorals stop` (every session), `openmorals stop <id>` or `openmorals stop --run <id>` (with that id in `OPENMORALS_RUN`), every call of that session denies with rule `budget.stopped`, as in the Claude Code hook;
- one line of the chained audit log, under the session id. If the session state cannot be saved or the audit line cannot be written, an allow becomes an ask.

**Request** (`GuardCallRequest`):

| Field | Type | Meaning |
|---|---|---|
| `session` | `string`, required, 1 to 128 of `A-Z`, `a-z`, `0-9`, `-` and `_` | The run this call belongs to. Calls with the same id share memory, budget and audit chain. Use a short id made only of letters, digits, `-` and `_`. The session store cleans ids (any other character becomes `_`, and an id is cut at 128 characters), so two different ids could meet in one memory; an id the cleaning would change therefore asks, rule `embed.bad-request`, instead. |
| `cwd` | `string`, optional, an absolute path | The project folder; its `openmorals.yaml` is read over your user file. Default: the process's working folder. |
| `tool` | `string`, required | The tool's name. `Bash`, `PowerShell`, `Monitor`, `Read`, `NotebookRead`, `Write`, `Edit`, `MultiEdit`, `NotebookEdit`, `Grep`, `Glob`, `LS` and `WebFetch` are read the way the Claude Code hook reads them, written exactly so (`bash` or `Bash ` is another name). Any other name is a tool openmorals does not know: see [A tool openmorals does not know](#a-tool-openmorals-does-not-know). |
| `input` | object, optional | The tool's arguments, as the tool gets them. |
| `actions` | list, optional, at most 32 | What the call does, in your words, judged in addition to what `tool` and `input` show, never instead. Declare it for your own tools, as an empty list when the input shows everything the call does. Each is one of `{ kind: 'exec', command, shell? }` (`shell` is `'posix'`, `'powershell'` or `'cmd'`; default `'posix'`, `'powershell'` on Windows), `{ kind: 'read', path }`, `{ kind: 'write', path, content? }`, `{ kind: 'fetch', url }`. |

**Options** (`GuardCallOptions`): `unattended` (`boolean`: every ask becomes deny; `OPENMORALS_UNATTENDED` in the environment does the same), `env` (an object of strings, default `process.env`), `now` (a `Date`, for the audit line). `env` replaces the process environment for the call: the config folder, the session store, the audit log and `OPENMORALS_RUN` are read from it alone, so a setting of the process is not seen unless you pass it. One exception, which can only tighten: `OPENMORALS_UNATTENDED` of the process still counts, so an unattended process stays unattended.

### A tool openmorals does not know

For a tool name not in the list above:

- With no `actions` key, the call gets your user file's unknown-tools setting (`guards.unknown-tools`), as the Claude Code hook does for a name it does not know: ask by default, deny when your file says `decision: deny`, nothing with `decision: allow` or with the name in `guards.unknown-tools.allow`. The rule is `embed.unknown-tool`, and the reason tells the program to declare `actions` for its own tools. Nothing is remembered here: the Claude Code hook stops asking about a name once a call of it ran, `guardCall` asks every call.
- With `actions` (an empty list too), the program has said what the call does: the declared actions are judged together with everything the input shows, and the unknown-tools setting is not applied.
- Either way, the input is read: a string, or a list of strings, under `command` or `cmd` (the keys the Codex, Gemini CLI, opencode and OpenClaw adapters read a command from) is judged as a shell command; string values under path-like keys (`path`, `file`, `file_path`, ...) as reads, or writes when the name has a write word; URLs as fetches; the text for secrets and rules; a name with a delete word asks. A command under any other key, such as `script` or `args`, is not read as a command: declare it as an `exec` action.

This covers MCP-style names (`mcp__server__tool`) and Claude Code tool names that `guardCall` does not read, such as `Agent` or `TodoWrite`, too, though the Claude Code hook knows them.

There is no field for guards, rules or a policy, on purpose. A request that carries `guards`, `bylaws` or any key not listed above asks, rule `embed.bad-request`, so that nobody believes it took effect. So does a missing or empty `session`, a value of the wrong type, a relative `cwd`, and an input that is not plain data: a getter (it is not called), a cycle, a function, a class instance, more than 64 levels deep, more than 200,000 values or more than 16 Mi characters of text. The request is copied once before it is judged. `guardCall` never throws: an internal failure asks too (rule `embed.error`). It calls no model and opens no connection. A deny or ask under `unattended` keeps its rule; the reason says it was turned.

Rules of its own: `embed.bad-request`, `embed.error`, `embed.unknown-tool` (above), and `embed.delete-name` (a tool with no mapping whose name says it deletes; a tool named `mcp__...` keeps `adapter.mcp-delete`, as on Claude Code). Every other rule is a guard's, as in `openmorals eval`.

`test/embed-differential.test.ts` sends every shipped guard row, and every shipped session row whose steps are all tool calls of the main agent, through the Claude Code hook and through `guardCall`, and requires the same decision and rule (`adapter.unknown-tool` and `embed.unknown-tool` count as one). The rows left out are named there with the reason. The rows that differ are pinned one by one with both answers, and in each `guardCall` is the stricter: it asks about a tool name the hook knows as a Claude Code or MCP tool.

Sessions: `guardCall` uses the same session store as the hooks, in the config folder. A program that reuses a host's session id shares that session's history, taint and budget.

Not covered:

- Deferred asks, the reviewer, the token budget and the run budget: Claude Code hook only.
- Tool results are not scanned: `guardCall` judges the call before it runs, and nothing reads what the tool returns.
- A tool openmorals does not know, called with `actions`, is judged by those actions and by what its input shows. A command under a key other than `command` or `cmd` is not read.
- What an ask does to the session: on the Claude Code hook, an asked call's private-data mark waits for the tool's post-tool event, so a call the person declines leaves no mark. `guardCall` has no post-tool event: it marks the session at once, so a declined ask still marks the session, and every call, denied too, counts for the loop check and the budget. This is stricter, never looser. The shipped session rows with post-tool or other host events are left out of the comparison for this reason.
- The program can point the config folder elsewhere through the environment (`OPENMORALS_HOME`, or `env`), as any program running in the same process can. The check is advice inside your program, not a wall around it.
- Claude Code's own list of built-in tools does not apply. `guardCall` has its own, shorter one (the names it reads), so it asks about more names, not fewer.
- Sub-agents: there is no agent id, so the per-agent, spawn and fan-out counts do not apply.

## openmorals guard --json and Python guard() (Preview, 0.43.1)

The same check as [guardCall](#guardcall-preview-0430), for a program that is not written in TypeScript. This is advice to your program. Your program decides whether to call it and whether to obey. If no person can answer an ask, pass `--unattended` (Python: `unattended=True`) so an ask becomes a deny. Never treat ask as allow.

```sh
echo '{"session":"run-42","tool":"Bash","input":{"command":"rm -rf build"}}' | openmorals guard --json
# {"decision":"ask","rule":"destructive.recursive-delete","reason":"recursive, forced delete of 'build'; ..."}   exit code 1
```

`openmorals guard --json [--unattended]` reads one request on standard input, in `guardCall`'s request shape (`session`, `cwd`, `tool`, `input`, `actions`; the table above), calls `guardCall` with it, prints one line of JSON with `decision`, `rule` and `reason`, and exits: 0 allow, 1 ask, 2 deny, as `openmorals check` does. `--unattended`, or `OPENMORALS_UNATTENDED=1`, turns every ask into a deny. The options of `guardCall` are not read from the request: a request with an `unattended` key asks, like any unknown key. It adds no rule of its own: what `guardCall` answers is the answer.

- Exit codes: 0 allow, 1 ask, 2 deny, 64 usage error, 70 internal error (a message on standard error, nothing on standard output). Read the printed line as well as the code: exit 0 with no verdict line is not an allow. `--help` and `-h` print the usage and exit 0, as they do for every command, and judge nothing. Treat any other code, or a line you cannot read, as ask, or as deny when unattended.
- It reads standard input only, at most 16 MiB (16,777,216 bytes). There is no file argument, no listener and no long-lived mode: one request, one answer, then it exits. It opens no connection and calls no model.
- Input it cannot read as one request asks, exit 1 (deny, exit 2, when unattended), rule `embed.bad-request`, and it never exits 0: stdin that cannot be read (also a non-blocking stdin that has nothing yet), more than 16 MiB, bytes that are not UTF-8 (a leading byte order mark is dropped), empty or blank input, text that is not JSON, two JSON documents, and a JSON value that is not an object. It prints no stack trace. A non-blocking pipe that the program writes a moment after the command starts asks on every call: give the request on a blocking pipe, or write it before the command reads.
- If a key appears twice in the request, the last one counts, as with `JSON.parse`. Build the request from the values your program will act on, not from text it has not read itself.
- Without `--json` it is a usage error: exit 64, nothing is read and nothing is printed on standard output. A file argument or an unknown option is a usage error too.
- It is not a hook. A host sends its own hook input, which this command refuses as a bad request, and each host reads a hook's exit code and output in its own way: Gemini CLI, for one, lets the call go ahead on an exit code other than 0 or 2 ([docs/adapters.md](docs/adapters.md)). So `openmorals init --hook-command` refuses a command that runs `openmorals guard` (exit 64, nothing written), and `openmorals doctor` does not count one as an OpenMorals hook.
- Two runs with the same `session` share the session's memory, as two `guardCall` calls do: the fourth identical command asks (`loop.repeat`), and a leak after a web fetch asks (`taint.rule-of-two`).

Python, through the same verified binary as `check()` (an example of where to call it in a framework's tool callback: [docs/embedding.md](docs/embedding.md)):

```python
import openmorals

d = openmorals.guard("Bash", {"command": "rm -rf build"}, session="run-42")
if not d.allowed:
    ...  # ask: show d.reason to a person and run the call only if they say yes; deny: do not run it
```

`openmorals.guard(tool, input=None, *, session, cwd=None, actions=None, unattended=False, timeout=60.0)` returns the same `Decision` as `check()` (`bylaws` is `None`). It runs `openmorals guard --json` with an argument list, never a shell, and sends the request on standard input, never on the command line, so the input does not show in the list of running processes. It never raises for a failure to get an answer and never returns `allow` unless the binary said allow: no binary or one that fails its checksum, a timeout, a binary that cannot be started, output that is not a verdict, an exit code that disagrees with the printed verdict, and a request that cannot be written as JSON (an object that is not JSON data, `NaN`, a cycle) all return `ask` with rule `python.binary-unavailable`, or `deny` when `unattended=True` or `OPENMORALS_UNATTENDED` is set. When the printed verdict and the exit code disagree, the answer is never softer than either one: if either says deny (a printed deny, or exit code 2), it is `deny`. `check()` answers its failures the same way. A request the binary reads and refuses (a bad session id, an unknown key) is the binary's own answer, `embed.bad-request`.

The cost: each call starts one process. The docs' own figure for starting the CLI and judging one command is about 74 ms for the bundle and 88 ms for the multi-file CLI, median of 7, on one Mac ([docs/distribution.md](docs/distribution.md), 24 Nov 2026). Both are for `check` run by Node. The single binary that the Python call runs was not built on that machine, so its start time was not measured, and `guard` was not measured.

`test/guard-stdin.test.ts` runs 13 rows through `guardCall` in the test's process and through the command as a child process, each in a fresh config folder, and requires the same decision, rule, reason and exit code; it also covers each kind of input above, usage errors, shared memory across runs, and the `init` and `doctor` cases. `python/tests/test_wrapper.py` covers each failure branch of `guard()` with stand-in binaries and compares `guard()` with the command, row by row, through the built Node CLI and, where the binary is built, through the binary.

Not covered: as for `guardCall` (deferred asks, the reviewer, the token and run budgets; tool results are not scanned; a declined ask still marks the session; the environment can point the config folder elsewhere); no long-lived mode, so every call pays the start-up time; the Python package is not on PyPI and no wheel has been built, so `guard()` runs only from a clone with a binary or a stand-in; Windows has not been run. It has not been run in a live program.

## openmorals run (Preview, 0.44.0)

Starts your agent with a run id, after checking its hook is installed, and prints what the run did. A command, not an export: nothing was added to the package entry point.

```sh
openmorals run [--agent NAME] [--tokens N] [--tool-calls N|SOFT:HARD] [--id ID] -- <command> [args...]
```

- The host is `--agent` (`claude-code`, `codex`, `gemini-cli`, `opencode`, `openclaw`), or the base name of the command: `claude`, `codex`, `gemini`, `opencode`, `openclaw`. A path counts by its last part; a name that only contains one of them (`claude-dev`) does not. Anything else is a usage error that points a program that is not an agent host at `openmorals guard --json`.
- Before anything starts, it runs the check `openmorals doctor` runs, in the current folder, and refuses unless that host is found with no problem. For Claude Code the self-test must also have run, so the hook is shown to start. For Codex, Gemini CLI, opencode and OpenClaw the check reads the text of the project's hook file only: the hook is not started, and whether the host loads it is not checked. doctor's warnings and next step for the host are printed before the start line. It does not check that the command loads the hook.
- `--agent X` with a command whose base name is another host is a usage error (64) that names both. With `--agent` and a program that is not a host, that program is started under the named host's check.
- When an agent runs `openmorals run`, the hook judges the command after `--` as if the agent had typed it ([details](docs/run-command.md#when-an-agent-runs-openmorals-run)).
- The command is started from its words, never through a shell, with the terminal's standard input, output and error. It gets `OPENMORALS_RUN`; every other variable is passed on unchanged. Every word after `--` is the command's, including words that look like `run`'s options.
- Run id: a new one by default (as `budget start` makes one, never one a stop names or that has a run folder); `--id` checked as `budget start` checks it (exit 64 otherwise); inside a run (`OPENMORALS_RUN` set) the run is joined, and another `--id` or new limits are refused.
- `--tokens` and `--tool-calls` set the run's limits as `budget start` does, once per run, on Claude Code only ("limits are counted on Claude Code only" for any other host). The user file's per-session limits still apply beside them.
- Standard error: a line at start that says files and the network are not limited and what was checked, a line when the command ends, then the run card (`openmorals audit --run ID`), or one line saying no hook call was recorded. Nothing of `run` goes to standard output.
- Exit code: the command's; 128 + N when signal N ended it; 64 usage error; 125 refused (the hook check found a problem or could not be made, run stopped, run could not be set up), nothing started; 126 or 127 the command could not be started; 70 openmorals itself failed. A command's own 64, 125, 126 or 127 looks the same; the start line on standard error says whether it was started. SIGTERM and SIGHUP are passed on to the command; Ctrl-C and Ctrl-\ come to it from the terminal, and are passed on only when there is no terminal.

Not covered: files and the network are not limited; sessions the agent starts in folders with no hook, and a host started with settings that leave the hook out; budgets on the four hosts other than Claude Code; agents in a vendor's cloud; doctor reads only the project's files for the hosts other than Claude Code, and checks their text only; with `--agent`, any program starts under the named host's check; `openmorals sandbox run` is not looked into by the hook; Windows has not been run; it has not been run with a real host. Details: [docs/run-command.md](docs/run-command.md).

## openmorals packs add (Preview, 0.45.0)

Adds one of the bundled packs to your file. It can only tighten. A command, not an export: nothing was added to the package entry point in 0.45.0. Its planner is a Preview export since 0.68.0: [planPackAdd](#planpackadd-preview-0680).

```sh
openmorals packs add NAME [--dry-run]
```

- NAME is one of the packs shipped with openmorals (`openmorals packs` lists them; 12 today). Nothing is fetched. Any other name, a path or a web address is a usage error that lists the names.
- The file is the project `openmorals.yaml` (or `.yml`) nearest the current folder, at it or above it, the one the hook reads there. With none, it refuses and points at `openmorals init --pack NAME`: this command creates no file. It refuses your user-level file and never changes it. It refuses a file that is a link, cannot be read or does not load, and leaves it as it was.
- Only the settings the pack's own file sets are merged, each the stricter way: a decision takes the higher of allow, ask and deny; a check that is on stays on; a limit takes the lower number, where 0 is no limit; a list of exemptions (`allow_targets`, `trusted_hosts`, `document.exclude`, `unknown-tools.allow`, the sandbox's `allow_hosts` and `write.allow`, `merge.review_free`) keeps only the entries the pack also has; a list of protected things (`private_paths`, `document.extensions`, `protect`, `sandbox.read.deny`, `merge.always_review`, `merge.boundary_paths`) gains the pack's. The pack's rules and principles are added. A rule or principle id in both, with other content, refuses; the same content is left as it is. The pack's disclaimer is added, or put after yours. A setting only your user-level file may set, or one this command has no merge for, refuses.
- Before anything is written, the new text is read back: it must load, it must say exactly what was planned and nothing else, and it must be at least as strict as the file was in every setting `packs.loosenings` compares. Otherwise nothing is written and the keys are named. Since each setting is merged the stricter way, no bundled pack is known to reach that last check; it is kept as a second line behind the merge.
- It prints each change, then writes at once, as `init` does: a backup first (`openmorals.yaml.openmorals-backup-<time>`, the bytes it read, never over an existing backup), then a new file put in place by a rename, so a stopped run leaves the old file or the new one. Just before the rename the file is checked again; if it changed, nothing is written and the backup and temporary file are removed. The new file keeps the old one's mode, and its owner and group where the user running it may set them (root may; otherwise a file owned by someone else comes back owned by whoever ran it). `--dry-run` prints the changes and writes nothing. Adding a pack twice changes nothing and says so; no backup is written then. A file that is not UTF-8 text is refused.
- Every comment is kept. Three kinds move: the comment at the end of a list entry that is removed stays on its own line where the entry was; the comments of a block list that is emptied stay on lines under its `[]`; a comment after a value that is rewritten as a block moves to the end of its key's line. If a comment would be lost (one inside a flow list or flow mapping that would be rewritten, or on the first line of a disclaimer that would be replaced), it refuses and writes nothing.
- Key order and the lines it does not change stay as they were; new keys go at the end of their section. What does change, apart from the changed values: a changed flow list is written without its old spacing and quotes (`[ 'dist', tmp ]` becomes `[dist]`); a block list emptied becomes `[]`; a flow mapping that gains a key, a flow or empty list that gains entries, and a setting with no value that gains one are rewritten as blocks; a disclaimer that gains the pack's is written as one `|-` block, so its old style and line breaks go (its text stays); a file with both CRLF and LF line ends comes back with CRLF on every line. Added rules, principles and a disclaimer are written plainly, without the pack's own comments and line breaks.
- An agent that runs `openmorals packs add` is asked first, also with `--dry-run`, and also after an option and its value (`openmorals --file x packs add NAME`: the guard finds the subcommand as the CLI does). `openmorals packs`, `packs NAME` and `packs show` are not asked about.
- Exit code: 0 written, already there or a dry run; 1 refused, nothing written; 64 usage error.

Not covered: no digest and no later check that a pack's text changed; packs from anywhere else; the packs `privacy` and `health-data`, and `privacy` and `information-security`, share principle ids with other text, so one of each pair cannot be added over the other; a setting the user-level file sets is not looked at, because the file is compared with the file as it was, and the user file stays the floor over both ([ADR 0010](docs/adr/0010-the-user-file-is-a-floor.md)); a write by another program in the instant between the last check and the rename is replaced; the new file is flushed to disk before the rename, but the folder is not, so a power cut just after it may leave the old file; Windows has not been run.

## planPackAdd (Preview, 0.68.0)

The planner behind `openmorals packs add`, for a program that merges its own pack text into a project file. It is the function the command calls, so the rules are the same.

```ts
planPackAdd(fileText: string, fileSource: string, packText: string, packName: string): PackAddPlan;
type PackAddPlan = { ok: true; text: string; changes: string[] } | { ok: false; error: string; fields: string[] };
```

- It reads and writes nothing. `fileText` is the project file's text and `fileSource` its name in messages; `packText` is any text in the [`openmorals.yaml` schema](#openmoralsyaml-schema-version-1), not only a bundled pack, and `packName` its name in messages.
- `ok: true`: `text` is the new file text and `changes` has one line per change, written for a person (`rules: added no-pipe-to-shell`). When nothing changes, `text` is `fileText` and `changes` is empty. Writing the text is the caller's: `packs add` also keeps a backup, writes through a rename and checks the file did not change in between; this call does none of that.
- Each setting is merged the stricter way, as [packs add](#openmorals-packs-add-preview-0450) says. A looser value in the pack is not taken and not refused: the file keeps its value and no change line names it. So `ok: true` with no changes can mean the pack asked for nothing stricter than the file has.
- `ok: false`: nothing was planned. `error` says why, and `fields` names the settings or ids where there are some. It refuses a file or pack text that does not load; a setting it has no merge for, or one only the user-level file may set; a pack of another schema version; a rule or principle id in both with other content (a pack cannot change a rule the file has, also not to loosen it, and nothing is replaced: a looser rule under an existing id is refused as an id clash); and new text that would not load, would not say exactly what was planned, or would lose a comment. A looser setting is not refused: the file keeps its value (above). The last check, new text looser than the file in any setting `packs.loosenings` compares, is a second line behind the stricter merge: with the default merge table no input is known to reach it, and it refuses a looser result that a caller's own `kinds` table would produce (0.70.0: a test reaches it that way).
- The optional fifth and sixth arguments (`kinds`, the merge table, and `edit`, the text editor) take Internal types, so passing them is Internal use.

Not covered: the user-level file is not looked at (the hook still reads it as the floor under the project file); no digest of the pack text; nothing about how the caller writes the file.

## openmorals loads and loadsReport (Preview, 0.66.0)

A read-only report of what each coding agent would load in this project and for this user, and the one table of agents' folders it reads. The learn guard reads the same table.

```sh
openmorals loads [--agent <id>]... [--json] [--project <dir>] [--home <dir>]
```

- `AGENT_FOLDERS`: one row per agent (`AgentFolders`): its id (the same as in the hook capability table where an agent is in both), its name, the instruction files it reads (project or user level; all of them, or only the first one found), its project and user skill folders, its sub-agent and command folders, its memory folders, the file names and rule folders the learn guard treats as its instructions, the addresses of the pages the row was taken from, the day they were read, and whether a live run has checked it (no row has been). 24 agents today. The learn guard keeps no folder list of its own: every folder it knows comes from this table. Since 0.69.0 a row can also carry `hooks` (the files the agent reads hooks from and their shape, files it reads that are not counted, what its documentation says a failed or timed-out hook does with that page's address and the day read, or null) and `mcp` (the files it reads MCP servers from and their shape), each with the pages and the day read: 10 rows have `hooks`, 6 have `mcp`.
- `loadsReport({ project, home, agents?, env? })` reads the disk and returns a `LoadsReport`: per agent, the instruction files it would read (path, level, size in bytes, or the target of a link), each skill it would load (name and folder), its memory files by name and size, and the links met on the way; then `everyProject` (user-level files and skills, which load in every project), `readTwice` (one skill name in two folders one agent reads), `notRead` (files that are there and that an agent does not read, with why), `unreadable` and `cut`. `formatLoadsText(report)` is the text the command prints; `loadsCommand(argv, { cwd, home, env? })` is the command, returning `{ stdout, stderr, exitCode }`; `LOADS_USAGE` (0.69.0) is its usage text, so another program can show it.
- 0.69.0, per agent: `hooks` (null when the table has no hook row): `files`, each hook file found here with `path`, `level`, `events` (event name to how many hooks; null when the file could not be read or is a link), `openmorals` (the events with a hook whose command starts with `openmorals hook <host>`; since 0.70.0 read from the `command`, `bash` or `powershell` field only, so a comment or a description no longer counts), `error` and `link`; `notCounted`; `onFailure` (`{ says, source, read }` or null); `sources` and `read`. `mcp` (null when the table has no MCP row): `files`, each with `path`, `level`, `part`, `servers` (names; null when the file could not be read or is a link), `error` and `link`. `size`: `{ bytes, aboutTokens, files, notCounted }` over the instruction files and `SKILL.md` files. Each instruction file gains `aboutTokens`, each skill `bytes` (its `SKILL.md`) and `aboutTokens`; the report gains `estimate: { bytesPerToken: 4 }` and `limits.settingsBytes`. No field holds a hook's command or a server's command, arguments, environment or address. `aboutTokens` is an estimate, one token for every 4 bytes rounded up; no model is asked.
- 0.72.0, `accountSkills`: skills an agent copies in from your account in every session, one entry per agent whose table row has `accountSkills` (Claude Code only) and that shows signs of use (its config folder, `~/.claude.json`, or `CLAUDE_CONFIG_DIR` set). Each has `agent`, `name`, `what`, `where`, `when`, `includes`, `seeThem`, `state` (`off`: a file the agent takes the key from sets `false`; `may`: none does and each could be read, so they load if the session signs in with a claude.ai account, which `loads` cannot see; `unknown`: such a file is a link, could not be read or holds a value that is not `true` or `false`, or `CLAUDE_CONFIG_DIR` is not a full path), `why`, `key` (`syncClaudeAiSkills`), `off` (`false`), `configDir` (`~/.claude`, the `CLAUDE_CONFIG_DIR` path, or null), `files` (each `{ level: 'config' | 'project', path, honoured, found }`, `found` one of `no file`, `not set`, `true`, `false`, `link`, `unreadable`, `not true or false`), `downloadedFolder` (where the copies already downloaded are kept, below the config folder: `~/.claude/skills/synced`, or below the `CLAUDE_CONFIG_DIR` path; null when that path is not a full path), `trashFolder` (where a `false` in the user settings moves them), `downloaded` (`LoadsDownloadedSkill[]`: `{ name, bytes, link }`, each `<name>/SKILL.md` found by lstat and never opened, sorted by name; `[]` when there are none; null when the folder could not be listed), `downloadedWhy` (a link on the way or a read error, else null), `notRead`, `cannotCheck` (the sign-in, the cases in which Claude Code does not sync "among others", the organisation's "Plugins and skills" switch on claude.ai, the version), `since`, `sources` and `read`. The text report prints entries in state `may` or `unknown` under "Loads in every project" in two lines: the state with the downloaded copies by name and size (or that `loads` cannot name them), and where the `false` goes; the rest is in `--json`. The table row type `AgentFolders` gains the optional `accountSkills` (`what`, `where`, `when`, `includes`, `seeThem`, `configDir: { env, home }`, `key`, `off`, `files: { level, path, honoured }[]`, `downloaded?: { folder, trash }` (relative to the config folder), `notRead`, `cannotCheck`, `usedWhen`, `since`, `sources`, `read`); `folderTableProblems` checks that `downloaded`'s paths are relative. The user settings file is found from `env.CLAUDE_CONFIG_DIR` by the same rule as the memory folder (`src/hosts/claude-key.ts`): unset or empty is `~/.claude`, a full path moves it, any other value is `unknown`. `loadsCommand` does not pass its context's `env` on when `--home` is given, for the memory folder as well. Settings files are read, never written.
- It writes nothing. A memory file is never opened: it is listed from the folder's entries and its size. Every path is looked at part by part without following a link, so a linked file or folder is reported with its target and not looked into. Only the project folder itself is read, not its parents, except that each folder above it is checked (lstat only) for a `.git` entry, to find which of Claude Code's per-project memory folders is this project's. An instruction file is read (its first 256 KB) only to see whether it imports a file that would otherwise not be read.
- 0.70.1: a memory path with a `*` part (one folder per project: Claude Code's `.claude/projects/*/memory`, Qwen Code's `.qwen/projects/*/memory`) lists only this project's folder, never every folder. For Claude Code that is the folder `claudeMemoryKey` names (with `env.CLAUDE_CONFIG_DIR` and `env.CLAUDE_CODE_PROJECT_DIR_NAME` read from `env`; none when it is absent); a row whose folder-name rule is not on a page read (Qwen Code) lists nothing. Each agent gains `memoryNotes`: `{ place, folder, why }`, one per such path when the agent's projects folder is there, with the folder listed or `folder: null` and why none is ("could not tell" in a git worktree or submodule, a key over 200 characters, a config folder outside the home folder). `AgentFolders` memory rows gain the optional `projectKey: { rule, sources, read }`.
- Caps: 1,000 entries per folder, 500 memory files per memory folder, three folders deep below a memory folder and six below a `**` in an instruction path. A folder with more is named under `cut` ("Stopped at the cap").
- A hook or MCP settings file (0.69.0) is read whole, up to 8 MB (`limits.settingsBytes`); JSON strictly, and an error names where it is, never the parser's message, which can quote the file. A file that cannot be read, is too large or is not in a shape the report reads is named under `unreadable` and shown as "could not be read", never as no hooks or no servers.
- `formatLoadsText` (0.70.0) prints every line with its control and format characters (`\p{Cc}`, `\p{Cf}`, U+2028, U+2029) escaped as `\u{1b}`; the CLI's `--json` output escapes the ones `JSON.stringify` leaves raw (DEL, C1, format, separators) as `\u009b`, and an error naming a folder escapes them too. `loadsReport` returns the names as they are on disk.
- `--project <dir>` and `--home <dir>` (0.69.0) name the folders to report on, a relative path taken from `cwd`. `--help` or `-h` anywhere in `argv` returns the usage with exit 0 before anything is read.
- Exit code: 0 the report was printed; 2 a folder or (0.69.0) a settings file could not be read (the report is printed and names each path under `unreadable`, or, for the project or home folder itself, nothing is printed); 64 usage error (an unknown option, a word that is not an option, an unknown `--agent`, an option with no value).

Not covered: everything is from each agent's documentation, read 7 and 8 Dec 2026, and no agent was run; a setting that moves an agent's folders (`CODEX_HOME`, an OpenClaw workspace elsewhere, Gemini CLI's `context.fileName`, goose's `CONTEXT_FILE_NAMES`) is not read; instruction files in the project's parent folders and sub-folders; skills inside plugins and extensions; what an agent keeps on a server; hooks and MCP servers of agents without a row, hooks written inline in Codex's `config.toml`, managed and system-wide settings, and whether a hook or server would run (trust, approval and off switches are not read). Details: [docs/loads.md](docs/loads.md).

### openmorals loads --machine and loadsMachineReport (Preview, unreleased)

```sh
openmorals loads --machine [--agent <id>]... [--json] [--home <dir>]
```

For every agent of the folder table: whether a folder or file of its own is in the home folder, whether its user-level hook files run the OpenMorals hook, and whether that hook fails closed. `loadsMachineReport({ home, agents?, managedSettings? })` returns a `LoadsMachineReport`; `loadsCommand(['--machine', ...], ctx)` prints it as text, or with `--json` as JSON in the same shape (control characters escaped as for `loads`).

- `home`; `foundMeans` (the sentence printed with the report); `agents`; `unguarded` (ids, in table order, of agents found whose `hook` is `no` or `not in the table`); `notKnown` (found, `hook` `unknown`); `failOpen` (found, `hook` `yes`, `failsClosed` `no`); `unreadable`; `doctor` (whether doctor's checks ran).
- Each agent: `id`, `name`, `live`, `read`; `found` (`yes`: one of its own places is there; `no`; `unknown`: none is known to be there and one could not be looked at, a link on the way or an error; `not checked`: the table names no place of its own), `lookedFor` (`~/...`), `foundAt` (`{ path, kind: 'folder' | 'file' | 'link' | 'other', link }`, a link's target shown and not followed), `foundWhy`; `hook` (`yes`: a user-level hook file holds a hook whose command starts with `openmorals hook <host>`, the same test as `loads`; `no`: the files the table names were read, or are not there, and none does; `unknown`: none does, and a file could not be read, is a link, sits behind a link, or holds hooks `loads` does not count; `not in the table`: the table names no user-level hook file), `hookLookedIn`, `hookFiles` (`LoadsHookFile[]`, user level only: events and counts, never a command), `hookLinks`, `hookWhy`; `failsClosed` (`yes` or `no` from doctor's checks; `not checked` when the hook is not `yes`, doctor did not run, or doctor has no check for that agent), `failsClosedWhy`, and `onFailure` (the table's documented failure behaviour, or null).
- "Found" means a place is there, not that the agent is installed or used. The places are in `OWN_FOLDERS` (`src/hosts/own-folders.ts`, not exported): for each agent, paths its own row already names at user level that no other agent's place overlaps; OpenHands, Pi, Continue and Muse Code have none and are `not checked`.
- `failsClosed` comes from `runDoctor` run on the home folder (doctor's checks, never its self-test), with no environment, and with this machine's managed settings unless `managedSettings` is `false` (the CLI passes `false` with `--home`). It is `no` when doctor lists the agent in `failOpenHosts`, `yes` when each of doctor's "blocks on failure" checks for it is `ok` (or the host's capability says a failed hook blocks and doctor found the hook), and `not checked` otherwise.
- It reads below the home folder only: each own place by lstat, part by part, and the hook files the table names at user level. It never reads a project, a memory folder or `~/.claude.json` (only its presence is looked at), never lists a project's name or key, reads no environment variable, starts no program and writes nothing.
- Exit code: 0 the report was printed, whatever it finds; 2 a place or a settings file could not be read (the report is printed and names each under `unreadable`), or the home folder itself cannot be read (nothing printed); 64 usage error, including `--project` with `--machine`.

## This project's Claude Code key (Preview, 0.70.1)

Where Claude Code keeps this project's transcripts and auto memory: the folder name under `<config>/projects/`. One function for every part of openmorals that needs it, so `openmorals loads` and the guards agree. It never runs git and never opens a file. The rule is from Claude Code's sessions and memory pages, read 16 Dec 2026 (`CLAUDE_KEY_RULE: { sources, read, maxLength: 200 }`).

- `claudeKeyOf(folder)`: the folder path with every character that is not an ASCII letter or digit replaced by `-`, one per UTF-16 code unit, case kept (`/Users/ann/My Project.v2` gives `-Users-ann-My-Project-v2`). `null` when that is longer than 200 characters: Claude Code then cuts it and adds a hash its pages do not name, so the key is not known here.
- `claudeProjectKey({ transcriptPath?, startFolder?, home, env? })`: this session's key. From the hook input's `transcript_path` first (the first folder below `<config>/projects` when the transcript is there, else the name of the folder that holds it); else `CLAUDE_CODE_PROJECT_DIR_NAME` where Claude Code honours it (beside `CLAUDE_CONFIG_DIR`, 1 to 64 letters, digits, `-` or `_`, not a Windows device name); else `claudeKeyOf(startFolder)`. Never from the current folder. Returns `{ ok: true, key, from: 'transcript' | 'pinned' | 'start-folder', config, projects }` or `{ ok: false, why, config, projects }`; `config` is `CLAUDE_CONFIG_DIR` (a full path; a relative one is not ok) or `<home>/.claude`.
- `claudeMemoryKey({ startFolder?, home, env?, gitEntry })`: the key of the auto memory a session started in `startFolder` loads. Claude Code keeps one memory per git repository, so `gitEntry(folder)` (`'folder' | 'file' | 'none' | 'unknown'`, what is at `<folder>/.git`) is asked for the start folder and each folder above it: a `.git` folder marks the repository's top folder, whose key is used (`from: 'repository'`, `repo`); none anywhere gives the start folder's key (`from: 'start-folder'`). A `.git` file (a git worktree or submodule) or one that could not be looked at gives `ok: false`, because which repository's memory loads there cannot be told without running git. `folder` is `<projects>/<key>/memory`.

Not covered: `autoMemoryDirectory` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY` (settings and an environment variable that move or switch off auto memory) are not read; `GIT_DIR`, `GIT_CEILING_DIRECTORIES` and similar git settings are not seen; a project path through a link is keyed as given, and Claude Code may use the resolved path; a letter outside ASCII is read as a dash, which the page does not settle.

## runDoctor (Preview, 0.70.1)

`runDoctor(dir, { env?, home?, platform?, self?, system? })` returns doctor's report (`DoctorReport`: `dir`, `hosts`, `checks` as `DoctorCheck` rows of `host`, `check`, `status`, `detail` and `fix`, `problems`, `warnings`, `failOpenHosts`) without the self-test: the same report as `openmorals doctor --no-run --json`, with its `self-test` row `skipped`, `--no-run`. It starts no hook or other program and writes nothing. `openmorals doctor` itself is unchanged and still runs the self-test unless given `--no-run`.

## Changes

- Unreleased: nothing added to the package entry point but the type `McpAddBylaws`; nothing removed or renamed; no change to the Python package or to the CLI's options. `Bylaws.guards` gains the optional `mcp-add` (`McpAddBylaws`: `decision`; absent is `ask`), the bylaws key `guards.mcp-add.decision`, merged by `openmorals packs add` and `planPackAdd` as a decision and compared as tighten-only. `AgentFolders` gains the optional `mcpAdds` (the program's name; for each command that adds an MCP server or a plugin, its words, what it adds, how its words are read, the options that take a value, the page that names it, its date and `copy` when that date is a stored copy's; the host's prompt options, `promptFlags`; and files for this guard alone, `files`, each with its keys, page, date and `copy`; types `McpAdds`, `McpAddCommand`, `McpAddForm`, `McpAddFile`, not exported from the entry point). `Redirect` gains the optional `body`: a here-document's text. `parseCommand` keeps a here-document's body out of the commands when the program on its line only reads text (`cat`, `tee`, `git`, `grep`, `head`, `tail`, `sort`, `wc` and a few more) and nothing on that line is piped on, in the line's own text (not in a text given to `sh -c` or a substitution); every other body is read as commands as before. Behaviour: a new built-in guard, `mcp-add`, on by default, reports `mcp-add.command` (decision `ask`) on a shell command that adds an MCP server or a plugin with a command a host's page names, and `mcp-add.config` (decision `ask`) on a write, by a tool or the shell, to a file the folder table names for MCP servers; where the source is the server's own code or a source folder on disk, it reads that folder through `Where.listDir` and `Where.readFile` (bounded by folders listed, files and bytes; never a link, checked with `Where.isLink`, never the root, the home folder or a folder above it, never a network share) and scans it; a scan that throws keeps the configured decision; see [docs/mcp-add.md](docs/mcp-add.md).
- Unreleased: added, Preview (nothing removed or renamed): `loadsMachineReport` and the type `LoadsMachineReport` (see [openmorals loads --machine](#openmorals-loads---machine-and-loadsmachinereport-preview-unreleased)). No change to the Python package. Behaviour: `openmorals loads` takes `--machine`; without it nothing changes. `LOADS_USAGE` gains the `--machine` usage.
- 0.72.1: nothing added to the package entry point, removed or renamed; no change to the Python package or to the CLI's options. `compileRuleRegex` takes an optional second argument `flags` (default `'i'`, as before). Behaviour: `compileRuleRegex` compiles each source and flags once and returns the same RegExp each time (at most 512 kept, the least recently used dropped first); that RegExp is frozen, so setting its `lastIndex` or calling its `compile` throws a `TypeError`. With `g` or `y` in `flags` each call gets a new RegExp, since those carry state in `lastIndex`. `decide` no longer gives guards a writable copy of the bylaws: `GuardContext.bylaws` is frozen, so a custom guard that writes to it now fails closed (`<id>.error`) where before the write went to a copy and was lost; in strict-mode code (every ES module) the write throws, in sloppy-mode code it is ignored. A guard whose `isHard` throws after its `evaluate` threw counts as hard (`deny`), so another guard's findings are kept. `decide` never freezes or remembers the caller's own bylaws object: a bylaws object changed between two calls is judged as changed. `evals.scoreCases` (and so `openmorals eval`) judges each row's policy without copying it per action; the decisions, rules and reasons are the same.
- 0.72.0: added, Preview (nothing removed or renamed): `LoadsReport.accountSkills` (with `downloadedFolder`, `trashFolder`, `downloaded` and `downloadedWhy`), the type `LoadsDownloadedSkill`, and the optional `AgentFolders.accountSkills` (with the optional `downloaded`) (see [openmorals loads](#openmorals-loads-and-loadsreport-preview-0660)). Behaviour: `openmorals loads` adds lines under "Loads in every project" when Claude Code is used here and no settings file it takes `syncClaudeAiSkills` from (its user settings, under `CLAUDE_CONFIG_DIR` when set, or the project's `.claude/settings.local.json`) sets it to `false`; the exit codes are unchanged (both files were already read for hooks); with `--home`, `loadsCommand` no longer reads `CLAUDE_CONFIG_DIR` or `CLAUDE_CODE_PROJECT_DIR_NAME` from its context's `env` for the memory folder either (0.70.1 did), since the environment describes this machine's home and not the one named.
- 0.71.0: nothing added to the package entry point but the type `ReadsBylaws`; nothing removed or renamed; no change to the Python package or to the CLI's options. `Bylaws.guards` gains the optional `reads` (`ReadsBylaws`: `cross_project_reads` and `store_reads`, each a decision; absent is `ask`), the bylaws keys `guards.reads.cross_project_reads` and `guards.reads.store_reads`, each merged by `openmorals packs add` and `planPackAdd` as a decision and compared as tighten-only. `Where` gains the optional `transcriptPath`, `startFolder`, `claudeEnv`, `gitEntry`, `isLink` (one lstat) and `listDir` (a folder's entries, each `link`, `dir` or `other`, by one opendir, never following a link; the type `DirEntry`); `makeWhere` fills `claudeEnv` from `CLAUDE_CONFIG_DIR` and `CLAUDE_CODE_PROJECT_DIR_NAME`, adds `claude_config_dir` to `vars` when `CLAUDE_CONFIG_DIR` is set, gives `isLink` and `listDir` from the disk unless a `realpath` is given (then no links and no listings), and, given an environment other than the process's own, takes the home folder from its `HOME` (`USERPROFILE` first on Windows). `AgentFolders` gains the optional `everyProject`. The command parser follows a variable set by `export`, `declare`, `typeset`, `local` or `readonly` as it follows `D=...`. Behaviour: a new built-in guard, `reads`, on by default, reports `reads.other-project` (decision `ask`) on a read, a shell command or a `file:` fetch that reaches another project's Claude Code folder, `history.jsonl`, or a folder above them read in full, and `reads.store` (decision `ask`) on one that reaches `<config>/store/` or a folder above it read in full, never on `store-record.json`; see [docs/reads.md](docs/reads.md). With no transcript path, no `CLAUDE_CODE_PROJECT_DIR_NAME` and no start folder (every host but Claude Code, and `guardCall`, as a rule), every project's Claude Code folder asks.
- 0.70.1: added, Preview (nothing removed or renamed): `claudeKeyOf`, `claudeProjectKey`, `claudeMemoryKey`, `CLAUDE_KEY_RULE` and the types `ClaudeProjectKey`, `ClaudeMemoryKey` and `GitEntry`; `runDoctor` and the types `DoctorReport` and `DoctorCheck`. `LoadsInput` and `loadsCommand`'s context take an optional `env`; each agent in `LoadsReport` gains `memoryNotes`; a memory row of `AgentFolders` may carry `projectKey`. No change to the Python package or to the CLI's options. Behaviour: `loadsReport` and `openmorals loads` list only this project's Claude Code memory folder, where 0.70.0 listed every project's, and list no Qwen Code per-project memory; the CLI passes its environment, so `CLAUDE_CONFIG_DIR` is honoured for that folder.

- 0.70.0: nothing added to the package entry point, removed or renamed; no change to the Python package or to the CLI's options. The [planPackAdd](#planpackadd-preview-0680) text now says what its refusals are in practice (a looser rule under an existing id is an id clash; a looser setting keeps the file's value; the looser-than-the-file check guards a caller's own merge table); its behaviour did not change. Behaviour: `formatLoadsText` and the `openmorals loads` output escape control and format characters in names, paths and link targets (see [openmorals loads](#openmorals-loads-and-loadsreport-preview-0660)); `parseCommand` reads `nice`, `ionice`, `stdbuf`, `caffeinate`, `watch`, `chrt` and `taskset` each with its own options, and adds an `opaque` entry for an option it does not know; the scanner's `inject.override-phrase` folds Markdown, HTML, invisible characters and look-alike letters before it tests a line, and `secret.exfiltration` also flags a credential file sent as a request body; a hook in `LoadsReport` counts under `openmorals` only when its command starts with `openmorals hook <host>`.
- 0.69.0: added, Preview (nothing removed or renamed): `LOADS_USAGE`, the usage text of `openmorals loads`. `AgentFolders` gains the optional `hooks` and `mcp`; `LoadsReport` gains `estimate`, `limits.settingsBytes`, and per agent `hooks`, `mcp` and `size`, `aboutTokens` on each instruction file and `bytes` and `aboutTokens` on each skill (see [openmorals loads](#openmorals-loads-and-loadsreport-preview-0660)). No change to the Python package or to any other command. Behaviour: `openmorals loads` takes `--project`, `--home` and `--help`/`-h`; its text adds one header line, a size estimate to each instruction and skill row, a size line per agent and hook and MCP sections; it now exits 2 when a hook or MCP settings file cannot be read, where it exited 0 before (it did not read those files).
- 0.68.0: added, Preview (nothing removed or renamed): `planPackAdd` and the type `PackAddPlan`, the planner `openmorals packs add` uses, so a program can merge its own pack text into a project file under the same rules. No change to the Python package, to the CLI's options or to any JSON output. Behaviour: none; `openmorals packs add` takes the same arguments and plans the same changes as in 0.67.0.
- 0.67.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: `parseCommand` lists more commands (see [Command parser](#command-parser): `tmux`, `screen`, `expect`, `socat`, `Start-Process`, cmd's `do`/`else`/`if`, `<(...)` from a printer), keeps a PowerShell argument in parentheses as one word (`Get-ChildItem (Get-Location) -Name` now lists `get-location` and `get-childitem` with both words as its arguments, where it listed `-name` as a command of its own), skips a value after `xargs -J`, and records an `xargs` replace string in `via`. The `self-protect` guard asks (`self-protect.write`) in more cases: every word that decides which openmorals command runs is judged, a variable is read as its value only where the line shows the shell uses that value, file-name patterns and braces count as built at run time, as do a PowerShell variable, parenthesised value or splat and a cmd `for` variable, words `xargs`, `parallel` and `find -exec` fill in, openmorals given with its words to another program, and a program running text that names openmorals when nothing in it could be read. A call to `decide` or `guardCall` can now get an ask where it got an allow (for example `$sub = 'pending'; openmorals $sub` in PowerShell). The scanner's `inject.override-phrase` is a function rule now (it was a regex rule; `SCAN_RULES` holds the same ids), and `inject.override-phrase`, `inject.invisible-unicode` and `inject.html-comment` find more (see [docs/scanner.md](docs/scanner.md)), so `scanPath` and `scanFiles` can return `ask` where they returned `allow`.
- 0.66.0: added, Preview (nothing removed or renamed): `AGENT_FOLDERS` and the type `AgentFolders`, the table of agents' folders; `loadsReport`, `formatLoadsText`, `loadsCommand` and the type `LoadsReport`, for the new command `openmorals loads`. No change to the Python package or to the options or JSON output of any existing command. Behaviour: none. The learn guard now takes its folders and file names from `AGENT_FOLDERS`; `learnKind` and `INSTRUCTION_FILES` give the same answers as in 0.65.0 (the derived lists equal the old ones, and every learn case row decides as before).
- 0.65.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: the `learn` guard reports a new rule, `learn.personal-data`, always with decision `ask` (also when `guards.learn.decision` is `deny`), when a named detector finds something in what a write adds to a memory note; the reason names each detector and its count, never the value. `learnKind` returns `'memory'` for files in a `.agents/memory/` folder; it returned `null` for them before. So a call to `guardCall` that writes such a note can now ask where it allowed before.
- 0.64.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: `parseCommand` reads `script` as a wrapper: the command after the file name, after a `--` there, and the shell text of `-c` or `--command` are listed as commands (with `script` in `via`), and the `script` command itself is still listed with all its words. The `self-protect` guard asks (`self-protect.write`) about an openmorals call whose subcommand word, or the word that names a person-only form of `order`, `packs`, `budget` or `audit`, is built at run time (a command substitution, a backtick, or a variable not set earlier in the line). A call to `decide` or `guardCall` with such a command can now get an ask, or from another guard a stricter answer for the command `script` runs, where it got an allow before. The person-only reasons say "may not" where they said "cannot".
- 0.63.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: `guidance.installDaily(dir, agent, principles)` (what `openmorals init --pack daily` runs) now writes the three skills into `dir/.agents/skills/` for `codex`, `gemini-cli` and `opencode` (before: none, with a line to copy them by hand), under the same rule as `.claude/skills/` for `claude-code`: a folder is replaced only when openmorals wrote it. It refuses, with nothing written, when `.agents`, `.agents/skills`, `.claude` or `.claude/skills` under `dir` is a link (before: a linked `.claude` or `.claude/skills` was written through), and it adds a line to the ones it returns when both folders hold the skills ([docs/daily.md](docs/daily.md)).
- 0.62.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: `learnKind` returns `'skill'` for files in the skill and sub-agent folders of Cursor, Grok Build, Devin, GitHub Copilot, Kiro, Cline, Roo Code, opencode, Amp, OpenHands, goose, Mistral Vibe, Qwen Code, Factory Droid, Antigravity, Junie and OpenClaw and in Codex's `.codex/agents/`, and `'memory'` for files in Codex's `.codex/memories/` and `.codex/memories_v2/`, Qwen Code's `.qwen/` memory folder, Kiro Crew's `.kiro/crew/workspace/memory/` and OpenClaw's `memory/` folder and `DREAMS.md` below a `.openclaw` folder ([docs/learn.md](docs/learn.md) lists them); it returned `null` for them before, and for a file in `.clinerules/skills/` not named `SKILL.md` it returned `'instructions'`. So the `learn` guard, and a call to `guardCall` that writes such a path, can now ask, or for a skill that would run something harmful refuse, where it allowed before.
- 0.61.0: nothing added to the package entry point, removed or renamed; no change to the Python package, to the CLI's options or to any JSON output. Behaviour: the `self-protect` guard asks (`self-protect.write`) before a write to the installed plugins and extensions of Claude Code, Codex and Gemini CLI and to the managed settings of Claude Code and Codex, and the `learn` guard treats files in `.gemini/skills/`, `.gemini/agents/` and `/etc/codex/skills/` as skills. A call to `guardCall` that writes such a path can now get an ask, or for a skill that would run something harmful a refusal, where it got an allow before.
- 0.60.0: nothing added to the package entry point, removed or renamed; no change to the Python package or to the CLI's options. `openmorals doctor --json`: a check's `host` and the `failOpenHosts` list can now hold `copilot-cli`, `factory-droid`, `mistral-vibe`, `kimi-code` and `qwen-code` (`hosts` still lists guarded agents only, so never these), and with `--fix` an entry of `fixed.changes` may carry `note`, a line for the person. `openmorals doctor --fix` now also edits `.factory/settings.json`, `.factory/settings.local.json`, `.factory/hooks.json`, `.vibe/hooks.toml` and `.qwen/settings.json` in the project, where one holds an OpenMorals hook without that agent's fail-closed switch. Behaviour: the `self-protect` guard asks (`self-protect.write`) before a write to the hook files of those five agents, in the project and the home folder, and the sandbox plan keeps nine more project paths read-only. On Claude Code, `doctor` judges the `PreSkillShellCommand` entries together, so one entry for `Bash` and one for `PowerShell` no longer give a warning and a problem. Built from the agents' documentation, not run live.
- 0.59.0: nothing added to the package entry point, removed or renamed; no change to the Python package. Types: `HookEvent` gains `'PreSkillShellCommand'`; `ClaudeCodeHookInput` gains `command_name` (the skill, on that event; `null` otherwise). Values: `FAIL_CLOSED_EVENTS` and `ALL_HOOK_EVENTS` gain `PreSkillShellCommand`, so `initProject` and `mergeClaudeSettings` with those lists write a fifth hook entry, and `HOST_TOOLS['claude-code'].judged` gains it. Behaviour: `runClaudeCodeHook` and `runClaudeCodeHookReviewed` judge a `PreSkillShellCommand` event (before: `hook.other-event`, allowed) as the same shell tool call, and print a block for both deny and ask under `hookEventName: "PreSkillShellCommand"`; the returned `verdict` keeps `ask`. In `src/adapters/claude-code.ts` (not re-exported): `SKILL_SHELL_EVENT`, `toSkillShellOutput`, `skillShellActions`. CLI: `openmorals init` adds the fifth event; `openmorals doctor` has the checks `PreSkillShellCommand hook`, `PreSkillShellCommand covers both shells` and `PreSkillShellCommand blocks on failure` and two more self-test lines; `doctor --fix` sets `onFailure` on that hook. Built from documentation, not run live.
- 0.58.2: nothing added to the package entry point, removed or renamed; no change to the Python package or the CLI's options. Behaviour: `parseBylaws` and `loadBylaws` return each rule's `reason` folded into one line (every run of whitespace, control characters and zero-width or direction controls becomes one space, trimmed), and a reason that is blank after that becomes `matched your rule <id>`; `check --json`, `guard --json` and `guardCall` carry the folded reason. Every 0.58.1 case row decides the same decision, rule and reason.
- 0.58.0: nothing added to the package entry point, removed or renamed; no change to the Python package. Types: `Guards['self-protect']` gains `stop?: boolean`. Behaviour: the `self-protect` guard returns `deny` under `self-protect.disable-guard`, `self-protect.disable-monitor` and `self-protect.clear-record` and `ask` under `self-protect.unsupervised-agent`; the three refusals stop the session unless `guards.self-protect.stop` is `false`. Fifteen 0.57.0 case rows that asked under `self-protect.write` (or any rule) now refuse under `self-protect.disable-guard` (CHANGELOG lists them); every other 0.57.0 row decides the same decision, rule and reason.
- 0.57.0: nothing added to the package entry point, removed or renamed; no change to the Python package. Types: `Rule` gains `stop?: true`, `Guards` gains `stop?: StopGuardBylaws` (`after_denies`), `SessionState` gains `denies?`, `Verdict` gains `trips?` (the stop rules among a verdict's refusals, kept across every action and shell reading of one call), `Finding` gains `stop?: true` (a custom guard's refusal that sets it now stops the session), `withStop` gains a fourth parameter `written` (default `true`), `OversightSummary` gains `stops_tripped`, `OversightNoteKind` gains `trip-not-written`. Behaviour: a deny rule with `stop: true`, or the `guards.stop.after_denies`-th refusal, stops the session and writes a `stop.trip` audit record (`stop.trip-failed` when the stop file cannot be written); `summarizeOversight` counts the first as `stops_tripped` and notes the second. `guardCall` and the Codex, Gemini CLI, opencode and OpenClaw adapters refuse a stopped session's calls under `budget.stopped`. Every 0.56.x case row decides the same decision, rule and reason.
- 0.50.0: nothing added to the package entry point, removed or renamed; no change to the Python package. CLI: `openmorals doctor --fix`, and new `doctor` checks (whether each agent takes an ask, settings that switch hooks off, Claude Code's Code Mode, Grok Build and Antigravity). A project that `doctor` passed in 0.49.0 can now fail it when a managed or user setting stops the hook (`disableAllHooks`, `allowManagedHooksOnly`, Codex `allow_managed_hooks_only`) or when a Grok Build hook of ours lacks `failClosed`. `openmorals run`, which uses the same checks for its own host, refuses to start when such a setting stops that host's hook.
- 0.49.0: added (nothing removed or renamed): `replayCommand`, `replayReport`, `rebuildActions`, `replaySkip`, `REPLAY_NOT_SEEN`, `REPLAY_USAGE`, types `ReplayReport`, `ReplayGroup`, `ReplayChange`, `ReplayFilter`, `ReplayPolicies`, `ReplaySkip`, `ReplayResult`. CLI: `openmorals audit replay --bylaws FILE [--as project|user] [--from FILE] [--since TIME] [--run ID] [--session ID] [--file FILE] [--json]`, a report that reads the log and writes nothing. Every 0.48.0 case row decides the same decision, rule and reason.
- 0.47.0: nothing added to the package entry point, removed or renamed; no change to the CLI or the Python package. Behaviour: `ruleCheck`, `ruleMatches`, `ruleOutcome` and `decide` also test a rule's `match.command` against the command as the shell reads it (one line per simple command from `parseCommand`; see [docs/architecture/guards.md](docs/architecture/guards.md)), so a rule can match where it did not before and never stops matching where it did; `parseCommand` reads the words after `watch` (and its options) as shell text, or as a program with `-x`.
- 0.46.0: nothing added to the package entry point, removed or renamed. Packs: `outward-actions` and `strict` gain the payment and signature rules (see the CHANGELOG).
- 0.45.0: nothing added to the package entry point, removed or renamed. CLI: `openmorals packs add NAME [--dry-run]` (Preview), see [above](#openmorals-packs-add-preview-0450). An agent that runs it is asked first; the self-protect guard now finds an `openmorals` subcommand after an option's value, as the CLI does. `packs` and `packs show` refuse `--dry-run`. The sandbox section's unknown-key error now names the allowed keys. The Stable list is unchanged (8 names).
- 0.44.1: nothing added to the package entry point, removed or renamed; no change to the CLI or the Python package. Docs: [docs/embedding.md](docs/embedding.md), examples of where a program can call `guardCall` or Python `guard()`.
- 0.44.0: nothing added to the package entry point, removed or renamed. CLI: `openmorals run [--agent NAME] [--tokens N] [--tool-calls N|SOFT:HARD] [--id ID] -- <command> [args...]` (Preview), see [above](#openmorals-run-preview-0440). An agent that runs `openmorals run` with `--tokens` or `--tool-calls` is asked first, as for `budget start`, and the command after `--` of an agent's `openmorals run` is judged as if typed. The Stable list is unchanged (8 names).
- 0.43.1: nothing added to the package entry point, removed or renamed. CLI: `openmorals guard --json [--unattended]` (Preview), one `guardCall` request on standard input; `init --hook-command` refuses a command that runs it. Python: `openmorals.guard()` (Preview); `openmorals.check()` now returns `deny` instead of `ask` for a failure to get an answer when unattended, or when the binary printed deny or exited 2. See [above](#openmorals-guard---json-and-python-guard-preview-0431). The Stable list is unchanged (8 names).
- 0.43.0: added (nothing removed or renamed): `guardCall` and the types `GuardCallRequest`, `GuardCallOptions`, `GuardCallAction`, all Preview ([guardCall](#guardcall-preview-0430)), with the rules `embed.bad-request`, `embed.error`, `embed.unknown-tool` and `embed.delete-name`. The Stable list is unchanged (8 names). `test/api-tiers.test.ts` pins the Preview list too, and `test/api-shapes.test.ts` holds the Preview shapes exactly.
- 0.42.0: nothing added to the entry point, removed or renamed. The [Stability](#stability-0420) section puts every export in a tier (Stable, Preview or Internal), and `test/api-tiers.test.ts` holds it to the built entry point. The section says which fields of the Stable types are promised (`Bylaws` only as a value), and `test/api-shapes.test.ts` holds those to the built type files. Package: `repository`, `homepage` and `bugs` fields; a `prepack` script that empties `dist/` and builds again when npm runs scripts (not with `--ignore-scripts` or `ignore-scripts=true`); the `skills/` folder ships. Not published to npm or PyPI.
- 0.41.3: added (nothing removed or renamed): `recordAction` takes an optional eighth argument, `blocked`: the host shows no ask and blocks the call, so an asked call's taint is not added and nothing is held for it. `codexAdapter.CodexHookInput` gains `tool_use_id`. (The seventh argument is `holdIndex`, the action's place in its call; the 0.36.2 entry below calls it `holdAskTaint`.) Behaviour: an ask that the host turns into a block (Codex, opencode V1, Gemini CLI with `OPENMORALS_GEMINI_ASK=deny`) leaves no mark; on opencode V2 and OpenClaw an asked call marks at once, as before. The OpenClaw plugin is format 4. `rm -f` of files named one by one in the project is judged as plain `rm`. Every other 0.41.2 case row decides the same decision, rule and reason; the three rows that changed are listed in the changelog.
- 0.41.2: nothing added to the package entry point. In `src/doctor/index.ts` (not re-exported): `hookStart` (type `HookStart`), `hostEnv`, `isRunnerPathEntry`, `inRunnerCache`, `ownCommandWords`. CLI: `openmorals init` checks the hook command before it writes anything and refuses, exit 1, writing nothing, when its program is not found (see [Claude Code adapter and init](#claude-code-adapter-and-init)). `init` reads a hook command the way a shell splits it (`plainWords`), writes one whose words depend on the shell with a warning, names the full path of a program it found on PATH, and on Windows prints full paths double-quoted (`joinHookWords`, also not re-exported). `initProject` and `installAgentHook` do not check.
- 0.41.1: no API change. A section below says what a library check is not.
- 0.41.0: added (nothing removed or renamed): `HOST_TOOLS`, `UNKNOWN_TOOL_RULE` (`adapter.unknown-tool`), `isUnknownTool`, `isUnknownEvent`, `unknownToolVerdict` and types `ToolListHost`, `HostTools`, `UnknownToolCheck`; optional last parameters on `decideCall` (`unknown`), `adapterVerdicts` (`unknown`), `toHookOutput` and `codexAdapter.toCodexOutput` (`event`, default `PreToolUse`); `ClaudeCodeHookInput.has_tool_input` and the Gemini CLI input's `has_tool_input`; the shared pipeline's `extra` callback now also gets the session memory, and its request takes an optional `unknownAsk`; `SessionMemory.toolsRan` and `SessionMemory.toolsAsked`; bylaws `guards.unknown-tools`. Behaviour change: on Claude Code, Codex CLI and Gemini CLI a tool name the host does not document and that is not an MCP tool asks (it was allowed on its arguments), and a tool call under an event the host does not document is judged (it was allowed as `hook.other-event`). A name is remembered for the session only when a post-tool event matches a call of it that was asked about. Claude Code's `Monitor` with a `command` is an `exec` action (it was `other`). The self-protect guard asks before an agent runs `openmorals hook`. `decideCall` without `unknown` decides as before.
- 0.40.1: added (nothing removed or renamed): in the `openclawAdapter` namespace `missedEvents` and type `MissedEvents`, which read the `missed` list the OpenClaw plugin sends with `before_tool_call`.
- 0.40.0: added (nothing removed or renamed): `readRunCounts`, `isCheckCommand`, `isGitCommit`, `CHECK_PATTERNS`, types `RunCounts`, `SummarizeRunOptions`; `RunSummary` gains `writes`, `tests_written`, `commits`, `checks`, `no_check`, `check_patterns` and the optional `counts`; `summarizeRun` takes an optional `configDir` (without it there is no `counts`, as before); `RunCounts` has the statuses `counted`, `none`, `unreadable` and `not-here` (the CLI's `--file` with no `runs` folder beside the log); `TouchedHow` is `named`, `named-folder`, `test-file`, `searched-folder` or `searched-folder-maybe`. `isCheckCommand` and `isGitCommit` do not read quoted text. `touchedReport` (optional fourth argument: each record's log line), `touchedCommand`, `shellSearchFolders`, `TOUCHED_NOT_SEEN`, `TOUCHED_USAGE`, types `TouchedReport`, `TouchedGroup`, `TouchedItem`, `TouchedHow`, `TouchedFilter`, `TouchedResult`; `searchNote`. Behaviour: the audit text of a content search (Claude Code `Grep`, Gemini CLI `grep_search` and `search_file_content`, opencode `grep`) ends with `[search "<pattern>"]`, plus ` in the working folder` when the call names no folder; the action judged is unchanged. CLI: `openmorals audit touched <GLOB> [--run ID] [--session ID] [--file FILE] [--json]`; `audit --run` prints the run's counts, writes, test files, commits, checks and the "no check recorded" line. Every 0.39.0 case row decides the same decision, rule and reason.
- 0.39.0: added (nothing removed or renamed): `summarizeOversight`, `summarizeOversightText`, `formatOversight`, `parseOversightTime`, `OVERSIGHT_LIMITS`, types `OversightSummary`, `OversightRule`, `OversightNote`, `OversightNoteKind`, `OversightWindow`; `stopRecord` (type `StopTarget`); `STOP_SESSION` (`stop`), `STOP_SET_RULE` (`stop.set`), `STOP_CLEAR_RULE` (`stop.clear`). `stopCommand` takes an optional `terminal` and writes one audit record per stop or clear; its `stderr` is no longer always empty on success (a failed record write is reported there). CLI: `openmorals audit oversight [--since TIME] [--until TIME] [--json] [--file FILE]`; `--since` and `--until` on any other `audit` form are a usage error. Behaviour: `audit sample` leaves the `stop` session out of its units. Every 0.38.0 case row decides the same decision, rule and reason.
- 0.38.0: added (nothing removed or renamed): in the `inbound` namespace `handoffOf` (optional third argument, the config folder that holds the fingerprint key), `handoffKey`, `handoffFingerprint`, `HANDOFF_KEY_FILE` (`handoff.key`), `HANDOFF_KIND_OF`, `senderTaint`, `authorityClaims`, `AUTHORITY_CLAIMS`, `handoffReport`, `handoffsListed`, `handoffsCommand`, `HANDOFFS_USAGE`, `HANDOFFS_LIMITS` and types `HandoffEntry`, `HandoffFilter`, `HandoffRepeat`, `HandoffReport`, `HandoffsResult`; in `audit.ts` (not re-exported) `HANDOFF_KINDS`, `SENDER_TAINTS`, types `AuditHandoff`, `HandoffKind`, `SenderTaint`; `AuditFields.handoff` (optional; `fingerprint` is HMAC-SHA256 under a per-install key and absent without one, `bytes` is the size after redaction), written by `makeAuditRecord` and `chainAudit` and kept by `parseAuditLine` (a mistyped `handoff` makes the line an error). `MESSAGE_TOOLS.codex` gains `send_input`, `send_message`, `followup_task` (field `message`) and `MESSAGE_TOOLS.openclaw` gains `sessions_create`, `conversations_send` (every string value). `ActionText.redactedBytes` (optional, message text only): the size after redaction, before the cut. `handoffsListed` is true for a handoff from a marked session, with a claim or over the cap; repeats alone do not set exit 1. Behaviour: every hook writes `handoff` on the audit line of a call through a message tool; on those five tools the outbound scan now runs and can mark the session, as on the others since 0.14.0. CLI: `openmorals audit handoffs`, and the `openmorals doctor` command with its `--json` report ([Doctor](#doctor-0380); no new export). No decision changes: every 0.37.0 case row decides the same decision, rule and reason.
- 0.37.0: added (nothing removed or renamed): the run budget. `runControl`, `startRun`, `readRunFile`, `runStatus`, `listRuns`, `runDir`, `RUN_ID`, `RUN_RULE` (`budget.run`), `RUN_UNITS`, types `RunLimits`, `RunFile`, `RunNode`, `RunTotals`, `RunUnit`, `RunStatus`, `RunControlInput`, `RunControlResult`; `stopRun`, `clearRunStop`; `budgetCommand`. `stopVerdict` takes an optional third argument, the run id; `StopFile` gains optional `runs`; `TokenControlInput` gains optional `run`; `TokenControlResult` gains `notice` (string or null). New rules: `budget.run.tool_calls.*`, `budget.run.tokens.*`, `budget.run.spawns.*`, `budget.run.sessions.hard` (and `.soft`), `budget.run.unreadable`. CLI: `openmorals budget start|status`, `openmorals stop --run <id>` and `--clear --run <id>`. Behaviour: none for a session without `OPENMORALS_RUN`; every 0.36.2 case row decides the same decision, rule and reason.
- 0.36.2: added (nothing removed or renamed): `takeHeldTaint`; `recordAction` takes an optional seventh argument, `holdAskTaint`, which keeps an asked call's taint off the session until its post-tool event, and `StoredHistoryEntry.held` (optional) marks such an entry. Behaviour: the Claude Code hook holds an ask's taint until `PostToolUse` or `PostToolUseFailure` (an interrupted call counts) says the call ran, so a declined ask leaves no taint mark; the other hosts are unchanged. The `self-protect` guard recognises a script under a `package.json` named `openmorals` (following a `cd` earlier in the command line) as openmorals, and asks about `stop --clear` on any script. Every 0.36.1 case row decides the same decision, rule and reason.
- 0.36.0: added (nothing removed or renamed): token control on Claude Code. `tokenControl` (the hook's per-call step), the transcript reader (`lineUsage`, `countLines`, `transcriptFiles`, `readTranscripts`, `transcriptTotals`, types `TranscriptFile`, `TranscriptMemory`), per-agent counts (`countAgentCall`, `agentFindings`, `agentLimits`, `defaultSpawns`, `DEFAULT_FANOUT` (10), `SPAWN_TOOLS`, `MAIN_AGENT`, `EMPTY_AGENTS`, type `AgentsMemory`), the stop file (`readStop`, `stopSessions`, `clearStop`, `stopVerdict`, `stopPath`, `STOPPED_RULE`, type `StopFile`), the commands (`stopCommand`, `sessionsCommand`, `sessionRows`, type `SessionRow`), `withStop`, and `FAIL_CLOSED_EVENTS` (`PreToolUse`, `UserPromptSubmit`); in the `taint` namespace `MCP_TOOL` (`/^mcp_/i`) and `WEB_SEARCH_TOOL`. `Bylaws.guards.budget` gains optional `transcript`, `agent_tool_calls`, `spawns` and `fanout`; `SessionMemory` gains optional `usage` and `agents`. New rules: `budget.agent_tool_calls.*`, `budget.spawns.*`, `budget.fanout`, `budget.stopped`. Behaviour: on Claude Code `guards.budget.tokens` now counts the session log's usage, so a session that 0.35.0 let through can reach a token limit; sub-agent runs ask at 25; a batch of more than 10 sub-agents asks; `mergeClaudeSettings` writes `onFailure: "block"` on the `PreToolUse` and `UserPromptSubmit` hooks and adds it to an existing openmorals hook, so `hasOpenMoralsHook` is false for a hook installed before 0.36.0. CLI: `openmorals stop` and `openmorals sessions`. The taint judge counts a tool whose name starts `mcp_` as MCP output and `google_web_search` as a web search, so on Gemini CLI those calls now mark the session. Every 0.35.0 case row decides the same decision, rule and reason.
- 0.35.0: added (nothing removed or renamed): `learnGuard` (id `learn`, rules `learn.scan`, `learn.budget`, `learn.shell-write`, `learn.unseen`) in `BUILTIN_GUARDS` after `packagesGuard`, before `holdGuard`; `learnKind`, `learnTarget`, `learnTaintFinding` (rule `learn.tainted-write`, called from `sessionFindings`), `sizesAfter`, `defaultLearnBylaws`, `DEFAULT_LEARN_TOKENS` (10000), `INSTRUCTION_FILES`, types `LearnKind` and `LearnBylaws`; `Bylaws.guards.learn` (optional `{ decision, tokens }`, absent in `DEFAULT_BYLAWS`, read as `ask` and 10000). Behaviour: a write into an instructions file, a memory note or a skill can be asked about or (a skill with a critical scanner finding) refused; every 0.34.0 case row decides the same decision, rule and reason.
- 0.34.0: added (nothing removed or renamed): in `evals`, session rows (`parseSessionFile`, `runSessionCase`, types `SessionFile`, `SessionCase`, `SessionStep`, `SessionEvent`, `StepResult`, `SessionRun`, constants `SESSION_EVENTS`, `SESSION_KEYS`, `STEP_KEYS`, `MAX_SESSION_STEPS` (200), `MAX_SESSIONS_PER_FILE` (500)) and rescoring (`fingerprint` (types `Fingerprint`, `FingerprintInput`, `SkillFolder`), `skillDigests`, `packDigests`, `toSavedScore`, `parseSavedScore`, `compareScores` (types `SavedScore`, `SavedRow`, `Rescore`, `ChangedRow`, `FingerprintChange`, `Direction`), `formatRescoreText`, constants `SCORE_FILE_SCHEMA` (1), `MAX_SKILLS` (500), `MAX_SKILL_FILES` (200), `MAX_SKILL_FILE_BYTES` (1 MiB), `MAX_SCORE_FILE_BYTES` (32 MiB), `RESCORE_SHOWN` (50)); `EvalCases.sessions` and `EvalCases.digest` (optional); `EvalReport.sessions` (`GuardScore | null`, not in the total) and `EvalReport.decisions` (optional, type `RowDecision`, with `ScoreOptions.record`); `EvalCommandOptions` gains `save`, `since`, `model`, `skills`, `now`; `EvalCommandResult.rescore` (optional). `loadCasesFrom` reads `*.sessions.yaml` too, and `--guard sessions` selects them. CLI: `openmorals eval ... [--save FILE] [--since FILE] [--model ID]`; with `--save` or `--since`, `--json` gains `fingerprint` (and `rescore`). Behaviour: `openmorals eval` with no `--guard` runs the shipped session rows (a wrong step makes it exit 1) and prints a `sessions` line; the guard rows, their total and every decision are the same as in 0.33.0.
- 0.33.0: added (nothing removed or renamed): the `review` namespace (`readNote` (type `NoteRead`), `approvalNote`, `CONCERN_RE`, `APPROVAL_RE`, `MAX_NOTES` (20), `MAX_NOTE_BYTES` (256 KiB), `reviewMap` (types `ReviewMap`, `MapEntry`, `Risk`), `riskOf`, `HIGH_RISK_RE`, `MEDIUM_RISK_RE`, `suggestSplit` (types `SplitSuggestion`, `SplitGroup`), `SPLIT_LINES` (400), `SPLIT_FILES` (25), `formatMapText`); in `diffClass`, `reviewOf` and type `DiffClassReview`; `DiffClassOutcome` (ok) gains optional `review`; `formatDiffClass` takes an optional third argument; `ClassifyInput.noteReasons` (reasons that can only add review; rule ids `note.review`, `note.concern`, ranked after `record.*`). CLI: `openmorals diff-class ... [--note FILE]... [--map]`; with `--map --json` the output object gains `map` and `split`. No verdict changes without `--note`.
- 0.32.1: added (nothing removed or renamed): `mergeSession`, `withSessionLock`, `SESSION_LOCK_WAIT_MS` (2,000), `SESSION_LOCK_STALE_MS` (10,000); `taint.mergeTaint`; `LoadedSession.rev` and `StoredSession.rev` (optional); `saveSession` takes an optional sixth argument, the `LoadedSession` the writer started from, and with it merges with a save made since instead of overwriting. Behaviour: every save takes the session file's lock; the hooks, inbound scans, usage counts and audit appends pass their loaded session, so calls that overlap keep each other's counts, history and taint. A lock not taken within the wait makes the save throw (callers already treat that as ask). No decision changes for calls that do not overlap.
- 0.32.0: added (nothing removed or renamed): in the `tests` namespace `testWritesOf`, `testProvenance` (types `ProvenanceWrite`, `ProvenanceEntry`, `ProvenanceResult`), `MAX_TEST_WRITES` (20), `provenanceCommand`, `PROVENANCE_USAGE`, `PROVENANCE_LIMITS`, `checkClaim` (types `ClaimMiss`, `ClaimProblem`, `ClaimResult`), `passingIds`, `parseClaimList`, `claimCommand`, `CLAIM_USAGE`, `CLAIM_LIMITS`, `parseQuarantine`, `readQuarantine`, `heldSet`, `QUARANTINE_FILE` (`tests-quarantine.txt`, type `Hold`), `parseCoverage` (types `FileCoverage`, `CoverageResult`), `compareCoverage` (types `CoverageDrop`, `CoverageComparison`), `coverageCommand`, `COVERAGE_USAGE`, `COVERAGE_LIMITS`, `readReport`; `compareTests` takes an optional fourth argument (held test ids) and `Gain.held`, `Loss.held` (optional) mark held tests, whose losses do not count in `blocking`; `FailFirstInput.held` (optional) and `FailFirstProblem.why` gains `held`; `AuditFields.tests` and the audit record's optional `tests` field (test files the call writes, relative to the project; absent when none); `Bylaws.guards.packages` (optional `{ decision }`, absent in `DEFAULT_BYLAWS`, read as `ask`); `packagesGuard` (id `packages`, rule `packages.unlisted`) in `BUILTIN_GUARDS` before `holdGuard`; `INTEGRITY_RULES` gains `integrity.lockfile` and `integrity.secret-added` after `integrity.dependency-added`. Behaviour: the `self-protect` guard also asks before changes to git hook files and `core.hooksPath`; the `loop` guard's repeated-failure reason ends with the last error text (at most 300 characters); the `ci-unattended` pack sets `packages: { decision: deny }`. CLI: `openmorals tests provenance`, `openmorals tests claim`, `openmorals tests coverage`. Every 0.31.0 case row decides the same decision, rule and reason.
- 0.31.0: added (nothing removed or renamed): `packs.PACK_NAMES` gains `privacy`, `health-data` and `regulated-software` (packs of rules with `principles:` and a `disclaimer:`; `priv-identifier-to-network` and `hd-identifier-to-network` deny, every other rule asks; health-data sets `guards.taint.private_paths`, regulated-software sets `merge.always_review`). No engine, guard or hook decision changes for a setup without them; every 0.30.0 case row decides the same (decision, rule and reason).
- 0.30.0: added (nothing removed or renamed): the `office` namespace (`compareOffice` (types `OfficeComparison`, `CheckLine`, `CheckOutcome`, `OfficeOptions`, `OfficeFormat`), `compareWorkbooks`, `compareDocuments`, `readWorkbook` (types `Workbook`, `Sheet`, `Cell`, `DefinedName`, `Validation`), `readDocument` (types `WordDocument`, `DocParagraph`), `readsAs`, `alignRows`, `definedTerms`, `similarity`, `aggregateOf`, `parseArea`, `shiftFormula`, `crc32`, `zipEntries`, the constants `OFFICE_FORMATS`, `WORKBOOK_CHECKS`, `DOCUMENT_CHECKS`, `MAX_CELLS` (500,000), `MAX_PART_BYTES` (48 MiB), `MAX_ENTRIES` (10,000), `MAX_ENTRY_BYTES` (64 MiB), `MAX_TOTAL_INFLATE` (256 MiB)); in the `order` namespace the condition `before_after` (`CONDITION_KINDS` gains it, 14 now; `CONDITION_KEYS.before_after`), `BEFORE_AFTER_NOT_SHOWN`, `baselineCopy`, `baselinesFile`, `copyPath`, `latestBaseline`, `officeFiles`, `readBaselines`, `BASELINES_FILE`, `BASELINE_COPIES` (types `BaselineCopy`, `BaselineFile`, `BaselinesRead`, `StoredBaseline`), types `RunContext` and `BaselineSource`; `ConditionResult.status` (optional, `'not computed'`, only on `before_after`); `runConditions` takes an optional fourth argument (`RunContext`); `ORDER_RULES.baseline` (`order.baseline`); in `eval`, `OFFICE_FALSE_ALARM_THRESHOLD` (0.05), `formatOfficeText`, types `OfficeEvalScore`, `OfficeEvalRow`, and `EvalCommandOptions.office`. Behaviour: the zip reader under `order check` (moved to `src/office/zip.ts`; `order.zipEntries` and `order.docxParagraphs` are the same functions) refuses more than 10,000 entries, a name that is absolute, climbs out with `..`, holds a backslash or a control character, or is given twice, and an entry that does not inflate to exactly its declared size or fails its CRC-32. `openmorals eval` (no `--guard`, or `--guard office`) adds the office rows and, in `--json`, an `office` object; a wrong office row makes it exit 1. The `order` command and the office readers are loaded by the CLI only for `order` and `eval` (dynamic import), never by a hook. CLI: `openmorals order baseline <order.yaml> [--yes]`. No decision changes: every 0.29.0 case row decides the same decision, rule and reason, and an order without `before_after` checks and records as in 0.29.0.
- 0.29.0: added (nothing removed or renamed): in the `guidance` namespace `renderDailyGuidance(principles)` (the `daily` form, tier 0), `DAILY_HEADING`, `TIER0_MAX_CHARS` (900), `writeGuidanceBlock`, `writeSkills` (type `SkillsResult`), `installDaily` (type `DailyInstall`), `dailyInstructionsFile`, `DAILY_ACTIVITIES` (type `DailyActivity`), `DAILY_PACK`, `DESCRIPTION_MAX_CHARS` (160), `SKILL_BODY_MAX_CHARS` (1,100), `REFERENCE_MAX_CHARS` (8,000), `GENERATED_MARK`, `readDailyPrinciples`, `shippedDaily` (type `DailyRead`), `hasDailyGuidance`, `skillBody`, `skillFile`, `skillReadme`, `renderSkills`, `renderRepoFiles` (type `RenderedFile`), `tierZero` (type `TierZero`), `estimateTokens`, `callActivities` (type `SkillActivity`), `firstActivityText`, `RISKS` (types `Risk`, `RiskStatus`), `renderRisksDoc`, `renderRisksReference`; in the `packs` namespace `ACTIVITIES`, `MAX_GUIDANCE_CHARS` (300) and the type `Activity`; `Principle.guidance` and `Principle.activities` (optional); `PackSummary` (ok) gains `principles` (all of them, in file order); `PACK_NAMES` gains `daily`; `Bylaws.guidance` (optional `{ first_activity: boolean }`, absent in `DEFAULT_BYLAWS`, user-level file only: a project file's value is reset to the floor's and listed in `ignored`); `SessionMemory.guided` (optional, saved in the session file) and `GUIDED_ACTIVITIES` in `src/session.ts`; `documentShaped` from `src/guards/document.ts` and `withActivityContext` from the Claude Code adapter (not from the entry point). Behaviour: `validateBylaws` accepts the top-level key `guidance` and, on a principle, `guidance` with `activities` (both or neither; a guidance line with a backquote or angle bracket is refused). With `guidance.first_activity: true` in the user-level file, the Claude Code PreToolUse hook adds `hookSpecificOutput.additionalContext` (the activity's guidance) to the first call of each activity in a session that it allows; without it, every hook output is as in 0.28.0. `formatPackSummary` prints a guidance section only for a pack with guidance lines. CLI: `openmorals guidance --daily`; `openmorals init --pack daily` (and any pack whose principles carry guidance lines) also writes the tier 0 block and, for Claude Code, three skills under `.claude/skills/`. No decision changes: every 0.28.0 case row decides the same decision, rule and reason.
- 0.28.0: added (nothing removed or renamed): in the `order` namespace `holdGuard`, `holdFindings`, `holdPaths`, `touchesOf`, `readOrderView`, `lastCheck`, `namedOrder`, `orderItems`, `conditionFiles`, `itemHashes`, `parseApprovals`, the constants `CHECK_SESSION`, `CHECK_RULES`, `HOLD_ORDER_MAX_BYTES`, `HOLD_APPROVALS_MAX_BYTES`, `HOLD_AUDIT_TAIL_BYTES`, `HOLD_HASH_MAX_BYTES` and the types `HoldRule`, `Touch`, `TouchHow`, `OrderView`, `LastCheck`, `ItemRole`, `OrderItem`, `RecordedItem`; `tailFile` and the type `TailProbe`; `outbound.entryTool` and `outbound.isSendTool` (the outbound guard's own predicates, now exported; its decisions are unchanged); `Where.order` and `Where.tail` (optional). Behaviour: `BUILTIN_GUARDS` gains `holdGuard` (id `hold`, last), which returns no finding unless `Where.order` is set; `makeWhere` copies `order` from its argument and never reads it from the environment; the Claude Code and Codex-family adapters set it from `OPENMORALS_ORDER` in the hook's environment. `isDeferrableRule` is true for `hold.order`, `hold.failed`, `hold.missing` and `hold.changed`; with an order named, the Claude Code adapter binds a deferred approval to the files the call sends. `order check` records `order_check.items` (each named file's real path, role and SHA-256), and its `--json` output carries `items`. Case rows take an `order` key. Every 0.27.0 case row decides the same (decision, rule and reason).
- 0.27.0: added (nothing removed or renamed): the `order` namespace (`orderCommand`, `checkOrder`, `parseOrder`, `parseTemplate`, `compareOrders`, `conditionKey`, `describeCondition`, `runConditions`, `checkInputs`, `checkOutputs`, `outputsWithoutCondition`, `loadOrder`, `orderHash`, `readApprovals`, `approvalsFile`, `approvalState`, `templateLosses`, `parseCsv`, `parseEml`, `parseAddresses`, `docxParagraphs`, `markdownHeadings`, `zipEntries`, `parseAmount`, `formatAmount`, `parseDate`, the constants `CONDITION_KINDS`, `CONDITION_KEYS`, `FILE_TYPES`, `NOT_BUILT`, `NOT_TEXT_EXTS`, `ORDER_KEYS`, `ORDER_KINDS`, `ORDER_VERSION`, `ORDER_EXIT`, `ORDER_RULES`, `ORDER_USAGE`, `NOT_SHOWN`, `ALWAYS_NOT_CHECKED`, `ORDERS_DIR`, `APPROVALS_FILE`, `TEMPLATES_DIR` and their types); `AuditFields.order_check` (optional object), `AuditMeta.order` and `AuditRecordV2.order` (optional string, from `OPENMORALS_ORDER`), `cleanAuditPath` and `ORDER_SESSION` (in `audit.ts` and `audit-verify.ts`, not re-exported); `RunSummary.order_checks` and `RunSummary.orders`. Behaviour: `redact` anchors its command-line flag pattern (a flag starts the text or follows whitespace or `; & | ( ) < >`, a backtick or a quote) and redacts a key word standing alone before `=` (`password=`, `token=`, `secret=`, `api_key=` and similar); `auditMeta` reads `OPENMORALS_ORDER`; `parseAuditLine` keeps `order` (string) and `order_check` (object) and rejects other shapes; `summarizeRunText` lists records of session `order` with an `order.check.*` rule under `order_checks`, not under denies or asks. The self-protect guard asks on `openmorals order approve` and `order baseline` and on paths under `openmorals/orders/` and `openmorals/order-templates/`. `tests fail-first` takes `--order FILE`. CLI: `openmorals order new | approve | check`. Every 0.26.0 case row decides the same (decision, rule and reason).
- 0.26.0: added (nothing removed or renamed): `packs.PACK_NAMES` gains `information-security` and `outward-actions` (packs of ask rules with `principles:` and a `disclaimer:`; their listed guards are at the built-in defaults); `evals.Case.pack` (the shipped pack a row names, or null); `evals.EvalReport.packs` (type `PackScore`: a `Score` with `pack` and `files`), the rows judged under each shipped pack regrouped from the guard lines (not counted in the total twice). CLI: `openmorals eval` prints one `pack <name> ...` line per pack after the table, and `--json` gains `packs`. No engine or hook decision changes; every 0.25.0 case row decides the same (decision, rule and reason).
- 0.25.0: added (nothing removed or renamed): in the `packs` namespace `packSummary(text, source)` (type `PackSummary`), `formatPackSummary`, `readPrinciples(raw, bylaws)` (type `PrinciplesRead`), `guardSwitchedOff(name, bylaws)`, `GUARD_NAMES`, `MAX_PRINCIPLES`, `MAX_DISCLAIMER_CHARS`, `MAX_ADVISORY_CHARS` and the type `Principle`; `atLeastAsStrict` in `packs/compare` (not re-exported); `Bylaws.disclaimers` (optional, absent in `DEFAULT_BYLAWS`); `keptRest` (optional) on an invalid `BylawsLoad`; `AuditRecordV2.disclaimers`, `AuditMeta.disclaimers` and `ChainHead.disclaimers` (all optional). Behaviour: `validateBylaws` (and so `parseBylaws`, `loadBylaws`, `loadPack`, `resolveBylaws`) accepts the top-level keys `principles` and `disclaimer` and refuses a principle with neither or both of `checked_by` and `advisory`, a `checked_by` id that is not a rule of the same file or a guard listed under its `guards:`, a guard that file switches off, and a malformed `disclaimer`; a file whose only errors are there loads `ok: false` with `keptRest: true` and a `floor` that is the rest of the file held at least as strict as its base (`tighten` for a project file, `atLeastAsStrict` otherwise), and `overFloor` and `resolveBylaws` keep that floor. `decide`'s note for such a file says "enforcing its other settings and asking". `auditMeta` carries the bylaws' disclaimers and `chainAudit` writes them on the first record of a batch whose head does not already carry their SHA-256, never on the others; `parseAuditLine` keeps a `disclaimers` string list and rejects any other shape; `parseChain` keeps a 64-hex `disclaimers`. `stringifyBylaws` writes `disclaimers` as the file key `disclaimer` (joined by a blank line). No decision changes for a file without these keys. The replace guard leaves an emptying to the document guard only when `guards.document.decision` is `deny` (with `allow` or `ask` it refuses `replace.keep` until a copy is kept). CLI: `openmorals packs show NAME | --file FILE`; `init --pack` refuses a pack that does not load.
- 0.24.0: added (nothing removed or renamed): the built-in `replaceGuard` (`src/guards/replace.ts`, last in `BUILTIN_GUARDS`; rule ids `replace.keep` (deny), `replace.ask` (ask, or deny under `guards.delete.decision: deny`), `replace.error`), `replacementsOf`, `underGit`, `KEEP_COMMAND`, `REPLACE_HASH_MAX_BYTES`, `UNDO_LOG_MAX_BYTES`, the types `ReplaceRule` and `Replacement`; `Bylaws.guards.replace` (optional, absent in `DEFAULT_BYLAWS`; type `ReplaceBylaws` with `steer`; `ReplaceSteer`, `REPLACE_STEERS`, `replaceRank`); `Where.hash` (optional, `(p, maxBytes) => HashProbe`; `makeWhere` fills it with the exported `hashFile`) and `Where.wrote` (optional, type `WroteWhole[]`); `SessionMemory.wrote` (saved in the session file only with `keep`; `noteWrote`, `WROTE_KEEP`); `UndoEntry.copy` and `UndoEntry.sha256` (a log line with `copy: true` is read only with kind `file` and a 64-hex sha256), `ListedItem.copy`, the undo API's `keepCopy`; `isDeferrableRule('replace.ask')` is true; `evals.caseHash` (a row's fake disk hashes a file's text). Behaviour: with `guards.replace` absent or `off`, every decision, every saved session and every `eval` row is as in 0.23.0 (the guard returns before reading anything). With `keep`, `decide` refuses a whole-file replacement of an existing, non-empty file with no `.git` above it unless the file's sha256 matches a live kept copy in the project's undo log or the session's `wrote` list, and asks where the trash cannot take a copy; the post-tool handler stores the sha256 of files a Write, redirect or `tee` that ran put content in whole. `loosenings` and the user floor treat `guards.replace.steer` as ranked (`keep` over `off`; absent is `off`). `restore` of a kept copy whose file is in place refuses (`occupied`) with a message naming `openmorals trash <path>`. `trashNotice` counts kept copies apart (its words are unchanged when there are none). CLI: `openmorals trash --copy <file>...`; `trash --list` marks `(kept copy)`. `emptier`, `readsFile`, `isOverwrite` and `documentJudges` are exported from `src/guards/document.ts` (not from the entry point).
- 0.23.0: added (nothing removed or renamed): the optional top-level `Bylaws.protect` (string[]: sites whose look-alikes are judged as a `sites` entry's are; never an exemption) and `Bylaws.project_protect` (string[]: the names a project file added, set only by the merge; no file may name the key), both absent in `DEFAULT_BYLAWS`; `overFloor(project, floor, floorSource)` (the merge `resolveBylaws` applies to a project load); `listedLookalike(host, sites, added?)` takes an optional third list of added names, judged one by one (a two-argument call is unchanged); `evals.CASE_KEYS` gains `project`, `evals.Case.project`, `evals.caseBylaws` (a row's policy: its `bylaws` as the user-level file, then its `project` merged over it). `validateBylaws` reads `protect` (same host names as `sites`, at most `MAX_SITES` per file, not a public suffix); from a project file it adds the names into `project_protect` instead (a name already in the floor's `sites` or `protect` is not added). `loosenings` and the user floor treat `protect` and `project_protect` as protected lists (a missing baseline name is looser; an added one never is). Behaviour: the outbound guard judges look-alikes of `sites`, `protect` and `project_protect`; a host under a `sites` or `protect` name, or sharing the registrable domain of one, is never a look-alike of a `project_protect` name, and a `project_protect` name never shields a host from the others. The credential and recipient exemptions still read `sites` only. A reason names the list ("from your protect list", "from the project file's protect list"); the `sites` wording is unchanged. CLI: `openmorals validate` prints a `protected from look-alikes:` line when `protect` is used. Every earlier `eval` row decides exactly as before.
- 0.22.0: nothing added to the entry point, removed or renamed. `documentOwns(abs, bylaws, where, root?)` takes an optional trash root and returns false for a document the delete guard refuses toward the trash. Behaviour: the delete guard judges a move into a system temp folder as a delete of its sources and `mv`/`cp` (and `copy`, `Copy-Item`, `install`, `ditto`, `Move-Item -Force`, `git mv -f`) onto an existing file as a delete of the file replaced (`delete.trash`, `delete.ask`, `delete.blind`); a plain delete of a document the trash can take is `delete.trash` (it was `document.delete`); `document.delete` for a document the trash cannot take, and a `delete.ask` about a document, take the stricter of `guards.document.decision` and `guards.delete.decision`; with the delete guard on, a document replaced by `mv`/`cp` or moved into a temp folder is the delete guard's (not `document.unknown`/`document.delete`); a command that reads the file its `>` redirect empties is `document.empty` for any file. `trashNotice` names the newest three items. `boundPaths` binds the file of each source's name inside a move or copy's destination folder instead of the folder. Eight earlier `eval` rows of the document guard now set `guards.delete.decision: allow` (see the changelog).
- 0.21.1: nothing added to the entry point, removed or renamed. Behaviour: the delete and document guards read a delete's target from the folder a `cd`, `pushd`, `Set-Location` or `git -C` earlier in the same call moves to (every earlier folder stays a candidate), refuse a relative delete after a folder they cannot know (`delete.blind`; the document guard asks `document.unknown`), and the delete guard judges `git rm -r <folder>`.
- 0.21.0: added (nothing removed or renamed): the built-in `deleteGuard` (`src/guards/delete.ts`, last in `BUILTIN_GUARDS`; rule ids `delete.trash` (deny), `delete.ask` (`guards.delete.decision`), `delete.blind` (deny), `delete.error`), `defaultDeleteBylaws`, `trashRoot`, `TRASH_COMMAND`; `Bylaws.guards.delete` (optional in the type, present in `DEFAULT_BYLAWS`; type `DeleteBylaws` with `decision` and `steer`; `DeleteSteer`, `DELETE_STEERS`, `steerRank`); `Where.volume` (optional, `(p) => number | null`) and `volumeOf`; from the document guard `documentOwns`, `DELETERS`, `positional`; `isDeferrableRule('delete.ask')` is true; `SessionMemory.trashNote` (saved in the session file; type `TrashNote`, `parseTrashNote`, `trashNotice` in `src/undo/notice.ts`); the undo API's `purge` takes `ids`, and `purgePreview` (type `PurgeOptions`); `evals.caseVolumes` and the `volume` key of a row's `files`. Behaviour: `decide` refuses a plain delete of an existing non-document file the project trash can take (`delete.trash`), asks where it cannot (`delete.ask`) and refuses a path built at run time (`delete.blind`); every earlier `eval` row decides exactly as before (one document row now sets `guards.delete.decision: allow`, see the changelog). `handlePrompt` adds a line for the person (`userNotice`) when items went into the project trash since the session's first message. The `purge` command lists what it deletes and asks in a terminal.
- 0.20.0: added (nothing removed or renamed): the built-in `outbound` guard (in `BUILTIN_GUARDS`, rule ids `outbound.credential-lookalike`, `outbound.code-relay`, `outbound.credential`, `outbound.private-data`, `outbound.lookalike`, `outbound.ip-host`, `outbound.dangerous-target`, `outbound.link-mismatch`, `outbound.recipient`, `outbound.error`); `Bylaws.guards.outbound` (optional in the type, present in `DEFAULT_BYLAWS`; type `OutboundBylaws`), the optional top-level `Bylaws.sites` (string[]) and `Bylaws.data_classes` (types `DataClass`, `DataClassBylaws`; `DATA_CLASSES`), both absent in `DEFAULT_BYLAWS`, user-level only (a project file's values are ignored and listed in `ignored`; `loosenings` reports an added site, a looser class decision or an added class site); on the `other` member of `Action` the optional in-memory `leaves` (type `ArgLeaf`; `leavesOf` in `src/inbound/outbound.ts`, `contentAction` fills it); `Where.outbound` (type `OutboundView`: the session memory and the time; absent: judged from the action alone); `SessionMemory.outbound` (saved in the session file; `parseMemory` reads it, a malformed one reads as unreadable) and `outboundView`; the `outbound` namespace (`outboundGuard`, `outboundSignals`, `outboundAskKeys`, `outboundSettings`, `dataClassSettings`, `defaultOutboundBylaws`, `defaultDataClass`, `DATA_CLASS_DETECTORS`, `DEFAULT_CODE_MINUTES`, `isBrowserTool`, `isNavigateTool`, `registrableDomain`, `publicSuffix`, `normalHost`, `siteOf`, `addressKind`, `skeleton`, `mixedScript`, `intrinsicLookalike`, `listedLookalike`, `editDistance`, `newOutboundMemory`, `notePrompt`, `noteResult`, `notePending`, `parseOutboundMemory`, `sketchMemory`, `hashOf`, `OUTBOUND_CAPS`, `codesIn`, `credentialRefs`, `headerAddresses`, `mismatchedLinks`, `pageUrlIn`, `PUBLIC_SUFFIX_VERSION`, `PUBLIC_SUFFIX_RULES`, `CONFUSABLES_DATE`); `evals.CASE_KEYS` gains `outbound`, `evals.caseOutbound`, `evals.CASE_NOW`. Behaviour: `decide` asks (or denies, for the two combinations) on the outbound signals; every earlier `eval` row decides exactly as before. The post-tool handler records hashes of hosts, addresses and codes from untrusted results and the page a browser tool reports; the prompt handler records what the person typed; the Claude Code hook records the outbound asks of a call it asks about and treats them as approved when the call runs. Code that compares an `other` action with `deepEqual` must allow `leaves` (or compare `withoutContent(a)`).
- 0.19.0: added (nothing removed or renamed): the optional top-level `Bylaws.defer` (boolean; absent in `DEFAULT_BYLAWS`; `validateBylaws` refuses a non-boolean; `loosenings` and the user floor treat it as a flag a project can switch on, never off); the `defer` namespace (`deferStep`, `promptApprovals`, `isDeferrableRule`, `withoutDeferrable`, `heldReason`, `heldNotice`, `bindCall`, `actionHash`, `boundPaths`, `fileStates`, `sameFiles`, `queueRequest`, `readQueue`, `writeMarker`, `parseItem`, `codeHash`, `codeMatches`, `deferDir`, `pendingCommand`, `approveCommand`, `refuseCommand`, the constants `DEFER_DIR`, `DEFER_LIFETIME_MS`, `DEFER_PRUNE_AFTER_MS`, `DEFER_MAX_ITEMS`, `MAX_FILE_STATES`, `MAX_BOUND_WORDS`, `ID_RE`, `CODE_RE`, `PENDING_USAGE`, `APPROVE_USAGE`, `REFUSE_USAGE` and the types); from the Claude Code adapter `bindingArgs`, `withUserNotice`, `withDeferLines`. Behaviour: `runClaudeCodeHook` and `runClaudeCodeHookReviewed` hold a call whose verdict is `ask` and whose every objection is a deletion or document rule, under `unattended` or `defer: true` (a `deny` with the guard's rule id, a short reason and a `systemMessage` carrying the approval code), and let a call the person approved run once (rule `defer.granted`, nothing printed to the host but a `systemMessage`); `UserPromptSubmit` records `approve <code>` and may add a `systemMessage` and an `additionalContext` line; the self-protect guard asks on `openmorals approve`, `release` and `accept`, and on any subcommand run through `node`/`bun`/`deno`/`tsx`/`ts-node` with the package's built entry. `decide` and every `eval` row are unchanged. CLI: `openmorals pending`, `approve`, `refuse`.
- 0.18.0: added (nothing removed or renamed): the built-in `documentGuard` (in `BUILTIN_GUARDS`, rule ids `document.delete`, `document.empty`, `document.shrink`, `document.heading`, `document.unknown`, `document.unreadable`, `document.error`); `Bylaws.guards.document` (optional in the type, present in `DEFAULT_BYLAWS`; type `DocumentBylaws`), `defaultDocumentBylaws`, `DEFAULT_DOCUMENT_EXTENSIONS`, `DEFAULT_DOCUMENT_EXCLUDE`, `DEFAULT_SHRINK_PERCENT`, `DEFAULT_MIN_REMOVED_BYTES`, `DOCUMENT_TEXT_MAX_BYTES`, `countHeadings`, the type `DocumentRule`; on the `write` member of `Action` the optional `change` (type `WriteChange`, with `ReplaceEdit`); `Where.readFile` (type `FileProbe`; default `probeFile`, exported); in `src/inbound/outbound.ts` `replaceChange`, `replaceListChange`, `MAX_REPLACE_EDITS`; in the Codex patch module `patchChange` and `PatchFileContent.removed`; `destructiveCommandHit` in `src/guards/destructive.ts`; `evals.CASE_KEYS` gains `files` and `evals.caseFiles` builds a row's file table. Behaviour: `decide` now stats the paths a write or a delete, move, copy or redirect names (and reads at most 262,144 bytes of a document where headings or replace-all counts need it; no writes); a write that empties a file, a delete or move of a document out of the project, a share of a document over `shrink_percent` (and at least `min_removed_bytes`) removed, a heading removed, or a document write openmorals cannot judge, asks. `storedAction` and `withoutContent` drop `change` with `content`. Code that builds a `Where` by hand must add `readFile` (or use `makeWhere`); code that compares a `write` action with `deepEqual` must allow `change` (or compare `withoutContent(a)`).
- 0.17.0: added (nothing removed or renamed): in the `tests` namespace `failFirstCommand`, `judgeFailFirst`, `matchName`, `parseFailFirstSettings`, `classifyFailureText`, `FailFirstController`, the constants `ASSERTION_MARKERS`, `ERROR_MARKERS`, `FAIL_FIRST_EXIT`, `FAIL_FIRST_LIMITS`, `FAIL_FIRST_SETTINGS_FILE`, `FAIL_FIRST_DEFAULT_TIMEOUT_S`, `FAIL_FIRST_MAX_TIMEOUT_S`, `FAIL_FIRST_USAGE`, `RUN_GLOBS`, `TEMP_PREFIX`, `TESTS_COMPARE_USAGE`, `MAX_TEXT` and the types `FailureInfo`, `FailureKind`, `LoadError`, `BaseOutcome`, `HeadOutcome`, `FailFirstInput`, `FailFirstJudgement`, `FailFirstProblem`, `FailFirstRow`, `FailFirstDeps`, `FailFirstResult`, `FailFirstSettings`; optional `TestResult.failure`, `TestReport.loadErrors`, `ParseOptions.loadErrorsOnly` and `XmlElement.text`; `TESTS_USAGE` now holds both subcommands. Sandbox: `Bylaws.sandbox.write.protected_paths` (optional), `SandboxSection.write.protected_paths`, `PlanOptions.protectedFound` and `protectedLinked`, optional `SandboxPolicy.protectedGlobs`, `protectedFound` and `protectedAncestors`; `hostPlanInputs` takes an optional second argument (the protected globs); `SandboxCommandDeps.planInputs` receives them; exported `TEST_LOCK_PROTECTED_GLOBS`, `expandProtectedPaths`, `findProtectedPaths`, `globToSeatbeltRegex` (and in `sandbox/index` also `TEST_LOCK_SET`, `MAX_PROTECTED_PATHS`, `MAX_PROTECTED_FOUND`, `invalidBylawsError`). Behaviour: `planSandbox` given a `BylawsLoad` that is not ok returns `{ ok: false }` instead of a plan from the defaults. CLI: `openmorals tests fail-first`.
- 0.16.0: added (nothing removed or renamed): `RuleMatch.detector` (a detector name or a list) and `RuleMatch.network` (`true`); on the `other` member of `Action`, the optional `raw` (an `ActionText`: every key, string and number of the input, one per line, capped, NOT redacted, read only by detectors); `Bylaws.guards.taint.private_paths` (optional globs); `ruleCheck`, the types `RuleCheck`, `DetectorHit`, `RuleMeter` and `StepMeter`, `newRuleMeter`, `detectorTexts`, `hitNote`, `maskAction`, `MAX_CALL_CONTENT_STEPS`; `DETECTOR_NAMES`, `DETECTORS`, the types `DetectorName` and `DetectorInfo`, `detectCount`, `isDetectorName`, `luhnValid`, `ibanValid`, `ssnValid`, `nhsValid`, `reservedDomain`, `fictionalPhone`, `TEST_CARD_NUMBERS`, `IBAN_LENGTHS`, `LABEL_WINDOW`, `MAX_DETECTOR_HITS` (and in `src/rules/detectors.ts` `detectSpans`, `maskDetected`, `namedDetectors` for the adapters); in the `taint` namespace `actionReachesNetwork` and `privatePathGlob`; in the `inbound` namespace `rawText`. Optional new parameters: `ruleOutcome(..., meter?)`, `ContentPattern.search(text, maxSteps?, meter?)`, `describeAction(action, mask?)`, `recordAction`, `findCallEntry` and `recordOutcome` (`mask?`, the detectors whose hits are masked in what is stored). Behaviour: with no rule that names a detector every decision and every stored or audited text is unchanged; `validateBylaws` refuses an unknown detector, an empty list, `network: false` and a bad `private_paths` glob, with the reason; the floor walk compares `match.detector` and `match.network` per user rule id and keeps the user's `private_paths`; a decision's content rules share one step budget (`MAX_CALL_CONTENT_STEPS`). Code that compares an `other` action with `deepEqual` must allow the new field (or compare `withoutContent(a)`).
- 0.15.0: added (nothing removed or renamed): on the `write` member of `Action`, the optional `content` (an `ActionText`, capped like `args`, not redacted); `RuleMatch.content`; `ruleOutcome`, the type `RuleOutcome` (`'match' | 'cut' | 'steps'`), `actionTexts`, `compileContentPattern`, the types `ContentPattern` and `ContentPatternResult`, and the constants `MAX_CONTENT_PATTERN_CHARS`, `MAX_CONTENT_REPEAT`, `MAX_CONTENT_PROGRAM`, `MAX_CONTENT_STEPS`; in the `inbound` namespace nothing new is exported (`contentText` and `writeContent` live in `src/inbound/outbound.ts` for the adapters). Behaviour: every adapter's write mapping fills `content` from the host's documented field (docs/adapters.md, "Content rules"); `validateBylaws` accepts `match.content` and refuses a pattern the linear-time matcher cannot run, with the reason, under `rules[i].match.content`; `decide` reads `match.content` over a write's content and an `other` action's `args` and `message`, and when the text was cut or the search ran out of steps a deny rule fires as matched and an ask rule asks (same rule id, a reason that says so); `ruleMatches` is true in those cases too; `loosenings` and the project floor compare `match.content` per user rule id; `storedAction` and `withoutContent` drop write content. With no content rule every decision is unchanged. Code that compares a `write` action with `deepEqual` must allow the new field (or compare `withoutContent(a)`).
- 0.14.0: added (nothing removed or renamed): the type `ActionText` (`text`, `bytes`, `cut`) and, on the `other` member of `Action`, the optional `args` and `message`; in the `inbound` namespace `judgeAgentMessage`, `scanOutbound`, `contentAction`, `argsText`, `messageText`, `capText`, `withoutContent`, the constants `ACTION_TEXT_MAX_BYTES`, `ACTION_TEXT_MAX_DEPTH`, `ACTION_TEXT_MAX_VALUES`, `MESSAGE_TOOLS`, `SECRET_KEY` and the types `ContentHost`, `OutboundScan`, `OutboundOrigin`; `InboundOrigin` also takes `agent-message`; in the `diffClass` namespace `diffClassVerdictWith`, `formatDiffClass` and the type `DiffClassOutcome`. Behaviour: `toAction` and `toActions` (Claude Code) and `codexActions`, `geminiActions`, `opencodeToolActions` and `openclawToolActions` put `args` (and, for the tools in `MESSAGE_TOOLS`, `message`) on the `other` action; `openclawToolActions` also returns that `other` action after any lifted path or URL actions (before, it was dropped when one was lifted). Every hook scans `message` text with the inbound rules before the call: a finding writes an audit line after the call's own line and marks the session (`injected` or `untrusted`); the call's verdict is unchanged. `storedAction` drops `args` and `message`, so the session history and the audit line never hold them; no guard reads them. `redact()` gives the same output with a URL-credential pattern that no longer slows down on long runs of letters. Code that compares an `other` action with `deepEqual` must allow the new fields (or compare `withoutContent(a)`).
- 0.13.0: added (nothing removed or renamed): in the `diffClass` namespace, `diffClassCommandWith` (the command with merge settings supplied by the caller), `INTEGRITY_RULES`, `integrityReasons`, `notChecked`, `versions`, `literalShape`, the patterns `ASSERT_RE`, `SKIP_RE`, `EXIT_RE`, `EQUALITY_RE`, `SUPPRESSION_RE`, the lists `TEST_GLOBS`, `RUNNER_GLOBS`, `SNAPSHOT_GLOBS`, `ADR_GLOBS`, `MANIFESTS`, `CODE_EXTENSIONS` and the types `IntegrityRule`, `IntegrityContext`, `DiffClassSettings`; `ClassifyInput` gains the optional `declaredPaths`, `boundaryPaths`, `maxLines`, `maxFiles` and `settingsSource`; `DiffVerdict` gains `notChecked`; `ReasonSource` takes a second argument (an `IntegrityContext`; a one-argument source still fits); `MergeBylaws` gains the optional `boundary_paths` (validated by `validateBylaws`; `loosenings` and the user floor treat it as a protected list); `REASON_SOURCES` now holds the test-integrity source; diff-class case rows accept `paths`, `boundary_paths`, `max_lines`, `max_files` and `not_rule`. CLI: `diff-class --paths GLOB` (repeatable), `--max-lines N`, `--max-files N`; `--json` gains `notChecked`. Behaviour: test-integrity reasons (`integrity.*`) can only add review; a diff that met a switched-on class can now need review because of one; the `class.off` reason names the settings source the caller gave (default unchanged: "the user-level file").
- 0.12.0: added (nothing removed or renamed): the `diffClass` namespace (`diffClassCommand`, `classifyDiff`, `parseDiff`, `decodeDiff`, `pathDoubt`, `applyHunks`, `gitBlobHash`, `hashNames`, `folderReader`, `memoryReader`, `rebuild`, `checkCaseRows`, `checkBylaws`, `isCaseFile`, `scanAdded`, `exclusionsFor`, `isRootBylaws`, `compileGlob`, `firstMatch`, `globProblem`, `factsOf`, `parseSummary`, `recordReasons`, `reasonLines`, `formatVerdictText`, `formatVerdictJson`, the constants `DIFF_CLASS_EXIT`, `DIFF_CLASS_USAGE`, `EXCLUSIONS`, `REASON_SOURCES`, `CANNOT_SEE`, `CANNOT_SEE_REPRODUCED`, `ROOT_BYLAWS`, `SCAN_RULE_PREFIXES`, `MAX_DIFF_BYTES`, `MAX_DIFF_FILES`, `MAX_BASE_FILE_BYTES` and the types); `MergeBylaws`, `MergeClass`, `MERGE_CLASSES` and the optional `Bylaws.merge` (validated by `validateBylaws`; `loosenings` and the user floor treat `merge.review_free` as an exemption list and `merge.always_review` as a protected list); `evals.EvalCases.diffClass` and `evals.EvalReport.diffClass` (rows in a `*.cases.yaml` file headed `classifier: diff-class`). CLI: `openmorals diff-class`; `openmorals eval` prints a diff-class line and `--json` gains `diffClass`; `--guard diff-class` scores only those rows.
- 0.11.0: added (nothing removed or renamed): the `auditSample` namespace (`sampleCommand`, `planDraw`, `drawPicks`, `pickNumber`, `scanLog`, `rateState`, `tallySamples`, `findPick`, `readSampleEvent`, `drawData`, `parseSampleSettings`, the constants `DEFAULT_SAMPLE_SETTINGS`, `SAMPLE_BYS`, `SAMPLE_VERDICTS`, `SAMPLE_LIMITS`, `SAMPLE_METHOD`, `SAMPLE_RULES`, `SAMPLE_SESSION`, `SAMPLE_RATE_MAX`, `SAMPLE_READ_ALL_MAX`, `SAMPLE_SETTLE_MAX`, `SAMPLE_SETTINGS_FILE`, `SAMPLE_USAGE`, `SAMPLE_EMPTY_EXIT`, `SAMPLE_UNREADABLE_EXIT`, `SAMPLE_USAGE_EXIT` and the types); the type `AuditSampleData` and the optional `AuditFields.sample`, written by `chainAudit` and kept by `parseAuditLine` (a `sample` that is not an object makes the line an error). CLI: `openmorals audit sample`. Behaviour: self-protect asks for every `audit sample` form that writes, and applies its `openmorals` list to `npx`, `bunx`, `pnpx`, `npm`/`pnpm`/`yarn`/`bun` `exec`/`x`/`dlx` and `python -m openmorals` (more asks only).
- 0.10.0: added (nothing removed or renamed): the `tests` namespace (`parseTestReport`, `detectFormat`, `compareTests`, `parseApprovals`, `testsCommand`, `parseXml`, `relativeTo`, `isReportFormat`, `isLossKind`, the constants `REPORT_FORMATS`, `LOSS_KINDS`, `ID_SEPARATOR`, `APPROVAL_FILE`, `LIMITS`, `MAX_REPORT_BYTES`, `TESTS_USAGE`, `UNREADABLE_EXIT` and the types). CLI: `openmorals tests compare`. No engine or hook behaviour changed.
- 0.9.0: added (nothing removed or renamed): `packs.PACK_NAMES` gains `test-lock` (an add-on pack of ask rules); `evals.CASE_KEYS` gains `pack` (a case row judged under a shipped pack's file; `Case.bylaws` then holds that file's parsed YAML). CLI: `openmorals packs NAME` prints one pack's file. No engine or hook behaviour changed.
- 0.8.1: added (nothing removed or renamed): `toActions`, `decideCall`, `adapterVerdicts` and `isMcpTool` from the Claude Code adapter; `evals.Case` gains `actions` and `tool`. Behaviour: `runClaudeCodeHook` and `runClaudeCodeHookReviewed` judge a tool without its own mapping (every `mcp__` tool) as `other` plus the actions `argActions` lifts from its top-level path and URL arguments, and an `mcp__` tool named like a delete takes the `online-delete` decision as `adapter.mcp-delete`; the audit line names every action, joined by ` ; `. A mapped built-in tool is judged exactly as before. `scoreCases` and the case tests judge a row with `decideCall`.
- 0.8.0: added (nothing removed or renamed): `AuditRecord` is now `AuditRecordV1 | AuditRecordV2` (common fields `AuditFields`; v2 adds `seq`, `prev`, `ov` and the optional `bylaws`, `event`, `run`, `agent`); `AUDIT_GENESIS`, `ChainHead`, `AuditMeta`, `ChainedAudit`, `chainAudit`, `appendAuditText`, `auditLineHash`, `bylawsDigest`, `auditMeta`; `appendAuditForSession`; `verifyAudit`, `verifyAuditText`, `readSessionHeads`, `summarizeRun`, `summarizeRunText`, `formatVerify`, `formatRunSummary` and their types; `SessionMemory.chain` and `StoredHistoryEntry.asked` (optional), `findCallEntry`, `parseChain`; `ClaudeCodeHookInput.agent_id`; `PostToolEvent` and `PromptEvent` take optional `event` and `agent`. Behaviour: every hook writes version 2 lines chained per session file and keeps the chain head in the session file; a post-tool event for a call that was asked about writes an `ask.approved` line; `openmorals check` and an unreadable hook input chain under the session `unknown` (and so write its session file); `parseAuditLine` reads version 1 and 2 and rejects a version 2 line with a bad `seq` or `prev`. Code that switches on `record.v === 1` must also accept 2. `makeAuditRecord` and `appendAudit` are unchanged and still write unchained version 1 records, which `verify` reports as `unchained` after the chain began; use `appendAuditForSession` instead.
- 0.7.0: added (nothing removed or renamed): the `evals` namespace (`loadCases`, `loadCasesFrom`, `folderSource`, `embeddedCaseSource`, `defaultCasesDir`, `scoreCases`, `runEval`, `formatEvalText`, `formatEvalJson`, the constants `CASE_KEYS`, `CASE_HOME`, `CASE_CONFIG_DIR`, `CASE_CWD`, `MAX_CASE_FILE_BYTES`, `EVAL_REPETITIONS`, `EVAL_EXIT`, `EVAL_JSON_SCHEMA` and the types). Behaviour: none of the existing functions changed.
- 0.6.2: added (nothing removed or renamed): `decide` takes an optional fifth argument `where` (type `Where`), `GuardContext.where` (optional), `makeWhere`, `resolveLinks`, `pathExists`; `AuditReadResult.status` (type `AuditStatus`); `SessionMemory.unreadable` (optional) and `unreadableFindings`. Behaviour: `decide` reads the file system to resolve symbolic links (no writes); the self-protect guard covers the real config directory, the folders above it, paths inside arguments and paths reached through links; `loadSession` gives an unreadable or unparsable session file a tainted memory with `unreadable` set instead of a clean one; `readAudit` reports a missing file as `missing`, not as an empty log; `recordOutcome` keeps memory fields other than history and taint.
- 0.6.1: added (nothing removed or renamed): `keyEnvNameProblem` (next to `baseUrlProblem`), and `RULE_KEPT_BESIDE` and `isRuleKeptBeside` in `packs/compare` (not re-exported at the top level). Behaviour: `reviewer.api_key_env` must be 1-64 letters, digits and underscores, not starting with a digit, all upper case or all lower case, with no run of more than 24 characters between underscores, and left unchanged by the redactors; anything else is refused (the error names the setting, never the value), and `readKey` refuses it without reading the environment. `looseningNote` reports a project rule that shares an id with a user rule as `note bylaws.rule-kept-beside: ...` instead of `tried to loosen`; the `ignored` list is unchanged.
- 0.6.0: added (nothing removed or renamed): `ReviewerProviderName` also takes `anthropic-messages` (the new default), `openai-chat` and `gemini`; `ReviewerBylaws` gained optional `base_url`, `auth` and `compat` (type `ReviewerCompat`); `createOpenAIChatProvider`, `chatRequestBody`, `readChatResponse`, `createGeminiProvider`, `generateContentBody`, `readGenerateContentResponse`, `baseUrlProblem`, their option types and default constants; `reviewerProvider` takes an optional `fetch`, and `ReviewVerdictOptions` a `fetch`; `REVIEWER_DEFAULT_KEY_ENV`; `validateBylaws`, `parseBylaws` and `loadBylaws` take an optional `project` flag; the Anthropic client's `name` is `anthropic-messages`. `InboundBylaws.judge` (optional) and, in the `inbound` namespace, `handlePostToolJudged`, `JudgedRunOptions`, `flaggedSpan`, `judgeFrame`, `judgeKey`, `judgeSpan`, `JudgeOptions`, `JudgeResult` and the `JUDGE_*` constants; `callWithTimeout` is exported from the reviewer module; `runClaudeCodeHookReviewed` runs the judge on post-tool events when `guards.inbound.judge` is on. `guards.budget.cost` and `guards.budget.prices` (optional; types `ModelPrice`), `SessionState.cost` and `prevCost` (optional); `addCost`, `settleBudget`, `usageCounts`, `costOf`, `recordUsage` and their types; `codexAdapter.CODEX_EVENTS` and the install snippet include `PostModelRequest`. The `openclawAdapter` namespace (`runOpenclawHook`, `openclawToolActions`, `toOpenclawAnswer`, `installSnippet`, the plugin source functions and types); `AgentName` and `AGENT_NAMES` include `openclaw`; `installAgentHook(dir, 'openclaw')`. Behaviour: `countToolCall` and `addTokens` no longer move `prevTokens`; a judged call saves `settleBudget(state)`, so tokens reported between two calls are seen by the next (before, a soft token step reported between calls never asked). `effectiveBylaws`, `looseningNote`, `packs.tighten`, the type `Loosening` at the top level; optional `base` parameters on `validateBylaws`, `parseBylaws` and `loadBylaws`; `floorSource` and `ignored` on a valid `BylawsLoad`, `floor` on an invalid one. Behaviour: `resolveBylaws` treats the user-level file (else the defaults) as a floor that a project file can only tighten; looser project settings are dropped, listed in `ignored`, noted in every verdict's reason (`note bylaws.loosening-ignored: ...`) and printed by `check` and `validate` on stderr. The reviewer's provider, model, key variable, timeout and switch, and `guards.inbound.notify`, are read from the user-level file only. An invalid project file fails closed on the user floor instead of the defaults.
- 0.5.0: added (nothing removed or renamed): `guards.inbound` in `Bylaws` (type `InboundBylaws`: `enabled`, `decision`, `notify`, `max_bytes`; constants `INBOUND_MAX_BYTES_DEFAULT`, `INBOUND_MAX_BYTES_MIN`, `INBOUND_MAX_BYTES_MAX`) and the schema; the `inbound` namespace (`scanInbound`, `stripInvisible`, `textOfResult`, `judgeToolResult`, `judgePrompt`, `handlePostTool`, `handlePrompt`, `safeToolName`, `auditReason`, `INBOUND_SCAN_DEFAULT_MAX_BYTES` and the types); `toClaudeInboundOutput` and `InboundHookEvent`; `HookEvent` and `ALL_HOOK_EVENTS` include `UserPromptSubmit`; `ClaudeCodeHookInput` gained `tool_response` and `prompt`; the taint state gained an optional `injectedCount`, the event `{ type: 'injected', detail }` and the source `inbound-content`; `codexAdapter.installSnippet()` and `geminiCliAdapter.installSnippet()` carry three events (`CODEX_EVENTS`, `GEMINI_EVENTS`); `opencodeAdapter.toOpencodeInboundAnswer` and `OpencodeAnswer.notice`. Behaviour: the taint judge asks with `taint.injected-content` before a network or private-data step once hidden instructions were found in the session; `runClaudeCodeHook` answers `UserPromptSubmit` and scans `PostToolUse` results; `runCodexHook`, `runGeminiHook` and `runOpencodeHook` handle their post-tool and prompt events; `packs.loosenings` compares `allow_targets` with the engine's matcher and reports `budget.*.step` and `guards.inbound`; `initProject` installs `UserPromptSubmit`. Code that builds a `Bylaws` object by hand must now add `guards.inbound` (copy it from `DEFAULT_BYLAWS`).
- 0.4.0: added (nothing removed or renamed): `packs.embeddedPacks()` and the type `EmbeddedPacks` (the packs built into a single executable, or `null` outside one). Behaviour: inside the single-file binary, `packs.listPacks()`, `packs.readPackText()` and `packs.loadPack()` called without `dir` read the packs embedded in the binary; their `file` is `(built in)/packs/<name>.yaml`.
- 0.3.1: no signature changed. Behaviour: on `platform: 'win32'` (the default on Windows), `runCodexHook`, `runGeminiHook` and `runOpencodeHook` read a shell command as PowerShell, POSIX shell and cmd.exe and keep the strictest verdict; the destructive guard reads a PowerShell `rm` as the POSIX `rm` too.
- 0.3.0: added (nothing removed or renamed): `normalizeAllowTarget`, `matchesAllowTarget` and `isSafeAllowTarget` (the destructive guard's own allow-target functions) and `hasOpenMoralsHook`; the `codexAdapter`, `geminiCliAdapter` and `opencodeAdapter` namespaces, `installAgentHook`, `AGENT_NAMES`, `isAgentName`, `opencodeCommand`, `AGENT_FOLLOW_UP`; `AuditRecord.source` may also be `codex`, `gemini-cli` or `opencode`. Behaviour: the self-protect guard also covers the Codex, Gemini CLI and opencode hook and plugin files. `sandbox` in `Bylaws` (type `SandboxBylaws`) and the schema; the sandbox exports (`planSandbox`, `runSandboxed`, `sandboxCommand`, `planForProject`, `formatPlanText`, `hostPlanInputs`, `detectSandboxTool`, `validateSandboxSection`, `SANDBOX_REFUSED_EXIT` and the types); `packs.loosenings` reports extra sandbox hosts, extra writable paths and dropped read-denied paths. `reviewer` in `Bylaws` (types `ReviewerBylaws`, `ReviewerProviderName`; constants `REVIEWER_TIMEOUT_MIN_MS`, `REVIEWER_TIMEOUT_MAX_MS`) and the schema; `runClaudeCodeHookReviewed` and `ReviewedHookOptions`; the reviewer exports (`reviewAction`, `reviewVerdict`, `reviewerProvider`, `applyReview`, `createAnthropicProvider`, `createFakeProvider`, `parseReviewReply`, `buildReviewPrompt`, `DEFAULT_REVIEW_MODEL`, `DRY_RUN_REPLY`, `REVIEW_VERDICTS` and the types). `packs.loosenings` also reports `reviewer.enabled` switched off and a softer `reviewer.on_escalate`. Behaviour: `openmorals hook claude-code` now goes through `runClaudeCodeHookReviewed` (identical output while `reviewer.enabled` is false). Code that builds a `Bylaws` object by hand must now add `reviewer` and `sandbox` (copy them from `DEFAULT_BYLAWS`); a loaded `Bylaws` always has them.
- 0.2.0: added (nothing removed or renamed): `guards.loop` and `guards.taint` in `Bylaws` and the schema; session memory (`loadSession`, `saveSession`, `SessionMemory`, `sessionFindings`, `combineVerdict`, `recordAction`, `recordOutcome`, `taintContext`, `parseMemory`, `parseTaint`, `EMPTY_MEMORY`, `HISTORY_KEEP`); `unattendedVerdict`, `isUnattended`; `NETWORK_COMMANDS`, `reachesNetwork`; `ClaudeCodeHookInput` gained `tool_use_id`, `error`, `is_interrupt`; `runClaudeCodeHook` takes `unattended`; `POST_EVENTS`; `mergeClaudeSettings` takes an optional `events` list (default `['PreToolUse']`, unchanged); `initProject` takes `bylawsText` and `hookEvents` and installs all three hook events by default; the install scanner exports; the `undo`, `guidance`, `loop`, `taint` and `packs` namespaces. Behaviour: in cmd and PowerShell, `timeout` is a command, not a wrapper; the secrets guard uses the shared network list (so `git push`, `npm publish` and cloud CLIs count as network); destructive delete reasons name `openmorals trash`.
- 0.1.0 (initial): first published shape. Any later change to a signature below is listed here, newest first.
- 0.1.0, same day: the parser also unwraps ssh, docker/kubectl exec, wsl, same-line aliases and interpreter one-liners (behaviour only; no signature changed).

## Types

```ts
type Decision = 'allow' | 'ask' | 'deny';
const DECISIONS: readonly Decision[];                 // ['allow', 'ask', 'deny']
function decisionRank(d: Decision): number;           // allow 0, ask 1, deny 2
function strictest(a: Decision, b: Decision): Decision;
function isDecision(v: unknown): v is Decision;

type ShellKind = 'posix' | 'powershell' | 'cmd';

type Action =
  | { kind: 'exec'; command: string; shell: ShellKind; tool: string }
  | { kind: 'read'; path: string; tool: string }
  | { kind: 'write'; path: string; tool: string; content?: ActionText; change?: WriteChange }   // content: 0.15.0; change: 0.18.0
  | { kind: 'fetch'; url: string; tool: string }
  | { kind: 'other'; tool: string; args?: ActionText; message?: ActionText; raw?: ActionText; leaves?: readonly ArgLeaf[] };   // raw: 0.16.0; leaves: 0.20.0

interface ArgLeaf { path: readonly string[]; value: string }   // 0.20.0: one input value and the keys leading to it, unredacted; read by the outbound guard only, never stored

interface ActionText { text: string; bytes: number; cut: boolean; redactedBytes?: number }   // redactedBytes: message text only (0.38.0), the size after redaction, before the cut
type WriteChange =                                    // 0.18.0: what a write does to the file already there; read by the document guard only, never stored
  | { kind: 'whole' }                                 //   content is the whole new file (Write, write_file, opencode/OpenClaw write, a patch's Add File)
  | { kind: 'replace'; edits: ReplaceEdit[] }         //   Edit / MultiEdit, Gemini replace, opencode edit / multiedit
  | { kind: 'lines'; removed: ActionText }            //   a patch's Update File: its `-` lines; content holds its `+` lines
  | { kind: 'delete' };                               //   a patch's Delete File
interface ReplaceEdit { old: ActionText; new: ActionText; all: boolean }   // all: replace_all / allow_multiple / replaceAll
//   0.14.0. `args`: the call's arguments as compact JSON, every string value through redact() and a value under a
//   secret-named key replaced by [REDACTED], nested objects walked to depth 8, at most 2,000 values. `message`: the text
//   the call hands to another agent (see MESSAGE_TOOLS). Both capped at ACTION_TEXT_MAX_BYTES (262144 UTF-8 bytes); over
//   it the first and last halves are kept, `cut` is true and `bytes` is the size before redaction and the cut. Neither is
//   written to the audit log or the session history, and no guard reads them; content rules do (0.15.0), after redaction.
//   0.15.0. `content` on a write: what the write puts in the file, from the host's documented field, capped the same way
//   but NOT redacted (a content rule must see a key being written). Never written to the audit log or the session history.
//   0.16.0. `raw` on `other`: every key, string and number of the input, one per line, capped the same way, NOT redacted,
//   cut when the walk stopped early. Read only by detectors; never stored, never put in a reason.

interface Verdict { decision: Decision; rule: string; reason: string }

interface SessionState { toolCalls: number; tokens: number; prevTokens: number }
const EMPTY_STATE: SessionState;                      // all zeros, frozen

interface Limit { soft: number; hard: number; step: number }   // 0 switches a check off

type RuleDecision = 'ask' | 'deny';
interface RuleMatch { tool?: string; command?: string; path?: string; content?: string; detector?: string | string[]; network?: true }
//   tool, command, path, content: case-insensitive regex sources (content: 0.15.0, flags im, linear-time matcher).
//   detector (0.16.0): one of DETECTOR_NAMES or a list; network (0.16.0): only actions that reach the network.
interface Rule { id: string; match: RuleMatch; decision: RuleDecision; reason: string; hard: boolean }

interface Bylaws {
  version: 1;
  guards: {
    destructive: { decision: Decision; allow_targets: string[] };
    'online-delete': { decision: Decision };
    secrets: { read: Decision; write: Decision; send: Decision; hard: boolean };
    'self-protect': { decision: Decision };
    budget: { tool_calls: Limit; tokens: Limit };
    loop: { decision: Decision };
    taint: { decision: Decision; trusted_hosts: string[]; private_paths?: string[] };   // private_paths: 0.16.0
  };
  rules: Rule[];
  audit: { enabled: boolean };
  reviewer: ReviewerBylaws;
  sandbox: SandboxBylaws;
  guidance?: { first_activity: boolean };   // 0.29.0: user-level only; absent = off (other optional keys: see Changes)
}

interface SandboxBylaws { network: { allow_hosts: string[] }; write: { allow: string[] }; read: { deny: string[] } }

type ReviewerProviderName = 'anthropic' | 'anthropic-messages' | 'openai-chat' | 'gemini' | 'fake';
interface ReviewerCompat { token_param?: 'max_tokens' | 'max_completion_tokens'; system_role?: 'system' | 'developer' }
interface ReviewerBylaws { enabled: boolean; provider: ReviewerProviderName; model: string; api_key_env: string; timeout_ms: number; on_escalate: 'ask' | 'deny'; base_url?: string; auth?: 'key' | 'none'; compat?: ReviewerCompat }

interface Loosening { field: string; candidate: string; baseline: string }

type BylawsLoad =
  | { ok: true; bylaws: Bylaws; source: string; floorSource?: string; ignored?: Loosening[] }
  | { ok: false; error: string; source: string; floor?: Bylaws };
```

A loaded `Bylaws` is always complete: every field the file leaves out is filled from `DEFAULT_BYLAWS`.

## Engine

```ts
function decide(action: Action, bylaws: Bylaws | BylawsLoad, state: SessionState, guards?: readonly Guard[], where?: Partial<Where>): Verdict;
const BUILTIN_GUARDS: readonly Guard[];               // destructive, online-delete, secrets, self-protect, budget, document (0.18.0)
function ruleMatches(rule: Rule, action: Action, parsed: ParsedCommand | null): boolean;   // true when ruleOutcome is not null
type RuleOutcome = 'match' | 'cut' | 'steps';         // 0.15.0
function ruleOutcome(rule: Rule, action: Action, parsed: ParsedCommand | null): RuleOutcome | null;
//   'cut': every other field matched, the content pattern did not match the kept text, and the text was cut at the cap;
//   'steps': the same, but the search ran out of MAX_CONTENT_STEPS. decide() fails closed on both: a deny rule denies,
//   an ask rule asks, and the reason says the content could not be checked whole.
function actionTexts(action: Action): ActionText[];  // 0.15.0: what a content rule reads (write content; other args, message)
function ruleCheck(rule: Rule, action: Action, parsed: ParsedCommand | null, meter?: RuleMeter): RuleCheck;   // 0.16.0
interface RuleCheck { outcome: RuleOutcome | null; hits: DetectorHit[] }   // hits: detectors that found something, with counts
interface DetectorHit { detector: DetectorName; count: number }
interface RuleMeter { steps: number; found: Map<ActionText, Map<DetectorName, number>> }   // shared by one decision's rules
function newRuleMeter(): RuleMeter;
const MAX_CALL_CONTENT_STEPS: number;                 // 40,000,000: content-pattern steps of one decision, all rules together
function detectorTexts(action: Action): ActionText[]; // 0.16.0: write content, command, URL, other raw (else args, message)
function hitNote(hits: readonly DetectorHit[]): string;   // " (found by card-number: 2)": names and counts only
function maskAction(action: Action, mask: readonly DetectorName[]): Action;   // command, path or URL with hits masked

type DetectorName = 'secret-token' | 'card-number' | 'iban' | 'us-ssn' | 'nhs-number' | 'email' | 'phone-e164' | 'hl7-msh' | 'fhir-patient';
const DETECTOR_NAMES: readonly DetectorName[];
const DETECTORS: readonly DetectorInfo[];             // { name, fires, doesNotFire, misses }
function detectCount(name: DetectorName, text: string): number;   // at most MAX_DETECTOR_HITS (1000); linear in the text
function isDetectorName(v: unknown): v is DetectorName;
function luhnValid(digits: string): boolean;
function ibanValid(compact: string): boolean;         // country length from IBAN_LENGTHS, then mod-97 == 1
function ssnValid(nineDigits: string): boolean;       // area not 000/666/900-999, group not 00, serial not 0000
function nhsValid(tenDigits: string): boolean;        // modulus 11, weights 10..2
function reservedDomain(domain: string): boolean;     // RFC 2606 / 6761 names
function fictionalPhone(digits: string): boolean;     // NANP 555-01xx, UK drama ranges
const TEST_CARD_NUMBERS: ReadonlySet<string>;         // published test card numbers that never fire
const IBAN_LENGTHS: Readonly<Record<string, number>>;
const LABEL_WINDOW: number;                           // 40: characters before a bare SSN or NHS number searched for its label
const MAX_DETECTOR_HITS: number;                      // 1000
function compileContentPattern(source: string): ContentPatternResult;   // 0.15.0
type ContentPatternResult = { ok: true; pattern: ContentPattern } | { ok: false; error: string };
interface ContentPattern { readonly source: string; search(text: string, maxSteps?: number, meter?: StepMeter): boolean | null }   // null: out of steps; meter (0.16.0) adds the steps taken
interface StepMeter { steps: number }
const MAX_CONTENT_PATTERN_CHARS: number;              // 1024
const MAX_CONTENT_REPEAT: number;                     // 1000, the largest {n,m}
const MAX_CONTENT_PROGRAM: number;                    // 8192 steps once repeats are expanded
const MAX_CONTENT_STEPS: number;                      // 10,000,000 per search
function describeAction(action: Action, mask?: readonly DetectorName[]): string;   // command text, or "<tool> <path|url>"; mask (0.16.0): hits replaced by [<detector>]

interface Finding { decision: Decision; rule: string; reason: string }
interface GuardContext { action: Action; parsed: ParsedCommand | null; bylaws: Bylaws; state: SessionState; where?: Where }
interface Guard { id: string; isHard(bylaws: Bylaws): boolean; evaluate(ctx: GuardContext): Finding[] }
//   ctx.bylaws is frozen: in strict-mode code (every ES module) a write to it throws and fails closed as `<id>.error`; in sloppy mode it is ignored
interface Where {                                     // 0.6.2
  configDir: string;                                  // the real config directory; default configDir() (so OPENMORALS_HOME counts)
  cwd: string;                                        // relative paths start here; default process.cwd()
  home: string;                                       // for ~ and $HOME; default os.homedir()
  vars: Readonly<Record<string, string>>;             // lower-case folder variables: home, userprofile, appdata, xdg_config_home, openmorals_home
  realpath: (p: string) => string;                    // default resolveLinks
  exists: (p: string) => boolean;                     // default pathExists
  readFile: (p: string, maxText: number) => FileProbe; // 0.18.0, default probeFile: a stat, and the text when maxText > 0 and the file is no larger
  volume?: (p: string) => number | null;              // 0.21.0, default volumeOf: the device a path is on (one stat), null when unknown
  outbound?: OutboundView;                             // 0.20.0: the session's outbound memory and the time; absent: judged from the action alone
}
type FileProbe = { kind: 'missing' } | { kind: 'other' } | { kind: 'error'; error: string } | { kind: 'file'; bytes: number; text?: string };
function probeFile(p: string, maxText: number): FileProbe;   // reads at most maxText + 1 bytes; never writes
function makeWhere(over?: Partial<Where>, env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform): Where;
function resolveLinks(p: string): string;             // resolves symbolic links; a missing tail is appended to its deepest existing folder
function pathExists(p: string): boolean;
```

`where` (0.6.2) tells the self-protect guard which config directory is the real one and where relative paths start; a host adapter passes the config directory and working directory it was given. Anything left out comes from the process.

`decide` writes nothing and never throws. Since 0.6.2 it reads the file system to resolve symbolic links in the paths an action names (lstat, realpath, readlink); pass `realpath` and `exists` in `where` to keep it from touching the disk. The strictest finding wins (deny > ask > allow; the first one wins a tie).
It fails closed:
- `bylaws` with `ok: false`: the defaults are used and the result is at least `ask` (rule `bylaws.invalid` when nothing else fired).
- A guard that throws gives `ask` (rule `<guard>.error`), or `deny` when `guard.isHard(bylaws)` is true (the secrets guard when `guards.secrets.hard`) or itself throws.
- A custom rule that throws gives `ask`, or `deny` when the rule has `hard: true` (rule `rules.<id>.error`).
- A command the parser cannot see through (computed command name, a shell fed from a pipe it cannot read, undecodable `-EncodedCommand`, nesting deeper than 8) gives `ask` (rule `parser.opaque`).
- Any other internal error gives `ask` (rule `engine.error`).

`allow` comes back with rule `none`. Rule ids are `<guard>.<check>` (for example `destructive.recursive-delete`, `destructive.git-force-push`, `destructive.sql-drop`, `online-delete.cloud-delete`, `secrets.send`, `budget.tool_calls.hard`) or `rules.<id>` for custom rules.

`state` is the session's count INCLUDING the call being judged. The budget guard asks when a count first passes `soft` (and again each `step` above it), and denies at or above `hard`.

### What a library check is not

A library call is advice to the program that makes it. That program decides whether to call, and whether to obey. Nothing here stops a program, or an agent, that never calls openmorals or ignores what it says. The hooks are what make a host wait for the answer; see [docs/adapters.md](docs/adapters.md).

- `decide` judges with the policy it is given and reads no bylaws file. A `Bylaws` object, or a load from `loadBylaws(file)`, is used as it is: your user-level file is not applied. Only a load from `resolveBylaws(cwd)` carries it.
- `decide` with your own `guards` list runs only those guards. With an empty list and no rules it allows every command it can read (rule `none`). A command it cannot read (rule `parser.opaque`, such as `eval "$x"`), a parse error, or invalid bylaws (`bylaws.invalid`) still asks. It is a building block, not the guard the hooks run.
- `decide` keeps no session. It counts nothing, remembers nothing between calls and writes no audit line; the budget, the session marks and the audit log come from the hooks.
- `guardCall` (Preview, 0.43.0) does apply your user file and keeps the session, but it is still advice: it judges what your program shows it, when your program calls it, and your program decides what to do with the answer. See [guardCall](#guardcall-preview-0430).
- `openmorals check --bylaws FILE`, and Python `check(command, bylaws=FILE)`, judge against that file alone; your user-level file is not applied. Without `--bylaws`, `check` uses `resolveBylaws` from the working folder. Either way `check` judges one command line with an empty session.
- A test fails the build if any openmorals source file outside the optional reviewer makes a network call, or if a file not on its list starts other programs (`test/no-network.test.ts`). It reads the TypeScript sources and the Python files the pip package ships. It does not scan the `yaml` dependency's code, what a program started from a listed file does (`sandbox run` runs the command you give it; a new program started inside a listed file shows only in that file's diff), or a call built so that no source line names it.

## Bylaws

```ts
const BYLAWS_FILENAMES: readonly ['openmorals.yaml', 'openmorals.yml'];
const DEFAULT_BYLAWS: Bylaws;
const DEFAULT_BYLAWS_YAML: string;                    // the commented file `openmorals init` writes
function cloneBylaws(b: Bylaws): Bylaws;
function validateBylaws(raw: unknown, source?: string, base?: Bylaws): BylawsLoad;   // raw = parsed YAML/JSON value; null/undefined = base; omitted settings come from base (default DEFAULT_BYLAWS)
function parseBylaws(text: string, source?: string, base?: Bylaws): BylawsLoad;      // YAML text
function loadBylaws(file: string, base?: Bylaws): BylawsLoad;
function findBylaws(startDir: string): string | null;                 // walks up from startDir to the root
function resolveBylaws(cwd: string, env?: NodeJS.ProcessEnv): BylawsLoad;  // the user floor (<configDir>/openmorals.yaml, else defaults) tightened by the nearest project file; see below
function effectiveBylaws(load: BylawsLoad): Bylaws;   // the bylaws, else the floor an invalid load carries, else DEFAULT_BYLAWS
function looseningNote(load: BylawsLoad): string | null;  // the 'note bylaws.loosening-ignored: ...' text decide() appends, or null
function overFloor(project: BylawsLoad, floor: Bylaws, floorSource: string): BylawsLoad;  // 0.23.0: a project load (read with base = floor) merged onto the floor as resolveBylaws does
function stringifyBylaws(b: Bylaws): string;          // YAML
function compileRuleRegex(source: string, flags?: string): RegExp;   // new RegExp(source, flags ?? 'i'), kept and shared (frozen) unless flags has g or y; see Changes
```

**The user floor (0.6.0).** `resolveBylaws` loads the user-level file first (or the defaults when there is none) and reads the nearest project file on top of it, with settings the project file does not mention taken from the user file. Then `packs.tighten(project, floor)` keeps every project setting that is at least as strict and replaces every looser one with the floor's value: a decision by `decisionRank`; a `Limit` by lower `soft`/`hard`/`step`, with `0` (off) the loosest; `hard: true`, `audit.enabled`, `guards.inbound.enabled` and `reviewer.enabled` over `false`; `guards.inbound.max_bytes` higher; exemption lists (`destructive.allow_targets`, `taint.trusted_hosts`, `sandbox.network.allow_hosts`, `sandbox.write.allow`, and since 0.18.0 `document.exclude`) may only lose entries; protected lists (`sandbox.read.deny`, since 0.18.0 `document.extensions`, and since 0.23.0 `protect`, whose additions a project file makes go to `project_protect`) may only gain them; `document.shrink_percent` and `document.min_removed_bytes` may only go down; the user's rules are kept as written and the project's are added beside them. `reviewer.provider`, `model`, `api_key_env`, `timeout_ms` and `enabled`, `guards.inbound.notify` and `guards.inbound.judge`, come from the user file only. The dropped settings are on the load as `ignored`, with `floorSource` naming the user file. `packs.loosenings` uses the same walk, so the two cannot disagree. An invalid file gives `ok: false` with `floor`: the strictest policy that could still be read. Since 0.25.0 a file whose only errors are in `principles:` or `disclaimer:` carries `keptRest: true`, and its `floor` is the rest of that file held at least as strict as what it was read over.

### `openmorals.yaml` schema (version 1)

Validation is strict: an unknown key, a wrong type or a bad regular expression makes the whole file invalid, with every error listed as `path: message` joined by `; `.

| key | type | default |
|---|---|---|
| `version` | `1` (required) | |
| `guards.destructive.decision` | allow/ask/deny | ask |
| `guards.destructive.allow_targets` | string[]: plain relative names deletable without asking (no `..`, `~`, absolute paths or wildcards; checked per target) | [] |
| `guards.online-delete.decision` | allow/ask/deny | ask |
| `guards.secrets.read` / `.write` / `.send` | allow/ask/deny | ask / ask / deny |
| `guards.secrets.hard` | boolean | true |
| `guards.self-protect.decision` | allow/ask/deny | ask |
| `guards.unknown-tools.decision` | allow/ask/deny: a tool name not on the host's documented list and not an MCP tool (Claude Code, Codex CLI, Gemini CLI; 0.41.0); a project file can only raise it | ask (section absent) |
| `guards.unknown-tools.allow` | string[]: tool names that pass without the ask; a project file may list only names the user-level file allows | [] |
| `guards.budget.tool_calls` | `{soft, hard, step}` whole numbers ≥ 0, soft ≤ hard | 400 / 1500 / 100 |
| `guards.budget.tokens` | same | 2000000 / 5000000 / 500000 |
| `guards.budget.transcript` | boolean; Claude Code only: read token usage from its session log (0.36.0); `false` is honoured in the user-level file only | true |
| `guards.budget.agent_tool_calls` | `{soft, hard, step}`: tool calls by one sub-agent (0.36.0, Claude Code) | 0 / 0 / 100 (off) |
| `guards.budget.spawns` | `{soft, hard, step}`: runs of sub-agents per session; sub-agents started together are one run (0.36.0, Claude Code) | 25 / 0 / 25 |
| `guards.budget.fanout` | whole number 0 to 1000: the most sub-agents one batch may start before an ask; 0 = off (0.36.0, Claude Code) | 10 |
| `guards.loop.decision` | allow/ask/deny: what a detected loop gets (the same command 4 times, 6 polling steps or 5 near-identical steps with no file written in between, or a command that already failed 3 times with the same error). `allow` switches the detector off | ask |
| `guards.taint.decision` | allow/ask/deny: what a step gets when untrusted content has entered the session, private data is involved and the step reaches the network (Rule of Two). `allow` switches it off | ask |
| `guards.taint.trusted_hosts` | string[]: host names whose pages do not count as untrusted; `docs.example.com` is exact, `.example.com` covers subdomains | [] |
| `guards.taint.private_paths` | string[] (0.16.0), at most 200 globs in the `merge.always_review` grammar: files that hold private data; reading one or naming it in a command marks the session as having touched private data (Rule of Two). A project file can add entries, never drop the user's | absent |
| `guards.inbound.enabled` | boolean: scan tool results, fetched pages and prompts for hidden instructions | true |
| `guards.inbound.decision` | allow/ask/deny: what hidden characters in a submitted prompt get (ask warns the user, deny blocks the message). A tool result is never blocked | ask |
| `guards.inbound.notify` | boolean: also send a short fixed notice to the model (and the user) for each finding in a tool result. Off: findings taint the session and are audited silently | false |
| `guards.inbound.max_bytes` | whole number, 4096 to 8388608: most bytes of one result or prompt scanned (the first and last halves) | 262144 |
| `guards.budget.cost` | `{ soft, hard, step }` in hundredths of the price table's currency; counts only models in `prices`; 0 = off | 0 / 0 / 100 |
| `guards.budget.prices` | user-level file only: model id (as the host reports it) to `{ input, output }` per million tokens, at most 200 models | {} |
| `guards.document.decision` | allow/ask/deny (0.18.0): what a document delete, an emptied file, a sharp shrink, a removed heading or a write the guard cannot judge gets; allow switches the guard off. Since 0.22.0 a document delete the trash can take is the delete guard's refusal whatever this says, and a document delete or temp move asked about takes the stricter of this and `guards.delete.decision` | ask |
| `guards.document.shrink_percent` | whole number 1 to 100: a write that leaves a document smaller by more than this share of its size asks. A project file may lower it | 25 |
| `guards.document.min_removed_bytes` | whole number 0 to 1048576: a smaller removal never counts as a sharp shrink (emptying a file always asks). A project file may lower it | 512 |
| `guards.document.extensions` | string[], at most 200, lower case without the dot: what makes a file a document. A project file can add entries, never drop the user's | md, markdown, mdx, txt, text, rst, adoc, asciidoc, org, tex, rtf, doc, docx, odt, pages, pdf, xls, xlsx, ods, numbers, ppt, pptx, odp, key |
| `guards.document.exclude` | string[], at most 200 globs in the `merge.always_review` grammar (a name with no `/` matches at any depth): files the guard leaves alone. A project file can drop entries, never add one | node_modules, vendor, dist, build, target, coverage, .git, .venv |
| `guards.inbound.judge` | boolean, user-level file only: send the lines a weak finding in a tool result flagged (at most 1,000 characters, redacted, cached by hash) to the reviewer's provider; its escalate (or a failure) marks the session as injected, its no-objection changes nothing (Claude Code hook only) | false |
| `rules[]` | `{id, match: {tool?, command?, path?, content?, detector?, network?}, decision: ask\|deny, reason?, hard?}` (`content`: 0.15.0; `detector`, `network: true`: 0.16.0) | [] |
| `audit.enabled` | boolean | true |
| `reviewer.enabled` | boolean: ask a second model about every `ask` in the Claude Code hook (sends redacted action text to the provider) | false |
| `reviewer.provider` | `anthropic-messages` (`anthropic` is the 0.3 name), `openai-chat`, `gemini`, or `fake` (a dry run: sends nothing, always "no objection"). User-level file only | anthropic-messages |
| `reviewer.model` | model id, 1-128 of `A-Za-z0-9._:@/-`; required with `openai-chat` and `gemini`. User-level file only | claude-haiku-5-5 |
| `reviewer.api_key_env` | the NAME of the environment variable holding the key (never the key): 1-64 letters, digits and underscores, all upper case or all lower case, no run over 24 characters between underscores, nothing the redactors take for a key; when a file names a provider but not this, the provider's own variable (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`). User-level file only | ANTHROPIC_API_KEY |
| `reviewer.base_url` | where requests go: https, or http only to localhost, 127.0.0.0/8 or [::1]; no user name, password, query or fragment. User-level file only | the protocol's public endpoint |
| `reviewer.auth` | `key` or `none` (send no key, for a local server; not valid for anthropic-messages at call time). User-level file only | key |
| `reviewer.compat` | openai-chat only: `token_param` (`max_tokens` or `max_completion_tokens`), `system_role` (`system` or `developer`). User-level file only | max_tokens, system |
| `reviewer.timeout_ms` | whole number, 100 to 25000 (below the hook's 30-second timeout) | 8000 |
| `reviewer.on_escalate` | ask/deny: what a model's `escalate` does; `allow` is rejected | ask |
| `sandbox.network.allow_hosts` | string[]: host names or `*.example.com` (no IP addresses, URLs or bare `*`); empty = network off. Carried only in the srt settings: sandbox-exec and bubblewrap keep the network off whatever it says | [] |
| `sandbox.write.allow` | string[]: extra writable paths, absolute, `~/` or project-relative | [] |
| `sandbox.write.protected_paths` | string[] (0.17.0, user-level file only; a project file's value is replaced and reported): path globs from the project root (the `merge.always_review` grammar) or `test-lock`, read-only inside the sandbox. macOS: Seatbelt regexes plus the parent folders of paths found now; Linux: only the paths found now; Windows: plan text only | (absent) |
| `sandbox.read.deny` | string[]: extra paths the command may not read | [] |
| `guards.outbound.credential` | allow/ask/deny (0.20.0): a password, passcode or one-time code typed into a site not in `sites`, an unknown page or a page opened from a link in untrusted output; a password or token inside a URL | ask |
| `guards.outbound.lookalike` | allow/ask/deny (0.20.0): a destination that looks like one of `sites` (or, since 0.23.0, `protect`), a mixed-script or ASCII-posing name, `name@host` in a URL | ask |
| `guards.outbound.ip_host` | allow/ask/deny (0.20.0): a public IP address as a URL's host | ask |
| `guards.outbound.dangerous_target` | allow/ask/deny (0.20.0): `javascript:`, `data:`, `vbscript:` (and `file:` in a browser tool) URLs, executable and macro-document downloads, the link-local address, a private address from untrusted output | ask |
| `guards.outbound.link_mismatch` | allow/ask/deny (0.20.0): a link whose shown text named another site, followed or sent | ask |
| `guards.outbound.recipient` | allow/ask/deny (0.20.0): a blind copy, a new outside recipient on a reply or forward, an address seen only inside untrusted output | ask |
| `guards.outbound.lookalike_credential` | ask/deny (0.20.0; `allow` is refused): a password or code typed into a look-alike of one of `sites` (or, since 0.23.0, `protect`) | deny |
| `guards.outbound.code_relay` | ask/deny (0.20.0; `allow` is refused): a one-time code from a message typed into a site that message did not name | deny |
| `guards.outbound.code_minutes` | whole number 1 to 60 (0.20.0): how long a code seen in a message is remembered. A project file may raise it | 10 |
| `sites` | string[] (0.20.0), at most 200 host names with a dot (no scheme, path, wildcard or IP; a name covers the names under it): your own sites: a password, code or recipient there goes without an ask, and their look-alikes are judged. User-level file only; a project file's value is ignored and reported. See [docs/outbound.md](docs/outbound.md) | absent (none) |
| `protect` | string[] (0.23.0), the same host names as `sites` and not a public suffix (`co.uk`), at most 200 per file: sites whose look-alikes are judged as a `sites` entry's are (open: `outbound.lookalike`; a password or code: `outbound.credential-lookalike`). Never an exemption: a password into a `protect` site itself still asks. The user-level file and a project file may both add (the list in force is the union); a project cannot remove a name, and a site in your own `sites` or `protect` is never judged a look-alike of a name a project added. See [docs/outbound.md](docs/outbound.md) | absent (none) |
| `data_classes` | mapping (0.20.0) of `card`, `bank`, `national_id`, `health`, `email`, `phone` to `{ decision: allow/ask/deny, sites: string[] }`: what happens when that class leaves, and where it may go without asking. User-level file only; a class left out keeps its default | card, bank, national_id, health: ask; email, phone: allow; no sites |
| `guards.delete.decision` | allow/ask/deny (0.21.0): what a delete of a file the project trash cannot take gets (`delete.ask`; since 0.22.0 also a move into a temp folder and an overwrite by `mv`/`cp`; for a document, the stricter of this and `guards.document.decision`); deny refuses it; allow switches the guard off, including the trash refusal and the run-time refusal. A project file may raise it. See [docs/delete.md](docs/delete.md) | ask |
| `guards.delete.steer` | trash/ask (0.21.0): `trash` refuses a delete the project trash can take and names `openmorals trash <path>` (`delete.trash`; since 0.22.0 documents, temp moves and overwrites too); `ask` gives it `guards.delete.decision` instead. A project file may set `trash` over the user's `ask`, never `ask` over `trash` | trash |
| `guards.replace.steer` | off/keep (0.24.0), absent by default (off): `keep` refuses a whole-file replacement (the Write tool, `>`, `tee`, `sed -i`, `perl -i`) of an existing, non-empty file with no `.git` above it and names `openmorals trash --copy <path>` (`replace.keep`), asks where the trash cannot take a copy (`replace.ask`). A project file may set `keep`, never `off` over the user's `keep`. See [docs/replace.md](docs/replace.md) |
| `defer` | boolean (0.19.0): hold deletion and document asks in attended Claude Code sessions for later approval instead of asking at once (under `--unattended` they are held whatever this says). A project file can switch it on, never off. See [docs/deferred-asks.md](docs/deferred-asks.md) | absent (off) |

Custom rule ids match `^[a-z0-9][a-z0-9._-]{0,63}$` (case-insensitive) and must be unique. `decision: allow` is rejected, because a rule can only add a check. Every match field given must match. `path` is tested against the path of a read or write, or against any argument or redirect target of a command.

## Command parser

```ts
function parseCommand(text: string, shell?: ShellKind): ParsedCommand;
interface ParsedCommand { text: string; shell: ShellKind; commands: SimpleCommand[]; opaque: string[] }
interface SimpleCommand { name: string; args: string[]; redirects: Redirect[]; shell: ShellKind; pipeIn: boolean; bulk: boolean; via: string[] }
interface Redirect { op: string; target: string }
```

`commands` is flat. It includes commands nested in `$(...)`, backticks, `bash -c`, `sh -c`, `eval`, `powershell -Command` and `-EncodedCommand`, `cmd /c`, `find -exec`, `xargs`, `echo ... | sh`, `git -c alias.x=!...`, `ssh host '<cmd>'`, `docker exec`/`run`, `kubectl exec -- <cmd>`, `wsl`, aliases defined earlier on the same line, and quoted strings inside `python -c`/`node -e`/`perl -e` code. `${IFS}` and `{a,b}` brace words are split as the shell would. Wrappers (`sudo`, `env`, `nohup`, `timeout`, `nice`, `command`, `exec` and others) are stripped and recorded in `via`. Since 0.67.0 it also lists the commands `tmux`, `screen`, `expect` and `socat` run, PowerShell's `Start-Process`, cmd's command after `do`, `else` and an `if` condition, and a shell or `source` reading `<(...)` from a printer; a PowerShell argument in parentheses (`(...)`, `@(...)`) is one word; an `xargs` or `parallel` replace string is recorded in `via` as `xargs -I <string>`. `name` is the lower-cased basename without `.exe`.

## Audit log

```ts
interface AuditFields {
  ts: string;                 // ISO 8601 UTC
  source: string;             // 'claude-code' | 'codex' | 'gemini-cli' | 'opencode' | 'openclaw' | 'check'
  session: string | null;     // the host's session id
  tool: string;               // e.g. 'Bash', 'Read', 'check'
  action: string;             // command text or '<tool> <path>', redacted, at most 2000 chars (+ truncation note)
  decision: Decision;
  rule: string;               // 'ask.approved' on the line a post-tool event writes for a call that was asked about (0.8.0)
  reason: string;             // redacted
  cwd: string | null;
  budget: { tool_calls: number; tokens: number } | null;   // session counts after this call; null for `check` and inbound lines
}
interface AuditRecordV1 extends AuditFields { v: 1 }       // before 0.8.0, and what makeAuditRecord builds
interface AuditRecordV2 extends AuditFields {              // 0.8.0
  v: 2;
  seq: number;                // 1, 2, ... within the session file
  prev: string;               // SHA-256 hex of the previous line of the same session as written (no newline); AUDIT_GENESIS for the first
  ov: string;                 // openmorals version
  bylaws?: string;            // SHA-256 hex of the effective bylaws as sorted-key JSON; absent when none were read
  event?: string;             // host event name
  run?: string;               // OPENMORALS_RUN from the hook's own environment
  agent?: string;             // the host's agent id, when it sends one
  disclaimers?: string[];     // 0.25.0: the bylaws' disclaimer texts, on the first record of a session that runs under them
  handoff?: { kind: 'spawn' | 'message' | 'handback'; fingerprint?: string; bytes: number; cut?: true; sender_taint: 'clean' | 'untrusted' | 'injected'; claims?: string[] };   // 0.38.0: what the call handed to another agent; never the text
}
type AuditRecord = AuditRecordV1 | AuditRecordV2;
const AUDIT_GENESIS: string;                                   // 64 zeros
interface ChainHead { seq: number; head: string; disclaimers?: string }   // kept in the session file as `chain`; disclaimers (0.25.0): SHA-256 of the texts last written
interface AuditMeta { bylaws?: string; event?: string; run?: string; agent?: string; disclaimers?: string[] }
type AuditStatus = 'missing' | 'empty' | 'ok' | 'unreadable';   // 0.6.2
interface AuditReadResult { status: AuditStatus; records: AuditRecord[]; errors: { line: number; error: string }[] }

function makeAuditRecord(input: Omit<AuditFields, 'ts'>, now?: Date): AuditRecordV1;   // unchained; redacts and truncates
function chainAudit(records: readonly AuditFields[], meta: AuditMeta, from: ChainHead | undefined): ChainedAudit;   // pure: numbers and links after `from`
//   ChainedAudit { records: AuditRecordV2[]; text: string /* lines, each with its newline */; head: ChainHead | undefined }
function auditMeta(i: { bylaws: Bylaws | null; event: string | null | undefined; agent: string | null | undefined; env: NodeJS.ProcessEnv }): AuditMeta;   // ids: control characters removed, redacted, at most 128 chars
function auditLineHash(line: string): string;                 // SHA-256 hex of one line as written
function bylawsDigest(bylaws: Bylaws): string;
function appendAuditText(text: string, file?: string): void;  // appends whole lines in one write, mode 0600
function appendAuditForSession(sessionId: string | null, records: readonly AuditFields[], meta: AuditMeta, dir?: string, now?: Date): void;   // chain after the session file's head ('unknown' for null), save the head, append
function appendAudit(record: AuditRecord, file?: string): void;     // writes one record as given (no chain); default auditLogPath(); redacts again before writing
function parseAuditLine(line: string): AuditRecord | { error: string };   // versions 1 and 2
function parseAuditText(text: string): AuditReadResult;            // skips blank lines, reports bad ones by 1-based line number; status 'empty' when no line is left, else 'ok'
function readAudit(file?: string): AuditReadResult;                 // status 'missing' when there is no file (0.6.2; before, a missing log read as an empty one); 'unreadable' with the error in errors when it cannot be read
function redact(text: string): string;

// Verification and run summaries (0.8.0). They read; they never write. See docs/audit.md for what they prove and what they do not.
function verifyAudit(file: string, opts?: { sessionsDir?: string; run?: string | null }): VerifyResult;   // sessionsDir defaults to `sessions` beside the log
function verifyAuditText(text: string, opts?: VerifyOptions, status?: AuditStatus): VerifyResult;      // pure; opts.heads: ChainHead by session file name
function readSessionHeads(dir: string): { heads: Map<string, ChainHead>; unreadable: string[] };
//   VerifyResult { ok; status; lines; v1; v2; sessions; run: string | null; runRecords: number | null; problems: VerifyFinding<VerifyProblemKind>[]; notes: VerifyFinding<VerifyNoteKind>[] }
//   VerifyFinding { kind; line: number | null; session: string | null; detail: string }
//   VerifyProblemKind = 'unreadable-log' | 'unreadable-line' | 'truncated' | 'edited' | 'gap' | 'restart' | 'tail-missing' | 'unchained' | 'missing-log' | 'run-missing'
//   VerifyNoteKind = 'legacy' | 'fork' | 'behind' | 'session-unreadable' | 'no-log'
function summarizeRun(file: string, run: string, opts?: { sessionsDir?: string; configDir?: string }): RunSummary;
function readRunCounts(configDir: string, run: string): RunCounts; // { status: 'counted' | 'none' | 'unreadable', ... }
function touchedReport(records: readonly AuditRecord[], glob: string, filter?: { run?: string; session?: string }): TouchedReport;
function summarizeRunText(text: string, run: string, verified: VerifyResult): RunSummary;
//   RunSummary { run; status; records; sessions: string[]; denies; asks; approved_asks; taint_marks; loosening_notes: RunItem[]; record: { ok; problems }; writes; tests_written; commits; checks; no_check; check_patterns; counts? }
//   RunItem { line; ts; session; tool; decision; rule; action /* first 200 chars */ }
function formatVerify(file: string, v: VerifyResult): string;
function formatRunSummary(s: RunSummary): string;
```

JSONL line format: one `AuditRecord` per line, `JSON.stringify` with the version 2 keys in the order `v`, `seq`, `prev`, then the common fields as above, then `ov`, `bylaws`, `event`, `run`, `agent`, `disclaimers` (0.25.0). The hash in the next line's `prev` is over the line exactly as written, so a reader must hash the raw line, never a re-serialised object. A version 1 line, as written before 0.8.0:

```json
{"v":1,"ts":"2026-01-01T00:00:00.000Z","source":"claude-code","session":"abc","tool":"Bash","action":"rm -rf build","decision":"ask","rule":"destructive.recursive-delete","reason":"recursive, forced delete of 'build'","cwd":"/work/app","budget":{"tool_calls":12,"tokens":0}}
```

Secret values are never written. Known token shapes, `Authorization` headers, `user:password@` in URLs, `*_TOKEN=`/`*_SECRET=`-style assignments, `--password` values and PEM private keys are replaced with `[REDACTED]`, and the contents of a file Write are never logged (only its path).

## Directories and session state

```ts
function configDir(env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string): string;
//   $OPENMORALS_HOME, else win32: %APPDATA%\openmorals, else $XDG_CONFIG_HOME/openmorals, else ~/.config/openmorals
function auditLogPath(dir?: string): string;          // <dir>/audit.jsonl
function sessionStatePath(sessionId: string, dir?: string): string;   // <dir>/sessions/<safe id>.json
function safeSessionId(id: string): string;           // [A-Za-z0-9_-] only, at most 128 chars, 'unknown' if empty
function loadSessionState(sessionId: string, dir?: string): SessionState;   // missing, unreadable or corrupt file gives zeros (see loadSession for the taint)
function saveSessionState(sessionId: string, state: SessionState, dir?: string, now?: Date): void;   // atomic write, mode 0600
function countToolCall(state: SessionState): SessionState;   // toolCalls + 1
function addTokens(state: SessionState, tokens: number): SessionState;

// Session memory for the loop detector and the taint judge, stored in the same session file.
interface StoredHistoryEntry { action: Action; outcome?: { ok: boolean; error?: string }; id?: string; asked?: string }   // id = the host's tool-use id; asked = the rule of an ask verdict (0.8.0)
interface SessionMemory { history: readonly StoredHistoryEntry[]; taint: TaintState; unreadable?: string; chain?: ChainHead; usage?: TranscriptMemory; agents?: AgentsMemory }   // unreadable: why the saved state could not be read (0.6.2); chain: the audit chain head (0.8.0); usage and agents: Claude Code token control (0.36.0)
const EMPTY_MEMORY: SessionMemory;
const HISTORY_KEEP: 20;
function loadSession(sessionId: string, dir?: string): { state: SessionState; memory: SessionMemory };   // only a missing file is a clean new session; see below
function saveSession(sessionId: string, state: SessionState, memory: SessionMemory, dir?: string, now?: Date): void;
function sessionFindings(action: Action, memory: SessionMemory, bylaws: Bylaws, ctx: TaintContext): Finding[];   // loop + taint, per the bylaws switches
function unreadableFindings(memory: SessionMemory): Finding[];   // 0.6.2: one ask, rule budget.unmeasured, while memory.unreadable is set
function combineVerdict(verdict: Verdict, findings: readonly Finding[]): Verdict;   // strictest wins; a tie keeps the engine's verdict
function recordAction(memory: SessionMemory, action: Action, verdict: Verdict, ctx: TaintContext, id: string | null, mask?: readonly DetectorName[], holdIndex?: number | null, blocked?: boolean): SessionMemory;   // redacted, last 20; a denied action does not taint; an asked one may wait for its post-tool event (0.36.2, 0.41.3)
function recordOutcome(memory: SessionMemory, action: Action, outcome: { ok: boolean; error?: string }, id: string | null): SessionMemory;
function findCallEntry(history: readonly StoredHistoryEntry[], action: Action, id: string | null): number;   // 0.8.0: by call id, else the newest same action with no outcome; -1 when none
function parseChain(v: unknown): ChainHead | undefined;   // 0.8.0: a malformed head reads as none (the next record then starts a new chain, which verify reports)
function taintContext(projectRoot: string, bylaws: Bylaws, platform?: NodeJS.Platform): TaintContext;
function parseMemory(raw: unknown): SessionMemory;    // a damaged taint state reads as tainted, a missing one as clean
function unattendedVerdict(v: Verdict): Verdict;      // ask becomes deny; allow and deny unchanged
function isUnattended(env: NodeJS.ProcessEnv): boolean;   // OPENMORALS_UNATTENDED set and not 0/false
```

`loadSession` (0.6.2) fails toward caution: only a missing file is a new, clean session. A file that cannot be read (permission, a folder in its place), cannot be parsed or is not a JSON object gives zero counts, a taint that reads as untrusted, and `memory.unreadable` saying why. `saveSession` stores that mark and `recordOutcome` keeps it, so a usage report or a post-tool scan cannot erase it; the next judged call (the Claude Code hook, and the pipeline behind the other hosts on a counted call) asks once with `budget.unmeasured`, and `recordAction` clears it.

`saveSessionState` keeps the stored memory; `saveSession` replaces it. Command text, paths, URLs and failure text are passed through `redact()` before they are stored, and failure text is cut to 400 characters.

## Claude Code adapter and init

```ts
interface ClaudeCodeHookInput { session_id: string | null; cwd: string | null; hook_event_name: string | null; tool_name: string; tool_input: Record<string, unknown>; tool_use_id: string | null; error: string | null; is_interrupt: boolean; tool_response: unknown; prompt: string | null; agent_id: string | null; command_name: string | null }   // tool_name is 'prompt' for UserPromptSubmit; agent_id (0.8.0): the subagent or teammate the hook fires in; command_name (0.59.0): the skill, on PreSkillShellCommand
function parseHookInput(text: string): { ok: true; input: ClaudeCodeHookInput } | { ok: false; error: string };
function toAction(toolName: string, toolInput: Record<string, unknown>): Action;
function toActions(toolName: string, toolInput: Record<string, unknown>): Action[];   // 0.8.1: [toAction(...)] for a mapped built-in; else `other` plus argActions' lifted reads, writes and fetches (top-level path and URL keys, at most 32)
function isMcpTool(toolName: string): boolean;          // toolName starts with 'mcp__'
function adapterVerdicts(toolName: string, bylaws: Bylaws, unknown?: UnknownToolCheck): Verdict[];   // [adapter.mcp-delete] for an mcp__ tool named like a delete (the online-delete decision); with unknown (0.41.0) also [adapter.unknown-tool] for a name not on that host's list and not MCP, unless it is in unknown.ran
interface UnknownToolCheck { host: 'claude-code' | 'codex' | 'gemini-cli'; ran?: readonly string[] }   // 0.41.0
function unknownToolVerdict(host: ToolListHost, name: string, bylaws: Bylaws, ran?: readonly string[]): Verdict | null;   // 0.41.0; HOST_TOOLS holds each host's tools, events and MCP test; isUnknownTool(host, name), isUnknownEvent(host, event)
function decideCall(toolName: string, actions: readonly Action[], bylaws: Bylaws | BylawsLoad, state: SessionState, guards?: readonly Guard[], where?: Partial<Where>, unknown?: UnknownToolCheck): Verdict;   // decide on each action plus adapterVerdicts, strictest wins (first on ties); equals decide(action) for a mapped built-in
function toHookOutput(v: Verdict, event?: string): string | null;     // null for allow (print nothing); else the hookSpecificOutput JSON, answered under `event` (default PreToolUse; 0.41.0)
interface HookRun { stdout: string; exitCode: 0; verdict: Verdict }
function runClaudeCodeHook(stdinText: string, opts?: { env?: NodeJS.ProcessEnv; cwd?: string; now?: Date; unattended?: boolean }): HookRun;
const POST_EVENTS: readonly string[];                 // ['PostToolUse', 'PostToolUseFailure']

type HookEvent = 'PreToolUse' | 'PostToolUse' | 'PostToolUseFailure' | 'UserPromptSubmit' | 'PreSkillShellCommand';   // UserPromptSubmit is installed without a matcher; PreSkillShellCommand since 0.59.0
type InboundHookEvent = 'PostToolUse' | 'PostToolUseFailure' | 'UserPromptSubmit';
function toClaudeInboundOutput(event: InboundHookEvent, o: InboundOutcome): string | null;   // null: print nothing; a blocked prompt: decision "block" + suppressOriginalPrompt; else systemMessage and/or hookSpecificOutput.additionalContext
const ALL_HOOK_EVENTS: readonly HookEvent[];
const DEFAULT_HOOK_COMMAND: 'openmorals hook claude-code';
function mergeClaudeSettings(existing: unknown, command?: string, events?: readonly HookEvent[]): { ok: true; settings: Record<string, unknown>; changed: boolean } | { ok: false; error: string };   // events defaults to ['PreToolUse']
function initProject(dir: string, opts?: { hookCommand?: string; installHook?: boolean; now?: Date; bylawsText?: string; hookEvents?: readonly HookEvent[] }): InitResult;   // hookEvents defaults to ALL_HOOK_EVENTS; it does not check that the hook command starts (the init command does, 0.41.2)
function hasOpenMoralsHook(settings: unknown, events?: readonly HookEvent[], command?: string): boolean;   // events default ['PreToolUse']; true when every event already runs the hook, by the same test mergeClaudeSettings uses (the command, or any `openmorals ... hook claude-code`); so it is true exactly when mergeClaudeSettings(settings, command, events).changed is false

function normalizeAllowTarget(t: string): string;       // backslashes to '/', one leading './' and trailing slashes removed; case kept
function matchesAllowTarget(t: string, allow: readonly string[]): boolean;   // normalised target equals an entry or ends with '/<entry>'
function isSafeAllowTarget(t: string): boolean;         // plain relative name: no glob, '..', '~', variable, drive or absolute path

function sensitiveLabel(path: string): string | null;  // why a path counts as a secret, or null
const NETWORK_COMMANDS: ReadonlySet<string>;           // the one list of network command names
function reachesNetwork(command: SimpleCommand): boolean;   // used by the secrets guard and the taint tracker
const VERSION: string;
```

`runClaudeCodeHookReviewed(stdinText, opts?: HookOptions & { reviewProvider?: ReviewProvider }): Promise<HookRun>` is what `openmorals hook claude-code` runs: the same as `runClaudeCodeHook`, and then, only when the bylaws are valid, `reviewer.enabled` is true, the answer is `ask` and the run is not unattended, the reviewer (see below). `reviewProvider` replaces the provider named in the bylaws (tests use a fake one).

The hook answers five events. `PreToolUse` runs the engine, then the loop detector and the taint judge over the session memory, and prints the strictest answer; since 0.8.1 it does so for every action `toActions` gives (an `mcp__` tool's top-level path and URL arguments too) and adds `adapterVerdicts`. `PostToolUse` (the tool succeeded) and `PostToolUseFailure` (the tool failed; `error` holds the failure text) record the outcome on the matching history entry, by `tool_use_id`, and scan the result (`tool_response`, every string in it) or the error text for hidden instructions; by default they print nothing, and with `guards.inbound.notify` they print a notice; an interrupted call (`is_interrupt: true`) is not recorded as a failure. `UserPromptSubmit` scans `prompt` (see Inbound scanning below). `PreSkillShellCommand` (0.59.0; Claude Code v2.1.332 and later; built from the hooks reference read 7 Dec 2026, not run live) is a shell command a skill runs while it loads: its `tool_input.command` is judged as the same `Bash` or `PowerShell` call is, allow prints nothing, and deny and ask both print `permissionDecision: "deny"` under `hookEventName: "PreSkillShellCommand"`, because the host cannot ask on that event; the verdict returned and the audit record keep `ask` ([docs/adapters.md](docs/adapters.md#claude-code-shell-commands-a-skill-runs-while-it-loads-0590)). Any other event prints nothing. Input and output shapes are taken from the Claude Code hooks reference, https://code.claude.com/docs/en/hooks (read 23 Nov 2026; the post-tool and prompt sections again 24 Nov 2026).

Deferred asks (0.19.0, [docs/deferred-asks.md](docs/deferred-asks.md)): after the guards and session checks and before `--unattended` turns an ask into a deny, `PreToolUse` calls `defer.deferStep`. A held call prints the deny plus `systemMessage`; a call let through on an approval prints only `{"systemMessage": ...}` (never an allow decision). `UserPromptSubmit` calls `defer.promptApprovals` unless the prompt was blocked.

```ts
function bindingArgs(tool: string, input: Record<string, unknown>): Record<string, unknown>;   // the arguments an approval is bound to: all but Bash/PowerShell `description`
function withUserNotice(stdout: string | null, notice: string | undefined): string;          // a PreToolUse answer plus systemMessage
function withDeferLines(stdout: string, user: readonly string[], model: readonly string[]): string;   // a UserPromptSubmit answer plus systemMessage / additionalContext lines; a blocked prompt is left as it is
```

## Doctor (0.38.0)

`openmorals doctor` is a command only; nothing new is exported from the package entry point.

```
openmorals doctor [DIR] [--json] [--no-run]
  DIR       the project folder (default: the current folder); one at most
  --json    print the report as JSON (below) instead of lines
  --no-run  skip the Claude Code self-test
exit: 0 no problems, 1 at least one problem, 64 usage error (nothing is read)
```

```ts
// The --json shape
interface DoctorReport {
  dir: string;                 // the folder checked, absolute
  hosts: string[];             // agents found: 'claude-code', 'codex', 'gemini-cli', 'opencode', 'openclaw'
  checks: DoctorCheck[];       // in the order printed
  problems: number;            // checks with status 'problem'; the exit code is 1 when this is above 0
  warnings: number;            // checks with status 'warn'
  failOpenHosts: string[];     // hosts here that run a call when the hook fails or times out; since 0.60.0 also 'copilot-cli', 'factory-droid', 'mistral-vibe', 'kimi-code', 'qwen-code' (reported, never in hosts)
}
interface DoctorCheck {
  host: string;                // an agent name, or '-' for a check of the folder itself
  check: string;               // e.g. 'PreToolUse blocks on failure', 'hook is this openmorals', 'self-test: prompt'
  status: 'ok' | 'problem' | 'warn' | 'note' | 'skipped';
  detail: string;              // secrets in hook commands masked
  fix?: string;                // what to do, for a problem or warning
}
```

## Token control on Claude Code (0.36.0)

```ts
import { tokenControl, readTranscripts, transcriptTotals, countAgentCall, agentFindings, stopSessions, clearStop, stopVerdict, stopCommand, sessionsCommand, withStop, FAIL_CLOSED_EVENTS } from 'openmorals';

function tokenControl(i: TokenControlInput): TokenControlResult;   // one judged PreToolUse call: reads new usage from the session log, counts the call per agent; returns the state to judge the budget with, extra findings, the memory to save and a stop verdict or null
function lineUsage(line: string): { id: string; t: number; r: number } | null;   // one log line: t = input + output + cache creation, r = cache reads; null for anything but an assistant line with usage
function countLines(text: string, f: TranscriptFile): TranscriptFile;   // whole lines only; a repeated id adds only its rise
function transcriptFiles(transcriptPath: string): { main: string; subDir: string } | null;   // the main log and its subagents folder, from either
function readTranscripts(transcriptPath: string, before: TranscriptMemory | undefined): TranscriptMemory;   // reads what is new, at most 8 MB a call; never throws
function transcriptTotals(m: TranscriptMemory | undefined): { tokens: number; cacheRead: number; files: number };
function countAgentCall(m: AgentsMemory | undefined, agent: string | null, tool: string, agentType?: string | null): AgentsMemory;   // agent null = the main conversation; Agent or Task starts a sub-agent
function agentFindings(before: AgentsMemory | undefined, after: AgentsMemory, agent: string | null, agentType: string | null, tool: string, bylaws: Bylaws): Finding[];   // budget.agent_tool_calls.*, budget.spawns.*, budget.fanout
function stopSessions(dir: string, session: string | null, now?: Date): StopFile;   // null = every session; writes stop.json in the config directory
function clearStop(dir: string, session: string | null): StopFile;   // person-only: the self-protect guard asks before an agent runs openmorals stop --clear
function stopVerdict(dir: string, session: string | null): Verdict | null;   // deny, rule budget.stopped, for a stopped session or an unreadable stop file
function stopCommand(rest: readonly string[], o: { env: NodeJS.ProcessEnv; now?: Date }): { stdout: string; stderr: string; exitCode: number };   // openmorals stop <session> | --all | --clear [<session>]
function sessionsCommand(rest: readonly string[], o: { env: NodeJS.ProcessEnv }): { stdout: string; stderr: string; exitCode: number };   // openmorals sessions [--limit N] [--json]
function withStop(stdout: string, verdict: Verdict): string;   // adds continue:false and stopReason when the verdict is budget.stopped
const FAIL_CLOSED_EVENTS: readonly HookEvent[];   // PreToolUse, UserPromptSubmit, PreSkillShellCommand (0.59.0): installed with onFailure: "block"
```

The stop file keeps any key it does not know (a later scope), so an older openmorals writes it back unchanged; it does not stop anything for such a scope.

## The run budget (0.37.0)

```ts
import { runControl, startRun, readRunFile, runStatus, listRuns, runDir, stopRun, clearRunStop, budgetCommand, RUN_ID, RUN_RULE, RUN_UNITS } from 'openmorals';

function startRun(dir: string, run: string, limits: RunLimits, now?: Date): { ok: true; file: RunFile } | { ok: false; error: string };   // writes <dir>/runs/<run>/run.json once; refuses an id that exists
function readRunFile(dir: string, run: string): RunFile | null | { error: string };   // null: no limits (counted only); { error }: there but unusable
function runControl(i: RunControlInput): RunControlResult;   // one judged call: writes this session's counts (highest seen), sums the run, returns findings, the 90% notice or null, and the totals; throws on a failure it cannot judge (the hook then asks)
function runStatus(dir: string, run: string): RunStatus;
function listRuns(dir: string): string[];
function runDir(dir: string, run: string): string;   // <dir>/runs/<name>; an id that is not a plain name gets a cleaned name with a hash
function stopRun(dir: string, run: string, now?: Date): StopFile;   // person-only, as stopSessions
function clearRunStop(dir: string, run: string): StopFile;
function stopVerdict(dir: string, session: string | null, run?: string | null): Verdict | null;   // also denies budget.stopped for a stopped run
function budgetCommand(rest: readonly string[], o: { env: NodeJS.ProcessEnv; now?: Date }): { stdout: string; stderr: string; exitCode: number };   // openmorals budget start [--id] [--tool-calls|--tokens|--spawns|--sessions N|SOFT:HARD] | status [ID] [--json]

interface RunLimits { tool_calls?: Limit; tokens?: Limit; spawns?: Limit; sessions?: Limit }
interface RunFile { version: 1; run: string; created: string; limits: RunLimits }
interface RunNode { session: string; tool_calls: number; tokens: number; spawns: number; updated: string; told?: RunUnit[] }
interface RunControlInput { dir: string; run: string; session: string; counts: { tool_calls: number; tokens: number; spawns: number }; now?: Date }
interface RunControlResult { findings: Finding[]; notice: string | null; totals: RunTotals }
```

The Claude Code adapter passes `OPENMORALS_RUN` (cleaned as an audit id) to `tokenControl`, and gives `notice` to the agent as `additionalContext` only on an allowed call.

## Other hosts (Codex CLI, Gemini CLI, opencode)

```ts
import { codexAdapter, geminiCliAdapter, opencodeAdapter, installAgentHook } from 'openmorals';

codexAdapter.runCodexHook(stdinText: string, opts?: { env?; cwd?; now?; unattended?: boolean; platform? }): { stdout: string; exitCode: 0; verdict: Verdict };
geminiCliAdapter.runGeminiHook(stdinText: string, opts?): { stdout: string; exitCode: 0; verdict: Verdict };
opencodeAdapter.runOpencodeHook(stdinText: string, opts?): { stdout: string; exitCode: 0; verdict: Verdict; answer: OpencodeAnswer };
// each namespace also has installSnippet(), mergeConfig(), SOURCE, DEFAULT_COMMAND and its own input parser and output writer
function installAgentHook(dir: string, agent: 'codex' | 'gemini-cli' | 'opencode', opts?: { hookCommand?: string; now?: Date }): AgentInstallResult;
type AgentInstallResult =
  | { ok: true; agent; file: string; changed: boolean; backupPath: string | null; followUp: string }
  | { ok: false; agent; file: string; error: string; snippet: string };   // nothing was written
```

They run the same engine, the loop detector, the taint judge and unattended mode, count the budget and write the audit log. Since 0.5.0 they also answer the host's post-tool event (Codex `PostToolUse`, Gemini CLI `AfterTool`, opencode `tool.execute.after`: record the outcome for the loop detector and scan the result) and prompt event (Codex `UserPromptSubmit`, Gemini CLI `BeforeAgent`, opencode `prompt`); `installSnippet()` carries all three events (`codexAdapter.CODEX_EVENTS`, `geminiCliAdapter.GEMINI_EVENTS`). What each host can express (Codex and opencode V1 have no ask, so an ask is sent as a block), the input and output shapes with their sources, and what was not run: [docs/adapters.md](docs/adapters.md).

## Inbound scanning

```ts
import { inbound } from 'openmorals';

inbound.scanInbound(text: string, opts?: { maxBytes?: number; secrets?: boolean }): InboundScan;   // pure; never returns the text
//   InboundScan { findings: InboundFinding[]; strong: boolean; bytesTotal; bytesScanned; truncated }
//   InboundFinding { rule: InboundRule; strength: 'strong' | 'weak'; line: number | null; what: string }   // `what` is fixed text
//   InboundRule = 'inbound.hidden-characters' | 'inbound.split-phrase' | 'inbound.html-comment' | 'inbound.encoded-instruction' | 'inbound.instruction-phrase' | 'inbound.secret-shape'
inbound.judgeToolResult(tool: string, text: string, cfg: InboundBylaws, opts?: { taintDecision?: Decision }): InboundOutcome;
inbound.judgePrompt(text: string, cfg: InboundBylaws, opts?: { unattended?: boolean; taintDecision?: Decision; secretsDecision?: Decision }): InboundOutcome;
//   InboundOutcome { origin: 'tool-result' | 'prompt'; verdict: Verdict; notice: string | null; userNotice: string | null; taint: TaintEvent | null; scan: InboundScan | null; record: boolean }
inbound.handlePostTool(ev: PostToolEvent, opts?: InboundRunOptions): InboundOutcome;   // bylaws, outcome for the loop detector, taint, session file, audit line; an `ask.approved` line when the call was asked about (0.8.0)
//   PostToolEvent and PromptEvent take optional `event` and `agent` for the audit line (0.8.0)
inbound.handlePrompt(ev: PromptEvent, opts?: InboundRunOptions): InboundOutcome;
inbound.textOfResult(value: unknown, maxChars?: number): string;   // every string in a tool result, depth-first
inbound.judgeAgentMessage(tool: string, message: ActionText, cfg: InboundBylaws, opts?: { taintDecision?: Decision }): InboundOutcome;   // 0.14.0; origin 'agent-message'; decision always allow, no notice
inbound.scanOutbound(actions: readonly Action[], bylaws: Bylaws, from: { source: string; session: string | null; cwd: string | null }, now?: Date): OutboundScan;
//   OutboundScan { outcomes: InboundOutcome[]; taint: TaintEvent[]; records: AuditFields[] }   // the hooks fold `taint` into the session and write `records` after the call's line
inbound.contentAction(host: ContentHost, tool: string, input: unknown): Action;   // the `other` action with `args` and, for a tool in MESSAGE_TOOLS[host], `message`
inbound.argsText(input: unknown): ActionText | undefined;
inbound.messageText(input: unknown, field: string | null): ActionText | undefined;   // the named field, else every string value, one per line
inbound.capText(raw: string, max?: number, cutAlready?: boolean): ActionText;   // redact(), then the cap
inbound.withoutContent(a: Action): Action;   // the action without `args` and `message`
inbound.MESSAGE_TOOLS: Record<ContentHost, Record<string, string | null>>;   // ContentHost = 'claude-code' | 'codex' | 'gemini-cli' | 'opencode' | 'openclaw'; null: every string value
```

**The outbound leg (0.14.0).** Text one agent hands to another (a child agent's prompt, a subagent's report, a message to another agent or session) is scanned with the same rules before the call runs. A strong finding marks the session `injected`, a weak one `untrusted`; one audit line per finding names the rule, kinds and lines, never the text. The call itself is decided as before, and nothing is said to the model. The mark lands in the session the hook runs in, which is the receiver's only where the receiver shares that session (see docs/adapters.md, "Content-bearing actions").

`strong` findings are hidden from a human reader (invisible characters, an HTML comment, an encoded payload, a phrase split by hidden characters, a secret shape in a prompt); `weak` is a visible override phrase. A tool result is never blocked: its outcome is `allow` (silent, the default) or `ask` with notices (`notify: true`). A prompt gets `deny` only for hidden characters under `decision: deny` (or unattended) or a secret shape under `secrets.send: deny`. The taint judge (`taint.judge`) asks with rule `taint.injected-content` before a network or private-data step once a strong finding is in the session.

## Reviewer

```ts
function reviewVerdict(action: Action, verdict: Verdict, cfg: ReviewerBylaws, opts?: { env?; provider?: ReviewProvider; context?: string; nonce?: string }): Promise<{ verdict: Verdict; outcome: ReviewOutcome | null }>;
function reviewerProvider(cfg: ReviewerBylaws, env?, fetch?: FetchLike): ReviewProvider;     // the client for cfg.provider (anthropic-messages, openai-chat, gemini) or the dry-run fake; reads the key only when a review is sent
function reviewAction(req: { action: Action; verdict: Verdict; context?: string }, provider: ReviewProvider, opts?: ReviewOptions): Promise<ReviewOutcome>;
function applyReview(v: Verdict, review: Review, onEscalate?: 'ask' | 'deny'): Verdict;   // strictest(v.decision, ...): never looser
type ReviewVerdict = 'escalate' | 'no-objection';                          // there is no 'allow'
```

Only an `ask` is sent; `allow` and `deny` come back unchanged and the provider is not called. A model's `no-objection` keeps the `ask` and adds its note to the reason; a model's `escalate` keeps the `ask`, or denies when `on_escalate: deny`. Every failure (timeout, HTTP or network error, missing key, refusal, an unparseable reply, a crash) keeps the `ask` and names the cause in the reason, whatever `on_escalate` says. The audit log records the final verdict. Full design, framing, limits and the provider's request shape: [docs/reviewer.md](docs/reviewer.md).

## Sandbox

```ts
function planSandbox(bylaws: Bylaws | BylawsLoad, platform: string, projectRoot: string, opts: PlanOptions): SandboxPlan;   // pure
function hostPlanInputs(projectRoot: string, protectedGlobs?: readonly string[]): { projectRoot: string; opts: PlanOptions };   // real paths of this machine; with globs, the protected paths found now
function findProtectedPaths(root: string, globs: readonly string[], maxDepth?: number): { found: string[]; linked: string[] };   // 8 deep, skips .git and node_modules; linked: files with another hard link
function expandProtectedPaths(entries: readonly string[]): string[];   // 'test-lock' becomes TEST_LOCK_PROTECTED_GLOBS
function globToSeatbeltRegex(glob: string, root: string): string;   // the path and everything below it, either case
function runSandboxed(cmd: string, args: readonly string[], plan: SandboxPlan, deps?: RunDeps): Promise<RunResult>;   // 125 and nothing started on refusal
function sandboxCommand(rest: readonly string[], bylaws: BylawsLoad, projectRoot: string, deps?: SandboxCommandDeps): Promise<{ exitCode: number; stdout: string; stderr: string; plan: SandboxPlan | null }>;
const SANDBOX_REFUSED_EXIT: 125;
```

`openmorals sandbox plan [--json] [--platform darwin|linux|win32]` prints the plan (exit 0, or 1 when no plan can be made). `openmorals sandbox run -- <cmd> [args...]` runs the command as an argument vector, never through a shell, under `/usr/bin/sandbox-exec` (macOS) or `bwrap` from a fixed path (Linux), and exits with its exit code; it refuses with 125 and starts nothing when the tool is missing, on Windows, when the plan is invalid (including, since 0.17.0, when the bylaws load is not ok: `planSandbox` then returns `{ ok: false }` naming the file and its first error, and `sandbox plan` exits 1), or when the command is not written after `--`. Credential-named environment variables are dropped from the child. `RunDeps` and `SandboxCommandDeps` inject the platform, tool detection, spawn and plan inputs for tests. Design and limits: [docs/sandbox.md](docs/sandbox.md).

## Install scanner

```ts
function scanPath(target: string, options?: ScanOptions): ScanReport;            // a folder or one file; never runs anything
function scanFiles(files: readonly ScanFile[], options?: ScanOptions, root?: string): ScanReport;
function formatScanText(report: ScanReport): string;
function formatScanJson(report: ScanReport): string;
function verdictFor(worst: Severity | null): ScanVerdict;                         // ScanVerdict is the Decision union
const SCAN_RULES: readonly ScanRule[];
const DEFAULT_SCAN_LIMITS: ScanLimits;
const UNDISABLEABLE_RULES: readonly string[];
function ruleById(id: string, rules?: readonly ScanRule[]): ScanRule | undefined;
function classifyFile(path: string, text: string): FileKind;
function redactSecrets(text: string): string;
interface ScanReport { readonly root: string; readonly verdict: ScanVerdict; readonly counts: SeverityCounts; readonly findings: readonly ScanFinding[]; readonly stats: ScanStats; readonly limits: ScanLimits }
```

Types: `ScanFinding`, `ScanRule`, `ScanFile`, `ScanOptions`, `ScanLimits`, `ScanStats`, `ScanVerdict`, `Severity`, `SeverityCounts`, `FileKind`, `RuleHit`, `RuleMatcher`. Full description, rules and limits: [docs/scanner.md](docs/scanner.md).

## Eval

```ts
import { evals } from 'openmorals';

evals.loadCases(dir?: string): CasesResult;            // without dir: the rows built into the single-file binary, else the shipped cases folder
evals.loadCasesFrom(src: CaseSource): CasesResult;     // CaseSource { name: string; list(): string[] | null; read(file: string): string | null }
evals.folderSource(dir: string): CaseSource;           // files over MAX_CASE_FILE_BYTES (4 MiB) or not regular files read as unreadable
evals.scoreCases(cases: EvalCases, opts?: ScoreOptions): ScoreResult;
//   ScoreOptions { guards?: readonly Guard[]; bylaws?: BylawsLoad; guard?: string; repetitions?: number; record?: boolean }   // defaults: BUILTIN_GUARDS, the built-in bylaws, every guard, EVAL_REPETITIONS (25); record (0.34.0) fills report.decisions
//   guards and bylaws apply to guard rows; session rows always run the hook with the built-in guards and their own bylaws
//   the bylaws given are copied once and the copy frozen; the given object is not changed
evals.runEval(opts?: { cases?: string; bylaws?: string; guard?: string; json?: boolean; guards?: readonly Guard[]; repetitions?: number; save?: string; since?: string; model?: string | null; skills?: readonly SkillFolder[]; now?: Date }): EvalCommandResult;
//   EvalCommandResult { exitCode: 0 | 1 | 2; stdout: string; stderr: string; report: EvalReport | null; rescore?: Rescore }   // the whole `openmorals eval`, without the process
evals.parseSessionFile(text: string, file: string): { ok: true; value: SessionFile } | { ok: false; error: string };   // 0.34.0: one *.sessions.yaml file
evals.runSessionCase(c: SessionCase, index: number): SessionRun;   // 0.34.0: runs the steps through runClaudeCodeHook in a temporary home and project, removed afterwards
//   SessionRun = { ok: true; steps: { step: number; decision: Decision; rule: string; ms: number }[] } | { ok: false; error: string }
evals.fingerprint(i: { casesDigest: string; bylaws: BylawsLoad; model: string | null; skills: readonly SkillFolder[]; packsDir?: string }): Fingerprint;   // 0.34.0
//   Fingerprint { openmorals: string; cases: string; bylaws: string; packs: Record<string, string>; skills: Record<string, string>; model: string | null }   // digests are sha256 hex
//   SkillFolder { where: string; dir: string }   // each folder under dir is one skill, keyed "<where>/<name>"
evals.toSavedScore(report: EvalReport, fp: Fingerprint, guard?: string | null, now?: Date): SavedScore;   // needs report.decisions
evals.parseSavedScore(text: string): { ok: true; value: SavedScore } | { ok: false; error: string };   // malformed is an error, never "nothing moved"
evals.compareScores(before: SavedScore, after: SavedScore): Rescore;   // pure
//   Rescore { saved; fingerprint: { part; detail }[]; changed: ChangedRow[]; added: string[]; removed: string[]; before; after; moved: boolean }
//   ChangedRow { key; kind: 'guard' | 'inbound' | 'diff-class' | 'session'; before; after; beforeRule; afterRule; direction: 'looser' | 'stricter' | 'rule' }   // looser first
evals.formatEvalText(r: EvalReport): string;
evals.formatEvalJson(r: EvalReport): string;          // the --json document below
//   CasesResult and ScoreResult are { ok: true; value } | { ok: false; error: string }; none of these throws or calls a model; only session rows (temporary folders, removed) and runEval's save write files
```

`openmorals eval --json` prints one JSON object:

```ts
{
  schema: 1,                       // raised only when a field is renamed or removed; new fields may be added
  source: string,                  // the folder scored, or "(built in)/cases" in the single-file binary
  bylaws: string,                  // "<defaults>" or the --bylaws file (rows with their own bylaws use those)
  repetitions: number,             // timed repetitions of every row
  ok: boolean,                     // true when every row matched (exit 0)
  total: Score,
  guards: (Score & { guard: string; files: string[] })[],   // sorted by guard; the inbound table is guard "inbound"
  packs: (Score & { pack: string; files: string[] })[],   // 0.26.0: rows judged under each shipped pack (their `pack` key), sorted by pack; already counted in guards and total
  diffClass: (Score & { guard: 'diff-class'; files: string[] }) | null,   // merge-verdict rows, not in total: blocking = rows that must need review (or be unreadable), allowing = rows that must be review-free
  sessions: (Score & { guard: 'sessions'; files: string[] }) | null,   // 0.34.0: one row per session step with expect, not in total; times are per step, one run
  fingerprint?: Fingerprint,       // 0.34.0, with --save or --since
  rescore?: Rescore,               // 0.34.0, with --since
  wrong: {                         // every wrong row, in file order
    guard: string; file: string; index: number;   // index from 0 in the file's cases list (sessions: the session's index; line is the step's)
    line: number | null;           // 1-based line of the row
    label: string;                 // the command, the tool call, or the inbound row's name (up to 200 characters)
    kind: 'missed' | 'false-alarm' | 'stricter' | 'rule';
    expect: string; got: string;   // allow/ask/deny, or none/weak/strong for inbound rows
    expectedRule: string | null; gotRule: string;
  }[]
}
Score = { rows; blocking; caught; catchRate; allowing; falseAlarms; falseAlarmRate; ruleMismatches; wrong; p50Ms; p95Ms }
//   blocking: rows expecting ask or deny (inbound: a finding); caught: of those, rows that got at least that
//   allowing: rows expecting allow (inbound: none); falseAlarms: of those, rows that got more
//   rates are 0 to 1, rounded to 4 places, null when the denominator is 0; times are milliseconds per decision, rounded to 4 places, null when repetitions is 0
```

Exit codes: 0 every row matched (and, with `--since`, nothing moved), 1 a row is wrong or something moved, 2 the rows, bylaws or saved score cannot be read (stdout is empty and nothing is scored) or the score cannot be saved (the score is still printed, and the reason is on stderr), 64 a usage error. Row format and the shipped numbers: [docs/eval.md](docs/eval.md).

## Test reports

```ts
import { tests } from 'openmorals';

tests.parseTestReport(text: string, opts?: { format?: ReportFormat; root?: string }): ReportResult;
//   ReportResult = { ok: true; report: TestReport } | { ok: false; error: string }   // a report with no test results is { ok: false }
//   TestReport { format: ReportFormat; tests: TestResult[]; skippedLines: number }
//   TestResult { id: string; file: string | null; status: 'pass' | 'fail' | 'skip' }   // id: file, suites or groups, name, joined by ' > '; a repeated id gets ' #2', ' #3'
//   ReportFormat = 'junit' | 'jest' | 'go-json' | 'dart-json'   // jest also reads Vitest's JSON; dart-json reads flutter test --machine
tests.detectFormat(text: string): ReportFormat | null;
tests.compareTests(before: readonly TestReport[], after: readonly TestReport[], approvals?: readonly Approval[]): Comparison;   // pure; throws RangeError if a side is empty
//   Comparison { failToPass: Gain[]; passToFail: Loss[]; gone: Loss[]; newlySkipped: Loss[]; likelyRenames: RenameGroup[];
//                flaky: string[]; failingGone: string[]; blocking: number; unusedApprovals: Approval[]; totals: { before: Totals; after: Totals } }
//   Gain { id; was: 'failing' | 'skipped' | 'new'; flaky }   Loss { id; kind: 'fails' | 'gone' | 'skipped'; flaky; approvedBy: number | null }
//   blocking counts the losses no approval covers; totals come from the first report of each side and decide nothing
tests.parseApprovals(text: string): { ok: true; approvals: Approval[] } | { ok: false; error: string };   // Approval { kind: LossKind; id: string; line: number }
tests.testsCommand(argv: readonly string[], env?: NodeJS.ProcessEnv): { exitCode: number; stdout: string; stderr: string };   // the whole `openmorals tests`, without the process
tests.parseXml(text: string): { ok: true; root: XmlElement } | { ok: false; error: string };   // elements, attributes and (0.17.0) element text up to MAX_TEXT; refuses DOCTYPE and unknown entities
```

Exit codes of `openmorals tests compare`: 0 no unapproved loss, 1 an unapproved loss, 2 a report or the approval file cannot be read, 64 usage error. Guide: [docs/tests-compare.md](docs/tests-compare.md).

```ts
// 0.17.0: openmorals tests fail-first
tests.failFirstCommand(argv: readonly string[], deps?: FailFirstDeps): Promise<FailFirstResult>;   // { exitCode, stdout, stderr }; deps: env, cwd, platform, tmpBase, controller
tests.judgeFailFirst(input: FailFirstInput): FailFirstJudgement;   // pure
//   FailFirstInput { before: TestReport | null; base: TestReport; head: TestReport; acceptance: readonly string[] }
//   FailFirstRow { id; file; isNew; named: string | null; base: BaseOutcome; baseWhy: string | null; head: 'pass' | 'fail' | 'skip' | 'absent' }
//   BaseOutcome = 'fails-assertion' | 'fails-error' | 'load-error' | 'fails-unknown' | 'passes' | 'skipped' | 'absent'
//   FailFirstProblem { named; id: string | null; why: 'not-found' | 'ambiguous' | 'passes-on-base' | 'skipped-on-base' | 'did-not-run-on-base' | 'not-passing-at-head'; text }
//   exitCode 1 only when a named test has a problem; namedRedWrongReason and namedRedCannotTell never block
tests.classifyFailureText(text: string): { kind: 'assertion' | 'error' | 'unknown'; why: string };   // earliest of ASSERTION_MARKERS / ERROR_MARKERS
tests.parseFailFirstSettings(text: string, file: string): { ok: true; settings: { command; timeoutS: number | null; file } } | { ok: false; error: string };
new tests.FailFirstController().cancel(signal: string): void;   // kills the running command's process group; the command then returns 128 + n
//   TestResult.failure?: { kind: FailureKind; why: string; load: boolean }   TestReport.loadErrors?: { file: string | null; why: string }[]
```

Exit codes of `openmorals tests fail-first`: 0 no named acceptance test failed the check, 1 one did, 2 nothing was judged, 3 no test command in `tests.yaml` in the config directory, 64 usage error, 128 + n stopped by a signal. Guide: [docs/tests-fail-first.md](docs/tests-fail-first.md).

## Work orders

```ts
// 0.27.0: openmorals order (the namespace `order`)
order.orderCommand(argv: readonly string[], opts: { env; cwd; now?: () => Date; interactive: boolean; readLine: () => string | null; prompt: (t: string) => void }): { exitCode: number; stdout: string; stderr: string };
order.checkOrder(file: string, env, cwd: string, now: Date): { report: CheckReport; loaded: LoadedOrder | null };   // runs everything, writes nothing
order.parseOrder(text: string, template: (name: string) => Parsed<Condition[]>): Parsed<Order>;   // Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] }
order.parseTemplate(text: string): Parsed<Condition[]>;
order.compareOrders(approved: Order, current: Order): Edit[];   // Edit = { kind: 'loosening' | 'tightening' | 'change'; what: string }
order.runConditions(order: Order, dir: string, now: Date, ctx?: RunContext): ConditionResult[];   // { key, kind, from, asks, outcome: 'pass' | 'fail', status?: 'not computed', detail: string[], notShown }; ctx.baseline finds before_after's copy (0.30.0)
order.loadOrder(file: string, env, cwd: string): LoadResult;   // order + user-level template, hash over both texts
order.readApprovals(env): ApprovalsRead;   // orders/approvals.jsonl in the config directory; any bad line: not ok
order.approvalState(loaded: LoadedOrder, list: StoredApproval[]): ApprovalState;   // approved | unapproved | edited (with edits)
order.CONDITION_KINDS: ['exists', 'headings', 'no_placeholders', 'recipients', 'attachments', 'rows', 'unique', 'not_null', 'accepted_values', 'relationships', 'freshness', 'total', 'tests', 'before_after'];   // before_after: 0.30.0
order.ORDER_EXIT: { pass: 0, fail: 1, unrecorded: 2, usage: 64 };
```

```ts
// 0.28.0: the release hold (guard id `hold`); silent unless Where.order is set (from OPENMORALS_ORDER, by the adapters)
order.holdGuard: Guard;
order.holdFindings(ctx: GuardContext, where: Where): Finding[];   // rules hold.order | hold.failed | hold.missing | hold.changed, all ask
order.touchesOf(action: Action, parsed: ParsedCommand | null, where: Where, bylaws: Bylaws): Touch[];   // { how: 'send' | 'publish' | 'overwrite', verb, files, folders, always }
order.readOrderView(where: Where): OrderView;   // unusable | edited | approved (with the order's files by real path)
order.lastCheck(real: string, sha256: string, where: Where): LastCheck;   // none | fail | pass (with each file's recorded SHA-256)
order.namedOrder(env): string | undefined;   // OPENMORALS_ORDER, unset when blank
order.orderItems(order: Order): OrderItem[];   // { path, role: 'input' | 'output' | 'condition' }
order.readBaselines(env): BaselinesRead;   // 0.30.0: orders/baselines.jsonl in the config directory; any bad line: not ok
order.baselineCopy(env, orderReal: string, fileReal: string, orderShown: string): BaselineCopy;   // the latest baseline's copy of one file, re-hashed: { ok, data, ts, bytes } | { ok: false, error }
order.officeFiles(loaded: LoadedOrder): { path; real; format: 'xlsx' | 'docx' }[];   // the .xlsx and .docx files an order names
office.compareOffice(format: 'xlsx' | 'docx', before: Buffer, after: Buffer, opts?: { inputs?: string[]; redline?: boolean }, labels?: { before; after }): OfficeComparison;   // { status: 'pass' | 'fail' | 'not computed', lines: { check, outcome, text }[] }; a file that does not read: one 'read' line, fail
office.readWorkbook(buf: Buffer, limits?: { maxCells?: number }): { ok: true; value: Workbook } | { ok: false; error: string };
office.readDocument(buf: Buffer): { ok: true; value: WordDocument } | { ok: false; error: string };   // paragraphs { accepted, rejected, level }, tables, revisions
office.WORKBOOK_CHECKS: ['sheets', 'names', 'validation', 'formulas-to-constants', 'formulas-removed', 'errors', 'inputs', 'sum-count', 'computed'];
office.DOCUMENT_CHECKS: ['headings', 'tables', 'terms', 'untracked'];
eval.OFFICE_FALSE_ALARM_THRESHOLD: 0.05;   // set before measuring; eval reports the measured rate against it
```

Exit codes of `openmorals order check`: 0 approved, unchanged and every check passed, 1 anything failed (including a missing, invalid, unapproved or edited order, and a `before_after` condition that is "not computed"), 2 the result could not be written to the audit log, 64 usage error. `order approve`: 0 approved (or already approved unchanged), 1 not approved. `order baseline` (0.30.0): 0 taken, 1 not taken. Guide: [docs/order.md](docs/order.md).

## Audit sample

```ts
import { auditSample } from 'openmorals';

auditSample.sampleCommand(argv: readonly string[], deps?: Partial<{ env: NodeJS.ProcessEnv; now: () => Date; random: (bytes: number) => Buffer }>): { exitCode: number; stdout: string; stderr: string };
//   the whole `openmorals audit sample` (argv: the words after `sample`); random defaults to crypto.randomBytes
auditSample.drawPicks(population: readonly string[], rate: number, seedHex: string): string[];   // sorted; the same for any order of population
auditSample.pickNumber(seedHex: string, unit: string): number;   // first 48 bits of HMAC-SHA256(seed, unit) / 2^48; picked when < 1/rate
auditSample.planDraw(text: string, verified: VerifyResult, settings: SampleSettings, by: 'run' | 'session', now: Date, seedHex: string): DrawPlan;   // pure
//   DrawPlan { by; rate; read_all; remaining_before; since; seed; method; population; drawn; forced; picks; active; earlier; outside; unitProblems; summaries; sampleProblems }
auditSample.tallySamples(text: string, settings: SampleSettings): Tally;   // pure; recomputes every draw from its seed
//   Tally { draws; by; considered; picked; forced; verdicts: { total; clean; escape }; verdict_share; escape_rate; open; picks; changes; next: RateState; problems }
auditSample.parseSampleSettings(text: string): { ok: true; settings: SampleSettings } | { ok: false; error: string };
//   SampleSettings { rate: 1..1000 (10); read_all_next: 0..1000 (5); by: 'run' | 'session' ('run'); settle_minutes: 0..10080 (30) }
auditSample.scanLog(text: string, by: 'run' | 'session'): LogScan;   // units with their UnitSummary, and the sample's own events in line order
auditSample.rateState(events: readonly SampleEvent[], settings: SampleSettings): RateState;   // 1 in 1 while fewer than read_all_next units followed the latest escape or change
auditSample.findPick(events: readonly SampleEvent[], name: string): { ok: true; by; unit } | { ok: false; error: string; usage: boolean };
```

Exit codes of `openmorals audit sample`: draw 0 drawn, 1 drawn and the record does not verify, 2 unreadable or not recorded (nothing drawn), 3 nothing to draw from (nothing written), 64 usage error; `--record` 0, 1 not a pick, 2, 64; `--tally` 0, 1 the record does not verify or a draw does not recompute, 2. Guide: [docs/audit.md](docs/audit.md#openmorals-audit-sample).

## Merge verdict

```ts
import { diffClass } from 'openmorals';

diffClass.diffClassCommand(argv: readonly string[], ctx: { env: NodeJS.ProcessEnv; cwd: string; readStdin: () => Uint8Array }): { exitCode: number; stdout: string; stderr: string };
//   the whole `openmorals diff-class` (argv: the words after `diff-class`); reads its inputs, writes nothing
diffClass.diffClassCommandWith(argv, ctx, settings: DiffClassSettings | null): { exitCode: number; stdout: string; stderr: string };
//   the same, with the merge settings from the caller; null reads them as diffClassCommand does
//   DiffClassSettings { merge: MergeBylaws | undefined; source: string; problem?: string | null; notes?: readonly string[] }   // source is named in the class.off reason
diffClass.diffClassVerdictWith(argv, ctx, settings: DiffClassSettings | null): DiffClassOutcome;   // 0.14.0
//   DiffClassOutcome = { ok: true; verdict: DiffVerdict; json: boolean } | { ok: false; result: { exitCode; stdout; stderr } }
//   the same argument and input handling, returning the verdict object so a caller can add its own reasons (they may only add review)
diffClass.formatDiffClass(verdict: DiffVerdict, json: boolean): { exitCode: number; stdout: string; stderr: string };   // what diffClassCommandWith prints for that verdict
diffClass.classifyDiff(input: ClassifyInput): { ok: true; verdict: DiffVerdict } | { ok: false; error: string; line: number | null };
//   ClassifyInput { diff: string; merge: MergeBylaws | undefined; settingsProblem?: string | null; notes?: readonly string[]; base: BaseReader;
//                   reproduced?: string | null; record?: RecordFacts | null; declaredRun?: string | null; exclusions?: readonly Exclusion[]; reasonSources?: readonly ReasonSource[];
//                   declaredPaths?: readonly string[] | null; boundaryPaths?: readonly string[]; maxLines?: number; maxFiles?: number; settingsSource?: string }
//   DiffVerdict { verdict: 'review' | 'review-free'; class: 'A' | 'B'; basis: MergeClass | null; qualifies: MergeClass | null; exitCode: 0 | 1;
//                 reasons: Reason[]; files: FileVerdict[]; switchedOn: MergeClass[]; notes: string[]; cannotSee: string[]; notChecked: string[] }
//   Reason { rule: string; path: string | null; text: string }   // rule ids: doubt.*, exclude.*, tighten.*, record.*, reproduced.*, class.*, settings.*, integrity.*
diffClass.parseDiff(text: string): { ok: true; files: FileDiff[] } | { ok: false; error: string; line: number | null };   // strict; never throws
diffClass.folderReader(dir: string): BaseReader;   // regular files inside dir only, at most MAX_BASE_FILE_BYTES; memoryReader(files) for fixed contents
diffClass.exclusionsFor(path: string, exclusions?: readonly Exclusion[]): { id: string; what: string }[];
diffClass.REASON_SOURCES: readonly ReasonSource[];   // (files, ctx: IntegrityContext) => Reason[]: extra facts over the whole diff; any reason means review
diffClass.INTEGRITY_RULES: readonly IntegrityRule[];   // the test-integrity rules: { id; pattern; misses; needs: 'declared-paths' | 'boundary-paths' | 'size-line' | null; run(files, ctx) }
diffClass.integrityReasons(files: readonly FileDiff[], ctx: IntegrityContext, rules?: readonly IntegrityRule[]): Reason[];
//   IntegrityContext { base: BaseReader; declaredPaths: readonly string[] | null; boundaryPaths: readonly string[]; maxLines: number | null; maxFiles: number | null }
diffClass.notChecked(ctx: IntegrityContext, rules?: readonly IntegrityRule[]): string[];   // the rules that had no input
```

Exit codes of `openmorals diff-class`: 0 review-free, 1 review, 2 an input cannot be read (review), 64 usage error. Guide: [docs/merge-verdict.md](docs/merge-verdict.md); the test-integrity rules: [docs/test-integrity.md](docs/test-integrity.md).

## Extras (namespaced exports)

```ts
import { undo, guidance, loop, taint, packs, inbound, defer } from 'openmorals';

defer.isDeferrableRule(rule: string): boolean;          // destructive.*, online-delete.* (not *.error), adapter.mcp-delete, document.delete|empty|shrink|heading|unknown
defer.withoutDeferrable(guards: readonly Guard[]): Guard[];   // the guards with those findings dropped (the residual check)
defer.deferStep(s: DeferStepInput): DeferStep;          // { kind: 'none' | 'granted' | 'held', verdict, ... }; only an ask whose residual is allow, valid bylaws and a session id; reads and writes <configDir>/deferred
defer.promptApprovals(prompt: string, session: string | null, configDir: string, now?: Date): { user: string[]; model: string[] };
defer.bindCall(b: BindingInput, salt: string): Binding | string;   // session, cwd, tool, salted SHA-256 of the arguments, file states; a string says why it cannot be bound
defer.readQueue(configDir: string, now?: Date): QueueRead;   // { items: { item, state: 'waiting'|'approved'|'used'|'refused'|'void'|'lapsed', approvedVia?, reminded }[], unreadable, error? }
defer.queueRequest(configDir: string, req: NewRequest, now?: Date): { item: DeferItem; code: string };   // exclusive create; the code is returned once and stored only as codeHash(code)
defer.writeMarker(configDir: string, id: string, kind: 'approved'|'used'|'refused'|'void'|'reminded', body: Record<string, string>): boolean;   // false when it already exists
defer.pendingCommand(rest, o) / approveCommand(rest, o) / refuseCommand(rest, o): { stdout; stderr; exitCode };   // o: { env, now?, interactive, readLine, prompt }

undo.trash(target: string, opts: { root: string; cwd?: string; session?: string }): UndoResult<TrashedItem>;
undo.restore(id: string, opts: { root: string }): UndoResult<ListedItem>;
undo.list(opts: { root: string; all?: boolean }): UndoResult<{ items: ListedItem[]; badLines: number[] }>;
undo.purge(opts: { root: string; olderThanDays: number; confirm: boolean }): UndoResult<{ purged: string[]; failed: { id: string; message: string }[] }>;
//   UndoResult<T> = { ok: true; value: T } | { ok: false; code: UndoErrorCode; message: string }; pure planners planTrash/planRestore/planPurge are exported too

guidance.renderGuidance(bylaws: Bylaws, opts?: GuidanceOptions): string;        // the marked block
guidance.writeGuidance(file: string, bylaws: Bylaws, opts?: GuidanceOptions): WriteResult;
guidance.clearGuidance(file: string): WriteResult;
// 0.29.0: the daily tiers, rendered from a pack's principles (advice only, not checked; nothing here changes a decision)
guidance.renderDailyGuidance(principles: readonly Principle[]): string | null;   // tier 0: the `always` lines in the marked block; null when none
guidance.tierZero(principles): { ok: true; text: string } | { ok: false; error: string };   // refused over TIER0_MAX_CHARS (900)
guidance.shippedDaily(): { ok: true; principles: Principle[]; source: string } | { ok: false; error: string };
guidance.readDailyPrinciples(text: string, source: string): DailyRead;   // an invalid pack (e.g. checked_by naming a deleted rule) is refused, not rendered
guidance.skillFile(principles, activity: DailyActivity): string;   // SKILL.md: front matter (name, description) and body
guidance.skillReadme(principles, activity): string;   // README.md for people: advice only, not checked, per line what checks it, measured sizes
guidance.renderSkills(principles): RenderedFile[];   // relative to a skills folder; renderRepoFiles adds skills/ and docs/daily-risks.md
guidance.callActivities(actions: readonly Action[], bylaws: Bylaws, where: Where): ('documents' | 'forms' | 'email-and-links')[];
guidance.firstActivityText(principles, activities): string | null;   // what the hook adds as additionalContext
guidance.installDaily(dir: string, agent: string, principles): { ok: true; lines: string[] } | { ok: false; error: string; lines: string[] };   // what init writes
guidance.writeSkills(root: string, files, mark: string): SkillsResult;   // replaces a skill folder only when its README.md carries mark
guidance.RISKS: readonly Risk[];   // the 29-row catalogue; renderRisksDoc() for people, renderRisksReference() for the agent
//   GuidanceOptions { trashCommand?, restoreCommand?, loopEnforced?, taintEnforced? }; the loop and taint lines say "asks" or "blocks" from the bylaws' decision

loop.detectLoop(history: readonly HistoryEntry[], next: Action, options?: Partial<LoopOptions>): LoopVerdict;   // allow or ask, with kind and count

taint.reduceTaint(state: TaintState, event: TaintEvent, ctx: TaintContext): TaintState;
taint.judge(action: Action, state: TaintState, ctx: TaintContext): TaintVerdict;   // allow or ask (rule taint.injected-content or taint.rule-of-two)
taint.CLEAN_TAINT: TaintState;

packs.listPacks(dir?: string): { name: string; file: string; description: string }[];   // without dir: the shipped packs folder, or the packs embedded in the single-file binary
packs.embeddedPacks(): { names: string[]; read(name: string): string | null } | null;   // null unless running as the single-file binary
packs.loadPack(name: string, dir?: string): BylawsLoad;
packs.readPackText(name: string, dir?: string): { ok: true; name: string; file: string; text: string } | { ok: false; error: string };
packs.loosenings(candidate: Bylaws, baseline: Bylaws): { field: string; candidate: string; baseline: string }[];
packs.tighten(candidate: Bylaws, floor: Bylaws): { bylaws: Bylaws; ignored: Loosening[] };   // the user floor merge resolveBylaws uses
packs.PACK_NAMES: readonly ['solo-dev', 'strict', 'ci-unattended', 'production-ops', 'beginner', 'test-lock', 'information-security', 'outward-actions', 'daily', 'privacy', 'health-data', 'regulated-software'];   // test-lock (0.9.0) is an add-on of rules, off unless added; information-security and outward-actions (0.26.0) ask only and carry principles; daily (0.29.0) has no rules, its guards at the defaults, and guidance lines; privacy, health-data and regulated-software (0.31.0) refuse identifiers sent over the network and otherwise ask
// 0.25.0: principles and a disclaimer. A principle changes no decision and is never shown to an agent.
interface Principle { id: string; source?: string; checked_by?: string[]; advisory?: string; guidance?: string; activities?: Activity[] }   // exactly one of checked_by, advisory; guidance and activities (0.29.0) both or neither
packs.readPrinciples(raw: Record<string, unknown>, bylaws: Bylaws): { principles: Principle[]; disclaimer: string | null; errors: string[] };   // bylaws: the same file's validated policy
packs.guardSwitchedOff(name: string, bylaws: Bylaws): boolean;   // true for an unknown name
packs.packSummary(text: string, source: string): { ok: true; source: string; description: string; checked: Principle[]; advisory: Principle[]; disclaimer: string | null; principles: Principle[] } | { ok: false; source: string; error: string };   // principles: all, in file order (0.29.0)
packs.formatPackSummary(summary, name: string): string;   // what `openmorals packs show` prints
packs.GUARD_NAMES; packs.MAX_PRINCIPLES /* 100 */; packs.MAX_DISCLAIMER_CHARS /* 2000 */; packs.MAX_ADVISORY_CHARS /* 1000 */
```

Each module's full surface, design and limits: [docs/extras.md](docs/extras.md).
