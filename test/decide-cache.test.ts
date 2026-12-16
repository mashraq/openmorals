import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { decideCall } from '../src/adapters/claude-code.js';
import { RULE_REGEX_CACHE_MAX, cloneBylaws, compileRuleRegex, DEFAULT_BYLAWS, isSealedBylaws, parseBylaws, ruleRegexCacheSize, sealBylaws, validateBylaws } from '../src/bylaws.js';
import { decide, ruleCheck } from '../src/engine.js';
import { caseBylaws, folderSource, loadCasesFrom } from '../src/eval/cases.js';
import { scoreCases } from '../src/eval/score.js';
import type { Guard } from '../src/guard.js';
import type { Action, Bylaws, BylawsLoad, Rule } from '../src/types.js';
import { EMPTY_STATE } from '../src/types.js';
import { loadCaseFiles } from './case-loader.js';
import { REPO_ROOT } from './helpers.js';

const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
const denyEcho: Rule = { id: 'no-echo', match: { command: '^echo\\b' }, decision: 'deny', reason: 'no echo here', hard: false };

/** The same load with its bylaws (and floor) replaced by sealed copies: the path `openmorals eval` takes. */
function sealedCopy(load: BylawsLoad): BylawsLoad {
  if (!load.ok) return load.floor !== undefined ? { ...load, floor: sealBylaws(cloneBylaws(load.floor)) } : load;
  return { ...load, bylaws: sealBylaws(cloneBylaws(load.bylaws)) };
}

