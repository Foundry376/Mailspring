import fs from 'fs';
import path from 'path';
import { CacheEntry, ProtectionReason } from './retention-policy';

export interface FileIdentity {
  path: string;
  size: number;
  ino: number;
  mtimeMs: number;
}

// `files` are the exact inodes the deleter may remove. The deleter re-stats each one and skips the
// entry if anything changed since the inventory, so a copy the sync engine just replaced survives.
export interface InventoryEntry extends CacheEntry {
  dir: string;
  files: FileIdentity[];
}

const HEX_OR_BASE58_DIR = /^[a-z0-9]{2}$/;
// Synced ids are base58; draft temp ids are `local-<hex>`.
const FILE_ID = /^[a-z0-9-]{4,}$/;
const PARTIAL_PREFIX = '.partial-';
const PREVIEW_SUFFIX = '.png';
// The walk is synchronous within each batch, which avoids a promise and threadpool round trip for every
// stat. It yields to the event loop whenever a batch has run this long, so the UI keeps painting.
export const INVENTORY_BATCH_MS = 5;

const yieldToEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function readDirents(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return [];
  }
}

function lstatOrNull(filePath: string): fs.Stats | null {
  try {
    return fs.lstatSync(filePath);
  } catch (err) {
    return null;
  }
}

// Sums regular-file bytes under a path without following symlinks.
function unsafeBytesUnder(target: string): number {
  const stats = lstatOrNull(target);
  if (!stats || stats.isSymbolicLink()) {
    return 0;
  }
  if (!stats.isDirectory()) {
    return stats.size;
  }
  let total = 0;
  for (const dirent of readDirents(target)) {
    total += unsafeBytesUnder(path.join(target, dirent.name));
  }
  return total;
}

function identityOf(filePath: string, stats: fs.Stats): FileIdentity {
  return { path: filePath, size: stats.size, ino: stats.ino, mtimeMs: stats.mtimeMs };
}

// A preview is always `<primary>.png` beside its primary. An original `.png` attachment has no
// such primary, so it stays the copy's primary and remains eligible for eviction.
function isPreviewOf(name: string, siblingFileNames: Set<string>): boolean {
  return (
    name.endsWith(PREVIEW_SUFFIX) && siblingFileNames.has(name.slice(0, -PREVIEW_SUFFIX.length))
  );
}

// Everything that is not a `<aa>/<bb>/<fileId>/` directory is kept as one unowned entry so it
// stays protected and visible in the report. Its bytes are counted but never deleted.
function unsafeLayoutEntry(target: string, reason: ProtectionReason): InventoryEntry {
  const stats = lstatOrNull(target);
  return {
    fileId: null,
    dir: target,
    bytes: unsafeBytesUnder(target),
    lastUsedAt: stats ? stats.mtimeMs : 0,
    structuralReason: reason,
    files: [],
  };
}

function inspectFileDirectory(dir: string, fileId: string): InventoryEntry {
  const dirents = readDirents(dir);
  const primaries: { dirent: fs.Dirent; stats: fs.Stats }[] = [];
  const previews: { dirent: fs.Dirent; stats: fs.Stats }[] = [];
  const others: { dirent: fs.Dirent; stats: fs.Stats }[] = [];
  let reason: ProtectionReason | undefined;
  let bytes = 0;
  const regularFileNames = new Set(dirents.filter((d) => d.isFile()).map((d) => d.name));

  for (const dirent of dirents) {
    const filePath = path.join(dir, dirent.name);
    const stats = lstatOrNull(filePath);
    if (!stats) {
      continue;
    }
    if (stats.isSymbolicLink() || stats.isDirectory()) {
      reason = 'unsafe-layout';
      bytes += unsafeBytesUnder(filePath);
      continue;
    }
    bytes += stats.size;
    if (dirent.name.startsWith(PARTIAL_PREFIX)) {
      reason = 'partial';
    } else if (isPreviewOf(dirent.name, regularFileNames)) {
      previews.push({ dirent, stats });
    } else if (dirent.name === '.DS_Store') {
      others.push({ dirent, stats });
    } else if (dirent.name.startsWith('.')) {
      reason = 'unsafe-layout';
      others.push({ dirent, stats });
    } else {
      primaries.push({ dirent, stats });
    }
  }

  if (primaries.length !== 1) {
    reason = reason || 'unsafe-layout';
  }
  const primary = primaries.length === 1 ? primaries[0] : null;
  const preview = primary
    ? previews.find((p) => p.dirent.name === `${primary.dirent.name}${PREVIEW_SUFFIX}`)
    : null;
  if (previews.length > (preview ? 1 : 0)) {
    reason = reason || 'unsafe-layout';
  }

  const files = [primary, preview]
    .filter((item): item is { dirent: fs.Dirent; stats: fs.Stats } => !!item)
    .map((item) => identityOf(path.join(dir, item.dirent.name), item.stats));

  // The directory is only statted when it has no primary file, to keep the walk to one stat per file.
  const dirStats = primary ? null : lstatOrNull(dir);
  return {
    fileId,
    dir,
    bytes,
    lastUsedAt: primary ? primary.stats.mtimeMs : dirStats ? dirStats.mtimeMs : 0,
    structuralReason: reason,
    files,
  };
}

// Walks the files directory without following symlinks, in synchronous batches of INVENTORY_BATCH_MS.
export async function inventoryCache(root: string): Promise<InventoryEntry[]> {
  const entries: InventoryEntry[] = [];
  let batchStarted = Date.now();
  const yieldIfBatchIsLong = async () => {
    if (Date.now() - batchStarted >= INVENTORY_BATCH_MS) {
      await yieldToEventLoop();
      batchStarted = Date.now();
    }
  };

  for (const first of readDirents(root)) {
    const firstPath = path.join(root, first.name);
    if (!first.isDirectory() || !HEX_OR_BASE58_DIR.test(first.name)) {
      entries.push(unsafeLayoutEntry(firstPath, 'unsafe-layout'));
      continue;
    }
    for (const second of readDirents(firstPath)) {
      const secondPath = path.join(firstPath, second.name);
      if (!second.isDirectory() || !HEX_OR_BASE58_DIR.test(second.name)) {
        entries.push(unsafeLayoutEntry(secondPath, 'unsafe-layout'));
        continue;
      }
      for (const idDirent of readDirents(secondPath)) {
        await yieldIfBatchIsLong();
        const idDir = path.join(secondPath, idDirent.name);
        const fileId = idDirent.name;
        const placed = fileId.startsWith(first.name + second.name);
        if (idDirent.isDirectory() && placed && FILE_ID.test(fileId)) {
          entries.push(inspectFileDirectory(idDir, fileId));
        } else {
          entries.push(unsafeLayoutEntry(idDir, 'unsafe-layout'));
        }
      }
    }
  }
  return entries;
}
