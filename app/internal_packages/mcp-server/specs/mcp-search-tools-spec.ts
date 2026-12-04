import Sqlite3 from 'better-sqlite3';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  Account,
  AccountStore,
  Actions,
  CategoryStore,
  DatabaseStore,
  Folder,
  RemoteSearchQueryBackend,
  Thread,
} from 'mailspring-exports';
import { registerTools, clearAuditLog } from '../lib/mcp-tools';
import { FilterMatcher } from '../../../src/services/mail-access/filter';
import MailsyncBridge from '../../../src/flux/mailsync-bridge';

const gmail = new Account({ id: 'a1', provider: 'gmail', emailAddress: 'me@gmail.com' });
const imap = new Account({ id: 'a2', provider: 'imap', emailAddress: 'me@example.com' });
const inbox = new Folder({ id: 'f-inbox', accountId: 'a1', role: 'inbox', path: 'INBOX' });
const secret = new Folder({ id: 'f-secret', accountId: 'a1', path: 'Secret' });

const thread = (
  id: string,
  accountId: string,
  day: string,
  folder: Folder = inbox,
  unread = false
) =>
  new Thread({
    id,
    accountId,
    subject: id,
    unread,
    lastMessageReceivedTimestamp: new Date(day),
    folders: [folder],
  });

const RECENT = thread('t-recent', 'a1', '2026-11-20', inbox, true);
const OLD = thread('t-old', 'a1', '2026-01-10');
const OLD_SECRET = thread('t-old-secret', 'a1', '2026-01-11', secret);
const OTHER_ACCOUNT = thread('t-other', 'a2', '2026-01-12', inbox, true);
const ALL = [RECENT, OLD, OLD_SECRET, OTHER_ACCOUNT];

// The `filter` SQL runs against an in-memory Thread table holding ALL.
let threadTable;
const matchesFilter = (matcher: FilterMatcher, t: Thread) =>
  threadTable.prepare(`SELECT id FROM Thread WHERE id = ? AND (${matcher.whereSQL()})`).get(t.id);

// Called as each query runs, before it answers.
let onThreadQuery: (q: FakeThreadQuery) => void = () => {};

// Stands in for SQL: account scope and `ids` are applied through the real matchers'
// evaluate(), `filter` through SQLite, and a text search matches only the threads whose bodies
// are stored locally.
class FakeThreadQuery {
  matchers = [];
  searched = false;
  limitCount = Infinity;
  offsetCount = 0;

  constructor(private locallyMatching: Thread[]) {}
  where(matcher) {
    this.matchers.push(matcher);
    return this;
  }
  structuredSearch() {
    this.searched = true;
    return this;
  }
  search() {
    this.searched = true;
    return this;
  }
  order() {
    return this;
  }
  offset(n: number) {
    this.offsetCount = n;
    return this;
  }
  limit(n: number) {
    this.limitCount = n;
    return this;
  }
  background() {
    return this;
  }
  // Like ModelQuery's, then() takes no rejection callback.
  then(next) {
    return this.run().then(next);
  }
  async run() {
    onThreadQuery(this);
    const pool = this.searched ? this.locallyMatching : ALL;
    const rows = pool
      .filter((t) =>
        this.matchers.every((m) =>
          m instanceof FilterMatcher ? matchesFilter(m, t) : m.evaluate(t)
        )
      )
      .slice(this.offsetCount, this.offsetCount + this.limitCount);
    return rows;
  }
}