describe('decide: one sealed bylaws object per policy (no copy per action)', () => {
  for (const pack of [null, 'warehouse', 'outward-actions']) {
    it(`every case row is judged the same on a sealed object as on a fresh one (${pack ?? 'defaults'})`, () => {
      const base = pack === null ? undefined : parseBylaws(readFileSync(join(REPO_ROOT, 'packs', `${pack}.yaml`), 'utf8'), `pack:${pack}`);
      if (base !== undefined) assert.ok(base.ok, base.ok ? '' : base.error);
      let rows = 0;
      for (const f of loadCaseFiles()) {
        f.cases.forEach((c, i) => {
          const load = caseBylaws(c, `${f.file}#${i + 1}`, base);
          const fresh = decideCall(c.tool, c.actions, load, c.state, undefined, c.where, c.unknown);
          const sealed = sealedCopy(load);
          const once = decideCall(c.tool, c.actions, sealed, c.state, undefined, c.where, c.unknown);
          const twice = decideCall(c.tool, c.actions, sealed, c.state, undefined, c.where, c.unknown);
          assert.deepEqual(once, fresh, `${f.file}#${i + 1} ${c.label}`);
          assert.deepEqual(twice, fresh, `${f.file}#${i + 1} ${c.label} (again)`);
          if (load.ok) assert.equal(Object.isFrozen(load.bylaws), false, 'decide never freezes the caller\'s own object');
          rows++;
        });
      }
      assert.ok(rows > 1000, `only ${rows} rows`);
    });
  }

  it('a bylaws object changed after a decision is judged anew (the caller\'s object is never cached)', () => {
    const b = cloneBylaws(DEFAULT_BYLAWS);
    assert.equal(decide(exec('echo hi'), b, EMPTY_STATE).decision, 'allow');
    b.rules.push({ ...denyEcho, match: { ...denyEcho.match } });
    assert.equal(decide(exec('echo hi'), b, EMPTY_STATE).rule, 'rules.no-echo');
    // a change deep inside: the rule now names another command
    (b.rules[0] as Rule).match.command = '^printf\\b';
    assert.equal(decide(exec('echo hi'), b, EMPTY_STATE).decision, 'allow');
    assert.equal(decide(exec('printf hi'), b, EMPTY_STATE).decision, 'deny');
    b.guards.destructive.decision = 'deny';
    assert.equal(decide(exec('rm -rf build'), b, EMPTY_STATE).decision, 'deny');
    assert.equal(isSealedBylaws(b), false);
    assert.equal(Object.isFrozen(b.rules), false);
  });

  it('a sealed object cannot be changed afterwards, at any depth', () => {
    const b = sealBylaws(cloneBylaws(DEFAULT_BYLAWS));
    assert.equal(isSealedBylaws(b), true);
    assert.equal(sealBylaws(b), b, 'sealing twice is the same object');
    assert.throws(() => b.rules.push(denyEcho), TypeError);
    assert.throws(() => {
      b.guards.destructive.decision = 'allow';
    }, TypeError);
    assert.throws(() => {
      (b.guards.document?.extensions as string[]).push('ts');
    }, TypeError);
    const withRule = sealBylaws({ ...cloneBylaws(DEFAULT_BYLAWS), rules: [{ ...denyEcho, match: { ...denyEcho.match } }] });
    assert.throws(() => {
      (withRule.rules[0] as Rule).match.command = '^never$';
    }, TypeError);
    assert.equal(decide(exec('echo hi'), withRule, EMPTY_STATE).rule, 'rules.no-echo');
    const got: object[] = [];
    const spy: Guard = { id: 'spy', isHard: () => false, evaluate: (ctx) => (got.push(ctx.bylaws), []) };
    decide(exec('ls'), withRule, EMPTY_STATE, [spy]);
    decide(exec('ls'), { ok: true, bylaws: withRule, source: '<memory>' }, EMPTY_STATE, [spy]);
    assert.deepEqual(got, [withRule, withRule], 'a sealed object is used as it is, with no copy');
  });

  it('a guard whose isHard also writes to the frozen bylaws counts as hard; another guard\'s deny is kept', () => {
    const lazy: Guard = {
      id: 'lazy',
      isHard: (b) => { (b as unknown as Record<string, unknown>)['lazyDefault'] = true; return false; },
      evaluate: (ctx) => { (ctx.bylaws as unknown as Record<string, unknown>)['lazyDefault'] = true; return []; },
    };
    const denier: Guard = { id: 'denier', isHard: () => false, evaluate: () => [{ decision: 'deny', rule: 'denier.no', reason: 'no' }] };
    const d = decide(exec('ls'), DEFAULT_BYLAWS, EMPTY_STATE, [denier, lazy]);
    assert.equal(d.decision, 'deny');
    assert.notEqual(d.rule, 'engine.error');
    const alone = decide(exec('ls'), DEFAULT_BYLAWS, EMPTY_STATE, [lazy]);
    assert.deepEqual([alone.decision, alone.rule], ['deny', 'lazy.error']);
  });

  const writer: Guard = {
    id: 'writer',
    isHard: () => false,
    evaluate: (ctx) => {
      (ctx.bylaws as Bylaws).guards.destructive.decision = 'allow';
      return [];
    },
  };
  for (const sealed of [false, true]) {
    it(`a guard that writes to the bylaws fails closed and changes nothing (${sealed ? 'sealed' : 'fresh'} object)`, () => {
      const b = cloneBylaws(DEFAULT_BYLAWS);
      const policy = sealed ? sealBylaws(b) : b;
      const v = decide(exec('ls'), policy, EMPTY_STATE, [writer]);
      assert.equal(v.decision, 'ask');
      assert.equal(v.rule, 'writer.error');
      assert.equal(policy.guards.destructive.decision, 'ask');
      assert.equal(decide(exec('rm -rf build'), policy, EMPTY_STATE).decision, 'ask');
    });
  }

  it('the eval seals its own copies and leaves the bylaws it was given unsealed', () => {
    const r = loadCasesFrom(folderSource(join(REPO_ROOT, 'cases')));
    assert.ok(r.ok, r.ok ? '' : r.error);
    const given = validateBylaws(null, '<defaults>');
    assert.ok(given.ok);
    const seen = new Set<object>();
    let calls = 0;
    const spy: Guard = {
      id: 'spy',
      isHard: () => false,
      evaluate: (ctx) => {
        calls++;
        seen.add(ctx.bylaws);
        assert.equal(isSealedBylaws(ctx.bylaws as Bylaws), true, 'the guards see a sealed object');
        return [];
      },
    };
    const s = scoreCases({ ...r.value, guardFiles: r.value.guardFiles.slice(0, 3), inbound: [], diffClass: [], sessions: [] }, { bylaws: given, guards: [spy], repetitions: 1 });
    assert.ok(s.ok, s.ok ? '' : s.error);
    // rows without their own bylaws share one sealed object, judged again and again without a copy
    assert.ok(calls > 100 && seen.size * 4 < calls, `${seen.size} objects for ${calls} calls`);
    assert.equal(isSealedBylaws(given.bylaws), false);
    assert.equal(Object.isFrozen(given.bylaws.guards), false);
  });
});

