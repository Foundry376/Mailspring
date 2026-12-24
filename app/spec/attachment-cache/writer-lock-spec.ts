import fs from 'fs';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import { tryExcludeSyncWriters } from '../../src/flux/attachment-cache/writer-lock';
import { AttachmentCacheManager } from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { makeTempRoot, placeCopy, referencesFor, NOW, useRealTimers } from './cache-fixtures';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting');
    await sleep(5);
  }
}

describe('attachment cache cross-process writer lock', function () {
  beforeEach(function () {
    useRealTimers();
    this.config = makeTempRoot('attachment-lock-');
    this.root = path.join(this.config, 'files');
    fs.mkdirSync(this.root);
    this.child = null;
  });

  afterEach(function () {
    if (this.child) this.child.kill();
    fs.rmSync(this.config, { recursive: true, force: true });
  });

  it('waits while a sync writer holds the lock, then resumes by itself once the writer exits', async function () {
    const copy = placeCopy(this.root, 'aaaa0001');
    const dbPath = path.join(this.config, 'attachment-cache-lock.sqlite');
    const script = [
      'import sqlite3,sys',
      'db=sqlite3.connect(sys.argv[1])',
      'db.execute("BEGIN")',
      'db.execute("SELECT count(*) FROM sqlite_master").fetchone()',
      'print("ready",flush=True)',
      'sys.stdin.read()',
    ].join('\n');
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    this.child = spawn(python, ['-c', script, dbPath]);
    const child: ChildProcess = this.child;
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.stdout.once('data', () => resolve());
      child.once('exit', (code) => {
        if (code) reject(new Error(`writer exited ${code}`));
      });
    });
    const manager = new AttachmentCacheManager({
      root: this.root,
      registry: new LeaseRegistry(),
      now: () => NOW,
      loadReferences: () => Promise.resolve(referencesFor(['aaaa0001'])),
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
    });
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');
    expect(fs.existsSync(copy)).toBe(true);

    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    child.stdin.end();
    await exited;
    const report = await pass;
    expect(report.stopped).toBeNull();
    expect(report.deletedCount).toBe(1);
    expect(fs.existsSync(copy)).toBe(false);
  });

  it('excludes a second deleter until the first releases the database lock', function () {
    const release = tryExcludeSyncWriters(this.root);
    expect(release).not.toBeNull();
    expect(tryExcludeSyncWriters(this.root)).toBeNull();
    release();
    const again = tryExcludeSyncWriters(this.root);
    expect(again).not.toBeNull();
    again();
  });
});
