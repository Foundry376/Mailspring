import { ipcRenderer } from 'electron';
import React from 'react';
import { localized, Account } from 'mailspring-exports';
import CreatePageForForm from './decorators/create-page-for-form';
import FormField from './form-field';
import { isValidCalDAVServer, serversOutsideDomain } from './onboarding-helpers';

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

const CALENDAR_FIELDS = ['caldav_url', 'caldav_username', 'caldav_password'];

// The window fits the two columns; the calendar row, once open, needs more.
const WINDOW_SIZE = { width: 900, height: 660 };
const WINDOW_SIZE_WITH_CALENDAR = { width: 900, height: 740 };

class AccountIMAPSettingsForm extends React.Component<
  AccountIMAPSettingsFormProps,
  { calendarOpen: boolean }
> {
  static displayName = 'AccountIMAPSettingsForm';

  // Open from the start when the account has calendar settings, so none is in effect unseen.
  // Values only get in through the open row, so it never needs to open for an error.
  state = {
    calendarOpen: CALENDAR_FIELDS.some((field) => !!this.props.account.settings[field]),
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

    if (!isValidCalDAVServer(account.settings.caldav_url)) {
      errorMessage = localized('Please provide a valid https:// address for the calendar server.');
      errorFieldNames.push('settings.caldav_url');
    }

    // Without its own password a calendar username would be sent with the mail password, to a
    // server that may not be the mail provider's.
    if (account.settings.caldav_username?.trim() && !account.settings.caldav_password) {
      errorMessage = localized('Please enter the password for the calendar username too.');
      errorFieldNames.push('settings.caldav_password');
    }

    return { errorMessage, errorFieldNames, populated: true };
  };

  componentDidMount() {
    ipcRenderer.send(
      'resize-window',
      this.state.calendarOpen ? WINDOW_SIZE_WITH_CALENDAR : WINDOW_SIZE
    );
  }

  onOpenCalendar = () => {
    this.setState({ calendarOpen: true });
    ipcRenderer.send('resize-window', WINDOW_SIZE_WITH_CALENDAR);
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
        <label htmlFor={`settings.${field}`}>{localized('Port')}:</label>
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
        <span>
          <label htmlFor={`settings.${protocol}_security`}>{localized('Security')}:</label>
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
        <span style={{ paddingLeft: '20px', paddingTop: '10px' }}>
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

  // One row under both columns. The login is for a calendar hosted apart from the mail; left
  // empty, the calendar server gets the IMAP login.
  renderCalendarFields() {
    if (!this.state.calendarOpen) {
      return (
        <div className="calendar-row closed">
          <button
            type="button"
            className="calendar-open"
            disabled={this.props.submitting}
            onClick={this.onOpenCalendar}
          >
            {localized('Calendar server (CalDAV, optional)...')}
          </button>
        </div>
      );
    }
    return (
      <div className="calendar-row">
        <div className="col-heading">{localized('Calendar (CalDAV, optional)')}:</div>
        <div className="calendar-fields">
          <FormField field={`settings.caldav_url`} title={localized('Server')} {...this.props} />
          <FormField
            field={`settings.caldav_username`}
            title={localized('Username')}
            {...this.props}
          />
          <FormField
            field={`settings.caldav_password`}
            title={localized('Password')}
            type="password"
            {...this.props}
          />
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
        {this.renderCalendarFields()}
      </>
    );
  }
}

export default CreatePageForForm(AccountIMAPSettingsForm);
