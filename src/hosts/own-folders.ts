import type { AgentFolders } from './folders.js';

/**
 * `openmorals loads --machine` (Preview): for each agent of the folder table (`AGENT_FOLDERS`), the folders and files in
 * the home folder that are its own, so that one of them being there is read as "found". Each is a path, or the first
 * parts of a path, that the agent's own row already names at user level, from that row's pages and day: this table makes
 * no new claim about anyone's software, it only says which of those paths belongs to that agent alone. A path several
 * agents read (`.agents/skills`, `.claude/skills` for Cursor, `.gemini/GEMINI.md`) is left out, and an agent whose row
 * names no path of its own at user level has none: `--machine` then says "not checked" rather than guess.
 *
 * Found means a folder or file is there, not that the agent is installed or used.
 */
export const OWN_FOLDERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'claude-code': ['.claude', '.claude.json'],
  codex: ['.codex'],
  'gemini-cli': ['.gemini/settings.json', '.gemini/skills'],
  cursor: ['.cursor'],
  'grok-build': ['.grok'],
  devin: ['.devin', '.config/devin'],
  'copilot-cli': ['.copilot'],
  cline: ['.cline', 'Documents/Cline', 'Cline'],
  'roo-code': ['.roo'],
  opencode: ['.config/opencode'],
  amp: ['.config/amp'],
  zed: ['.config/zed'],
  kiro: ['.kiro'],
  openhands: [],
  goose: ['.config/goose'],
  'mistral-vibe': ['.vibe'],
  'qwen-code': ['.qwen'],
  'factory-droid': ['.factory'],
  openclaw: ['.openclaw'],
  antigravity: ['.gemini/config', '.gemini/AGENTS.md'],
  junie: ['.junie'],
  pi: [],
  continue: [],
  'muse-code': [],
});

/** Every path a row names at user level: instruction files, skill folders, memory, hook and MCP files, its account-skills config folder. */
export function userLevelPaths(a: AgentFolders): string[] {
  return [
    ...a.instructions.filter((g) => g.level === 'user').flatMap((g) => g.paths),
    ...a.userSkills,
    ...a.memory.filter((m) => m.level === 'user').map((m) => m.path),
    ...(a.hooks?.files ?? []).filter((h) => h.level === 'user').map((h) => h.path),
    ...(a.mcp?.files ?? []).filter((m) => m.level === 'user').map((m) => m.path),
    ...(a.accountSkills === undefined ? [] : [a.accountSkills.configDir.home, ...a.accountSkills.usedWhen]),
  ];
}

/** Whether `place` is `path` or its first whole parts. */
function startsWith(path: string, place: string): boolean {
  return path === place || path.startsWith(`${place}/`);
}

/**
 * Every problem with the own-folder table: an agent of the folder table with no row, a row for no agent, a place that
 * its agent's row does not name at user level, a path that is not plain and relative, and a place that is another
 * agent's place or lies inside or around one.
 */
export function ownFolderProblems(table: readonly AgentFolders[], own: Readonly<Record<string, readonly string[] | undefined>>): string[] {
  const out: string[] = [];
  const ids = new Set(table.map((a) => a.id));
  for (const id of Object.keys(own)) if (!ids.has(id)) out.push(`${id}: a row for an agent the folder table does not have`);
  for (const a of table) {
    const places = own[a.id];
    if (places === undefined) {
      out.push(`${a.id}: no row (an empty list says the table names no place of its own)`);
      continue;
    }
    const named = userLevelPaths(a);
    for (const p of places) {
      const parts = p.split('/');
      if (p === '' || p.startsWith('/') || p.includes('\\') || p.includes('*') || parts.some((x) => x === '' || x === '.' || x === '..')) out.push(`${a.id}: ${JSON.stringify(p)} is not a plain relative path`);
      if (!named.some((n) => startsWith(n, p))) out.push(`${a.id}: ${JSON.stringify(p)} is not a path its row names at user level`);
      for (const b of table) {
        if (b.id === a.id) continue;
        for (const q of own[b.id] ?? []) if (startsWith(p, q) || startsWith(q, p)) out.push(`${a.id}: ${JSON.stringify(p)} is ${b.id}'s place ${JSON.stringify(q)} or overlaps it`);
      }
    }
  }
  return out;
}
