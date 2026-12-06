import { Thread } from '../../src/flux/models/thread';
import { Contact } from '../../src/flux/models/contact';
import FocusedContentStore from '../../src/flux/stores/focused-content-store';
import FocusedPerspectiveStore from '../../src/flux/stores/focused-perspective-store';
import WorkspaceStore from '../../src/flux/stores/workspace-store';
import { AccountStore } from '../../src/flux/stores/account-store';
import { DatabaseChangeRecord } from '../../src/flux/stores/database-change-record';
import * as Actions from '../../src/flux/actions';

const testThread = new Thread({ id: '123', accountId: TEST_ACCOUNT_ID });

describe('FocusedContentStore', function () {
  describe('onSetFocus', function () {
    it('should not trigger if the thread is already focused', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      spyOn(FocusedContentStore, 'triggerAfterAnimationFrame');
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      expect(FocusedContentStore.triggerAfterAnimationFrame).not.toHaveBeenCalled();
    });

    it('should not trigger if the focus is already null', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: null });
      spyOn(FocusedContentStore, 'triggerAfterAnimationFrame');
      FocusedContentStore._onFocus({ collection: 'thread', item: null });
      expect(FocusedContentStore.triggerAfterAnimationFrame).not.toHaveBeenCalled();
    });

    it('should trigger otherwise', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: null });
      spyOn(FocusedContentStore, 'triggerAfterAnimationFrame');
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      expect(FocusedContentStore.triggerAfterAnimationFrame).toHaveBeenCalled();
    });

    it('should remember whether the app moved the focus or the user chose the item', function () {
      const otherThread = new Thread({ id: '456', accountId: TEST_ACCOUNT_ID });
      FocusedContentStore._onFocus({ collection: 'thread', item: null });
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread, automatic: true });
      expect(FocusedContentStore.didFocusAutomatically('thread')).toBe(true);
      FocusedContentStore._onFocus({ collection: 'thread', item: otherThread });
      expect(FocusedContentStore.didFocusAutomatically('thread')).toBe(false);
    });

    it('should treat an item the app focused as chosen when it is focused again', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: null });
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread, automatic: true });
      spyOn(FocusedContentStore, 'triggerAfterAnimationFrame');
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      expect(FocusedContentStore.didFocusAutomatically('thread')).toBe(false);
      expect(FocusedContentStore.triggerAfterAnimationFrame).toHaveBeenCalled();
    });
  });

  describe('threadId', () =>
    it('should return the id of the focused thread', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      expect(FocusedContentStore.focusedId('thread')).toBe(testThread.id);
    }));

  describe('thread', () =>
    it('should return the focused thread object', function () {
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      expect(FocusedContentStore.focused('thread')).toBe(testThread);
    }));

  describe('when the layout changes from list to split', function () {
    const testContact = new Contact({ id: 'c1', accountId: TEST_ACCOUNT_ID, email: 'a@b.com' });
    let layout: string;
    let showingMail: boolean;

    beforeEach(function () {
      layout = 'list';
      spyOn(WorkspaceStore, 'layoutMode').andCallFake(() => layout);
      spyOn(FocusedPerspectiveStore, 'isShowingMail').andCallFake(() => showingMail);
      FocusedContentStore._resetInstanceVars();
      FocusedContentStore._onFocusKeyboard({ collection: 'thread', item: testThread });
      FocusedContentStore._onFocusKeyboard({ collection: 'contact', item: testContact });
      layout = 'split';
    });

    afterEach(function () {
      layout = 'list';
      FocusedContentStore._resetInstanceVars();
    });

    it('leaves the thread under the cursor unopened when another section takes over', function () {
      showingMail = false;
      FocusedContentStore._onWorkspaceChange();
      expect(FocusedContentStore.focused('thread')).toBeUndefined();
      expect(FocusedContentStore.keyboardCursor('thread')).toBe(testThread);
      expect(FocusedContentStore.focused('contact')).toBe(testContact);
    });

    it('opens the thread under the cursor when Mail turns on the reading pane', function () {
      showingMail = true;
      FocusedContentStore._onWorkspaceChange();
      expect(FocusedContentStore.focused('thread')).toBe(testThread);
    });
  });

  describe('when the focused thread goes away', function () {
    beforeEach(function () {
      FocusedContentStore._resetInstanceVars();
      FocusedContentStore._onFocus({ collection: 'thread', item: testThread });
      spyOn(Actions, 'setFocus');
    });

    afterEach(function () {
      FocusedContentStore._resetInstanceVars();
    });

    it('closes it through setFocus when it is deleted', function () {
      FocusedContentStore._onDataChange(
        new DatabaseChangeRecord({
          type: 'unpersist',
          objectClass: 'Thread',
          objects: [testThread],
          objectsRawJSON: [],
        })
      );
      expect(Actions.setFocus).toHaveBeenCalledWith({ collection: 'thread', item: null });
    });

    it('closes it through setFocus when its account is removed', function () {
      spyOn(AccountStore, 'accountForId').andReturn(null);
      FocusedContentStore._onAccountsChange();
      expect(Actions.setFocus).toHaveBeenCalledWith({ collection: 'thread', item: null });
    });
  });
});