describe('compileRuleRegex: compiled once per source and flags', () => {
  it('returns the same frozen RegExp for the same source, and judges as a new one does', () => {
    const src = '\\bpay(ment)?s?\\b.*--live';
    const a = compileRuleRegex(src);
    assert.equal(compileRuleRegex(src), a);
    assert.equal(compileRuleRegex(src, 'i'), a);
    assert.ok(Object.isFrozen(a));
    for (const s of ['PAYMENTS go --live', 'pay --live', 'payday --live', 'payment --test']) assert.equal(a.test(s), new RegExp(src, 'i').test(s), s);
  });

  it('keeps flags apart: the same source with other flags is another RegExp', () => {
    const i = compileRuleRegex('^abc$');
    const plain = compileRuleRegex('^abc$', '');
    assert.notEqual(i, plain);
    assert.equal(i.test('ABC'), true);
    assert.equal(plain.test('ABC'), false);
    assert.equal(compileRuleRegex('^abc$', ''), plain);
  });

  it('a stateful flag (g or y) is never cached: each call gets its own RegExp, and lastIndex never leaks', () => {
    for (const flags of ['g', 'y', 'gi', 'iy']) {
      const r1 = compileRuleRegex('a', flags);
      const r2 = compileRuleRegex('a', flags);
      assert.notEqual(r1, r2, flags);
      assert.equal(Object.isFrozen(r1), false);
      assert.equal(r1.test('a'), true);
      assert.equal(r1.lastIndex, 1);
      assert.equal(r1.test('a'), false, 'r1 kept its own lastIndex');
      assert.equal(r2.test('a'), true, `r2 starts at 0 (${flags})`);
    }
  });

  it('a cached RegExp cannot be changed by a caller: lastIndex and compile() throw, and the cache still judges right', () => {
    const re = compileRuleRegex('^safe$');
    assert.throws(() => {
      re.lastIndex = 3;
    }, TypeError);
    assert.throws(() => (re as RegExp & { compile(p: string): RegExp }).compile('.*'), TypeError);
    assert.equal(compileRuleRegex('^safe$').test('anything else'), false);
    // the prototype's compile goes round the own one: V8 changes the pattern, then throws on the frozen lastIndex
    const proto = RegExp.prototype as RegExp & { compile(p: string): RegExp };
    assert.throws(() => proto.compile.call(re, '.*'), TypeError);
    const fresh = compileRuleRegex('^safe$');
    assert.notEqual(fresh, re, 'a recompiled RegExp is not handed out again');
    assert.equal(fresh.test('anything else'), false);
    assert.equal(compileRuleRegex('^safe$').test('SAFE'), true);
    const rule: Rule = { id: 'r', match: { command: '^safe$' }, decision: 'deny', reason: 'r', hard: false };
    assert.equal(ruleCheck(rule, exec('safe'), null).outcome, 'match');
    assert.equal(ruleCheck(rule, exec('safe'), null).outcome, 'match', 'a second test on the shared RegExp');
  });

  it('an invalid source throws every time and is not kept', () => {
    const before = ruleRegexCacheSize();
    assert.throws(() => compileRuleRegex('(unclosed'), SyntaxError);
    assert.throws(() => compileRuleRegex('(unclosed'), SyntaxError);
    assert.equal(ruleRegexCacheSize(), before);
  });

  it('is bounded: many distinct sources never grow it past the limit, and an old source still compiles', () => {
    const first = compileRuleRegex('^first-of-many$');
    for (let n = 0; n < RULE_REGEX_CACHE_MAX + 50; n++) compileRuleRegex(`^bound-${n}$`);
    assert.ok(ruleRegexCacheSize() <= RULE_REGEX_CACHE_MAX, String(ruleRegexCacheSize()));
    const again = compileRuleRegex('^first-of-many$');
    assert.equal(again.test('FIRST-OF-MANY'), true);
    assert.equal(again.source, first.source);
  });
});
