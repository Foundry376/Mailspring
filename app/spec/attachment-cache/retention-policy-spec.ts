import {
  planCleanup,
  retentionLimits,
  DAY_MS,
  GIGABYTE,
  ProtectionReason,
} from '../../src/flux/attachment-cache/retention-policy';

const NOW = 100 * DAY_MS;

function entry(fileId: string, bytes: number, daysAgo: number) {
  return { fileId, bytes, lastUsedAt: NOW - daysAgo * DAY_MS };
}

const neverProtected = () => null;

describe('attachment cache retention policy', function () {
  it('clear-all makes every unprotected copy a candidate, oldest first', function () {
    const plan = planCleanup({
      entries: [entry('b', 20, 1), entry('a', 10, 5), entry('c', 30, 3)],
      protectionFor: neverProtected,
      now: NOW,
      limits: 'clear-all',
    });
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['a', 'c', 'b']);
    expect(plan.eligibleBytes).toBe(60);
    expect(plan.totalBytes).toBe(60);
  });

  it('never makes a protected copy a candidate and reports its bytes by reason', function () {
    const protectionFor = (e): ProtectionReason | null =>
      e.fileId === 'draft' ? 'draft' : e.fileId === 'open' ? 'leased' : null;
    const plan = planCleanup({
      entries: [entry('draft', 100, 90), entry('open', 50, 90), entry('old', 10, 90)],
      protectionFor,
      now: NOW,
      limits: 'clear-all',
    });
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['old']);
    expect(plan.protectedBytes).toBe(150);
    expect(plan.protectedByReason).toEqual({ draft: 100, leased: 50 });
    expect(plan.eligibleBytes).toBe(10);
  });

  it('treats a structurally unsafe entry as protected even without a live reference', function () {
    const plan = planCleanup({
      entries: [{ fileId: null, bytes: 7, lastUsedAt: 0, structuralReason: 'unsafe-layout' }],
      protectionFor: neverProtected,
      now: NOW,
      limits: 'clear-all',
    });
    expect(plan.candidates).toEqual([]);
    expect(plan.protectedByReason).toEqual({ 'unsafe-layout': 7 });
  });

  it('evicts everything older than the age limit regardless of total size', function () {
    const limits = retentionLimits({ maxGigabytes: 5, maxAgeDays: 30 });
    const plan = planCleanup({
      entries: [entry('stale', 1, 31), entry('fresh', 1, 29)],
      protectionFor: neverProtected,
      now: NOW,
      limits,
    });
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['stale']);
  });

  it('evicts least recently used copies first until the total fits the size limit', function () {
    const limits = { maxBytes: 100, maxAgeMs: Infinity };
    const plan = planCleanup({
      entries: [entry('newest', 40, 1), entry('oldest', 40, 9), entry('middle', 40, 5)],
      protectionFor: neverProtected,
      now: NOW,
      limits,
    });
    // 120 bytes total: removing the oldest (40) leaves 80, which fits.
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['oldest']);
  });

  it('keeps evicting past protected bytes only as far as eligible copies allow', function () {
    const limits = { maxBytes: 100, maxAgeMs: Infinity };
    const protectionFor = (e): ProtectionReason | null => (e.fileId === 'pinned' ? 'draft' : null);
    const plan = planCleanup({
      entries: [entry('pinned', 150, 50), entry('a', 30, 4), entry('b', 30, 3)],
      protectionFor,
      now: NOW,
      limits,
    });
    // Protected 150 bytes alone exceed the limit, so every eligible copy goes and the bound is soft.
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['a', 'b']);
    expect(plan.protectedBytes).toBe(150);
  });

  it('does not evict when the cache is within both limits', function () {
    const plan = planCleanup({
      entries: [entry('a', 10, 2), entry('b', 10, 3)],
      protectionFor: neverProtected,
      now: NOW,
      limits: { maxBytes: 5 * GIGABYTE, maxAgeMs: 30 * DAY_MS },
    });
    expect(plan.candidates).toEqual([]);
    expect(plan.eligibleBytes).toBe(20);
  });

  it('orders equal ages by file id so a pass is deterministic', function () {
    const plan = planCleanup({
      entries: [entry('z', 1, 2), entry('m', 1, 2), entry('a', 1, 2)],
      protectionFor: neverProtected,
      now: NOW,
      limits: 'clear-all',
    });
    expect(plan.candidates.map((c) => c.fileId)).toEqual(['a', 'm', 'z']);
  });
});
