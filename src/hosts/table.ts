import { HOST_CAPABILITIES, type AskSupport, type HostCapability } from './capabilities.js';

/** The markers in docs/host-settings.md between which `renderHostTable()` is kept (`node scripts/host-table.mjs` rewrites it). */
export const HOST_TABLE_START = '<!-- host-table:start (generated from src/hosts/capabilities.ts by scripts/host-table.mjs; do not edit by hand) -->';
export const HOST_TABLE_END = '<!-- host-table:end -->';

const ASK: Record<AskSupport, string> = { yes: 'yes', 'as-block': 'no: sent as a block', some: 'in some versions', no: 'no: not enforced' };

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function fail(h: HostCapability): string {
  if (h.failShort !== undefined) return h.failShort;
  return h.failOpen === 'unknown' ? 'not documented' : h.failOpen ? 'runs the call' : 'blocks the call';
}

function sources(h: HostCapability): string {
  return h.sources.map((s, i) => `[${i + 1}](${s})`).join(' ');
}

/** The ask-and-failure table, one row per host, from the capability data. */
export function renderHostTable(hosts: readonly HostCapability[] = HOST_CAPABILITIES): string {
  const rows = [
    '| Host | openmorals adapter | Takes an ask | When the hook fails | Fail-closed switch | What happens, in full | Docs read |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...hosts.map((h) => `| ${h.name} | ${h.adapter ? 'yes' : 'not yet'} | ${ASK[h.ask]} | ${fail(h)} | ${h.failFlag === null ? 'none' : `\`${h.failFlag}\``} | ${cell(`${h.askDetail} ${h.failDetail}${h.hooksOff === null ? '' : ` Hooks can be switched off: ${h.hooksOff}.`}`)} | ${h.checked}: ${sources(h)} |`),
  ];
  return rows.join('\n');
}

/** `page` with the text between the markers replaced by the table; null when a marker is missing. */
export function withHostTable(page: string, table: string = renderHostTable()): string | null {
  const a = page.indexOf(HOST_TABLE_START);
  const b = page.indexOf(HOST_TABLE_END);
  if (a < 0 || b < a) return null;
  return `${page.slice(0, a + HOST_TABLE_START.length)}\n${table}\n${page.slice(b)}`;
}
