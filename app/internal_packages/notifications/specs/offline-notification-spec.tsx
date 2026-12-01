import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { Account, AccountStore, Actions, OnlineStatusStore } from 'mailspring-exports';
import OfflineNotification from '../lib/items/offline-notification';

describe('OfflineNotification', function offlineNotification() {
  afterEach(cleanup);

  it('opens the first offline account without an error', () => {
    const account = (id: string, syncState = Account.SYNC_STATE_OK) =>
      new Account({ id, syncState, emailAddress: `${id}@example.com` });
    spyOn(AccountStore, 'accounts').andReturn([
      account('online'),
      account('failed', Account.SYNC_STATE_AUTH_FAILED),
      account('offline'),
      account('also-offline'),
    ]);
    spyOn(OnlineStatusStore, 'isAccountOnline').andCallFake((id: string) => id === 'online');
    spyOn(Actions, 'switchPreferencesTab');
    spyOn(Actions, 'openPreferences');

    const { container } = render(<OfflineNotification />);
    fireEvent.click(container.querySelector('.offline-indicator-label'));

    expect(Actions.switchPreferencesTab).toHaveBeenCalledWith('Account', { accountId: 'offline' });
    expect(Actions.openPreferences).toHaveBeenCalled();
  });
});
