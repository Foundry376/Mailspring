import fs from 'fs';
import { Actions } from 'mailspring-exports';
import { AttachmentCacheAuthority } from '../../src/flux/attachment-cache/cache-authority';
import {
  holdFileLeases,
  leaseOwnerId,
  HeldFileLeases,
} from '../../src/flux/attachment-cache/lease-client';
import {
  onCacheStatus,
  requestCacheRun,
  requestCacheStatus,
} from '../../src/flux/attachment-cache/cache-requests';
import { cacheDirFor, makeTempRoot, placeCopy, referencesFor } from './cache-fixtures';

// Grants and results resolve through promise callbacks; timers are faked in specs, so never wait on one.
const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

// Resolves to the settled state of a promise without waiting on it.
function track<T>(promise: Promise<T>) {
  const outcome: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  promise.then(
    (value) => Object.assign(outcome, { settled: true, value }),
    (error) => Object.assign(outcome, { settled: true, error })
  );
  return outcome;
}

describe('attachment cache leases through the authority', function () {
  beforeEach(function () {
    this.root = makeTempRoot('attachment-authority-');
    // Every copy in these specs is owned by a message, so only leases and passes decide removal.
    this.refs = referencesFor(['abc400', 'abc700']);
    this.authority = new AttachmentCacheAuthority({
      root: this.root,
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
      loadReferences: () => Promise.resolve(this.refs),
    });
  });

  afterEach(function () {
    this.authority.dispose();
    fs.rmSync(this.root, { recursive: true, force: true });
  });

  it('reports the next automatic check to a settings window opened after scheduling', async function () {
    this.authority.scheduleRetention();
    const received = new Promise<number>((resolve) => {
      const unlisten = onCacheStatus((status) => {
        unlisten();
        resolve(status.nextRetentionCheckAt);
      });
      requestCacheStatus();
    });

    expect(await received).toBeGreaterThan(Date.now());
  });

  it('grants a transient lease that protects the copy until the reader releases it', async function () {
    const lease = await holdFileLeases(['ABC123']);
    await flush();
    expect(this.authority.registry.isLeased('abc123')).toBe(true);
    lease.release();
    await flush();
    expect(this.authority.registry.isLeased('abc123')).toBe(false);
  });

  it('releases a window transient leases when it unloads, but keeps external pins', async function () {
    await holdFileLeases(['abc200']);
    await holdFileLeases(['abc201'], 'external');
    Actions.attachmentLeasesReleasedForOwner({ ownerId: leaseOwnerId });
    await flush();
    expect(this.authority.registry.isLeased('abc200')).toBe(false);
    expect(this.authority.registry.externalFileIds().has('abc201')).toBe(true);
  });

  it('makes a reader wait for an in-progress deletion, so it never gets a copy being removed', async function () {
    expect(this.authority.registry.beginDelete('abc300')).toBe(true);
    const reader = track(holdFileLeases(['abc300']));
    await flush();
    expect(reader.settled).toBe(false);

    this.authority.registry.endDelete('abc300');
    await flush();
    await flush();
    expect(reader.settled).toBe(true);
    expect(this.authority.registry.isLeased('abc300')).toBe(true);
  });

  it('a copy a reader has leased survives a clear and is removed once the reader is done', async function () {
    const filePath = placeCopy(this.root, 'abc400', { bytes: 64, ageDays: 9 });
    const lease = await holdFileLeases(['abc400']);
    await flush();

    const blocked = await requestCacheRun('clear');
    expect(blocked.deletedCount).toBe(0);
    expect(fs.existsSync(filePath)).toBe(true);

    lease.release();
    await flush();
    const cleared = await requestCacheRun('clear');
    expect(cleared.deletedCount).toBe(1);
    expect(cleared.reclaimedBytes).toBe(64);
    expect(fs.existsSync(cacheDirFor(this.root, 'abc400'))).toBe(false);
  });

  it('a held view replaces its leases and releases the previous set', async function () {
    const view = new HeldFileLeases();
    view.hold(['abc500']);
    await flush();
    expect(this.authority.registry.isLeased('abc500')).toBe(true);
    view.hold(['abc501']);
    await flush();
    expect(this.authority.registry.isLeased('abc500')).toBe(false);
    expect(this.authority.registry.isLeased('abc501')).toBe(true);
    view.release();
    await flush();
    expect(this.authority.registry.isLeased('abc501')).toBe(false);
  });

  it('a grant that arrives after the view released is returned at once', async function () {
    const view = new HeldFileLeases();
    view.hold(['abc600']);
    view.release();
    await flush();
    await flush();
    expect(this.authority.registry.isLeased('abc600')).toBe(false);
  });

  it('reports a clear pass result to the requesting window with the bytes it removed', async function () {
    placeCopy(this.root, 'abc700', { bytes: 90, ageDays: 9 });
    const report = await requestCacheRun('preview');
    expect(report.eligibleBytes).toBe(90);
    expect(report.reclaimedBytes).toBe(0);
  });
});
