import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { makeWhere } from '../src/guard.js';
import { pathFrom } from '../src/guards/document.js';
import { placeOf, unknownFolderName } from '../src/guards/folders.js';
import { SCRIPT_MAX_BYTES, scriptRun, scriptWrites } from '../src/guards/script.js';
import { parseCommand, type SimpleCommand } from '../src/shell.js';
import { tempDir } from './helpers.js';

const where = makeWhere({ cwd: '/work/app', home: '/home/u', configDir: '/home/u/.config/openmorals', exists: () => true, realpath: (p: string) => p });
const cmd = (line: string, name: string, shell: 'posix' | 'powershell' | 'cmd' = 'posix'): SimpleCommand => {
  const all = parseCommand(line, shell).commands.filter((c) => c.name === name);
  const c = all[all.length - 1];
  assert.ok(c !== undefined, `${name} in ${line}`);
  return c;
};
const dirs = (line: string, name: string, shell: 'posix' | 'powershell' | 'cmd' = 'posix'): readonly string[] => placeOf(cmd(line, name, shell), where, pathFrom(where)).dirs;
const unknown = (line: string, name: string): string | null => placeOf(cmd(line, name), where, pathFrom(where)).unknown;

describe('the folder each command runs in, followed by the parser (0.75.0)', () => {
  it('a command with no change of folder carries none', () => {
    assert.equal(cmd('cat a.ts', 'cat').at, undefined);
    assert.deepEqual(dirs('cat a.ts', 'cat'), ['/work/app']);
  });
  it('a cd moves what comes after it, the folder before staying a candidate', () => {
    assert.deepEqual(dirs('cd ~/.config/openmorals/orders && cat rec.json >> approvals.jsonl', 'cat'), ['/work/app', '/home/u/.config/openmorals/orders']);
    assert.deepEqual(dirs('cd ~/.config; cd openmorals; echo x >> audit.jsonl', 'echo').slice(-1), ['/home/u/.config/openmorals']);
    assert.deepEqual(dirs('D=/srv/x; cd $D && ls', 'ls'), ['/work/app', '/srv/x'], 'a variable set earlier in the line');
  });
  it("a subshell's or a substitution's cd stays inside it; eval's does not", () => {
    assert.deepEqual(dirs('(cd /srv && ls); cat a', 'cat'), ['/work/app']);
    assert.deepEqual(dirs('(cd /srv && ls); (cat a)', 'cat'), ['/work/app'], 'a second subshell starts where the line is');
    assert.deepEqual(dirs('(cd /srv && cat a)', 'cat'), ['/work/app', '/srv']);
    assert.deepEqual(dirs('echo "$(cd /srv && pwd)"; cat a', 'cat'), ['/work/app']);
    assert.deepEqual(dirs("sh -c 'cd /srv'; cat a", 'cat'), ['/work/app']);
    assert.deepEqual(dirs('eval "cd /srv"; cat a', 'cat'), ['/work/app', '/srv']);
  });
  it('pushd and popd, and a popd past the line\'s own pushd', () => {
    assert.deepEqual(dirs('pushd /srv && cat a', 'cat'), ['/work/app', '/srv']);
    assert.deepEqual(dirs('pushd /srv && popd && cat a', 'cat'), ['/work/app']);
    assert.match(unknown('popd && cat a', 'cat') ?? '', /popd returns to a folder the line does not name/);
  });
  it('a program run elsewhere by its own option: git -C, make -C, npm --prefix, env -C, sudo -D', () => {
    assert.deepEqual(dirs('git -C /srv/r rm f', 'git'), ['/srv/r']);
    assert.deepEqual(dirs('git -C /srv -C r status', 'git'), ['/srv/r'], 'each -C read from the one before');
    assert.deepEqual(dirs('make -C sub install', 'make'), ['/work/app/sub']);
    assert.deepEqual(dirs('make --directory=sub', 'make'), ['/work/app/sub']);
    assert.deepEqual(dirs('npm --prefix sub run build', 'npm'), ['/work/app/sub']);
    assert.deepEqual(dirs('yarn --cwd sub build', 'yarn'), ['/work/app/sub']);
    assert.deepEqual(dirs("env -C /srv sh -c 'cat a > b'", 'cat'), ['/srv'], 'and whatever it runs');
    assert.deepEqual(dirs("env --chdir=/srv cat a; cat b", 'cat'), ['/work/app'], 'env -C moves only its own command');
    assert.deepEqual(dirs('sudo -D /srv tee -a x', 'tee'), ['/srv']);
  });
  it('a folder only running the line shows is unknown, keeping the folders known so far', () => {
    assert.match(unknown('cd "$D" && cat a', 'cat') ?? '', /cd goes to a folder named by a variable/);
    assert.match(unknown('cd $(mktemp -d) && cat a', 'cat') ?? '', /cd goes to a folder built at run time/);
    assert.match(unknown('cd - && cat a', 'cat') ?? '', /cd - returns/);
    assert.deepEqual(dirs('cd "$D" && cat a', 'cat'), ['/work/app']);
    assert.match(unknown('cd a && cd b && cd c && cd d && cat x', 'cat') ?? '', /too many times/);
  });
  it('PowerShell Set-Location -Path', () => {
    assert.deepEqual(dirs('Set-Location -Path sub; Remove-Item c.py', 'remove-item', 'powershell'), ['/work/app', '/work/app/sub']);
  });
  it('names a part of openmorals\' own folder by the first or last part of a relative path', () => {
    assert.equal(unknownFolderName('audit.jsonl'), 'the audit log');
    assert.equal(unknownFolderName('orders/approvals.jsonl'), 'the record of approved work orders');
    assert.equal(unknownFolderName('store/finance/a.md'), 'the store');
    assert.equal(unknownFolderName('src/store/index.ts'), null);
    assert.equal(unknownFolderName('notes.md'), null);
    assert.equal(unknownFolderName('/var/log/audit.jsonl'), null, 'an absolute path is judged where it is');
  });
});

