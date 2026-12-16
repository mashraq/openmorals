import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { decide } from '../src/engine.js';
import { AGENT_DEFINITION_FILES, isProtectedPath } from '../src/guards/self-protect.js';
import { AGENT_FOLDERS } from '../src/hosts/folders.js';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { PROTECTED_IN_ROOT } from '../src/sandbox/index.js';
import type { Action } from '../src/types.js';

const STATE = { toolCalls: 1, tokens: 0, prevTokens: 0 };
const WHERE = { cwd: '/work/app', home: '/home/u', realpath: (p: string) => p };

function write(path: string): Action {
  return { kind: 'write', path, tool: 'Write' };
}

describe('self-protect: the hook files of agents without an adapter (0.54.0)', () => {
  const hooked = [
    '/work/app/.grok/hooks/guard.json',
    '/home/u/.grok/hooks/openmorals.json',
    '/work/app/.cursor/hooks.json',
    '/home/u/.cursor/hooks.json',
    '/work/app/.agents/hooks.json',
    '/home/u/.gemini/config/hooks.json',
    'C:\\Users\\u\\.cursor\\hooks.json',
    // Copilot CLI, Factory Droid, Mistral Vibe, Kimi Code CLI and Qwen Code (0.60.0)
    '/work/app/.github/hooks/openmorals.json',
    '/work/app/.github/copilot/settings.json',
    '/work/app/.github/copilot/settings.local.json',
    '/home/u/.copilot/hooks/guard.json',
    '/home/u/.copilot/settings.json',
    '/work/app/.factory/settings.json',
    '/work/app/.factory/settings.local.json',
    '/work/app/.factory/hooks.json',
    '/work/app/.factory/hooks/hooks.json',
    '/home/u/.factory/settings.json',
    '/work/app/.vibe/hooks.toml',
    '/home/u/.vibe/hooks.toml',
    '/home/u/.kimi-code/config.toml',
    '/work/app/.qwen/settings.json',
    '/home/u/.qwen/settings.json',
    'C:\\Users\\u\\.factory\\hooks.json',
  ];
  for (const p of hooked) {
    it(`asks before a write to ${p}`, () => {
      assert.ok(isProtectedPath(p), p);
      const v = decide(write(p), DEFAULT_BYLAWS, STATE, undefined, WHERE);
      assert.equal(v.decision, 'ask');
      assert.equal(v.rule, 'self-protect.write');
      assert.match(v.reason, /an agent's hook or plugin settings, which can switch openmorals off/);
    });
  }
  for (const p of ['/work/app/.cursor/rules/style.mdc', '/work/app/.agents/skills/x/SKILL.md', '/work/app/.grok/settings.json', '/work/app/.cursor/hooks.json.bak', '/work/app/my.grok/hooks/x',
    '/work/app/.github/workflows/ci.yml', '/work/app/.github/copilot-instructions.md', '/work/app/.github/copilot/notes.md', '/home/u/.copilot/config.json',
    '/work/app/.factory/settings.json.bak', '/work/app/.vibe/config.toml', '/home/u/.kimi-code/history.json', '/work/app/.qwen/QWEN.md', '/work/app/x.qwen/settings.json']) {
    it(`leaves ${p} alone`, () => assert.equal(isProtectedPath(p), false, p));
  }
  it('git hooks keep their own reason', () => {
    const v = decide(write('/work/app/.git/hooks/pre-commit'), DEFAULT_BYLAWS, STATE, undefined, WHERE);
    assert.match(v.reason, /a git hook or hook manager file/);
  });
  it('every project hook file the capability table names for a host is protected', () => {
    for (const h of HOST_CAPABILITIES) {
      for (const f of h.hookFiles) {
        if (!f.startsWith('.') && !f.startsWith('~/')) continue;
        const p = f.replace(/^~\//, '/home/u/').replace(/^\./, '/work/app/.').replace(/\*\.json$/, 'x.json');
        assert.ok(isProtectedPath(p.endsWith('/') ? `${p}x.js` : p), `${h.id}: ${f}`);
      }
    }
  });
  it('the sandbox keeps the project-level files read-only', () => {
    for (const f of ['.grok/hooks', '.cursor/hooks.json', '.agents/hooks.json', '.github/hooks', '.github/copilot/settings.json', '.github/copilot/settings.local.json', '.factory/settings.json', '.factory/settings.local.json', '.factory/hooks.json', '.factory/hooks', '.vibe/hooks.toml', '.qwen/settings.json']) assert.ok(PROTECTED_IN_ROOT.includes(f), f);
  });
});

describe('self-protect: installed plugins and extensions and managed settings (0.61.0)', () => {
  const installed = [
    '/home/u/.claude/plugins/cache/mkt/p/1.0.0/hooks/hooks.json',
    '/home/u/.claude/plugins/installed_plugins.json',
    '/etc/claude-code/managed-settings.json',
    '/etc/claude-code/managed-settings.d/10-x.json',
    '/Library/Application Support/ClaudeCode/managed-settings.json',
    'C:\\Program Files\\ClaudeCode\\managed-settings.json',
    '/home/u/.codex/plugins/cache/mkt/p/1.0.0/hooks/hooks.json',
    '/etc/codex/config.toml',
    '/home/u/.gemini/extensions/ext/gemini-extension.json',
  ];
  for (const p of installed) {
    it(`asks before a write to ${p}, with its own reason`, () => {
      assert.ok(isProtectedPath(p), p);
      const v = decide(write(p), DEFAULT_BYLAWS, STATE, undefined, WHERE);
      assert.equal(v.decision, 'ask');
      assert.equal(v.rule, 'self-protect.write');
      assert.match(v.reason, /an agent's installed plugin or extension or its managed settings/);
    });
  }
  for (const p of ['/work/app/.claude-plugin/plugin.json', '/work/app/etc/claude-code/x', '/work/app/etc/codex/config.toml', '/work/app/my.claude/plugins/x.json',
    '/work/app/.claude/plugins-notes.md', '/work/app/.gemini/extensions-notes.md', '/work/app/.codex/plugins.md', '/work/app/docs/claudecode/managed-settings.md']) {
    it(`leaves ${p} alone`, () => assert.equal(isProtectedPath(p), false, p));
  }
});

describe('self-protect: agent definitions and workflow scripts', () => {
  const defined = [
    '/work/app/.claude/agents/reviewer.md',
    '/home/u/.claude/agents/review/deep.md',
    '/work/app/packages/api/.claude/agents/x.md',
    '/work/app/.claude/workflows/audit.js',
    '/home/u/.claude/workflows/triage.js',
    'C:\\Users\\u\\.claude\\workflows\\audit.js',
    '/work/app/.codex/agents/r.toml',
    '/home/u/.gemini/agents/r.md',
    '/work/app/.cursor/agents/r.md',
    '/home/u/.grok/agents/r.md',
    '/work/app/.github/agents/r.agent.md',
    '/home/u/.copilot/agents/r.agent.md',
    '/work/app/.opencode/agents/r.md',
    '/home/u/.config/opencode/agents/r.md',
    '/work/app/.vibe/agents/r.toml',
    '/home/u/.qwen/agents/r.md',
    '/work/app/.factory/droids/r.md',
    '/work/app/.agents/agents/r/agent.md',
    '/work/app/.agents/agents.json',
    '/home/u/.gemini/config/agents/r.md',
    '/home/u/.gemini/config/agents.json',
    '/work/app/.kimi-code/agents/r.md',
    '/home/u/.agents/agents/r.md',
  ];
  for (const p of defined) {
    it(`asks before a write to ${p}, with its own reason`, () => {
      assert.ok(isProtectedPath(p), p);
      const v = decide(write(p), DEFAULT_BYLAWS, STATE, undefined, WHERE);
      assert.equal(v.decision, 'ask');
      assert.equal(v.rule, 'self-protect.write');
      assert.match(v.reason, /an agent definition or workflow script, which tells the next agent or the next step of a scripted run what to do/);
    });
  }
  for (const p of ['/work/app/docs/agents/r.md', '/work/app/src/workflows/a.js', '/work/app/.claude/agents-notes.md', '/work/app/.claude/workflows.md', '/work/app/my.claude/agents/r.md',
    '/work/app/.github/workflows/ci.yml', '/work/app/.factory/droids.md', '/work/app/agents/r.md', '/work/app/.opencode/agent/review.md', '/work/app/opencode/agents/r.md',
    '/work/app/.gemini/config/agents-notes.json', '/work/app/.agents/agents.json.bak', '/work/app/.claude/agent-memory/r/MEMORY.md']) {
    it(`leaves ${p} alone`, () => assert.equal(isProtectedPath(p), false, p));
  }
  it('every sub-agent folder the agent folder table names for a host this guard knows is protected', () => {
    const known = new Set(['claude-code', 'codex', 'gemini-cli', 'cursor', 'grok-build', 'copilot-cli', 'opencode', 'mistral-vibe', 'qwen-code', 'factory-droid', 'antigravity']);
    let checked = 0;
    for (const a of AGENT_FOLDERS) {
      if (!known.has(a.id)) continue;
      for (const f of a.agentFolders) {
        if (/commands$/.test(f)) continue;
        checked++;
        assert.ok(isProtectedPath(`/home/u/${f}/x.md`), `${a.id}: ${f}`);
      }
    }
    assert.ok(checked >= 12, `only ${checked} folders checked`);
  });
  it('is one list, exported', () => assert.ok(AGENT_DEFINITION_FILES.length > 0));
});
