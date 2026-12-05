#!/usr/bin/env node
// Writes the measured sheets, one per shipped pack that has its own case file (0.58.1):
//
//   npm run build && node scripts/render-sheets.mjs [--check]
//
// docs/packs/sheets/<pack>.md (for people) and docs/packs/sheets/<pack>.json (the same numbers for programs), from
// cases/*.cases.yaml and packs/<pack>.yaml, using the built package in dist/ (src/eval/packs.ts). The date is that of
// the package version's CHANGELOG entry, and no timings are written, so a sheet changes only when the rows, the pack
// or the version change. Only files whose text changed are written; nothing is deleted. With --check nothing is
// written: the exit code is 1 when any sheet is missing or stale (test/pack-sheets.test.ts checks the same).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write('usage: node scripts/render-sheets.mjs [--check]\n');
  process.exit(0);
}
const unknown = args.filter((a) => a !== '--check');
if (unknown.length > 0) {
  process.stderr.write(`unknown argument ${unknown[0]}\n`);
  process.exit(64);
}
const check = args.includes('--check');
const packs = await import(join(ROOT, 'dist', 'src', 'eval', 'packs.js'));
const sheets = packs.renderPackSheets(ROOT);
if (!sheets.ok) {
  process.stderr.write(`the sheets could not be measured: ${sheets.error}\n`);
  process.exit(1);
}
let stale = 0;
for (const f of sheets.value) {
  const file = join(ROOT, ...f.path.split('/'));
  let cur = null;
  try {
    cur = readFileSync(file, 'utf8');
  } catch {
    cur = null;
  }
  if (cur === f.text) continue;
  stale++;
  if (check) {
    process.stdout.write(`stale: ${f.path}\n`);
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, f.text);
  process.stdout.write(`wrote ${f.path}\n`);
}
if (check && stale > 0) process.exit(1);
process.stdout.write(`${stale === 0 ? 'all sheets are current' : `${stale} file(s) ${check ? 'stale' : 'written'}`}\n`);