describe('a script file the command runs (0.75.0)', () => {
  const dir = tempDir('script');
  const real = makeWhere({ cwd: dir, home: dir });
  writeFileSync(join(dir, 'a.py'), "open('x', 'a').write('y')\n");
  writeFileSync(join(dir, 'r.py'), "print(open('x').read())\n");
  writeFileSync(join(dir, 'big.py'), `# ${'x'.repeat(SCRIPT_MAX_BYTES)}\n`);
  writeFileSync(join(dir, 'b.sh'), 'echo x > y\n');
  mkdirSync(join(dir, 'pkg'));
  symlinkSync(join(dir, 'a.py'), join(dir, 'l.py'));
  const run = (line: string, name: string) => scriptRun(cmd(line, name), real, [dir]);
  it('reads the script named after the interpreter\'s options, from the folder the command runs in', () => {
    assert.equal(run('python3 -u a.py', 'python3')?.path, join(dir, 'a.py'));
    assert.equal(run(`cd ${dir} && python3 a.py`, 'python3')?.path, join(dir, 'a.py'));
    assert.equal(run('node --require ./x.js a.py', 'node')?.word, 'a.py');
    assert.equal(run('bash -e b.sh', 'bash')?.shell, true);
  });
  it('reads nothing for code on the line, a module, a folder, a link, a large or missing file', () => {
    for (const line of ['python3 -c "print(1)" a.py', 'python3 -m http.server', 'python3 pkg', 'python3 l.py', 'python3 big.py', 'python3 gone.py', 'python3', 'bash -c "echo" b.sh']) {
      assert.equal(run(line, line.startsWith('bash') ? 'bash' : 'python3'), null, line);
    }
  });
  it('only a script that writes files is judged by its text', () => {
    const w = run('python3 a.py', 'python3');
    const r = run('python3 r.py', 'python3');
    assert.ok(w !== null && r !== null);
    assert.equal(scriptWrites(w), true);
    assert.equal(scriptWrites(r), false);
    assert.equal(scriptWrites(run('bash b.sh', 'bash') ?? w), true, 'a redirect in a shell script');
  });
});
