import fs from 'fs';
import path from 'path';
import { LeaseRegistry } from './lease-registry';
import { InventoryEntry, FileIdentity } from './cache-inventory';
import { CacheEntry, ProtectionReason } from './retention-policy';
import { tryExcludeSyncWriters } from './writer-lock';

// Each slice holds the writer lock only for synchronous filesystem work bounded by this budget.
export const DELETE_SLICE_MS = 20;
// Upper bound on copies considered per slice; references are refreshed for exactly that batch.
export const DELETE_SLICE_BATCH = 200;
// SQLite's default busy handler (sqliteDefaultBusyCallback) sleeps at most 100ms between attempts.
// A reader waiting on the lock retries at least that often, so a free gap longer than that
// (with timer slop) lets it take the lock before the next slice.
export const DELETE_YIELD_MS = 150;
// Bound each wait so a busy sync cannot keep newly launched engines behind the cleanup barrier.
const LOCK_RETRY_FIRST_MS = 50;
const LOCK_RETRY_MAX_MS = 500;
const LOCK_WAIT_TIMEOUT_MS = 30_000;

export interface DeletionSkip {
  fileId: string | null;
  reason: ProtectionReason | 'changed' | 'leased' | 'outside-cache' | 'error';
}

export interface DeletionResult {
  processed: number;
  reclaimedBytes: number;
  deletedFileIds: string[];
  skipped: DeletionSkip[];
  stopped: 'cancelled' | 'error' | null;
  error?: string;
}

export interface DeletionProgress {
  processed: number;
  reclaimedBytes: number;
  deletedCount: number;
  skippedCount: number;
}

export interface DeletionTiming {
  sliceMs?: number;
  yieldMs?: number;
}

export interface DeletionOptions extends DeletionTiming {
  root: string;
  candidates: InventoryEntry[];
  registry: LeaseRegistry;
  // Ownership is reloaded only outside the lock: the check runs inside it, then the lock is
  // released before a reload and taken again.
  ownershipIsStale?: () => boolean;
  reloadOwnership?: () => Promise<void>;
  // Runs inside the lock at the start of each slice. The returned check is then applied synchronously
  // to the slice's entries, so nothing can change between the refresh and the deletions.
  refreshProtection: () => Promise<(entry: CacheEntry) => ProtectionReason | null>;
  isCancelled?: () => boolean;
  // Resolves after `ms`, or sooner when the pass is cancelled. Waits never hold the writer lock.
  waitFor?: (ms: number) => Promise<void>;
  onWaiting?: (waiting: boolean) => void;
  onProgress?: (progress: DeletionProgress) => void;
  acquireWriterLock?: (root: string) => (() => void) | null;
}

interface SliceContext {
  options: DeletionOptions;
  realRoot: string;
  result: DeletionResult;
  sliceMs: number;
}

// The only code that removes cache copies. Work is split into slices. Each slice holds the sync
// writer lock, refreshes live references, deletes what it may within a short budget, then releases
// the lock and yields so waiting sync readers can take it. While sync holds the lock the pass waits,
// briefly and resumes by itself if sync releases the lock. Each
// candidate is rechecked against leases and the inode it was inventoried as, and is never followed
// through a symlink.
export async function deleteCacheEntries(options: DeletionOptions): Promise<DeletionResult> {
  const { root, candidates, registry } = options;
  const acquireWriterLock = options.acquireWriterLock ?? tryExcludeSyncWriters;
  const yieldMs = options.yieldMs ?? DELETE_YIELD_MS;
  const waitFor = options.waitFor ?? sleep;
  const result: DeletionResult = {
    processed: 0,
    reclaimedBytes: 0,
    deletedFileIds: [],
    skipped: [],
    stopped: null,
  };
  const realRoot = await realpathOrNull(root);
  if (!realRoot) {
    return result;
  }

  const context: SliceContext = {
    options,
    realRoot,
    result,
    sliceMs: options.sliceMs ?? DELETE_SLICE_MS,
  };
  let next = 0;
  let retryMs = LOCK_RETRY_FIRST_MS;
  let waitingSince: number | null = null;
  try {
    while (next < candidates.length) {
      if (options.isCancelled?.()) {
        result.stopped = 'cancelled';
        break;
      }
      const releaseWriters = acquireWriterLock(root);
      if (!releaseWriters) {
        if (waitingSince === null) {
          waitingSince = Date.now();
          options.onWaiting?.(true);
        }
        if (Date.now() - waitingSince >= LOCK_WAIT_TIMEOUT_MS) {
          throw new Error('Sync is busy. Try attachment cleanup again after sync finishes.');
        }
        await waitFor(retryMs);
        retryMs = Math.min(retryMs * 2, LOCK_RETRY_MAX_MS);
        continue;
      }
      if (options.ownershipIsStale?.()) {
        releaseWriters();
        await options.reloadOwnership?.();
        continue;
      }
      if (waitingSince !== null) {
        waitingSince = null;
        options.onWaiting?.(false);
      }
      retryMs = LOCK_RETRY_FIRST_MS;
      try {
        next = await deleteSlice(candidates, next, context);
      } finally {
        releaseWriters();
      }
      options.onProgress?.({
        processed: result.processed,
        reclaimedBytes: result.reclaimedBytes,
        deletedCount: result.deletedFileIds.length,
        skippedCount: result.skipped.length,
      });
      if (next < candidates.length) {
        await waitFor(yieldMs);
      }
    }
  } catch (error) {
    result.stopped = 'error';
    result.error = error instanceof Error ? error.message : String(error);
  } finally {
    if (waitingSince !== null) {
      options.onWaiting?.(false);
    }
  }
  return result;
}

