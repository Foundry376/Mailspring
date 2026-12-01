import { shell, ipcRenderer } from 'electron';
import React from 'react';
import { localized, Account, AccountStore, Actions, KeyManager } from 'mailspring-exports';
import { Notification } from 'mailspring-component-kit';

export default class AccountErrorNotification extends React.Component<
  Record<string, unknown>,
  { accounts: Account[]; checking: boolean; debugKeyPressed: boolean }
> {
  static displayName = 'AccountErrorNotification';

  _checkingTimeout = null;
  unlisten?: () => void;

  constructor(props) {
    super(props);
    this.state = {
      checking: false,
      debugKeyPressed: false,
      accounts: AccountStore.accounts(),
    };
  }

  componentDidMount() {
    this.unlisten = AccountStore.listen(() =>
      this.setState({
        accounts: AccountStore.accounts(),
      })
    );
  }

  componentWillUnmount() {
    this.unlisten();
  }

  _onContactSupport = (erroredAccount: Account) => {
    // Pre-fill a new topic in the community forum's Sync Issues category.
    let url = 'https://community.getmailspring.com/new-topic?category=sync';
    if (erroredAccount) {
      const { syncError } = erroredAccount;
      if (syncError != null) {
        url += `&title=${encodeURIComponent('Sync Error')}`;
        const body = encodeURIComponent(
          `Sync Error:\n\`\`\`\n${JSON.stringify(syncError, null, 2)}\n\`\`\``
        );
        url += `&body=${body}`;
      }
    }
    shell.openExternal(url);
  };

  _onReconnect = async (account: Account) => {
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: await KeyManager.insertAccountSecrets(account),
    });
  };

  _onOpenAccountPreferences = (account: Account) => {
    Actions.switchPreferencesTab('Account', { accountId: account.id });
    Actions.openPreferences();
  };

  _onCheckAgain(accounts) {
    clearTimeout(this._checkingTimeout);
    this.setState({ checking: true });
    this._checkingTimeout = setTimeout(() => this.setState({ checking: false }), 10000);

    accounts.forEach((acct) => AppEnv.mailsyncBridge.forceRelaunchClient(acct));
  }

  render() {
    const erroredAccounts = this.state.accounts.filter((a) => a.hasSyncStateError());
    const checkAgainLabel = this.state.checking
      ? `${localized('Checking')}...`
      : localized('Check Again');
    let title;
    let subtitle;
    let subtitleAction;
    let actions;
    if (erroredAccounts.length === 0) {
      return <span />;
    } else if (erroredAccounts.length > 1) {
      title = localized('Several of your accounts are having issues');
      actions = [
        {
          label: checkAgainLabel,
          fn: () =>
            this._onCheckAgain(AccountStore.accounts().filter((a) => a.hasSyncStateError())),
        },
        {
          label: localized('Manage'),
          fn: () => this._onOpenAccountPreferences(erroredAccounts[0]),
        },
      ];
    } else {
      const erroredAccount = erroredAccounts[0];
      switch (erroredAccount.syncState) {
        case Account.SYNC_STATE_AUTH_FAILED:
          title = erroredAccount.hasCertificateSyncError()
            ? localized(`Cannot verify the server for %@`, erroredAccount.emailAddress)
            : localized(`Cannot authenticate with %@`, erroredAccount.emailAddress);
          actions = [
            {
              label: checkAgainLabel,
              fn: () => this._onCheckAgain([erroredAccount]),
            },
            {
              label: localized('Reconnect'),
              fn: () => this._onReconnect(erroredAccount),
            },
          ];
          break;
        default: {
          title = localized(`Encountered an error while syncing %@`, erroredAccount.emailAddress);
          actions = [
            {
              label: this.state.checking ? localized('Retrying...') : localized('Try Again'),
              fn: () => this._onCheckAgain([erroredAccount]),
            },
          ];
        }
      }
    }

    return (
      <Notification
        priority="3"
        isError
        title={title}
        subtitle={subtitle}
        subtitleAction={subtitleAction}
        actions={actions}
        icon="volstead-error.png"
      />
    );
  }
}
