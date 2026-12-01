import React from 'react';
import { ipcRenderer } from 'electron';
import { AccountStore, Actions, Account, OnlineStatusStore } from 'mailspring-exports';
import PreferencesAccountList from './preferences-account-list';
import { PreferencesAccount } from './preferences-account';

interface PreferencesAccountsState {
  accounts: Account[];
  selected: Account;
  offlineAccountIds: string[];
}

class PreferencesAccounts extends React.Component<
  Record<string, unknown>,
  PreferencesAccountsState
> {
  static displayName = 'PreferencesAccounts';

  unsubscribers: (() => void)[] = [];

  constructor(props) {
    super(props);
    this.state = this.getStateFromStores();
  }

  componentDidMount() {
    this.unsubscribers = [
      AccountStore.listen(this._onAccountsChanged),
      OnlineStatusStore.listen(this._onAccountsChanged),
    ];
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  getStateFromStores({ selected }: { selected?: Account } = {}) {
    const accounts = AccountStore.accounts();
    let selectedAccount;
    if (selected) {
      selectedAccount = accounts.find((a) => a.id === selected.id);
    }
    // If selected was null or no longer exists in the AccountStore,
    // just use the first account.
    if (!selectedAccount) {
      selectedAccount = accounts[0];
    }
    return {
      accounts,
      selected: selectedAccount,
      offlineAccountIds: OnlineStatusStore.offlineAccountIds(),
    };
  }

  _onAccountsChanged = () => {
    this.setState(this.getStateFromStores(this.state));
  };

  // Update account list actions
  _onAddAccount() {
    ipcRenderer.send('command', 'application:add-account');
  }

  _onReorderAccount(account: Account, oldIdx: number, newIdx: number) {
    Actions.reorderAccount(account.id, newIdx);
  }

  _onSelectAccount = (account: Account) => {
    this.setState({ selected: account });
  };

  _onRemoveAccount(account: Account) {
    Actions.removeAccount(account.id);
  }

  // Update account actions
  _onAccountUpdated(account: Account, updates: Partial<Account>) {
    Actions.updateAccount(account.id, updates);
  }

  render() {
    return (
      <div className="container-accounts">
        <div className="accounts-content">
          <PreferencesAccountList
            accounts={this.state.accounts}
            selected={this.state.selected}
            offlineAccountIds={this.state.offlineAccountIds}
            onAddAccount={this._onAddAccount}
            onReorderAccount={this._onReorderAccount}
            onSelectAccount={this._onSelectAccount}
            onRemoveAccount={this._onRemoveAccount}
          />
          {this.state.selected && (
            <PreferencesAccount
              key={this.state.selected.id}
              account={this.state.selected}
              isOffline={this.state.offlineAccountIds.includes(this.state.selected.id)}
              onAccountUpdated={this._onAccountUpdated}
            />
          )}
        </div>
      </div>
    );
  }
}

export default PreferencesAccounts;
