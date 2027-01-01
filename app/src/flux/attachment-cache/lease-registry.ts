import { randomUUID } from 'crypto';
import fs from 'fs';

// `transient` leases end when their owner releases them or its window closes. `external` leases
// stand in for readers whose end cannot be observed (an app opened by shell.openPath, an MCP
// client holding a path); persisted pins also survive app restarts.
export type LeaseKind = 'transient' | 'external';

interface Lease {
  ownerId: string;
  kind: LeaseKind;
  fileIds: string[];
}

// The single in-memory record of who is reading or writing a cached copy. Lives only in the
// authority window, so every lease from every window is checked against the same state.
// A file being deleted cannot be leased; a lease for it waits until the deletion has finished.
// External pins are persisted to `pinsPath` so they survive a quit. A pin restored at launch has
// no reader we can observe, so it is kept until its copy is removed by other means; its lifetime
// is never guessed. If the saved pins cannot be read, every deletion is refused until a restart
// finds a readable file, since the protected set is unknown.
export const RESTORED_PIN_OWNER = 'restored-external-pins';

export class LeaseRegistry {
  _leases = new Map<string, Lease>();
  _deleting = new Map<string, Promise<void>>();
  _finishDeletion = new Map<string, () => void>();
  _pinsPath: string | null;
  _pinsUnreadable = false;

  constructor(options: { pinsPath?: string } = {}) {
    this._pinsPath = options.pinsPath || null;
    if (this._pinsPath) {
      this._restoreExternalPins();
    }
  }

  // True when the pins file could not be read or written; deletion is refused until restart.
  pinsUnreadable(): boolean {
    return this._pinsUnreadable;
  }

  _restoreExternalPins() {
    let saved: unknown;
    try {
      saved = JSON.parse(fs.readFileSync(this._pinsPath, 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this._pinsUnreadable = true;
      }
      return;
    }
    if (!Array.isArray(saved) || !saved.every((id) => typeof id === 'string')) {
      this._pinsUnreadable = true;
      return;
    }
    for (const fileId of saved as string[]) {
      this._leases.set(randomUUID(), {
        ownerId: RESTORED_PIN_OWNER,
        kind: 'external',
        fileIds: [fileId.toLowerCase()],
      });
    }
  }

  // Writes to a temporary file and renames it, so a crash leaves either the old or the new set.
  _persistExternalPins() {
    // Overwriting unreadable pins would forget copies a previous session may still have open.
    if (!this._pinsPath || this._pinsUnreadable) {
      return;
    }
    const ids = [...this.externalFileIds()].sort();
    const tmpPath = `${this._pinsPath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(ids));
      fs.renameSync(tmpPath, this._pinsPath);
    } catch (err) {
      this._pinsUnreadable = true;
    }
  }

  async acquire({
    ownerId,
    fileIds,
    kind = 'transient',
  }: {
    ownerId: string;
    fileIds: string[];
    kind?: LeaseKind;
  }): Promise<string> {
    const ids = [...new Set(fileIds)];
    while (ids.some((id) => this._deleting.has(id))) {
      await Promise.all(ids.map((id) => this._deleting.get(id)).filter(Boolean));
    }
    const leaseId = randomUUID();
    this._leases.set(leaseId, { ownerId, kind, fileIds: ids });
    if (kind === 'external') {
      this._persistExternalPins();
    }
    return leaseId;
  }

  release(leaseId: string) {
    const lease = this._leases.get(leaseId);
    this._leases.delete(leaseId);
    if (lease && lease.kind === 'external') {
      this._persistExternalPins();
    }
  }

  // Window closed: its transient leases end. External leases outlive the window that opened them.
  releaseOwner(ownerId: string) {
    for (const [leaseId, lease] of this._leases) {
      if (lease.ownerId === ownerId && lease.kind === 'transient') {
        this._leases.delete(leaseId);
      }
    }
  }

  leasedFileIds(): Set<string> {
    return this._idsWhere((lease) => lease.kind === 'transient');
  }

  externalFileIds(): Set<string> {
    return this._idsWhere((lease) => lease.kind === 'external');
  }

  isLeased(fileId: string) {
    return this._idsWhere(() => true).has(fileId);
  }

  // Returns false when a lease or another deletion holds the file; the caller must skip it.
  beginDelete(fileId: string): boolean {
    if (this._deleting.has(fileId) || this.isLeased(fileId)) {
      return false;
    }
    let finish: () => void;
    this._deleting.set(
      fileId,
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    this._finishDeletion.set(fileId, finish);
    return true;
  }

  endDelete(fileId: string) {
    const finish = this._finishDeletion.get(fileId);
    this._deleting.delete(fileId);
    this._finishDeletion.delete(fileId);
    if (finish) {
      finish();
    }
  }

  _idsWhere(predicate: (lease: Lease) => boolean): Set<string> {
    const ids = new Set<string>();
    for (const lease of this._leases.values()) {
      if (predicate(lease)) {
        lease.fileIds.forEach((id) => ids.add(id));
      }
    }
    return ids;
  }
}
