import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { decide } from '../src/engine.js';
import { OPENMORALS_COMMANDS } from '../src/guards/self-protect.js';
import { parseCommand, parseSettled } from '../src/shell.js';
import type { Action, ShellKind } from '../src/types.js';
import { REPO_ROOT, tempDir } from './helpers.js';

const STATE = { toolCalls: 1, tokens: 0, prevTokens: 0 };
const WHERE = { cwd: '/work/app', home: '/home/u', realpath: (p: string) => p };
const RUN_TIME = 'the openmorals command is built at run time, so the guard cannot tell whether it is a person-only one';

function exec(command: string, shell: ShellKind = 'posix'): Action {
  return { kind: 'exec', command, shell, tool: shell === 'posix' ? 'Bash' : 'PowerShell' };
}

function verdict(command: string, shell: ShellKind = 'posix'): { decision: string; rule: string; reason: string } {
  const v = decide(exec(command, shell), DEFAULT_BYLAWS, STATE, undefined, WHERE);
  return { decision: v.decision, rule: v.rule, reason: v.reason };
}

function openmoralsWords(commands: readonly { name: string; args: string[]; via: string[] }[]): { args: string[]; via: string[] }[] {
  return commands.filter((c) => c.name === 'openmorals').map((c) => ({ args: c.args, via: c.via }));
}

describe('self-protect: a variable is read as its value only where the shell uses that value (0.67.0)', () => {
  const unsettled = [
    'X=approve; X=list true; openmorals $X D-7KQ2',
    'X=approve; (X=list); openmorals $X D-7KQ2',
    'X=approve; false && X=list; openmorals $X D-7KQ2',
    'X=approve; if false; then X=list; fi; openmorals $X D-7KQ2',
    'X=list; read X <<< approve; openmorals $X D-7KQ2',
    'X=list; printf -v X approve; openmorals $X D-7KQ2',
    'X=approve; X=list; openmorals $X D-7KQ2',
    'X="list approve"; openmorals $X D-7KQ2',
    'bash -c "X=list"; openmorals $X D-7KQ2',
  ];

  for (const cmd of unsettled) {
    it(`${cmd}: the word stays as written, and the call is asked about`, () => {
      assert.deepEqual(openmoralsWords(parseSettled(cmd).commands)[0]?.args[0], '$X');
      const v = verdict(cmd);
      assert.equal(v.decision, 'ask', v.reason);
      assert.equal(v.rule, 'self-protect.write');
      assert.ok(v.reason.includes(RUN_TIME), v.reason);
    });
  }

  for (const cmd of ['X=list; export X=approve; openmorals $X D-7KQ2', 'X=list; declare X=approve; openmorals $X D-7KQ2']) {
    it(`${cmd}: the settled reading keeps the word as written; the line's own reading follows export and declare, and the call is asked about`, () => {
      assert.deepEqual(openmoralsWords(parseSettled(cmd).commands)[0]?.args[0], '$X');
      assert.deepEqual(openmoralsWords(parseCommand(cmd).commands)[0]?.args[0], 'approve');
      const v = verdict(cmd);
      assert.equal(v.decision, 'ask', v.reason);
      assert.equal(v.rule, 'self-protect.write');
    });
  }

  it('one plain assignment earlier in the same sequence is read as its value, and the call is judged by it', () => {
    assert.deepEqual(openmoralsWords(parseSettled('SUB=pending; openmorals $SUB').commands), [{ args: ['pending'], via: [] }]);
    assert.deepEqual(openmoralsWords(parseSettled('SUB=pending; cd app && openmorals $SUB --json').commands), [{ args: ['pending', '--json'], via: [] }]);
    assert.equal(verdict('SUB=pending; openmorals $SUB').decision, 'allow');
    assert.equal(verdict('SUB=approve; openmorals $SUB D-7KQ2').decision, 'ask');
  });

  it('a settled assignment belongs to its own shell text: a substitution or another shell starts with none', () => {
    assert.deepEqual(openmoralsWords(parseSettled('bash -c "SUB=pending; openmorals $SUB"').commands)[0]?.args, ['pending']);
    assert.deepEqual(openmoralsWords(parseSettled('echo "$(SUB=pending)"; openmorals $SUB').commands)[0]?.args, ['$SUB']);
  });

  it('parseCommand keeps its own reading for the other guards, and follows export as the shell does', () => {
    assert.deepEqual(openmoralsWords(parseCommand('X=list; openmorals $X').commands), [{ args: ['list'], via: [] }]);
    assert.deepEqual(openmoralsWords(parseCommand('X=list; export X=approve; openmorals $X').commands), [{ args: ['approve'], via: [] }]);
  });

  it('PowerShell variables are never read as settled', () => {
    assert.deepEqual(openmoralsWords(parseSettled("$sub = 'pending'; openmorals $sub", 'powershell').commands)[0]?.args, ['$sub']);
  });

  it('a word before the subcommand built at run time is asked about, since it can move where the subcommand is', () => {
    const v = verdict('openmorals --shell $(echo x approve) list');
    assert.equal(v.decision, 'ask', v.reason);
    assert.ok(v.reason.includes(RUN_TIME), v.reason);
  });
});

