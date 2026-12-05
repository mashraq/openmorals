import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runClaudeCodeHook } from '../src/adapters/claude-code.js';
import { runCodexHook } from '../src/adapters/codex/index.js';
import { runGeminiHook } from '../src/adapters/gemini-cli/index.js';
import { runOpenclawHook } from '../src/adapters/openclaw/index.js';
import { runOpencodeHook } from '../src/adapters/opencode/index.js';
import { parseBylaws } from '../src/bylaws.js';
import { heldNotice } from '../src/defer/index.js';
import { oneLine, visibleLine } from '../src/oneline.js';
import { tempDir } from './helpers.js';

// P-12 (0.58.2): every host shows a rule's reason as one plain line, `openmorals <decision> [<rule>]: <reason>`.
// A reason written as a YAML block (`reason: |`) used to carry its line breaks into the notice on every host.

const BYLAWS = `version: 1
rules:
  - id: two-lines
    decision: ask
    match: { command: "^touch " }
    reason: |
      First line of why.
      Second line   with\tspaces.
  - id: folded-deny
    decision: deny
    match: { command: "^chmod " }
    reason: >-
      A deny reason

      over two paragraphs.
  - id: blank
    decision: ask
    match: { command: "^mkfifo " }
    reason: "  \\n  "
`;

const HOSTS: ReadonlyArray<readonly [string, (cwd: string, command: string, env: NodeJS.ProcessEnv) => string]> = [
  ['Claude Code', (cwd, c, env) => runClaudeCodeHook(JSON.stringify({ session_id: 's1', cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: c } }), { env }).stdout],
  ['Codex', (cwd, c, env) => runCodexHook(JSON.stringify({ session_id: 's1', cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command: c } }), { env }).stdout],
  ['Gemini CLI', (cwd, c, env) => runGeminiHook(JSON.stringify({ session_id: 's1', cwd, hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command: c } }), { env }).stdout],
  ['opencode', (cwd, c, env) => runOpencodeHook(JSON.stringify({ event: 'tool.execute.before', api: 'v2', sessionID: 's1', callID: 'c1', tool: 'bash', args: { command: c }, cwd }), { env }).stdout],
  ['OpenClaw', (cwd, c, env) => runOpenclawHook(JSON.stringify({ event: 'before_tool_call', toolName: 'exec', params: { command: c }, toolCallId: 'c1', sessionId: 's1', cwd }), { env }).stdout],
];

/** Every string in the host's JSON answer that names the rule (OpenClaw's approval title names it without the reason). */
function notices(stdout: string, rule: string): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (v.includes(`[${rule}`)) out.push(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(JSON.parse(stdout));
  return out;
}

describe('a rule reason is one line on every host (P-12)', () => {
  it('oneLine folds every run of whitespace and control characters into one space and trims', () => {
    assert.equal(oneLine('  a\r\n b\t\tc\u2028d\u0007e\u0085f  '), 'a b c d e f');
    assert.equal(oneLine('one line'), 'one line');
    assert.equal(oneLine('a\u200bb\u202ec\u2066d\u200de'), 'a b c d\u200de');
  });

  it('visibleLine keeps a command on one line without hiding a line break or an invisible character', () => {
    assert.equal(visibleLine('ls # list files\nrm -rf ~/project'), 'ls # list files ⏎ rm -rf ~/project');
    assert.equal(visibleLine('a\r\nb\tc\u202ed'), 'a ⏎ b c\\u202ed');
  });

  it('a block reason is one line once loaded, and a blank one falls back to the rule id', () => {
    const load = parseBylaws(BYLAWS, 'openmorals.yaml');
    assert.ok(load.ok, load.ok ? '' : load.error);
    const reasons = Object.fromEntries(load.bylaws.rules.map((r) => [r.id, r.reason]));
    assert.equal(reasons['two-lines'], 'First line of why. Second line with spaces.');
    assert.equal(reasons['folded-deny'], 'A deny reason over two paragraphs.');
    assert.equal(reasons['blank'], 'matched your rule blank');
  });

  for (const [host, run] of HOSTS) {
    for (const [command, rule, reason] of [
      ['touch x', 'rules.two-lines', 'First line of why. Second line with spaces.'],
      ['chmod 600 x', 'rules.folded-deny', 'A deny reason over two paragraphs.'],
    ] as const) {
      it(`${host}: \`${command}\` is shown as one line with [${rule}] and its reason`, () => {
        const home = tempDir('one-line-home');
        const proj = tempDir('one-line-proj');
        writeFileSync(join(proj, 'openmorals.yaml'), BYLAWS);
        const stdout = run(proj, command, { OPENMORALS_HOME: home, OPENMORALS_UNATTENDED: '' });
        const shown = notices(stdout, rule);
        assert.ok(shown.length > 0, `no notice names ${rule}: ${stdout}`);
        for (const s of shown) {
          assert.doesNotMatch(s, /[\r\n\u2028\u2029]/, `a line break in: ${JSON.stringify(s)}`);
          if (s.includes(`[${rule}]:`)) assert.ok(s.includes(`[${rule}]: ${reason}`), `the reason is not in: ${s}`);
        }
        assert.ok(shown.some((s) => s.includes(`[${rule}]: ${reason}`)), `no notice gives the reason: ${stdout}`);
      });
    }
  }

  it('the held notice is one line, and shows where the command it holds breaks a line', () => {
    const notice = heldNotice('h1', 'abc123', 'ls # list files\nrm -rf ~/project', 'rules.x\n', 'why\n  more');
    assert.doesNotMatch(notice, /[\r\n]/);
    assert.ok(notice.includes('not run: ls # list files ⏎ rm -rf ~/project [rules.x: why more].'), notice);
  });
});
