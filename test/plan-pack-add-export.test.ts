import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import * as om from '../src/index.js';
import { planPackAdd as plannerOfPacksAdd } from '../src/packs/add.js';
import { tempDir } from './helpers.js';

// 0.68.0: the planner behind `openmorals packs add` is a Preview export of the package entry point, so a program can
// merge its own pack text into a project file under the same rules: only tighter, an id clash refused, a result that
// does not load refused. It is read from the entry point by name, so each row fails on its own when it is not exported.

type Planner = typeof plannerOfPacksAdd;

function exported(): Planner {
  const f = (om as unknown as Record<string, unknown>)['planPackAdd'];
  assert.equal(typeof f, 'function', 'planPackAdd is not exported from the package entry point');
  return f as Planner;
}

const FILE = [
  'version: 1',
  '# our own rules',
  'guards:',
  '  destructive:',
  '    decision: deny',
  'rules:',
  '  - id: no-force-push',
  '    match: { command: "\\\\bgit push\\\\b.*--force" }',
  '    decision: deny',
  '    reason: "force-push rewrites shared history"',
  '    hard: true',
  'principles:',
  '  - id: history-is-kept',
  '    source: https://example.com/history',
  '    checked_by: [no-force-push]',
  '',
].join('\n');

/** The project file written to a temporary folder, so a row can check the bytes on disk did not change. */
function projectFile(text: string = FILE): { path: string; text: string } {
  const path = join(tempDir('plan-pack-add'), 'openmorals.yaml');
  writeFileSync(path, text);
  return { path, text };
}

describe('planPackAdd from the package entry point (Preview, 0.68.0)', () => {
  it('refuses a pack text that would loosen a rule of the file, and leaves the file text as it was', () => {
    const f = projectFile();
    const looser = [
      'version: 1\nrules:\n  - id: no-force-push\n    match: { command: "\\\\bgit push\\\\b.*--force" }\n    decision: ask\n    reason: "force-push rewrites shared history"\n    hard: true\n',
      'version: 1\nrules:\n  - id: no-force-push\n    match: { command: "\\\\bgit push\\\\b.*--force" }\n    decision: deny\n    reason: "force-push rewrites shared history"\n',
    ];
    for (const pack of looser) {
      const plan = exported()(readFileSync(f.path, 'utf8'), 'openmorals.yaml', pack, 'mine');
      assert.equal(plan.ok, false, pack);
      assert.ok(!plan.ok && plan.fields.some((x) => x === 'rules.no-force-push' || x.startsWith('rules.no-force-push.')), plan.ok ? 'planned' : plan.error);
      assert.equal('text' in plan, false, 'a refused plan carries no text');
      assert.equal(readFileSync(f.path, 'utf8'), f.text);
    }
  });

  it('refuses an id clash: a rule or a principle in both with other content, even when the pack is stricter', () => {
    const f = projectFile();
    const cases: readonly [string, string][] = [
      ['version: 1\nrules:\n  - id: no-force-push\n    match: { command: "\\\\bgit push\\\\b" }\n    decision: deny\n    reason: "no push at all"\n    hard: true\n', 'rules.no-force-push'],
      ['version: 1\nguards:\n  destructive: {}\nprinciples:\n  - id: history-is-kept\n    source: https://example.com/other\n    checked_by: [destructive]\n', 'principles.history-is-kept'],
    ];
    for (const [pack, field] of cases) {
      const plan = exported()(f.text, 'openmorals.yaml', pack, 'mine');
      assert.ok(!plan.ok && plan.fields.includes(field), plan.ok ? `planned: ${pack}` : plan.error);
      assert.equal(readFileSync(f.path, 'utf8'), f.text);
    }
  });

  it('yields the new text and the list of changes for a pack text that only adds a deny rule', () => {
    const f = projectFile();
    const pack = 'version: 1\nrules:\n  - id: no-pipe-to-shell\n    match: { command: "curl[^|]*\\\\|\\\\s*(ba)?sh" }\n    decision: deny\n    reason: "a script piped from the network runs unread"\n';
    const plan = exported()(f.text, 'openmorals.yaml', pack, 'mine');
    assert.ok(plan.ok, plan.ok ? '' : plan.error);
    assert.deepEqual(plan.changes, ['rules: added no-pipe-to-shell']);
    assert.ok(plan.text.startsWith(f.text.trimEnd().split('\nprinciples:')[0] ?? '?'), 'the lines before the rules changed');
    assert.ok(plan.text.includes('# our own rules'), 'a comment was lost');
    const before = om.parseBylaws(f.text, 'openmorals.yaml', om.DEFAULT_BYLAWS, true);
    const after = om.parseBylaws(plan.text, 'openmorals.yaml', om.DEFAULT_BYLAWS, true);
    assert.ok(before.ok && after.ok, after.ok ? '' : after.error);
    assert.deepEqual(after.bylaws.rules.map((r) => [r.id, r.decision]), [['no-force-push', 'deny'], ['no-pipe-to-shell', 'deny']]);
    assert.deepEqual(om.packs.loosenings(after.bylaws, before.bylaws), []);
    const again = exported()(plan.text, 'openmorals.yaml', pack, 'mine');
    assert.deepEqual(again, { ok: true, text: plan.text, changes: [] });
    assert.equal(readFileSync(f.path, 'utf8'), f.text, 'the planner wrote the file');
  });

  it('does not take a looser setting from a pack text: the file keeps its stricter value and nothing changes', () => {
    const f = projectFile();
    const pack = 'version: 1\nguards:\n  destructive:\n    decision: allow\n    allow_targets: [build]\n';
    const plan = exported()(f.text, 'openmorals.yaml', pack, 'mine');
    assert.deepEqual(plan, { ok: true, text: f.text, changes: [] });
  });

  it('refuses a file that does not load, and a pack text that does not load', () => {
    const plan = exported()('version: 1\nguards: { destructive: { decision: maybe } }\n', 'openmorals.yaml', 'version: 1\n', 'mine');
    assert.equal(plan.ok, false);
    const bad = exported()(FILE, 'openmorals.yaml', 'version: 1\nrules: [\n', 'mine');
    assert.equal(bad.ok, false);
  });

  it('is the planner openmorals packs add uses', () => {
    assert.equal(exported(), plannerOfPacksAdd);
  });
});
