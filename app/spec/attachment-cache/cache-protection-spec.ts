import { protectionReasonFor } from '../../src/flux/attachment-cache/cache-protection';
import { EMPTY_REFERENCES } from '../../src/flux/attachment-cache/cache-references';

const NOTHING_ACTIVE = { leased: new Set<string>(), external: new Set<string>() };

function refs(overrides: Partial<typeof EMPTY_REFERENCES> = {}) {
  return { ...EMPTY_REFERENCES, ...overrides };
}

function owned(id: string) {
  return new Map([[id, { ids: new Set([id]), owned: true }]]);
}

const copy = (fileId: string) => ({ fileId, bytes: 1, lastUsedAt: 0 });

describe('attachment cache protection', function () {
  it('keeps every draft-owned temp file, even when no draft references it', function () {
    expect(protectionReasonFor(copy('local-abc123'), refs(), NOTHING_ACTIVE)).toBe('temp-draft');
  });

  it('keeps a synced copy referenced by any draft, including an older draft with the original id', function () {
    const snapshot = refs({ draftFileIds: new Set(['abc123']), fileRows: owned('abc123') });
    expect(protectionReasonFor(copy('abc123'), snapshot, NOTHING_ACTIVE)).toBe('draft');
  });

  it('keeps a copy queued in an outgoing send', function () {
    const snapshot = refs({ outgoingFileIds: new Set(['abc123']), fileRows: owned('abc123') });
    expect(protectionReasonFor(copy('abc123'), snapshot, NOTHING_ACTIVE)).toBe('outgoing');
  });

  it('treats a copy without an owning File row or message as unowned', function () {
    expect(protectionReasonFor(copy('abc123'), refs(), NOTHING_ACTIVE)).toBe('unowned');
    const withoutMessage = refs({
      fileRows: new Map([['abc123', { ids: new Set(['abc123']), owned: false }]]),
    });
    expect(protectionReasonFor(copy('abc123'), withoutMessage, NOTHING_ACTIVE)).toBe('unowned');
  });

  it('treats ids that differ only by case as ambiguous and keeps them', function () {
    const ambiguous = refs({
      fileRows: new Map([['abc123', { ids: new Set(['AbC123', 'abc123']), owned: true }]]),
    });
    expect(protectionReasonFor(copy('abc123'), ambiguous, NOTHING_ACTIVE)).toBe('unowned');
  });

  it('keeps leased copies and copies handed to external apps', function () {
    const snapshot = refs({ fileRows: owned('abc123') });
    expect(
      protectionReasonFor(copy('abc123'), snapshot, {
        leased: new Set(['abc123']),
        external: new Set(),
      })
    ).toBe('leased');
    expect(
      protectionReasonFor(copy('abc123'), snapshot, {
        leased: new Set(),
        external: new Set(['abc123']),
      })
    ).toBe('external');
  });

  it('leaves an owned, unreferenced, idle copy eligible', function () {
    expect(
      protectionReasonFor(copy('abc123'), refs({ fileRows: owned('abc123') }), NOTHING_ACTIVE)
    ).toBeNull();
  });
});
