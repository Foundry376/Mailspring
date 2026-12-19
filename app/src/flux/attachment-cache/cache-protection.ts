import { localized } from '../../intl';
import { isTempId } from '../models/utils';
import { CacheEntry, ProtectionReason } from './retention-policy';
import { ReferenceSnapshot } from './cache-references';

export interface ActiveUse {
  // Leased by a download, reader or inline view in some window.
  leased: Set<string>;
  // Handed to an external reader whose close cannot be observed.
  external: Set<string>;
}

// Pure: decides whether one cache entry may be removed. Draft-owned temp files are never cache
// copies, so they are always kept, even when their draft is gone.
export function protectionReasonFor(
  entry: CacheEntry,
  refs: ReferenceSnapshot,
  active: ActiveUse
): ProtectionReason | null {
  if (entry.structuralReason) {
    return entry.structuralReason;
  }
  const key = entry.fileId;
  if (!key) {
    return 'unsafe-layout';
  }
  if (isTempId(key)) {
    return 'temp-draft';
  }
  if (refs.draftFileIds.has(key)) {
    return 'draft';
  }
  if (refs.outgoingFileIds.has(key)) {
    return 'outgoing';
  }
  const row = refs.fileRows.get(key);
  if (!row || row.ids.size !== 1 || !row.owned) {
    return 'unowned';
  }
  if (active.leased.has(key)) {
    return 'leased';
  }
  if (active.external.has(key)) {
    return 'external';
  }
  return null;
}

export function protectionLabel(reason: ProtectionReason) {
  const labels: Record<ProtectionReason, string> = {
    'temp-draft': localized('in a draft you are writing'),
    draft: localized('attached to a draft'),
    outgoing: localized('queued to send'),
    leased: localized('open or downloading now'),
    external: localized('opened in another app'),
    unowned: localized('no message owns this copy'),
    partial: localized('still being written'),
    'unsafe-layout': localized('unrecognised folder layout'),
  };
  return labels[reason];
}
