import fs from 'fs';
import { AttachmentCacheManager } from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { makeTempRoot, placeCopy, cacheDirFor, referencesFor, NOW, useRealTimers } from './cache-fixtures';

describe('deletion rechecks drafts and sends before every copy', function () {
  beforeEach(function () {
    useRealTimers();
    this.root = makeTempRoot('attachment-live-refs-');
    for (const id of ['abca1001', 'abca1002', 'abca1003']) {
      placeCopy(this.root, id, { bytes: 10, ageDays: 40 });
    }
  });

  afterEach(function () {
    fs.rmSync(this.root, { recursive: true, force: true });
  });

  it('keeps a copy attached to a draft saved after the pass planned its deletions', async function () {
    let draftFileIds = new Set<string>();
    const manager = new AttachmentCacheManager({
      root: this.root,
      registry: new LeaseRegistry(),
      now: () => NOW,
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
      loadReferences: () => Promise.resolve(referencesFor(['abca1001', 'abca1002', 'abca1003'])),
      // One copy per slice: the draft appears between slices, as it would between event-loop turns.
      deletionTiming: { sliceMs: 0, yieldMs: 1 },
      loadLiveReferences: async () => {
        const live = { draftFileIds, outgoingFileIds: new Set<string>() };
        // The second copy is attached to a draft while the first one is being removed.
        draftFileIds = new Set(['abca1002']);
        return live;
      },
    });

    const report = await manager.run('clear');
    expect(report.deletedCount).toBe(2);
    expect(fs.existsSync(cacheDirFor(this.root, 'abca1002'))).toBe(true);
    expect(report.skipped).toEqual([{ fileId: 'abca1002', reason: 'draft' }]);
  });
});
