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
    spyOn(OnlineStatusStore, 'offlineAccountIds').andReturn(['b']);
    spyOn(PreferencesUIStore, 'tabs').andCallFake(() => tabs);
    spyOn(PreferencesUIStore, 'selection').andReturn({ tabId: 'Account', accountId: 'b' });
  });

  afterEach(cleanup);

  const labels = (container: Element) =>
    Array.from(container.querySelectorAll('[role="treeitem"]')).map((row) =>
      row.getAttribute('aria-label')
    );
  const item = (container: Element, id: string) => container.querySelector(`.item[id="${id}"]`);

  it('lists the accounts after the sections, then Add Account', function () {
    const { container } = render(<PreferencesSidebar />);
    expect(labels(container)).toEqual([
      'General',
      'Accounts, Account a',
      'Account b, Offline - Retrying...',
      'Account c',
      'Add Account',
    ]);
    expect(item(container, 'b').classList.contains('selected')).toBe(true);
    expect(container.querySelectorAll('.item.selected').length).toBe(1);
  });

  it('opens the page of the account clicked, after the accounts are reordered too', function () {
    spyOn(Actions, 'switchPreferencesTab');
    const { container, rerender } = render(<PreferencesSidebar />);
    Simulate.click(item(container, 'c'));
    expect(Actions.switchPreferencesTab).toHaveBeenCalledWith('Account', { accountId: 'c' });

    accounts = [accounts[2], accounts[0], accounts[1]];
    rerender(<PreferencesSidebar />);
    Simulate.click(item(container, 'a'));
    expect(Actions.switchPreferencesTab).toHaveBeenCalledWith('Account', { accountId: 'a' });
  });

  it('moves the account that was dragged, leaving Add Account last', function () {
    spyOn(Actions, 'reorderAccount');
    const { container } = render(<PreferencesSidebar />);
    const rows = Array.from(container.querySelectorAll('[draggable="true"]'));
    expect(rows.map((row) => row.querySelector('.item').id)).toEqual(['a', 'b', 'c']);
    rows.forEach((row, idx) => {
      (row as any).getBoundingClientRect = () => ({ top: idx * 20, height: 20 });
    });
    const tree = rows[0].parentElement;
    Simulate.dragStart(rows[0], { dataTransfer: { setData: () => {} } } as any);
    Simulate.dragOver(tree, { clientY: 100 } as any);
    Simulate.drop(tree);
    expect(Actions.reorderAccount).toHaveBeenCalledWith('a', 2);
  });

  it('names each kind of problem, an error ahead of being offline', function () {
    const certificateError: any = { error: '{"key":"ErrorCertificate"}' };
    accounts = [
      account('a', { syncState: Account.SYNC_STATE_AUTH_FAILED }),
      account('b', { syncState: Account.SYNC_STATE_AUTH_FAILED, syncError: certificateError }),
      account('c', { syncState: Account.SYNC_STATE_ERROR, syncError: certificateError }),
    ];
    const { container } = render(<PreferencesSidebar />);
    expect(labels(container).slice(1, 4)).toEqual([
      'Accounts, Account a, Cannot authenticate',
      'Account b, Cannot verify the server',
      'Account c, Sync error',
    ]);
  });
});
