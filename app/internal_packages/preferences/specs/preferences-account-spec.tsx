import React from 'react';
import { renderIntoDocument } from 'react-dom/test-utils';
import { act, cleanup, fireEvent, render, RenderResult } from '@testing-library/react';
import { Account, AccountStore, Actions } from 'mailspring-exports';

import PreferencesAccountPage, { PreferencesAccount } from '../lib/tabs/preferences-account';

describe('PreferencesAccount', function preferencesAccount() {
  beforeEach(() => {
    this.account = new Account({
      id: 1,
      name: 'someone',
      emailAddress: 'someone@nylas.com',
      settings: {},
      aliases: [],
      defaultAlias: null,
    } as any);
    this.component = renderIntoDocument(
      <PreferencesAccount account={this.account} isOffline={false} onAccountUpdated={() => {}} />
    );
  });

  describe('_makeAlias', () => {
    it('returns correct alias when empty string provided', () => {
      const alias = this.component._makeAlias('', this.account);
      expect(alias).toEqual('someone <someone@nylas.com>');
    });

    it('returns correct alias when only the name provided', () => {
      const alias = this.component._makeAlias('Chad', this.account);
      expect(alias).toEqual('Chad <someone@nylas.com>');
    });

    it('returns correct alias when email provided', () => {
      const alias = this.component._makeAlias('keith@nylas.com', this.account);
      expect(alias).toEqual('someone <keith@nylas.com>');
    });

    it('returns correct alias if name and email provided', () => {
      const alias = this.component._makeAlias('Donald donald@nylas.com', this.account);
      expect(alias).toEqual('Donald <donald@nylas.com>');
    });

    it('returns correct alias if alias provided', () => {
      const alias = this.component._makeAlias('Donald <donald@nylas.com>', this.account);
      expect(alias).toEqual('Donald <donald@nylas.com>');
    });
  });
});

