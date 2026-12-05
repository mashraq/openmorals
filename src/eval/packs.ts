import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { decideCall } from '../adapters/claude-code.js';
import { effectiveBylaws, overFloor, validateBylaws } from '../bylaws.js';
import { PACK_NAMES } from '../packs/load.js';
import type { Case, CaseFile } from './cases.js';
import { caseBylaws, folderSource, loadCasesFrom } from './cases.js';
import type { ScoreResult, WrongKind } from './score.js';
import { scoreCases } from './score.js';

/**
 * What a shipped pack costs and what each of its rules does (0.58.1): the code the pack tests and the measured sheets
 * (`scripts/render-sheets.mjs`, `docs/packs/sheets/`) share, so the numbers in a sheet are the numbers the tests check.
 * Not a CLI command.
 */

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** A pack file as parsed YAML: its rules and principles are all this module reads or changes. */
export interface RawPack {
  rules: { id: string; decision: string; [k: string]: unknown }[];
  principles?: { id: string; checked_by?: string[]; advisory?: string; [k: string]: unknown }[];
  [k: string]: unknown;
}

/** Parses a pack file's text the way the pack loader does. */
export function parsePack(text: string, source: string): Result<RawPack> {
  let raw: unknown;
  try {
    raw = parseYaml(text, { strict: true, uniqueKeys: true, maxAliasCount: 50 });
  } catch (e) {
    return { ok: false, error: `${source}: ${(e as Error).message}` };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: `${source}: not a mapping` };
  const rules = (raw as Record<string, unknown>)['rules'];
  if (rules !== undefined && !Array.isArray(rules)) return { ok: false, error: `${source}: rules is not a list` };
  return { ok: true, value: { ...(raw as Record<string, unknown>), rules: (rules ?? []) as RawPack['rules'] } as RawPack };
}

/** The pack with one rule removed, and that rule's id dropped from every principle (a principle left naming nothing goes too). */
export function withoutRule(pack: RawPack, id: string): RawPack {
  const raw = JSON.parse(JSON.stringify(pack)) as RawPack;
  raw.rules = raw.rules.filter((r) => r.id !== id);
  if (raw.principles !== undefined) {
    raw.principles = raw.principles
      .map((p) => (p.checked_by !== undefined ? { ...p, checked_by: p.checked_by.filter((x) => x !== id) } : p))
      .filter((p) => p.checked_by === undefined || p.checked_by.length > 0);
  }
  return raw;
}

/** One benign row of another case file that asks or is refused once the pack is laid over it. */
export interface PackCostRow {
  file: string;
  /** 0-based position in the file's `cases` list. */
  index: number;
  line: number | null;
  label: string;
  decision: string;
  rule: string;
}

/**
 * The benign rows (expect allow) of every case file but the pack's own that ask or are refused with the pack laid over
 * the row's own policy as a project file, and how many benign rows were tried.
 */
export function packCost(name: string, pack: RawPack, files: readonly CaseFile[]): Result<{ rows: PackCostRow[]; benign: number }> {
  const rows: PackCostRow[] = [];
  let benign = 0;
  for (const f of files) {
    if (f.guard === name) continue;
    for (let i = 0; i < f.cases.length; i++) {
      const c: Case = f.cases[i]!;
      if (c.expect !== 'allow') continue;
      benign++;
      const base = caseBylaws(c, `${f.file}[${i}]`);
      if (!base.ok) return { ok: false, error: `${f.file}[${i}]: ${base.error}` };
      const floor = effectiveBylaws(base);
      const over = overFloor(validateBylaws(pack, `pack:${name}`, floor, true), floor, base.source);
      if (!over.ok) return { ok: false, error: `${name} over ${f.file}[${i}]: ${over.error}` };
      const v = decideCall(c.tool, c.actions, over, c.state, undefined, c.where);
      if (v.decision !== 'allow') rows.push({ file: f.file, index: i, line: c.line, label: c.label, decision: v.decision, rule: v.rule });
    }
  }
  return { ok: true, value: { rows, benign } };
}

