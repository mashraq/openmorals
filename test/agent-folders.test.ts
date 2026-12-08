import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { learnKind } from '../src/guards/learn.js';
import { HOST_CAPABILITIES } from '../src/hosts/capabilities.js';
import { AGENT_FOLDERS, folderTableProblems, type AgentFolders } from '../src/hosts/folders.js';
import { REPO_ROOT } from './helpers.js';

// 0.66.0: one table of the folders each agent reads (src/hosts/folders.ts). The learn guard and `openmorals loads` both
// read it; the learn guard keeps no folder list of its own.

const row = (over: Partial<AgentFolders>): AgentFolders => ({
  id: 'x',
  name: 'X',
  instructions: [],
  projectSkills: [],
  userSkills: [],
  agentFolders: [],
  memory: [],
  learnNames: [],
  learnRuleFolders: [],
  sources: ['https://example.com/docs'],
  read: '2026-12-08',
  live: false,
  ...over,
});

describe('the agent folder table (0.66.0)', () => {
  it('every row has an address and a date, and the table passes its own check', () => {
    assert.deepEqual(folderTableProblems(AGENT_FOLDERS), []);
    for (const a of AGENT_FOLDERS) {
      assert.ok(a.sources.length > 0, a.id);
      assert.match(a.read, /^\d{4}-\d{2}-\d{2}$/, a.id);
      assert.equal(a.live, false, `${a.id}: no row has been checked in a live run`);
    }
  });

  it('a row with no address or no date fails the table check', () => {
    assert.deepEqual(folderTableProblems([row({})]), []);
    assert.ok(folderTableProblems([row({ sources: [] })]).some((p) => /x: no address/.test(p)));
    assert.ok(folderTableProblems([row({ sources: ['not a page'] })]).some((p) => /x: .*not a web address/.test(p)));
    assert.ok(folderTableProblems([row({ read: '' })]).some((p) => /x: no date/.test(p)));
    assert.ok(folderTableProblems([row({ read: '8 Dec 2026' })]).some((p) => /x: no date/.test(p)));
    assert.ok(folderTableProblems([row({}), row({})]).some((p) => /x: two rows/.test(p)));
    assert.ok(folderTableProblems([row({ projectSkills: ['/abs/skills'] })]).some((p) => /x: .*not a relative path/.test(p)));
    assert.ok(folderTableProblems([row({ userSkills: ['a/../skills'] })]).some((p) => /x: .*not a relative path/.test(p)));
    assert.ok(folderTableProblems([row({ agentFolders: ['.x/*/agents'] })]).some((p) => /x: .*\*/.test(p)));
    assert.ok(folderTableProblems([row({ memory: [{ level: 'user', path: '.x/notes.md', file: true }] })]).some((p) => /x: .*file/.test(p)));
  });

  it('lists every agent id that is in this table and not in the hook capability table, and the other way round', () => {
    const hosts = HOST_CAPABILITIES.map((h) => h.id as string);
    const folders = AGENT_FOLDERS.map((a) => a.id);
    assert.deepEqual(
      folders.filter((id) => !hosts.includes(id)),
      ['cursor', 'devin', 'cline', 'roo-code', 'amp', 'zed', 'kiro', 'openhands', 'goose', 'junie', 'pi', 'continue', 'muse-code'],
      'an agent added to one table and not the other must be listed here, so the two cannot drift unseen',
    );
    assert.deepEqual(hosts.filter((id) => !folders.includes(id)), ['kimi-code']);
  });
});

describe('the learn guard reads the same table as loads (0.66.0)', () => {
  it('every skill, sub-agent and memory folder of every row is one the learn guard knows', () => {
    for (const a of AGENT_FOLDERS) {
      for (const f of [...a.projectSkills, ...a.userSkills, ...a.agentFolders]) {
        const at = (a.ownFolder !== undefined && f.startsWith(a.ownFolder) ? '/home/u/' : '/work/app/') + f.replace(/\*/g, 'main');
        assert.equal(learnKind(`${at}/x/run.sh`), 'skill', `${a.id}: ${f}`);
      }
      for (const s of a.systemSkills ?? []) assert.equal(learnKind(`${s}/x/run.sh`), 'skill', `${a.id}: ${s}`);
      for (const m of a.memory) {
        const at = `${m.level === 'user' ? '/home/u' : '/work/app'}/${m.path.replace(/\*/g, 'p')}`;
        assert.equal(learnKind(m.file === true ? at : `${at}/note.md`), 'memory', `${a.id}: ${m.path}`);
      }
      for (const n of a.learnNames) assert.equal(learnKind(`/work/app/sub/${n}`), 'instructions', `${a.id}: ${n}`);
      for (const r of a.learnRuleFolders) assert.equal(learnKind(`/work/app/${r}/a.md`), 'instructions', `${a.id}: ${r}`);
    }
  });

  it('the learn guard source names no agent folder of its own', () => {
    const src = readFileSync(join(REPO_ROOT, 'src', 'guards', 'learn.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const literals = [...src.matchAll(/'([^'\n]*)'/g)].map((m) => m[1] ?? '');
    const folders = new Set<string>();
    for (const a of AGENT_FOLDERS) {
      for (const f of [...a.projectSkills, ...a.userSkills, ...a.agentFolders, ...a.memory.map((m) => m.path), ...a.learnRuleFolders]) for (const p of f.split('/')) if (p !== '*') folders.add(p.toLowerCase());
      for (const n of a.learnNames) folders.add(n.toLowerCase());
    }
    // The guard's own kind names are words of its code, not folders.
    for (const kind of ['instructions', 'memory', 'skill']) folders.delete(kind);
    const own = literals.filter((l) => folders.has(l.toLowerCase()) || /^\.[a-z]+\//i.test(l) || /^\/etc\//.test(l));
    assert.deepEqual(own, [], 'src/guards/learn.ts holds a folder or file name of its own; put it in src/hosts/folders.ts');
  });
});
