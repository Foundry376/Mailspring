/* eslint global-require: 0 */
import fs from 'fs';
import _ from 'underscore';
import React, { Component } from 'react';
import { shell, ipcRenderer } from 'electron';
import { EditableList, ListensToFluxStore } from 'mailspring-component-kit';
import {
  localized,
  RegExpUtils,
  KeyManager,
  Account,
  AccountAutoaddress,
  AccountStore,
  Actions,
  OnlineStatusStore,
} from 'mailspring-exports';
import { developerToolsAvailable } from '../../../../src/developer-tools';

interface AutoaddressControlProps {
  autoaddress: AccountAutoaddress;
  onChange: (obj: AccountAutoaddress) => void;
  onSaveChanges: () => void;
}

class AutoaddressControl extends Component<AutoaddressControlProps> {
  render() {
    const { autoaddress, onChange, onSaveChanges } = this.props;

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: 3 }}>
          {localized('When composing, automatically')}
          <select
            aria-label={localized('Automatically CC or BCC recipients')}
            style={{ marginTop: 0, marginLeft: 8 }}
            value={autoaddress.type}
            onChange={(e) => onChange({ ...autoaddress, type: e.target.value as 'cc' | 'bcc' })}
            onBlur={onSaveChanges}
          >
            <option value="cc">{localized('Cc')}</option>
            <option value="bcc">{localized('Bcc')}</option>
          </select>
          :
        </div>
        <input
          type="text"
          aria-label={localized('Comma-separated email addresses to automatically CC or BCC')}
          value={autoaddress.value}
          onChange={(e) => onChange({ ...autoaddress, value: e.target.value })}
          onBlur={onSaveChanges}
          placeholder={localized('Comma-separated email addresses')}
        />
      </div>
    );
  }
}

// Edited in local state and saved on blur, so they can hold text the store hasn't seen yet.
const FIELDS_SAVED_ON_BLUR = ['label', 'name', 'autoaddress', 'color'] as const;
const EDITABLE_FIELDS = [...FIELDS_SAVED_ON_BLUR, 'aliases', 'defaultAlias'] as const;

export class PreferencesAccount extends Component<
  {
    account: Account;
    isOffline: boolean;
    onAccountUpdated: (account: Account, updates: Partial<Account>) => void;
  },
  {
    account: Account;
  }
