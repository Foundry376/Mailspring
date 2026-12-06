import fs from 'fs';
import os from 'os';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  Actions,
  AttachmentStore,
  DatabaseStore,
  DraftFactory,
  InlineStyleTransformer,
  Message,
  SyncbackDraftTask,
  TaskQueue,
} from 'mailspring-exports';
import { registerTools, clearAuditLog } from '../lib/mcp-tools';

const STYLE_BLOCK = '<style>p { color: red; }</style>';
const INLINED_MARKER = '<!-- inlined -->';

// Text that HTML sanitizing would mangle: & < > become entities and the address is dropped.
const PLAINTEXT_BODY = 'Fish & chips at 5 > 4, ask Contact <john@example.com>';

const HOSTILE_BODY =
  STYLE_BLOCK +
  '<p>Thanks!</p>' +
  '<img src="https://example.com/x.png" onerror="alert(1)">' +
  '<script>alert(2)</script>' +
  '<a href="javascript:alert(3)">link</a>' +
  '<iframe src="https://example.com"></iframe>';

// The inliner should receive sanitized HTML with its <style> block intact, and its output
// is what lands in the draft.
function expectSanitizedThenInlined(body: string) {
  const inliner = InlineStyleTransformer.run as jasmine.Spy;
  expect(inliner.calls.length).toBe(1);
  const inlinerInput = inliner.calls[0].args[0];
  expectSanitized(inlinerInput);
  expect(inlinerInput).toContain(STYLE_BLOCK);
  expect(body).toContain(INLINED_MARKER + inlinerInput);
}

// Points AttachmentStore at a temporary files directory and writes the files an agent attaches.
function useLocalFiles(spec: { dir?: string }) {
  let originalFilesDirectory: string;

  beforeEach(function () {
    spec.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-mcp-draft-spec-'));
    originalFilesDirectory = AttachmentStore._filesDirectory;
    AttachmentStore._filesDirectory = path.join(spec.dir, 'files');
    fs.writeFileSync(path.join(spec.dir, 'invoice.pdf'), 'invoice');
    fs.writeFileSync(path.join(spec.dir, 'photo.png'), 'photo');
  });

  afterEach(function () {
    AttachmentStore._filesDirectory = originalFilesDirectory;
    fs.rmSync(spec.dir, { recursive: true, force: true });
  });
}

function filesCopiedInto(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
}

function expectAttached(draft: Message, result: any, localDir: string, names: string[]) {
  expect(draft.files.map((f) => f.filename)).toEqual(names);
  for (const file of draft.files) {
    expect(fs.readFileSync(AttachmentStore.pathForFile(file), 'utf8')).toEqual(
      fs.readFileSync(path.join(localDir, file.filename), 'utf8')
    );
  }
  const { files } = JSON.parse(result.content[0].text);
  expect(files.map((f) => f.filename)).toEqual(names);
  expect(files.map((f) => f.id)).toEqual(draft.files.map((f) => f.id));
}

function expectSanitized(body: string) {
  expect(body).toContain('<p>Thanks!</p>');
  expect(body).toContain('<img src="https://example.com/x.png">');
  expect(body).not.toContain('onerror');
  expect(body).not.toContain('<script');
  expect(body).not.toContain('javascript:');
  expect(body).not.toContain('<iframe');
}

