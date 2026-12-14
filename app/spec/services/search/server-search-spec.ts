import {
  Account,
  AccountStore,
  Actions,
  CategoryStore,
  SearchQueryParser,
} from 'mailspring-exports';
import { searchMailServers, ServerSearch } from '../../../src/services/search/server-search';

const gmail = new Account({ id: 'a1', provider: 'gmail' });
const imap = new Account({ id: 'a2', provider: 'imap' });
const accounts = { a1: gmail, a2: imap };

describe('searchMailServers', function () {
  let sent: { accountId: string; packet: any }[];
  let clients;
  let resetting: string[];
  let searches: ServerSearch[];
  let listening: number;

  const search = (accountIds: string[], query = 'pineapple') => {
    const s = searchMailServers(SearchQueryParser.parse(query), accountIds);
    searches.push(s);
    return s;
  };
  const sentSearches = (accountId: string) =>
    sent
      .filter((s) => s.accountId === accountId && s.packet.type === 'search-remote')
      .map((s) => s.packet.searchId);
  const lastSearchId = (accountId: string) => sentSearches(accountId).pop();
  const serverSends = (result: { id: string; done: boolean; [key: string]: unknown }) =>
    Actions.remoteSearchResultReceived(result);
  const isDone = async (s: ServerSearch) => {
    let done = false;
    s.done.then(() => (done = true));
    await Promise.resolve();
    return done;
  };

  // Other specs spy on the spec environment's bridge, so put it back.
  let realBridge: typeof AppEnv.mailsyncBridge;

  beforeEach(function () {
    realBridge = AppEnv.mailsyncBridge;
    sent = [];
    searches = [];
    clients = { a1: { spawned: true }, a2: { spawned: true } };
    resetting = [];
    AppEnv.mailsyncBridge = {
      clients: () => clients,
      isResettingCache: (accountId) => resetting.includes(accountId),
      sendMessageToAccount: (accountId, packet) => sent.push({ accountId, packet }),
    } as any;
    spyOn(AccountStore, 'accountForId').andCallFake((id) => accounts[id]);
    spyOn(CategoryStore, 'categories').andReturn([]);
    listening = 0;
    for (const action of [Actions.remoteSearchResultReceived, Actions.mailsyncProcessExited]) {
      const listen = action.listen;
      spyOn(action, 'listen').andCallFake((...args) => {
        const unlisten = listen.apply(action, args);
        listening++;
        return () => {
          listening--;
          unlisten();
        };
      });
    }
  });

  afterEach(function () {
    searches.forEach((s) => s.cancel());
    // A detached search leaves the queue once its sync process exits.
    Object.values(clients).forEach((client) => Actions.mailsyncProcessExited(client));
    AppEnv.mailsyncBridge = realBridge;
  });

  it("sends the search bar's request and resolves when every server is done", async function () {
    const s = search(['a1', 'a2']);
    expect(sent.map((x) => x.accountId)).toEqual(['a1', 'a2']);
    expect(sent[0].packet).toEqual({
      type: 'search-remote',
      searchId: lastSearchId('a1'),
      fetchLimit: 500,
      gmailRaw: 'pineapple',
    });
    expect(sent[1].packet.fetchLimit).toBe(500);
    serverSends({ id: lastSearchId('a1'), done: false });
    serverSends({ id: lastSearchId('a1'), done: true });
    expect(await isDone(s)).toBe(false);
    const errors = [{ folderId: 'f1', error: 'ErrorNonExistantFolder' }];
    serverSends({ id: lastSearchId('a2'), done: true, error: 'ErrorConnection', errors });
    expect(await s.done).toEqual([
      { accountId: 'a1', status: 'done', error: undefined, errors: undefined },
      { accountId: 'a2', status: 'done', error: 'ErrorConnection', errors },
    ]);
  });

  it('skips an unknown account, one not syncing, and one whose server cannot run the query', async function () {
    clients.a1 = { spawned: false };
    const s = search(['a1', 'a2', 'unknown'], 'pineapple OR in:inbox');
    expect(sent).toEqual([]);
    expect((await s.done).map((r) => [r.accountId, r.status])).toEqual([
      ['a1', 'skipped'],
      ['a2', 'skipped'],
      ['unknown', 'skipped'],
    ]);
  });

  it('skips an account whose cache is being reset', async function () {
    resetting = ['a1'];
    const s = search(['a1']);
    expect(sent).toEqual([]);
    expect(await s.done).toEqual([{ accountId: 'a1', status: 'skipped' }]);
  });

  it('ends a search its server has not answered by the deadline, and starts the next', async function () {
    const first = search(['a1']);
    const second = search(['a1']);
    const hung = lastSearchId('a1');
    advanceClock(2 * 60 * 1000 - 1);
    expect(await isDone(first)).toBe(false);
    advanceClock(1);
    expect(await first.done).toEqual([{ accountId: 'a1', status: 'timedout' }]);
    expect(sent.map((s) => s.packet.type)).toEqual([
      'search-remote',
      'search-remote-cancel',
      'search-remote',
    ]);
    expect(sent[1].packet.searchId).toBe(hung);
    serverSends({ id: lastSearchId('a1'), done: true });
    expect(await isDone(second)).toBe(true);
    // A search that finished in time is not ended again.
    advanceClock(2 * 60 * 1000);
    expect(sent.length).toBe(3);
  });

  it("ignores a timed-out search's late done while its successor runs", async function () {
    const first = search(['a1']);
    const second = search(['a1']);
    const hung = lastSearchId('a1');
    advanceClock(2 * 60 * 1000);
    expect(await first.done).toEqual([{ accountId: 'a1', status: 'timedout' }]);
    const successor = lastSearchId('a1');
    expect(successor).not.toBe(hung);
    serverSends({ id: hung, done: true, error: 'superseded' });
    expect(await isDone(second)).toBe(false);
    expect(sentSearches('a1')).toEqual([hung, successor]);
    serverSends({ id: successor, done: true });
    expect(await second.done).toEqual([
      { accountId: 'a1', status: 'done', error: undefined, errors: undefined },
    ]);
  });

  it('ends a search once when its sync process exits while it is sent', async function () {
    // Writing to a process that has exited emits its exit there and then.
    const bridge = AppEnv.mailsyncBridge as any;
    const send = bridge.sendMessageToAccount;
    bridge.sendMessageToAccount = (accountId, packet) => {
      send(accountId, packet);
      if (packet.type === 'search-remote') Actions.mailsyncProcessExited(clients[accountId]);
    };
    const s = search(['a1']);
    expect(await s.done).toEqual([{ accountId: 'a1', status: 'exited' }]);
    advanceClock(2 * 60 * 1000);
    expect(await s.done).toEqual([{ accountId: 'a1', status: 'exited' }]);
    expect(sent.map((x) => x.packet.type)).toEqual(['search-remote']);
  });

  it('counts a superseded search as done', async function () {
    const s = search(['a1']);
    serverSends({ id: lastSearchId('a1'), done: true, error: 'superseded' });
    expect(await s.done).toEqual([
      { accountId: 'a1', status: 'done', error: 'superseded', errors: undefined },
    ]);
  });

  it('ends the searches of a sync process that exits, and those waiting behind them', async function () {
    const first = search(['a1', 'a2']);
    const second = search(['a1']);
    const sentTo = { ...clients };
    clients.a1 = { spawned: true };
    // A replaced process exiting answers nothing for the account's current one.
    Actions.mailsyncProcessExited(clients.a1);
    expect(await isDone(second)).toBe(false);
    Actions.mailsyncProcessExited(sentTo.a1);
    expect(await second.done).toEqual([{ accountId: 'a1', status: 'exited' }]);
    expect(sentSearches('a1').length).toBe(1);
    Actions.mailsyncProcessExited(sentTo.a2);
    expect((await first.done).map((r) => r.status)).toEqual(['exited', 'exited']);
  });

  describe('on one account', function () {
    it('runs one search at a time, in the order they were asked for', async function () {
      const first = search(['a1']);
      const second = search(['a1']);
      const third = search(['a1']);
      expect(sentSearches('a1').length).toBe(1);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(first)).toBe(true);
      expect(sentSearches('a1').length).toBe(2);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(second)).toBe(true);
      expect(await isDone(third)).toBe(false);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(third)).toBe(true);
      expect(sent.every((s) => s.packet.type === 'search-remote')).toBe(true);
    });

    it('cancels a running search on its server and starts the next', async function () {
      const first = search(['a1']);
      const second = search(['a1']);
      const running = lastSearchId('a1');
      first.cancel();
      expect(await first.done).toEqual([]);
      expect(sent.map((s) => s.packet.type)).toEqual([
        'search-remote',
        'search-remote-cancel',
        'search-remote',
      ]);
      expect(sent[1].packet.searchId).toBe(running);
      // The engine reports the cancelled search done too; that ends only it.
      serverSends({ id: running, done: true, error: 'superseded' });
      expect(await isDone(second)).toBe(false);
    });

    it('tells only the process it sent a search to that it is cancelled', async function () {
      const s = search(['a1']);
      clients.a1 = { spawned: true };
      s.cancel();
      expect(sent.map((x) => x.packet.type)).toEqual(['search-remote']);
    });

    it('drops a waiting search without telling the server', async function () {
      search(['a1']);
      const waiting = search(['a1']);
      waiting.cancel();
      expect(await waiting.done).toEqual([]);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(sentSearches('a1').length).toBe(1);
    });

    it('skips a waiting search whose sync process has stopped by its turn', async function () {
      search(['a1']);
      const waiting = search(['a1']);
      delete clients.a1;
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await waiting.done).toEqual([{ accountId: 'a1', status: 'skipped' }]);
      expect(sentSearches('a1').length).toBe(1);
    });
  });

  describe('once detached', function () {
    it('resolves at once and keeps running on its server, with no deadline', async function () {
      const s = search(['a1', 'a2']);
      serverSends({ id: lastSearchId('a2'), done: true });
      s.detach();
      expect(await s.done).toEqual([
        { accountId: 'a2', status: 'done', error: undefined, errors: undefined },
        { accountId: 'a1', status: 'detached' },
      ]);
      advanceClock(10 * 60 * 1000);
      expect(sent.map((x) => x.packet.type)).toEqual(['search-remote', 'search-remote']);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect((await s.done).length).toBe(2);
      expect(listening).toBe(0);
    });

    it('leaves the queue when its sync process exits', async function () {
      search(['a1']).detach();
      Actions.mailsyncProcessExited(clients.a1);
      expect(listening).toBe(0);
      search(['a1']);
      expect(sentSearches('a1').length).toBe(2);
    });

    it('is superseded on its server by a newer search, sent at once', async function () {
      const detached = search(['a1']);
      const old = lastSearchId('a1');
      detached.detach();
      const next = search(['a1']);
      const successor = lastSearchId('a1');
      expect(sentSearches('a1')).toEqual([old, successor]);
      expect(sent.every((x) => x.packet.type === 'search-remote')).toBe(true);
      // The engine reports the old search superseded; that ends only it.
      serverSends({ id: old, done: true, error: 'superseded' });
      expect(await isDone(next)).toBe(false);
      expect(sentSearches('a1').length).toBe(2);
      serverSends({ id: successor, done: true });
      expect(await next.done).toEqual([
        { accountId: 'a1', status: 'done', error: undefined, errors: undefined },
      ]);
    });

    it('gives way to a search already waiting behind it', async function () {
      const detached = search(['a1']);
      const waiting = search(['a1']);
      detached.detach();
      expect(await detached.done).toEqual([{ accountId: 'a1', status: 'timedout' }]);
      expect(sentSearches('a1').length).toBe(2);
      // An engine that doesn't report the old search superseded leaves nothing waiting on it.
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(waiting)).toBe(true);
    });

    it('is dropped at once, never sent, when a newer search waits behind it', async function () {
      search(['a1']);
      const detached = search(['a1']);
      search(['a1']);
      detached.detach();
      expect(await detached.done).toEqual([{ accountId: 'a1', status: 'timedout' }]);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(sentSearches('a1').length).toBe(2);
    });

    it('is dropped while still waiting when a newer search is asked for', async function () {
      const running = search(['a1']);
      const detached = search(['a1']);
      detached.detach();
      expect(await detached.done).toEqual([{ accountId: 'a1', status: 'detached' }]);
      const next = search(['a1']);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(running)).toBe(true);
      expect(sentSearches('a1').length).toBe(2);
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(await isDone(next)).toBe(true);
    });

    it('runs in its turn with no deadline when nothing newer is asked for', async function () {
      search(['a1']);
      const detached = search(['a1']);
      detached.detach();
      serverSends({ id: lastSearchId('a1'), done: true });
      expect(sentSearches('a1').length).toBe(2);
      advanceClock(10 * 60 * 1000);
      expect(sent.every((x) => x.packet.type === 'search-remote')).toBe(true);
    });
  });
});