// The time budget covers deletions only: the reference refresh runs before the clock starts. Runs at
// least one candidate, so every slice makes progress even if the refresh alone is slow.
async function deleteSlice(
  candidates: InventoryEntry[],
  start: number,
  context: SliceContext
): Promise<number> {
  const end = Math.min(candidates.length, start + DELETE_SLICE_BATCH);
  const isProtected = await context.options.refreshProtection();
  const startedAt = Date.now();
  let index = start;
  do {
    deleteOne(candidates[index], isProtected, context);
    index++;
  } while (index < end && Date.now() - startedAt < context.sliceMs);
  return index;
}

function deleteOne(
  entry: InventoryEntry,
  isProtected: (entry: CacheEntry) => ProtectionReason | null,
  context: SliceContext
) {
  const { result, realRoot, options } = context;
  result.processed++;
  const reason = isProtected(entry);
  if (reason) {
    result.skipped.push({ fileId: entry.fileId, reason });
    return;
  }
  const fileId = entry.fileId;
  if (!fileId || !options.registry.beginDelete(fileId)) {
    result.skipped.push({ fileId, reason: 'leased' });
    return;
  }
  try {
    const realDir = realDirInside(entry.dir, realRoot);
    if (!realDir) {
      result.skipped.push({ fileId, reason: 'outside-cache' });
      return;
    }
    for (const identity of entry.files) {
      if (!stillMatches(identity, entry.dir)) {
        result.skipped.push({ fileId, reason: 'changed' });
        return;
      }
    }
    // Remove the preview first so a failure leaves the primary copy available.
    for (const identity of [...entry.files].reverse()) {
      fs.unlinkSync(identity.path);
      result.reclaimedBytes += identity.size;
    }
    result.deletedFileIds.push(fileId);
    removeEmptyDir(entry.dir);
  } catch (err) {
    result.skipped.push({ fileId, reason: 'error' });
  } finally {
    options.registry.endDelete(fileId);
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function realpathOrNull(target: string): Promise<string | null> {
  return fs.promises.realpath(target).catch(() => null);
}

function realpathSyncOrNull(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch (err) {
    return null;
  }
}

function lstatSyncOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target);
  } catch (err) {
    return null;
  }
}

function removeEmptyDir(dir: string) {
  try {
    fs.rmdirSync(dir);
  } catch (err) {
    // Not empty or already gone; the next pass or the sync engine handles it.
  }
}

// The directory must be a real directory inside the cache, not a symlink. Returns its resolved path,
// which the copy's files are then checked against without resolving the same directory again.
function realDirInside(dir: string, realRoot: string): string | null {
  const stats = lstatSyncOrNull(dir);
  if (!stats || stats.isSymbolicLink() || !stats.isDirectory()) {
    return null;
  }
  const realDir = realpathSyncOrNull(dir);
  return realDir && realDir.startsWith(realRoot + path.sep) ? realDir : null;
}

// Every identity of an entry lives directly in the entry's directory, which realDirInside has resolved.
function stillMatches(identity: FileIdentity, dir: string): boolean {
  if (path.dirname(identity.path) !== dir) {
    return false;
  }
  const stats = lstatSyncOrNull(identity.path);
  if (!stats || stats.isSymbolicLink() || !stats.isFile()) {
    return false;
  }
  return (
    stats.ino === identity.ino && stats.size === identity.size && stats.mtimeMs === identity.mtimeMs
  );
}
