import { randomUUID } from 'crypto';
import { inventoryCache, InventoryEntry } from './cache-inventory';
import { deleteCacheEntries, DeletionResult, DeletionSkip, DeletionTiming } from './cache-deleter';
import { LeaseRegistry } from './lease-registry';
import { ReferenceSnapshot, LiveFileReferences } from './cache-references';
import { protectionReasonFor, ActiveUse } from './cache-protection';
import {
  planCleanup,
  retentionLimits,
  ProtectionReason,
  CleanupLimits,
  RetentionSettings,
} from './retention-policy';

// `preview` changes nothing and totals every copy the Clear action would remove.
// `clear` removes every eligible copy. `retention` applies the configured limits and does
// nothing unless retention is enabled.
export type CacheRunMode = 'preview' | 'clear' | 'retention';
export type CacheDeletionMode = 'clear' | 'retention';

export interface CacheRunReport {
  mode: CacheRunMode;
  retentionEnabled: boolean;
  totalBytes: number;
  eligibleBytes: number;
  protectedBytes: number;
  protectedByReason: Partial<Record<ProtectionReason, number>>;
  candidateCount: number;
  processedCount: number;
  reclaimedBytes: number;
  deletedCount: number;
  skipped: DeletionSkip[];
  // Why a deletion ended before every candidate was decided. Null when it ran to the end.
  stopped: 'cancelled' | 'error' | null;
  error?: string;
}

export interface ActiveCacheRun {
  runId: string;
  mode: CacheDeletionMode;
  // 'waiting' means sync holds the writer lock; the pass resumes by itself or ends on cancel.
  phase: 'planning' | 'deleting' | 'waiting' | 'cancelling';
  candidateCount: number;
  processedCount: number;
  reclaimedBytes: number;
  deletedCount: number;
  skippedCount: number;
}

// Status is sent to every window on each slice, so a finished pass keeps its counts, not its list.
export type CacheRunSummary = Omit<CacheRunReport, 'skipped'> & { skippedCount: number };

// Owned by the authority. Windows only read copies of it, so a reopened window shows the same run.
export interface CacheRunStatus {
  // Added by the authority when it has scheduled an automatic retention check.
  nextRetentionCheckAt?: number;
  measuring: boolean;
  run: ActiveCacheRun | null;
  // Plan of the latest preview, or of the active run. Null while unknown or after a run ends.
  report: CacheRunReport | null;
  // Final summary of the latest finished deletion, kept for the rest of the session.
  lastRun: CacheRunSummary | null;
}

function summarize({ skipped, ...report }: CacheRunReport): CacheRunSummary {
  return { ...report, skippedCount: skipped.length };
}

// Full File-table reads are expensive, so ownership is reloaded at most this often during a run.
export const OWNERSHIP_REFRESH_MS = 5 * 60 * 1000;
// A preview's plan is kept this long for a Clear that follows it. Inventorying every copy is the
// expensive part of a pass; each kept candidate is still rechecked before removal.
export const PLAN_REUSE_MS = 2 * 60 * 1000;

export interface CacheManagerDependencies {
  root: string;
  registry: LeaseRegistry;
  now: () => number;
  // Rejects when references cannot be read. A pass must never delete against a guessed snapshot.
  loadReferences: () => Promise<ReferenceSnapshot>;
  // Drafts and queued sends, re-read inside the writer lock before every slice.
  loadLiveReferences?: () => Promise<LiveFileReferences>;
  retentionSettings: () => RetentionSettings;
  coordinateWriters?: () => Promise<() => void>;
  onEvicted?: (fileIds: string[]) => void;
  acquireWriterLock?: (root: string) => (() => void) | null;
  deletionTiming?: DeletionTiming;
  ownershipRefreshMs?: number;
  planReuseMs?: number;
}

interface ActivePass {
  runId: string;
  mode: CacheDeletionMode;
  cancelled: boolean;
  // Ends the current pause early, so cancelling does not wait for a retry or yield timer.
  wake: (() => void) | null;
  // Resolves once the inventory and plan exist, so previews can answer without a second scan.
  plan: Promise<CacheRunReport>;
  done: Promise<CacheRunReport>;
}

