import { localized, Actions, Contact, ContactStore, WorkspaceStore } from 'mailspring-exports';
import { Store } from './Store';
import { exportContactsToFile } from './VCFImportExport';
import { showGPeopleReadonlyNotice } from './GoogleSupport';

type TemplateItem = { label: string; click: () => void } | { type: 'separator' };

export class ContactListContextMenu {
  contacts: Contact[];

  constructor(contacts: Contact[]) {
    this.contacts = contacts;
  }

  editItem(): TemplateItem | null {
    if (this.contacts.length !== 1) return null;
    const contact = this.contacts[0];
    if (contact.source === 'mail') return null;
    return {
      label: localized('Edit'),
      click: () => {
        if (showGPeopleReadonlyNotice(contact.accountId)) return;
        if (!WorkspaceStore.mayLeaveSection()) return;
        Actions.setFocus({ collection: 'contact', item: contact });
        Store.setEditing(contact.id);
      },
    };
  }

  suggestionItem(): TemplateItem | null {
    const emails = this.contacts.map((c) => c.email);
    const { type } = Store.perspective();
    if (type === 'found-in-mail') {
      return {
        label: localized('Remove from Suggestions'),
        click: () => ContactStore.removeSuggestions(emails),
      };
    }
    if (type === 'removed-suggestions') {
      return {
        label: localized('Suggest Again'),
        click: () => ContactStore.restoreSuggestions(emails),
      };
    }
    return null;
  }

  exportItem(): TemplateItem {
    const count = this.contacts.length;
    return {
      label:
        count === 1
          ? localized('Export vCard...')
          : localized('Export %@ vCards...', String(count)),
      click: () => exportContactsToFile(this.contacts),
    };
  }

  template(): TemplateItem[] {
    const items: (TemplateItem | null)[] = [
      this.editItem(),
      this.suggestionItem(),
      { type: 'separator' },
      this.exportItem(),
    ];

    // Drop nulls, then strip any separators at the leading or trailing edges.
    return items.filter(Boolean).filter((item, idx, arr) => {
      if ((item as any).type !== 'separator') return true;
      return idx !== 0 && idx !== arr.length - 1;
    });
  }

  displayMenu() {
    require('@electron/remote').Menu.buildFromTemplate(this.template()).popup({});
  }
}
