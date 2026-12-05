// Rewrites the ask-and-failure table in docs/host-settings.md from src/hosts/capabilities.ts.
// Run after `npm run build`: node scripts/host-table.mjs (test/host-table.test.ts fails while the page differs).
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const built = join(root, 'dist', 'src', 'hosts', 'table.js');
const source = join(root, 'src', 'hosts', 'capabilities.ts');
if (!existsSync(built) || statSync(built).mtimeMs < statSync(source).mtimeMs) {
  console.error('host-table: dist is missing or older than src/hosts/capabilities.ts; run npm run build first');
  process.exit(1);
}
const { withHostTable } = await import(built);
const page = join(root, 'docs', 'host-settings.md');
const next = withHostTable(readFileSync(page, 'utf8'));
if (next === null) {
  console.error('host-table: the markers are missing from docs/host-settings.md');
  process.exit(1);
}
writeFileSync(page, next);
console.log('host-table: docs/host-settings.md rewritten');
