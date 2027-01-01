import { randomUUID } from 'crypto';
import fs from 'fs';
import * as Actions from '../actions';

// Lease requests are answered by the main window's cache authority. If it does not answer, the
// reader gives up instead of waiting forever, since nothing may read a copy it could not pin.
export const LEASE_GRANT_TIMEOUT_MS = 30 * 1000;

export type LeaseKind = 'transient' | 'external';

export interface FileLease {
  release(): void;
}

export class LeaseGrantTimeoutError extends Error {
  constructor() {
    super('Mailspring could not reserve this attachment for reading.');
    Object.setPrototypeOf(this, LeaseGrantTimeoutError.prototype);
    this.name = 'LeaseGrantTimeoutError';
  }
}

export const leaseOwnerId = randomUUID();

const pendingGrants = new Map<string, (leaseId: string) => void>();

// Grants go to every window, so only the window that asked acts on one.
Actions.attachmentLeaseGranted.listen(
  ({ requestId, ownerId, leaseId }: { requestId: string; ownerId: string; leaseId: string }) => {
    if (ownerId !== leaseOwnerId) {
      return;
    }
    const resolve = pendingGrants.get(requestId);
    if (!resolve) {
      // The request timed out first; drop the lease so it cannot pin the copy forever.
      Actions.attachmentLeaseReleased({ leaseId });
      return;
    }
    pendingGrants.delete(requestId);
    resolve(leaseId);
  }
);

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () =>
    Actions.attachmentLeasesReleasedForOwner({ ownerId: leaseOwnerId })
  );
}

// Keys are lowercase, like the cache directory names the authority inventories.
export function leaseKeyForFileId(fileId: string) {
  return fileId.toLowerCase();
}

// Holds the named copies against eviction until release() is called. A 'transient' lease ends
// with the window. External pins persist across restarts because the reader may outlive Mailspring.
export function holdFileLeases(
  fileIds: string[],
  kind: LeaseKind = 'transient'
): Promise<FileLease> {
  const keys = [...new Set(fileIds.map(leaseKeyForFileId))];
  if (keys.length === 0) {
    return Promise.resolve({ release() {} });
  }
  const requestId = randomUUID();
  return new Promise<FileLease>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingGrants.delete(requestId);
      reject(new LeaseGrantTimeoutError());
    }, LEASE_GRANT_TIMEOUT_MS);

    pendingGrants.set(requestId, (leaseId) => {
      clearTimeout(timer);
      let released = false;
      resolve({
        release() {
          if (released) {
            return;
          }
          released = true;
          Actions.attachmentLeaseReleased({ leaseId });
        },
      });
    });
    Actions.attachmentLeaseRequested({ requestId, ownerId: leaseOwnerId, fileIds: keys, kind });
  });
}

// Eviction ages copies by mtime, so an explicit use stamps the copy as recently used.
export function markUsed(filePath: string) {
  const now = new Date();
  return fs.promises.utimes(filePath, now, now).catch(() => {});
}

// Holds the leases of a mounted view. hold() resolves true once the new lease is granted and
// is the only point where the previous lease is released, so a copy stays pinned while the DOM
// still reads it. A grant that arrives after a newer hold() or release() is released at once.
export class HeldFileLeases {
  _lease: FileLease | null = null;
  _generation = 0;

  hold(fileIds: string[]): Promise<boolean> {
    const generation = ++this._generation;
    return holdFileLeases(fileIds).then(
      (lease) => {
        if (generation !== this._generation) {
          lease.release();
          return false;
        }
        const previous = this._lease;
        this._lease = lease;
        if (previous) {
          previous.release();
        }
        return true;
      },
      () => false
    );
  }

  release() {
    this._generation++;
    if (this._lease) {
      this._lease.release();
      this._lease = null;
    }
  }
}