/** A row named in a sheet: where it is, its command (or tool and input) and, for a note list, the rest of its note. */
export interface SheetRow {
  index: number;
  line: number | null;
  command: string;
  note?: string;
}

export interface RuleSheet {
  id: string;
  decision: string;
  /** Rows judged under the pack that must ask or refuse and name this rule. */
  catching: number;
  /** Deleting the rule (and its id from the principles) and scoring the file again. */
  removal: {
    /** Exactly the catching rows fail, each as missed. */
    exact: boolean;
    /** The rows that failed, when not exact. */
    failed: (SheetRow & { kind: WrongKind })[];
  };
}

export interface PackSheet {
  pack: string;
  version: string;
  date: string;
  caseFile: string;
  packFile: string;
  totals: {
    rows: number;
    /** The rows judged under the pack: the `eval --json` pack row. */
    underPack: { rows: number; blocking: number; caught: number; allowing: number; falseAlarms: number; ruleMismatches: number; wrong: number };
    /** The rows of the file judged with the pack off. */
    packOff: { rows: number; mustAllow: number; wrong: number };
  };
  rules: RuleSheet[];
  knownFalseAlarms: SheetRow[];
  gaps: SheetRow[];
  cost: { benign: number; rows: PackCostRow[] };
}

export const FALSE_ALARM_PREFIX = 'known false alarm:';
export const GAP_PREFIX = 'gap:';

function noteRows(f: CaseFile, prefix: string): SheetRow[] {
  const out: SheetRow[] = [];
  f.cases.forEach((c, i) => {
    if (c.note !== undefined && c.note.startsWith(prefix)) out.push({ index: i, line: c.line, command: c.label, note: c.note.slice(prefix.length).trim() });
  });
  return out;
}

/** Measures one pack from its case file, its pack text and the other case files. */
export function measurePack(name: string, packText: string, files: readonly CaseFile[], version: { version: string; date: string }): Result<PackSheet> {
  const f = files.find((x) => x.guard === name);
  if (f === undefined) return { ok: false, error: `no case file for ${name}` };
  const pack = parsePack(packText, `packs/${name}.yaml`);
  if (!pack.ok) return pack;
  const score = (file: CaseFile): ScoreResult => scoreCases({ source: `sheet:${name}`, guardFiles: [file], inbound: [], diffClass: [] }, { repetitions: 0 });
  const report = score(f);
  if (!report.ok) return report;
  const p = report.value.packs.find((x) => x.pack === name);
  if (p === undefined) return { ok: false, error: `${f.file} has no rows judged under ${name}` };
  const off = f.cases.map((c, i) => [c, i] as const).filter(([c]) => c.pack === null);
  const offIdx = new Set(off.map(([, i]) => i));
  const rules: RuleSheet[] = [];
  for (const r of pack.value.rules) {
    const mine = f.cases.map((c, i) => [c, i] as const).filter(([c]) => c.pack === name && c.expect !== 'allow' && c.rule === `rules.${r.id}`).map(([, i]) => i);
    const cut = withoutRule(pack.value, r.id);
    const changed: CaseFile = { ...f, cases: f.cases.map((c) => (c.pack === name ? { ...c, bylaws: cut } : c)) };
    const rr = score(changed);
    if (!rr.ok) return { ok: false, error: `${name} without ${r.id}: ${rr.error}` };
    const wrong = [...rr.value.wrong].sort((a, b) => a.index - b.index);
    const exact = wrong.length === mine.length && wrong.every((w, k) => w.index === mine[k] && w.kind === 'missed');
    rules.push({
      id: r.id,
      decision: String(r.decision),
      catching: mine.length,
      removal: { exact, failed: exact ? [] : wrong.map((w) => ({ index: w.index, line: w.line, command: f.cases[w.index]!.label, kind: w.kind })) },
    });
  }
  const cost = packCost(name, pack.value, files);
  if (!cost.ok) return cost;
  return {
    ok: true,
    value: {
      pack: name,
      version: version.version,
      date: version.date,
      caseFile: `cases/${f.file}`,
      packFile: `packs/${name}.yaml`,
      totals: {
        rows: f.cases.length,
        underPack: { rows: p.rows, blocking: p.blocking, caught: p.caught, allowing: p.allowing, falseAlarms: p.falseAlarms, ruleMismatches: p.ruleMismatches, wrong: p.wrong },
        packOff: { rows: off.length, mustAllow: off.filter(([c]) => c.expect === 'allow').length, wrong: report.value.wrong.filter((w) => offIdx.has(w.index)).length },
      },
      rules,
      knownFalseAlarms: noteRows(f, FALSE_ALARM_PREFIX),
      gaps: noteRows(f, GAP_PREFIX),
      cost: { benign: cost.value.benign, rows: cost.value.rows },
    },
  };
}

