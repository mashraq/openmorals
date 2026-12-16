/**
 * What each coding agent reads from disk, as its own documentation says: the instruction files it loads, the folders it
 * loads skills, sub-agents and commands from, and the folders it keeps its own memory in. One table, read by two
 * things: the learn guard (which files teach later sessions; `src/guards/learn.ts` keeps no folder list of its own)
 * and `openmorals loads` (what would load here; Preview, 0.66.0).
 *
 * Each row is a claim about someone else's software that can go out of date: `sources` names the pages it was taken
 * from, `read` the day they were read, and `live` whether a live run of that agent has checked it. No row has been
 * checked in a live run.
 *
 * Paths are relative: to the project folder for level `project`, to the home folder for level `user`. In an
 * instruction path a last part of `*` or `*.ext` means the files directly in that folder, and a `**` part means any
 * depth below. In a memory path a `*` part is any one folder.
 */

export type FolderLevel = 'project' | 'user';

export interface InstructionGroup {
  level: FolderLevel;
  /** `all`: every file found is read. `first`: only the first one found, in this order. */
  mode: 'all' | 'first';
  paths: readonly string[];
  /** The group is not read when one of these files is at the same level. */
  unless?: readonly string[];
  /** An `unless` file that names a skipped file in an `@path` import reads it after all. */
  importReads?: boolean;
}

export interface MemoryPlace {
  level: FolderLevel;
  path: string;
  /** The place is one file, not a folder. */
  file?: boolean;
  /**
   * The learn guard counts a file under any folder named like the last part, anywhere below a folder named like the
   * first part (so `.claude/projects/*\/memory` also covers `.claude/x/memory`). Without it the path must appear whole.
   */
  below?: boolean;
  /**
   * How one project's folder name, the `*` part, is made, from the pages named and the day read. `loads` lists only
   * this project's folder (`src/hosts/claude-key.ts`). A `*` row without it lists nothing in `loads`, since which
   * folder is this project's is not known.
   */
  projectKey?: { rule: 'claude-code'; sources: readonly string[]; read: string };
}

/**
 * How a file holds hooks: `hooks`, a JSON object with an event map under its `hooks` key (`{ "hooks": { Event: [...] } }`);
 * `map`, the event map at the top of the file; `toml`, `[[hooks]]` tables with the event in `type` (Mistral Vibe). In an
 * event's list each item is a matcher group that holds a `hooks` list, or one hook on its own.
 */
export type HookShape = 'hooks' | 'map' | 'toml';

export interface HookPlace {
  level: FolderLevel;
  /** A file, or `<folder>/*.json` for the JSON files directly in a folder. */
  path: string;
  shape: HookShape;
  /** The file is not read while this file is there, at the same level. */
  unless?: string;
}

/** What an agent's documentation says happens when a hook fails or times out, and where and when that was read. */
export interface HookFailure {
  says: string;
  source: string;
  read: string;
}

export interface HookTable {
  /** The files the agent reads hooks from, as its documentation names them. */
  files: readonly HookPlace[];
  /** Files the agent also reads hooks from that `loads` does not count, each with why. Shown when the file is there and names hooks. */
  notCounted?: readonly { level: FolderLevel; path: string; why: string }[];
  /** What a failed or timed-out hook does; null when the pages read do not say. */
  onFailure: HookFailure | null;
  sources: readonly string[];
  read: string;
}

/**
 * How a file holds MCP servers: `json`, the keys down to an object whose keys are the server names (`$project` stands
 * for the project folder's full path; `orTop`: the top of the file when the key is absent); `toml: 'tables'`,
 * `[mcp_servers.<name>]` tables; `toml: 'list'`, `[[mcp_servers]]` tables with the name in `name`.
 */
export type McpShape = { json: readonly string[]; orTop?: boolean } | { toml: 'tables' | 'list' };

export interface McpPlace {
  level: FolderLevel;
  path: string;
  shape: McpShape;
  /** Which part of the file, where one file holds more than one list (shown after the path). */
  part?: string;
}

export interface McpTable {
  files: readonly McpPlace[];
  sources: readonly string[];
  read: string;
}

/**
 * Skills the agent copies in from the person's account at the start of a session, so they load in every project, and
 * the setting that stops it. `loads` reads the settings files named here and never writes them.
 */
export interface AccountSkills {
  /** What loads, as the report names it ("your claude.ai skills"). */
  what: string;
  /** Where it loads ("every Claude Code terminal session"). */
  where: string;
  /** When the source says it happens ("at the start of a session signed in with a claude.ai account"). */
  when: string;
  /** Whose skills come with them, as the source says. */
  includes: string;
  /** How the person can see which ones came; `loads` does not list them. */
  seeThem: string;
  /** The agent's own config folder: the variable that moves it, and where it is otherwise (relative to the home folder). */
  configDir: { env: string; home: string };
  /**
   * Where the agent keeps the copies it downloaded, relative to its config folder: `folder` holds one `<name>/SKILL.md`
   * per skill (listed by name and size, never opened), `trash` is where an off value in the user or managed settings
   * moves them. Absent when the pages read do not say.
   */
  downloaded?: { folder: string; trash: string };
  /** The settings key and the value that turns it off. */
  key: string;
  off: boolean;
  /**
   * The settings files read for the key, in the order shown: `config` is relative to the config folder, `project` to
   * the project. `honoured`: the source says the agent takes the off value from this file; a file that is not is read
   * only to say so.
   */
  files: readonly { level: 'config' | 'project'; path: string; honoured: boolean }[];
  /** Places that can also set it, which `loads` does not read. */
  notRead: string;
  /** What else decides it, which `loads` cannot see. */
  cannotCheck: string;
  /** Files or folders at user level that show the agent is used here, besides the config folder; when none is there, the report says nothing. */
  usedWhen: readonly string[];
  /** The version it arrived in, as the source gives it. */
  since: string;
  sources: readonly string[];
  read: string;
}

export interface AgentFolders {
  /** The same id as in the hook capability table where the agent is in both. */
  id: string;
  name: string;
  /** The instruction files `loads` looks for. */
  instructions: readonly InstructionGroup[];
  /** Skill folders, each a folder of `<name>/SKILL.md`. `loads` lists them; the learn guard treats a file in one as a skill. */
  projectSkills: readonly string[];
  userSkills: readonly string[];
  /** Sub-agent, command and other skill folders. The learn guard treats a file in one as a skill; `loads` does not list them. */
  agentFolders: readonly string[];
  /** System-wide skill folders, as full paths. The learn guard matches them from the root only; `loads` does not list them. */
  systemSkills?: readonly string[];
  /** Memory the agent writes for itself. `loads` lists the files by name and size and never opens them. */
  memory: readonly MemoryPlace[];
  /** File names the learn guard treats as this agent's instructions wherever they sit, in any letter case. */
  learnNames: readonly string[];
  /** Folders whose files the learn guard treats as this agent's instructions (rules; prompts and output styles it loads when chosen). */
  learnRuleFolders: readonly string[];
  /**
   * The agent keeps its own files below this folder, or below `<folder>-<profile>`. The learn guard matches the last
   * part of each of this row's skill, sub-agent and memory paths that start with it anywhere below it, since those
   * folders have bare names (`skills`, `memory`) that would match too much elsewhere.
   */
  ownFolder?: string;
  /** The pages the row was taken from. */
  sources: readonly string[];
  /** The day those pages were read, YYYY-MM-DD. */
  read: string;
  /** Whether a live run of the agent has checked the row. */
  live: boolean;
  /** What the row leaves out or cannot say. */
  note?: string;
  /** Where the agent reads hooks, and what a failed hook does; absent when the pages read do not say where. `loads` counts the events and never shows a command. */
  hooks?: HookTable;
  /** Where the agent reads MCP servers; absent when the pages read do not say where or in what shape. `loads` shows the names only. */
  mcp?: McpTable;
  /** Skills copied in from the person's account in every session, and the setting that stops it; absent when the pages read do not say. */
  accountSkills?: AccountSkills;
  /**
   * User-level files that hold every project's data at once (Claude Code's typed-prompt history). The reads guard asks
   * before an agent reads one. Relative to the home folder; a path that starts with the agent's config folder (the
   * first part of its keyed memory path) moves with it (`CLAUDE_CONFIG_DIR`).
   */
  everyProject?: { files: readonly string[]; sources: readonly string[]; read: string };
  /**
   * The agent's own commands that add an MCP server or a plugin, as its pages name them (the mcp-add guard asks before
   * an agent runs one). Absent when the pages read name none, or could not be read.
   */
  mcpAdds?: McpAdds;
}

