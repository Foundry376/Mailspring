import fs from 'fs';
import os from 'os';
import path from 'path';
import { DAY_MS } from '../../src/flux/attachment-cache/retention-policy';
import { ReferenceSnapshot } from '../../src/flux/attachment-cache/cache-references';

export const NOW = 1800000000000;

export function makeTempRoot(prefix: string) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// The layout the sync engine and the client share: <aa>/<bb>/<fileId>/<filename>.
export function cacheDirFor(root: string, fileId: string) {
  return path.join(root, fileId.slice(0, 2), fileId.slice(2, 4), fileId);
}

export function placeCopy(
  root: string,
  fileId: string,
  { name = 'report.pdf', bytes = 100, ageDays = 1, preview = false } = {}
) {
  const dir = cacheDirFor(root, fileId);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, Buffer.alloc(bytes, 7));
  const seconds = (NOW - ageDays * DAY_MS) / 1000;
  fs.utimesSync(filePath, seconds, seconds);
  if (preview) {
    fs.writeFileSync(`${filePath}.png`, Buffer.alloc(10, 1));
  }
  return filePath;
}

// Every id is a File row owned by a message, unless the test overrides it.
export function referencesFor(
  fileIds: string[],
  overrides: Partial<ReferenceSnapshot> = {}
): ReferenceSnapshot {
  const fileRows = new Map(
    fileIds.map((id) => [id.toLowerCase(), { ids: new Set([id]), owned: true }])
  );
  return {
    draftFileIds: new Set(),
    outgoingFileIds: new Set(),
    fileRows,
    ...overrides,
  };
}

// Specs fake setTimeout (spec-runner/time-override.ts). Passes that yield between slices need real
// time, so the spy is pointed at the original timer for the current spec only.
export function useRealTimers() {
  const realSetTimeout = (window as any).originalSetTimeout;
  const fake = (window.setTimeout as any).andCallFake;
  if (realSetTimeout && fake) {
    fake.call(window.setTimeout, (callback: () => void, ms: number) =>
      realSetTimeout(callback, ms)
    );
  }
}
