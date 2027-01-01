import _ from 'underscore';
import { ipcRenderer } from 'electron';
import { Account, AccountStore, Actions } from 'mailspring-exports';
import MailsyncBridge, { BODY_SYNC_RESTART_DELAY } from '../src/flux/mailsync-bridge';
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

  describe('when the body sync window changes', function () {
    // The relaunch runs through a few awaits after the debounce fires.
    const settle = async () => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
    };
    const spawned = () =>
      (MailsyncProcess.prototype.sync as jasmine.Spy).calls.map((call) => call.object);
    const killed = () =>
      (MailsyncProcess.prototype.kill as jasmine.Spy).calls.map((call) => call.object);

    beforeEach(function () {
      accounts = [
        account({ imap_host: 'outlook.office365.com' }),
        new Account({
          id: 'acct-2',
          emailAddress: 'ben@example.com',
          provider: 'imap',
          syncState: Account.SYNC_STATE_OK,
          settings: {},
        } as any),
      ];
    });

    it('relaunches every running client once, with the last value of a burst', async function () {
      // The constructor subscribes only outside spec mode.
      bridge._relaunchOnBodySyncDaysChange();
      await bridge.ensureClients();
      await settle();
      const first = { ...bridge.clients() };
      expect(first['acct-1'].bodySyncDays).toBe(90);
      expect(first['acct-2'].bodySyncDays).toBe(90);

      // Each change restarts the wait.
      AppEnv.config.set('core.sync.bodySyncDays', 180);
      advanceClock(BODY_SYNC_RESTART_DELAY - 1);
      AppEnv.config.set('core.sync.bodySyncDays', 365);
      advanceClock(BODY_SYNC_RESTART_DELAY - 1);
      AppEnv.config.set('core.sync.bodySyncDays', 0);
      advanceClock(BODY_SYNC_RESTART_DELAY - 1);
      await settle();
      expect(killed()).toEqual([]);

      advanceClock(1);
      await settle();
      const second = bridge.clients();
      expect(killed()).toEqual([first['acct-1'], first['acct-2']]);
      expect(spawned()).toEqual([
        first['acct-1'],
        first['acct-2'],
        second['acct-1'],
        second['acct-2'],
      ]);
      expect(second['acct-1'].bodySyncDays).toBe(0);
      expect(second['acct-2'].bodySyncDays).toBe(0);
    });

    it('does not relaunch an account removed while the keys were read', async function () {
      bridge._relaunchOnBodySyncDaysChange();
      await bridge.ensureClients();
      await settle();
      const first = { ...bridge.clients() };

      let giveKeys: (keys: object) => void;
      (KeyManager._getKeyHash as jasmine.Spy).andCallFake(
        () => new Promise((resolve) => (giveKeys = resolve))
      );
      AppEnv.config.set('core.sync.bodySyncDays', 365);
      advanceClock(BODY_SYNC_RESTART_DELAY);
      accounts = [accounts[0]];
      giveKeys({});
      await settle();
      expect(bridge.clients()['acct-1']).not.toBe(first['acct-1']);
      expect(bridge.clients()['acct-2']).toBe(first['acct-2']);
      expect(killed()).toEqual([first['acct-1']]);
    });

    it('starts only the last client when relaunches overlap', async function () {
      await bridge.ensureClients();
      await settle();
      const first = bridge.clients()['acct-1'];

      // The second restart replaces the first one's client before it has a process.
      const restarts = [
        bridge._onRestartAccountSync(accounts[0]),
        bridge._onRestartAccountSync(accounts[0]),
      ];
      await Promise.all(restarts);
      await settle();
      const last = bridge.clients()['acct-1'];
      const between = killed()[1];
      expect(killed()[0]).toBe(first);
      expect(between).not.toBe(first);
      expect(between).not.toBe(last);
      expect(spawned().filter((c) => c.account && c.account.id === 'acct-1')).toEqual([
        first,
        last,
      ]);
    });

    it('passes mailsync its default for a value it would refuse', function () {
      for (const value of [-1, 36501, 1.5, '365', null]) {
        spyOn(AppEnv.config, 'get').andCallFake((key) =>
          key === 'core.sync.bodySyncDays' ? value : undefined
        );
        expect(bridge._getClientConfiguration().bodySyncDays).toBe(90);
        jasmine.unspy(AppEnv.config, 'get');
      }
      AppEnv.config.set('core.sync.bodySyncDays', 0);
      expect(bridge._getClientConfiguration().bodySyncDays).toBe(0);
      AppEnv.config.set('core.sync.bodySyncDays', 730);
      expect(bridge._getClientConfiguration().bodySyncDays).toBe(730);
    });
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
