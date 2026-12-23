import { ipcRenderer } from 'electron';
import React from 'react';
import { localized, Account } from 'mailspring-exports';
import CreatePageForForm from './decorators/create-page-for-form';
import FormField from './form-field';
import { isValidDAVServer, serversOutsideDomain } from './onboarding-helpers';

const StandardIMAPPorts = [143, 993];
const StandardSMTPPorts = [25, 465, 587];

interface AccountIMAPSettingsFormProps {
  account: Account;
  errorFieldNames: string[];
  submitting: boolean;
  onConnect: () => void;
  onFieldChange: (
    event: { target: { id: string; value: any; type?: string; checked?: boolean } },
    opts?: { afterSetState: () => void }
  ) => void;
  onFieldKeyPress: () => void;
}

const DAV_FIELDS = ['dav_url', 'dav_username', 'dav_password'];

// The sync engine reads a missing one as true, so the boxes show it ticked.
const usesDAV = (account: Account, service: 'dav_calendar' | 'dav_contacts') =>
  account.settings[service] !== false;

// Onboarding's labels sit above their control; this style puts one beside it.
const LABEL_BESIDE = { width: 'auto', marginRight: 8 };

// Fits the two columns. The open DAV row scrolls under the pinned buttons instead.
const WINDOW_SIZE = { width: 900, height: 610 };

class AccountIMAPSettingsForm extends React.Component<
  AccountIMAPSettingsFormProps,
  { davOpen: boolean }
> {
  static displayName = 'AccountIMAPSettingsForm';

  _davRowEl: HTMLDivElement | null = null;

  // Open from the start when the account has DAV settings, so none is in effect unseen.
  // Values only get in through the open row, so it never needs to open for an error.
  state = {
    davOpen: DAV_FIELDS.some((field) => !!this.props.account.settings[field]),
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

    const davEntered = DAV_FIELDS.some((field) => !!account.settings[field]);
    if (davEntered && !usesDAV(account, 'dav_calendar') && !usesDAV(account, 'dav_contacts')) {
      errorMessage = localized(
        'Please tick Calendar, Contacts or both to use this server and login.'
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
    const isStandard = Number.isInteger(settings[field]) && values.includes(settings[field]);
    const customValue = isStandard ? '0' : settings[field];

    // When you change the port, automatically switch the security setting to
    // the standard for that port. Lots of people don't update that field and
    // are getting confused.
    const onPortChange = (event: { target: { value: string; id: string } }) => {
      const port = Number(event.target.value);

      onFieldChange(
        { target: { value: port, id: event.target.id } },
        {
          afterSetState: () => {
            if (port === 143 && settings.imap_security !== 'none') {
              onFieldChange({ target: { value: 'none', id: 'settings.imap_security' } });
            }
            if (port === 993 && settings.imap_security !== 'SSL / TLS') {
              onFieldChange({ target: { value: 'SSL / TLS', id: 'settings.imap_security' } });
            }
            if (port === 25 && settings.smtp_security !== 'none') {
              onFieldChange({ target: { value: 'none', id: 'settings.smtp_security' } });
            }
            if (port === 465 && settings.smtp_security !== 'SSL / TLS') {
              onFieldChange({ target: { value: 'SSL / TLS', id: 'settings.smtp_security' } });
            }
            if (port === 587 && settings.smtp_security !== 'STARTTLS') {
              onFieldChange({ target: { value: 'STARTTLS', id: 'settings.smtp_security' } });
            }
          },
        }
      );
    };

    return (
      <span>
        <label htmlFor={`settings.${field}`} style={LABEL_BESIDE}>
          {localized('Port')}:
        </label>
        <select
          id={`settings.${field}`}
          tabIndex={0}
          value={settings[field]}
          disabled={submitting}
          onChange={onPortChange}
        >
          {values.map((v) => (
            <option value={v} key={v}>
              {v}
            </option>
          ))}
          <option value={customValue} key="custom">
            {localized('Custom')}
          </option>
        </select>
        {!isStandard && (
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
              id={`settings.${field}_custom`}
              tabIndex={0}
              value={settings[field]}
              disabled={submitting}
              onKeyPress={onFieldKeyPress}
              onChange={(e) =>
                onPortChange({
                  target: { value: e.target.value, id: `settings.${field}` },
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
        <span style={{ marginRight: 20 }}>
          <label htmlFor={`settings.${protocol}_security`} style={LABEL_BESIDE}>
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
        {/* Wraps below the dropdown as a whole where a language's text doesn't fit beside it. */}
        <span style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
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

  // One row under both columns, for calendars and contacts hosted apart from the mail. A ticked
  // service uses the server, or discovery without one, and the login, or the IMAP login without
  // one.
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
        <div style={{ textAlign: 'left' }}>
          <label style={LABEL_BESIDE}>{localized('Use for')}:</label>
          {services.map(({ field, label }) => (
            <span key={field} style={{ paddingRight: '20px' }}>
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
