import fs from 'fs';
import path from 'path';
import { AttachmentCacheManager } from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import {
  cacheDirFor,
  makeTempRoot,
  placeCopy,
  referencesFor,
  NOW,
  useRealTimers,
} from './cache-fixtures';

const COPIES = 30;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a clear after a preview reuses the preview plan', function () {
  beforeEach(function () {
    useRealTimers();
    this.root = path.join(makeTempRoot('attachment-plan-reuse-'), 'files');
    fs.mkdirSync(this.root, { recursive: true });
    this.ids = [];
    for (let i = 0; i < COPIES; i++) {
      const id = `eeee${String(i).padStart(4, '0')}`;
      this.ids.push(id);
      placeCopy(this.root, id, { bytes: 10, ageDays: 9 });
    }
    this.refs = referencesFor(this.ids);
    this.loads = 0;
    this.settings = { enabled: false, maxGigabytes: 5, maxAgeDays: 30 };
  });

  afterEach(function () {
    fs.rmSync(path.dirname(this.root), { recursive: true, force: true });
  });

  const managerFor = (self, overrides: Record<string, unknown> = {}) =>
    new AttachmentCacheManager({
      root: self.root,
      registry: new LeaseRegistry(),
      now: () => NOW,
      loadReferences: () => {
        self.loads++;
        return Promise.resolve(self.refs);
      },
      // Per-slice live reads are not counted, so `loads` counts only inventory-time reference reads.
      loadLiveReferences: () =>
        Promise.resolve({
          draftFileIds: self.refs.draftFileIds,
          outgoingFileIds: self.refs.outgoingFileIds,
        }),
      retentionSettings: () => self.settings,
      ...overrides,
    });

  const remaining = (self) =>
    self.ids.filter((id) => fs.existsSync(cacheDirFor(self.root, id))).length;

  it('removes what the preview listed without a second inventory or reference read', async function () {
    const manager = managerFor(this);
    const preview = await manager.run('preview');
    expect(this.loads).toBe(1);

    const cleared = await manager.run('clear');

    expect(this.loads).toBe(1);
    expect(cleared.mode).toBe('clear');
    expect(cleared.candidateCount).toBe(preview.candidateCount);
    expect(cleared.deletedCount).toBe(COPIES);
    expect(remaining(this)).toBe(0);
  });

  it('a draft saved after the preview still keeps its copy', async function () {
    const manager = managerFor(this);
    await manager.run('preview');
    this.refs = referencesFor(this.ids, { draftFileIds: new Set([this.ids[4]]) });

    const cleared = await manager.run('clear');

    expect(cleared.deletedCount).toBe(COPIES - 1);
    expect(cleared.skipped).toEqual([{ fileId: this.ids[4], reason: 'draft' }]);
    expect(fs.existsSync(cacheDirFor(this.root, this.ids[4]))).toBe(true);
  });

  it('a copy replaced after the preview is skipped as changed, not removed', async function () {
    const manager = managerFor(this);
    await manager.run('preview');
    const replaced = path.join(cacheDirFor(this.root, this.ids[7]), 'report.pdf');
    fs.writeFileSync(replaced, Buffer.alloc(33, 9));

    const cleared = await manager.run('clear');

    expect(cleared.deletedCount).toBe(COPIES - 1);
    expect(cleared.skipped).toEqual([{ fileId: this.ids[7], reason: 'changed' }]);
    expect(fs.readFileSync(replaced).length).toBe(33);
  });

  it('a retention pass between preview and clear discards the preview plan', async function () {
    const manager = managerFor(this);
    await manager.run('preview');
    this.settings = { enabled: true, maxGigabytes: 1, maxAgeDays: 30 };
    await manager.run('retention');
    const loadsBeforeClear = this.loads;

    await manager.run('clear');

    expect(this.loads).toBe(loadsBeforeClear + 1);
  });

  it('an old preview plan expires, so a later clear measures again', async function () {
    const manager = managerFor(this, { planReuseMs: 20 });
    await manager.run('preview');
    await sleep(60);

    const cleared = await manager.run('clear');

    expect(this.loads).toBe(2);
    expect(cleared.deletedCount).toBe(COPIES);
  });
});
