import { cacheSectionView } from '../../internal_packages/preferences/lib/tabs/attachment-cache-section';
import type {
  CacheRunReport,
  CacheRunStatus,
  CacheRunSummary,
} from '../../src/flux/attachment-cache/cache-manager';

const report = (overrides: Partial<CacheRunReport> = {}): CacheRunReport => ({
  mode: 'preview',
  retentionEnabled: false,
  totalBytes: 1000,
  eligibleBytes: 800,
  protectedBytes: 200,
  protectedByReason: { draft: 200 },
  candidateCount: 4,
  processedCount: 0,
  reclaimedBytes: 0,
  deletedCount: 0,
  skipped: [],
  stopped: null,
  ...overrides,
});

const summary = (overrides: Partial<CacheRunReport> = {}): CacheRunSummary => {
  const { skipped, ...rest } = report(overrides);
  return { ...rest, skippedCount: skipped.length };
};

const status = (overrides: Partial<CacheRunStatus> = {}): CacheRunStatus => ({
  measuring: false,
  run: null,
  report: null,
  lastRun: null,
  ...overrides,
});

describe('attachment cache preferences view', function () {
  it('keeps Clear disabled until the numbers are known', function () {
    expect(cacheSectionView(null).canClear).toBe(false);
    expect(cacheSectionView(status({ measuring: true, report: report() })).canClear).toBe(false);
    expect(cacheSectionView(status({ report: report({ eligibleBytes: 0 }) })).canClear).toBe(false);
    expect(cacheSectionView(status({ report: report() })).canClear).toBe(true);
  });

  it('disables Clear while a pass is running and shows live progress and a cancel button', function () {
    const view = cacheSectionView(
      status({
        report: report(),
        run: {
          runId: 'r1',
          mode: 'clear',
          phase: 'deleting',
          candidateCount: 40,
          processedCount: 12,
          reclaimedBytes: 3000,
          deletedCount: 10,
          skippedCount: 2,
        },
      })
    );
    expect(view.canClear).toBe(false);
    expect(view.canCancel).toBe(true);
    expect(view.progress).toContain('12');
    expect(view.progress).toContain('40');
  });

  it('says a pass is waiting for sync and keeps Cancel available while it waits', function () {
    const view = cacheSectionView(
      status({
        report: report(),
        run: {
          runId: 'r1',
          mode: 'clear',
          phase: 'waiting',
          candidateCount: 40,
          processedCount: 12,
          reclaimedBytes: 3000,
          deletedCount: 10,
          skippedCount: 2,
        },
      })
    );
    expect(view.canClear).toBe(false);
    expect(view.canCancel).toBe(true);
    expect(view.progress).toMatch(/Waiting for sync/);
    expect(view.progress).toContain('12');
  });

  it('shows a stopping message and no cancel button once cancel is requested', function () {
    const view = cacheSectionView(
      status({
        report: report(),
        run: {
          runId: 'r1',
          mode: 'clear',
          phase: 'cancelling',
          candidateCount: 40,
          processedCount: 12,
          reclaimedBytes: 3000,
          deletedCount: 10,
          skippedCount: 2,
        },
      })
    );
    expect(view.canCancel).toBe(false);
    expect(view.canClear).toBe(false);
    expect(view.progress).toMatch(/Stopping/);
  });

  it('summarises the last finished pass even after the window was reopened', function () {
    const view = cacheSectionView(
      status({ lastRun: summary({ mode: 'clear', stopped: 'cancelled', reclaimedBytes: 500 }) })
    );
    expect(view.progress).toBeNull();
    expect(view.summary).toMatch(/Stopped/);
  });
});
