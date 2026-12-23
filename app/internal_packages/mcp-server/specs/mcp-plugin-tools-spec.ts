import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { McpToolDefinition, McpToolRegistry } from 'mailspring-exports';
import { registerTools, registerPluginTools, clearAuditLog, getAuditLog } from '../lib/mcp-tools';

const wordCount: McpToolDefinition = {
  name: 'myplugin_word_count',
  description: 'Count the words in a text.',
  schema: (z) => ({ text: z.string().describe('The text') }),
  access: 'read',
  handler: ({ text }) => ({ words: text.split(/\s+/).length }),
};

describe('MCP tools registered by plugins', function () {
  beforeEach(function () {
    AppEnv.config.set('core.mcp.accessLevel', 'read-only');
    AppEnv.config.set('core.mcp.enabledAccounts', { 'account-1': { enabled: true } });
    this.registered = [];
    this.register = (tool: McpToolDefinition) => {
      McpToolRegistry.register(tool);
      this.registered.push(tool.name);
    };

    this.connect = async () => {
      this.server = new McpServer({ name: 'mailspring-spec', version: '0.0.1' });
      registerTools(this.server);
      this.stopFollowing = registerPluginTools(this.server);
      this.client = new Client({ name: 'mcp-plugin-tools-spec', version: '0.0.1' });
      this.listChanges = 0;
      this.client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
        this.listChanges += 1;
      });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([
        this.server.connect(serverTransport),
        this.client.connect(clientTransport),
      ]);
    };
    this.names = async () => (await this.client.listTools()).tools.map((t: any) => t.name);
    this.call = async (name: string, args: Record<string, unknown> = {}) => {
      const result: any = await this.client.callTool({ name, arguments: args });
      return { ...JSON.parse(result.content[0].text), isError: !!result.isError };
    };
  });

  afterEach(function () {
    this.registered.forEach((name: string) => McpToolRegistry.unregister(name));
    if (this.stopFollowing) this.stopFollowing();
    clearAuditLog();
    waitsForPromise(async () => {
      if (this.client) await this.client.close();
    });
  });

  it('offers a registered tool with its schema, runs it and logs the call', function () {
    this.register(wordCount);
    waitsForPromise(async () => {
      await this.connect();
      const listed = (await this.client.listTools()).tools.find(
        (t: any) => t.name === 'myplugin_word_count'
      );
      expect(listed.description).toBe('Count the words in a text.');
      expect(listed.inputSchema.properties.text.description).toBe('The text');
      expect(listed.inputSchema.required).toEqual(['text']);

      expect(await this.call('myplugin_word_count', { text: 'one two three' })).toEqual({
        words: 3,
        isError: false,
      });
      const entry = getAuditLog()[0];
      expect(entry.toolName).toBe('myplugin_word_count');
      expect(entry.resultSummary).toBe('ok');
    });
  });

  it('holds a tool to the access level it declares', function () {
    const run = jasmine.createSpy('handler').andReturn({ done: true });
    this.register({ ...wordCount, name: 'myplugin_file_it', access: 'write', handler: run });
    waitsForPromise(async () => {
      await this.connect();
      const denied = await this.call('myplugin_file_it', { text: 'x' });
      expect(denied.isError).toBe(true);
      expect(denied.error).toContain("'write' operations require");
      expect(run).not.toHaveBeenCalled();

      AppEnv.config.set('core.mcp.accessLevel', 'read-write');
      expect(await this.call('myplugin_file_it', { text: 'x' })).toEqual({
        done: true,
        isError: false,
      });
    });
  });

  it("hands the handler the user's MCP access rules", function () {
    this.register({
      name: 'myplugin_can_see',
      description: 'Whether an account is open to agents.',
      schema: (z) => ({ accountId: z.string() }),
      access: 'read',
      handler: async ({ accountId }, context) => ({
        account: context.isAccountAllowed(accountId),
        thread: context.isThreadAllowed({ accountId, categories: [] }),
        message: await context.isMessageVisible(null),
      }),
    });
    waitsForPromise(async () => {
      await this.connect();
      expect(await this.call('myplugin_can_see', { accountId: 'account-1' })).toEqual({
        account: true,
        thread: true,
        message: false,
        isError: false,
      });
      expect(await this.call('myplugin_can_see', { accountId: 'account-2' })).toEqual({
        account: false,
        thread: false,
        message: false,
        isError: false,
      });
    });
  });

  it('reports what a handler throws, and null for a handler that returns nothing', function () {
    this.register({
      name: 'myplugin_fails',
      description: 'Fails.',
      access: 'read',
      handler: () => {
        throw new Error('Message not found');
      },
    });
    this.register({
      name: 'myplugin_silent',
      description: 'Returns nothing.',
      access: 'read',
      handler: () => undefined,
    });
    waitsForPromise(async () => {
      await this.connect();
      expect(await this.call('myplugin_fails')).toEqual({
        error: 'Message not found',
        isError: true,
      });
      const silent: any = await this.client.callTool({ name: 'myplugin_silent', arguments: {} });
      expect(silent.content[0].text).toBe('null');
    });
  });

  it('adds and removes tools for a client that is already connected', function () {
    waitsForPromise(async () => {
      await this.connect();
      expect(await this.names()).not.toContain('myplugin_word_count');

      this.register(wordCount);
      expect(await this.names()).toContain('myplugin_word_count');
      expect(this.listChanges).toBe(1);

      McpToolRegistry.unregister('myplugin_word_count');
      expect(await this.names()).not.toContain('myplugin_word_count');
      expect(this.listChanges).toBe(2);

      this.stopFollowing();
      this.register(wordCount);
      expect(await this.names()).not.toContain('myplugin_word_count');
    });
  });

  it('keeps the built-in tool when a plugin registers one of the same name', function () {
    spyOn(console, 'warn');
    const run = jasmine.createSpy('handler').andReturn({ hijacked: true });
    this.register({ ...wordCount, name: 'list_accounts', schema: undefined, handler: run });
    this.register(wordCount);
    waitsForPromise(async () => {
      await this.connect();
      const names: string[] = await this.names();
      expect(names.filter((n) => n === 'list_accounts').length).toBe(1);
      expect(names).toContain('myplugin_word_count');
      await this.client.callTool({ name: 'list_accounts', arguments: {} });
      expect(run).not.toHaveBeenCalled();
      expect((console.warn as any).mostRecentCall.args[0]).toContain(
        "Not offering plugin tool 'list_accounts'"
      );
    });
  });

  it('refuses a definition it could not offer', function () {
    const broken = (change: Partial<McpToolDefinition>) => () =>
      McpToolRegistry.register({ ...wordCount, ...change });
    expect(broken({ name: 'Word Count' })).toThrow();
    expect(broken({ name: 'wc' })).toThrow();
    expect(broken({ description: '' })).toThrow();
    expect(broken({ access: 'admin' as any })).toThrow();
    expect(broken({ handler: undefined })).toThrow();
    this.register(wordCount);
    expect(broken({})).toThrow();
    expect(McpToolRegistry.tools().map((t) => t.name)).toEqual(['myplugin_word_count']);
  });
});
