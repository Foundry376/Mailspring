import fs from 'fs';
import path from 'path';
import { inventoryCache } from '../../src/flux/attachment-cache/cache-inventory';
import { cacheDirFor, makeTempRoot, placeCopy, NOW } from './cache-fixtures';
import { planCleanup, DAY_MS } from '../../src/flux/attachment-cache/retention-policy';
import { deleteCacheEntries } from '../../src/flux/attachment-cache/cache-deleter';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';

describe('attachment cache inventory', function () {
  beforeEach(function () {
    this.root = makeTempRoot('attachment-inventory-');
    this.outside = makeTempRoot('attachment-outside-');
  });

  afterEach(function () {
    fs.rmSync(this.root, { recursive: true, force: true });
    fs.rmSync(this.outside, { recursive: true, force: true });
  });

  it('reads each copy with its preview, bytes and last-used time from the file', async function () {
    placeCopy(this.root, 'abcd1111', { bytes: 300, ageDays: 4, preview: true });
    const [entry] = await inventoryCache(this.root);
    expect(entry.fileId).toBe('abcd1111');
    expect(entry.bytes).toBe(310);
    expect(entry.files.length).toBe(2);
    expect(entry.structuralReason).toBeUndefined();
    expect(Math.round(NOW - entry.lastUsedAt) / (24 * 60 * 60 * 1000)).toBe(4);
  });

  it('marks a copy with a partial write in progress as protected', async function () {
    placeCopy(this.root, 'abcd2222');
    fs.writeFileSync(path.join(cacheDirFor(this.root, 'abcd2222'), '.partial-x-report.pdf'), 'x');
    const entries = await inventoryCache(this.root);
    const entry = entries.find((e) => e.fileId === 'abcd2222');
    expect(entry.structuralReason).toBe('partial');
  });

  it('keeps a directory with two candidate attachments as unsafe layout', async function () {
    placeCopy(this.root, 'abcd3333', { name: 'a.pdf' });
    fs.writeFileSync(path.join(cacheDirFor(this.root, 'abcd3333'), 'b.pdf'), 'b');
    const entry = (await inventoryCache(this.root)).find((e) => e.fileId === 'abcd3333');
    expect(entry.structuralReason).toBe('unsafe-layout');
  });

  it('reports a directory outside the cache layout as an unowned entry and counts its bytes', async function () {
    fs.mkdirSync(path.join(this.root, 'stray'), { recursive: true });
    fs.writeFileSync(path.join(this.root, 'stray', 'mystery.bin'), Buffer.alloc(50));
    const entries = await inventoryCache(this.root);
    const stray = entries.find((e) => e.fileId === null);
    expect(stray.structuralReason).toBe('unsafe-layout');
    expect(stray.bytes).toBe(50);
  });

  it('never follows a symlinked copy directory out of the cache', async function () {
    const secret = path.join(this.outside, 'secret.txt');
    fs.writeFileSync(secret, 'outside the cache');
    fs.mkdirSync(path.join(this.root, 'ef', 'gh'), { recursive: true });
    fs.symlinkSync(
      this.outside,
      path.join(this.root, 'ef', 'gh', 'efgh4444'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    const entries = await inventoryCache(this.root);
    expect(entries.some((e) => e.fileId === 'efgh4444')).toBe(false);
    const linked = entries.find((e) => e.fileId === null);
    expect(linked.bytes).toBe(0);
    expect(fs.readFileSync(secret, 'utf8')).toBe('outside the cache');
  });

  it('marks a symlinked file inside a copy directory as unsafe and never counts its target', async function () {
    const target = path.join(this.outside, 'target.pdf');
    fs.writeFileSync(target, Buffer.alloc(900));
    const dir = cacheDirFor(this.root, 'ijkl5555');
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.symlinkSync(target, path.join(dir, 'report.pdf'));
    } catch (err) {
      if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM') {
        return;
      }
      throw err;
    }
    const entry = (await inventoryCache(this.root)).find((e) => e.fileId === 'ijkl5555');
    expect(entry.structuralReason).toBe('unsafe-layout');
    expect(entry.bytes).toBe(0);
  });

  it('keeps an original PNG attachment as the primary file, not as a preview', async function () {
    placeCopy(this.root, 'abcd6666', { name: 'photo.png' });
    const entry = (await inventoryCache(this.root)).find((e) => e.fileId === 'abcd6666');
    expect(entry.structuralReason).toBeUndefined();
    expect(entry.files.map((f) => path.basename(f.path))).toEqual(['photo.png']);
  });

  it('pairs a PNG preview only with its own primary file', async function () {
    placeCopy(this.root, 'abcd7777', { name: 'photo.png', preview: true });
    const entry = (await inventoryCache(this.root)).find((e) => e.fileId === 'abcd7777');
    expect(entry.structuralReason).toBeUndefined();
    expect(entry.files.map((f) => path.basename(f.path)).sort()).toEqual([
      'photo.png',
      'photo.png.png',
    ]);
  });

  it('evicts an original PNG copy like any other copy when it is not protected', async function () {
    placeCopy(this.root, 'abcd8888', { name: 'photo.png', bytes: 500, ageDays: 40 });
    const entries = await inventoryCache(this.root);
    const plan = planCleanup({
      entries,
      protectionFor: () => null,
      now: NOW,
      limits: { maxBytes: 1, maxAgeMs: DAY_MS * 30 },
    });
    const result = await deleteCacheEntries({
      root: this.root,
      candidates: plan.candidates,
      registry: new LeaseRegistry(),
      refreshProtection: async () => () => null,
    });
    expect(result.deletedFileIds).toEqual(['abcd8888']);
    expect(result.reclaimedBytes).toBe(500);
    expect(fs.existsSync(path.join(cacheDirFor(this.root, 'abcd8888'), 'photo.png'))).toBe(false);
  });

  it('returns nothing for an empty or missing cache root', async function () {
    expect(await inventoryCache(path.join(this.root, 'missing'))).toEqual([]);
  });
});
