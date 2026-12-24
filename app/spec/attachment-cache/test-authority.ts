import { AttachmentCacheAuthority } from '../../src/flux/attachment-cache/cache-authority';
import { referencesFor } from './cache-fixtures';

// Specs stand in for the main window's cache authority: reader leases are granted by it.
export function installTestCacheAuthority(root: string) {
  return new AttachmentCacheAuthority({
    root,
    retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
    loadReferences: () => Promise.resolve(referencesFor([])),
  });
}
