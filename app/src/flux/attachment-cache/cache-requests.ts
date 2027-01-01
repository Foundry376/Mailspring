import { randomUUID } from 'crypto';
import * as Actions from '../actions';
import { CacheRunMode, CacheRunReport, CacheRunStatus } from './cache-manager';

// Only acceptance is awaited. A pass runs as long as it needs, and its progress and cancellation go
// through the status, so no timer may give up on a pass that is still running.
export const CACHE_REQUEST_ACK_TIMEOUT_MS = 5 * 1000;

const pendingRuns = new Map<
  string,
  {
    ackTimer: ReturnType<typeof setTimeout>;
    resolve: (r: CacheRunReport) => void;
    reject: (e: Error) => void;
  }
>();

Actions.attachmentCacheAccepted.listen(({ requestId }: { requestId: string }) => {
  const pending = pendingRuns.get(requestId);
  if (pending) {
    clearTimeout(pending.ackTimer);
  }
});

Actions.attachmentCacheReported.listen(
  ({
    requestId,
    report,
    error,
  }: {
    requestId: string;
    report?: CacheRunReport;
    error?: string;
  }) => {
    const pending = pendingRuns.get(requestId);
    if (!pending) {
      return;
    }
    clearTimeout(pending.ackTimer);
    pendingRuns.delete(requestId);
    if (error) {
      pending.reject(new Error(error));
    } else {
      pending.resolve(report);
    }
  }
);

// Resolves with the pass's report when it ends, however long that takes. Rejects only when the
// authority never acknowledged the request, so the caller can ask the status what is running.
export function requestCacheRun(mode: CacheRunMode): Promise<CacheRunReport> {
  const requestId = randomUUID();
  return new Promise<CacheRunReport>((resolve, reject) => {
    const ackTimer = setTimeout(() => {
      if (pendingRuns.delete(requestId)) {
        reject(new Error('Mailspring did not start checking downloaded attachments.'));
      }
    }, CACHE_REQUEST_ACK_TIMEOUT_MS);
    pendingRuns.set(requestId, { ackTimer, resolve, reject });
    Actions.attachmentCacheRequested({ requestId, mode });
  });
}

export function requestCacheStatus() {
  Actions.attachmentCacheStatusRequested({});
}

// Stops the active pass after its current slice. The pass reports what it removed before stopping.
export function requestCacheCancel() {
  Actions.attachmentCacheCancelRequested({});
}

export function onCacheStatus(listener: (status: CacheRunStatus) => void): () => void {
  return Actions.attachmentCacheStatusChanged.listen(listener);
}
