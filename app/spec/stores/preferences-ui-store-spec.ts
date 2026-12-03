import {
  Account,
  AccountStore,
  Actions,
  FocusedPerspectiveStore,
  MailboxPerspective,
  WorkspaceStore,
} from 'mailspring-exports';
import {
  PreferencesUIStore,
  PreferencesUIStoreTab,
} from '../../src/flux/stores/preferences-ui-store';

describe('PreferencesUIStore', function () {
  let registeredTabs: PreferencesUIStoreTab[];

  beforeEach(function () {
    registeredTabs = PreferencesUIStore._tabs;
    PreferencesUIStore._tabs = [];
  });

  afterEach(function () {
    PreferencesUIStore._tabs = registeredTabs;
  });

  const register = (tabId: string, order?: number) =>
    PreferencesUIStore.registerPreferencesTab(
      new PreferencesUIStoreTab({ tabId, displayName: tabId, componentClassFn: () => null, order })
    );

  it('lists tabs by order, then tabs without one in the order they registered', function () {
    register('Signatures');
    register('MCP', 10);
    register('Accounts', 2);
    register('Folders');
    register('General', 1);

    expect(PreferencesUIStore.tabs().map((t) => t.tabId)).toEqual([
      'General',
      'Accounts',
      'MCP',
      'Signatures',
      'Folders',
    ]);
  });

  it('hands out a new selection for each change, keeping the account until given another', function () {
    const before = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('Account', { accountId: 'a' });
    const first = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('Account', { accountId: 'b' });
    const second = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('General');

    expect(first).toEqual({ tabId: 'Account', accountId: 'a' });
    expect(second).toEqual({ tabId: 'Account', accountId: 'b' });
    expect(PreferencesUIStore.selection()).toEqual({ tabId: 'General', accountId: 'b' });
    PreferencesUIStore._selection = before;
  });

  describe('when the open page asks to stay', function () {
    let before;
    let removeGuard: () => void;
    // Defined by the preferences package, which only loads in the main window.
    let addedSheet = false;

    beforeEach(function () {
      if (!WorkspaceStore.Sheet.Preferences) {
        (WorkspaceStore.Sheet as any).Preferences = { id: 'Preferences' };
        addedSheet = true;
      }
      before = PreferencesUIStore.selection();
      PreferencesUIStore._selection = { tabId: 'Signatures', accountId: null };
      removeGuard = WorkspaceStore.setSectionLeaveGuard(() => false);
    });

    afterEach(function () {
      removeGuard();
      PreferencesUIStore._selection = before;
      if (addedSheet) delete WorkspaceStore.Sheet.Preferences;
    });

    it('keeps it open while Preferences is showing', function () {
      spyOn(WorkspaceStore, 'rootSheet').andReturn(WorkspaceStore.Sheet.Preferences);
      PreferencesUIStore.switchPreferencesTab('General');
      expect(PreferencesUIStore.selection().tabId).toBe('Signatures');
    });

    it('still switches when Preferences is opened from elsewhere', function () {
      spyOn(WorkspaceStore, 'rootSheet').andReturn({ id: 'Contacts' });
      PreferencesUIStore.switchPreferencesTab('General');
      expect(PreferencesUIStore.selection().tabId).toBe('General');
    });
  });

  [
    { showing: ['b'], opened: 'b' },
    { showing: ['b', 'c'], opened: 'a' },
    { showing: [], opened: 'a' },
  ].forEach(({ showing, opened }) => {
    it(`manages account ${opened} while mail shows [${showing}]`, function () {
      spyOn(AccountStore, 'accounts').andReturn(['a', 'b', 'c'].map((id) => new Account({ id })));
      spyOn(FocusedPerspectiveStore, 'current').andReturn(new MailboxPerspective(showing));
      spyOn(Actions, 'switchPreferencesTab');
      spyOn(Actions, 'openPreferences');

      PreferencesUIStore.manageAccounts();

      expect(Actions.switchPreferencesTab).toHaveBeenCalledWith('Account', { accountId: opened });
      expect(Actions.openPreferences).toHaveBeenCalled();
    });
  });
});