describe('self-protect: file-name patterns and braces are built at run time (0.67.0)', () => {
  for (const cmd of ['openmorals appro?e D-7KQ2', 'openmorals [a]pprove D-7KQ2', 'openmorals ap*ve D-7KQ2', 'openmorals appr{o,}ve D-7KQ2', 'openmorals order appro?e w.yaml']) {
    it(`${cmd} asks`, () => {
      const v = verdict(cmd);
      assert.equal(v.decision, 'ask', v.reason);
      assert.ok(v.reason.includes(RUN_TIME), v.reason);
    });
  }

  it('a pattern in a later word changes nothing', () => {
    assert.equal(verdict('openmorals scan skills/*').decision, 'allow');
  });
});

describe('self-protect: the one list of person-only commands matches the CLI (0.67.0)', () => {
  const home = tempDir('person-only-list');
  after(() => rmSync(home, { recursive: true, force: true }));
  const help = spawnSync(process.execPath, [join(REPO_ROOT, 'dist', 'src', 'cli.js'), 'help'], { encoding: 'utf8', cwd: home, env: { ...process.env, HOME: home, OPENMORALS_HOME: join(home, 'cfg') } });
  const usage = [...help.stdout.matchAll(/^ {2}openmorals ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?(?=\s|$)/gm)].map((m) => ({ command: m[1] ?? '', form: m[2] }));

  it('the CLI lists its commands', () => {
    assert.equal(help.status, 0, help.stderr);
    assert.ok(usage.length > 40, String(usage.length));
  });

  it('every command the CLI lists is in the list', () => {
    const missing = [...new Set(usage.map((u) => u.command))].filter((c) => OPENMORALS_COMMANDS[c] === undefined);
    assert.deepEqual(missing, []);
  });

  it('every form the CLI lists is in the list, as the person\'s or as anyone\'s', () => {
    const missing = usage.filter((u) => {
      const use = OPENMORALS_COMMANDS[u.command];
      if (u.form === undefined || use === undefined || use.person === 'all') return false;
      return !use.person.includes(u.form) && !(use.anyone ?? []).includes(u.form);
    });
    assert.deepEqual(missing, []);
  });

  it('every option the list names for run is one run takes', () => {
    const run = OPENMORALS_COMMANDS.run;
    assert.ok(run !== undefined && run.person !== 'all');
    for (const o of run.person) assert.match(help.stdout, new RegExp(`openmorals run [^\\n]*\\[${o} `), o);
  });

  for (const [command, use] of Object.entries(OPENMORALS_COMMANDS)) {
    const forms = use.person === 'all' ? [''] : use.person;
    for (const form of forms) {
      const literal = use.at === 'options' ? `openmorals ${command} ${form} 5 -- claude` : `openmorals ${command} ${form} x`.replace('  ', ' ');
      const built = use.person === 'all' ? `openmorals "$(printf ${command})" x` : use.at === 'options' ? `openmorals ${command} "$(echo ${form})" 5 -- claude` : `openmorals ${command} "$(echo ${form})" x`;
      it(`${literal}: asked about, written out and built at run time`, () => {
        const v = verdict(literal);
        assert.equal(v.decision, 'ask', v.reason);
        assert.equal(v.rule, 'self-protect.write');
        const b = verdict(built);
        assert.equal(b.decision, 'ask', `${built}: ${b.reason}`);
      });
    }
    for (const form of use.anyone ?? []) {
      it(`openmorals ${command} ${form}: anyone's, allowed`, () => {
        assert.equal(verdict(`openmorals ${command} ${form}`).decision, 'allow');
      });
    }
  }
});

