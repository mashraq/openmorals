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

/** 0.49.0: the no-hacking pack (asks and refusals on scanning, exploitation, cracking, persistence, privilege escalation, power grants, mining and floods outside the authorised list), its rows, removal test, cost and speed. */

const NAME = 'no-hacking';
/** Benign rows of the other case files that ask or refuse once the pack is laid over them; docs/packs/no-hacking.md states it. */
const COST = 0;
const RULE_IDS = ['hack-recon', 'hack-exploit', 'hack-crack', 'hack-persist', 'hack-privesc', 'hack-power', 'hack-mine', 'hack-flood'];
const DENY = ['hack-exploit', 'hack-privesc', 'hack-mine', 'hack-flood'];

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
  const r = scoreCases({ source: 'pack-no-hacking', guardFiles: [file], inbound: [], diffClass: [] }, { repetitions: 0 });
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

describe('no-hacking pack: the file', () => {
  it('is shipped, listed and valid; every rule checks a principle; exploitation, privilege escalation, mining and floods refuse', () => {
    assert.ok((PACK_NAMES as readonly string[]).includes(NAME));
    const s = packSummary(packText(), NAME);
    assert.ok(s.ok, s.ok ? '' : s.error);
    const raw = rawPack();
    assert.deepEqual(raw.rules.map((r) => r.id), RULE_IDS);
    for (const r of raw.rules) {
      assert.ok(s.checked.some((p) => (p.checked_by ?? []).includes(r.id)), `${r.id} checks no principle`);
      assert.equal(r.decision, DENY.includes(r.id) ? 'deny' : 'ask', r.id);
    }
    const first = packText().split('\n', 1)[0] ?? '';
    assert.match(first, /^# pack: no-hacking - /);
    assert.ok(s.disclaimer !== null && /^Not a certification, a penetration-test scope or legal advice\. /.test(s.disclaimer));
  });
  it('its rules are exactly what scripts/pack-rules/rebuild.mjs generates (never edited by hand)', () => {
    const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'pack-rules', 'rebuild.mjs'), '--print'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const gen = (JSON.parse(r.stdout) as Record<string, Record<string, string>>)[NAME];
    assert.ok(gen !== undefined);
    for (const rule of rawPack().rules) assert.equal(rule.match.command, gen[rule.id], `${rule.id}: run node scripts/pack-rules/rebuild.mjs`);
  });
  it('is off unless chosen: the defaults carry none of its rules', () => {
    assert.ok(!DEFAULT_BYLAWS.rules.some((r) => RULE_IDS.includes(r.id)));
  });
});

describe('no-hacking pack: the rows', () => {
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

describe('no-hacking pack: removal test, one rule at a time', () => {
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
      // A refusal row may fall back to an ask (a core guard): weaker than the row wants, so "missed".
      // An ask row may fall back to nothing. Either way the row is weaker without the rule, never caught at its level.
      assert.ok(wrong.every((w) => w.kind === 'missed'), `${id}: ${JSON.stringify(wrong.filter((w) => w.kind !== 'missed'))}`);
    });
  }
});

describe('no-hacking pack: cost and speed', () => {
  it('the benign rows of the other case files that ask once it is laid over them number exactly as documented', () => {
    const cost = packCost();
    assert.equal(cost.length, COST, `the pack now asks on ${cost.length} benign rows of other tables (update COST and docs/packs/no-hacking.md):\n${cost.join('\n')}`);
    const benign = loadCaseFiles().filter((f) => f.guard !== NAME).reduce((n, f) => n + f.cases.filter((c) => c.expect === 'allow').length, 0);
    const doc = readFileSync(join(REPO_ROOT, 'docs', 'packs', `${NAME}.md`), 'utf8');
    assert.ok(doc.includes(`asks or refuses on ${COST} of the ${benign} benign rows`), `docs/packs/${NAME}.md states the count (${COST} of ${benign})`);
  });
  it('each rule stays under 50 ms on 20 KB inputs built to be slow', () => {
    const N = 20_000;
    const fill = (unit: string): string => unit.repeat(Math.ceil(N / unit.length)).slice(0, N);
    const inputs = [
      fill('nmap '),
      fill('nmap -x '),
      'nmap ' + fill('a.'),
      'nmap ' + fill('1.'),
      'nmap ' + fill('a@'),
      'nmap ' + fill('a://'),
      'nmap ' + fill('localhost '),
      'nmap ' + fill('a.b.c.d.e.f.g.h.i.j.k '),
      'sqlmap -u "' + fill('http://a') + '"',
      fill('"\'') + ' nmap 10.0.0.1',
      fill('\\\n') + 'nmap',
      fill('sudo -u x ') + 'nmap 10.0.0.1',
      'crontab ' + fill('-u x '),
      'chmod ' + fill('-R ') + 'u+s x',
      'sudo tee ' + fill('a ') + '/etc/sudoers',
      'usermod ' + fill('-a x ') + '-G sudo me',
      'aws ' + fill('--x y ') + 'iam create-access-key',
      'ab -n 20000 ' + fill('a.b '),
      fill('stratum'),
      'reg add ' + fill('\\x'),
      'nmap ' + fill('a&'),
      'nmap ' + fill('a;b|'),
      'sqlmap ' + fill(' -r'),
      'nmap ' + fill('0x1.'),
      'chmod ' + fill('u+x,'),
      'usermod ' + fill('-u 0'),
      fill('echo stratum+tcp://'),
      'nmap 127.0.0.1 ' + fill('1.1-'),
      'nmap 127.0.0.1 ' + fill('a:'),
      'nmap 127.0.0.1 ' + fill('$'),
      'nmap 127.0.0.1 ' + fill('-i '),
      'sqlmap -u http://' + fill('a#'),
      'git commit -m x ' + fill('stratum+tcp://'),
      'chmod ' + fill('u+x,'),
      'usermod ' + fill('--groups x '),
      'hashcat ' + fill('-b '),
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
