import dns from 'dns';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { Account, AccountStore } from 'mailspring-exports';
import * as OnboardingActions from '../lib/onboarding-actions';
import * as OnboardingHelpers from '../lib/onboarding-helpers';
import { AccountBasicSettingsForm } from '../lib/page-account-settings';
import AccountIMAPSettingsPage from '../lib/page-account-settings-imap';

// Answers the implicit-TLS IMAP and submission SRV queries for `domain` with `target`.
function stubSrvTarget(domain: string, target: string) {
  spyOn(dns.Resolver.prototype, 'resolveSrv').andCallFake((name, callback) => {
    if (name === `_imaps._tcp.${domain}`) {
      return callback(null, [{ priority: 0, weight: 1, port: 993, name: target }]);
    }
    if (name === `_submissions._tcp.${domain}`) {
      return callback(null, [{ priority: 0, weight: 1, port: 465, name: target }]);
    }
    callback(new Error('ENOTFOUND'));
  });
}

function formFor(emailAddress: string) {
  const account = new Account({
    name: 'Test',
    emailAddress,
    provider: 'imap',
    settings: { imap_password: 'secret' },
  } as any);
  const onConnect = jasmine.createSpy('onConnect');
  const form = new AccountBasicSettingsForm({
    account,
    errorFieldNames: [],
    submitting: false,
    onConnect,
    onFieldChange: () => {},
    onFieldKeyPress: () => {},
  });
  return { form, onConnect };
}

describe('AccountBasicSettingsForm submit', function basicSettingsSubmitTests() {
  beforeEach(() => {
    spyOn(dns, 'resolveMx').andCallFake((domain, callback) => callback(new Error('ENOTFOUND')));
    spyOn(window as any, 'fetch').andReturn(
      Promise.resolve({ ok: false, status: 404, statusText: 'Not Found' })
    );
    spyOn(AccountStore, 'containerFolderDefaultGetter').andReturn('');
    spyOn(OnboardingActions, 'setAccount');
    spyOn(OnboardingActions, 'moveToPage');
  });

  it('asks the user to confirm out-of-domain SRV servers instead of connecting', async () => {
    stubSrvTarget('hosted.example', 'mail.provider.example');
    const { form, onConnect } = formFor('user@hosted.example');

    await form.submit();

    expect(onConnect).not.toHaveBeenCalled();
    expect(OnboardingActions.moveToPage).toHaveBeenCalledWith('account-settings-imap');
    const [account, options] = (OnboardingActions.setAccount as jasmine.Spy).mostRecentCall.args;
    expect(account.settings.imap_host).toEqual('mail.provider.example');
    expect(options).toEqual({ confirmServers: true });
  });

  it('connects directly to SRV servers within the email domain', async () => {
    stubSrvTarget('hosted.example', 'mail.hosted.example');
    const { form, onConnect } = formFor('user@hosted.example');

    await form.submit();

    expect(OnboardingActions.moveToPage).not.toHaveBeenCalled();
    expect(onConnect).toHaveBeenCalled();
    expect(onConnect.mostRecentCall.args[0].settings.imap_host).toEqual('mail.hosted.example');
    expect((OnboardingActions.setAccount as jasmine.Spy).mostRecentCall.args[1]).toEqual({
      confirmServers: false,
    });
  });
});