describe('MCP draft tools', function () {
  beforeEach(function () {
    AppEnv.config.set('core.mcp.accessLevel', 'read-write');
    AppEnv.config.set('core.composing.html', true);
    this.server = new McpServer({ name: 'mailspring-spec', version: '0.0.1' });
    registerTools(this.server);
    this.client = new Client({ name: 'mcp-draft-tools-spec', version: '0.0.1' });

    this.queued = [];
    spyOn(Actions, 'queueTask').andCallFake((task) => this.queued.push(task));
    spyOn(TaskQueue, 'waitForPerformLocal').andReturn(Promise.resolve());
    // The real inliner round-trips through the main process, which specs don't run.
    spyOn(InlineStyleTransformer, 'run').andCallFake((html: string) =>
      Promise.resolve(INLINED_MARKER + html)
    );

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    waitsForPromise(() =>
      Promise.all([this.server.connect(serverTransport), this.client.connect(clientTransport)])
    );
  });

  afterEach(function () {
    clearAuditLog();
    waitsForPromise(() => this.client.close());
  });

  const queuedDraft = (queued: any[]): Message => {
    expect(queued.length).toBe(1);
    expect(queued[0] instanceof SyncbackDraftTask).toBe(true);
    return queued[0].draft;
  };

  describe('create_draft', function () {
    beforeEach(function () {
      spyOn(DraftFactory, 'createDraft').andCallFake(
        async (fields: any) =>
          new Message({ ...fields, accountId: TEST_ACCOUNT_ID, draft: true } as any)
      );
    });

    const createDraft = (client: Client, body: string, attachments?: string[]) =>
      client.callTool({
        name: 'create_draft',
        arguments: { to: [{ email: 'a@example.com' }], subject: 'Hi', body, attachments },
      });

    it('sanitizes the agent-supplied body, then inlines its styles', function () {
      waitsForPromise(async () => {
        const result: any = await createDraft(this.client, HOSTILE_BODY);
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.plaintext).toBe(false);
        expectSanitizedThenInlined(draft.body);
      });
    });

    it('stores the body unchanged when HTML composing is off', function () {
      AppEnv.config.set('core.composing.html', false);

      waitsForPromise(async () => {
        const result: any = await createDraft(this.client, PLAINTEXT_BODY);
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.plaintext).toBe(true);
        expect(draft.body).toBe(PLAINTEXT_BODY);
        expect((InlineStyleTransformer.run as jasmine.Spy).calls.length).toBe(0);
      });
    });

    describe('with attachments', function () {
      const local: { dir?: string } = {};
      useLocalFiles(local);

      it('copies each local file into the draft, in the order given', function () {
        waitsForPromise(async () => {
          const paths = [path.join(local.dir, 'invoice.pdf'), path.join(local.dir, 'photo.png')];
          const result: any = await createDraft(this.client, '<p>Hi</p>', paths);
          expect(result.isError).toBeFalsy();
          const draft = queuedDraft(this.queued);
          expectAttached(draft, result, local.dir, ['invoice.pdf', 'photo.png']);
          expect(draft.files.every((f) => f.messageId === null && !f.contentId)).toBe(true);
        });
      });

      it('creates no draft and leaves no copied files when a path cannot be read', function () {
        waitsForPromise(async () => {
          const missing = path.join(local.dir, 'missing.pdf');
          const result: any = await createDraft(this.client, '<p>Hi</p>', [
            path.join(local.dir, 'invoice.pdf'),
            missing,
          ]);
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain(missing);
          expect(this.queued.length).toBe(0);
          expect(filesCopiedInto(AttachmentStore._filesDirectory)).toEqual([]);
        });
      });

      it('refuses a relative path', function () {
        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', ['invoice.pdf']);
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain('absolute');
          expect(this.queued.length).toBe(0);
        });
      });

      it('refuses a directory', function () {
        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', [local.dir]);
          expect(result.isError).toBe(true);
          expect(this.queued.length).toBe(0);
        });
      });

      it('refuses files that add up to more than 25MB, removing the copies', function () {
        // Sparse files, so the spec writes no real data.
        const big = [path.join(local.dir, 'part1.bin'), path.join(local.dir, 'part2.bin')];
        for (const p of big) {
          fs.writeFileSync(p, '');
          fs.truncateSync(p, 13 * 1000000);
        }

        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', big);
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain('25MB');
          expect(this.queued.length).toBe(0);
          expect(filesCopiedInto(AttachmentStore._filesDirectory)).toEqual([]);
        });
      });

      it('returns an empty file list when nothing is attached', function () {
        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>');
          expect(result.isError).toBeFalsy();
          expect(queuedDraft(this.queued).files).toEqual([]);
          expect(JSON.parse(result.content[0].text).files).toEqual([]);
        });
      });
    });

    it('refuses an accountId that matches no account, instead of using the default', function () {
      waitsForPromise(async () => {
        const result: any = await this.client.callTool({
          name: 'create_draft',
          arguments: {
            to: [{ email: 'a@example.com' }],
            subject: 'Hi',
            body: '<p>Hi</p>',
            accountId: 'no-such-account',
          },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("Account 'no-such-account' not found");
        expect(DraftFactory.createDraft).not.toHaveBeenCalled();
        expect(this.queued.length).toBe(0);
      });
    });
  });

  describe('reply_to_thread', function () {
    beforeEach(function () {
      const thread = { id: 'thread-1', accountId: TEST_ACCOUNT_ID, categories: [] };
      const message = new Message({
        id: 'msg-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
      });
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(thread));
      const messagesQuery: any = { include: () => messagesQuery, order: () => [message] };
      spyOn(DatabaseStore, 'findAll').andReturn(messagesQuery);
    });

    const stubReplyDraft = (fields: { plaintext: boolean; body: string }) =>
      spyOn(DraftFactory, 'createDraftForReply').andReturn(
        Promise.resolve(
          new Message({ accountId: TEST_ACCOUNT_ID, threadId: 'thread-1', draft: true, ...fields })
        )
      );

    const replyToThread = (client: Client, body: string, attachments?: string[]) =>
      client.callTool({
        name: 'reply_to_thread',
        arguments: { threadId: 'thread-1', body, attachments },
      });

    it('sanitizes and inlines the agent-supplied body, keeping the quoted reply', function () {
      stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

      waitsForPromise(async () => {
        const result: any = await replyToThread(this.client, HOSTILE_BODY);
        expect(result.isError).toBeFalsy();
        const { body } = queuedDraft(this.queued);
        expectSanitizedThenInlined(body);
        expect(body).toContain('<blockquote>Original</blockquote>');
      });
    });

    it('prepends the body unchanged to a plaintext reply', function () {
      stubReplyDraft({ plaintext: true, body: '> Original' });

      waitsForPromise(async () => {
        const result: any = await replyToThread(this.client, PLAINTEXT_BODY);
        expect(result.isError).toBeFalsy();
        expect(queuedDraft(this.queued).body).toBe(`${PLAINTEXT_BODY}\n\n> Original`);
        expect((InlineStyleTransformer.run as jasmine.Spy).calls.length).toBe(0);
      });
    });

    describe('with attachments', function () {
      const local: { dir?: string } = {};
      useLocalFiles(local);

      it('copies each local file into the reply', function () {
        stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

        waitsForPromise(async () => {
          const result: any = await replyToThread(this.client, '<p>Attached.</p>', [
            path.join(local.dir, 'photo.png'),
          ]);
          expect(result.isError).toBeFalsy();
          expectAttached(queuedDraft(this.queued), result, local.dir, ['photo.png']);
        });
      });

      it('creates no reply when a path cannot be read', function () {
        stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

        waitsForPromise(async () => {
          const result: any = await replyToThread(this.client, '<p>Attached.</p>', [
            path.join(local.dir, 'missing.png'),
          ]);
          expect(result.isError).toBe(true);
          expect(this.queued.length).toBe(0);
        });
      });
    });
  });
});
