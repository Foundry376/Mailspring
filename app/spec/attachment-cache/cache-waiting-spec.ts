import fs from 'fs';
import path from 'path';
import {
  AttachmentCacheManager,
  CacheRunStatus,
} from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { tryExcludeSyncWriters } from '../../src/flux/attachment-cache/writer-lock';
import { makeTempRoot, placeCopy, referencesFor, NOW, useRealTimers } from './cache-fixtures';

const COPIES = 40;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting');
    await sleep(5);
  }
}

// A busy writer lock is simulated: `lockFree` decides what the next attempt sees.
describe('attachment cache waits for sync instead of stopping', function () {
  beforeEach(function () {
    useRealTimers();
    this.dir = makeTempRoot('attachment-waiting-');
    this.root = path.join(this.dir, 'files');
    fs.mkdirSync(this.root);
    this.ids = [];
    for (let i = 0; i < COPIES; i++) {
      const id = `dddd${String(i).padStart(4, '0')}`;
      this.ids.push(id);
      placeCopy(this.root, id, { bytes: 10, ageDays: 9 });
    }
    this.refs = referencesFor(this.ids);
    this.lockFree = false;
    this.attempts = 0;
    this.locked = false;
    this.loadsWhileLocked = 0;
    this.loads = 0;
    this.barrierReleases = 0;
    this.settings = { enabled: false, maxGigabytes: 5, maxAgeDays: 30 };
  });

  afterEach(function () {
    fs.rmSync(this.dir, { recursive: true, force: true });
  });

  const managerFor = (self, overrides: Record<string, unknown> = {}) =>
    new AttachmentCacheManager({
      root: self.root,
      registry: new LeaseRegistry(),
      now: () => NOW,
      loadReferences: () => {
        self.loads++;
        if (self.locked) self.loadsWhileLocked++;
        return Promise.resolve(self.refs);
      },
      // Live reads run inside the lock every slice; they are not ownership reloads, so they are not counted.
      loadLiveReferences: () =>
        Promise.resolve({
          draftFileIds: self.refs.draftFileIds,
          outgoingFileIds: self.refs.outgoingFileIds,
        }),
      retentionSettings: () => self.settings,
      acquireWriterLock: (root: string) => {
        self.attempts++;
        if (!self.lockFree) return null;
        const release = tryExcludeSyncWriters(root);
        if (!release) return null;
        self.locked = true;
        return () => {
          self.locked = false;
          release();
        };
      },
      deletionTiming: { sliceMs: 5, yieldMs: 5 },
      ...overrides,
    });

  const remaining = (self) =>
    self.ids.filter((id) => fs.existsSync(path.join(self.root, id.slice(0, 2), id.slice(2, 4), id)))
      .length;

  it('a busy writer lock makes the pass wait visibly, and the pass resumes by itself once sync frees the lock', async function () {
    const seen: string[] = [];
    const manager = managerFor(this);
    manager.onStatusChanged((status: CacheRunStatus) => {
      if (status.run && seen[seen.length - 1] !== status.run.phase) seen.push(status.run.phase);
    });

    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');
    await sleep(300);
    expect(manager.getStatus().run.phase).toBe('waiting');
    expect(remaining(this)).toBe(COPIES);

    this.lockFree = true;
    const report = await pass;

    expect(report.stopped).toBeNull();
    expect(report.deletedCount).toBe(COPIES);
    expect(remaining(this)).toBe(0);
    expect(seen).toEqual(['planning', 'deleting', 'waiting', 'deleting']);
  });

  it('waiting backs off and never spins on the lock', async function () {
    const manager = managerFor(this);
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');
    const before = this.attempts;
    await sleep(1500);
    const attemptsWhileWaiting = this.attempts - before;

    // Backoff runs 50, 100, 200, 400, 500, 500 ms, so 1.5 s holds about six attempts, never hundreds.
    expect(attemptsWhileWaiting > 0).toBe(true);
    expect(attemptsWhileWaiting < 9).toBe(true);

    this.lockFree = true;
    expect((await pass).deletedCount).toBe(COPIES);
  });

  it('Cancel ends a waiting pass at once, deletes nothing, releases the barrier, and leaves the lock free', async function () {
    const manager = managerFor(this, {
      coordinateWriters: () => Promise.resolve(() => this.barrierReleases++),
    });
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');

    const cancelledAt = Date.now();
    expect(manager.cancel()).toBe(true);
    const report = await pass;

    expect(Date.now() - cancelledAt).toBeLessThan(200);
    expect(report.stopped).toBe('cancelled');
    expect(report.deletedCount).toBe(0);
    expect(remaining(this)).toBe(COPIES);
    expect(this.barrierReleases).toBe(1);
    expect(manager.getStatus().run).toBeNull();
    const release = tryExcludeSyncWriters(this.root);
    expect(release).not.toBeNull();
    release();
  });

  it('a clear asked for during a waiting retention pass cancels the wait at once and then runs', async function () {
    // Copies are 9 days old, so a one-day age limit makes every copy a retention candidate.
    this.settings = { enabled: true, maxGigabytes: 5, maxAgeDays: 1 };
    const manager = managerFor(this);
    const retention = manager.run('retention');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');

    this.lockFree = true;
    const clear = manager.run('clear');

    expect((await retention).stopped).toBe('cancelled');
    const cleared = await clear;
    expect(cleared.mode).toBe('clear');
    expect(cleared.deletedCount).toBe(COPIES);
  });

  it('a second clear during a waiting pass joins it, so the copies are deleted once', async function () {
    const manager = managerFor(this);
    const first = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');
    const second = manager.run('clear');
    expect(second).toBe(first);

    this.lockFree = true;
    expect((await first).deletedCount).toBe(COPIES);
    expect((await manager.run('clear')).deletedCount).toBe(0);
  });

  it('a snapshot that went stale during a long wait is reloaded before any copy is deleted, outside the lock', async function () {
    const manager = managerFor(this, { ownershipRefreshMs: 100 });
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'waiting');
    await sleep(250);
    this.lockFree = true;

    const report = await pass;

    expect(report.deletedCount).toBe(COPIES);
    expect(this.loads > 1).toBe(true);
    expect(this.loadsWhileLocked).toBe(0);
  });
});
