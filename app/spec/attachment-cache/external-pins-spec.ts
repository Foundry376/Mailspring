import fs from 'fs';
import path from 'path';
import { AttachmentCacheAuthority } from '../../src/flux/attachment-cache/cache-authority';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import { holdFileLeases, HeldFileLeases } from '../../src/flux/attachment-cache/lease-client';
import { requestCacheRun } from '../../src/flux/attachment-cache/cache-requests';
import { cacheDirFor, makeTempRoot, placeCopy, referencesFor } from './cache-fixtures';

const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

describe('external pins across a Mailspring restart', function () {
  beforeEach(function () {
    this.dir = makeTempRoot('attachment-pins-');
    this.root = path.join(this.dir, 'files');
    fs.mkdirSync(this.root);
    this.pinsPath = path.join(this.dir, 'attachment-external-pins.json');
    this.refs = referencesFor(['abc900', 'abc901']);
  });

  afterEach(function () {
    fs.rmSync(this.dir, { recursive: true, force: true });
  });

  function launch(this: any) {
    return new AttachmentCacheAuthority({
      root: this.root,
      externalPinsPath: this.pinsPath,
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
      loadReferences: () => Promise.resolve(this.refs),
    });
  }

  it('keeps a copy an external app had open protected after quit and relaunch', async function () {
    const first = launch.call(this);
    const filePath = placeCopy(this.root, 'abc900', { bytes: 80, ageDays: 40 });
    await holdFileLeases(['abc900'], 'external');
    await flush();
    expect(fs.existsSync(this.pinsPath)).toBe(true);
    first.dispose();

    const second = launch.call(this);
    expect(second.registry.externalFileIds().has('abc900')).toBe(true);
    const report = await requestCacheRun('clear');
    expect(report.deletedCount).toBe(0);
    expect(report.protectedByReason.external).toBe(80);
    expect(fs.existsSync(filePath)).toBe(true);
    second.dispose();
  });

  it('forgets a pin once its reader releases it, and the saved file reflects that', async function () {
    const first = launch.call(this);
    placeCopy(this.root, 'abc901', { bytes: 30, ageDays: 40 });
    const pin = await holdFileLeases(['abc901'], 'external');
    await flush();
    pin.release();
    await flush();
    expect(JSON.parse(fs.readFileSync(this.pinsPath, 'utf8'))).toEqual([]);
    first.dispose();

    const second = launch.call(this);
    expect(second.registry.externalFileIds().size).toBe(0);
    second.dispose();
  });

  it('refuses every deletion when the saved pins cannot be read', async function () {
    placeCopy(this.root, 'abc900', { bytes: 80, ageDays: 40 });
    fs.writeFileSync(this.pinsPath, '{not json');
    const second = launch.call(this);
    expect(second.registry.pinsUnreadable()).toBe(true);
    const outcome = await requestCacheRun('clear').then(
      () => 'resolved',
      () => 'rejected'
    );
    expect(outcome).toBe('rejected');
    expect(fs.existsSync(cacheDirFor(this.root, 'abc900'))).toBe(true);
    expect(fs.readFileSync(this.pinsPath, 'utf8')).toBe('{not json');
    second.dispose();
  });

  it('writes pins through a temporary file so no partial pins file is left behind', async function () {
    const first = launch.call(this);
    placeCopy(this.root, 'abc900', { bytes: 80, ageDays: 40 });
    await holdFileLeases(['abc900'], 'external');
    await flush();
    expect(fs.existsSync(`${this.pinsPath}.tmp`)).toBe(false);
    first.dispose();
  });
});

describe('held views wait for their lease grant before the copy is used', function () {
  beforeEach(function () {
    this.root = makeTempRoot('attachment-held-');
    this.authority = new AttachmentCacheAuthority({
      root: this.root,
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
      loadReferences: () => Promise.resolve(referencesFor(['abc950', 'abc951'])),
    });
  });

  afterEach(function () {
    this.authority.dispose();
    fs.rmSync(this.root, { recursive: true, force: true });
  });

  it('reports a grant only once the copy is leased, and drops a grant superseded by a newer hold', async function () {
    const view = new HeldFileLeases();
    const stale = view.hold(['abc950']);
    const current = view.hold(['abc951']);
    expect(await stale).toBe(false);
    expect(await current).toBe(true);
    await flush();
    expect(this.authority.registry.isLeased('abc950')).toBe(false);
    expect(this.authority.registry.isLeased('abc951')).toBe(true);
    view.release();
    await flush();
    expect(this.authority.registry.isLeased('abc951')).toBe(false);
  });

  it('never deletes a copy whose lease grant is still pending', async function () {
    placeCopy(this.root, 'abc950', { bytes: 40, ageDays: 40 });
    const view = new HeldFileLeases();
    const granted = view.hold(['abc950']);
    const report = await requestCacheRun('clear');
    expect(await granted).toBe(true);
    expect(report.deletedCount).toBe(0);
    view.release();
  });
});
