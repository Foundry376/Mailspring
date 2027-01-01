export const DAY_MS = 24 * 60 * 60 * 1000;
export const GIGABYTE = 1000 * 1000 * 1000;

export interface RetentionSettings {
  enabled: boolean;
  maxGigabytes: number;
  maxAgeDays: number;
}

export const RETENTION_DEFAULTS = {
  enabled: false,
  maxGigabytes: 5,
  maxAgeDays: 30,
};

// Why a cached copy must stay on disk. The first matching reason is reported.
export type ProtectionReason =
  | 'temp-draft'
  | 'draft'
  | 'outgoing'
  | 'leased'
  | 'external'
  | 'unowned'
  | 'partial'
  | 'unsafe-layout';

export interface CacheEntry {
  // Lowercase file id, or null when the directory does not follow the cache layout.
  fileId: string | null;
  bytes: number;
  // Epoch ms of the last explicit use; ordering key for eviction.
  lastUsedAt: number;
  // Set by the inventory when the on-disk layout alone makes the copy unsafe to delete.
  structuralReason?: ProtectionReason;
}

export type CleanupLimits = 'clear-all' | { maxBytes: number; maxAgeMs: number };

export interface CleanupPlan<T extends CacheEntry = CacheEntry> {
  candidates: T[];
  totalBytes: number;
  eligibleBytes: number;
  protectedBytes: number;
  protectedByReason: Partial<Record<ProtectionReason, number>>;
}

export interface CleanupPlanInput<T extends CacheEntry> {
  entries: T[];
  protectionFor: (entry: T) => ProtectionReason | null;
  now: number;
  limits: CleanupLimits;
}

// Eviction ordering: copies older than the age limit always go; then the least recently used
// eligible copies go until the total fits the size limit. Protected copies count toward the total
// but are never candidates, so the size bound is soft when they exceed it.
export function planCleanup<T extends CacheEntry>({
  entries,
  protectionFor,
  now,
  limits,
}: CleanupPlanInput<T>): CleanupPlan<T> {
  const plan: CleanupPlan<T> = {
    candidates: [],
    totalBytes: 0,
    eligibleBytes: 0,
    protectedBytes: 0,
    protectedByReason: {},
  };
  const eligible: T[] = [];

  for (const entry of entries) {
    plan.totalBytes += entry.bytes;
    const reason = entry.structuralReason || protectionFor(entry);
    if (reason) {
      plan.protectedBytes += entry.bytes;
      plan.protectedByReason[reason] = (plan.protectedByReason[reason] || 0) + entry.bytes;
    } else {
      eligible.push(entry);
    }
  }

  eligible.sort(byLeastRecentlyUsed);
  plan.eligibleBytes = eligible.reduce((sum, entry) => sum + entry.bytes, 0);

  if (limits === 'clear-all') {
    plan.candidates = eligible;
    return plan;
  }

  const expired = eligible.filter((entry) => now - entry.lastUsedAt > limits.maxAgeMs);
  const expiredIds = new Set(expired);
  let remainingBytes = plan.totalBytes - expired.reduce((sum, entry) => sum + entry.bytes, 0);
  const overSize: T[] = [];
  for (const entry of eligible) {
    if (remainingBytes <= limits.maxBytes) {
      break;
    }
    if (expiredIds.has(entry)) {
      continue;
    }
    overSize.push(entry);
    remainingBytes -= entry.bytes;
  }

  const selected = new Set([...expired, ...overSize]);
  plan.candidates = eligible.filter((entry) => selected.has(entry));
  return plan;
}

function byLeastRecentlyUsed(a: CacheEntry, b: CacheEntry) {
  // Ties break on file id so the same cache always yields the same order.
  if (a.lastUsedAt !== b.lastUsedAt) {
    return a.lastUsedAt - b.lastUsedAt;
  }
  return (a.fileId || '').localeCompare(b.fileId || '');
}

export function retentionLimits(config: { maxGigabytes: number; maxAgeDays: number }): {
  maxBytes: number;
  maxAgeMs: number;
} {
  return {
    maxBytes: config.maxGigabytes * GIGABYTE,
    maxAgeMs: config.maxAgeDays * DAY_MS,
  };
}
