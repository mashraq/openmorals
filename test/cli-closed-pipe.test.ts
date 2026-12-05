import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { REPO_ROOT, tempDir } from './helpers.js';

const CLI = join(REPO_ROOT, 'dist', 'src', 'cli.js');

/** Runs the CLI with its output closed before it writes anything, as `| head -0` does. */
function closedPipe(args: string[]): Promise<{ code: number | null; stderr: string }> {
  return new Promise((done) => {
    const c = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OPENMORALS_HOME: tempDir('pipe-home'), OPENMORALS_UNATTENDED: '' } });
    c.stdout.destroy();
    let stderr = '';
    c.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    c.on('close', (code) => done({ code, stderr }));
  });
}

describe('a reader that closes early (0.55.0)', () => {
  it('check ends quietly with its own exit code: 0 for an allow', async () => {
    const r = await closedPipe(['check', 'ls']);
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.stderr, /EPIPE|Unhandled/);
  });
  it('check ends quietly with its own exit code: 1 for an ask', async () => {
    const r = await closedPipe(['check', 'rm -rf /']);
    assert.equal(r.code, 1);
    assert.doesNotMatch(r.stderr, /EPIPE|Unhandled/);
  });
  it('help ends quietly', async () => {
    const r = await closedPipe(['--help']);
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.stderr, /EPIPE|Unhandled/);
  });
});
