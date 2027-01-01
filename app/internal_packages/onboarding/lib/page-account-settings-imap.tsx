import { ipcRenderer } from 'electron';
import React from 'react';
import { localized, Account } from 'mailspring-exports';
import CreatePageForForm from './decorators/create-page-for-form';
import FormField from './form-field';
import { isValidDAVServer, serversOutsideDomain, usesDAV } from './onboarding-helpers';

const StandardIMAPPorts = [143, 993];
const StandardSMTPPorts = [25, 465, 587];
const StandardPortSecurity = {
  25: 'none',
  143: 'none',
  465: 'SSL / TLS',
  587: 'STARTTLS',
  993: 'SSL / TLS',
};

interface AccountIMAPSettingsFormProps {
  account: Account;
  errorFieldNames: string[];
  submitting: boolean;
  onConnect: () => void;
  onFieldChange: (
    event: { target: { id: string; value: any; type?: string; checked?: boolean } },
    opts?: { afterSetState: () => void }
  ) => void;
  onFieldKeyPress: (event: React.KeyboardEvent<HTMLElement>) => void;
}

const hasDAVSettings = (account: Account) =>
  ['dav_url', 'dav_username', 'dav_password'].some((field) => !!account.settings[field]);

// Fits the two columns; the open DAV row scrolls under the pinned buttons.
const WINDOW_SIZE = { width: 900, height: 610 };

class AccountIMAPSettingsForm extends React.Component<
  AccountIMAPSettingsFormProps,
  { davOpen: boolean; customPort: { imap: boolean; smtp: boolean } }
