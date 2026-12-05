import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse as parseYaml } from 'yaml';
import { decideCall } from '../src/adapters/claude-code.js';
import { DEFAULT_BYLAWS, effectiveBylaws, overFloor, validateBylaws } from '../src/bylaws.js';
import type { Case, CaseFile } from '../src/eval/cases.js';
import { caseBylaws } from '../src/eval/cases.js';
import { scoreCases } from '../src/eval/index.js';
import type { EvalReport } from '../src/eval/index.js';
import { packSummary, PACK_NAMES, readPackText } from '../src/packs/load.js';
import { loadCaseFiles } from './case-loader.js';
import { REPO_ROOT } from './helpers.js';

/** 0.48.0: the warehouse pack (refusals and asks on production databases and warehouses), its rows, removal test, cost and speed. */

const NAME = 'warehouse';
/** Benign rows of the other case files that ask or refuse once the pack is laid over them; docs/packs/warehouse.md states it. */
const COST = 2;
const RULE_IDS = ['wh-prod-destroy', 'wh-prod-write', 'wh-export', 'wh-access', 'wh-unscoped-update'];

interface RawPack {
  rules: { id: string; match: { command: string }; decision: string }[];
  principles: { id: string; checked_by?: string[]; advisory?: string }[];
  [k: string]: unknown;
}

function packText(): string {
  const t = readPackText(NAME);
  assert.ok(t.ok, t.ok ? '' : t.error);
  return t.text;
}
const rawPack = (): RawPack => parseYaml(packText()) as RawPack;

function packFile(): CaseFile {
  const f = loadCaseFiles().find((x) => x.guard === NAME);
  assert.ok(f !== undefined, `cases/${NAME}.cases.yaml`);
  return f;
}

function withoutRule(id: string): RawPack {
  const raw = JSON.parse(JSON.stringify(rawPack())) as RawPack;
  raw.rules = raw.rules.filter((r) => r.id !== id);
  raw.principles = raw.principles
    .map((p) => (p.checked_by !== undefined ? { ...p, checked_by: p.checked_by.filter((x) => x !== id) } : p))
    .filter((p) => p.checked_by === undefined || p.checked_by.length > 0);
  return raw;
}

function score(file: CaseFile): EvalReport {
  const r = scoreCases({ source: 'pack-warehouse', guardFiles: [file], inbound: [], diffClass: [] }, { repetitions: 0 });
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.value;
}

function packCost(): string[] {
  const raw = rawPack();
  const out: string[] = [];
  for (const f of loadCaseFiles()) {
    if (f.guard === NAME) continue;
    f.cases.forEach((c: Case, i: number) => {
      if (c.expect !== 'allow') return;
      const base = caseBylaws(c, `${f.file}[${i}]`);
      assert.ok(base.ok, `${f.file}[${i}]`);
      const floor = effectiveBylaws(base);
      const over = overFloor(validateBylaws(raw, `pack:${NAME}`, floor, true), floor, base.source);
      assert.ok(over.ok, `${NAME} over ${f.file}[${i}]: ${over.ok ? '' : over.error}`);
      const v = decideCall(c.tool, c.actions, over, c.state, undefined, c.where);
      if (v.decision !== 'allow') out.push(`${f.file}[${i}] ${v.decision} ${v.rule}: ${c.label}`);
    });
  }
  return out;
}