describe('MCP search_mail', function () {
  let sent: { accountId: string; packet: any }[];
  let answer: (accountId: string, searchId: string) => any[] | null;
  let bridge: MailsyncBridge;
  let clients;
  let queries: FakeThreadQuery[];

  // The engine's results reach the bridge over stdout.
  const engineSends = (accountId: string, results: any[]) =>
    bridge._onIncomingMessages([
      JSON.stringify({
        type: 'persist',
        modelClass: 'ProcessSearchResult',
        modelJSONs: results.map((r) => ({ accountId, ...r })),
      }),
    ]);
  const syncProcess = (accountId: string) => ({
    spawned: true,
    sendMessage: (packet) => {
      sent.push({ accountId, packet });
      const results = packet.type === 'search-remote' && answer(accountId, packet.searchId);
      if (results) Promise.resolve().then(() => engineSends(accountId, results));
    },
  });

  beforeEach(function () {
    sent = [];
    answer = () => null;
    bridge = new MailsyncBridge();
    clients = { a1: syncProcess('a1'), a2: syncProcess('a2') };
    bridge._clients = clients;
    AppEnv.mailsyncBridge = bridge;
    threadTable = new Sqlite3(':memory:');
    threadTable.exec(
      'CREATE TABLE Thread (id TEXT PRIMARY KEY, accountId TEXT, subject TEXT, unread INTEGER, starred INTEGER, lastMessageTimestamp INTEGER)'
    );
    for (const t of ALL) {
      threadTable
        .prepare('INSERT INTO Thread VALUES (?, ?, ?, ?, 0, 0)')
        .run(t.id, t.accountId, t.subject, t.unread ? 1 : 0);
    }
    spyOn(AccountStore, 'accounts').andReturn([gmail, imap]);
    spyOn(AccountStore, 'accountForId').andCallFake((id) => ({ a1: gmail, a2: imap })[id]);
    spyOn(CategoryStore, 'categories').andReturn([inbox, secret]);
    spyOn(CategoryStore, 'byId').andCallFake((accountId, id) =>
      [inbox, secret].find((c) => c.id === id)
    );
    queries = [];
    onThreadQuery = () => {};
    spyOn(DatabaseStore, 'findAll').andCallFake(() => {
      const q = new FakeThreadQuery([RECENT]);
      queries.push(q);
      return q;
    });
    AppEnv.config.set('core.mcp.enabledAccounts', {});

    this.server = new McpServer({ name: 'mailspring-spec', version: '0.0.1' });
    registerTools(this.server);
    this.client = new Client({ name: 'mcp-search-tools-spec', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    waitsForPromise(() =>
      Promise.all([this.server.connect(serverTransport), this.client.connect(clientTransport)])
    );
  });

  afterEach(function () {
    AppEnv.mailsyncBridge = undefined;
    threadTable.close();
    clearAuditLog();
    waitsForPromise(() => this.client.close());
  });

  const search = (client: Client, args: Record<string, unknown>) =>
    client.callTool({ name: 'search_mail', arguments: args }) as Promise<any>;
  const threadsOf = (result: any) => JSON.parse(result.content[0].text);
  const idsOf = (result: any) => threadsOf(result).map((t) => t.id);
  const notesOf = (result: any) => result.content[1]?.text.split('\n');
  const searchIdSentTo = (accountId: string) =>
    sent.find((s) => s.accountId === accountId && s.packet.type === 'search-remote')?.packet
      .searchId;
  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 100 && !condition(); i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(condition()).toBe(true);
  };
  const done = (searchId: string, threadIds: string[]) => [
    { id: searchId, done: false, phase: 'searching', threadIds },
    { id: searchId, done: true, phase: 'done', threadIds },
  ];

  it('answers from stored mail alone when the query has no text term', function () {
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'from:alice' });
      expect(sent).toEqual([]);
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-recent']);
      expect(result.content.length).toBe(1);
    });
  });

  it('merges threads only the server matched, marked and in date order', function () {
    answer = (accountId, searchId) =>
      done(searchId, accountId === 'a1' ? ['t-old', 't-recent'] : ['t-other']);
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(
        sent.map((s) => [s.accountId, s.packet.type, s.packet.limit, s.packet.fetchLimit])
      ).toEqual([
        ['a1', 'search-remote', 1000, 0],
        ['a2', 'search-remote', 1000, 0],
      ]);
      expect(sent[0].packet.gmailRaw).toBe('pineapple');
      const threads = threadsOf(result);
      expect(threads.map((t) => [t.id, t.matchedOnServer])).toEqual([
        ['t-recent', undefined],
        ['t-other', true],
        ['t-old', true],
      ]);
      expect(result.content.length).toBe(1);
    });
  });

  it('pages over the merged results', function () {
    answer = (accountId, searchId) => done(searchId, accountId === 'a1' ? ['t-old'] : []);
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple', limit: 1, offset: 1 });
      expect(sent.map((s) => s.packet.limit)).toEqual([1000, 1000]);
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-old']);
    });
  });

  it('returns an error when a stored-mail query fails', function () {
    answer = (accountId, searchId) => done(searchId, accountId === 'a1' ? ['t-old'] : []);
    waitsForPromise(async () => {
      // The first query searches stored mail, the second reads the threads only the server matched.
      for (const failing of [1, 2]) {
        queries = [];
        onThreadQuery = () => {
          if (queries.length === failing) throw new Error('database is locked');
        };
        sent.length = 0;
        const result = await search(this.client, { query: 'pineapple' });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain('database is locked');
        // A failed stored-mail query returns before any server is asked.
        if (failing === 1) expect(sent).toEqual([]);
      }
    });
  });

  it('applies `filter` to server results', function () {
    answer = (accountId, searchId) => done(searchId, accountId === 'a1' ? ['t-old'] : ['t-other']);
    waitsForPromise(async () => {
      const result = await search(this.client, {
        query: 'pineapple',
        filter: { unread: true },
        limit: 1,
      });
      expect(idsOf(result)).toEqual(['t-recent']);
    });
  });

  it('rounds limit and offset to whole numbers', function () {
    answer = (accountId, searchId) => done(searchId, []);
    waitsForPromise(async () => {
      await search(this.client, { query: 'pineapple', limit: 2.7, offset: -3.5 });
      expect(queries.map((q) => [q.offsetCount, q.limitCount])).toEqual([[0, 2]]);
    });
  });

  it('pages stored mail in SQL when the servers are not asked', function () {
    waitsForPromise(async () => {
      for (const args of [
        { query: 'pineapple', searchServer: false },
        { query: 'from:alice' },
        { filter: { unread: true } },
      ]) {
        queries = [];
        await search(this.client, { ...args, limit: 1.5, offset: 1.2 });
        expect(queries.map((q) => [q.offsetCount, q.limitCount])).toEqual([[1, 1]]);
      }
      expect(sent).toEqual([]);
    });
  });

  it('reports the folders a server could not search', function () {
    answer = (accountId, searchId) =>
      accountId === 'a1'
        ? [
            {
              id: searchId,
              done: true,
              phase: 'done',
              threadIds: ['t-old'],
              errors: [{ folderId: 'f-secret', error: 'ErrorNonExistantFolder' }],
            },
          ]
        : done(searchId, []);
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(idsOf(result)).toEqual(['t-recent', 't-old']);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: some folders could not be searched on the server: Secret (ErrorNonExistantFolder).',
      ]);
    });
  });

  it('names no folder or account MCP may not see in its notes', function () {
    AppEnv.config.set('core.mcp.enabledAccounts', {
      a1: { enabled: true, excludedFolderIds: ['f-secret'] },
      a2: { enabled: false },
    });
    delete clients.a2;
    answer = (accountId, searchId) => [
      {
        id: searchId,
        done: true,
        phase: 'done',
        threadIds: [],
        errors: [
          { folderId: 'f-secret', error: 'ErrorNonExistantFolder' },
          { folderId: 'f-inbox', error: 'ErrorNonExistantFolder' },
        ],
      },
    ];
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(notesOf(result)).toEqual([
        `me@gmail.com: some folders could not be searched on the server: ${inbox.displayName} (ErrorNonExistantFolder).`,
      ]);
      answer = (accountId, searchId) => [
        {
          id: searchId,
          done: true,
          phase: 'done',
          threadIds: [],
          errors: [{ folderId: 'f-secret', error: 'ErrorNonExistantFolder' }],
        },
      ];
      expect((await search(this.client, { query: 'pineapple' })).content.length).toBe(1);
    });
  });

  it('says when the servers cannot run the query', function () {
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple is:read' });
      expect(sent).toEqual([]);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: the query has terms only stored mail can answer, so only stored mail was searched.',
        'me@example.com: the query has terms only stored mail can answer, so only stored mail was searched.',
      ]);
    });
  });

  it('searches the other servers when one cannot be asked', function () {
    answer = (accountId, searchId) => done(searchId, ['t-other']);
    const compile = RemoteSearchQueryBackend.compile;
    spyOn(RemoteSearchQueryBackend, 'compile').andCallFake((ast, account, categories) => {
      if (account.id === 'a1') throw new Error('boom');
      return compile(ast, account, categories);
    });
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(sent.map((s) => s.accountId)).toEqual(['a2']);
      expect(idsOf(result)).toEqual(['t-recent', 't-other']);
      expect(notesOf(result)).toEqual(['me@gmail.com: its server could not be searched (boom).']);
    });
  });

  it('skips an account whose cache is being reset', function () {
    answer = (accountId, searchId) => done(searchId, []);
    bridge._resettingAccountIds.add('a1');
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(sent.map((s) => s.accountId)).toEqual(['a2']);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: its cache is being reset, so its server was not searched.',
      ]);
      expect(bridge.isRemoteSearchRunning('a1')).toBe(false);
    });
  });

  it('leaves a server search running in the app alone', function () {
    answer = (accountId, searchId) => (searchId === 'search-bar' ? null : done(searchId, []));
    bridge.sendMessageToAccount('a1', { type: 'search-remote', searchId: 'search-bar' });
    const heard = [];
    const unlisten = Actions.remoteSearchResultReceived.listen((r) => heard.push(r));
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      unlisten();
      expect(sent.map((s) => [s.accountId, s.packet.searchId === 'search-bar'])).toEqual([
        ['a1', true],
        ['a2', false],
      ]);
      expect(heard.some((r) => r.error === 'superseded')).toBe(false);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: its server is busy with another search, in Mailspring or for another search_mail call, so only stored mail was searched.',
      ]);
    });
  });

  it('returns at once when a search in the app takes over the server', function () {
    answer = (accountId, searchId) => (accountId === 'a2' ? done(searchId, ['t-other']) : null);
    waitsForPromise(async () => {
      const call = search(this.client, { query: 'pineapple' });
      await until(() => !!searchIdSentTo('a1'));
      bridge.sendMessageToAccount('a1', { type: 'search-remote', searchId: 'search-bar' });
      const result = await call;
      expect(idsOf(result)).toEqual(['t-recent', 't-other']);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: a search in Mailspring took over its server, so its results may be incomplete.',
      ]);
      expect(bridge.isRemoteSearchRunning('a1')).toBe(true);
    });
  });

  it('does not take over a server from an overlapping call', function () {
    waitsForPromise(async () => {
      const first = search(this.client, { query: 'pineapple' });
      await until(() => sent.length === 2);
      const second = await search(this.client, { query: 'banana' });
      expect(sent.length).toBe(2);
      expect(idsOf(second)).toEqual(['t-recent']);
      expect(notesOf(second).length).toBe(2);
      engineSends('a1', done(searchIdSentTo('a1'), ['t-old']));
      engineSends('a2', done(searchIdSentTo('a2'), []));
      expect(idsOf(await first)).toEqual(['t-recent', 't-old']);
    });
  });

  it('stops waiting for a sync process that exits, even while it is being asked', function () {
    // A process whose stdin has closed emits 'close' from within sendMessage (mailsync-process.ts).
    clients.a1.sendMessage = () => Actions.mailsyncProcessExited(clients.a1);
    waitsForPromise(async () => {
      const call = search(this.client, { query: 'pineapple' });
      await until(() => !!searchIdSentTo('a2'));
      Actions.mailsyncProcessExited(clients.a2);
      const result = await call;
      expect(idsOf(result)).toEqual(['t-recent']);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: the sync engine stopped during the search.',
        'me@example.com: the sync engine stopped during the search.',
      ]);
    });
  });

  it('applies account and folder access to server results', function () {
    AppEnv.config.set('core.mcp.enabledAccounts', {
      a1: { enabled: true, excludedFolderIds: ['f-secret'] },
      a2: { enabled: false },
    });
    // A server that answers for threads outside the grant is still held to it.
    answer = (accountId, searchId) => done(searchId, ['t-old', 't-old-secret', 't-other']);
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(sent.map((s) => s.accountId)).toEqual(['a1']);
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-recent', 't-old']);
    });
  });

  it('returns stored results with a note when a server does not answer in time', function () {
    answer = (accountId, searchId) =>
      accountId === 'a1'
        ? [{ id: searchId, done: false, phase: 'searching', threadIds: ['t-old'] }]
        : null;
    let result;
    runs(() => {
      search(this.client, { query: 'pineapple' }).then((r) => (result = r));
    });
    // The timeout runs on the faked clock: pump it until the call resolves.
    waitsFor(
      () => {
        advanceClock(1000);
        return !!result;
      },
      'search_mail to give up on the servers',
      5000
    );
    runs(() => {
      expect(result.isError).toBeUndefined();
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-recent', 't-old']);
      expect(result.content[1].text).toContain(
        'me@gmail.com: the server did not answer within 15 s'
      );
      expect(result.content[1].text).toContain('me@example.com: the server did not answer');
      expect(sent.filter((s) => s.packet.type === 'search-remote-cancel').length).toBe(2);
    });
  });

  it('returns stored results with a note when an account is offline or not syncing', function () {
    delete clients.a2;
    answer = (accountId, searchId) => [{ id: searchId, done: true, error: 'ErrorConnection' }];
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(result.isError).toBeUndefined();
      expect(sent.map((s) => s.accountId)).toEqual(['a1']);
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-recent']);
      expect(result.content[1].text.split('\n')).toEqual([
        'me@example.com: not syncing, so its server was not searched.',
        'me@gmail.com: the server search failed (ErrorConnection).',
      ]);
    });
  });

  it('skips the server when searchServer is false', function () {
    answer = (accountId, searchId) => done(searchId, ['t-old']);
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple', searchServer: false });
      expect(sent).toEqual([]);
      expect(threadsOf(result).map((t) => t.id)).toEqual(['t-recent']);
    });
  });
});