> {
  static displayName = 'AccountIMAPSettingsForm';

  _davRowEl: HTMLDivElement | null = null;
  _customPortEls: { imap?: HTMLInputElement | null; smtp?: HTMLInputElement | null } = {};
  _customPortOnFocus: string;

  // Open from the start when the account has DAV settings, so none is in effect unseen.
  // Values only get in through the open row, so it never needs to open for an error.
  state = {
    davOpen: hasDAVSettings(this.props.account),
    // Not derived from the port while typing, since 5877 passes through the standard 587.
    customPort: {
      imap: !StandardIMAPPorts.includes(this.props.account.settings.imap_port),
      smtp: !StandardSMTPPorts.includes(this.props.account.settings.smtp_port),
    },
  };

  static submitLabel = () => {
    return localized('Connect Account');
  };

  static titleLabel = () => {
    return localized('Set up Account');
  };

  static subtitleLabel = () => {
    return localized('Complete the IMAP and SMTP settings below to connect your account.');
  };

  // confirmServers means the servers came from unsigned DNS SRV records, so the user confirms
  // each host outside their domain by name before the password goes to it (RFC 6186 §6).
  static warningLabel = ({
    account,
    confirmServers,
  }: {
    account: Account;
    confirmServers?: boolean;
  }) => {
    if (!confirmServers) return null;
    const domain = account.emailAddress.split('@').pop();
    const hosts = serversOutsideDomain(account);
    if (hosts.length === 1) {
      return localized(
        `The server %@ is not part of %@. It came from that domain's DNS records, which can be forged, so connect only if your email provider runs it.`,
        hosts[0],
        domain
      );
    }
    if (hosts.length === 2) {
      return localized(
        `The servers %@ and %@ are not part of %@. They came from that domain's DNS records, which can be forged, so connect only if your email provider runs them.`,
        hosts[0],
        hosts[1],
        domain
      );
    }
    return null;
  };

  static validateAccount = (account: Account) => {
    let errorMessage = null;
    const errorFieldNames = [];

    if (!account.settings[`imap_username`] || !account.settings[`imap_password`]) {
      return { errorMessage, errorFieldNames, populated: false };
    }

    // Note: we explicitly don't check that an SMTP username / password
    // is provided because occasionally those gateways don't require them!

    for (const type of ['imap', 'smtp']) {
      if (!account.settings[`${type}_host`]) {
        return { errorMessage, errorFieldNames, populated: false };
      }
      if (!Number.isInteger(account.settings[`${type}_port`] / 1)) {
        errorMessage = localized('Please provide a valid port number.');
        errorFieldNames.push(`${type}_port`);
      }
    }

    if (!isValidDAVServer(account.settings.dav_url)) {
      errorMessage = localized(
        'Please provide a valid https:// address for the CalDAV/CardDAV server.'
      );
      errorFieldNames.push('settings.dav_url');
    }

    // Without its own password a DAV username would be sent with the mail password, to a
    // server that may not be the mail provider's.
    if (account.settings.dav_username?.trim() && !account.settings.dav_password) {
      errorMessage = localized('Please enter the password for the CalDAV/CardDAV username too.');
      errorFieldNames.push('settings.dav_password');
    }

    if (
      hasDAVSettings(account) &&
      !usesDAV(account, 'dav_calendar') &&
      !usesDAV(account, 'dav_contacts')
    ) {
      errorMessage = localized(
        'Please select Calendar, Contacts or both to use this server and login.'
      );
      errorFieldNames.push('settings.dav_calendar', 'settings.dav_contacts');
    }

    return { errorMessage, errorFieldNames, populated: true };
  };

  componentDidMount() {
    ipcRenderer.send('resize-window', WINDOW_SIZE);
  }

  // The row opens below the pinned buttons, so bring its fields into view.
  onOpenDAV = () => {
    this.setState({ davOpen: true }, () =>
      this._davRowEl?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    );
  };

  renderPortDropdown(protocol) {
    if (!['imap', 'smtp'].includes(protocol)) {
      throw new Error(`Can't render port dropdown for protocol '${protocol}'`);
    }
    const {
      account: { settings },
      submitting,
      onFieldKeyPress,
      onFieldChange,
    } = this.props;

    const field = `${protocol}_port`;
    const values = protocol === 'imap' ? StandardIMAPPorts : StandardSMTPPorts;
    const isCustom = this.state.customPort[protocol];

    // When you change the port, automatically switch the security setting to
    // the standard for that port. Lots of people don't update that field and
    // are getting confused.
    const matchSecurityToPort = (port: number, afterSetState?: () => void) =>
      onFieldChange(
        { target: { value: StandardPortSecurity[port], id: `settings.${protocol}_security` } },
        { afterSetState }
      );

    const onPortPicked = (event: React.ChangeEvent<HTMLSelectElement>) => {
      const port = Number(event.target.value);
      const custom = port === 0;

      this.setState({ customPort: { ...this.state.customPort, [protocol]: custom } }, () => {
        if (custom) {
          this._customPortEls[protocol]?.focus();
          this._customPortEls[protocol]?.select();
        }
      });
      onFieldChange(
        { target: { value: port, id: `settings.${field}` } },
        { afterSetState: () => !custom && matchSecurityToPort(port) }
      );
    };

    // Waits until the port is complete, since typing 5877 passes through 587. A typed port
    // never turns encryption off, as the box also loses focus when you switch windows midway.
    const onCustomPortDone = (input: HTMLInputElement, afterSetState?: () => void) => {
      const port = Number(input.value);
      // Keep a security setting chosen by hand if the port is only focused and left again.
      const edited = input.value !== this._customPortOnFocus;
      if (edited && values.includes(port) && StandardPortSecurity[port] !== 'none') {
        matchSecurityToPort(port, afterSetState);
      } else {
        afterSetState?.();
      }
    };

    return (
      <span>
        <label htmlFor={`settings.${field}`} className="beside">
          {localized('Port')}:
        </label>
        <select
          id={`settings.${field}`}
          tabIndex={0}
          value={isCustom ? 0 : settings[field]}
          disabled={submitting}
          onChange={onPortPicked}
        >
          {values.map((v) => (
            <option value={v} key={v}>
              {v}
            </option>
          ))}
          <option value={0} key="custom">
            {localized('Custom')}
          </option>
        </select>
        {isCustom && (
          <>
            <label htmlFor={`settings.${field}_custom`} className="sr-only">
              {localized('Custom Port')}
            </label>
            <input
              style={{
                width: 80,
                marginLeft: 6,
                height: 23,
              }}
              ref={(el) => {
                this._customPortEls[protocol] = el;
              }}
              id={`settings.${field}_custom`}
              tabIndex={0}
              value={settings[field]}
              disabled={submitting}
              onFocus={(e) => {
                this._customPortOnFocus = e.target.value;
              }}
              onBlur={(e) => onCustomPortDone(e.target)}
              onKeyPress={(e) => {
                // Enter submits the form without leaving the box.
                if (e.key === 'Enter') {
                  onCustomPortDone(e.currentTarget, () => onFieldKeyPress(e));
                }
              }}
              onChange={(e) =>
                onFieldChange({
                  target: { value: Number(e.target.value), id: `settings.${field}` },
                })
              }
            />
          </>
        )}
      </span>
    );
  }

  renderSecurityDropdown(protocol) {
    const {
      account: { settings },
      submitting,
      onFieldKeyPress,
      onFieldChange,
    } = this.props;

    return (
      <div>
        <span className="security-select">
          <label htmlFor={`settings.${protocol}_security`} className="beside">
            {localized('Security')}:
          </label>
          <select
            id={`settings.${protocol}_security`}
            tabIndex={0}
            value={settings[`${protocol}_security`]}
            disabled={submitting}
            onKeyPress={onFieldKeyPress}
            onChange={onFieldChange}
          >
            <option value="SSL / TLS" key="SSL / TLS">
              SSL / TLS
            </option>
            <option value="STARTTLS" key="STARTTLS">
              STARTTLS
            </option>
            <option value="none" key="none">
              {localized('None')}
            </option>
          </select>
        </span>
        <span className="allow-insecure-ssl">
          <input
            type="checkbox"
            id={`settings.${protocol}_allow_insecure_ssl`}
            disabled={submitting}
            checked={settings[`${protocol}_allow_insecure_ssl`] || false}
            onKeyPress={onFieldKeyPress}
            onChange={onFieldChange}
          />
          <label htmlFor={`settings.${protocol}_allow_insecure_ssl`} className="checkbox">
            {localized('Allow insecure SSL')}
          </label>
        </span>
      </div>
    );
  }

  renderFieldsForType(type) {
    return (
      <div>
        <FormField field={`settings.${type}_host`} title={localized('Server')} {...this.props} />
        <div style={{ textAlign: 'left' }}>
          {this.renderPortDropdown(type)}
          {this.renderSecurityDropdown(type)}
        </div>
        <FormField
          field={`settings.${type}_username`}
          title={localized('Username')}
          {...this.props}
        />
        <FormField
          field={`settings.${type}_password`}
          title={localized('Password')}
          type="password"
          {...this.props}
        />
        {type === 'imap' && (
          <FormField
            field={`settings.container_folder`}
            title={localized('Custom Container Folder')}
            {...this.props}
          />
        )}
      </div>
    );
  }

  renderDAVFields() {
    if (!this.state.davOpen) {
      return (
        <div className="dav-row closed">
          <button
            type="button"
            className="dav-open"
            disabled={this.props.submitting}
            onClick={this.onOpenDAV}
          >
            {localized('CalDAV/CardDAV server (optional)...')}
          </button>
        </div>
      );
    }
    const { account, submitting, onFieldChange, onFieldKeyPress } = this.props;
    const services = [
      { field: 'dav_calendar' as const, label: localized('Calendar') },
      { field: 'dav_contacts' as const, label: localized('Contacts') },
    ];
    return (
      <div
        className="dav-row"
        ref={(el) => {
          this._davRowEl = el;
        }}
      >
        <div className="col-heading">{localized('CalDAV/CardDAV Server (optional)')}:</div>
        <div className="dav-fields">
          <FormField field={`settings.dav_url`} title={localized('Server')} {...this.props} />
          <FormField
            field={`settings.dav_username`}
            title={localized('Username')}
            {...this.props}
          />
          <FormField
            field={`settings.dav_password`}
            title={localized('Password')}
            type="password"
            {...this.props}
          />
        </div>
        <div className="dav-use-for" role="group" aria-labelledby="dav-use-for-label">
          <label id="dav-use-for-label" className="beside">
            {localized('Use for')}:
          </label>
          {services.map(({ field, label }) => (
            <span key={field}>
              <input
                type="checkbox"
                id={`settings.${field}`}
                disabled={submitting}
                checked={usesDAV(account, field)}
                onKeyPress={onFieldKeyPress}
                onChange={onFieldChange}
              />
              <label htmlFor={`settings.${field}`} className="checkbox">
                {label}
              </label>
            </span>
          ))}
        </div>
      </div>
    );
  }

  render() {
    return (
      <>
        <div className="twocol">
          <div className="col">
            <div className="col-heading">{localized('Incoming Mail')} (IMAP):</div>
            {this.renderFieldsForType('imap')}
          </div>
          <div className="col">
            <div className="col-heading">{localized('Outgoing Mail')} (SMTP):</div>
            {this.renderFieldsForType('smtp')}
          </div>
        </div>
        {this.renderDAVFields()}
      </>
    );
  }
}

export default CreatePageForForm(AccountIMAPSettingsForm);
