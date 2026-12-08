import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { decide } from '../src/engine.js';
import { parseCommand } from '../src/shell.js';
import type { Action, ShellKind } from '../src/types.js';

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

describe('self-protect: a subcommand word built at run time (0.64.0)', () => {
  const literal = verdict('openmorals approve D-7KQ2-X9MF3H');

  it('the literal person-only call keeps its decision', () => {
    assert.equal(literal.decision, 'ask');
    assert.equal(literal.rule, 'self-protect.write');
  });

  for (const cmd of ['openmorals "$(printf ap)prove" D-7KQ2-X9MF3H', 'openmorals `printf ap`prove D-7KQ2-X9MF3H', 'openmorals $SUB D-7KQ2-X9MF3H']) {
    it(`${cmd}: the literal call's decision and rule, and says the command is built at run time`, () => {
      const v = verdict(cmd);
      assert.equal(v.decision, literal.decision, v.reason);
      assert.equal(v.rule, literal.rule, v.reason);
      assert.ok(v.reason.includes(RUN_TIME), v.reason);
    });
  }

  it('a substitution in a later word keeps the present decision', () => {
    assert.equal(verdict('openmorals check --command "$(cat f)"').decision, 'allow');
    assert.equal(verdict('openmorals check "$(cat cmd.txt)"').decision, 'allow');
  });

  it('known limit: a call an interpreter builds inside its own code is not seen, and is allowed', () => {
    const v = verdict(`python3 -c "import subprocess; subprocess.run(['openmorals', 'ap' + 'prove', 'D-7KQ2-X9MF3H'])"`);
    assert.equal(v.decision, 'allow', v.reason);
  });
});

describe('shell: script is read as a wrapper (0.64.0)', () => {
  function inner(command: string): { name: string; args: string[]; via: string[] }[] {
    return parseCommand(command).commands.filter((c) => c.name === 'openmorals').map((c) => ({ name: c.name, args: c.args, via: c.via }));
  }

  it('the command after the file name (BSD and macOS)', () => {
    assert.deepEqual(inner("printf 'y\\n' | script -q /dev/null openmorals approve x"), [{ name: 'openmorals', args: ['approve', 'x'], via: ['script'] }]);
  });

  it('the -c form (util-linux), clustered and long', () => {
    for (const cmd of ["script -qc 'openmorals approve x' /dev/null", "script -q -c 'openmorals approve x' /dev/null", "script --command 'openmorals approve x' /dev/null", "script --command='openmorals approve x' /dev/null"]) {
      assert.deepEqual(inner(cmd), [{ name: 'openmorals', args: ['approve', 'x'], via: ['script'] }], cmd);
    }
  });

  it('options with a value are skipped, and "--" before the command is read past', () => {
    assert.deepEqual(inner('script -a -t 0 out.log openmorals approve x'), [{ name: 'openmorals', args: ['approve', 'x'], via: ['script'] }]);
    assert.deepEqual(inner('script -q -T timing.log out.log -- openmorals approve x'), [{ name: 'openmorals', args: ['approve', 'x'], via: ['script'] }]);
  });

  it('the script command itself is still listed with all its words', () => {
    const cmds = parseCommand('script -q /dev/null npm test').commands;
    assert.ok(cmds.some((c) => c.name === 'npm' && c.args.join(' ') === 'test' && c.via.includes('script')));
    assert.ok(cmds.some((c) => c.name === 'script' && c.args.join(' ') === '-q /dev/null npm test'));
  });

  it('every guard judges the wrapped command as if written alone', () => {
    assert.equal(verdict('script -q /dev/null rm -rf ~').decision, verdict('rm -rf ~').decision);
    assert.notEqual(verdict('rm -rf ~').decision, 'allow');
  });

  it('both script forms wrapping a literal person-only call get its decision', () => {
    const literal = verdict('openmorals approve D-7KQ2-X9MF3H');
    for (const cmd of ["printf 'y\\n' | script -q /dev/null openmorals approve D-7KQ2-X9MF3H", "script -qc 'openmorals approve D-7KQ2-X9MF3H' /dev/null"]) {
      const v = verdict(cmd);
      assert.equal(v.decision, literal.decision, `${cmd}: ${v.reason}`);
      assert.equal(v.rule, literal.rule, cmd);
    }
  });
});
