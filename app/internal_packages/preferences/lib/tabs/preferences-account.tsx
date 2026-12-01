/* eslint global-require: 0 */
import fs from 'fs';
import classnames from 'classnames';
import React, { Component } from 'react';
import { shell, ipcRenderer } from 'electron';
import {
  ListensToFluxStore,
  SettingsGroup,
  SettingsRow,
  SVGIcons,
  TextField,
  TextSelect,
} from 'mailspring-component-kit';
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
import { AccountIcon } from '../account-icon';
import { accountStatus } from '../account-status';
import { confirm } from './confirm';

interface PreferencesAccountProps {
  account: Account;
  isOffline: boolean;
  onAccountUpdated: (account: Account, updates: Partial<Account>) => void;
}

interface PreferencesAccountState {
  /** The color being picked, which changes as the pointer moves; null when not picking. */
  color: string | null;
  isResettingCache: boolean;
}

export class PreferencesAccount extends Component<
  PreferencesAccountProps,
  PreferencesAccountState
> {
  state: PreferencesAccountState = {
    color: null,
    isResettingCache: this._isResettingCache(),
  };

  _unlisten: () => void;

  componentDidMount() {
    this._unlisten = Actions.mailsyncProcessExited.listen(this._updateIsResettingCache);
  }

  componentWillUnmount() {
    this._unlisten();
    this._saveColor();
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

  _saveChanges = (updates: Partial<Account>) => {
    this.props.onAccountUpdated(this.props.account, updates);
  };

  _saveColor() {
    const { color } = this.state;
    if (color !== null) {
      this._saveChanges({ color });
    }
  }

  _isResettingCache() {
    return AppEnv.mailsyncBridge.isResettingCache(this.props.account.id);
  }

  _updateIsResettingCache = () => {
    this.setState({ isResettingCache: this._isResettingCache() });
  };

  // Handlers

  // Accounts with no label load with their email as the label.
  _onLabelUpdated = (newLabel: string) => {
    const label = newLabel || this.props.account.emailAddress;
    this._saveChanges({ label });
    return label;
  };

  _onAccountAutoaddressUpdated = (updates: Partial<AccountAutoaddress>) => {
    this._saveChanges({ autoaddress: { ...this.props.account.autoaddress, ...updates } });
  };

  // Empties the field for the next alias.
  _onAccountAliasCreated = (newAlias: string) => {
    this._saveChanges({ aliases: [...this.props.account.aliases, this._makeAlias(newAlias)] });
    return '';
  };

  // Only the remove button removes an alias, so clearing one puts it back.
  _onAccountAliasUpdated = (newAlias: string, alias: string, idx: number) => {
    if (!newAlias) {
      return alias;
    }
    const coercedAlias = this._makeAlias(newAlias);
    const aliases = this.props.account.aliases.slice();
    let defaultAlias = this.props.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = coercedAlias;
    }
    aliases[idx] = coercedAlias;
    this._saveChanges({ aliases, defaultAlias });
    return coercedAlias;
  };

  _onAccountAliasRemoved = (alias: string, idx: number) => {
    const aliases = this.props.account.aliases.slice();
    let defaultAlias = this.props.account.defaultAlias;
    if (defaultAlias === alias) {
      defaultAlias = null;
    }
    aliases.splice(idx, 1);
    this._saveChanges({ aliases, defaultAlias });
  };

  _onDefaultAliasSelected = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const defaultAlias = event.target.value === 'None' ? null : event.target.value;
    this._saveChanges({ defaultAlias });
  };

  _onReconnect = async () => {
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: await KeyManager.insertAccountSecrets(this.props.account),
    });
  };

  _onResetCache = () => {
    const { account } = this.props;
    const confirmed = confirm({
      message: localized('Rebuild the cache for %@?', account.label),
      detail: account.rolesAreFixedByServer()
        ? localized(
            `This downloads the account's mail again. Its drafts and scheduled messages saved only on this computer will be lost.`
          )
        : localized(
            `This downloads the account's mail again. Its drafts, scheduled messages and folder mapping saved only on this computer will be lost.`
          ),
      action: localized('Rebuild'),
    });
    if (confirmed) {
      AppEnv.mailsyncBridge.resetCacheForAccount(account);
      this._updateIsResettingCache();
    }
  };

  _onRemoveAccount = () => {
    const { account } = this.props;
    const accounts = AccountStore.accounts();
    const idx = accounts.findIndex(({ id }) => id === account.id);
    const nearest = accounts[idx - 1] || accounts[idx + 1];

    const detail = [
      localized(
        'This removes the account and its mail. Its settings, drafts and scheduled messages saved only on this computer will be lost.'
      ),
    ];
    if (account.provider === 'gmail') {
      detail.push(
        localized(
          `If you use this account in Mailspring on another computer, you'll need to reconnect it there.`
        )
      );
    }
    if (!nearest) {
      detail.push(localized('This is your only account, so Mailspring will restart.'));
    }

    const confirmed = confirm({
      message: localized('Remove %@ from this computer?', account.label),
      detail: detail.join('\n\n'),
      action: localized('Remove'),
    });
    if (!confirmed) {
      return;
    }
    Actions.removeAccount(account.id);
    if (nearest) {
      Actions.switchPreferencesTab('Account', { accountId: nearest.id });
    }
  };

  _onAddSharedMailbox = () => {
    // Intentionally omits account secrets — the shared mailbox flow runs a fresh
    // OAuth sign-in and only needs the provider to route to the right settings page.
    ipcRenderer.send('command', 'application:add-account', {
      existingAccountJSON: this.props.account.toJSON(),
      o365SharedMailbox: true,
    });
  };

  _onManageContacts = () => {
    ipcRenderer.send('command', 'application:show-contacts', {});
  };

  _onSetColor = (color: string) => {
    // TODO: Ensure that the account color is updated in all places where it is displayed:
    // - internal_packages/composer/lib/account-contict-field.tsx
    // - internal_packages/contacts/lib/ContactsList.tsx
    // - internal_packages/preferecnes/lib/preferences-account-list.tsx
    // - internal/packages/thread-list/lib/thread-lib-participants.tsx
    // - src/components/outline-view.tsx
    this.setState({ color });
  };

  _onColorBlur = () => {
    this._saveColor();
    this.setState({ color: null });
  };

  _onResetColor = () => {
    this.setState({ color: null });
    this._saveChanges({ color: '' });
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

  _problemMessage(account: Account) {
    switch (account.syncState) {
      case Account.SYNC_STATE_AUTH_FAILED:
        return this._authFailureMessage(account);
      case Account.SYNC_STATE_ERROR:
        return localized(
          `Mailspring encountered errors syncing this account. Crash reports have been sent to the Mailspring team and we'll work to fix these errors in the next release.`
        );
      default:
        return localized(
          `Mailspring can't connect to %@ and will keep retrying. This usually means your computer is offline. If your internet connection is working, your mail provider may be having trouble.`,
          account.settings.imap_host || account.emailAddress
        );
    }
  }

  _renderProblem() {
    const { account, isOffline } = this.props;
    const status = accountStatus(account, isOffline);
    if (!status) {
      return null;
    }
    return (
      <SettingsGroup>
        <SettingsRow
          label={
            <div className="account-problem">
              {status.icon}
              {status.label}
            </div>
          }
          hint={this._problemMessage(account)}
        >
          <div className="settings-row-controls">
            {account.hasSyncStateError() ? (
              <button className="btn" onClick={this._onReconnect}>
                {localized('Reconnect')}
              </button>
            ) : (
              <button className="btn" onClick={() => AppEnv.mailsyncBridge.sendSyncMailNow()}>
                {localized('Try now')}
              </button>
            )}
            <button className="btn" onClick={this._onShowErrorDetails}>
              {localized('Error Details...')}
            </button>
          </div>
        </SettingsRow>
      </SettingsGroup>
    );
  }

  // Keyed by position, so saving an alias doesn't replace its field, which would save it again.
  _renderAlias = (alias: string, idx: number) => (
    <SettingsRow key={idx}>
      <TextField
        aria-label={localized('Aliases')}
        value={alias}
        placeholder={alias}
        onSave={(newAlias) => this._onAccountAliasUpdated(newAlias, alias, idx)}
        saveOnUnmount
      />
      <button
        className="btn-ghost account-alias-remove"
        title={localized('Remove %@', alias)}
        aria-label={localized('Remove %@', alias)}
        onClick={() => this._onAccountAliasRemoved(alias, idx)}
      >
        <SVGIcons.Remove />
      </button>
    </SettingsRow>
  );

  render() {
    const { account } = this.props;
    const { isResettingCache } = this.state;
    const { aliases, autoaddress, emailAddress, label, name, provider } = account;

    return (
      <div className="container-account">
        <div className="account-header">
          <AccountIcon provider={provider} size={32} />
          <div>
            <div className="account-header-label">{label}</div>
            {label !== emailAddress && <div className="account-header-email">{emailAddress}</div>}
          </div>
        </div>
        {this._renderProblem()}
        <SettingsGroup>
          <SettingsRow label={localized('Account Label')}>
            <TextField
              aria-label={localized('Account Label')}
              value={label}
              placeholder={emailAddress}
              onSave={this._onLabelUpdated}
              saveOnUnmount
            />
          </SettingsRow>
          <SettingsRow label={localized('Sender Name')}>
            <TextField
              aria-label={localized('Sender Name')}
              value={name}
              placeholder={emailAddress}
              onSave={(newName) => this._saveChanges({ name: newName })}
              saveOnUnmount
            />
          </SettingsRow>
          <SettingsRow label={localized('Account Color')}>
            <div className="settings-row-controls">
              <button className="btn" onClick={this._onResetColor}>
                {localized('Reset Account Color')}
              </button>
              <input
                type="color"
                aria-label={localized('Account Color')}
                value={this.state.color ?? account.color}
                onChange={(e) => this._onSetColor(e.target.value)}
                onBlur={this._onColorBlur}
              />
            </div>
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup
          heading={localized('Aliases')}
          footnote={localized(
            'You may need to configure aliases with your mail provider (Outlook, Gmail) before using them.'
          )}
        >
          {aliases.map(this._renderAlias)}
          <SettingsRow>
            <TextField
              aria-label={localized('Add alias')}
              value=""
              placeholder={localized('Add alias')}
              onSave={this._onAccountAliasCreated}
              saveOnUnmount
            />
          </SettingsRow>
          {aliases.length > 0 && (
            <SettingsRow label={localized('Default for new messages')}>
              <TextSelect
                aria-label={localized('Default for new messages')}
                value={account.defaultAlias || 'None'}
                onChange={this._onDefaultAliasSelected}
              >
                <option value="None">{`${name} <${emailAddress}>`}</option>
                {aliases.map((alias, idx) => (
                  <option key={`alias-${idx}`} value={alias}>
                    {alias}
                  </option>
                ))}
              </TextSelect>
            </SettingsRow>
          )}
        </SettingsGroup>
        <SettingsGroup heading={localized('Automatic CC / BCC')}>
          <SettingsRow label={localized('When composing, automatically')}>
            <TextSelect
              aria-label={localized('Automatically CC or BCC recipients')}
              value={autoaddress.type}
              onChange={(e) =>
                this._onAccountAutoaddressUpdated({ type: e.target.value as 'cc' | 'bcc' })
              }
            >
              <option value="cc">{localized('Cc')}</option>
              <option value="bcc">{localized('Bcc')}</option>
            </TextSelect>
          </SettingsRow>
          <SettingsRow>
            <TextField
              aria-label={localized('Comma-separated email addresses to automatically CC or BCC')}
              value={autoaddress.value}
              placeholder={localized('Comma-separated email addresses')}
              onSave={(value) => this._onAccountAutoaddressUpdated({ value })}
              saveOnUnmount
            />
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup heading={localized('Account Settings')}>
          <SettingsRow label={localized('Contacts')}>
            <button
              className="btn"
              aria-label={localized('Manage Contacts')}
              onClick={this._onManageContacts}
            >
              {localized('Manage')}
            </button>
          </SettingsRow>
          <SettingsRow label={localized('Connection')}>
            {provider === 'gmail' ? (
              <button className="btn" onClick={this._onReconnect}>
                {localized('Re-authenticate...')}
              </button>
            ) : (
              <button
                className="btn"
                aria-label={localized('Update Connection Settings...')}
                onClick={this._onReconnect}
              >
                {localized('Update Settings...')}
              </button>
            )}
          </SettingsRow>
          {provider === 'office365' && (
            <SettingsRow label={localized('Shared Mailboxes')}>
              <button
                className="btn"
                aria-label={localized('Add Shared Mailbox...')}
                onClick={this._onAddSharedMailbox}
              >
                {localized('Add...')}
              </button>
            </SettingsRow>
          )}
        </SettingsGroup>
        <SettingsGroup heading={localized('Local Data')}>
          <SettingsRow label={localized('Cache')}>
            <button
              className={classnames('btn', { 'btn-disabled': isResettingCache })}
              disabled={isResettingCache}
              aria-label={localized('Rebuild Cache...')}
              onClick={this._onResetCache}
            >
              {localized('Rebuild...')}
            </button>
          </SettingsRow>
        </SettingsGroup>
        <button className="btn account-remove" onClick={this._onRemoveAccount}>
          {localized('Remove Account...')}
        </button>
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
    <PreferencesAccount
      key={account.id}
      account={account}
      isOffline={isOffline}
      onAccountUpdated={onAccountUpdated}
    />
  ) : null;
PreferencesAccountPage.displayName = 'PreferencesAccountPage';

export default ListensToFluxStore(PreferencesAccountPage, {
  stores: [AccountStore, OnlineStatusStore],
  getStateFromStores: ({ accountId }: { accountId: string }) => ({
    account: AccountStore.accountForId(accountId),
    isOffline: !OnlineStatusStore.isAccountOnline(accountId),
  }),
});
