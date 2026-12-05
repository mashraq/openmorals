import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { decide } from '../src/engine.js';
import { isProtectedPath } from '../src/guards/self-protect.js';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { PROTECTED_IN_ROOT } from '../src/sandbox/index.js';
import type { Action } from '../src/types.js';

const STATE = { toolCalls: 1, tokens: 0, prevTokens: 0 };
const WHERE = { cwd: '/work/app', home: '/home/u', realpath: (p: string) => p };

function write(path: string): Action {
  return { kind: 'write', path, tool: 'Write' };
}

describe('self-protect: the hook files of agents without an adapter (0.53.0)', () => {
  const hooked = [
    '/work/app/.grok/hooks/guard.json',
    '/home/u/.grok/hooks/openmorals.json',
    '/work/app/.cursor/hooks.json',
    '/home/u/.cursor/hooks.json',
    '/work/app/.agents/hooks.json',
    '/home/u/.gemini/config/hooks.json',
    'C:\\Users\\u\\.cursor\\hooks.json',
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
  for (const p of ['/work/app/.cursor/rules/style.mdc', '/work/app/.agents/skills/x/SKILL.md', '/work/app/.grok/settings.json', '/work/app/.cursor/hooks.json.bak', '/work/app/my.grok/hooks/x']) {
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
    for (const f of ['.grok/hooks', '.cursor/hooks.json', '.agents/hooks.json']) assert.ok(PROTECTED_IN_ROOT.includes(f), f);
  });
});
