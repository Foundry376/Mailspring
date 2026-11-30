import _ from 'underscore';
import { ipcRenderer } from 'electron';
import { Account, AccountStore, Actions } from 'mailspring-exports';
import MailsyncBridge from '../src/flux/mailsync-bridge';
import { MailsyncProcess } from '../src/mailsync-process';
import KeyManager from '../src/key-manager';
import { IdentityStore } from '../src/flux/stores/identity-store';

describe('MailsyncBridge account clients', function () {
  let accounts: Account[];
  let bridge: MailsyncBridge;

  const account = (settings: object) =>
    new Account({
      id: 'acct-1',
      emailAddress: 'ben@contoso.com',
      provider: 'office365',
      syncState: Account.SYNC_STATE_OK,
      settings,
    } as any);

  beforeEach(function () {
    accounts = [account({ imap_host: 'outlook.office365.com' })];
    spyOn(AccountStore, 'accounts').andCallFake(() => accounts);
    spyOn(KeyManager, '_getKeyHash').andReturn(Promise.resolve({}));
    spyOn(KeyManager, 'insertAccountSecrets').andCallFake((a) => Promise.resolve(a));
    spyOn(MailsyncProcess.prototype, 'sync');
    spyOn(MailsyncProcess.prototype, 'kill');
    // ensureClients is throttled at construction; run each call straight through.
    spyOn(_, 'throttle').andCallFake((fn) => fn);
    bridge = new MailsyncBridge();
  });

  it('leaves a running client alone when the account settings change', async function () {
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];
    expect(first).toBeDefined();

    accounts = [account({ imap_host: 'outlook.office365.com', graph_send: true })];
    await bridge.ensureClients();
    expect(bridge.clients()['acct-1']).toBe(first);
    expect(MailsyncProcess.prototype.kill).not.toHaveBeenCalled();
  });

  it('relaunches a running client with the settings onboarding saved', async function () {
    await bridge.ensureClients();
    const first = bridge.clients()['acct-1'];

    await bridge._onRestartAccountSync(
      account({ imap_host: 'outlook.office365.com', graph_send: true })
    );
    const second = bridge.clients()['acct-1'];
    expect(second).not.toBe(first);
    expect((second.account as any).settings.graph_send).toBe(true);
    expect((MailsyncProcess.prototype.kill as jasmine.Spy).calls.length).toBe(1);
  });

  it('does not launch a client for an account it is not running', async function () {
    await bridge._onRestartAccountSync(account({ imap_host: 'outlook.office365.com' }));
    expect(bridge.clients()['acct-1']).toBeUndefined();
  });

  it('leaves an account alone while its cache is being reset', async function () {
    spyOn(IdentityStore, 'identity').andReturn(null);
    let finishReset: () => void;
    spyOn(MailsyncProcess.prototype, 'resetCache').andCallFake(
      () => new Promise<void>((resolve) => (finishReset = resolve))
    );
    await bridge.ensureClients();
    const resetting = bridge.resetCacheForAccount(accounts[0], { silent: true });
    await new Promise((resolve) => process.nextTick(resolve));
    const resetClient = bridge.clients()['acct-1'];

    await bridge._onRestartAccountSync(
      account({ imap_host: 'outlook.office365.com', graph_send: true })
    );
    expect(bridge.clients()['acct-1']).toBe(resetClient);

    finishReset();
    await resetting;
    expect(bridge.clients()['acct-1']).not.toBe(resetClient);
  });

  describe('isResettingCache', function () {
    let endReset: (error?: Error) => void;

    beforeEach(function () {
      spyOn(AppEnv, 'showErrorDialog');
      spyOn(IdentityStore, 'identity').andReturn(null);
      spyOn(MailsyncProcess.prototype, 'resetCache').andCallFake(
        () =>
          new Promise<void>((resolve, reject) => {
            endReset = (error) => (error ? reject(error) : resolve());
          })
      );
    });

    [undefined, new Error('reset failed')].forEach((error) => {
      const ending = error ? 'fails' : 'finishes';

      it(`is true at once, and false by the time listeners hear the reset ${ending}`, async function () {
        const heard: boolean[] = [];
        const unlisten = Actions.mailsyncProcessExited.listen(() =>
          heard.push(bridge.isResettingCache('acct-1'))
        );
        const resetting = bridge.resetCacheForAccount(accounts[0]);
        expect(bridge.isResettingCache('acct-1')).toBe(true);
        expect(bridge.isResettingCache('acct-2')).toBe(false);
        await new Promise((resolve) => process.nextTick(resolve));
        expect(bridge.isResettingCache('acct-1')).toBe(true);

        endReset(error);
        await resetting;
        unlisten();
        expect(heard).toEqual([false]);
      });
    });

    it("is false again if the account's secrets can't be read", async function () {
      (KeyManager.insertAccountSecrets as jasmine.Spy).andCallFake(() =>
        Promise.reject(new Error('keychain'))
      );
      let message: string;
      await bridge.resetCacheForAccount(accounts[0]).catch((error) => (message = error.message));
      expect(message).toBe('keychain');
      expect(bridge.isResettingCache('acct-1')).toBe(false);
    });
  });
});

describe('MailsyncBridge', function () {
  describe('ProcessSearchResult deltas', function () {
    it('dispatch each result instead of inflating a model', function () {
      const bridge = new MailsyncBridge();
      const received = spyOn(Actions, 'remoteSearchResultReceived');
      spyOn(ipcRenderer, 'send');
      spyOn(AppEnv, 'reportError');
      const first = { id: 's1', accountId: 'a1', done: false, threadIds: ['t1'], errors: [] };
      const second = { id: 's2', accountId: 'a1', done: true, threadIds: [], errors: [] };

      bridge._onIncomingMessages([
        JSON.stringify({
          type: 'persist',
          modelClass: 'ProcessSearchResult',
          modelJSONs: [first, second],
        }),
      ]);

      expect(received.calls.map((c) => c.args[0])).toEqual([first, second]);
      expect(ipcRenderer.send).not.toHaveBeenCalled();
      expect(AppEnv.reportError).not.toHaveBeenCalled();
    });
  });
});