// --- MCP server and plugin commands (the mcp-add guard) --------------------------------------------------------------

/**
 * How the words after an add command are read. `server`: a name, then the command that starts it or its address
 * (`claude mcp add <name> [-- ] <command or url>`). `server-json`: a name, then a JSON entry. `import`: no name; it
 * copies another program's servers. `plugin`: a plugin, `name@marketplace` or a package. `source`: a source to add from
 * (a repository, an address or a folder). `enable`: turns on something already installed, named by its first word.
 */
export type McpAddForm = 'server' | 'server-json' | 'import' | 'plugin' | 'source' | 'enable';

export interface McpAddCommand {
  /** The words after the program's name, as the page gives them; `a|b` lists a word's aliases (`plugin|plugins`). */
  words: readonly string[];
  /** What it adds, in the reason's words. */
  adds: 'MCP server' | 'plugin' | 'plugin marketplace' | 'extension';
  form: McpAddForm;
  /** The options that take a value, so the name and the source are found among the other words. */
  valueFlags: readonly string[];
  /** Options whose value is the source (`--url`, `--marketplace`). */
  sourceFlags?: readonly string[];
  /** The page that names the command, and the day it was read (for a stored copy, the day of the copy). */
  source: string;
  read: string;
  /** True when the page could not be fetched directly and `read` is the date of a stored copy of it. */
  copy?: boolean;
}

/**
 * A file this host reads MCP servers or plugins from that the `loads` MCP column does not name, for the mcp-add guard
 * alone: matched by its last parts in any folder. With `keys`, a Write or Edit asks only when its new text holds one of
 * them (or gives no text); a shell write always asks, as its text is not seen.
 */
export interface McpAddFile {
  path: string;
  keys?: readonly string[];
  source: string;
  read: string;
  copy?: boolean;
}

export interface McpAdds {
  /** The program's name as typed (`claude`). Run through npx and the like, a package whose last part is this name, or starts with it and a dash, counts. */
  program: string;
  commands: readonly McpAddCommand[];
  /** Options before the subcommand after which the words are a prompt for the model, not a command (`claude -p`). */
  promptFlags?: readonly string[];
  /** Files for the mcp-add guard alone (see `McpAddFile`). */
  files?: readonly McpAddFile[];
}

/** Claude Code's options for `claude mcp add` and `add-json` that take a value (its MCP page, read 16 Dec 2026). */
const CLAUDE_MCP_FLAGS = ['-t', '--transport', '-s', '--scope', '-e', '--env', '-H', '--header', '--client-id', '--client-secret', '--callback-port'];
const CLAUDE_MCP_PAGE = 'https://code.claude.com/docs/en/mcp.md';
const CLAUDE_PLUGIN_PAGE = 'https://code.claude.com/docs/en/plugins/cli-reference.md';
const CLAUDE_PLUGIN_FLAGS = ['-s', '--scope', '--config', '--accept-command', '--marketplace'];
const GEMINI_MCP_PAGE = 'https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md';
const GEMINI_EXT_PAGE = 'https://github.com/google-gemini/gemini-cli/blob/main/docs/extensions/reference.md';
const COPILOT_MCP_PAGE = 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers';
const COPILOT_PLUGIN_PAGE = 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-finding-installing';

const CLAUDE_MCP_ADDS: McpAdds = {
  program: 'claude',
  commands: [
    { words: ['mcp', 'add'], adds: 'MCP server', form: 'server', valueFlags: CLAUDE_MCP_FLAGS, source: CLAUDE_MCP_PAGE, read: '2026-12-16' },
    { words: ['mcp', 'add-json'], adds: 'MCP server', form: 'server-json', valueFlags: CLAUDE_MCP_FLAGS, source: CLAUDE_MCP_PAGE, read: '2026-12-16' },
    { words: ['mcp', 'add-from-claude-desktop'], adds: 'MCP server', form: 'import', valueFlags: ['-s', '--scope'], source: CLAUDE_MCP_PAGE, read: '2026-12-16' },
    { words: ['plugin|plugins', 'install|i'], adds: 'plugin', form: 'plugin', valueFlags: CLAUDE_PLUGIN_FLAGS, sourceFlags: ['--marketplace'], source: CLAUDE_PLUGIN_PAGE, read: '2026-12-16' },
    { words: ['plugin|plugins', 'enable'], adds: 'plugin', form: 'enable', valueFlags: ['-s', '--scope'], source: CLAUDE_PLUGIN_PAGE, read: '2026-12-16' },
    { words: ['plugin|plugins', 'marketplace', 'add'], adds: 'plugin marketplace', form: 'source', valueFlags: ['--scope', '--sparse'], source: CLAUDE_PLUGIN_PAGE, read: '2026-12-16' },
  ],
  // `claude -p "query"`: its CLI reference, read 16 Dec 2026.
  promptFlags: ['-p', '--print'],
  // The settings page (read 16 Dec 2026) names `enabledPlugins` and `extraKnownMarketplaces` in `.claude/settings.json`;
  // it lists the same keys for every settings file, the local one included.
  files: [
    { path: '.claude/settings.json', keys: ['enabledPlugins', 'extraKnownMarketplaces'], source: 'https://code.claude.com/docs/en/settings.md', read: '2026-12-16' },
    { path: '.claude/settings.local.json', keys: ['enabledPlugins', 'extraKnownMarketplaces'], source: 'https://code.claude.com/docs/en/settings.md', read: '2026-12-16' },
  ],
};

