import dns from 'dns';
import { ipcRenderer } from 'electron';
import React from 'react';
import ReactDOM from 'react-dom';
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
  function pageWithPins(settings = {}) {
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
        ...settings,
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

  it('accepts an empty, https or bare-host DAV server and rejects the rest', () => {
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

  it('asks for the DAV password when a DAV username is entered', () => {
    const page = pageWithPins();
    page.onFieldChange({ target: { id: 'settings.imap_username', value: 'user' } });
    page.onFieldChange({ target: { id: 'settings.imap_password', value: 'secret' } });
    page.onFieldChange({ target: { id: 'settings.dav_username', value: 'dav-user' } });
    expect(page.state.errorFieldNames).toEqual(['settings.dav_password']);
    page.onFieldChange({ target: { id: 'settings.dav_password', value: 'dav-pass' } });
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
  const failCheck = async (errorService: string, errorCode: string, settings = {}) => {
    const err = Object.assign(new Error(`${errorCode} (${errorService.toUpperCase()})`), {
      rawLog: 'log',
      errorService,
      errorCode,
    });
    spyOn(OnboardingHelpers, 'finalizeAndValidateAccount').andReturn(Promise.reject(err));
    const page = pageWithPins(settings);
    page.onConnect();
    // The spec runner fakes timers; the rejection settles within a few microtasks.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    return page;
  };

  for (const errorService of ['imap', 'smtp']) {
    it(`marks the ${errorService} login when it was refused`, async () => {
      const page = await failCheck(errorService, 'ErrorAuthentication');
      expect(page.state.errorFieldNames).toEqual([
        `settings.${errorService}_username`,
        `settings.${errorService}_password`,
      ]);
    });
  }

  for (const errorService of ['caldav', 'carddav']) {
    describe(`when the ${errorService} server check fails`, () => {
      it('marks the DAV login when it was refused', async () => {
        const page = await failCheck(errorService, 'ErrorAuthentication');
        expect(page.state.errorFieldNames).toEqual([
          'settings.dav_username',
          'settings.dav_password',
        ]);
        expect(page.state.submitting).toBe(false);
      });

      it('marks the DAV server for any other failure', async () => {
        const page = await failCheck(errorService, 'ErrorConnection');
        expect(page.state.errorFieldNames).toEqual(['settings.dav_url']);
      });
    });
  }

  describe('when the DAV server has only one of the two services', () => {
    const cases = [
      ['carddav', 'ErrorContactsNotFound', 'settings.dav_contacts', 'Uncheck Contacts'],
      ['caldav', 'ErrorCalendarNotFound', 'settings.dav_calendar', 'Uncheck Calendar'],
    ];
    for (const [errorService, errorCode, box, advice] of cases) {
      it(`points at the box to uncheck when both are checked (${errorCode})`, async () => {
        const page = await failCheck(errorService, errorCode);
        expect(page.state.errorFieldNames).toEqual([box]);
        expect(page.state.errorMessage).toContain(advice);
      });
    }

    it('marks the server when the missing service was the only one checked', async () => {
      const page = await failCheck('carddav', 'ErrorContactsNotFound', { dav_calendar: false });
      expect(page.state.errorFieldNames).toEqual(['settings.dav_url']);
      expect(page.state.errorMessage).toEqual('ErrorContactsNotFound (CARDDAV)');
    });

    it('marks the server when neither service was found', async () => {
      const page = await failCheck('dav', 'ErrorDAVNotFound');
      expect(page.state.errorFieldNames).toEqual(['settings.dav_url']);
    });
  });
});

describe('IMAP settings page ports', function imapSettingsPortTests() {
  let container: HTMLDivElement;
  let page: any;

  beforeEach(() => {
    spyOn(ipcRenderer, 'send');
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
  });

  function openForm(settings = {}) {
    const account = new Account({
      name: 'Test',
      emailAddress: 'user@example.test',
      provider: 'imap',
      settings: {
        imap_host: 'imap.example.test',
        imap_port: 993,
        imap_security: 'SSL / TLS',
        smtp_host: 'smtp.example.test',
        smtp_port: 465,
        smtp_security: 'SSL / TLS',
        ...settings,
      },
    } as any);
    page = ReactDOM.render(
      React.createElement(AccountIMAPSettingsPage as any, { account }),
      container
    );
  }

  const menu = (protocol: string) =>
    document.getElementById(`settings.${protocol}_port`) as HTMLSelectElement;
  const box = (protocol: string) =>
    document.getElementById(`settings.${protocol}_port_custom`) as HTMLInputElement;
  const shownInMenu = (protocol: string) => menu(protocol).selectedOptions[0].textContent;
  const saved = () => page.state.account.settings;

  function pick(protocol: string, label: string) {
    const el = menu(protocol);
    el.selectedIndex = Array.from(el.options).findIndex((o) => o.textContent === label);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Replaces the port one key at a time, checking that the same box keeps the focus.
  function type(protocol: string, port: string) {
    const input = box(protocol);
    const security = saved()[`${protocol}_security`];
    input.focus();
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    // React ignores a value set through the property it tracks on the element.
    const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    for (let length = 1; length <= port.length; length++) {
      set.call(input, port.slice(0, length));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(box(protocol)).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(saved()[`${protocol}_security`]).toEqual(security);
    }
  }

  // Dispatched by hand, since a window in the background gets no focus events.
  const leave = (protocol: string) =>
    box(protocol).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));

  // The form opens with STARTTLS for IMAP and SSL / TLS for SMTP.
  const cases: [string, string, number, string, string][] = [
    ['smtp', '5877', 5877, 'STARTTLS', 'SSL / TLS'],
    ['smtp', '4650', 4650, 'STARTTLS', 'SSL / TLS'],
    ['smtp', '2525', 2525, 'STARTTLS', 'SSL / TLS'],
    ['smtp', '1430', 1430, 'STARTTLS', 'SSL / TLS'],
    ['smtp', '9930', 9930, 'STARTTLS', 'SSL / TLS'],
    ['smtp', '587', 587, 'STARTTLS', 'STARTTLS'],
    ['smtp', '25', 25, 'STARTTLS', 'SSL / TLS'],
    ['imap', '1430', 1430, 'STARTTLS', 'SSL / TLS'],
    ['imap', '9930', 9930, 'STARTTLS', 'SSL / TLS'],
    ['imap', '993', 993, 'SSL / TLS', 'SSL / TLS'],
    ['imap', '143', 143, 'STARTTLS', 'SSL / TLS'],
  ];
  for (const [protocol, typed, port, imapSecurity, smtpSecurity] of cases) {
    it(`keeps the custom ${protocol} box and both protocols encrypted when ${typed} is typed`, () => {
      openForm({ imap_security: 'STARTTLS' });
      pick(protocol, 'Custom');
      type(protocol, typed);
      leave(protocol);
      expect(shownInMenu(protocol)).toEqual('Custom');
      expect(saved()[`${protocol}_port`]).toEqual(port);
      expect(saved().imap_security).toEqual(imapSecurity);
      expect(saved().smtp_security).toEqual(smtpSecurity);
    });
  }

  it('turns encryption on when 587 is typed after an unencrypted port', () => {
    openForm({ smtp_port: 25, smtp_security: 'none' });
    pick('smtp', 'Custom');
    type('smtp', '587');
    leave('smtp');
    expect(saved().smtp_security).toEqual('STARTTLS');
  });

  it('matches the security before Enter in the port box submits the form', () => {
    openForm({ imap_username: 'u', imap_password: 'p' });
    let submitted: string = null;
    spyOn(page, 'onConnect').andCallFake(() => (submitted = saved().smtp_security));
    pick('smtp', 'Custom');
    type('smtp', '587');
    box('smtp').dispatchEvent(
      new KeyboardEvent('keypress', { key: 'Enter', charCode: 13, bubbles: true } as any)
    );
    expect(submitted).toEqual('STARTTLS');
  });

  it('keeps a security setting chosen by hand when the port box is left unedited', () => {
    openForm({ smtp_port: 2587 });
    type('smtp', '587');
    leave('smtp');
    page.onFieldChange({ target: { id: 'settings.smtp_security', value: 'SSL / TLS' } });
    box('smtp').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    leave('smtp');
    expect(saved().smtp_security).toEqual('SSL / TLS');
  });

  it('does not move the focus to another field when leaving the box changes the security', () => {
    openForm({ smtp_port: 2587 });
    type('smtp', '587');
    box('smtp').blur();
    leave('smtp');
    expect(saved().smtp_security).toEqual('STARTTLS');
    expect(document.activeElement).toBe(document.body);
  });

  it('focuses the port box with its contents selected when Custom is picked', () => {
    openForm();
    pick('smtp', 'Custom');
    const input = box('smtp');
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
  });

  it('shows a preset in the menu and any other port in the box', () => {
    openForm({ imap_port: 993, smtp_port: 5877 });
    expect(shownInMenu('imap')).toEqual('993');
    expect(box('imap')).toBe(null);
    expect(shownInMenu('smtp')).toEqual('Custom');
    expect(box('smtp').value).toEqual('5877');
  });

  it('closes only its own box and matches the security when a preset is picked', () => {
    openForm({ imap_port: 1143, smtp_port: 5877 });
    pick('smtp', '587');
    expect(box('smtp')).toBe(null);
    expect(box('imap').value).toEqual('1143');
    expect(saved().smtp_port).toEqual(587);
    expect(saved().smtp_security).toEqual('STARTTLS');
    expect(saved().imap_security).toEqual('SSL / TLS');
  });
});
