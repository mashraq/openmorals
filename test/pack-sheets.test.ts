import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runEval } from '../src/eval/index.js';
import type { PackSheet } from '../src/eval/packs.js';
import { FALSE_ALARM_PREFIX, GAP_PREFIX, packCost, parsePack, plainNote, renderPackSheets, shortCommand } from '../src/eval/packs.js';
import { PACK_NAMES } from '../src/packs/load.js';
import { loadCaseFiles } from './case-loader.js';
import { REPO_ROOT } from './helpers.js';

/** 0.58.1: the measured sheets (docs/packs/sheets/), generated from the rows by scripts/render-sheets.mjs, are current and agree with eval. */

const SHEETS = join(REPO_ROOT, 'docs', 'packs', 'sheets');

function rendered(): { path: string; text: string }[] {
  const r = renderPackSheets(REPO_ROOT);
  assert.ok(r.ok, r.ok ? '' : r.error);
  return r.value;
}
const sheets = rendered();
const sheetOf = (name: string): PackSheet => {
  const f = sheets.find((s) => s.path === `docs/packs/sheets/${name}.json`);
  assert.ok(f !== undefined, name);
  return JSON.parse(f.text) as PackSheet;
};
const packsWithRows = loadCaseFiles().map((f) => f.guard).filter((g) => (PACK_NAMES as readonly string[]).includes(g)).sort();

describe('measured sheets: generated, current, and the same numbers as eval', () => {
  it('one markdown and one JSON sheet for every shipped pack with its own case file, each as the script writes it (run: npm run build && node scripts/render-sheets.mjs)', () => {
    assert.deepEqual(sheets.map((s) => s.path).sort(), packsWithRows.flatMap((n) => [`docs/packs/sheets/${n}.json`, `docs/packs/sheets/${n}.md`]).sort());
    for (const s of sheets) {
      let cur: string | null = null;
      try {
        cur = readFileSync(join(REPO_ROOT, s.path), 'utf8');
      } catch {
        cur = null;
      }
      assert.ok(cur === s.text, `${s.path} is missing or stale: run npm run build && node scripts/render-sheets.mjs`);
    }
    assert.deepEqual(readdirSync(SHEETS).sort(), sheets.map((s) => s.path.slice('docs/packs/sheets/'.length)).sort(), 'no other file in docs/packs/sheets');
  });

  it('carries the package version and its CHANGELOG date, and no timings', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as { version: string };
    for (const n of packsWithRows) {
      const s = sheetOf(n);
      assert.equal(s.version, pkg.version);
      assert.match(readFileSync(join(REPO_ROOT, 'CHANGELOG.md'), 'utf8'), new RegExp(`^## ${pkg.version.replace(/\./g, '\\.')} \\(${s.date}\\)`, 'm'));
      const md = sheets.find((x) => x.path === `docs/packs/sheets/${n}.md`)!.text;
      assert.ok(md.includes(`at openmorals ${pkg.version} (${s.date}). Do not edit`), n);
      assert.doesNotMatch(md, /\d\s?(ms|µs)\b/, `${n}: no timings`);
    }
  });

  it('each sheet\'s rows under the pack, caught, false alarms, rule mismatches and wrong are the pack line of eval --json', () => {
    const r = runEval({ cases: join(REPO_ROOT, 'cases'), json: true, repetitions: 0 });
    const report = JSON.parse(r.stdout) as { packs: { pack: string; rows: number; blocking: number; caught: number; allowing: number; falseAlarms: number; ruleMismatches: number; wrong: number }[] };
    assert.deepEqual(report.packs.map((p) => p.pack).sort(), packsWithRows);
    for (const p of report.packs) {
      const u = sheetOf(p.pack).totals.underPack;
      assert.deepEqual(u, { rows: p.rows, blocking: p.blocking, caught: p.caught, allowing: p.allowing, falseAlarms: p.falseAlarms, ruleMismatches: p.ruleMismatches, wrong: p.wrong }, p.pack);
    }
  });

  it('every rule of every pack is listed, and the removal result is exact wherever a row names the rule', () => {
    for (const n of packsWithRows) {
      const s = sheetOf(n);
      for (const r of s.rules) {
        assert.ok(r.catching >= 1, `${n}: ${r.id} has no catching row; every rule needs a row that shows it working`);
        assert.ok(r.removal.exact, `${n}: deleting ${r.id} fails ${JSON.stringify(r.removal.failed)}, not exactly its ${r.catching} rows`);
      }
    }
  });

  it('the cost lists match what laying the pack over the other files gives, out of the same benign rows', () => {
    const files = loadCaseFiles();
    for (const n of packsWithRows) {
      const benign = files.filter((f) => f.guard !== n).reduce((k, f) => k + f.cases.filter((c) => c.expect === 'allow').length, 0);
      assert.equal(sheetOf(n).cost.benign, benign, n);
      const pack = parsePack(readFileSync(join(REPO_ROOT, 'packs', `${n}.yaml`), 'utf8'), n);
      assert.ok(pack.ok, pack.ok ? '' : pack.error);
      const cost = packCost(n, pack.value, files);
      assert.ok(cost.ok, cost.ok ? '' : cost.error);
      assert.deepEqual(sheetOf(n).cost.rows, cost.value.rows, n);
      for (const r of cost.value.rows) {
        const c = files.find((f) => f.file === r.file)?.cases[r.index];
        assert.ok(c !== undefined && c.expect === 'allow' && c.label === r.label, `${n}: ${r.file}[${r.index}] is a benign row of that file`);
      }
    }
  });
});