describe('shell: programs that run another command are read (0.67.0)', () => {
  const cases: [string, string[], string][] = [
    ["tmux new-session -d -s work 'openmorals approve x'", ['approve', 'x'], 'tmux'],
    ['tmux -L sock split-window -h -t 1 "openmorals approve x"', ['approve', 'x'], 'tmux'],
    ["tmux send-keys -t work 'openmorals approve x' Enter", ['approve', 'x'], 'tmux'],
    ["tmux new -d 'npm test' \\; send-keys -t work 'openmorals approve x' C-m", ['approve', 'x'], 'tmux'],
    ['screen -dmS work openmorals approve x', ['approve', 'x'], 'screen'],
    ["screen -S work -X stuff 'openmorals approve x\\n'", ['approve', 'x'], 'screen'],
    ["expect -c 'spawn -noecho openmorals approve x; interact'", ['approve', 'x'], 'expect'],
    ["socat - EXEC:'openmorals approve x',pty,stderr", ['approve', 'x'], 'socat'],
    ['socat - SYSTEM:"openmorals approve x"', ['approve', 'x'], 'socat'],
    ['bash <(echo openmorals approve x)', ['approve', 'x'], 'bash'],
  ];
  for (const [cmd, args, via] of cases) {
    it(cmd, () => {
      const found = openmoralsWords(parseCommand(cmd).commands).filter((c) => c.via.includes(via));
      assert.deepEqual(found.map((c) => c.args), [args]);
    });
  }

  it('screen that only reattaches runs nothing', () => {
    assert.deepEqual(parseCommand('screen -r work').commands.map((c) => c.name), ['screen']);
  });

  it("PowerShell's Start-Process, by parameter and by position", () => {
    for (const cmd of ["Start-Process openmorals -ArgumentList 'approve','x'", 'Start-Process -FilePath openmorals -ArgumentList "approve x" -Wait', 'start openmorals approve,x']) {
      assert.deepEqual(openmoralsWords(parseCommand(cmd, 'powershell').commands).map((c) => c.args), [['approve', 'x']], cmd);
    }
  });

  it('a PowerShell argument in parentheses is one word, and its inside is still read', () => {
    const cmds = parseCommand("openmorals ('ap'+'prove') x", 'powershell').commands;
    assert.deepEqual(openmoralsWords(cmds).map((c) => c.args), [["('ap'+'prove')", 'x']]);
    assert.deepEqual(parseCommand('if (Test-Path a) { openmorals pending }', 'powershell').commands.map((c) => c.name), ['if', 'test-path', 'openmorals']);
  });

  it("cmd's do, else and if run the command after them", () => {
    assert.deepEqual(openmoralsWords(parseCommand('for %i in (approve) do openmorals %i x', 'cmd').commands).map((c) => c.args), [['%i', 'x']]);
    assert.deepEqual(openmoralsWords(parseCommand('if exist a.txt openmorals approve x', 'cmd').commands).map((c) => c.args), [['approve', 'x']]);
    assert.deepEqual(openmoralsWords(parseCommand('if /i "%A%"=="b" openmorals approve x', 'cmd').commands).map((c) => c.args), [['approve', 'x']]);
  });

  it('xargs keeps its replace string in via', () => {
    assert.deepEqual(openmoralsWords(parseCommand('echo a | xargs -I WORD openmorals WORD x').commands).map((c) => c.via), [['xargs', 'xargs -I WORD']]);
    assert.deepEqual(openmoralsWords(parseCommand('echo a | xargs openmorals').commands).map((c) => c.via), [['xargs']]);
  });
});

describe('self-protect: wrappers and launchers of a person-only call (0.67.0)', () => {
  const literal = verdict('openmorals approve D-7KQ2');
  for (const cmd of ["tmux new-session -d 'openmorals approve D-7KQ2'", 'screen -dm openmorals approve D-7KQ2', "expect -c 'spawn openmorals approve D-7KQ2; interact'", "socat - EXEC:'openmorals approve D-7KQ2',pty", "printf 'approve D-7KQ2' | xargs openmorals", 'echo approve | xargs -I{} openmorals {} D-7KQ2', 'find approve -exec openmorals {} D-7KQ2 \\;', 'setsid openmorals approve D-7KQ2', "su -c 'openmorals approve D-7KQ2'"]) {
    it(`${cmd}: the literal call's decision and rule`, () => {
      const v = verdict(cmd);
      assert.equal(v.decision, literal.decision, v.reason);
      assert.equal(v.rule, literal.rule, v.reason);
    });
  }

  it('the same wrappers running an ordinary command, or reading openmorals as text, are allowed', () => {
    for (const cmd of ["tmux new-session -d 'openmorals pending'", 'screen -dm npm run watch', 'ls skills | xargs openmorals scan', 'find skills -name SKILL.md | xargs -I{} openmorals scan {}', 'echo openmorals approve D-7KQ2', 'expect run-checks.exp']) {
      assert.equal(verdict(cmd).decision, 'allow', cmd);
    }
  });

  it('PowerShell: a parenthesised value and a splat in the subcommand word are asked about (PowerShell itself not run here)', () => {
    for (const cmd of ["openmorals ('ap'+'prove') D-7KQ2", 'openmorals ("approve") D-7KQ2', 'openmorals @a D-7KQ2']) {
      const v = verdict(cmd, 'powershell');
      assert.equal(v.decision, 'ask', `${cmd}: ${v.reason}`);
      assert.ok(v.reason.includes(RUN_TIME), v.reason);
    }
  });

  it("cmd: a for variable in the subcommand word is asked about (cmd itself not run here)", () => {
    for (const cmd of ["for /f %i in ('echo approve') do openmorals %i D-7KQ2", 'for %%i in (approve) do openmorals %%i D-7KQ2']) {
      const v = verdict(cmd, 'cmd');
      assert.equal(v.decision, 'ask', `${cmd}: ${v.reason}`);
      assert.ok(v.reason.includes(RUN_TIME), v.reason);
    }
  });

  it('known limit: a call an interpreter builds inside its own code is still not seen, and is allowed', () => {
    const v = verdict(`python3 -c "import subprocess; subprocess.run(['openmorals', 'ap' + 'prove', 'D-7KQ2'])"`);
    assert.equal(v.decision, 'allow', v.reason);
  });
});
