import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import {
  Account,
  AccountStore,
  Actions,
  Contact,
  ContactStore,
  FocusedContentStore,
  WorkspaceStore,
} from 'mailspring-exports';
import {
  Store,
  contactsForRemovedSuggestions,
  foundInMailPerspective,
  removedSuggestionsPerspective,
} from '../lib/Store';
import { ContactDetailToolbar } from '../lib/ContactDetailToolbar';
import { ContactListContextMenu } from '../lib/ContactListContextMenu';
import { ContactPerspectivesList } from '../lib/ContactPerspectivesList';
import { FoundInMailEnabledBar } from '../lib/FoundInMailEnabledBar';
import { onShowContacts } from '../lib/main';

const work = new Account({ id: 'work', label: 'Work' } as any);
const foundInMail = foundInMailPerspective(work);
const allContacts = { type: 'all' as const, accountId: work.id, label: 'Contacts' };

const found = (email: string, name = email) =>
  new Contact({ id: `mail-${email}`, accountId: work.id, email, name, source: 'mail' } as any);
const inBook = (email: string, name: string) =>
  new Contact({ id: `book-${email}`, accountId: work.id, email, name, source: 'carddav' } as any);

const jane = found('jane@old.com', 'jane >> Jane');
const sam = found('sam@new.com', 'Sam');
const janeCard = inBook('jane@old.com', 'Jane Doe');

