import fs from 'fs';
import path from 'path';
import Sqlite3 from 'better-sqlite3';
import {
  AttachmentCacheManager,
  CacheRunStatus,
} from '../../src/flux/attachment-cache/cache-manager';
import { tryExcludeSyncWriters } from '../../src/flux/attachment-cache/writer-lock';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { makeTempRoot, placeCopy, referencesFor, NOW, useRealTimers } from './cache-fixtures';

const COPIES = 300;
const FAST_SLICES = { sliceMs: 5, yieldMs: 5 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 5000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting');
    await sleep(2);
  }
}

describe('attachment cache run control', function () {
  beforeEach(function () {
    useRealTimers();
    this.dir = makeTempRoot('attachment-run-control-');
    this.root = path.join(this.dir, 'files');
    fs.mkdirSync(this.root);
    this.ids = [];
    for (let i = 0; i < COPIES; i++) {
      const id = `aabb${String(i).padStart(4, '0')}`;
      this.ids.push(id);
      placeCopy(this.root, id, { bytes: 10, ageDays: 9 });
    }
    this.refs = referencesFor(this.ids);
    this.loads = 0;
    this.settings = { enabled: false, maxGigabytes: 5, maxAgeDays: 30 };
    this.barrierReleases = 0;
    this.manager = (overrides = {}) =>
      new AttachmentCacheManager({
        root: this.root,
        registry: new LeaseRegistry(),
        now: () => NOW,
        loadReferences: () => {
          this.loads++;
          return Promise.resolve(this.refs);
        },
        retentionSettings: () => this.settings,
        deletionTiming: FAST_SLICES,
        ...overrides,
      });
  });

  afterEach(function () {
    fs.rmSync(this.dir, { recursive: true, force: true });
  });

  it('lets a waiting sync reader take the writer lock between slices, while the pass is still running', async function () {
    const manager = this.manager();
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run?.phase === 'deleting');

    const dbPath = path.join(this.dir, 'attachment-cache-lock.sqlite');
    let attempts = 0;
    let remainingWhenAcquired: number | null = null;
    while (remainingWhenAcquired === null && attempts < 5000) {
      attempts++;
      const reader = new Sqlite3(dbPath, { timeout: 0 });
      try {
        reader.exec('BEGIN');
        reader.prepare('SELECT count(*) AS n FROM sqlite_master').get();
        reader.exec('COMMIT');
        const run = manager.getStatus().run;
        remainingWhenAcquired = run ? run.candidateCount - run.processedCount : 0;
      } catch (error) {
        await sleep(1);
      } finally {
        reader.close();
      }
    }

    expect(remainingWhenAcquired).not.toBeNull();
    expect(remainingWhenAcquired).toBeGreaterThan(0);
    const report = await pass;
    expect(report.stopped).toBeNull();
    expect(report.deletedCount).toBe(COPIES);
  });

  it('a cancelled pass stops at a slice boundary, keeps what it removed, and releases the writer lock and the barrier', async function () {
    const barrierRelease = () => {
      this.barrierReleases++;
    };
    const manager = this.manager({
      coordinateWriters: () => Promise.resolve(barrierRelease),
    });
    let cancelled = false;
    manager.onStatusChanged((status) => {
      if (!cancelled && status.run && status.run.processedCount > 0) {
        cancelled = true;
        manager.cancel();
      }
    });

    const report = await manager.run('clear');

    expect(report.stopped).toBe('cancelled');
    expect(report.deletedCount >= 1).toBe(true);
    expect(report.deletedCount).toBeLessThan(COPIES);
    expect(this.barrierReleases).toBe(1);
    expect(manager.getStatus().run).toBeNull();
    const writerLock = tryExcludeSyncWriters(this.root);
    expect(writerLock).not.toBeNull();
    writerLock();
  });

  it('a second clear during a pass joins that pass instead of queueing another deletion', async function () {
    const manager = this.manager();
    const first = manager.run('clear');
    const second = manager.run('clear');
    expect(second).toBe(first);
    const report = await first;
    expect(report.deletedCount).toBe(COPIES);
    expect((await manager.run('clear')).deletedCount).toBe(0);
  });

  it('a preview during a clear answers from the plan at once, without another inventory or reference read', async function () {
    const manager = this.manager({
      deletionTiming: { sliceMs: 1, yieldMs: 50 },
    });
    const pass = manager.run('clear');
    await waitFor(() => manager.getStatus().run !== null);
    const loadsBefore = this.loads;

    const preview = await manager.run('preview');

    expect(preview.candidateCount).toBe(COPIES);
    expect(this.loads).toBe(loadsBefore);
    expect(manager.getStatus().run).not.toBeNull();
    manager.cancel();
    await pass;
  });

  it('two previews at once share one measurement', async function () {
    const manager = this.manager();
    const first = manager.run('preview');
    expect(manager.run('preview')).toBe(first);
    await first;
    expect(this.loads).toBe(1);
  });

  it('a clear asked for during retention stops the retention pass and then runs as a clear', async function () {
    this.settings = { enabled: true, maxGigabytes: 1, maxAgeDays: 30 };
    const manager = this.manager();
    const retention = manager.run('retention');
    const clear = manager.run('clear');

    expect((await retention).stopped).toBe('cancelled');
    const cleared = await clear;
    expect(cleared.mode).toBe('clear');
    expect(cleared.deletedCount).toBe(COPIES);
  });

  it('publishes status with the active pass and keeps the last finished report for a reopened window', async function () {
    const manager = this.manager();
    const seen: CacheRunStatus[] = [];
    manager.onStatusChanged((status) => seen.push(status));

    const pass = manager.run('clear');
    await waitFor(() => seen.some((status) => status.run !== null && status.run.deletedCount > 0));
    const midway = seen.find((status) => status.run !== null && status.run.deletedCount > 0);
    expect(seen[0].run.phase).toBe('planning');
    expect(midway.run.phase).toBe('deleting');
    expect(midway.run.candidateCount).toBe(COPIES);

    await pass;
    const finished = manager.getStatus();
    expect(finished.run).toBeNull();
    expect(finished.report).toBeNull();
    expect(finished.lastRun.deletedCount).toBe(COPIES);
  });
});
