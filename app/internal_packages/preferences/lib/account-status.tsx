import React from 'react';
import { localized, Account } from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';

function errorLabel(account: Account) {
  if (account.syncState !== Account.SYNC_STATE_AUTH_FAILED) {
    return localized('Sync error');
  }
  return account.hasCertificateSyncError()
    ? localized('Cannot verify the server')
    : localized('Cannot authenticate');
}

/** An account's sign-in, sync or connection problem, or undefined without one. */
export function accountStatus(account: Account, isOffline: boolean) {
  if (account.hasSyncStateError()) {
    return {
      icon: <SVGIcons.AlertTriangle className="account-error-icon" />,
      label: errorLabel(account),
    };
  }
  if (isOffline) {
    return {
      icon: <div className="account-offline-dot" />,
      label: `${localized('Offline')} - ${localized('Retrying...')}`,
    };
  }
  return undefined;
}
