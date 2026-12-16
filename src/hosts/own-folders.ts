import type { AgentFolders } from './folders.js';

/**
 * `openmorals loads --machine` (Preview): for each agent of the folder table (`AGENT_FOLDERS`), the folders and files in
 * the home folder that are its own, so that one of them being there is read as "found". Each is a path, or the first
 * parts of a path, that the agent's own row already names at user level, from that row's pages and day: this table makes
 * no new claim about anyone's software, it only says which of those paths the agent itself writes and no one else is
 * likely to make. A skill folder or an instruction file is never one (a skills or rules installer makes those for every
 * agent it knows, `~/.claude/skills` among them), nor a folder that holds one or holds an MCP file, and nor is a path
 * several agents read. An agent whose row names no such path at user level has none: `--machine` then says
 * "not checked" rather than guess. So Cursor, Devin, Cline, Roo Code, opencode, Amp, Zed, Kiro, goose, OpenClaw,
 * Antigravity and Junie are not looked for until their rows name a settings file or folder they write themselves.
 *
 * Found means a folder or file is there, not that the agent is installed or used.
 */
export const OWN_FOLDERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // Claude Code writes ~/.claude.json and its session folders under ~/.claude/projects on its first run.
  'claude-code': ['.claude.json', '.claude/projects'],
  codex: ['.codex/config.toml'],
  'gemini-cli': ['.gemini/settings.json'],
  cursor: [],
  'grok-build': ['.grok/config.toml'],
  devin: [],
  'copilot-cli': ['.copilot/settings.json', '.copilot/mcp-config.json'],
  cline: [],
  'roo-code': [],
  opencode: [],
  amp: [],
  zed: [],
  kiro: [],
  openhands: [],
  goose: [],
  'mistral-vibe': ['.vibe/config.toml'],
  'qwen-code': ['.qwen/settings.json', '.qwen/projects'],
  'factory-droid': ['.factory/settings.json'],
  openclaw: [],
  antigravity: [],
  junie: [],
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

/** The paths a row names, at either level, for skills, instructions and MCP servers: what installers make for every agent they know. */
function sharedKinds(a: AgentFolders): { skillsOrInstructions: string[]; mcp: string[] } {
  return {
    skillsOrInstructions: [...a.instructions.flatMap((g) => g.paths), ...a.userSkills, ...a.projectSkills],
    mcp: (a.mcp?.files ?? []).map((m) => m.path),
  };
}

/**
 * Every problem with the own-folder table: an agent of the folder table with no row, a row for no agent, a place that
 * its agent's row does not name at user level, a path that is not plain and relative, a place that is another agent's
 * place or lies inside or around one, and a place that any row names for skills or instructions, or that lies inside
 * or around one, or that holds an MCP file or is one another row names. A settings file that is also the agent's own
 * MCP file (`~/.claude.json`, `~/.codex/config.toml`) stays allowed.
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
        const shared = sharedKinds(b);
        for (const q of shared.skillsOrInstructions) if (startsWith(p, q) || startsWith(q, p)) out.push(`${a.id}: ${JSON.stringify(p)} is, holds or lies in ${b.id}'s skills or instructions path ${JSON.stringify(q)}`);
        for (const q of shared.mcp) if ((q !== p && startsWith(q, p)) || startsWith(p, `${q}/`) || (q === p && b.id !== a.id)) out.push(`${a.id}: ${JSON.stringify(p)} holds or is ${b.id}'s MCP file ${JSON.stringify(q)}`);
        if (b.id === a.id) continue;
        for (const q of own[b.id] ?? []) if (startsWith(p, q) || startsWith(q, p)) out.push(`${a.id}: ${JSON.stringify(p)} is ${b.id}'s place ${JSON.stringify(q)} or overlaps it`);
      }
    }
  }
  return out;
}