describe('PreferencesAccountPage', function preferencesAccountPage() {
  const ADA = 'Ada <ada@example.com>';
  const BEA = 'Bea <bea@example.com>';
  const CAL = 'Cal <cal@example.com>';
  const CC_FIELD = 'Comma-separated email addresses to automatically CC or BCC';

  let accounts: Account[];
  let view: RenderResult;
  let askUser: jasmine.Spy;
  let answer: string;
  let resettingIds: string[];

  const makeAccount = (id: string, overrides: Partial<Account> = {}) =>
    new Account({
      id,
      name: 'Someone',
      label: `Account ${id}`,
      emailAddress: `${id}@example.com`,
      provider: 'imap',
      settings: { imap_host: 'imap.example.com' },
      syncState: Account.SYNC_STATE_OK,
      ...overrides,
    } as any);

  beforeEach(() => {
    view = null;
    resettingIds = [];
    answer = 'Cancel';
    askUser = spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
      (_win, { buttons }) => buttons.indexOf(answer)
    );
    spyOn(Actions, 'removeAccount');
    spyOn(Actions, 'switchPreferencesTab');
    spyOn(AppEnv.mailsyncBridge, 'isResettingCache').andCallFake((id: string) =>
      resettingIds.includes(id)
    );
    spyOn(AppEnv.mailsyncBridge, 'resetCacheForAccount').andCallFake(({ id }: Account) => {
      resettingIds.push(id);
    });

    accounts = [makeAccount('a'), makeAccount('b')];
    spyOn(AccountStore, 'accountForId').andCallFake((id: string) =>
      accounts.find((a) => a.id === id)
    );
    // As AccountStore does: on the same instance, and before the event being handled is over.
    spyOn(Actions, 'updateAccount').andCallFake((id: string, updates: Partial<Account>) => {
      Object.assign(
        accounts.find((a) => a.id === id),
        updates
      );
      AccountStore.trigger();
    });
  });

  afterEach(cleanup);

  const open = (accountId: string) => {
    const page = <PreferencesAccountPage key={accountId} accountId={accountId} />;
    if (view) view.rerender(page);
    else view = render(page);
  };
  const reloadAccounts = () =>
    act(() => {
      AccountStore.trigger();
    });
  const openWith = (overrides: Partial<Account>) => {
    accounts[0] = makeAccount('a', overrides);
    open('a');
  };
  const field = (label: string, idx = 0) => view.getAllByLabelText(label)[idx] as HTMLInputElement;
  const type = (el: HTMLInputElement, value: string) => {
    fireEvent.focus(el);
    fireEvent.change(el, { target: { value } });
  };
  const edit = (el: HTMLInputElement, value: string) => {
    type(el, value);
    fireEvent.blur(el);
  };
  const saves = () => (Actions.updateAccount as any).calls.map(({ args }) => args);

  it('saves only what was edited', () => {
    open('a');
    edit(field('Account Label'), 'Work');
    edit(field('Sender Name'), 'Someone Else');

    expect(saves()).toEqual([
      ['a', { label: 'Work' }],
      ['a', { name: 'Someone Else' }],
    ]);
  });

  it('keeps the Cc or Bcc choice and the addresses when the other is edited', () => {
    open('a');
    edit(field(CC_FIELD), 'team@example.com');
    fireEvent.change(field('Automatically CC or BCC recipients'), { target: { value: 'cc' } });
    edit(field(CC_FIELD), 'boss@example.com');

    expect(saves()).toEqual([
      ['a', { autoaddress: { type: 'bcc', value: 'team@example.com' } }],
      ['a', { autoaddress: { type: 'cc', value: 'team@example.com' } }],
      ['a', { autoaddress: { type: 'cc', value: 'boss@example.com' } }],
    ]);
  });

  it("leaves a menu after a choice, so typing can't change it again", () => {
    openWith({ aliases: [ADA] });
    [
      { label: 'Default for new messages', value: ADA },
      { label: 'Automatically CC or BCC recipients', value: 'cc' },
    ].forEach(({ label, value }) => {
      field(label).focus();
      fireEvent.change(field(label), { target: { value } });
      expect(document.activeElement).toBe(document.body);
    });
    expect(saves().length).toBe(2);
  });

  it('uses the email as the label when the label is cleared', () => {
    open('a');
    edit(field('Account Label'), '');
    expect(field('Account Label').value).toEqual('a@example.com');

    edit(field('Account Label'), '');
    expect(field('Account Label').value).toEqual('a@example.com');
    expect(accounts[0].label).toEqual('a@example.com');
  });

  it('keeps text being typed when the store loads the account again', () => {
    open('a');
    type(field('Account Label'), 'Work');
    accounts[0] = makeAccount('a', {
      name: 'Renamed',
      syncState: Account.SYNC_STATE_AUTH_FAILED,
    });
    reloadAccounts();

    expect(field('Account Label').value).toEqual('Work');
    expect(field('Sender Name').value).toEqual('Renamed');

    fireEvent.blur(field('Account Label'));
    expect(saves()).toEqual([['a', { label: 'Work' }]]);
  });

  describe('account color', () => {
    const choose = (name: string) => fireEvent.click(field(name));
    const pick = (color: string) => fireEvent.change(field('Custom'), { target: { value: color } });
    const chosen = () =>
      view
        .getAllByRole('radio')
        .filter((radio) => (radio as HTMLInputElement).checked)
        .map((radio) => radio.title);

    it('saves a preset right away, and None clears it', () => {
      open('a');
      expect(chosen()).toEqual(['None']);

      choose('Red');
      expect(chosen()).toEqual(['Red']);
      choose('None');
      expect(chosen()).toEqual(['None']);

      expect(saves()).toEqual([
        ['a', { color: '#dc3e42' }],
        ['a', { color: '' }],
      ]);
    });

    it('saves a custom color once, when the picker loses focus', () => {
      open('a');
      pick('#111111');
      pick('#222222');
      expect(saves()).toEqual([]);

      fireEvent.blur(field('Custom'));
      fireEvent.blur(field('Custom'));
      expect(saves()).toEqual([['a', { color: '#222222' }]]);
    });

    it('clears a saved custom color', () => {
      openWith({ color: '#111111' });
      expect(chosen()).toEqual([]);

      choose('None');
      expect(saves()).toEqual([['a', { color: '' }]]);
    });

    it("doesn't start on black with no color set, where picking black would change nothing", () => {
      open('a');
      expect(field('Custom').value).toEqual('#419bf9');
    });

    it('drops a color still being picked when another is chosen', () => {
      openWith({ color: '#111111' });
      pick('#222222');
      choose('Red');
      view.unmount();

      expect(saves()).toEqual([['a', { color: '#dc3e42' }]]);
    });
  });

  describe('aliases', () => {
    it('adds each alias once, after the others', () => {
      openWith({ aliases: [ADA] });
      edit(field('Add alias'), 'Bea bea@example.com');
      expect(field('Add alias').value).toEqual('');
      edit(field('Add alias'), CAL);
      view.unmount();

      expect(saves()).toEqual([
        ['a', { aliases: [ADA, BEA] }],
        ['a', { aliases: [ADA, BEA, CAL] }],
      ]);
    });

    it('edits an alias once, in its place, keeping the default', () => {
      openWith({ aliases: [ADA, BEA], defaultAlias: ADA });
      edit(field('Aliases', 0), 'Cal cal@example.com');
      edit(field('Aliases', 1), ADA);

      expect(saves()).toEqual([
        ['a', { aliases: [CAL, BEA], defaultAlias: CAL }],
        ['a', { aliases: [CAL, ADA], defaultAlias: CAL }],
      ]);
    });

    it('shows the saved alias after it is cleared, or typed another way', () => {
      openWith({ aliases: [ADA, BEA], defaultAlias: ADA });
      edit(field('Aliases', 0), '');
      expect(field('Aliases', 0).value).toEqual(ADA);
      expect(saves()).toEqual([]);

      edit(field('Aliases', 0), 'Ada ada@example.com');
      expect(field('Aliases', 0).value).toEqual(ADA);
      expect(accounts[0].aliases).toEqual([ADA, BEA]);
    });

    it('removes only the chosen alias, and the default with it', () => {
      openWith({ aliases: [ADA, BEA, CAL], defaultAlias: CAL });
      fireEvent.click(view.getByTitle(`Remove ${BEA}`));
      fireEvent.click(view.getByTitle(`Remove ${CAL}`));

      expect(saves()).toEqual([
        ['a', { aliases: [ADA, CAL], defaultAlias: CAL }],
        ['a', { aliases: [ADA], defaultAlias: null }],
      ]);
    });

    it('saves the default alias, or none', () => {
      openWith({ aliases: [ADA] });
      fireEvent.change(field('Default for new messages'), { target: { value: ADA } });
      fireEvent.change(field('Default for new messages'), { target: { value: 'None' } });

      expect(saves()).toEqual([
        ['a', { defaultAlias: ADA }],
        ['a', { defaultAlias: null }],
      ]);
    });
  });

  describe('when it closes during an edit', () => {
    const expectSavedOnClose = (label: string, value: string, saved: Partial<Account>) =>
      it(`saves ${label}`, () => {
        openWith({ aliases: [ADA] });
        type(field(label), value);
        view.unmount();

        expect(saves()).toEqual([['a', saved]]);
      });

    expectSavedOnClose('Account Label', 'Work', { label: 'Work' });
    expectSavedOnClose('Sender Name', 'Someone Else', { name: 'Someone Else' });
    expectSavedOnClose('Custom', '#222222', { color: '#222222' });
    expectSavedOnClose('Aliases', BEA, { aliases: [BEA], defaultAlias: undefined });
    expectSavedOnClose('Add alias', BEA, { aliases: [ADA, BEA] });
    expectSavedOnClose(CC_FIELD, 'team@example.com', {
      autoaddress: { type: 'bcc', value: 'team@example.com' },
    });

    it('saves only to its own account when another one opens', () => {
      open('a');
      type(field('Account Label'), 'Work');
      open('b');

      expect(field('Account Label').value).toEqual('Account b');
      expect(saves()).toEqual([['a', { label: 'Work' }]]);
    });

    it('saves nothing when nothing was edited', () => {
      open('a');
      fireEvent.focus(field('Add alias'));
      open('b');
      view.unmount();

      expect(saves()).toEqual([]);
    });
  });

  describe('Remove Account...', () => {
    beforeEach(() => {
      accounts = ['a', 'b', 'c'].map((id) => makeAccount(id));
      spyOn(AccountStore, 'accounts').andCallFake(() => accounts);
    });

    const remove = (accountId: string) => {
      open(accountId);
      fireEvent.click(view.getByText('Remove Account...'));
    };
    const question = () => askUser.mostRecentCall.args[1];
    const GOOGLE = 'in Mailspring on another computer';
    const ONLY = 'your only account';

    it('changes nothing if you cancel', () => {
      remove('b');
      expect(question().message).toEqual('Remove Account b from this computer?');
      expect(Actions.removeAccount).not.toHaveBeenCalled();
      expect(Actions.switchPreferencesTab).not.toHaveBeenCalled();
    });

    [
      { removed: 'a', opened: 'b' },
      { removed: 'b', opened: 'a' },
      { removed: 'c', opened: 'b' },
    ].forEach(({ removed, opened }) => {
      it(`removes account ${removed}, then opens account ${opened}`, () => {
        answer = 'Remove';
        remove(removed);
        expect((Actions.removeAccount as any).calls.map(({ args }) => args)).toEqual([[removed]]);
        expect((Actions.switchPreferencesTab as any).calls.map(({ args }) => args)).toEqual([
          ['Account', { accountId: opened }],
        ]);
        expect(question().detail).not.toContain(GOOGLE);
        expect(question().detail).not.toContain(ONLY);
      });
    });

    it('removes the only account, and says Mailspring will restart', () => {
      accounts = [makeAccount('a')];
      answer = 'Remove';
      remove('a');
      expect(Actions.removeAccount).toHaveBeenCalledWith('a');
      expect(Actions.switchPreferencesTab).not.toHaveBeenCalled();
      expect(question().detail).toContain(ONLY);
    });

    it('says a Google account must be reconnected on other computers', () => {
      accounts[0] = makeAccount('a', { provider: 'gmail' });
      remove('a');
      expect(question().detail).toContain(GOOGLE);
    });
  });

  describe('Rebuild...', () => {
    const button = () => view.getByText('Rebuild...') as HTMLButtonElement;
    const rebuild = () => fireEvent.click(button());

    it('changes nothing if you cancel', () => {
      open('a');
      rebuild();
      expect(askUser.mostRecentCall.args[1].message).toEqual('Rebuild the cache for Account a?');
      expect(AppEnv.mailsyncBridge.resetCacheForAccount).not.toHaveBeenCalled();
      expect(button().disabled).toBe(false);
    });

    it('is disabled until the rebuild ends, even if it fails', () => {
      answer = 'Rebuild';
      open('a');
      rebuild();
      expect(AppEnv.mailsyncBridge.resetCacheForAccount).toHaveBeenCalledWith(accounts[0]);
      expect(button().disabled).toBe(true);

      // The bridge sends this after a failed rebuild too. Its own spec covers that.
      resettingIds = [];
      act(() => Actions.mailsyncProcessExited({}));
      expect(button().disabled).toBe(false);
    });

    it("stays disabled when another account's sync process exits", () => {
      answer = 'Rebuild';
      open('a');
      rebuild();
      act(() => Actions.mailsyncProcessExited({}));
      expect(button().disabled).toBe(true);
    });

    it('is disabled only for its own account, and still is when its page opens again', () => {
      answer = 'Rebuild';
      open('a');
      rebuild();
      open('b');
      expect(button().disabled).toBe(false);
      open('a');
      expect(button().disabled).toBe(true);
    });

    const warnsAboutFolders = (overrides: Partial<Account>) => {
      openWith(overrides);
      rebuild();
      return askUser.mostRecentCall.args[1].detail.includes('folder mapping');
    };

    it("warns about losing the folder mapping, unless it can't be changed", () => {
      expect(warnsAboutFolders({})).toBe(true);
      cleanup();
      view = null;
      expect(warnsAboutFolders({ provider: 'gmail' })).toBe(false);
      cleanup();
      view = null;
      expect(warnsAboutFolders({ settings: { imap_host: 'imap.googlemail.com' } as any })).toBe(
        false
      );
    });
  });

  it("shows a sync error that starts while it's open", () => {
    open('a');
    // As AccountStore does: on the same instance.
    accounts[0].syncState = Account.SYNC_STATE_AUTH_FAILED;
    reloadAccounts();

    expect(view.queryByText('Cannot authenticate')).not.toBe(null);
  });

  it('shows nothing once its account is removed', () => {
    open('a');
    accounts = [];
    reloadAccounts();

    expect(view.container.innerHTML).toEqual('');
  });
});