> {
  constructor(props) {
    super(props);
    this.state = { account: props.account.clone() };
  }

  componentDidUpdate(prevProps: {
    account: Account;
    onAccountUpdated: (account: Account, updates: Partial<Account>) => void;
  }) {
    const incoming = this.props.account;
    if (prevProps.account === incoming) {
      return;
    }
    if (prevProps.account.id !== incoming.id) {
      this.setState({ account: incoming.clone() });
      return;
    }
    // The store hands over a new instance of the same account whenever it reloads, which can
    // land while the user is typing. Take its changes, but keep fields the user has edited.
    this.setState(({ account: edited }) => {
      const unsaved = FIELDS_SAVED_ON_BLUR.filter(
        (field) => !_.isEqual(edited[field], prevProps.account[field])
      );
      return { account: Object.assign(incoming.clone(), _.pick(edited, unsaved)) };
    });
  }

  componentWillUnmount() {
    this._saveChanges();
  }

  // Helpers

  /**
   * @private Will transform any user input into alias format.
   * It will ignore any text after an email, if one is entered.
   * If no email is entered, it will use the account's email.
   * It will treat the text before the email as the name for the alias.
   * If no name is entered, it will use the account's name value.
   * @param {string} str - The string the user entered on the alias input
   * @param {object} [account=this.props.account] - The account object
   */
  _makeAlias(str: string, account = this.props.account) {
    const emailRegex = RegExpUtils.emailRegex();
    const match = emailRegex.exec(str);
    if (!match) {
      return `${str || account.name} <${account.emailAddress}>`;
    }
    const email = match[0];
    let name = str.slice(0, Math.max(0, match.index - 1));
    if (!name) {
      name = account.name || localized('No name provided');
    }
    name = name.trim();
    // TODO Sanitize the name string
    return `${name} <${email}>`;
  }

  // Only what was edited: the store changes other fields of this account in place, such as its
  // sync state, and our copy of those can be out of date.
  _saveChanges = () => {
    const { account: edited } = this.state;
    const { account, onAccountUpdated } = this.props;
    const changed = EDITABLE_FIELDS.filter((field) => !_.isEqual(edited[field], account[field]));
    if (changed.length > 0) {
      onAccountUpdated(account, _.pick(edited, changed));
    }
  };

  _setState = (updates, callback = () => {}) => {
    this.setState(
      ({ account }) => ({ account: Object.assign(account.clone(), updates) }),
      callback
    );
  };

  _setStateAndSave = (updates: Partial<Account>) => {
    this._setState(updates, () => {
      this._saveChanges();
    });
  };

  // Handlers
  _onAccountAutoaddressUpdated = (autoaddress: AccountAutoaddress) => {
    this._setState({ autoaddress });
  };

  _onAccountAliasCreated = (newAlias: string) => {
    const coercedAlias = this._makeAlias(newAlias);
    const aliases = this.state.account.aliases.concat([coercedAlias]);
    this._setStateAndSave({ aliases });
  };

  _onAccountAliasUpdated = (newAlias: string, alias: string, idx: number) => {
    const coercedAlias = this._makeAlias(newAlias);
    const aliases = this.state.account.aliases.slice();
    let defaultAlias = this.state.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = coercedAlias;
    }
    aliases[idx] = coercedAlias;
    this._setStateAndSave({ aliases, defaultAlias });
  };

  _onAccountAliasRemoved = (alias: string, idx: number) => {
    const aliases = this.state.account.aliases.slice();
    let defaultAlias = this.state.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = null;
    }
    aliases.splice(idx, 1);
    this._setStateAndSave({ aliases, defaultAlias });
  };

  _onDefaultAliasSelected = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const defaultAlias = event.target.value === 'None' ? null : event.target.value;
    this._setStateAndSave({ defaultAlias });
  };

  _onReconnect = async () => {
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: await KeyManager.insertAccountSecrets(this.state.account),
    });
  };

  _onResetCache = () => {
    AppEnv.mailsyncBridge.resetCacheForAccount(this.state.account);
  };

  _onAddSharedMailbox = () => {
    // Intentionally omits account secrets — the shared mailbox flow runs a fresh
    // OAuth sign-in and only needs the provider to route to the right settings page.
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: this.state.account.toJSON(),
      o365SharedMailbox: true,
    });
  };

  _onManageContacts = () => {
    ipcRenderer.send('command', 'application:show-contacts', {});
  };

  _onSetColor = (colorChanged: Partial<Account>) => {
    // TODO: Ensure that the account color is updated in all places where it is displayed:
    // - internal_packages/composer/lib/account-contict-field.tsx
    // - internal_packages/contacts/lib/ContactsList.tsx
    // - internal_packages/preferecnes/lib/preferences-account-list.tsx
    // - internal/packages/thread-list/lib/thread-lib-participants.tsx
    // - src/components/outline-view.tsx
    this._setState(colorChanged);
  };

  _onResetColor = () => {
    this.state.account.color = '';
    this._saveChanges();
  };

  _onContactSupport = () => {
    shell.openExternal('https://community.getmailspring.com/c/sync/22');
  };

  _onShowErrorDetails = async () => {
    const { id, syncState, settings, provider } = this.props.account;
    const filepath = require('path').join(
      require('@electron/remote').app.getPath('temp'),
      `error-details-${id}-${Date.now()}.html`
    );

    try {
      const logs = await AppEnv.mailsyncBridge.tailClientLog(id);
      const result = [
        `Mailspring Version: ${AppEnv.getVersion()}`,
        `Platform: ${process.platform}`,
        `Account State: ${syncState}`,
        `Account Provider: ${provider}`,
        `IMAP Server: ${settings.imap_host}`,
        `SMTP Server: ${settings.smtp_host}`,
        `--------------------------------------------`,
        logs,
      ].join('\n');

      fs.writeFileSync(
        filepath,
        `<div style="white-space: pre-wrap; font-family: monospace;">${result}</div>`
      );
    } catch (err) {
      AppEnv.showErrorDialog({ title: 'Error', message: `Could not retrieve sync logs. ${err}` });
      return;
    }
    const { BrowserWindow } = require('@electron/remote');
    const win = new BrowserWindow({
      width: 800,
      height: 600,
      title: `Account ${id} - Recent Logs`,
      webPreferences: {
        javascript: false,
        nodeIntegration: false,
        devTools: developerToolsAvailable(),
      },
    });
    win.loadURL(`file://${filepath}`);
  };

  // Renderers

  _renderErrorDetail(
    message,
    actions: { text: string; action: () => void }[],
    { offline }: { offline?: boolean } = {}
  ) {
    return (
      <div className={`account-error-detail${offline ? ' offline' : ''}`}>
        <div className="message">{message}</div>
        <div style={{ display: 'flex', flexShrink: 0 }}>
          {actions.map(({ text, action }) => (
            <a className="action" onClick={action} key={text}>
              {text}
            </a>
          ))}
        </div>
      </div>
    );
  }

  _authFailureMessage(account: Account) {
    if (!account.hasCertificateSyncError()) {
      return localized(
        `Mailspring can no longer authenticate with %@. The password or authentication may have changed.`,
        account.emailAddress
      );
    }
    // Gmail and Microsoft servers always present a trusted certificate, so there is nothing for
    // the user to review and accept: something on the network is intercepting the connection.
    if (account.usesOAuth()) {
      return localized(
        `Mailspring can't verify the server for %@. Its certificate is not trusted, which can happen when antivirus or network software intercepts secure connections.`,
        account.emailAddress
      );
    }
    return localized(
      `Mailspring can't verify the server for %@. Its certificate is not trusted, or has changed since you accepted it. Reconnect to review it.`,
      account.emailAddress
    );
  }

  _renderSyncErrorDetails() {
    const { account } = this.props;

    switch (account.syncState) {
      case Account.SYNC_STATE_AUTH_FAILED:
        return this._renderErrorDetail(this._authFailureMessage(account), [
          { text: localized('Reconnect'), action: this._onReconnect },
          { text: localized('Error Details...'), action: this._onShowErrorDetails },
        ]);
      case Account.SYNC_STATE_ERROR:
        return this._renderErrorDetail(
          localized(
            `Mailspring encountered errors syncing this account. Crash reports have been sent to the Mailspring team and we'll work to fix these errors in the next release.`
          ),
          [
            { text: localized('Reconnect'), action: this._onReconnect },
            { text: localized('Error Details...'), action: this._onShowErrorDetails },
          ]
        );
      default:
        if (!this.props.isOffline) {
          return null;
        }
        return this._renderErrorDetail(
          localized(
            `Mailspring can't connect to %@ and will keep retrying. This usually means your computer is offline. If your internet connection is working, your mail provider may be having trouble.`,
            account.settings.imap_host || account.emailAddress
          ),
          [
            {
              text: localized('Try now'),
              action: () => AppEnv.mailsyncBridge.sendSyncMailNow(),
            },
            { text: localized('Error Details...'), action: this._onShowErrorDetails },
          ],
          { offline: true }
        );
    }
  }

  render() {
    const { account } = this.state;
    const aliasPlaceholder = this._makeAlias(`alias@${account.emailAddress.split('@')[1]}`);
    const aliases = account.aliases;
    const defaultAlias = account.defaultAlias || 'None';

    return (
      <div className="account-details">
        {this._renderSyncErrorDetails()}
        <label htmlFor="account-label">
          <h6>{localized('Account Label')}</h6>
        </label>
        <input
          id="account-label"
          type="text"
          value={account.label}
          onBlur={this._saveChanges}
          onChange={(e) => this._setState({ label: e.target.value })}
        />
        <label htmlFor="account-sender-name">
          <h6>{localized('Sender Name')}</h6>
        </label>
        <input
          id="account-sender-name"
          type="text"
          value={account.name}
          onBlur={this._saveChanges}
          onChange={(e) => this._setState({ name: e.target.value })}
        />
        <h6>{localized('Automatic CC / BCC')}</h6>
        <AutoaddressControl
          autoaddress={account.autoaddress}
          onChange={this._onAccountAutoaddressUpdated}
          onSaveChanges={this._saveChanges}
        />
        <h6>{localized('Aliases')}</h6>
        <div className="platform-note">
          {localized(
            'You may need to configure aliases with your mail provider (Outlook, Gmail) before using them.'
          )}
        </div>
        <EditableList
          showEditIcon
          items={account.aliases}
          createInputProps={{ placeholder: aliasPlaceholder }}
          onItemCreated={this._onAccountAliasCreated}
          onItemEdited={this._onAccountAliasUpdated}
          onDeleteItem={this._onAccountAliasRemoved}
        />
        {aliases.length > 0 ? (
          <div className="default-alias-selector">
            <div>{localized('Default for new messages:')}</div>
            <select value={defaultAlias} onChange={this._onDefaultAliasSelected}>
              <option value="None">{`${account.name} <${account.emailAddress}>`}</option>
              {aliases.map((alias, idx) => (
                <option key={`alias-${idx}`} value={alias}>
                  {alias}
                </option>
              ))}
            </select>
          </div>
        ) : undefined}
        <label htmlFor="account-color">
          <h6>{localized('Account Color')}</h6>
        </label>
        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <input
            id="account-color"
            type="color"
            value={account.color}
            onBlur={this._saveChanges}
            onChange={(e) => this._onSetColor({ color: e.target.value })}
          />
          <div className="btn" style={{ marginLeft: 6 }} onClick={this._onResetColor}>
            {localized('Reset Account Color')}
          </div>
        </div>
        <h6>{localized('Account Settings')}</h6>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <div className="btn" onClick={this._onManageContacts}>
            {localized('Manage Contacts')}
          </div>
          <div className="btn" onClick={this._onReconnect}>
            {account.provider === 'gmail'
              ? localized('Re-authenticate...')
              : localized('Update Connection Settings...')}
          </div>
          {account.provider === 'office365' && (
            <div className="btn" onClick={this._onAddSharedMailbox}>
              {localized('Add Shared Mailbox...')}
            </div>
          )}
        </div>
        <h6>{localized('Local Data')}</h6>
        <div className="btn" onClick={this._onResetCache}>
          {localized('Rebuild Cache...')}
        </div>
      </div>
    );
  }
}

const onAccountUpdated = (account: Account, updates: Partial<Account>) =>
  Actions.updateAccount(account.id, updates);

// Keyed by account, so switching saves unsaved edits to the account they were made in. There's
// no account just after it's removed.
const PreferencesAccountPage = ({
  account,
  isOffline,
}: {
  account?: Account;
  isOffline: boolean;
}) =>
  account ? (
    <div className="container-accounts">
      <div className="accounts-content">
        <PreferencesAccount
          key={account.id}
          account={account}
          isOffline={isOffline}
          onAccountUpdated={onAccountUpdated}
        />
      </div>
    </div>
  ) : null;
PreferencesAccountPage.displayName = 'PreferencesAccountPage';

export default ListensToFluxStore(PreferencesAccountPage, {
  stores: [AccountStore, OnlineStatusStore],
  getStateFromStores: ({ accountId }: { accountId: string }) => ({
    account: AccountStore.accountForId(accountId),
    isOffline: !OnlineStatusStore.isAccountOnline(accountId),
  }),
});
