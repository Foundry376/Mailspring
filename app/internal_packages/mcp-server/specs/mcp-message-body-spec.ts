import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Actions, DatabaseStore, Message, Thread } from 'mailspring-exports';
import { registerTools, clearAuditLog } from '../lib/mcp-tools';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BODY = '<p>Synced body</p>';

function makeMessage(id: string, body: string | null, folderId = 'folder-inbox') {
  return new Message({
    id,
    accountId: TEST_ACCOUNT_ID,
    threadId: 'thread-1',
    subject: 'Body fixtures',
    date: new Date(2026, 0, 1),
    body,
    folders: { [folderId]: 0 },
  } as any);
}

function makeThread(folderIds: string[] = []) {
  const thread = new Thread({
    id: 'thread-1',
    accountId: TEST_ACCOUNT_ID,
    subject: 'Body fixtures',
  } as any);
  // `categories` is derived from folders and labels; only the ids matter to the access check.
  thread.folders = folderIds.map((id) => ({ id })) as any;
  return thread;
}

// A resolved promise carrying the ModelQuery methods the tools chain before awaiting.
function fakeQuery(result: any) {
  const query: any = Promise.resolve(result);
  query.include = () => query;
  query.order = () => query;
  query.where = () => query;
  return query;
}

// ---------------------------------------------------------------------------
// Specs
// ---------------------------------------------------------------------------