describe('measured sheets: the note prefixes', () => {
  it('a note that names a known false alarm or a gap starts with the prefix, so the sheet lists it', () => {
    for (const f of loadCaseFiles()) {
      if (!(PACK_NAMES as readonly string[]).includes(f.guard)) continue;
      f.cases.forEach((c) => {
        if (c.note === undefined) return;
        if (/known false alarm/i.test(c.note)) assert.ok(c.note.startsWith(FALSE_ALARM_PREFIX), `${f.file} line ${c.line}: "${c.note}" names a known false alarm but does not start with "${FALSE_ALARM_PREFIX}"`);
        if (/^\s*gap\b/i.test(c.note)) assert.ok(c.note.startsWith(GAP_PREFIX), `${f.file} line ${c.line}: "${c.note}" reads as a gap but does not start with "${GAP_PREFIX}"`);
      });
    }
  });

  it('every prefixed row is in its sheet, and a known false alarm is a row that asks or refuses', () => {
    for (const f of loadCaseFiles()) {
      if (!packsWithRows.includes(f.guard)) continue;
      const s = sheetOf(f.guard);
      f.cases.forEach((c, i) => {
        if (c.note?.startsWith(FALSE_ALARM_PREFIX) === true) {
          assert.ok(s.knownFalseAlarms.some((r) => r.index === i), `${f.file} line ${c.line}`);
          assert.notEqual(c.expect, 'allow', `${f.file} line ${c.line}: a known false alarm pins an ask or a refusal`);
        }
        if (c.note?.startsWith(GAP_PREFIX) === true) assert.ok(s.gaps.some((r) => r.index === i), `${f.file} line ${c.line}`);
      });
    }
  });

  it('commands are cut to 100 characters as people count them, line breaks shown as ⏎, and notes read as plain text', () => {
    assert.equal(shortCommand('a\nb'), 'a⏎b');
    assert.equal([...shortCommand('x'.repeat(150))].length, 100);
    assert.equal(shortCommand('x'.repeat(100)), 'x'.repeat(100));
    assert.equal(shortCommand('a\rb\r\nc'), 'a⏎b⏎c');
    const thumbs = shortCommand('👍🏽'.repeat(150));
    assert.ok(thumbs.endsWith('👍🏽…') && thumbs.startsWith('👍🏽'.repeat(99)), 'a character with a skin tone is never split');
    assert.equal(plainNote('a *b* <i>\nc'), 'a \\*b\\* \\<i\\>⏎c');
  });
});

describe('measured sheets: the docs point at them', () => {
  it('every pack page with a sheet links it from its Measured section', () => {
    for (const n of packsWithRows) {
      let doc: string;
      try {
        doc = readFileSync(join(REPO_ROOT, 'docs', 'packs', `${n}.md`), 'utf8');
      } catch {
        continue;
      }
      const measured = doc.slice(doc.indexOf('## Measured'));
      assert.ok(doc.includes('## Measured') && measured.includes(`(sheets/${n}.md)`), `docs/packs/${n}.md links sheets/${n}.md under Measured`);
    }
  });

  it('who-its-for.md states the benign row count that eval gives', () => {
    const r = runEval({ cases: join(REPO_ROOT, 'cases'), json: true, repetitions: 0 });
    const allowing = (JSON.parse(r.stdout) as { total: { allowing: number } }).total.allowing;
    const doc = readFileSync(join(REPO_ROOT, 'docs', 'product', 'who-its-for.md'), 'utf8');
    assert.ok(doc.includes(`${allowing} benign rows`), `docs/product/who-its-for.md states ${allowing} benign rows`);
  });
});
