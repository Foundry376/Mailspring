# Downloaded attachments

Mailspring can fetch missing attachments on demand. The optional retention policy and manual
Clear action manage local copies.

Automatic downloads remain enabled by default. Disabling them fetches body text and referenced
inline images and calendar invitations without storing ordinary attachment payloads. Explicit open, save and preview
requests acquire a MIME part with progress, retry and offline/server-missing errors. Forwarded drafts
keep links to missing attachments and download them when you send.

Retention is under General → Downloaded Attachments and remains disabled by default. When enabled,
its defaults are 5 GB and 30 days since last use. Clear removes all eligible downloaded copies.
Drafts, queued sends, active readers/downloads, external-reader pins, unknown layouts and copies
without a known server-backed owner are protected.
No server mutation or mail database reset is involved. Protected bytes can exceed the limits.

Cleanup uses short lock slices and yields between them. If sync holds the lock, it waits visibly
and resumes automatically. Cancel stops the wait, and a lock that stays busy for 30 seconds ends
the pass. Reopening Preferences retains run progress.
The draft protection query uses the existing partial index. A recent preview plan can be reused,
but each candidate still receives protection and file-identity checks before deletion.

## Validation

- Opt-in warm-cache benchmark:
  `ATTACHMENT_CACHE_BENCH=1 env -u ELECTRON_RUN_AS_NODE npm test -- --spec-file-pattern='cache-bench'`.
- Use an isolated profile and a Release engine for manual validation. Never point test runs at an
  existing production profile. The app and patched sync engine must ship together; legacy engines
  are refused by the cleanup capability check.

## Known limitations

- External pins persist without a release UI; unowned copies remain protected.
- File ownership is periodically refreshed; draft/send protection is refreshed inside each slice.
- New sync launches wait behind the active cleanup barrier. An explicit download can hold the cache
  lock while streaming; a busy writer can cause a cleanup pass to end early.
- Interrupted downloads can leave partial files protected from eviction. Windows may refuse to
  replace an attachment while another program has it open.
- With automatic downloads off, forwarded messages attached to incoming mail appear as `.eml`
  files. Decoded sizes may be estimates until download, and reconstructed plain-text parts may
  lose formatting hints such as `format=flowed`.

Before clearing an existing cache, inspect the removable/protected totals, retain permanent offline
copies elsewhere, and verify recovery of a cleared attachment. A server-deleted part cannot be recovered.