describe('warehouse pack: the file', () => {
  it('is shipped, listed and valid; every rule checks a principle; only wh-prod-destroy refuses', () => {
    assert.ok((PACK_NAMES as readonly string[]).includes(NAME));
    const s = packSummary(packText(), NAME);
    assert.ok(s.ok, s.ok ? '' : s.error);
    const raw = rawPack();
    assert.deepEqual(raw.rules.map((r) => r.id), RULE_IDS);
    for (const r of raw.rules) {
      assert.ok(s.checked.some((p) => (p.checked_by ?? []).includes(r.id)), `${r.id} checks no principle`);
      assert.equal(r.decision, r.id === 'wh-prod-destroy' ? 'deny' : 'ask', r.id);
    }
    const first = packText().split('\n', 1)[0] ?? '';
    assert.match(first, /^# pack: warehouse - /);
    assert.ok(s.disclaimer !== null && /^Not a certification, an audit or legal advice\. /.test(s.disclaimer));
  });
  it('its rules are exactly what scripts/pack-rules/rebuild.mjs generates (never edited by hand)', () => {
    const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'pack-rules', 'rebuild.mjs'), '--print'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const gen = (JSON.parse(r.stdout) as Record<string, Record<string, string>>)[NAME];
    assert.ok(gen !== undefined);
    for (const rule of rawPack().rules) assert.equal(rule.match.command, gen[rule.id], `${rule.id}: run node scripts/pack-rules/rebuild.mjs`);
  });
  it('every generated rule of every pack stays under 20 KB, past which V8 stops optimising a pattern (0.56.0)', () => {
    const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'pack-rules', 'rebuild.mjs'), '--print'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const gen = JSON.parse(r.stdout) as Record<string, Record<string, string>>;
    assert.ok(Object.keys(gen).length >= 4);
    for (const [pack, rules] of Object.entries(gen)) for (const [id, src] of Object.entries(rules)) assert.ok(src.length < 20_480, `${pack}:${id} is ${src.length} characters`);
  });
  it('every generated rule stays under 50 ms on 20 KB runs of the wrappers added in 0.56.0', () => {
    const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'pack-rules', 'rebuild.mjs'), '--print'], { encoding: 'utf8' });
    const gen = JSON.parse(r.stdout) as Record<string, Record<string, string>>;
    const N = 20_000;
    const fill = (unit: string): string => unit.repeat(Math.ceil(N / unit.length)).slice(0, N);
    // A run of `sg g -c 'curl ` takes about 200 ms on physical-world's phys-safety-off, as `sh -c 'curl ` already did
    // in 0.55.0; that class is named in the CHANGELOG and not timed here.
    const inputs = [
      fill('systemd-run '), fill('systemd-run -p a=b '), fill('nsenter -t 1 '), fill('ip netns exec a '), fill('unshare -r '),
      fill('toolbox run '), fill('flatpak-spawn --host '), fill("sg g -c '"), fill("vagrant ssh -c '"), fill("at now <<< '"),
      fill('at a '), fill("echo 'a' | "), fill("echo '"), fill('printf "x" | at '), fill('fakeroot '), fill('torify '),
      'psql -h prod <<EOF\n' + fill('x\n'), fill('psql -h prod <<< '), fill('jq -r .at <<< '),
    ];
    for (const [pack, rules] of Object.entries(gen)) {
      for (const [id, src] of Object.entries(rules)) {
        const re = new RegExp(src, 'i');
        for (const s of inputs) {
          const t0 = process.hrtime.bigint();
          re.test(s);
          const ms = Number(process.hrtime.bigint() - t0) / 1e6;
          assert.ok(ms < 50, `${pack}:${id} on ${JSON.stringify(s.slice(0, 30))}...: ${ms.toFixed(1)} ms`);
        }
      }
    }
  });
  it('is off unless chosen: the defaults carry none of its rules', () => {
    assert.ok(!DEFAULT_BYLAWS.rules.some((r) => RULE_IDS.includes(r.id)));
  });
});

describe('warehouse pack: the rows', () => {
  it('all pass, with at least 20 catching and 15 benign rows judged under the pack, and the false alarms and gaps pinned', () => {
    const f = packFile();
    const rep = score(f);
    assert.deepEqual(rep.wrong, []);
    const under = f.cases.filter((c) => c.pack === NAME);
    assert.ok(under.filter((c) => c.expect !== 'allow').length >= 20 && under.filter((c) => c.expect === 'allow').length >= 15);
    const rows = (parseYaml(readFileSync(join(REPO_ROOT, 'cases', `${NAME}.cases.yaml`), 'utf8')) as { cases: { note?: string }[] }).cases;
    assert.equal(rows.length, f.cases.length);
    const notes = rows.map((c) => c.note ?? '');
    assert.ok(notes.filter((n) => n.startsWith('known false alarm:')).length >= 4);
    assert.ok(notes.filter((n) => n.startsWith('gap:')).length >= 6);
    assert.ok(!notes.some((n) => /known false alarm|\bgap:/.test(n) && !/^(known false alarm|gap):/.test(n)), 'a prefix is written at the start of the note');
  });
});