describe('IMAP settings page', function imapSettingsPageTests() {
  function pageWithPins() {
    const account = new Account({
      name: 'Test',
      emailAddress: 'user@proton.me',
      provider: 'imap',
      settings: {
        imap_host: '127.0.0.1',
        imap_port: 1143,
        smtp_host: '127.0.0.1',
        smtp_port: 1025,
        imap_certificate_sha256: 'aa',
        smtp_certificate_sha256: 'aa',
      },
    } as any);
    const page = new (AccountIMAPSettingsPage as any)({ account });
    page.setState = function setState(next) {
      Object.assign(this.state, next);
    };
    return page;
  }

  it("forgets a service's accepted certificate when its server changes", () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_host', value: 'mail.example.test' } });
    expect(page.state.account.settings.imap_certificate_sha256).toBeUndefined();
    expect(page.state.account.settings.smtp_certificate_sha256).toEqual('aa');
  });

  it('keeps accepted certificates when the server is unchanged', () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_password', value: 'new' } });
    page.onFieldChange({ target: { id: 'settings.smtp_host', value: '127.0.0.1' } });
    expect(page.state.account.settings.imap_certificate_sha256).toEqual('aa');
    expect(page.state.account.settings.smtp_certificate_sha256).toEqual('aa');
  });

  it('accepts an empty, https or bare-host calendar server and rejects the rest', () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_username', value: 'user' } });
    page.onFieldChange({ target: { id: 'settings.imap_password', value: 'secret' } });
    const errorsFor = (value: string) => {
      page.onFieldChange({ target: { id: 'settings.dav_url', value } });
      return page.state.errorFieldNames;
    };
    for (const server of ['', 'https://dav.example.test/servlet/dav/', 'dav.example.test']) {
      expect(errorsFor(server)).toEqual([]);
    }
    for (const server of ['http://dav.example.test/', 'https://', 'not a host']) {
      expect(errorsFor(server)).toEqual(['settings.dav_url']);
    }
  });

  it('asks for the calendar password when a calendar username is entered', () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_username', value: 'user' } });
    page.onFieldChange({ target: { id: 'settings.imap_password', value: 'secret' } });
    page.onFieldChange({ target: { id: 'settings.dav_username', value: 'calendar-user' } });
    expect(page.state.errorFieldNames).toEqual(['settings.dav_password']);
    page.onFieldChange({ target: { id: 'settings.dav_password', value: 'calendar-pass' } });
    expect(page.state.errorFieldNames).toEqual([]);
    // A password alone is fine: it goes with the IMAP username.
    page.onFieldChange({ target: { id: 'settings.dav_username', value: '' } });
    expect(page.state.errorFieldNames).toEqual([]);
  });

  it('refuses a server or login that neither calendars nor contacts use', () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_username', value: 'user' } });
    page.onFieldChange({ target: { id: 'settings.imap_password', value: 'secret' } });
    const tick = (field: string, checked: boolean) =>
      page.onFieldChange({
        target: { id: `settings.${field}`, value: 'on', type: 'checkbox', checked },
      });
    const bothBoxes = ['settings.dav_calendar', 'settings.dav_contacts'];

    tick('dav_calendar', false);
    tick('dav_contacts', false);
    expect(page.state.errorFieldNames).toEqual([]);
    page.onFieldChange({ target: { id: 'settings.dav_url', value: 'dav.example.test' } });
    expect(page.state.errorFieldNames).toEqual(bothBoxes);
    tick('dav_contacts', true);
    expect(page.state.errorFieldNames).toEqual([]);

    tick('dav_contacts', false);
    page.onFieldChange({ target: { id: 'settings.dav_url', value: '' } });
    page.onFieldChange({ target: { id: 'settings.dav_password', value: 'dav-pass' } });
    expect(page.state.errorFieldNames).toEqual(bothBoxes);
  });

  it('ticks a service whose setting is missing, as the sync engine reads it', () => {
    const account = new Account({
      name: 'Test',
      emailAddress: 'user@example.test',
      provider: 'imap',
      settings: { dav_url: 'dav.example.test', dav_contacts: false },
    } as any);
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(AccountIMAPSettingsPage as any, { account })
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const box = (setting: string) => doc.getElementById(`settings.${setting}`) as HTMLInputElement;
    expect(box('dav_calendar').checked).toBe(true);
    expect(box('dav_contacts').checked).toBe(false);
  });
  for (const errorService of ['caldav', 'carddav']) {
    describe(`when the ${errorService} server check fails`, () => {
      const failWith = async (message: string) => {
        const err = Object.assign(new Error(`${message} (${errorService.toUpperCase()})`), {
          rawLog: 'log',
          errorService,
        });
        spyOn(OnboardingHelpers, 'finalizeAndValidateAccount').andReturn(Promise.reject(err));
        const page = pageWithPins();
        page.onConnect();
        // The spec runner fakes timers; the rejection settles within a few microtasks.
        for (let i = 0; i < 5; i++) await Promise.resolve();
        return page;
      };

      it('marks the DAV login when it was refused', async () => {
        const page = await failWith('Authentication Error - Check your username and password.');
        expect(page.state.errorFieldNames).toEqual([
          'settings.dav_username',
          'settings.dav_password',
        ]);
        expect(page.state.submitting).toBe(false);
      });

      it('marks the DAV server for any other failure', async () => {
        const page = await failWith(
          'Connection Error - Unable to connect to the server / port you provided.'
        );
        expect(page.state.errorFieldNames).toEqual(['settings.dav_url']);
      });
    });
  }
});
