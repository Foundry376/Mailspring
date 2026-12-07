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

  it('keeps the item while Preferences shows it, and forgets it once Preferences is left', function () {
    const before = PreferencesUIStore.selection();
    let rootSheet = WorkspaceStore.Sheet.Preferences;
    spyOn(WorkspaceStore, 'rootSheet').andCallFake(() => rootSheet);
    PreferencesUIStore.switchPreferencesTab('Mail Rules', { itemId: 'rule' });

    PreferencesUIStore._onWorkspaceChanged();
    expect(PreferencesUIStore.selection().itemId).toBe('rule');

    rootSheet = { id: 'Threads' } as any;
    PreferencesUIStore._onWorkspaceChanged();
    expect(PreferencesUIStore.selection().itemId).toBeUndefined();
    PreferencesUIStore._selection = before;
  });

  it('hands out a new selection for each change, keeping the account until given another but not the item', function () {
    const before = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('Account', { accountId: 'a' });
    const first = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('Account', { accountId: 'b' });
    const second = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('Mail Rules', { itemId: 'rule' });
    const third = PreferencesUIStore.selection();
    PreferencesUIStore.switchPreferencesTab('General');

    expect(first).toEqual({ tabId: 'Account', accountId: 'a', itemId: undefined });
    expect(second).toEqual({ tabId: 'Account', accountId: 'b', itemId: undefined });
    expect(third).toEqual({ tabId: 'Mail Rules', accountId: 'b', itemId: 'rule' });
    expect(PreferencesUIStore.selection()).toEqual({
      tabId: 'General',
      accountId: 'b',
      itemId: undefined,
    });
    PreferencesUIStore._selection = before;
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
