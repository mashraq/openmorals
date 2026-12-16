import { closeSync, lstatSync, openSync, readdirSync, readlinkSync, readSync, statSync, type Dirent, type Stats } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runDoctorChecks } from './doctor/index.js';
import { AGENT_FOLDER_IDS } from './hosts/folders.js';
import { buildMachineReport, formatMachineText, type LoadsMachineReport } from './loads-machine.js';
import { buildLoadsReport, formatLoadsText, LOADS_ESTIMATE, LOADS_LIMITS, visibleJson, visibleText, type LoadsDisk, type LoadsEntryKind, type LoadsInput, type LoadsReport } from './loads.js';

/**
 * The shell of `openmorals loads` (Preview, 0.66.0): the real disk, the arguments and the exit code. It writes nothing.
 * 0.69.0: `--help` (`-h`) answers before anything is read; `--project` and `--home` name the folders to report on.
 */

export const LOADS_EXIT = Object.freeze({ report: 0, couldNotRead: 2, usage: 64 });

export const LOADS_USAGE = `  openmorals loads [--agent <id>]... [--json] [--project <dir>] [--home <dir>]
      (Preview) What each coding agent would load in this project and for you, from
      each agent's documentation (no agent is run): the instruction files it reads
      here (project or user level, size), each skill it would load (name, folder),
      and its memory files by name and size only, never opened. Each instruction
      file and skill gets an estimate in tokens (one token for every ${LOADS_ESTIMATE.bytesPerToken} bytes, a rule
      of thumb; no model is asked), with a total per agent. Where the table says
      where an agent reads them: its hooks as events and counts, whether the
      OpenMorals hook is among them and what its documentation says a failed hook
      does; and its MCP servers by name. A hook's command and a server's command,
      arguments, environment and address are never shown. Then what loads in every
      project (with your claude.ai skills, which Claude Code may copy into every
      terminal session unless "syncClaudeAiSkills": false is in its user settings
      or .claude/settings.local.json; read, never written), a skill read twice
      (one name in two folders one agent reads), and files that are there and not
      read. Each agent says whether a live run has checked it. Only the project
      folder itself is read, not its parents (a .git entry is looked for above it,
      without running git, to find which of Claude Code's per-project memory
      folders is this project's; only that one is listed). CLAUDE_CONFIG_DIR, when
      a full path, moves Claude Code's folder. A link is shown, never followed. At most ${LOADS_LIMITS.entriesPerFolder} entries per folder and ${LOADS_LIMITS.memoryFiles} memory
      files per folder are listed, and a folder with more is named. Writes nothing.
      --project <dir> and --home <dir> report on that folder instead of the current
      one and your home folder; with --home, CLAUDE_CONFIG_DIR and
      CLAUDE_CODE_PROJECT_DIR_NAME are not read. --help (-h) prints this and reads nothing.
      Exit 0 report printed, 2 a folder or settings file could not be read (the
      report says which), 64 usage error.
  openmorals loads --machine [--agent <id>]... [--json] [--home <dir>]
      (Preview) For every agent in the table: whether a folder or file of its own
      is in your home folder ("found": it is there, not that the agent is
      installed or used), whether its user settings run the OpenMorals hook (a
      hook whose command starts with openmorals hook <host>), and whether that
      hook fails closed, from openmorals doctor's checks of the same files where
      doctor has one for that agent ("not checked" otherwise). Ends with one line
      naming the agents found that run unguarded. Reads no project and no memory,
      never lists a project's name or key, reads no environment, runs nothing,
      writes nothing; a link is shown, never followed. --project is a usage error
      here. Exit 0 report printed, whatever it finds; 2 a settings file or a place
      could not be read (the report says which); 64 usage error.`;

function kindOf(e: Dirent | Stats): LoadsEntryKind {
  if (e.isSymbolicLink()) return 'link';
  if (e.isDirectory()) return 'folder';
  if (e.isFile()) return 'file';
  return 'other';
}

function failure(e: unknown): { ok: false; missing: boolean; error: string } {
  const code = (e as NodeJS.ErrnoException).code;
  return { ok: false, missing: code === 'ENOENT' || code === 'ENOTDIR', error: e instanceof Error ? e.message : String(e) };
}

/** The real disk: lstat and readdir, never following a link in the last part of a path. */
export function nodeLoadsDisk(): LoadsDisk {
  return {
    list(abs) {
      try {
        return { ok: true, entries: readdirSync(abs, { withFileTypes: true }).map((e) => ({ name: e.name, kind: kindOf(e) })) };
      } catch (e) {
        return failure(e);
      }
    },
    stat(abs) {
      try {
        const st = lstatSync(abs);
        return { ok: true, kind: kindOf(st), bytes: st.size };
      } catch (e) {
        return failure(e);
      }
    },
    link(abs) {
      try {
        return readlinkSync(abs);
      } catch {
        return null;
      }
    },
    head(abs, max) {
      let fd: number | null = null;
      try {
        const st = lstatSync(abs);
        if (!st.isFile()) return null;
        fd = openSync(abs, 'r');
        const buf = Buffer.alloc(Math.min(max, st.size));
        const n = readSync(fd, buf, 0, buf.length, 0);
        return buf.subarray(0, n).toString('utf8');
      } catch {
        return null;
      } finally {
        if (fd !== null) closeSync(fd);
      }
    },
  };
}