const GEMINI_MCP_ADDS: McpAdds = {
  program: 'gemini',
  commands: [
    { words: ['mcp', 'add'], adds: 'MCP server', form: 'server', valueFlags: ['-s', '--scope', '-t', '--transport', '-e', '--env', '-H', '--header', '--timeout', '--description', '--include-tools', '--exclude-tools'], source: GEMINI_MCP_PAGE, read: '2026-12-16' },
    { words: ['mcp', 'enable'], adds: 'MCP server', form: 'enable', valueFlags: [], source: GEMINI_MCP_PAGE, read: '2026-12-16' },
    { words: ['extensions', 'install'], adds: 'extension', form: 'source', valueFlags: ['--ref'], source: GEMINI_EXT_PAGE, read: '2026-12-16' },
    { words: ['extensions', 'link'], adds: 'extension', form: 'source', valueFlags: [], source: GEMINI_EXT_PAGE, read: '2026-12-16' },
    { words: ['extensions', 'enable'], adds: 'extension', form: 'enable', valueFlags: ['--scope'], source: GEMINI_EXT_PAGE, read: '2026-12-16' },
  ],
  promptFlags: ['-p', '--prompt'],
};

// Copilot's pages were read as stored copies of 8 Dec (MCP) and 22 Nov 2026 (plugins); docs.github.com could not be fetched directly.
const COPILOT_MCP_ADDS: McpAdds = {
  program: 'copilot',
  commands: [
    { words: ['mcp', 'add'], adds: 'MCP server', form: 'server', valueFlags: ['--env', '--header', '--transport', '--tools', '--timeout'], source: COPILOT_MCP_PAGE, read: '2026-12-08', copy: true },
    { words: ['mcp', 'enable'], adds: 'MCP server', form: 'enable', valueFlags: [], source: COPILOT_MCP_PAGE, read: '2026-12-08', copy: true },
    { words: ['plugin', 'install'], adds: 'plugin', form: 'plugin', valueFlags: [], source: COPILOT_PLUGIN_PAGE, read: '2026-11-22', copy: true },
    { words: ['plugin', 'marketplace', 'add'], adds: 'plugin marketplace', form: 'source', valueFlags: [], source: COPILOT_PLUGIN_PAGE, read: '2026-11-22', copy: true },
  ],
  promptFlags: ['-p', '--prompt'],
};

// Codex's MCP page (a stored copy of 10 Dec 2026) names `codex mcp add` with --url only; its plugins page names no command.
const CODEX_MCP_ADDS: McpAdds = {
  program: 'codex',
  commands: [{ words: ['mcp', 'add'], adds: 'MCP server', form: 'server', valueFlags: ['--oauth-client-id', '--oauth-client-secret', '--env'], sourceFlags: ['--url'], source: 'https://learn.chatgpt.com/codex/extend/mcp', read: '2026-12-10', copy: true }],
};

// opencode's pages, stored copies of 15 Dec 2026.
const OPENCODE_MCP_ADDS: McpAdds = {
  program: 'opencode',
  commands: [
    { words: ['mcp', 'add'], adds: 'MCP server', form: 'server', valueFlags: ['--env', '--header'], sourceFlags: ['--url'], source: 'https://opencode.ai/docs/mcp-servers/', read: '2026-12-15', copy: true },
    { words: ['plugin', 'add'], adds: 'plugin', form: 'plugin', valueFlags: [], source: 'https://opencode.ai/docs/plugins/', read: '2026-12-15', copy: true },
  ],
  // Its config page (a stored copy of 15 Dec 2026): `opencode.json` or `opencode.jsonc` in the project, in `.opencode/`
  // or in `~/.config/opencode/`, with MCP servers under `mcp` and plugins under `plugin`.
  files: [
    { path: 'opencode.json', keys: ['mcp', 'plugin'], source: 'https://opencode.ai/docs/config/', read: '2026-12-15', copy: true },
    { path: 'opencode.jsonc', keys: ['mcp', 'plugin'], source: 'https://opencode.ai/docs/config/', read: '2026-12-15', copy: true },
  ],
};

// --- end of the MCP server and plugin commands ---------------------------------------------------------------------

const READ = '2026-12-08';

/** Claude Code's hook files, which some other agents read too. */
const CLAUDE_PROJECT_HOOKS: readonly HookPlace[] = [
  { level: 'project', path: '.claude/settings.json', shape: 'hooks' },
  { level: 'project', path: '.claude/settings.local.json', shape: 'hooks' },
];
const CLAUDE_USER_HOOKS: readonly HookPlace[] = [{ level: 'user', path: '.claude/settings.json', shape: 'hooks' }];

