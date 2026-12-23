import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { Simulate } from 'react-dom/test-utils';
import {
  Account,
  AccountStore,
  Actions,
  OnlineStatusStore,
  PreferencesUIStore,
} from 'mailspring-exports';

import { PreferencesSidebar } from '../lib/preferences-sidebar';

describe('PreferencesSidebar', function () {
  const account = (id: string, overrides: any = {}) =>
    new Account({
      id,
      label: `Account ${id}`,
      emailAddress: `${id}@example.com`,
      provider: 'imap',
      syncState: Account.SYNC_STATE_OK,
      ...overrides,
    });
  let accounts: Account[];
  let tabs: any[];

  beforeEach(function () {
    accounts = [account('a'), account('b'), account('c')];
    tabs = ['General', 'Account'].map((tabId) => ({ tabId, displayName: tabId }));
    spyOn(AccountStore, 'accounts').andCallFake(() => accounts);
    spyOn(OnlineStatusStore, 'offlineAccountIds').andReturn(['b', 'd']);
    spyOn(PreferencesUIStore, 'tabs').andCallFake(() => tabs);
    spyOn(PreferencesUIStore, 'selection').andReturn({ tabId: 'Account', accountId: 'b' });
  });

  afterEach(cleanup);

  const labels = (container: Element) =>
    Array.from(container.querySelectorAll('[role="treeitem"]')).map((row) =>
      row.getAttribute('aria-label')
    );
  const item = (container: Element, id: string) => container.querySelector(`.item[id="${id}"]`);

  it('opens the page of the account clicked', function () {
    spyOn(Actions, 'switchPreferencesTab');
    const { container } = render(<PreferencesSidebar />);
    Simulate.click(item(container, 'c'));
    expect(Actions.switchPreferencesTab).toHaveBeenCalledWith('Account', { accountId: 'c' });
  });

  it('moves the account that was dragged, leaving Add Account last', function () {
    spyOn(Actions, 'reorderAccount');
    const { container } = render(<PreferencesSidebar />);
    const rows = Array.from(container.querySelectorAll('[draggable="true"]'));
    expect(rows.map((row) => row.querySelector('.item').id)).toEqual(['a', 'b', 'c']);
    rows.forEach((row, idx) => {
      (row as any).getBoundingClientRect = () => ({ top: idx * 20, height: 20 });
    });
    Simulate.dragStart(rows[0], { dataTransfer: { setData: () => {} } } as any);
    Simulate.dragOver(rows[2], { clientY: 100 } as any);
    Simulate.drop(rows[2]);
    expect(Actions.reorderAccount).toHaveBeenCalledWith('a', 2);
  });

  it("draws a tab's own icon, and the cog for a plugin tab without one", function () {
    const Shield = () => <svg className="shield" />;
    tabs = [
      new PreferencesUIStore.TabItem({
        tabId: 'Shielded',
        displayName: 'Shielded',
        componentClassFn: () => null,
        icon: Shield,
      }),
      new PreferencesUIStore.TabItem({
        tabId: 'Plain',
        displayName: 'Plain',
        componentClassFn: () => null,
      }),
    ];
    const { container } = render(<PreferencesSidebar />);
    expect(item(container, 'Shielded').querySelectorAll('.icon svg.shield').length).toBe(1);
    expect(item(container, 'Shielded').querySelectorAll('.icon svg').length).toBe(1);
    expect(item(container, 'Plain').querySelectorAll('.icon svg').length).toBe(1);
    expect(item(container, 'Plain').querySelector('.icon svg.shield')).toBe(null);
  });

  it('marks a tab while it has a warning, naming it', function () {
    PreferencesUIStore.setTabWarning('General', 'Something is wrong');
    const { container } = render(<PreferencesSidebar />);
    expect(labels(container)[0]).toBe('General, Something is wrong');
    PreferencesUIStore.setTabWarning('General', null);
    expect(labels(container)[0]).toBe('General');
  });

  it('names each kind of problem, an error ahead of being offline', function () {
    const certificateError: any = { error: '{"key":"ErrorCertificate"}' };
    accounts = [
      account('a', { syncState: Account.SYNC_STATE_AUTH_FAILED }),
      account('b', { syncState: Account.SYNC_STATE_AUTH_FAILED, syncError: certificateError }),
      account('c', { syncState: Account.SYNC_STATE_ERROR, syncError: certificateError }),
      account('d'),
      account('e'),
    ];
    const { container } = render(<PreferencesSidebar />);
    expect(labels(container).slice(1, 6)).toEqual([
      'Accounts, Account a, Cannot authenticate',
      'Account b, Cannot verify the server',
      'Account c, Sync error',
      'Account d, Offline - Retrying...',
      'Account e',
    ]);
  });
});
