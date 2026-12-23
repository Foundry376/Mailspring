import { Account, AccountStore, FocusedPerspectiveStore } from 'mailspring-exports';
import SidebarStore from '../lib/sidebar-store';

const SHOW_ACCOUNT_FOLDERS = 'core.workspace.showAccountFoldersInUnifiedSidebar';

describe('SidebarStore', function sidebarStoreSpec() {
  const showSidebarFor = (accounts: Account[]) => {
    spyOn(FocusedPerspectiveStore, 'sidebarAccountIds').andReturn(accounts.map((a) => a.id));
    SidebarStore._updateSections();
  };

  beforeEach(() => {
    AppEnv.savedState.sidebarKeysCollapsed = {};
  });

  describe('with every account in the sidebar', () => {
    it("lists each account's folders below the unified mailboxes", () => {
      const accounts = AccountStore.accounts();
      showSidebarFor(accounts);
      expect(SidebarStore.userSections().map((s) => s.title)).toEqual(accounts.map((a) => a.label));
    });

    it('lists only the unified mailboxes when the option is off', () => {
      AppEnv.config.set(SHOW_ACCOUNT_FOLDERS, false);
      showSidebarFor(AccountStore.accounts());
      expect(SidebarStore.userSections()).toEqual([]);
    });
  });

  it("keeps a single account's folders when the option is off", () => {
    AppEnv.config.set(SHOW_ACCOUNT_FOLDERS, false);
    showSidebarFor([AccountStore.accounts()[0]]);
    expect(SidebarStore.userSections().length).toBe(1);
  });
});
