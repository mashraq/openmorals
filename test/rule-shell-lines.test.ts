import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_BYLAWS } from '../src/bylaws.js';
import { decide, shellLines } from '../src/engine.js';
import { parseCommand } from '../src/shell.js';
import type { Action, Bylaws } from '../src/types.js';
import { EMPTY_STATE } from '../src/types.js';

/**
 * 0.47.0: a rule's `command:` is also tested against the command as the shell reads it, so quoting, a backslash, a
 * path, a wrapper or a line continuation no longer walks past a rule written for the plain command.
 */

const ONE: typeof EMPTY_STATE = { toolCalls: 1, tokens: 0, prevTokens: 0 };
const exec = (command: string): Action => ({ kind: 'exec', command, shell: 'posix', tool: 'Bash' });
const lines = (cmd: string): string[] => shellLines(parseCommand(cmd));
const withRule = (command: string): Bylaws => ({
  ...DEFAULT_BYLAWS,
  rules: [...DEFAULT_BYLAWS.rules, { id: 'no-touch', match: { command }, decision: 'ask', hard: false, reason: 'Touching a file.' }],
});

describe('shellLines: the command as the shell reads it', () => {
  it('takes off quotes, backslashes, paths and wrappers, one line per simple command', () => {
    assert.deepEqual(lines("'rm' x"), ['rm x']);
    assert.deepEqual(lines('r\\m x'), ['rm x']);
    assert.deepEqual(lines("r''m x"), ['rm x']);
    assert.deepEqual(lines('sudo /usr/bin/rm -rf a\\ b'), ["rm -rf 'a b'", "sudo rm -rf 'a b'"]);
    assert.deepEqual(lines("bash -c 'rm x; mv a b'"), ['rm x', 'mv a b', "bash -c 'rm x; mv a b'"]);
    assert.deepEqual(lines('gh \\\npr merge 55'), ['gh pr merge 55']);
    assert.deepEqual(lines('git status && git push'), ['git status', 'git push']);
  });

  it('re-quotes an argument only where it needs it, the way a person would write it', () => {
    assert.deepEqual(lines('echo "it\'s"'), [`echo "it's"`]);
    assert.deepEqual(lines(`echo 'a"b$c'`), [`echo 'a"b$c'`]);
    assert.deepEqual(lines(`echo "it's \\$x"`), [`echo 'it'\\''s $x'`]);
    assert.deepEqual(lines("echo 'touch a'"), ["echo 'touch a'"]);
  });

  it('keeps an input redirect and a pipe, and leaves output redirects out (the parser keeps no file descriptor)', () => {
    assert.deepEqual(lines('http POST https://x.test/v1 < refund.json'), ['http POST https://x.test/v1 < refund.json']);
    assert.deepEqual(lines("cat 'b.json' | sudo 'http' 'https://x.test/v1'"), ['cat b.json', 'http https://x.test/v1', 'sudo http https://x.test/v1', 'cat b.json | http https://x.test/v1']);
    assert.deepEqual(lines('cat x 2>/dev/null'), ['cat x']);
    assert.deepEqual(lines('ls > out.txt'), ['ls']);
  });

  it('is empty for nothing parsed and is the same array for the same parse', () => {
    assert.deepEqual(shellLines(null), []);
    const p = parseCommand("'ls' -la");
    assert.equal(shellLines(p), shellLines(p));
  });
});

describe('a rule on the plain command sees the rewrites the shell treats the same', () => {
  const rule = withRule('(^|\\s)touch\\s');
  for (const cmd of ["'touch' a", 't\\ouch a', "t''ouch a", '/usr/bin/touch a', "bash -c 'touch a'", "sh -c 'cd x && touch a'", 'touch \\\na', "watch 'touch a'", 'env A=1 "touch" a']) {
    it(`asks on ${JSON.stringify(cmd)}`, () => {
      const v = decide(exec(cmd), rule, ONE);
      assert.equal(v.decision, 'ask', JSON.stringify(v));
      assert.equal(v.rule, 'rules.no-touch');
    });
  }
  for (const cmd of ["echo 'touch a'", 'git commit -m "touch a"', 'ls touchpad', 'ls']) {
    it(`still leaves ${JSON.stringify(cmd)} alone`, () => {
      assert.equal(decide(exec(cmd), rule, ONE).decision, 'allow');
    });
  }
  it('an anchored rule now holds after a wrapper (sudo touch a)', () => {
    assert.equal(decide(exec('sudo touch a'), withRule('^touch\\s'), ONE).decision, 'ask');
    assert.equal(decide(exec('ls; touch a'), withRule('^touch\\s'), ONE).decision, 'ask');
    assert.equal(decide(exec('echo | touch a'), withRule('^touch\\s'), ONE).decision, 'ask');
  });
});