export const AGENT_FOLDERS: readonly AgentFolders[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    instructions: [
      { level: 'project', mode: 'all', paths: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md', '.claude/rules/**/*.md'] },
      { level: 'project', mode: 'all', paths: ['AGENTS.md'], unless: ['CLAUDE.md', 'CLAUDE.local.md'], importReads: true },
      { level: 'user', mode: 'all', paths: ['.claude/CLAUDE.md', '.claude/rules/**/*.md'] },
    ],
    projectSkills: ['.claude/skills'],
    userSkills: ['.claude/skills'],
    agentFolders: ['.claude/agents', '.claude/commands'],
    memory: [
      { level: 'user', path: '.claude/projects/*/memory', below: true, projectKey: { rule: 'claude-code', sources: ['https://code.claude.com/docs/en/memory.md', 'https://code.claude.com/docs/en/sessions.md'], read: '2026-12-16' } },
      { level: 'user', path: '.claude/agent-memory', below: true },
      { level: 'project', path: '.claude/agent-memory', below: true },
    ],
    everyProject: { files: ['.claude/history.jsonl'], sources: ['https://code.claude.com/docs/en/claude-directory.md'], read: '2026-12-16' },
    learnNames: ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'MEMORY.md'],
    learnRuleFolders: ['.claude/rules', '.claude/output-styles'],
    sources: ['https://code.claude.com/docs/en/memory.md', 'https://code.claude.com/docs/en/skills.md', 'https://code.claude.com/docs/en/sub-agents.md', 'https://code.claude.com/docs/en/output-styles.md'],
    read: READ,
    live: false,
    note: 'AGENTS.md is read only when no CLAUDE.md or CLAUDE.local.md is there, unless one of them imports it. The MEMORY.md in its memory folder is loaded at the start of a session.',
    hooks: {
      files: [...CLAUDE_PROJECT_HOOKS, ...CLAUDE_USER_HOOKS],
      onFailure: { says: 'on most events a hook that fails or times out lets the call run, unless the hook has "onFailure": "block"', source: 'https://code.claude.com/docs/en/hooks.md', read: READ },
      sources: ['https://code.claude.com/docs/en/hooks.md'],
      read: READ,
    },
    mcp: {
      files: [
        { level: 'project', path: '.mcp.json', shape: { json: ['mcpServers'] } },
        { level: 'user', path: '.claude.json', shape: { json: ['mcpServers'] } },
        { level: 'user', path: '.claude.json', shape: { json: ['projects', '$project', 'mcpServers'] }, part: "this project's entry" },
      ],
      sources: ['https://code.claude.com/docs/en/mcp.md'],
      read: READ,
    },
    mcpAdds: CLAUDE_MCP_ADDS,
    accountSkills: {
      what: 'your claude.ai skills',
      where: 'every Claude Code terminal session',
      when: 'at the start of a session signed in with a claude.ai account',
      includes: "skills your organisation provides there and Anthropic's own, such as pdf",
      seeThem: 'in Claude Code, /skills lists them under "claude.ai sync"',
      configDir: { env: 'CLAUDE_CONFIG_DIR', home: '.claude' },
      key: 'syncClaudeAiSkills',
      off: false,
      // The settings page's "exceptions to managed settings precedence": false is honoured from managed settings,
      // --settings, the user file and the project-local file, even over a managed true; a false in the shared project
      // file is ignored. The reference: true is the same as not set.
      files: [
        { level: 'config', path: 'settings.json', honoured: true },
        { level: 'project', path: '.claude/settings.local.json', honoured: true },
        { level: 'project', path: '.claude/settings.json', honoured: false },
      ],
      notRead: 'managed settings and files passed with --settings',
      // The skills page, "Where synced skills load" (read 16 Dec 2026), lists the sessions that do not sync; "among others"
      // because the list has grown at each read.
      cannotCheck:
        'whether Claude Code here signs in with a claude.ai account and fetches feature flags (among others, it does not copy them with only an API key, with ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN or apiKeyHelper set, with CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC set, with telemetry off and ANTHROPIC_BASE_URL at a host other than Anthropic\'s, through a Claude apps gateway, on Amazon Bedrock or another provider, in bare mode, with --safe-mode, or with --setting-sources without user), whether your organisation has turned off the "Plugins and skills" setting on claude.ai, and which version it is',
      // The skills page and the settings reference: downloads go to ~/.claude/skills/synced/; a false in user or managed
      // settings moves them to ~/.claude/skills/.trash/. The pages do not say whether this follows CLAUDE_CONFIG_DIR;
      // the variable's row says settings, history and plugins move with it, and plugins sync to plugins/synced/ beside
      // it, so it is read below the config folder like the settings.
      downloaded: { folder: 'skills/synced', trash: 'skills/.trash' },
      usedWhen: ['.claude.json'],
      since: 'Claude Code v2.1.273',
      sources: ['https://code.claude.com/docs/en/settings.md', 'https://code.claude.com/docs/en/settings-reference.md', 'https://code.claude.com/docs/en/skills.md', 'https://support.claude.com/en/articles/12512180-use-skills-in-claude.md'],
      read: '2026-12-16',
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    instructions: [
      { level: 'project', mode: 'first', paths: ['AGENTS.override.md', 'AGENTS.md'] },
      { level: 'user', mode: 'first', paths: ['.codex/AGENTS.override.md', '.codex/AGENTS.md'] },
    ],
    projectSkills: ['.agents/skills'],
    userSkills: ['.agents/skills'],
    agentFolders: ['.codex/agents'],
    systemSkills: ['/etc/codex/skills'],
    memory: [
      { level: 'user', path: '.codex/memories' },
      { level: 'user', path: '.codex/memories_v2' },
    ],
    learnNames: ['AGENTS.md', 'AGENTS.override.md'],
    learnRuleFolders: [],
    sources: ['https://learn.chatgpt.com/docs/agent-configuration/agents-md.md', 'https://learn.chatgpt.com/docs/build-skills.md', 'https://learn.chatgpt.com/docs/customization/memories.md', 'https://learn.chatgpt.com/docs/agent-configuration/subagents.md'],
    read: READ,
    live: false,
    note: 'User files are shown under ~/.codex, the default when CODEX_HOME is not set. The system skills folder /etc/codex/skills is not listed.',
    hooks: {
      files: [
        { level: 'project', path: '.codex/hooks.json', shape: 'hooks' },
        { level: 'user', path: '.codex/hooks.json', shape: 'hooks' },
      ],
      notCounted: [
        { level: 'project', path: '.codex/config.toml', why: 'hooks written inline in config.toml are not counted' },
        { level: 'user', path: '.codex/config.toml', why: 'hooks written inline in config.toml are not counted' },
      ],
      onFailure: { says: 'a PreToolUse hook that errors, times out or gives an answer it cannot read can let the call run; the page names no setting that changes this', source: 'https://learn.chatgpt.com/docs/hooks.md', read: READ },
      sources: ['https://learn.chatgpt.com/docs/hooks.md'],
      read: READ,
    },
    mcp: {
      files: [
        { level: 'project', path: '.codex/config.toml', shape: { toml: 'tables' } },
        { level: 'user', path: '.codex/config.toml', shape: { toml: 'tables' } },
      ],
      sources: ['https://learn.chatgpt.com/docs/config-file/config-reference.md'],
      read: READ,
    },
    mcpAdds: CODEX_MCP_ADDS,
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    instructions: [
      { level: 'project', mode: 'all', paths: ['GEMINI.md'] },
      { level: 'user', mode: 'all', paths: ['.gemini/GEMINI.md'] },
    ],
    projectSkills: ['.gemini/skills', '.agents/skills'],
    userSkills: ['.gemini/skills', '.agents/skills'],
    agentFolders: ['.gemini/agents', '.gemini/commands'],
    memory: [],
    learnNames: ['GEMINI.md'],
    learnRuleFolders: [],
    sources: ['https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md', 'https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md', 'https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/memory.md', 'https://geminicli.com/docs/extensions/reference.md'],
    read: READ,
    live: false,
    note: 'AGENTS.md is read only when its context.fileName setting names it. Where it keeps its private memory was not found.',
    hooks: {
      files: [
        { level: 'project', path: '.gemini/settings.json', shape: 'hooks' },
        { level: 'user', path: '.gemini/settings.json', shape: 'hooks' },
      ],
      onFailure: { says: 'a hook that exits with a code other than 0 or 2, or prints output that is not JSON, lets the call run', source: 'https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/hooks/index.md', read: READ },
      sources: ['https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/hooks/index.md'],
      read: READ,
    },
    mcp: {
      files: [
        { level: 'project', path: '.gemini/settings.json', shape: { json: ['mcpServers'] } },
        { level: 'user', path: '.gemini/settings.json', shape: { json: ['mcpServers'] } },
      ],
      sources: ['https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md'],
      read: READ,
    },
    mcpAdds: GEMINI_MCP_ADDS,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    instructions: [{ level: 'project', mode: 'all', paths: ['AGENTS.md', '.cursor/rules/**/*.mdc'] }],
    projectSkills: ['.agents/skills', '.cursor/skills', '.claude/skills', '.codex/skills'],
    userSkills: ['.agents/skills', '.cursor/skills', '.claude/skills', '.codex/skills'],
    agentFolders: ['.cursor/agents'],
    memory: [],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: ['.cursor/rules'],
    sources: ['https://docs.grok.com/build/agents-window/rules.md', 'https://docs.grok.com/build/agents-window/skills.md', 'https://docs.grok.com/build/agents-window/subagents.md'],
    read: READ,
    live: false,
    note: 'User rules are kept in its settings, not in a file.',
    hooks: {
      files: [
        { level: 'project', path: '.cursor/hooks.json', shape: 'hooks' },
        { level: 'user', path: '.cursor/hooks.json', shape: 'hooks' },
        ...CLAUDE_PROJECT_HOOKS,
        ...CLAUDE_USER_HOOKS,
      ],
      onFailure: { says: 'a hook that crashes, times out or prints output it cannot read lets the call run, unless the hook has "failClosed": true', source: 'https://docs.grok.com/build/agents-window/hooks.md', read: READ },
      sources: ['https://docs.grok.com/build/agents-window/hooks.md', 'https://docs.grok.com/build/agents-window/reference/third-party-hooks.md'],
      read: READ,
    },
  },
  {
    id: 'grok-build',
    name: 'Grok Build',
    instructions: [{ level: 'project', mode: 'all', paths: ['AGENTS.md', 'Agents.md', 'AGENT.md', 'CLAUDE.md', 'Claude.md', 'CLAUDE.local.md', '.grok/rules/*.md', '.claude/rules/*.md', '.cursor/rules/*.md'] }],
    projectSkills: ['.grok/skills'],
    userSkills: ['.grok/skills', '.agents/skills'],
    agentFolders: ['.grok/agents'],
    memory: [],
    learnNames: ['AGENTS.md', 'AGENT.md', 'CLAUDE.md', 'CLAUDE.local.md'],
    learnRuleFolders: ['.claude/rules', '.cursor/rules'],
    sources: ['https://docs.grok.com/build/features/project-rules.md', 'https://docs.grok.com/build/features/skills-plugins-marketplaces.md', 'https://docs.grok.com/build/features/subagents.md'],
    read: READ,
    live: false,
    note: "Its page says it also reads Claude Code's skills without naming the folders, so they are not listed. Its files under ~/.grok are not named either.",
    hooks: {
      files: [
        { level: 'project', path: '.grok/hooks/*.json', shape: 'hooks' },
        { level: 'user', path: '.grok/hooks/*.json', shape: 'hooks' },
        { level: 'project', path: '.claude/settings.json', shape: 'hooks' },
        { level: 'project', path: '.cursor/hooks.json', shape: 'hooks' },
      ],
      onFailure: { says: 'only exit 2 or a deny answer blocks; any other failure lets the call run, unless the hook has "failClosed": true', source: 'https://docs.grok.com/build/features/hooks.md', read: READ },
      sources: ['https://docs.grok.com/build/features/hooks.md'],
      read: READ,
    },
    mcp: {
      files: [
        { level: 'project', path: '.grok/config.toml', shape: { toml: 'tables' } },
        { level: 'user', path: '.grok/config.toml', shape: { toml: 'tables' } },
      ],
      sources: ['https://docs.grok.com/build/features/mcp-servers.md'],
      read: READ,
    },
  },
  {
    id: 'devin',
    name: 'Devin (formerly Windsurf)',
    instructions: [
      { level: 'project', mode: 'all', paths: ['AGENTS.md', 'AGENTS.local.md', 'AGENT.md', '.devin/rules/*.md', '.devin/global_rules.md', '.windsurf/rules/*.md', '.windsurf/global_rules.md', '.windsurfrules'] },
      { level: 'user', mode: 'all', paths: ['.devin/rules/*.md', '.devin/global_rules.md'] },
    ],
    projectSkills: ['.devin/skills', '.agents/skills', '.windsurf/skills', '.claude/skills', '.github/skills', '.codex/skills', '.kiro/skills'],
    userSkills: ['.config/devin/skills', '.agents/skills', '.copilot/skills', '.codex/skills', '.kiro/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md', 'AGENT.md', '.windsurfrules'],
    learnRuleFolders: ['.windsurf/rules'],
    sources: ['https://docs.devin.ai/desktop/devin-local/customizations', 'https://docs.devin.ai/cli/reference/configuration/read-config-from.md'],
    read: READ,
    live: false,
    note: 'Each folder it imports from another agent can be switched off with read_config_from.',
    hooks: {
      files: [{ level: 'project', path: '.devin/hooks.v1.json', shape: 'map' }, ...CLAUDE_PROJECT_HOOKS],
      onFailure: null,
      sources: ['https://docs.devin.ai/cli/extensibility/hooks/overview.md'],
      read: READ,
    },
  },
  {
    id: 'copilot-cli',
    name: 'GitHub Copilot',
    instructions: [
      { level: 'project', mode: 'all', paths: ['.github/copilot-instructions.md', '.github/instructions/**/*.instructions.md', 'AGENTS.md', 'CLAUDE.md', '.claude/CLAUDE.md', 'GEMINI.md'] },
      { level: 'user', mode: 'all', paths: ['.copilot/copilot-instructions.md', '.copilot/instructions/**/*.instructions.md'] },
    ],
    projectSkills: ['.github/skills', '.claude/skills', '.agents/skills'],
    userSkills: ['.copilot/skills', '.agents/skills'],
    agentFolders: ['.github/agents', '.copilot/agents'],
    memory: [],
    learnNames: ['copilot-instructions.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md'],
    learnRuleFolders: ['.github/instructions', '.github/prompts'],
    sources: ['https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions', 'https://docs.github.com/en/copilot/concepts/agents/about-agent-skills', 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli', 'https://code.visualstudio.com/docs/copilot/customization/prompt-files'],
    read: READ,
    live: false,
    note: "Copilot Memory is kept on GitHub's side, not on disk. Prompt files in .github/prompts are read in the editor when chosen, and are not listed.",
    hooks: {
      files: [
        { level: 'project', path: '.github/hooks/*.json', shape: 'hooks' },
        { level: 'project', path: '.github/copilot/settings.json', shape: 'hooks' },
        { level: 'project', path: '.github/copilot/settings.local.json', shape: 'hooks' },
        { level: 'user', path: '.copilot/hooks/*.json', shape: 'hooks' },
        { level: 'user', path: '.copilot/settings.json', shape: 'hooks' },
        ...CLAUDE_PROJECT_HOOKS,
      ],
      onFailure: { says: 'a preToolUse command hook that crashes or exits with an error denies the call; one that times out or prints output it cannot read lets it run', source: 'https://docs.github.com/en/copilot/reference/hooks-reference', read: '2026-12-07' },
      sources: ['https://docs.github.com/en/copilot/reference/hooks-reference'],
      read: READ,
    },
    mcp: {
      files: [
        { level: 'project', path: '.mcp.json', shape: { json: ['mcpServers'], orTop: true } },
        { level: 'user', path: '.copilot/mcp-config.json', shape: { json: ['mcpServers'], orTop: true } },
      ],
      sources: ['https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers'],
      read: READ,
    },
    mcpAdds: COPILOT_MCP_ADDS,
  },
  {
    id: 'cline',
    name: 'Cline',
    instructions: [
      { level: 'project', mode: 'all', paths: ['.clinerules/*', '.cline/rules/*', '.cursorrules', '.windsurfrules', 'AGENTS.md'] },
      { level: 'user', mode: 'all', paths: ['.agents/AGENTS.md', 'Documents/Cline/Rules/*', '.cline/rules/*', 'Cline/Rules/*'] },
    ],
    projectSkills: ['.cline/skills', '.clinerules/skills', '.claude/skills'],
    userSkills: ['.cline/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['.cursorrules', '.windsurfrules', 'AGENTS.md'],
    learnRuleFolders: ['.clinerules'],
    sources: ['https://docs.cline.bot/customization/cline-rules.md', 'https://docs.cline.bot/customization/skills.md'],
    read: READ,
    live: false,
  },
  {
    id: 'roo-code',
    name: 'Roo Code',
    instructions: [
      { level: 'project', mode: 'all', paths: ['.roo/rules/*'] },
      { level: 'project', mode: 'first', paths: ['AGENTS.md', 'AGENT.md'] },
      { level: 'user', mode: 'all', paths: ['.roo/rules/*'] },
    ],
    projectSkills: ['.roo/skills', '.agents/skills'],
    userSkills: ['.roo/skills', '.agents/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md', 'AGENT.md'],
    learnRuleFolders: [],
    sources: ['https://roocodeinc.github.io/Roo-Code/features/custom-instructions', 'https://roocodeinc.github.io/Roo-Code/features/skills'],
    read: READ,
    live: false,
    note: 'Roo Code is archived. Its fallback .roorules file and its per-mode rule and skill folders are not listed.',
  },
  {
    id: 'opencode',
    name: 'opencode',
    instructions: [
      { level: 'project', mode: 'first', paths: ['AGENTS.md', 'CLAUDE.md'] },
      { level: 'user', mode: 'first', paths: ['.config/opencode/AGENTS.md', '.claude/CLAUDE.md'] },
    ],
    projectSkills: ['.opencode/skills', '.claude/skills', '.agents/skills'],
    userSkills: ['.config/opencode/skills', '.claude/skills', '.agents/skills'],
    agentFolders: ['.opencode/agents', '.config/opencode/agents'],
    memory: [],
    learnNames: ['AGENTS.md', 'CLAUDE.md'],
    learnRuleFolders: [],
    sources: ['https://opencode.ai/docs/rules', 'https://opencode.ai/docs/skills', 'https://opencode.ai/docs/agents'],
    read: READ,
    live: false,
    note: "OPENCODE_DISABLE_CLAUDE_CODE=1 stops it reading Claude Code's files.",
    mcpAdds: OPENCODE_MCP_ADDS,
  },
  {
    id: 'amp',
    name: 'Amp',
    instructions: [
      { level: 'project', mode: 'first', paths: ['AGENTS.md', 'AGENT.md', 'CLAUDE.md'] },
      { level: 'project', mode: 'all', paths: ['.claude/rules/*.md'] },
      { level: 'user', mode: 'all', paths: ['.config/amp/AGENTS.md', '.config/AGENTS.md'] },
    ],
    projectSkills: ['.agents/skills', '.claude/skills'],
    userSkills: ['.config/agents/skills', '.agents/skills', '.config/amp/skills', '.claude/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md', 'AGENT.md', 'CLAUDE.md'],
    learnRuleFolders: ['.claude/rules'],
    sources: ['https://ampcode.com/docs/markdown/customize/agents-md', 'https://ampcode.com/docs/markdown/customize/skills'],
    read: READ,
    live: false,
  },
  {
    id: 'zed',
    name: 'Zed',
    instructions: [
      { level: 'project', mode: 'first', paths: ['.rules', '.cursorrules', '.windsurfrules', '.clinerules', '.github/copilot-instructions.md', 'AGENT.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md'] },
      { level: 'user', mode: 'all', paths: ['.config/zed/AGENTS.md'] },
    ],
    projectSkills: ['.agents/skills'],
    userSkills: ['.agents/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['.cursorrules', '.windsurfrules', 'copilot-instructions.md', 'AGENT.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md'],
    learnRuleFolders: [],
    sources: ['https://zed.dev/docs/ai/instructions', 'https://zed.dev/docs/ai/skills'],
    read: READ,
    live: false,
    note: 'Other agents run inside Zed read their own files.',
  },
  {
    id: 'kiro',
    name: 'Kiro',
    instructions: [
      { level: 'project', mode: 'all', paths: ['.kiro/steering/*.md', 'AGENTS.md'] },
      { level: 'user', mode: 'all', paths: ['.kiro/steering/*.md'] },
    ],
    projectSkills: ['.kiro/skills'],
    userSkills: ['.kiro/skills'],
    agentFolders: ['.kiro/agents'],
    memory: [{ level: 'user', path: '.kiro/crew/workspace/memory' }],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://kiro.dev/docs/steering.md', 'https://kiro.dev/docs/skills.md', 'https://kiro.dev/docs/crew/features/memory.md', 'https://kiro.dev/docs/custom-agents.md'],
    read: READ,
    live: false,
    note: 'Kiro Crew also keeps memory in a database, not listed.',
  },
  {
    id: 'openhands',
    name: 'OpenHands',
    instructions: [{ level: 'project', mode: 'all', paths: ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'] }],
    projectSkills: ['.agents/skills', '.openhands/skills', '.openhands/microagents'],
    userSkills: ['.agents/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'],
    learnRuleFolders: [],
    sources: ['https://docs.openhands.dev/overview/skills.md'],
    read: READ,
    live: false,
  },
  {
    id: 'goose',
    name: 'goose',
    instructions: [
      { level: 'project', mode: 'all', paths: ['AGENTS.md', '.goosehints'] },
      { level: 'user', mode: 'all', paths: ['.config/goose/.goosehints'] },
    ],
    projectSkills: ['.agents/skills', '.goose/skills', '.claude/skills'],
    userSkills: ['.agents/skills', '.claude/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://goose-docs.ai/docs/guides/context-engineering/using-goosehints.md', 'https://goose-docs.ai/docs/guides/context-engineering/using-skills.md'],
    read: READ,
    live: false,
    note: 'CONTEXT_FILE_NAMES can name other instruction files.',
  },
  {
    id: 'mistral-vibe',
    name: 'Mistral Vibe',
    instructions: [
      { level: 'project', mode: 'all', paths: ['AGENTS.md'] },
      { level: 'user', mode: 'all', paths: ['.vibe/AGENTS.md'] },
    ],
    projectSkills: ['.vibe/skills', '.agents/skills'],
    userSkills: ['.vibe/skills', '.agents/skills'],
    agentFolders: ['.vibe/agents'],
    memory: [],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://docs.mistral.ai/vibe/code/cli/agents.md', 'https://docs.mistral.ai/vibe/code/cli/skills.md'],
    read: READ,
    live: false,
    note: 'Project files are read only in a folder it trusts.',
    hooks: {
      files: [
        { level: 'project', path: '.vibe/hooks.toml', shape: 'toml' },
        { level: 'user', path: '.vibe/hooks.toml', shape: 'toml' },
      ],
      onFailure: { says: 'a hook that exits with an error, times out, cannot start or prints output it cannot use lets the call run, unless the hook has strict = true', source: 'https://docs.mistral.ai/vibe/code/cli/hooks.md', read: '2026-12-07' },
      sources: ['https://docs.mistral.ai/vibe/code/cli/hooks.md'],
      read: '2026-12-07',
    },
    mcp: {
      files: [
        { level: 'project', path: '.vibe/config.toml', shape: { toml: 'list' } },
        { level: 'user', path: '.vibe/config.toml', shape: { toml: 'list' } },
      ],
      sources: ['https://docs.mistral.ai/vibe/code/cli/mcp-servers.md'],
      read: READ,
    },
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    instructions: [
      { level: 'project', mode: 'all', paths: ['QWEN.md', 'AGENTS.md'] },
      { level: 'user', mode: 'all', paths: ['.qwen/QWEN.md'] },
    ],
    projectSkills: ['.qwen/skills'],
    userSkills: ['.qwen/skills', '.agents/skills'],
    agentFolders: ['.qwen/agents'],
    memory: [{ level: 'user', path: '.qwen/projects/*/memory', below: true }],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/memory.md', 'https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/skills.md', 'https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/sub-agents.md'],
    read: READ,
    live: false,
    note: 'Its /learn command writes skills into .qwen/skills by itself. Its memory page (read 2026-12-16) does not say how a project\'s folder under ~/.qwen/projects is named, so loads lists none of them.',
    hooks: {
      files: [
        { level: 'project', path: '.qwen/settings.json', shape: 'hooks' },
        { level: 'user', path: '.qwen/settings.json', shape: 'hooks' },
      ],
      onFailure: { says: 'a hook that cannot start, times out, exits with a code other than 0 or 2 or prints JSON it cannot read lets the call run, unless the hook has "onFailure": "block"', source: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/', read: '2026-12-07' },
      sources: ['https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/'],
      read: '2026-12-07',
    },
  },
  {
    id: 'factory-droid',
    name: 'Factory Droid',
    instructions: [{ level: 'project', mode: 'first', paths: ['AGENTS.md', 'agents.md', 'Agents.md', 'CLAUDE.md', 'Claude.md'] }],
    projectSkills: ['.factory/skills', '.agents/skills', '.agent/skills'],
    userSkills: ['.factory/skills', '.agents/skills', '.agent/skills'],
    agentFolders: ['.factory/droids'],
    memory: [],
    learnNames: ['AGENTS.md', 'CLAUDE.md'],
    learnRuleFolders: [],
    sources: ['https://docs.factory.ai/cli/configuration/agents-md.md', 'https://docs.factory.ai/cli/configuration/skills.md', 'https://docs.factory.ai/cli/configuration/custom-droids.md'],
    read: READ,
    live: false,
    note: 'Its page names five file names without saying whether more than one is read; the first one found is shown.',
    hooks: {
      files: (['project', 'user'] as const).flatMap((level) => [
        { level, path: '.factory/settings.local.json', shape: 'hooks' as const },
        { level, path: '.factory/hooks.json', shape: 'map' as const },
        { level, path: '.factory/hooks/hooks.json', shape: 'map' as const, unless: '.factory/hooks.json' },
        { level, path: '.factory/settings.json', shape: 'hooks' as const },
      ]),
      onFailure: { says: 'a hook that cannot start, times out, exits with an error or prints JSON it cannot use lets the call run, unless the hook has "onFailure": "block"', source: 'https://docs.factory.ai/reference/hooks-reference.md', read: '2026-12-07' },
      sources: ['https://docs.factory.ai/reference/hooks-reference.md'],
      read: '2026-12-07',
    },
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    instructions: [{ level: 'user', mode: 'all', paths: ['.openclaw/workspace/AGENTS.md', '.openclaw/workspace/SOUL.md', '.openclaw/workspace/USER.md', '.openclaw/workspace/BOOT.md', '.openclaw/workspace/BOOTSTRAP.md', '.openclaw/workspace/MEMORY.md'] }],
    projectSkills: [],
    userSkills: ['.openclaw/workspace/skills', '.openclaw/workspace/.agents/skills', '.agents/skills'],
    agentFolders: ['.openclaw/agents/*/agent/workshop-skills'],
    memory: [
      { level: 'user', path: '.openclaw/workspace/memory' },
      { level: 'user', path: '.openclaw/workspace/DREAMS.md', file: true },
    ],
    learnNames: ['AGENTS.md', 'MEMORY.md'],
    learnRuleFolders: [],
    ownFolder: '.openclaw',
    sources: ['https://docs.openclaw.ai/concepts/agent-workspace.md', 'https://docs.openclaw.ai/tools/skills.md', 'https://docs.openclaw.ai/concepts/memory.md'],
    read: READ,
    live: false,
    note: 'Shown at the default workspace, ~/.openclaw/workspace. A workspace or profile set elsewhere is not looked at.',
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    instructions: [
      { level: 'project', mode: 'all', paths: ['AGENTS.md', 'GEMINI.md', '.agents/AGENTS.md', '.agents/GEMINI.md', '.agents/rules/*.md'] },
      { level: 'user', mode: 'all', paths: ['.gemini/AGENTS.md', '.gemini/GEMINI.md', '.gemini/config/AGENTS.md', '.gemini/config/GEMINI.md', '.gemini/config/rules/*.md'] },
    ],
    projectSkills: ['.agents/skills'],
    userSkills: ['.gemini/config/skills'],
    agentFolders: ['.agents/agents', '.gemini/config/agents'],
    memory: [],
    learnNames: ['AGENTS.md', 'GEMINI.md'],
    learnRuleFolders: [],
    sources: ['https://antigravity.google/docs/rules-workflows', 'https://antigravity.google/docs/skills', 'https://antigravity.google/docs/subagents'],
    read: READ,
    live: false,
  },
  {
    id: 'junie',
    name: 'JetBrains Junie',
    instructions: [
      { level: 'project', mode: 'all', paths: ['.junie/AGENTS.md'] },
      { level: 'project', mode: 'all', paths: ['AGENTS.md', '.junie/playbook.md', '.junie/rules/*.md'], unless: ['.junie/AGENTS.md'] },
      { level: 'user', mode: 'all', paths: ['.junie/AGENTS.md'] },
    ],
    projectSkills: ['.junie/skills', '.agents/skills'],
    userSkills: ['.junie/skills', '.agents/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://junie.jetbrains.com/docs/guidelines-and-memory.html', 'https://junie.jetbrains.com/docs/agent-skills.html'],
    read: READ,
    live: false,
  },
  {
    id: 'pi',
    name: 'Pi',
    instructions: [{ level: 'project', mode: 'all', paths: ['AGENTS.md'] }],
    projectSkills: ['.agents/skills'],
    userSkills: ['.agents/skills'],
    agentFolders: [],
    memory: [],
    learnNames: ['AGENTS.md'],
    learnRuleFolders: [],
    sources: ['https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/skills.md', 'https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/extensions.md'],
    read: READ,
    live: false,
    note: 'How it finds AGENTS.md beyond the project folder was not found; only the project one is shown.',
  },
  {
    id: 'continue',
    name: 'Continue',
    instructions: [{ level: 'project', mode: 'all', paths: ['.continue/rules/*.md'] }],
    projectSkills: [],
    userSkills: [],
    agentFolders: [],
    memory: [],
    learnNames: [],
    learnRuleFolders: [],
    sources: ['https://docs.continue.dev/customize/deep-dives/rules'],
    read: READ,
    live: false,
    note: 'Its pages name no skills folder.',
  },
  {
    id: 'muse-code',
    name: 'Muse Code',
    instructions: [{ level: 'project', mode: 'first', paths: ['AGENTS.md', 'CLAUDE.md', '.agents/AGENTS.md', '.claude/CLAUDE.md'] }],
    projectSkills: ['.agents/skills', '.codex/skills', '.claude/skills'],
    userSkills: ['.agents/skills', '.claude/skills', '.codex/skills'],
    agentFolders: [],
    memory: [{ level: 'project', path: '.agents/memory' }],
    learnNames: ['AGENTS.md', 'CLAUDE.md'],
    learnRuleFolders: [],
    sources: ['https://dev.meta.ai/docs/muse-code/configuration', 'https://dev.meta.ai/docs/muse-code/extending'],
    read: READ,
    live: false,
    note: 'It reads a project\'s .agents/memory even before the folder is trusted; instructions and skills wait for trust. Its own user skills folder under XDG_CONFIG_HOME is not listed, and its user instruction files are not shown.',
  },
];

export const AGENT_FOLDER_IDS: readonly string[] = AGENT_FOLDERS.map((a) => a.id);

const WEB = /^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/;

function isDate(d: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
}

/** Every problem with a folder table: a row with no address or date, a repeated id, a path the readers cannot use. */
export function folderTableProblems(table: readonly AgentFolders[]): string[] {
  const out: string[] = [];
  const dated = (id: string, what: string, sources: readonly string[], read: string): void => {
    if (sources.length === 0) out.push(`${id}: no address of the page the ${what === 'hooks' ? 'hooks were' : `${what} places were`} read from`);
    for (const s of sources) if (!WEB.test(s)) out.push(`${id}: ${what} source ${JSON.stringify(s)} is not a web address`);
    if (!isDate(read)) out.push(`${id}: no date the ${what} pages were read (YYYY-MM-DD)`);
  };
  const seen = new Set<string>();
  const relative = (id: string, what: string, p: string): void => {
    const parts = p.split('/');
    if (p === '' || p.startsWith('/') || p.includes('\\') || parts.some((x) => x === '' || x === '.' || x === '..')) out.push(`${id}: ${what} ${JSON.stringify(p)} is not a relative path`);
  };
  for (const a of table) {
    if (seen.has(a.id)) out.push(`${a.id}: two rows have this id`);
    seen.add(a.id);
    if (a.sources.length === 0) out.push(`${a.id}: no address of the page the row was read from`);
    for (const s of a.sources) if (!WEB.test(s)) out.push(`${a.id}: source ${JSON.stringify(s)} is not a web address`);
    if (!isDate(a.read)) out.push(`${a.id}: no date the pages were read (YYYY-MM-DD)`);
    for (const g of a.instructions) for (const p of [...g.paths, ...(g.unless ?? [])]) relative(a.id, 'instruction path', p);
    const own = a.ownFolder;
    const under = (p: string): boolean => own !== undefined && (p === own || p.startsWith(`${own}/`));
    for (const f of [...a.projectSkills, ...a.userSkills, ...a.agentFolders]) {
      relative(a.id, 'folder', f);
      if (f.includes('*') && !under(f)) out.push(`${a.id}: folder ${JSON.stringify(f)} has a * outside the agent's own folder`);
    }
    for (const s of a.systemSkills ?? []) if (!s.startsWith('/')) out.push(`${a.id}: system folder ${JSON.stringify(s)} is not a full path`);
    for (const m of a.memory) {
      relative(a.id, 'memory path', m.path);
      if (m.file === true && !under(m.path)) out.push(`${a.id}: memory file ${JSON.stringify(m.path)} is outside the agent's own folder`);
      if (m.path.includes('*') && m.below !== true && !under(m.path)) out.push(`${a.id}: memory path ${JSON.stringify(m.path)} has a * and is not matched below`);
      if (m.projectKey !== undefined) {
        dated(a.id, 'memory key', m.projectKey.sources, m.projectKey.read);
        if (m.path.split('/').filter((x) => x === '*').length !== 1) out.push(`${a.id}: memory path ${JSON.stringify(m.path)} has a key rule but not exactly one * part`);
      }
    }
    for (const r of a.learnRuleFolders) relative(a.id, 'rule folder', r);
    const settings = (what: string, path: string): void => {
      relative(a.id, what, path);
      const parts = path.split('/');
      if (parts.slice(0, -1).some((x) => x.includes('*')) || (path.includes('*') && !/^\*\.[a-z]+$/.test(parts[parts.length - 1] ?? ''))) out.push(`${a.id}: ${what} ${JSON.stringify(path)} may have a * only as the last part, as *.ext`);
    };
    if (a.hooks !== undefined) {
      dated(a.id, 'hooks', a.hooks.sources, a.hooks.read);
      for (const f of a.hooks.files) {
        settings('hook file', f.path);
        if (f.unless !== undefined) relative(a.id, 'hook file', f.unless);
      }
      for (const f of a.hooks.notCounted ?? []) relative(a.id, 'hook file', f.path);
      const fail = a.hooks.onFailure;
      if (fail !== null) {
        if (fail.says.trim() === '') out.push(`${a.id}: hook failure: nothing said`);
        if (!WEB.test(fail.source)) out.push(`${a.id}: hook failure: source ${JSON.stringify(fail.source)} is not a web address`);
        if (!isDate(fail.read)) out.push(`${a.id}: hook failure: no date the page was read (YYYY-MM-DD)`);
      }
    }
    if (a.everyProject !== undefined) {
      dated(a.id, 'every-project files', a.everyProject.sources, a.everyProject.read);
      for (const f of a.everyProject.files) relative(a.id, 'every-project file', f);
    }
    if (a.mcp !== undefined) {
      dated(a.id, 'MCP', a.mcp.sources, a.mcp.read);
      for (const f of a.mcp.files) settings('MCP file', f.path);
    }
    if (a.mcpAdds !== undefined) {
      if (!/^[a-z][a-z0-9-]*$/.test(a.mcpAdds.program)) out.push(`${a.id}: MCP add program ${JSON.stringify(a.mcpAdds.program)} is not a plain program name`);
      if (a.mcpAdds.commands.length === 0) out.push(`${a.id}: MCP add: no command`);
      for (const c of a.mcpAdds.commands) {
        dated(a.id, `MCP add command ${c.words.join(' ')}`, [c.source], c.read);
        if (c.words.length === 0 || c.words.some((w) => !/^[a-z][a-z0-9-]*(\|[a-z][a-z0-9-]*)*$/.test(w))) out.push(`${a.id}: MCP add command ${JSON.stringify(c.words)} has a word that is not a plain subcommand`);
        for (const f of [...c.valueFlags, ...(c.sourceFlags ?? [])]) if (!/^--?[a-zA-Z][a-zA-Z0-9-]*$/.test(f)) out.push(`${a.id}: MCP add option ${JSON.stringify(f)} is not an option`);
      }
      for (const f of a.mcpAdds.promptFlags ?? []) if (!/^--?[a-zA-Z][a-zA-Z0-9-]*$/.test(f)) out.push(`${a.id}: MCP add prompt option ${JSON.stringify(f)} is not an option`);
      for (const f of a.mcpAdds.files ?? []) {
        dated(a.id, `MCP add file ${f.path}`, [f.source], f.read);
        settings('MCP add file', f.path);
      }
    }
    if (a.accountSkills !== undefined) {
      dated(a.id, 'account skills', a.accountSkills.sources, a.accountSkills.read);
      relative(a.id, 'account skills config folder', a.accountSkills.configDir.home);
      for (const f of a.accountSkills.files) relative(a.id, 'account skills setting', f.path);
      if (!a.accountSkills.files.some((f) => f.honoured)) out.push(`${a.id}: account skills: no settings file it is honoured in`);
      for (const u of a.accountSkills.usedWhen) relative(a.id, 'account skills sign', u);
      if (a.accountSkills.downloaded !== undefined) {
        relative(a.id, 'account skills downloaded folder', a.accountSkills.downloaded.folder);
        relative(a.id, 'account skills trash folder', a.accountSkills.downloaded.trash);
      }
    }
    for (const n of a.learnNames) if (n === '' || n.includes('/')) out.push(`${a.id}: instruction name ${JSON.stringify(n)} is not a file name`);
    if (own !== undefined && (own.includes('/') || !own.startsWith('.'))) out.push(`${a.id}: own folder ${JSON.stringify(own)} is not one dot folder`);
  }
  return out;
}
