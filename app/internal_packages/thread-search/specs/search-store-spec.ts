import { FocusedPerspectiveStore } from 'mailspring-exports';
import SearchStore from '../lib/search-store';
import SearchMailboxPerspective from '../lib/search-mailbox-perspective';

describe('SearchStore', function () {
  const inbox = { accountIds: ['a1'] } as any;

  afterEach(function () {
    (SearchStore as any)._isSearching = false;
  });

  it('stops searching when the user leaves a search before it completes', function () {
    (SearchStore as any)._isSearching = true;
    spyOn(FocusedPerspectiveStore, 'current').andReturn(inbox);
    (SearchStore as any)._onPerspectiveChanged();
    expect(SearchStore.isSearching()).toBe(false);
  });

  it('keeps searching when the focused perspective is a search', function () {
    (SearchStore as any)._isSearching = true;
    spyOn(FocusedPerspectiveStore, 'current').andReturn(
      new SearchMailboxPerspective(inbox, 'pineapple')
    );
    (SearchStore as any)._onPerspectiveChanged();
    expect(SearchStore.isSearching()).toBe(true);
  });
});