/** A command for a sheet: line breaks as ⏎, cut to 100 characters (whole characters as people see them, not halves of one). */
export function shortCommand(s: string): string {
  const one = s.replace(/\r\n|\r|\n/g, '⏎');
  const parts = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(one)].map((g) => g.segment);
  return parts.length > 100 ? `${parts.slice(0, 99).join('')}…` : one;
}

/** A note as plain markdown text: line breaks as ⏎, and the characters markdown would read as markup escaped. */
export function plainNote(s: string): string {
  return s.replace(/\r\n|\r|\n/g, '⏎').replace(/([\\`*_<>[\]#|])/g, '\\$1');
}

/** A markdown code span that holds any text: a fence longer than its longest run of backticks. */
function code(s: string): string {
  const runs = s.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((r) => r.length)) + 1);
  const pad = s.startsWith('`') || s.endsWith('`') || runs.length > 0 ? ' ' : '';
  return `${fence}${pad}${s}${pad}${fence}`;
}

/** Row as the pack pages and eval's wrong list number it (0-based in the file's `cases`), and its line in the file. */
const where = (r: { line: number | null; index: number }): string => `row ${r.index}${r.line !== null ? ` (line ${r.line})` : ''}`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The sheet for people. */
export function renderSheetMarkdown(s: PackSheet): string {
  const t = s.totals;
  const u = t.underPack;
  const out: string[] = [];
  out.push(`# Measured sheet: ${s.pack}`, '');
  out.push(`Generated by \`scripts/render-sheets.mjs\` from \`${s.caseFile}\` and \`${s.packFile}\` at openmorals ${s.version} (${s.date}). Do not edit: change the rows or the pack, then run the script.`, '');
  out.push('## Totals', '');
  out.push(`- Rows: ${t.rows}.`);
  out.push(`- Judged under the pack: ${u.rows} (${u.blocking} that must ask or refuse, ${u.allowing} benign).`);
  if (t.packOff.rows > 0) out.push(`- With the pack off: ${t.packOff.rows} (${t.packOff.mustAllow} must allow; wrong: ${t.packOff.wrong}).`);
  const pinned = s.knownFalseAlarms.length;
  out.push(`- Caught: ${u.caught} of ${u.blocking}${pinned > 0 ? `; ${pinned} of these rows pin known false alarms (listed below), so ${u.caught - pinned} are real catches` : ''}.`);
  out.push(`- False alarms: ${u.falseAlarms} of ${u.allowing}.`);
  out.push(`- Decided by another rule than the row names: ${u.ruleMismatches}.`);
  out.push(`- Wrong under the pack: ${u.wrong}.`, '');
  out.push('## By rule', '');
  out.push('Each rule in the pack\'s order: its decision, the rows that must ask or refuse and name it, and what happens when it is deleted and the file scored again.', '');
  for (const r of s.rules) {
    let removal: string;
    if (r.removal.exact) removal = r.catching === 0 ? 'no row names it, and deleting it fails none' : `deleting it fails exactly its ${plural(r.catching, 'row')}, each as missed`;
    else removal = `deleting it fails ${r.removal.failed.map((w) => `${where(w)} (${w.kind})`).join(', ') || 'no row'}, where its ${plural(r.catching, 'row')} were expected to fail as missed`;
    out.push(`- ${code(r.id)} (${r.decision}): ${plural(r.catching, 'catching row')}; ${removal}.`);
  }
  out.push('');
  const list = (title: string, intro: string, rows: SheetRow[]): void => {
    if (rows.length === 0) return;
    out.push(`## ${title}`, '', intro, '');
    for (const r of rows) out.push(`- ${where(r)}: ${code(shortCommand(r.command))}${r.note !== undefined && r.note !== '' ? ` (${plainNote(r.note)})` : ''}`);
    out.push('');
  };
  list('Known false alarms', `Rows whose note starts \`${FALSE_ALARM_PREFIX}\`: the pack asks or refuses where nothing is wrong, and the row pins it.`, s.knownFalseAlarms);
  list('Gaps', `Rows whose note starts \`${GAP_PREFIX}\`: something the pack is meant to catch that it lets through, pinned by the row.`, s.gaps);
  out.push('## Cost on other files', '');
  out.push(`Laid over each benign row of the other case files as a project file, the pack asks or refuses on ${s.cost.rows.length} of the ${s.cost.benign} benign rows.`);
  if (s.cost.rows.length > 0) {
    out.push('');
    for (const r of s.cost.rows) out.push(`- \`${r.file}\` ${where(r)}: ${r.decision} (${code(r.rule)}), ${code(shortCommand(r.label))}`);
  }
  out.push('');
  out.push('## Not measured', '');
  out.push('How often the pack asks in real sessions, and how long it takes: `openmorals eval` prints p50 and p95 for each pack on the machine it runs on, so timings are left out of this sheet.', '');
  return out.join('\n');
}

/** The sheet for programs: the same numbers, commands in full. */
export function renderSheetJson(s: PackSheet): string {
  return `${JSON.stringify(s, null, 2)}\n`;
}

/** The version in package.json and the date of its CHANGELOG entry. */
export function releaseOf(root: string): Result<{ version: string; date: string }> {
  let version: string;
  let log: string;
  try {
    version = String((JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown }).version);
    log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const m = new RegExp(`^## ${version.replace(/\./g, '\\.')} \\((\\d{4}-\\d{2}-\\d{2})\\)`, 'm').exec(log);
  if (m === null) return { ok: false, error: `CHANGELOG.md has no entry "## ${version} (<date>)"` };
  return { ok: true, value: { version, date: m[1]! } };
}

/** Every measured sheet of a checkout: one markdown and one JSON file per shipped pack that has its own case file. */
export function renderPackSheets(root: string): Result<{ path: string; text: string }[]> {
  const rel = releaseOf(root);
  if (!rel.ok) return rel;
  const loaded = loadCasesFrom(folderSource(join(root, 'cases')));
  if (!loaded.ok) return loaded;
  const files = loaded.value.guardFiles;
  const out: { path: string; text: string }[] = [];
  for (const name of [...PACK_NAMES].sort()) {
    if (!files.some((f) => f.guard === name)) continue;
    let text: string;
    try {
      text = readFileSync(join(root, 'packs', `${name}.yaml`), 'utf8');
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    const m = measurePack(name, text, files, rel.value);
    if (!m.ok) return m;
    out.push({ path: `docs/packs/sheets/${name}.md`, text: renderSheetMarkdown(m.value) });
    out.push({ path: `docs/packs/sheets/${name}.json`, text: renderSheetJson(m.value) });
  }
  return { ok: true, value: out };
}
