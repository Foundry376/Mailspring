import { shell } from 'electron';
import React from 'react';
import ReactDOM from 'react-dom';
import { RetinaImg, LoadingSpinner } from 'mailspring-component-kit';
import { localized, Account } from 'mailspring-exports';

import * as OnboardingActions from '../onboarding-actions';
import { finalizeAndValidateAccount, missingDAVService } from '../onboarding-helpers';
import FormErrorMessage from '../form-error-message';
import AccountProviders from '../account-providers';
import { forgetCertificateIfServerChanged } from '../certificate-review';

let didWarnAboutGmailIMAP = false;

const CreatePageForForm = (FormComponent: React.ComponentType<any> & Record<string, any>) => {
  return class Composed extends React.Component<
    { account: Account; confirmServers?: boolean },
    {
      account: Account;
      submitting?: boolean;
      populated?: boolean;
      errorMessage?: string;
      errorStatusCode: number;
      errorFieldNames: string[];
      errorLog: string;
    }
  > {
    static displayName = FormComponent.displayName;

    _formEl: HTMLFormElement;

    constructor(props) {
      super(props);

      this.state = Object.assign(
        {
          account: this.props.account.clone(),
          errorFieldNames: [],
          errorMessage: null,
        },
        FormComponent.validateAccount(this.props.account)
      );
    }

    componentDidMount() {
      this._applyFocus();
    }

    componentDidUpdate(prevProps, prevState) {
      // Connecting disables the fields, which drops the focus. Other updates must leave it
      // alone, since a menu may have it or it may be moving between fields.
      if (prevState.submitting && !this.state.submitting) {
        this._applyFocus();
      }
    }

    _applyFocus() {
      const anyInputFocused = document.activeElement && document.activeElement.nodeName === 'INPUT';
      if (anyInputFocused) {
        return;
      }

      const inputs = Array.from(
        (ReactDOM.findDOMNode(this) as HTMLElement).querySelectorAll('input')
      );
      if (inputs.length === 0) {
        return;
      }

      for (const input of inputs) {
        if (input.value === '') {
          input.focus();
          return;
        }
      }
      inputs[0].focus();
    }

    _isValid() {
      const { populated, errorFieldNames } = this.state;
      return errorFieldNames.length === 0 && populated;
    }

    onFieldChange = (
      event: { target: { id: string; value: any; type?: string; checked?: boolean } },
      { afterSetState }: { afterSetState?: () => void } = {}
    ) => {
      const next = this.state.account.clone();

      let val = event.target.value;
      if (event.target.type === 'checkbox') {
        val = event.target.checked;
      }
      if (event.target.id === 'emailAddress') {
        val = `${val}`.trim();
      }

      if (event.target.id.includes('.')) {
        const [parent, key] = event.target.id.split('.');
        if (parent === 'settings' && next.settings[key] !== val) {
          forgetCertificateIfServerChanged(next, key);
        }
        next[parent][key] = val;
      } else {
        next[event.target.id] = val;
      }

      const { errorFieldNames, errorMessage, populated } = FormComponent.validateAccount(next);

      this.setState(
        {
          account: next,
          errorFieldNames,
          errorMessage,
          populated,
          errorStatusCode: null,
        },
        afterSetState
      );
    };

    onSubmit = () => {
      OnboardingActions.setAccount(this.state.account);
      if (this._formEl.submit) {
        this.setState({ submitting: true });
        this._formEl.submit();
      } else {
        this.onConnect();
      }
    };

    onFieldKeyPress = (event: React.KeyboardEvent<HTMLElement>) => {
      if (!this._isValid()) {
        return;
      }
      if (['Enter', 'Return'].includes(event.key)) {
        this.onSubmit();
      }
    };

    onBack = () => {
      OnboardingActions.setAccount(this.state.account);
      OnboardingActions.moveToPreviousPage();
    };

    onConnect = (updatedAccount?: Account) => {
      const account = updatedAccount || this.state.account;
      const providerConfig = AccountProviders.find(({ provider }) => provider === account.provider);

      // warn users about authenticating a Gmail or Google Apps account via IMAP
      // and allow them to go back
      if (
        !didWarnAboutGmailIMAP &&
        account.provider === 'imap' &&
        account.settings.imap_host &&
        account.settings.imap_host.includes('imap.gmail.com')
      ) {
        didWarnAboutGmailIMAP = true;
        const buttonIndex = require('@electron/remote').dialog.showMessageBoxSync({
          type: 'warning',
          buttons: [localized('Go Back'), localized('Continue')],
          message: localized('Are you sure?'),
          detail: localized(
            `This looks like a Gmail account! While it's possible to setup an App Password and connect to Gmail via IMAP, Mailspring also supports Google OAuth. Go back and select "Gmail & Google Apps" from the provider screen.`
          ),
        });
        if (buttonIndex === 0) {
          OnboardingActions.moveToPage('account-choose');
          return;
        }
      }

      this.setState({ submitting: true });

      finalizeAndValidateAccount(account)
        .then((validated) => {
          OnboardingActions.moveToPage('account-onboarding-success');
          OnboardingActions.finishAndAddAccount(validated);
        })
        .catch((err) => {
          const isBasicForm = FormComponent.displayName === 'AccountBasicSettingsForm';
          // No credentials have gone to a server whose certificate was rejected. The user
          // reviews the certificates, and accepting them retries with their fingerprints.
          if (err.certificates?.length) {
            this.setState({ submitting: false });
            OnboardingActions.setAccount(account, { rejectedCertificates: err.certificates });
            // From the template-based form, Back leads to the full settings, where a wrong
            // guessed host or username can be corrected if connecting still fails.
            if (account.provider === 'imap' && isBasicForm) {
              OnboardingActions.moveToPage('account-settings-imap');
            }
            OnboardingActions.moveToPage('account-certificate');
            return;
          }
          // If we're connecting from the `basic` settings page with an IMAP account,
          // the settings are from a template. If authentication fails, move the user
          // to the full settings since our guesses may have been wrong.
          // TODO: Potentially show Authentication Errors on this simple screen?
          if (account.provider === 'imap' && isBasicForm) {
            // Advice means a rejected TLS handshake, which "Allow insecure SSL" fixes.
            // Both services, since an IMAP failure short-circuits before SMTP is tested.
            if (err.errorAdvice) {
              const relaxed = account.clone();
              relaxed.settings.imap_allow_insecure_ssl = true;
              relaxed.settings.smtp_allow_insecure_ssl = true;
              OnboardingActions.setAccount(relaxed);
            }
            OnboardingActions.moveToPage('account-settings-imap');
            return;
          }
          let errorMessage = err.message;
          const errorFieldNames = [];
          if (['caldav', 'carddav', 'dav'].includes(err.errorService)) {
            // The DAV checks run only once IMAP has connected, so the fault is in the DAV fields.
            const missing = missingDAVService(err.errorCode, account);
            if (missing) {
              errorMessage = missing.message;
              errorFieldNames.push(missing.field);
            } else if (err.errorCode === 'ErrorAuthentication') {
              errorFieldNames.push('settings.dav_username');
              errorFieldNames.push('settings.dav_password');
            } else {
              errorFieldNames.push('settings.dav_url');
            }
          } else if (err.errorCode === 'ErrorAuthentication') {
            if (err.errorService === 'smtp') {
              errorFieldNames.push('settings.smtp_username');
              errorFieldNames.push('settings.smtp_password');
            } else {
              errorFieldNames.push('settings.imap_username');
              errorFieldNames.push('settings.imap_password');
            }
          }

          if (providerConfig.note) {
            const node = document.createElement('div');
            ReactDOM.render(providerConfig.note, node);
            let note = node.innerText;
            const link = node.querySelector('a');
            if (link) {
              note += '\n' + link.getAttribute('href');
            }
            err.rawLog = note + '\n\n' + err.rawLog;
          }
          this.setState({
            errorMessage,
            errorStatusCode: err.statusCode,
            errorLog: err.rawLog,
            errorFieldNames,
            submitting: false,
          });
        });
    };

    _renderButton() {
      const { account, submitting } = this.state;
      const buttonLabel = FormComponent.submitLabel(account);

      // We're not on the last page.
      if (submitting) {
        return (
          <button className="btn btn-large btn-disabled btn-add-account spinning">
            <LoadingSpinner size={15} />
            {localized('Adding account')}&hellip;
          </button>
        );
      }

      if (!this._isValid()) {
        return (
          <button className="btn btn-large btn-gradient btn-disabled btn-add-account">
            {buttonLabel}
          </button>
        );
      }

      return (
        <button className="btn btn-large btn-gradient btn-add-account" onClick={this.onSubmit}>
          {buttonLabel}
        </button>
      );
    }

    // When a user enters the wrong credentials, show a message that could
    // help with common problems. For instance, they may need an app password,
    // or to enable specific settings with their provider.
    _renderCredentialsNote() {
      const { errorStatusCode, account } = this.state;
      if (errorStatusCode !== 401) {
        return false;
      }
      let message;
      let articleURL;
      if (account.emailAddress.includes('@yahoo.com')) {
        message = localized('Have you enabled access through Yahoo?');
        articleURL = 'https://getmailspring.com/docs/adding-a-yahoo-account';
      } else {
        message = localized('Some providers require an app password.');
        articleURL = 'https://getmailspring.com/docs/two-factor-authentication-app-passwords';
      }
      // We don't use a FormErrorMessage component because the content
      // we need to display has HTML.
      return (
        <div className="message error">
          {message}&nbsp;
          <a
            href=""
            style={{ cursor: 'pointer' }}
            onClick={() => {
              shell.openExternal(articleURL);
            }}
          >
            {localized('Learn more')}.
          </a>
        </div>
      );
    }

    render() {
      const { account, errorMessage, errorFieldNames, errorLog, submitting } = this.state;
      const providerConfig = AccountProviders.find(({ provider }) => provider === account.provider);

      if (!providerConfig) {
        throw new Error(`Cannot find account provider ${account.provider}`);
      }

      const hideTitle = errorMessage && errorMessage.length > 120;
      const warning = FormComponent.warningLabel?.({
        account,
        confirmServers: this.props.confirmServers,
      });

      return (
        <div className={`page account-setup ${FormComponent.displayName}`}>
          <div className="logo-container">
            <RetinaImg
              style={{ backgroundColor: providerConfig.color, borderRadius: 44 }}
              name={providerConfig.headerIcon}
              mode={RetinaImg.Mode.ContentPreserve}
              className="logo"
            />
          </div>
          {hideTitle ? (
            <div style={{ height: 20 }} />
          ) : (
            <h2>{FormComponent.titleLabel(providerConfig)}</h2>
          )}
          {warning && !errorMessage ? (
            // Not a FormErrorMessage, which would turn the hostnames in the warning into links.
            <div className="message error">{warning}</div>
          ) : (
            <FormErrorMessage
              log={errorLog}
              message={errorMessage}
              empty={FormComponent.subtitleLabel(providerConfig)}
            />
          )}
          {this._renderCredentialsNote()}
          <FormComponent
            ref={(el) => {
              this._formEl = el;
            }}
            account={account}
            errorFieldNames={errorFieldNames}
            submitting={submitting}
            onFieldChange={this.onFieldChange}
            onFieldKeyPress={this.onFieldKeyPress}
            onConnect={this.onConnect}
          />
          <div className="footer">
            <div className="btn btn-large btn-gradient" onClick={this.onBack}>
              {localized('Back')}
            </div>
            {this._renderButton()}
          </div>
        </div>
      );
    }
  };
};

export default CreatePageForForm;
