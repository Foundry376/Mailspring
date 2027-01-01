# Coordinate attachment eviction with sync processes

## Decision

Use a separate rollback-journal SQLite coordination database. Engine cache writers take shared read transactions; Electron takes an exclusive transaction for each bounded eviction batch. Require the running engines to acknowledge protocol version 1 and hold new engine launches until cleanup completes. If a sync writer prevents progress for 30 seconds, end the pass and release the launch barrier. Persist unobservable external-reader pins across restarts.

## Rationale and alternatives

Electron-only leases protect windows but cannot exclude native background publishers. File identity checks alone leave a check/unlink race. A separate SQLite database reuses supported libraries on all target platforms, permits concurrent native readers and releases OS locks on crashes. Directory/PID lock files require stale-owner recovery and can deadlock after crashes. Stopping all sync processes would interrupt active transfers. The trade-off is another local coordination file and skipped eviction while downloads are active. Whole-message fetches take the lock only when storing the body and attachments. Explicit attachment downloads hold it while streaming into a temporary file.

External apps can outlive Mailspring. Session-only pins would forget such readers on restart; a time-based expiry would guess their lifetime. Persistent pins are conservative and can keep the cache above its configured limit. They currently have no release UI.

## Consequences

The Electron and native changes ship together. An old or unresponsive engine refuses cleanup. The coordination database is separate from mail data and stores no messages. Cleanup changes only downloaded files, never server data or File/message metadata.

See [feature and validation notes](../attachment-cache.md).
