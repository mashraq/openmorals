import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { renderHostTable, withHostTable } from '../src/hosts/table.js';
import { REPO_ROOT } from './helpers.js';

describe('the ask-and-failure table (E9)', () => {
  it('docs/host-settings.md carries the table generated from src/hosts/capabilities.ts', () => {
    const page = readFileSync(join(REPO_ROOT, 'docs', 'host-settings.md'), 'utf8');
    assert.equal(withHostTable(page), page, 'run npm run build && node scripts/host-table.mjs');
  });

  it('has one row per host, and a cell cannot break the table', () => {
    const t = renderHostTable();
    assert.equal(t.split('\n').length, HOST_CAPABILITIES.length + 2);
    const odd = renderHostTable([{ ...HOST_CAPABILITIES[0]!, askDetail: 'a | b\nc' }]);
    assert.match(odd, /a \\\| b c/);
  });

  it('a page without the markers is refused', () => {
    assert.equal(withHostTable('# no markers'), null);
  });
});