/**
 * `openmorals loads --machine` for this home folder, from the real disk (Preview): doctor's checks of the home folder
 * (never its self-test, so no program is started) give whether each hook fails closed. No environment is read. With
 * `managedSettings: false` (the CLI's `--home`) this machine's managed settings are not read either.
 */
export function loadsMachineReport(input: { home: string; agents?: readonly string[]; managedSettings?: boolean }): LoadsMachineReport {
  let doctor = null;
  try {
    doctor = runDoctorChecks(input.home, { home: input.home, env: {}, self: null, ...(input.managedSettings === false ? { system: { claudeManagedDir: null, codexRequirements: null } } : {}) });
  } catch {
    // doctor could not run here; every "fails closed" then says "not checked"
  }
  return buildMachineReport({ home: input.home, agents: input.agents ?? [], doctor }, nodeLoadsDisk());
}

/** The report for this project and home, read from the real disk (Preview). */
export function loadsReport(input: LoadsInput): LoadsReport {
  return buildLoadsReport(input, nodeLoadsDisk());
}

export function loadsCommand(argv: readonly string[], ctx: { cwd: string; home: string; env?: Readonly<Record<string, string | undefined>> }): { stdout: string; stderr: string; exitCode: number } {
  if (argv.includes('--help') || argv.includes('-h')) return { stdout: `Usage:\n${LOADS_USAGE}\n`, stderr: '', exitCode: LOADS_EXIT.report };
  const usage = (msg: string) => ({ stdout: '', stderr: `openmorals loads: ${msg}; nothing was done\n\nUsage:\n${LOADS_USAGE}\n`, exitCode: LOADS_EXIT.usage });
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options: { agent: { type: 'string', multiple: true }, json: { type: 'boolean' }, project: { type: 'string' }, home: { type: 'string' }, machine: { type: 'boolean' } }, allowPositionals: false, strict: true });
  } catch (e) {
    return usage(e instanceof Error ? e.message : String(e));
  }
  const agents = parsed.values.agent ?? [];
  for (const id of agents) if (!AGENT_FOLDER_IDS.includes(id)) return usage(`unknown --agent ${JSON.stringify(id)} (one of ${AGENT_FOLDER_IDS.join(', ')})`);
  const machine = parsed.values.machine === true;
  if (machine && parsed.values.project !== undefined) return usage('--machine reports on your home folder and reads no project; leave out --project');
  const project = resolve(ctx.cwd, parsed.values.project ?? '.');
  const home = resolve(ctx.cwd, parsed.values.home ?? ctx.home);
  for (const [what, dir] of (machine ? [['home', home]] : [['project', project], ['home', home]]) as readonly (readonly ['project' | 'home', string])[]) {
    let ok = false;
    let why = 'not a folder';
    try {
      ok = statSync(dir).isDirectory();
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
    }
    if (!ok) return { stdout: '', stderr: `openmorals loads: could not read the ${what} folder ${visibleText(dir)}: ${visibleText(why)}\n`, exitCode: LOADS_EXIT.couldNotRead };
  }
  if (machine) {
    const m = loadsMachineReport({ home, agents, managedSettings: parsed.values.home === undefined });
    const out = parsed.values.json === true ? `${visibleJson(JSON.stringify(m, null, 2))}\n` : formatMachineText(m);
    if (m.unreadable.length > 0) return { stdout: out, stderr: `openmorals loads: ${m.unreadable.length} path${m.unreadable.length === 1 ? '' : 's'} could not be read; the report says which\n`, exitCode: LOADS_EXIT.couldNotRead };
    return { stdout: out, stderr: '', exitCode: LOADS_EXIT.report };
  }
  // CLAUDE_CONFIG_DIR (and CLAUDE_CODE_PROJECT_DIR_NAME beside it) describe this machine's home; --home names another,
  // so the environment is then not read, for the memory key and the claude.ai skills line alike.
  const report = loadsReport({ project, home, agents, env: parsed.values.home === undefined ? (ctx.env ?? {}) : {} });
  const stdout = parsed.values.json === true ? `${visibleJson(JSON.stringify(report, null, 2))}\n` : formatLoadsText(report);
  if (report.unreadable.length > 0) return { stdout, stderr: `openmorals loads: ${report.unreadable.length} path${report.unreadable.length === 1 ? '' : 's'} could not be read; the report says which\n`, exitCode: LOADS_EXIT.couldNotRead };
  return { stdout, stderr: '', exitCode: LOADS_EXIT.report };
}
