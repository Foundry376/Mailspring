import * as Actions from '../actions';
import { LeaseRegistry } from './lease-registry';
import { AttachmentCacheManager, CacheRunMode, CacheRunStatus } from './cache-manager';
import { RetentionSettings } from './retention-policy';
import { loadReferenceSnapshot, loadLiveFileReferences } from './cache-references';
import { acquireEngineBarrier } from './engine-barrier';
import { DeletionTiming } from './cache-deleter';

export const RETENTION_FIRST_RUN_MS = 60 * 1000;
export const RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface CacheAuthorityOptions {
  root: string;
  retentionSettings: () => RetentionSettings;
  now?: () => number;
  loadReferences?: () => ReturnType<typeof loadReferenceSnapshot>;
  loadLiveReferences?: typeof loadLiveFileReferences;
  // Sits outside the cache root so the inventory never sees it.
  externalPinsPath?: string;
  acquireWriterLock?: (root: string) => (() => void) | null;
  deletionTiming?: DeletionTiming;
}

// Installed once, in the main window, which already owns the sync bridge. Every window's lease
// and cache request reaches this single registry, and it is the only place cache copies are removed.
export class AttachmentCacheAuthority {
  registry: LeaseRegistry;
  manager: AttachmentCacheManager;
  _unlisteners: Array<() => void> = [];
  _retentionTimer: ReturnType<typeof setTimeout> | undefined;
  _nextRetentionCheckAt: number | undefined;

  constructor(options: CacheAuthorityOptions) {
    this.registry = new LeaseRegistry({ pinsPath: options.externalPinsPath });
    this.manager = new AttachmentCacheManager({
      root: options.root,
      registry: this.registry,
      now: options.now || (() => Date.now()),
      loadReferences: options.loadReferences || loadReferenceSnapshot,
      loadLiveReferences:
        options.loadLiveReferences || options.loadReferences || loadLiveFileReferences,
      retentionSettings: options.retentionSettings,
      coordinateWriters: options.loadReferences ? undefined : acquireEngineBarrier,
      onEvicted: (fileIds) => Actions.attachmentCacheEvicted({ fileIds }),
      acquireWriterLock: options.acquireWriterLock,
      deletionTiming: options.deletionTiming,
    });
    this._listen();
  }

  // Retention runs shortly after start and then periodically; it does nothing while disabled.
  scheduleRetention(delay = RETENTION_FIRST_RUN_MS) {
    clearTimeout(this._retentionTimer);
    this._nextRetentionCheckAt = Date.now() + delay;
    this._retentionTimer = setTimeout(() => {
      this.scheduleRetention(RETENTION_INTERVAL_MS);
      if (this.manager.deps.retentionSettings().enabled) {
        this.manager.run('retention').catch((err) => AppEnv.reportError(err));
      }
    }, delay);
    this._publishStatus(this.manager.getStatus());
  }

  dispose() {
    this._unlisteners.forEach((unlisten) => unlisten());
    clearTimeout(this._retentionTimer);
    this._unlisteners = [];
  }

  _publishStatus = (status: CacheRunStatus) => {
    Actions.attachmentCacheStatusChanged({
      ...status,
      nextRetentionCheckAt: this._nextRetentionCheckAt,
    });
  };

  _listen() {
    const onLeaseRequested = ({
      requestId,
      ownerId,
      fileIds,
      kind,
    }: {
      requestId: string;
      ownerId: string;
      fileIds: string[];
      kind: string;
    }) => {
      this.registry
        .acquire({ ownerId, fileIds, kind: kind === 'external' ? 'external' : 'transient' })
        .then((leaseId) => Actions.attachmentLeaseGranted({ requestId, ownerId, leaseId }));
    };
    const onLeaseReleased = ({ leaseId }: { leaseId: string }) => this.registry.release(leaseId);
    const onOwnerReleased = ({ ownerId }: { ownerId: string }) =>
      this.registry.releaseOwner(ownerId);
    const onCacheRequested = ({ requestId, mode }: { requestId: string; mode: CacheRunMode }) => {
      Actions.attachmentCacheAccepted({ requestId });
      this.manager
        .run(mode)
        .then((report) => Actions.attachmentCacheReported({ requestId, report }))
        .catch((err: Error) =>
          Actions.attachmentCacheReported({ requestId, error: err.message || String(err) })
        );
    };
    const onStatusRequested = () => this._publishStatus(this.manager.getStatus());
    const onCancelRequested = () => {
      this.manager.cancel();
    };

    this._unlisteners = [
      Actions.attachmentLeaseRequested.listen(onLeaseRequested),
      Actions.attachmentLeaseReleased.listen(onLeaseReleased),
      Actions.attachmentLeasesReleasedForOwner.listen(onOwnerReleased),
      Actions.attachmentCacheRequested.listen(onCacheRequested),
      Actions.attachmentCacheStatusRequested.listen(onStatusRequested),
      Actions.attachmentCacheCancelRequested.listen(onCancelRequested),
      this.manager.onStatusChanged(this._publishStatus),
    ];
  }
}