describe('Removed suggestions in Contacts', function () {
  let removed: string[];
  let perspective;

  beforeEach(function () {
    removed = [];
    perspective = Store._perspective;
    spyOn(ContactStore, 'removedSuggestions').andCallFake(() => removed);
    spyOn(ContactStore, 'removeSuggestions');
    spyOn(ContactStore, 'restoreSuggestions');
  });

  afterEach(function () {
    cleanup();
    Store._perspective = perspective;
    Store.listSource().setItems([]);
    Store.listSource().selection.clear();
  });

  describe('the rows for removed addresses', function () {
    it('are one per address, in the order they were removed', function () {
      const rows = contactsForRemovedSuggestions(['sam@new.com', 'jane@old.com'], [jane, sam]);
      expect(rows).toEqual([sam, jane]);
    });

    it('prefer the address book entry to the contact found in mail', function () {
      expect(contactsForRemovedSuggestions(['jane@old.com'], [jane, janeCard])).toEqual([janeCard]);
      expect(contactsForRemovedSuggestions(['jane@old.com'], [janeCard, jane])).toEqual([janeCard]);
    });

    it('fall back to the bare address when no contact has it any more', function () {
      const [row] = contactsForRemovedSuggestions(['gone@old.com'], [sam]);
      expect(row.email).toBe('gone@old.com');
      expect(row.name).toBe('gone@old.com');
      expect(row.id).toBe('removed-gone@old.com');
    });
  });

  describe('the store', function () {
    let store;

    beforeEach(function () {
      store = new (Store.constructor as any)();
      store._contacts = [jane, sam, janeCard];
      store._contactsSubscription = {
        replaceQuery: jasmine.createSpy('replaceQuery'),
        query: () => ({ sql: () => '' }),
      };
      removed = ['jane@old.com'];
    });

    it('leaves a removed address out of Found in Mail', function () {
      store._perspective = foundInMail;
      store.repopulate();
      expect(store.filteredContacts()).toEqual([sam]);
    });

    it('keeps the address book entry of a removed address', function () {
      store._perspective = allContacts;
      store.repopulate();
      expect(store.filteredContacts()).toEqual([janeCard]);
    });

    it('lists removed addresses from every account, with or without a contact', function () {
      removed = ['jane@old.com', 'gone@old.com'];
      store._contacts = [jane, janeCard];
      store._perspective = removedSuggestionsPerspective();
      store.repopulate();
      expect(store.filteredContacts().map((c) => c.name)).toEqual(['gone@old.com', 'Jane Doe']);
    });

    it('asks the database for the contacts that have a removed address', function () {
      removed = ['jane@old.com', 'gone@old.com'];
      const sql = store._queryForPerspective(removedSuggestionsPerspective()).sql();
      expect(sql).toContain("`Contact`.`email` in ('jane@old.com','gone@old.com')");
      expect(store._queryForPerspective(foundInMail).sql()).not.toContain('`email`');
    });

    it('hears of a change to the removed addresses once it has started', function () {
      spyOn(AppEnv.config, 'onDidChange');
      store._contactsSubscription = null;
      store.start();
      expect(AppEnv.config.onDidChange).toHaveBeenCalledWith(
        'core.contacts.removedSuggestions',
        store._onRemovedSuggestionsChanged
      );
    });

    describe('when the removed addresses change', function () {
      it('drops the address from Found in Mail without asking the database again', function () {
        store._perspective = foundInMail;
        store._onRemovedSuggestionsChanged();
        expect(store.filteredContacts()).toEqual([sam]);
        expect(store._contactsSubscription.replaceQuery).not.toHaveBeenCalled();
      });

      it('lets go of a selection, which would keep the contacts that left the list', function () {
        store._perspective = foundInMail;
        store.listSource().setItems([jane, sam]);
        store.listSource().selection.set([jane, sam]);
        store._onRemovedSuggestionsChanged();
        expect(store.listSource().selection.items()).toEqual([]);
      });

      it('asks for the contacts of the new list while the list of them is showing', function () {
        store._perspective = removedSuggestionsPerspective();
        removed = ['sam@new.com'];
        store._onRemovedSuggestionsChanged();
        const [query] = store._contactsSubscription.replaceQuery.mostRecentCall.args;
        expect(query.sql()).toContain("`Contact`.`email` = 'sam@new.com'");
        expect(store.perspective().type).toBe('removed-suggestions');
      });

      it('goes back to All Contacts once the last one is restored', function () {
        store._perspective = removedSuggestionsPerspective();
        removed = [];
        spyOn(console, 'warn');
        store._onRemovedSuggestionsChanged();
        expect(store.perspective()).toEqual({ type: 'unified' });
        expect(console.warn).not.toHaveBeenCalled();
      });
    });
  });

  describe('the toolbar', function () {
    const button = (container, title) =>
      Array.from(container.querySelectorAll('button')).find(
        (b: HTMLButtonElement) => b.title === title
      ) as HTMLButtonElement;

    const renderToolbar = (shown, selected: Contact[]) => {
      Store._perspective = shown;
      Store.listSource().setItems([jane, sam, janeCard]);
      Store.listSource().selection.set(selected);
      const Toolbar = ContactDetailToolbar as React.ComponentType;
      return render(<Toolbar />).container;
    };

    beforeEach(function () {
      spyOn(Actions, 'queueTask');
      spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andReturn(1);
      spyOn(FocusedContentStore, 'focusedId').andReturn(null);
    });

    it('removes the selected Found in Mail addresses from suggestions, without deleting anything', function () {
      const container = renderToolbar(foundInMail, [jane, sam]);
      expect(button(container, 'Delete')).toBeUndefined();
      fireEvent.click(button(container, 'Remove from Suggestions'));

      expect(ContactStore.removeSuggestions).toHaveBeenCalledWith(['jane@old.com', 'sam@new.com']);
      expect(require('@electron/remote').dialog.showMessageBoxSync).not.toHaveBeenCalled();
      expect(Actions.queueTask).not.toHaveBeenCalled();
    });

    it('still asks before deleting an address book contact', function () {
      const container = renderToolbar(allContacts, [janeCard]);
      expect(button(container, 'Remove from Suggestions')).toBeUndefined();
      expect(button(container, 'Suggest Again')).toBeUndefined();
      fireEvent.click(button(container, 'Delete'));

      expect(require('@electron/remote').dialog.showMessageBoxSync).toHaveBeenCalled();
      expect(ContactStore.removeSuggestions).not.toHaveBeenCalled();
    });

    it('suggests the selected removed addresses again', function () {
      const container = renderToolbar(removedSuggestionsPerspective(), [jane, sam]);
      expect(button(container, 'Delete')).toBeUndefined();
      expect(button(container, 'Remove from Suggestions')).toBeUndefined();
      fireEvent.click(button(container, 'Suggest Again'));

      expect(ContactStore.restoreSuggestions).toHaveBeenCalledWith(['jane@old.com', 'sam@new.com']);
    });

    it('offers nothing to suggest again while nothing is selected', function () {
      const container = renderToolbar(removedSuggestionsPerspective(), []);
      expect(button(container, 'Suggest Again')).toBeUndefined();
    });
  });

  describe('the context menu', function () {
    const labels = (contacts: Contact[]) =>
      new ContactListContextMenu(contacts).template().map((i: any) => i.label || i.type);
    const click = (contacts: Contact[]) =>
      (new ContactListContextMenu(contacts).suggestionItem() as { click: () => void }).click();

    it('removes Found in Mail addresses from suggestions', function () {
      Store._perspective = foundInMail;
      expect(labels([jane, sam])).toEqual([
        'Remove from Suggestions',
        'separator',
        'Export 2 vCards...',
      ]);
      click([jane, sam]);
      expect(ContactStore.removeSuggestions).toHaveBeenCalledWith(['jane@old.com', 'sam@new.com']);
    });

    it('suggests removed addresses again', function () {
      Store._perspective = removedSuggestionsPerspective();
      expect(labels([jane])).toEqual(['Suggest Again', 'separator', 'Export vCard...']);
      click([jane]);
      expect(ContactStore.restoreSuggestions).toHaveBeenCalledWith(['jane@old.com']);
    });

    it('offers neither for an address book contact', function () {
      Store._perspective = allContacts;
      expect(labels([janeCard])).toEqual(['Edit', 'separator', 'Export vCard...']);
    });
  });

  describe('the sidebar', function () {
    const removedItem = (container) =>
      Array.from(container.querySelectorAll('.item')).find((i: Element) =>
        i.textContent.includes('Removed from Suggestions')
      ) as Element;

    beforeEach(function () {
      spyOn(AccountStore, 'accounts').andReturn([]);
      spyOn(Store, 'setPerspective');
    });

    it('lists Removed from Suggestions once something has been removed', function () {
      removed = ['jane@old.com'];
      const { container } = render(<ContactPerspectivesList />);
      fireEvent.click(removedItem(container));
      expect(Store.setPerspective).toHaveBeenCalledWith(removedSuggestionsPerspective());
    });

    it('leaves it out until an address is removed, then lists it at once', function () {
      const { container } = render(<ContactPerspectivesList />);
      expect(removedItem(container)).toBeUndefined();

      removed = ['jane@old.com'];
      AppEnv.config.set('core.contacts.removedSuggestions', removed);
      advanceClock(100);
      expect(removedItem(container)).not.toBeUndefined();
    });
  });

  describe('the bar above the list', function () {
    it('says what the removed addresses are, with nothing to switch off', function () {
      Store._perspective = removedSuggestionsPerspective();
      const { container } = render(<FoundInMailEnabledBar />);
      expect(container.textContent).toContain("doesn't suggest these addresses");
      expect(container.querySelector('.btn')).toBe(null);
    });

    it('draws nothing before a list has been chosen', function () {
      spyOn(Store, 'perspective').andReturn(undefined);
      const { container } = render(<FoundInMailEnabledBar />);
      expect(container.textContent).toBe('');
    });

    it('still offers to switch Found in Mail off', function () {
      Store._perspective = foundInMail;
      const { container } = render(<FoundInMailEnabledBar />);
      expect(container.querySelector('.btn').textContent).toBe('Disable');
    });
  });

  describe('opening Contacts from a composer', function () {
    beforeEach(function () {
      spyOn(WorkspaceStore, 'rootSheet').andReturn(WorkspaceStore.Sheet.Contacts);
      spyOn(AccountStore, 'accountForId').andCallFake((id) => (id === work.id ? work : undefined));
      spyOn(Store, 'start');
      spyOn(Store, 'setPerspective');
    });

    it("shows the Found in Mail of the draft's account, starting the store first", function () {
      (Store.start as jasmine.Spy).andCallFake(() =>
        expect(Store.setPerspective).not.toHaveBeenCalled()
      );
      onShowContacts({}, { foundInMailAccountId: work.id });
      expect(Store.start).toHaveBeenCalled();
      expect(Store.setPerspective).toHaveBeenCalledWith(foundInMail);
    });

    it('leaves the list that is showing when no account is named or known', function () {
      onShowContacts({});
      onShowContacts({}, { foundInMailAccountId: 'deleted-account' });
      expect(Store.setPerspective).not.toHaveBeenCalled();
    });
  });
});
