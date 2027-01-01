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

  it('reserves one client while cleanup delays sync startup', async function () {
    let release: () => void;
    bridge._cacheBarrier = new Promise<void>((resolve) => (release = resolve));
    const firstLaunch = bridge.ensureClients();
    await new Promise((resolve) => process.nextTick(resolve));
    const reserved = bridge.clients()['acct-1'];
    expect(reserved).toBeDefined();
    const secondLaunch = bridge.ensureClients();
    expect(bridge.clients()['acct-1']).toBe(reserved);
    expect(MailsyncProcess.prototype.sync).not.toHaveBeenCalled();
    release();
    await Promise.all([firstLaunch, secondLaunch]);
    expect((MailsyncProcess.prototype.sync as jasmine.Spy).calls.length).toBe(1);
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

// The newest result published, checked field by field.
function expectPublished(published: jasmine.Spy, fields: Record<string, unknown>) {
  const payload = published.mostRecentCall.args[0];
  for (const [key, value] of Object.entries(fields)) {
    expect(payload[key]).toEqual(value);
  }
}

describe('MailsyncBridge attachment downloads', function () {
  beforeEach(function () {
    this.bridge = new MailsyncBridge();
    this.published = spyOn(Actions, 'attachmentSyncResult');
  });

  it('sends the request to the sync process of the account', function () {
    const client = {
      canReceiveCommands: () => true,
      sendMessage: jasmine.createSpy('sendMessage'),
    };
    this.bridge._clients['a1'] = client;

    this.bridge._onAttachmentSyncRequested({ requestId: 'r1', accountId: 'a1', fileId: 'f1' });

    expect(client.sendMessage).toHaveBeenCalledWith({
      type: 'attachment-fetch',
      requestId: 'r1',
      fileId: 'f1',
    });
    expect(this.published).not.toHaveBeenCalled();
  });

  it('fails a request at once, as retryable, when the account is not syncing', function () {
    this.bridge._clients['a-idle'] = { canReceiveCommands: () => false };
    this.bridge._onAttachmentSyncRequested({ requestId: 'r2', accountId: 'a-idle', fileId: 'f2' });

    expectPublished(this.published, {
      id: 'r2',
      fileId: 'f2',
      status: 'failed',
      errorKind: 'connection',
      retryable: true,
    });
  });

  it('dispatches each ProcessAttachmentResult delta and forgets the request once it is final', function () {
    const sendMessage = jasmine.createSpy('sendMessage');
    this.bridge._clients['a1'] = { canReceiveCommands: () => true, sendMessage };
    this.bridge._onAttachmentSyncRequested({ requestId: 'r3', accountId: 'a1', fileId: 'f3' });
    const progress = { id: 'r3', status: 'progress', bytesReceived: 4, totalBytes: 10 };
    const complete = { id: 'r3', status: 'complete', path: '/files/f3/report.txt' };

    this.bridge._onIncomingMessages([
      JSON.stringify({
        type: 'persist',
        modelClass: 'ProcessAttachmentResult',
        modelJSONs: [progress, complete],
      }),
    ]);

    expect(this.published.calls.map((c) => c.args[0])).toEqual([progress, complete]);
    expect(this.bridge._attachmentRequestsInFlight.has('r3')).toBe(false);
  });

  it('fails only the requests held by a client that exits', function () {
    const exited = { canReceiveCommands: () => true, sendMessage: jasmine.createSpy('exited') };
    const survivor = { canReceiveCommands: () => true, sendMessage: jasmine.createSpy('survivor') };
    this.bridge._clients['a1'] = exited;
    this.bridge._onAttachmentSyncRequested({ requestId: 'r4', accountId: 'a1', fileId: 'f4' });
    this.bridge._clients['a2'] = survivor;
    this.bridge._onAttachmentSyncRequested({ requestId: 'r5', accountId: 'a2', fileId: 'f5' });

    this.bridge._failAttachmentRequestsOf(exited);

    expect(this.published.calls.length).toBe(1);
    expectPublished(this.published, {
      id: 'r4',
      status: 'failed',
      errorKind: 'connection',
      retryable: true,
    });
    expect(this.bridge._attachmentRequestsInFlight.has('r5')).toBe(true);
  });
});

describe('MailsyncBridge attachment cleanup capability gate', function () {
  function bridgeWithEngine(version: number) {
    const bridge = new MailsyncBridge();
    const config = {
      configDirPath: AppEnv.getConfigDirPath(),
      resourcePath: AppEnv.getLoadSettings().resourcePath,
      verbose: false,
    };
    const client = new MailsyncProcess(config);
    bridge._clients['starting-engine'] = new MailsyncProcess(config);
    bridge._clients['test-engine'] = client;
    spyOn(client, 'canReceiveCommands').andReturn(true);
    spyOn(client, 'sendMessage').andCallFake(({ requestId }) => {
      bridge._onIncomingMessages([
        JSON.stringify({
          type: 'persist',
          modelClass: 'ProcessAttachmentCacheCapability',
          modelJSONs: [{ id: requestId, version }],
        }),
      ]);
    });
    return bridge;
  }

  it('holds new sync launches until a supported cleanup pass releases its barrier', async function () {
    const bridge = bridgeWithEngine(1);
    const release = await bridge._acquireCacheBarrier();
    expect(bridge._cacheBarrier).not.toBeNull();
    let finished = false;
    const waiting = bridge._cacheBarrier.then(() => {
      finished = true;
    });
    expect(finished).toBe(false);
    release();
    await waiting;
    expect(finished).toBe(true);
    expect(bridge._cacheBarrier).toBeNull();
  });

  it('refuses cleanup when the engine does not advertise the locking protocol', async function () {
    const bridge = bridgeWithEngine(0);
    let error: Error = null;
    try {
      await bridge._acquireCacheBarrier();
    } catch (caught) {
      error = caught;
    }
    expect(error.message).toContain('safe attachment cleanup');
    expect(bridge._cacheBarrier).toBeNull();
  });
});