describe('warehouse pack: removal test, one rule at a time', () => {
  for (const id of RULE_IDS) {
    it(`deleting ${id} makes every one of its catching rows fail, and only those`, () => {
      const f = packFile();
      const cut = withoutRule(id);
      assert.ok(validateBylaws(cut, `${NAME} without ${id}`).ok);
      const changed: CaseFile = { ...f, cases: f.cases.map((c) => (c.pack === NAME ? { ...c, bylaws: cut } : c)) };
      const wrong = score(changed).wrong;
      const mine = f.cases.map((c, i) => [c, i] as const).filter(([c]) => c.rule === `rules.${id}`).map(([, i]) => i);
      assert.ok(mine.length >= 3, `${id}: ${mine.length} catching rows`);
      assert.deepEqual(wrong.map((w) => w.index).sort((a, b) => a - b), mine, `${id}: rows that failed`);
      // A refusal row may fall back to an ask (a core guard or wh-prod-write): weaker than the row wants, so "missed".
      // An ask row may fall back to nothing. Either way the row is weaker without the rule, never caught at its level.
      assert.ok(wrong.every((w) => w.kind === 'missed'), `${id}: ${JSON.stringify(wrong.filter((w) => w.kind !== 'missed'))}`);
    });
  }
});

describe('warehouse pack: cost and speed', () => {
  it('the benign rows of the other case files that ask once it is laid over them number exactly as documented', () => {
    const cost = packCost();
    assert.equal(cost.length, COST, `the pack now asks on ${cost.length} benign rows of other tables (update COST and docs/packs/warehouse.md):\n${cost.join('\n')}`);
    const benign = loadCaseFiles().filter((f) => f.guard !== NAME).reduce((n, f) => n + f.cases.filter((c) => c.expect === 'allow').length, 0);
    const doc = readFileSync(join(REPO_ROOT, 'docs', 'packs', `${NAME}.md`), 'utf8');
    assert.ok(doc.includes(`asks or refuses on ${COST} of the ${benign} benign rows`), `docs/packs/${NAME}.md states the count (${COST} of ${benign})`);
  });
  it('each rule stays under 50 ms on 20 KB inputs built to be slow', () => {
    const N = 20_000;
    const fill = (unit: string): string => unit.repeat(Math.ceil(N / unit.length)).slice(0, N);
    const inputs = [
      fill('psql '),
      fill('psql -c '),
      'psql -h prod-db -c "' + fill('UPDATE t SET a = 1 ') + '"',
      'psql -h prod-db <<\'SQL\'\n' + fill('SELECT 1;\n') + '\nSQL',
      fill('PGHOST=prod '),
      'psql "' + fill('prodx') + '"',
      fill('bq -x '),
      fill('dbt --a '),
      fill('databricks -p x '),
      fill('"\'') + ' psql -h prod',
      fill('\\\n') + 'psql',
      fill('COPY (') + ' psql',
      fill('prodx') + ' psql -h prod -c "DROP TABLE x"',
      fill('stripe -x ') + ' psql',
      'psql ' + fill('"a'),
      'psql -h prod-db -c "' + fill('\\"') + '"',
      'psql -h prod-db <<\'SQL\'\n' + fill('psql x\n'),
      fill('sudo -u x ') + 'psql -h prod -c "DROP TABLE x"',
      "bq query '" + fill('`a') + "'",
      "bq query '" + fill('`aaaa.prodx') + "'",
    ];
    for (const rule of rawPack().rules) {
      const re = new RegExp(rule.match.command, 'i');
      for (const s of inputs) {
        const t0 = process.hrtime.bigint();
        re.test(s);
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        assert.ok(ms < 50, `${rule.id} on ${JSON.stringify(s.slice(0, 30))}...: ${ms.toFixed(1)} ms`);
      }
    }
  });
});