describe('MCP message bodies', function () {
  beforeEach(function () {
    AppEnv.config.set('core.mcp.accessLevel', 'read-only');
    AppEnv.config.set('core.mcp.enabledAccounts', {});

    // The stored rows, re-read on every query so a body "arriving" from the sync engine is seen
    // by the tools' poll loop.
    this.rows = [];
    this.thread = makeThread();
    spyOn(DatabaseStore, 'find').andCallFake((klass, id) =>
      fakeQuery(klass === Thread ? this.thread : this.rows.find((m) => m.id === id) || null)
    );
    spyOn(DatabaseStore, 'findAll').andCallFake((klass) =>
      fakeQuery(klass === Thread ? [this.thread] : this.rows)
    );

    this.server = new McpServer({ name: 'mailspring-spec', version: '0.0.1' });
    registerTools(this.server);
    this.client = new Client({ name: 'mcp-message-body-spec', version: '0.0.1' });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    waitsForPromise(() =>
      Promise.all([this.server.connect(serverTransport), this.client.connect(clientTransport)])
    );
  });

  afterEach(function () {
    clearAuditLog();
    waitsForPromise(() => this.client.close());
  });

  // Simulates the sync engine downloading the requested bodies.
  const deliverBodies = function (rows: Message[]) {
    spyOn(Actions, 'fetchBodies').andCallFake((requested: Message[]) => {
      for (const m of requested) {
        const i = rows.findIndex((r) => r.id === m.id);
        rows[i] = makeMessage(m.id, BODY, Object.keys(m.folders)[0]);
      }
    });
  };

  // The poll loop sleeps on the faked clock and measures its deadline with Date.now(), so pump
  // both until the call resolves. The SDK's own request timeout runs on the faked clock too, so
  // the request gets a deadline the pumping can't reach.
  const callWhilePumping = function (
    client: Client,
    name: string,
    args: object,
    expectError = false
  ) {
    let now = Date.now();
    spyOn(Date, 'now').andCallFake(() => now);
    let result: any = null;
    runs(function () {
      client
        .callTool({ name, arguments: args as any }, undefined, { timeout: 60 * 60 * 1000 })
        .then(
          (r) => (result = r),
          (err) => (result = { error: `client error: ${err}` })
        );
    });
    waitsFor(
      function () {
        now += 500;
        advanceClock(500);
        return result !== null;
      },
      `${name} to resolve`,
      10000
    );
    return () => {
      expect(!!result.isError).toBe(expectError);
      return JSON.parse(result.content[0].text);
    };
  };

  describe('get_message', function () {
    it('returns a stored body without fetching it', function () {
      this.rows.push(makeMessage('msg-1', BODY));
      spyOn(Actions, 'fetchBodies');

      waitsForPromise(async () => {
        const result: any = await this.client.callTool({
          name: 'get_message',
          arguments: { messageId: 'msg-1' },
        });
        const payload = JSON.parse(result.content[0].text);
        expect(payload.body).toBe(BODY);
        expect(payload.bodyDownloaded).toBeUndefined();
        expect(Actions.fetchBodies).not.toHaveBeenCalled();
      });
    });

    it('fetches a missing body and returns it', function () {
      this.rows.push(makeMessage('msg-1', null));
      deliverBodies(this.rows);

      const payload = callWhilePumping(this.client, 'get_message', { messageId: 'msg-1' });
      runs(function () {
        expect((Actions.fetchBodies as any).calls[0].args[0].map((m) => m.id)).toEqual(['msg-1']);
        const message = payload();
        expect(message.body).toBe(BODY);
        expect(message.bodyDownloaded).toBeUndefined();
      });
    });

    it('flags a body that never arrives', function () {
      this.rows.push(makeMessage('msg-1', null));
      spyOn(Actions, 'fetchBodies');

      const payload = callWhilePumping(this.client, 'get_message', { messageId: 'msg-1' });
      runs(function () {
        expect(Actions.fetchBodies).toHaveBeenCalled();
        const message = payload();
        expect(message.body).toBe(null);
        expect(message.bodyDownloaded).toBe(false);
      });
    });

    it('neither returns nor fetches a message in an excluded folder', function () {
      this.rows.push(makeMessage('msg-1', null, 'folder-private'));
      spyOn(Actions, 'fetchBodies');
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });

      waitsForPromise(async () => {
        const result: any = await this.client.callTool({
          name: 'get_message',
          arguments: { messageId: 'msg-1' },
        });
        expect(result.isError).toBe(true);
        expect(JSON.parse(result.content[0].text).error).toBe(`Message 'msg-1' not found`);
        expect(Actions.fetchBodies).not.toHaveBeenCalled();
      });
    });

    it('returns nothing for a message moved to an excluded folder while its body was fetched', function () {
      this.rows.push(makeMessage('msg-1', null));
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows[0] = makeMessage('msg-1', BODY, 'folder-private');
      });

      const payload = callWhilePumping(this.client, 'get_message', { messageId: 'msg-1' }, true);
      runs(function () {
        expect(payload().error).toBe(`Message 'msg-1' not found`);
      });
    });
    it('returns nothing for a message deleted while its body was fetched', function () {
      this.rows.push(makeMessage('msg-1', null));
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows.splice(0, 1);
      });

      const payload = callWhilePumping(this.client, 'get_message', { messageId: 'msg-1' }, true);
      runs(function () {
        expect(payload().error).toBe(`Message 'msg-1' not found`);
      });
    });

    it('returns nothing for a message moved to an excluded folder while its body never arrived', function () {
      this.rows.push(makeMessage('msg-1', null));
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows[0] = makeMessage('msg-1', null, 'folder-private');
      });

      const payload = callWhilePumping(this.client, 'get_message', { messageId: 'msg-1' }, true);
      runs(function () {
        expect(payload().error).toBe(`Message 'msg-1' not found`);
      });
    });
  });

  describe('get_thread', function () {
    it('fetches only the missing bodies and keeps message order', function () {
      this.rows.push(makeMessage('msg-1', BODY), makeMessage('msg-2', null));
      deliverBodies(this.rows);

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' });
      runs(function () {
        expect((Actions.fetchBodies as any).calls[0].args[0].map((m) => m.id)).toEqual(['msg-2']);
        const { messages } = payload();
        expect(messages.map((m) => m.id)).toEqual(['msg-1', 'msg-2']);
        expect(messages.map((m) => m.body)).toEqual([BODY, BODY]);
      });
    });

    it('flags bodies that never arrive', function () {
      this.rows.push(makeMessage('msg-1', BODY), makeMessage('msg-2', null));
      spyOn(Actions, 'fetchBodies');

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' });
      runs(function () {
        const [stored, missing] = payload().messages;
        expect(stored.bodyDownloaded).toBeUndefined();
        expect(missing.body).toBe(null);
        expect(missing.bodyDownloaded).toBe(false);
      });
    });

    it('does not fetch or return messages in an excluded folder', function () {
      this.rows.push(makeMessage('msg-1', null), makeMessage('msg-2', null, 'folder-private'));
      deliverBodies(this.rows);
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' });
      runs(function () {
        expect((Actions.fetchBodies as any).calls[0].args[0].map((m) => m.id)).toEqual(['msg-1']);
        expect(payload().messages.map((m) => m.id)).toEqual(['msg-1']);
      });
    });

    it('returns nothing for a thread moved to an excluded folder while bodies were fetched', function () {
      this.rows.push(makeMessage('msg-1', null));
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows[0] = makeMessage('msg-1', BODY);
        this.thread = makeThread(['folder-private']);
      });

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' }, true);
      runs(function () {
        expect(payload().error).toBe(`Thread 'thread-1' not found`);
      });
    });

    it('drops a message deleted while its body was fetched', function () {
      this.rows.push(makeMessage('msg-1', null), makeMessage('msg-2', null));
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows.splice(0, 2, makeMessage('msg-2', BODY));
      });

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' });
      runs(function () {
        const { messages } = payload();
        expect(messages.map((m) => m.id)).toEqual(['msg-2']);
        expect(messages[0].body).toBe(BODY);
      });
    });

    it('leaves out a stored message moved to an excluded folder while another body was fetched', function () {
      this.rows.push(makeMessage('msg-1', BODY), makeMessage('msg-2', null));
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['folder-private'] },
      });
      spyOn(Actions, 'fetchBodies').andCallFake(() => {
        this.rows[0] = makeMessage('msg-1', BODY, 'folder-private');
        this.rows[1] = makeMessage('msg-2', BODY);
      });

      const payload = callWhilePumping(this.client, 'get_thread', { threadId: 'thread-1' });
      runs(function () {
        expect(payload().messages.map((m) => m.id)).toEqual(['msg-2']);
      });
    });
  });
});