type PlanResult = { report: CacheRunReport; candidates: InventoryEntry[] };

interface KeptPlan extends PlanResult {
  timer: ReturnType<typeof setTimeout>;
}

// One deletion pass at a time, and only one copy of each request: a clear joins a clear
// already running and queues behind a retention pass, instead of starting a second deletion.
// Previews never wait for a deletion; they answer from the plan the deletion already made.
export class AttachmentCacheManager {
  deps: CacheManagerDependencies;
  _status: CacheRunStatus = { measuring: false, run: null, report: null, lastRun: null };
  _listeners = new Set<(status: CacheRunStatus) => void>();
  _active: ActivePass | null = null;
  _preview: Promise<CacheRunReport> | null = null;
  _pendingClear: Promise<CacheRunReport> | null = null;
  _pendingClearCancelled = false;
  _ownership: ReferenceSnapshot | null = null;
  _ownershipAt = 0;
  _keptPlan: KeptPlan | null = null;
  // Counts started deletions, so a plan measured before one started is never kept after it.
  _deletionsStarted = 0;

  constructor(deps: CacheManagerDependencies) {
    this.deps = deps;
  }

  onStatusChanged(listener: (status: CacheRunStatus) => void): () => void {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  getStatus(): CacheRunStatus {
    return { ...this._status };
  }

  run(mode: CacheRunMode): Promise<CacheRunReport> {
    if (mode === 'preview' || (mode === 'retention' && !this.deps.retentionSettings().enabled)) {
      return this._measureOnly(mode);
    }
    if (this._pendingClear) {
      return this._pendingClear;
    }
    const active = this._active;
    if (!active) {
      return this._startDeletion(mode);
    }
    if (mode === 'retention' || active.mode === 'clear') {
      return active.done;
    }
    return this._queueClear(active);
  }

  // Stops the active deletion now, or at its next slice boundary. Copies already removed stay removed.
  cancel(): boolean {
    if (this._pendingClear) {
      this._pendingClearCancelled = true;
    }
    const active = this._active;
    if (!active) {
      return false;
    }
    this._stop(active);
    return true;
  }

  _stop(pass: ActivePass) {
    pass.cancelled = true;
    pass.wake?.();
    if (this._status.run) {
      this._setStatus({ run: { ...this._status.run, phase: 'cancelling' } });
    }
  }

  _setRunPhase(pass: ActivePass, phase: 'deleting' | 'waiting') {
    const run = this._status.run;
    if (this._active !== pass || !run || pass.cancelled || run.phase === phase) {
      return;
    }
    this._setStatus({ run: { ...run, phase } });
  }

  _pause(pass: ActivePass, ms: number): Promise<void> {
    if (pass.cancelled) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        pass.wake = null;
        resolve();
      };
      const timer = setTimeout(finish, ms);
      pass.wake = finish;
    });
  }

  _setStatus(patch: Partial<CacheRunStatus>) {
    this._status = { ...this._status, ...patch };
    const snapshot = this.getStatus();
    this._listeners.forEach((listener) => listener(snapshot));
  }

  _measureOnly(mode: CacheRunMode): Promise<CacheRunReport> {
    const active = this._active;
    if (active) {
      return active.plan.then((report) => ({ ...report }));
    }
    if (mode !== 'preview') {
      return this._measure(mode);
    }
    if (!this._preview) {
      const pass = this._measure('preview');
      this._preview = pass;
      const clear = () => {
        if (this._preview === pass) this._preview = null;
      };
      pass.then(clear, clear);
    }
    return this._preview;
  }

  async _measure(mode: CacheRunMode): Promise<CacheRunReport> {
    this._setStatus({ measuring: true });
    const deletionsBefore = this._deletionsStarted;
    try {
      const planned = await this._plan(mode);
      if (mode === 'preview' && deletionsBefore === this._deletionsStarted) {
        this._keepPlan(planned);
      }
      if (mode === 'preview' && !this._active) {
        this._setStatus({ report: planned.report });
      }
      return planned.report;
    } finally {
      this._setStatus({ measuring: false });
    }
  }

  _keepPlan(planned: PlanResult) {
    this._dropKeptPlan();
    const timer = setTimeout(() => this._dropKeptPlan(), this.deps.planReuseMs ?? PLAN_REUSE_MS);
    this._keptPlan = { ...planned, timer };
  }

  _dropKeptPlan() {
    if (this._keptPlan) {
      clearTimeout(this._keptPlan.timer);
    }
    this._keptPlan = null;
  }

  // Only a Clear reuses a kept plan, and only before any deletion has changed the cache.
  _takeKeptPlan(mode: CacheDeletionMode): PlanResult | null {
    const kept = this._keptPlan;
    this._dropKeptPlan();
    if (!kept || mode !== 'clear') {
      return null;
    }
    return { candidates: kept.candidates, report: { ...kept.report, mode } };
  }

  async _plan(mode: CacheRunMode): Promise<PlanResult> {
    const { deps } = this;
    if (deps.registry.pinsUnreadable()) {
      throw new Error('Saved external-reader pins could not be read, so cleanup is paused.');
    }
    const settings = deps.retentionSettings();
    const limits: CleanupLimits =
      mode === 'retention' && settings.enabled ? retentionLimits(settings) : 'clear-all';

    const entries = await inventoryCache(deps.root);
    const refs = await deps.loadReferences();
    this._ownership = refs;
    this._ownershipAt = Date.now();
    const plan = planCleanup({
      entries,
      protectionFor: (entry) => protectionReasonFor(entry, refs, this._activeUse()),
      now: deps.now(),
      limits,
    });
    const report: CacheRunReport = {
      mode,
      retentionEnabled: settings.enabled,
      totalBytes: plan.totalBytes,
      eligibleBytes: plan.eligibleBytes,
      protectedBytes: plan.protectedBytes,
      protectedByReason: plan.protectedByReason,
      candidateCount: plan.candidates.length,
      processedCount: 0,
      reclaimedBytes: 0,
      deletedCount: 0,
      skipped: [],
      stopped: null,
    };
    return { report, candidates: plan.candidates };
  }

  _startDeletion(mode: CacheDeletionMode): Promise<CacheRunReport> {
    this._deletionsStarted++;
    let resolvePlan!: (report: CacheRunReport) => void;
    let rejectPlan!: (error: unknown) => void;
    const plan = new Promise<CacheRunReport>((resolve, reject) => {
      resolvePlan = resolve;
      rejectPlan = reject;
    });
    plan.catch(() => {});
    const pass: ActivePass = {
      runId: randomUUID(),
      mode,
      cancelled: false,
      wake: null,
      plan,
      done: null,
    };
    this._active = pass;
    pass.done = Promise.resolve().then(() => this._runDeletion(pass, resolvePlan, rejectPlan));
    return pass.done;
  }

  async _runDeletion(
    pass: ActivePass,
    resolvePlan: (report: CacheRunReport) => void,
    rejectPlan: (error: unknown) => void
  ): Promise<CacheRunReport> {
    const { deps } = this;
    let releaseBarrier = () => {};
    let report: CacheRunReport | null = null;
    try {
      const run: ActiveCacheRun = {
        runId: pass.runId,
        mode: pass.mode,
        phase: pass.cancelled ? 'cancelling' : 'planning',
        candidateCount: 0,
        processedCount: 0,
        reclaimedBytes: 0,
        deletedCount: 0,
        skippedCount: 0,
      };
      this._setStatus({ run });
      let planned: PlanResult;
      try {
        planned = this._takeKeptPlan(pass.mode) ?? (await this._plan(pass.mode));
      } catch (error) {
        rejectPlan(error);
        throw error;
      }
      resolvePlan(planned.report);
      this._setStatus({
        report: planned.report,
        run: {
          ...run,
          phase: pass.cancelled ? 'cancelling' : 'deleting',
          candidateCount: planned.candidates.length,
        },
      });

      let deletion: DeletionResult = {
        processed: 0,
        reclaimedBytes: 0,
        deletedFileIds: [],
        skipped: [],
        stopped: 'cancelled',
      };
      if (!pass.cancelled) {
        if (deps.coordinateWriters) {
          releaseBarrier = await deps.coordinateWriters();
        }
        deletion = await this._deleteFrom(pass, planned.candidates);
      }
      if (deletion.deletedFileIds.length > 0 && deps.onEvicted) {
        deps.onEvicted(deletion.deletedFileIds);
      }
      report = {
        ...planned.report,
        processedCount: deletion.processed,
        reclaimedBytes: deletion.reclaimedBytes,
        deletedCount: deletion.deletedFileIds.length,
        skipped: deletion.skipped,
        stopped: deletion.stopped,
        ...(deletion.error !== undefined ? { error: deletion.error } : {}),
      };
      return report;
    } finally {
      releaseBarrier();
      this._dropKeptPlan();
      if (this._active === pass) {
        this._active = null;
      }
      this._setStatus({
        run: null,
        report: null,
        lastRun: report ? summarize(report) : this._status.lastRun,
      });
    }
  }

  _deleteFrom(pass: ActivePass, candidates: InventoryEntry[]): Promise<DeletionResult> {
    const { deps } = this;
    return deleteCacheEntries({
      root: deps.root,
      candidates,
      registry: deps.registry,
      acquireWriterLock: deps.acquireWriterLock,
      ...deps.deletionTiming,
      isCancelled: () => pass.cancelled,
      waitFor: (ms) => this._pause(pass, ms),
      onWaiting: (waiting) => this._setRunPhase(pass, waiting ? 'waiting' : 'deleting'),
      ownershipIsStale: () => this._ownershipIsStale(),
      reloadOwnership: () => this._reloadOwnership(),
      refreshProtection: async () => {
        const live = await (deps.loadLiveReferences || deps.loadReferences)();
        const current: ReferenceSnapshot = { ...this._ownership, ...live };
        return (entry) => protectionReasonFor(entry, current, this._activeUse());
      },
      onProgress: (progress) => {
        const run = this._status.run;
        if (this._active === pass && run) {
          this._setStatus({
            run: {
              ...run,
              processedCount: progress.processed,
              reclaimedBytes: progress.reclaimedBytes,
              deletedCount: progress.deletedCount,
              skippedCount: progress.skippedCount,
            },
          });
        }
      },
    });
  }

  // Checked while the writer lock is held, so it only reads the clock.
  _ownershipIsStale(): boolean {
    const maxAge = this.deps.ownershipRefreshMs ?? OWNERSHIP_REFRESH_MS;
    return !this._ownership || Date.now() - this._ownershipAt >= maxAge;
  }

  // Runs with the writer lock released, so a full File-table read never stalls sync readers.
  async _reloadOwnership() {
    this._ownership = await this.deps.loadReferences();
    this._ownershipAt = Date.now();
  }

  // A clear asked for while retention runs stops the retention pass, then runs as a clear.
  _queueClear(retention: ActivePass): Promise<CacheRunReport> {
    this._stop(retention);
    if (!this._pendingClear) {
      this._pendingClearCancelled = false;
      const start = (report: CacheRunReport) => {
        this._pendingClear = null;
        return this._pendingClearCancelled ? report : this._startDeletion('clear');
      };
      const startAfterFailure = (error: unknown) => {
        this._pendingClear = null;
        if (this._pendingClearCancelled) throw error;
        return this._startDeletion('clear');
      };
      this._pendingClear = retention.done.then(start, startAfterFailure);
    }
    return this._pendingClear;
  }

  _activeUse(): ActiveUse {
    return {
      leased: this.deps.registry.leasedFileIds(),
      external: this.deps.registry.externalFileIds(),
    };
  }
}
