import fs from 'fs';
import path from 'path';
import {
  AttachmentCacheManager,
  CacheManagerDependencies,
} from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { ReferenceSnapshot } from '../../src/flux/attachment-cache/cache-references';
import { GIGABYTE } from '../../src/flux/attachment-cache/retention-policy';
import { cacheDirFor, makeTempRoot, placeCopy, referencesFor, NOW } from './cache-fixtures';
import { Actions } from 'mailspring-exports';

const RETENTION_OFF = { enabled: false, maxGigabytes: 5, maxAgeDays: 30 };
const TINY_LIMIT = { enabled: true, maxGigabytes: 1000 / GIGABYTE, maxAgeDays: 30 };

describe('attachment cache manager', function () {
  beforeEach(function () {
    this.root = makeTempRoot('attachment-manager-');
    this.registry = new LeaseRegistry();
    this.evicted = [];
    this.settings = RETENTION_OFF;
    this.refs = referencesFor([]);
    this.loads = 0;
    spyOn(Actions, 'queueTask');
    spyOn(Actions, 'attachmentSyncRequested');
  });

  afterEach(function () {
    fs.rmSync(this.root, { recursive: true, force: true });
  });

  const managerFor = (self, overrides: Partial<CacheManagerDependencies> = {}) =>
    new AttachmentCacheManager({
      root: self.root,
      registry: self.registry,
      now: () => NOW,
      loadReferences: () => {
        self.loads++;
        return Promise.resolve(self.refs as ReferenceSnapshot);
      },
      retentionSettings: () => self.settings,
      onEvicted: (ids) => self.evicted.push(...ids),
      ...overrides,
    });

  it('preview reports eligible and protected bytes and removes nothing', async function () {
    placeCopy(this.root, 'aaaa0001', { bytes: 100, preview: true });
    placeCopy(this.root, 'aaaa0002', { bytes: 200 });
    this.refs = referencesFor(['aaaa0001', 'aaaa0002'], { draftFileIds: new Set(['aaaa0002']) });

    const report = await managerFor(this).run('preview');

    expect(report.eligibleBytes).toBe(110);
    expect(report.protectedBytes).toBe(200);
    expect(report.protectedByReason).toEqual({ draft: 200 });
    expect(report.reclaimedBytes).toBe(0);
    expect(fs.existsSync(path.join(cacheDirFor(this.root, 'aaaa0001'), 'report.pdf'))).toBe(true);
  });

  it('clear removes eligible copies with their previews and keeps every protected kind', async function () {
    placeCopy(this.root, 'aaaa0010', { bytes: 100, preview: true, ageDays: 9 });
    placeCopy(this.root, 'aaaa0011', { bytes: 10 }); // draft
    placeCopy(this.root, 'aaaa0012', { bytes: 20 }); // queued send
    placeCopy(this.root, 'aaaa0013', { bytes: 30 }); // leased by a reader
    placeCopy(this.root, 'aaaa0014', { bytes: 40 }); // handed to an external app
    placeCopy(this.root, 'local-0015', { bytes: 50 }); // temp draft file
    placeCopy(this.root, 'aaaa0016', { bytes: 60 }); // no owning File row
    this.registry.acquire({ ownerId: 'w1', fileIds: ['aaaa0013'] });
    this.registry.acquire({ ownerId: 'w1', fileIds: ['aaaa0014'], kind: 'external' });
    this.refs = referencesFor(
      ['aaaa0010', 'aaaa0011', 'aaaa0012', 'aaaa0013', 'aaaa0014', 'local-0015'],
      {
        draftFileIds: new Set(['aaaa0011']),
        outgoingFileIds: new Set(['aaaa0012']),
      }
    );

    const report = await managerFor(this).run('clear');

    expect(report.deletedCount).toBe(1);
    expect(report.reclaimedBytes).toBe(110);
    expect(report.protectedByReason).toEqual({
      draft: 10,
      outgoing: 20,
      leased: 30,
      external: 40,
      'temp-draft': 50,
      unowned: 60,
    });
    expect(fs.existsSync(cacheDirFor(this.root, 'aaaa0010'))).toBe(false);
    expect(fs.existsSync(path.join(cacheDirFor(this.root, 'aaaa0011'), 'report.pdf'))).toBe(true);
    expect(this.evicted).toEqual(['aaaa0010']);
  });

  it('clear keeps a copy that is still owned by no File row even when it is old', async function () {
    placeCopy(this.root, 'aaaa0020', { ageDays: 400 });
    this.refs = referencesFor([]);
    const report = await managerFor(this).run('clear');
    expect(report.deletedCount).toBe(0);
    expect(report.protectedByReason).toEqual({ unowned: 100 });
  });

  it('retention does nothing while disabled, however large the cache is', async function () {
    placeCopy(this.root, 'aaaa0030', { ageDays: 90 });
    this.refs = referencesFor(['aaaa0030']);
    const report = await managerFor(this).run('retention');
    expect(report.retentionEnabled).toBe(false);
    expect(report.deletedCount).toBe(0);
    expect(fs.existsSync(cacheDirFor(this.root, 'aaaa0030'))).toBe(true);
  });

  it('retention evicts copies past the age limit and the least recently used copies past the size limit', async function () {
    placeCopy(this.root, 'aaaa0040', { bytes: 600, ageDays: 40 }); // past 30 days
    placeCopy(this.root, 'aaaa0041', { bytes: 300, ageDays: 2 });
    placeCopy(this.root, 'aaaa0042', { bytes: 800, ageDays: 1 });
    this.refs = referencesFor(['aaaa0040', 'aaaa0041', 'aaaa0042']);
    this.settings = TINY_LIMIT;

    const report = await managerFor(this).run('retention');

    expect(report.deletedCount).toBe(2);
    expect(report.reclaimedBytes).toBe(900);
    expect(fs.existsSync(cacheDirFor(this.root, 'aaaa0040'))).toBe(false);
    expect(fs.existsSync(cacheDirFor(this.root, 'aaaa0041'))).toBe(false);
    expect(fs.existsSync(cacheDirFor(this.root, 'aaaa0042'))).toBe(true);
  });

  it('rechecks references before deleting, so a draft that appears after planning keeps its copy', async function () {
    placeCopy(this.root, 'aaaa0050', { bytes: 100, ageDays: 9 });
    this.refs = referencesFor(['aaaa0050']);
    const loads = [];
    const manager = managerFor(this, {
      loadReferences: () => {
        const snapshot =
          loads.length === 0
            ? this.refs
            : referencesFor(['aaaa0050'], { draftFileIds: new Set(['aaaa0050']) });
        loads.push(snapshot);
        return Promise.resolve(snapshot);
      },
    });

    const report = await manager.run('clear');

    expect(report.deletedCount).toBe(0);
    expect(report.skipped).toEqual([{ fileId: 'aaaa0050', reason: 'draft' }]);
    expect(fs.existsSync(path.join(cacheDirFor(this.root, 'aaaa0050'), 'report.pdf'))).toBe(true);
  });

  it('skips a copy whose file was replaced after it was inventoried', async function () {
    const filePath = placeCopy(this.root, 'aaaa0060', { bytes: 100, ageDays: 9 });
    this.refs = referencesFor(['aaaa0060']);
    const manager = managerFor(this, {
      loadReferences: () => {
        // The sync engine publishes a new copy between the inventory and the deletion.
        fs.writeFileSync(filePath, Buffer.alloc(120, 9));
        return Promise.resolve(this.refs);
      },
    });
    // The refresh runs after the plan, so the replacement happens inside the deletion batch.
    const report = await manager.run('clear');
    expect(report.deletedCount).toBe(0);
    expect(report.skipped).toEqual([{ fileId: 'aaaa0060', reason: 'changed' }]);
    expect(fs.readFileSync(filePath).length).toBe(120);
  });

  it('never deletes through a symlinked copy directory, and never touches the link target', async function () {
    const outside = makeTempRoot('attachment-target-');
    try {
      const target = path.join(outside, 'precious.pdf');
      fs.writeFileSync(target, 'keep me');
      fs.mkdirSync(path.join(this.root, 'bb', 'cc'), { recursive: true });
      fs.symlinkSync(
        outside,
        path.join(this.root, 'bb', 'cc', 'bbcc0070'),
        process.platform === 'win32' ? 'junction' : 'dir'
      );
      placeCopy(this.root, 'bbcc0071', { bytes: 100, ageDays: 9 });
      let fileSymlinkCreated = true;
      try {
        fs.symlinkSync(target, path.join(cacheDirFor(this.root, 'bbcc0071'), 'link.pdf'));
      } catch (err) {
        if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM') {
          fileSymlinkCreated = false;
        } else {
          throw err;
        }
      }
      this.refs = fileSymlinkCreated ? referencesFor(['bbcc0071']) : referencesFor([]);

      const report = await managerFor(this).run('clear');

      expect(report.deletedCount).toBe(0);
      expect(fs.readFileSync(target, 'utf8')).toBe('keep me');
      expect(fs.existsSync(path.join(outside))).toBe(true);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('a copy leased after planning but before its batch is not deleted', async function () {
    placeCopy(this.root, 'aaaa0080', { bytes: 100, ageDays: 9 });
    this.refs = referencesFor(['aaaa0080']);
    let loads = 0;
    const manager = managerFor(this, {
      loadReferences: () => {
        // The reader leases the copy after the plan was made, before the deletion batch.
        if (++loads === 2) {
          this.registry.acquire({ ownerId: 'reader-window', fileIds: ['aaaa0080'] });
        }
        return Promise.resolve(this.refs);
      },
    });
    const report = await manager.run('clear');
    expect(report.deletedCount).toBe(0);
    expect(report.skipped).toEqual([{ fileId: 'aaaa0080', reason: 'leased' }]);
  });

  it('joins an overlapping clear to the running pass, so no copy is deleted twice', async function () {
    placeCopy(this.root, 'aaaa0090', { bytes: 100, ageDays: 9 });
    this.refs = referencesFor(['aaaa0090']);
    const manager = managerFor(this);
    const first = manager.run('clear');
    const second = manager.run('clear');
    expect(second).toBe(first);
    expect((await first).deletedCount).toBe(1);
  });

  it('a cache pass never sends sync requests or queues tasks, so the server is not mutated', async function () {
    placeCopy(this.root, 'aaaa0100', { bytes: 100, ageDays: 9 });
    placeCopy(this.root, 'aaaa0101', { bytes: 100, ageDays: 400 });
    this.refs = referencesFor(['aaaa0100', 'aaaa0101']);
    this.settings = TINY_LIMIT;
    await managerFor(this).run('clear');
    await managerFor(this).run('retention');
    expect(Actions.queueTask).not.toHaveBeenCalled();
    expect(Actions.attachmentSyncRequested).not.toHaveBeenCalled();
  });
});