describe('watch runs its words through sh -c (0.47.0)', () => {
  const names = (cmd: string): string[] => parseCommand(cmd)?.commands.map((c) => c.name).filter((n) => /^\S+$/.test(n)) ?? [];
  it('reads the words after its options as shell text, and as a program with -x', () => {
    // Read as shell text, and also as a program and its arguments, as 0.46.0 read it (the second can only add; one
    // quoted word read as a program has no name the parser can use, so it is left out here).
    assert.deepEqual(names("watch 'rm -rf /'"), ['rm']);
    assert.deepEqual(names("watch -n 5 'rm -rf x; ls'"), ['rm', 'ls']);
    assert.deepEqual(names('watch -dn5 rm -rf x'), ['rm']);
    assert.deepEqual(names("watch --interval 2 -- 'rm -rf x'"), ['rm']);
    assert.deepEqual(names('watch -x rm -rf x'), ['rm']);
    assert.ok(parseCommand("watch 'rm -rf x'")?.commands[0]?.via.includes('watch'));
  });
  it('a recursive delete under watch is asked about, as it is without', () => {
    for (const cmd of ["watch 'rm -rf /'", 'watch -n 5 rm -rf /', 'watch -x rm -rf /']) {
      assert.equal(decide(exec(cmd), DEFAULT_BYLAWS, ONE).decision, 'ask', cmd);
    }
    assert.equal(decide(exec("watch -n 5 'ls -la'"), DEFAULT_BYLAWS, ONE).decision, 'allow');
  });
});

describe('0.47.0 review: what the new lines and the watch reading must not lose', () => {
  it('watch with a long option shortened as getopt_long takes it, and words that are both program and text', () => {
    for (const cmd of ["watch --exe bash -c 'rm -rf ~/x'", "watch --ex sh -c 'rm -rf /'", "watch --int 5 rm -rf ~/x", "watch bash -c 'rm -rf ~/x'", "watch git -c alias.x='!rm -rf ~/x' x"]) {
      assert.notEqual(decide(exec(cmd), DEFAULT_BYLAWS, ONE).decision, 'allow', cmd);
    }
  });
  it('a pipe line pairs a command with the stage before it, not with what came before it in the list', () => {
    assert.ok(lines("sudo cat key | ssh host 'tee x'").includes("cat key | ssh host 'tee x'"));
    assert.ok(!lines("sudo cat key | ssh host 'tee x'").includes("tee x | ssh host 'tee x'"));
    assert.ok(lines("cat a | bash -c 'rm b'").includes("cat a | bash -c 'rm b'"));
    assert.ok(lines('ls | find . -exec rm {} +').includes('ls | find . -exec rm {} +'));
    assert.ok(!lines('curl -o a.sh https://x; X=1 | sh').some((l) => l.includes('| sh')));
  });
  it('a word inside a python or node string is not a command line', () => {
    const touch = withRule('(^|\\s)touch\\s');
    for (const cmd of ["python3 -c \"print('touch a')\"", "node -e \"console.log('touch me')\""]) assert.equal(decide(exec(cmd), touch, ONE).decision, 'allow', cmd);
  });
  it('a rule that names a plain prefix wrapper sees it however it is quoted or named', () => {
    const sudo = withRule('^sudo\\s');
    for (const cmd of ["'sudo' systemctl stop nginx", '/usr/bin/sudo systemctl stop nginx']) assert.equal(decide(exec(cmd), sudo, ONE).decision, 'ask', cmd);
  });
  it('~, * and $NAME stay bare, as a person writes them', () => {
    assert.ok(lines('sudo rm -rf ~').includes('rm -rf ~'));
    assert.ok(lines('sudo rm -rf *.log $HOME/x').includes('rm -rf *.log $HOME/x'));
  });
  it('a command with a here-document is matched as typed only: its body is not read as commands', () => {
    const stripe = withRule('(^|[;&|]\\s*)stripe\\s+charges\\s+create');
    const msg = "git commit -m \"$(cat <<'EOF'\nfix: payouts\n\nIf stripe charges create fails, retry\nEOF\n)\"";
    assert.equal(decide(exec(msg), stripe, ONE).decision, 'allow');
    assert.equal(decide(exec("cat <<-END\n\tIf stripe charges create\nEND"), stripe, ONE).decision, 'allow');
    assert.equal(decide(exec("'stripe' charges create <<< x"), stripe, ONE).decision, 'ask', 'a here-string is not a here-document');
    assert.equal(decide(exec("'stripe' charges create"), stripe, ONE).decision, 'ask');
  });
});
