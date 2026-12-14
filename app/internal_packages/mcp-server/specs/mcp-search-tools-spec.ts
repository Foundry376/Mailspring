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
  SearchQueryParser,
  Thread,
} from 'mailspring-exports';
import { registerTools, clearAuditLog } from '../lib/mcp-tools';

const gmail = new Account({ id: 'a1', provider: 'gmail', emailAddress: 'me@gmail.com' });
const imap = new Account({ id: 'a2', provider: 'imap', emailAddress: 'me@example.com' });
const inbox = new Folder({ id: 'f-inbox', accountId: 'a1', role: 'inbox', path: 'INBOX' });
const secret = new Folder({ id: 'f-secret', accountId: 'a1', path: 'Secret' });
const deleted = new Folder({ id: 'f-deleted', accountId: 'a1', role: 'trash', path: 'Deleted' });
const OLD = new Thread({
  id: 't-old',
  accountId: 'a1',
  subject: 'old',
  lastMessageReceivedTimestamp: new Date('2026-01-10'),
  folders: [inbox],
});

describe('MCP search_mail', function () {
  // What happened, in order: each request sent to a server, each server's done, each query.
  let events: string[];
  let sent: { accountId: string; packet: any }[];
  let answer: (accountId: string, searchId: string) => object | null;
  let clients;
  // The parsed query each stored-mail query ran.
  let searched: any[];

  const fakeQuery = () => {
    const q: any = {};
    for (const m of ['where', 'search', 'order', 'offset', 'limit']) {
      q[m] = () => q;
    }
    q.structuredSearch = (ast) => {
      searched.push(ast);
      return q;
    };
    q.background = () => q;
    q.then = (next) => {
      events.push('query');
      return Promise.resolve([OLD]).then(next);
    };
    return q;
  };

  // Other specs spy on the spec environment's bridge, so put it back.
  let realBridge: typeof AppEnv.mailsyncBridge;

  beforeEach(function () {
    realBridge = AppEnv.mailsyncBridge;
    events = [];
    sent = [];
    searched = [];
    answer = (accountId, searchId) => ({ id: searchId, accountId, done: true });
    clients = { a1: { spawned: true }, a2: { spawned: true } };
    AppEnv.mailsyncBridge = {
      clients: () => clients,
      isResettingCache: () => false,
      sendMessageToAccount: (accountId, packet) => {
        sent.push({ accountId, packet });
        events.push(`${packet.type} ${accountId}`);
        const result = packet.type === 'search-remote' && answer(accountId, packet.searchId);
        if (!result) return;
        Promise.resolve().then(() => {
          events.push(`done ${accountId}`);
          Actions.remoteSearchResultReceived(result);
        });
      },
    } as any;
    spyOn(AccountStore, 'accounts').andReturn([gmail, imap]);
    spyOn(AccountStore, 'accountForId').andCallFake((id) => ({ a1: gmail, a2: imap })[id]);
    spyOn(CategoryStore, 'categories').andReturn([inbox, secret, deleted]);
    spyOn(CategoryStore, 'byId').andCallFake((accountId, id) =>
      [inbox, secret].find((c) => c.id === id)
    );
    spyOn(DatabaseStore, 'findAll').andCallFake(fakeQuery);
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
    // A search left running on its server leaves the queue once its sync process exits.
    Object.values(clients).forEach((client) => Actions.mailsyncProcessExited(client));
    AppEnv.mailsyncBridge = realBridge;
    clearAuditLog();
    waitsForPromise(() => this.client.close());
  });

  const search = (client: Client, args: Record<string, unknown>) =>
    client.callTool({ name: 'search_mail', arguments: args }) as Promise<any>;
  const idsOf = (result: any) => JSON.parse(result.content[0].text).map((t) => t.id);
  const notesOf = (result: any) => result.content[1]?.text.split('\n');
  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 100 && !condition(); i++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(condition()).toBe(true);
  };

  it('runs the stored-mail query once, after every server is done', function () {
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(events).toEqual([
        'search-remote a1',
        'search-remote a2',
        'done a1',
        'done a2',
        'query',
      ]);
      expect(idsOf(result)).toEqual(['t-old']);
      expect(result.content.length).toBe(1);
    });
  });

  it('leaves out trash and spam unless the query names them, as the search bar does', function () {
    waitsForPromise(async () => {
      await search(this.client, { query: 'pineapple', accountId: 'a1' });
      await search(this.client, { query: 'in:trash pineapple', accountId: 'a1' });
      expect(sent.map((s) => s.packet.gmailRaw)).toEqual([
        '(pineapple -((in:trash OR in:spam)))',
        '(in:trash pineapple)',
      ]);
      expect(searched).toEqual([
        SearchQueryParser.parse('(pineapple) NOT (in:trash OR in:spam)'),
        SearchQueryParser.parse('in:trash pineapple'),
      ]);
    });
  });

  it('keeps trash and spam in when the `filter` names them, by role or by folder', function () {
    waitsForPromise(async () => {
      const args = { query: 'pineapple', accountId: 'a1' };
      await search(this.client, { ...args, filter: { in: 'trash' } });
      await search(this.client, { ...args, filter: { or: [{ in: 'Deleted' }, { unread: true }] } });
      await search(this.client, { ...args, filter: { search: 'in:spam' } });
      await search(this.client, { ...args, filter: { in: 'inbox' } });
      await search(this.client, { ...args, filter: { not: { in: 'trash' } } });
      expect(searched).toEqual([
        SearchQueryParser.parse('pineapple'),
        SearchQueryParser.parse('pineapple'),
        SearchQueryParser.parse('pineapple'),
        SearchQueryParser.parse('(pineapple) NOT (in:trash OR in:spam)'),
        SearchQueryParser.parse('(pineapple) NOT (in:trash OR in:spam)'),
      ]);
      const remote = sent.filter((s) => s.packet.type === 'search-remote');
      expect(remote.length).toBe(5);
      // The server request carries only the query, so the server leaves trash and spam out
      // unless the query names them; the tool description says so.
      expect(remote[0].packet.gmailRaw).toEqual('pineapple');
    });
  });

  it('returns what is stored when a server does not finish in time, leaving it searching', function () {
    answer = (accountId, searchId) =>
      accountId === 'a1' ? null : { id: searchId, accountId, done: true };
    waitsForPromise(async () => {
      const call = search(this.client, { query: 'pineapple' });
      await until(() => events.includes('done a2'));
      expect(events).not.toContain('query');
      advanceClock(15 * 1000);
      const result = await call;
      expect(events.slice(-2)).toEqual(['done a2', 'query']);
      expect(idsOf(result)).toEqual(['t-old']);
      expect(notesOf(result)).toEqual([
        'me@gmail.com: the mail server is still searching, so older mail may show up in later searches.',
      ]);
      // The next search replaces it rather than wait behind it.
      answer = (accountId, searchId) => ({ id: searchId, accountId, done: true });
      events = [];
      await search(this.client, { query: 'pineapple', accountId: 'a1' });
      expect(events).toEqual(['search-remote a1', 'done a1', 'query']);
    });
  });

  it('notes servers it could not search, never naming a folder MCP excludes', function () {
    AppEnv.config.set('core.mcp.enabledAccounts', {
      a1: { enabled: true, excludedFolderIds: ['f-secret'] },
      a2: { enabled: true },
    });
    delete clients.a2;
    answer = (accountId, searchId) => ({
      id: searchId,
      accountId,
      done: true,
      errors: [
        { folderId: 'f-secret', error: 'ErrorNonExistantFolder' },
        { folderId: 'f-inbox', error: 'ErrorNonExistantFolder' },
      ],
    });
    waitsForPromise(async () => {
      const result = await search(this.client, { query: 'pineapple' });
      expect(notesOf(result)).toEqual([
        'me@gmail.com: some folders could not be searched on the server: Inbox.',
        'me@example.com: the mail server could not be searched, so only stored mail was.',
      ]);
    });
  });

  it('searches stored mail alone for a `filter` without a `query`', function () {
    waitsForPromise(async () => {
      await search(this.client, { filter: { unread: true } });
      expect(events).toEqual(['query']);
    });
  });
});
