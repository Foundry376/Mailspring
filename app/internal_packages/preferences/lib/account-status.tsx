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

/** The sidebar's mark for a tab with a problem, which `label` names. */
export function warningStatus(label: string) {
  return { icon: <SVGIcons.AlertTriangle className="status-warning-icon" />, label };
}

export function accountStatus(account: Account, isOffline: boolean) {
  if (account.hasSyncStateError()) {
    return {
      icon: <SVGIcons.AlertCircle className="status-error-icon" />,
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
