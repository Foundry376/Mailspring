import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  AccountStore,
  Actions,
  AttachmentStore,
  Contact,
  DatabaseStore,
  DraftFactory,
  DraftStore,
  ExtensionRegistry,
  FeatureUsageStore,
  File,
  InlineStyleTransformer,
  Message,
  SendDraftTask,
  SignatureStore,
  SyncbackDraftTask,
  TaskQueue,
} from 'mailspring-exports';
import { registerTools, clearAuditLog, getAuditLog } from '../lib/mcp-tools';
import * as MailAccessBodies from '../../../src/services/mail-access/bodies';
import OpenTrackingComposerExtension from '../../open-tracking/lib/open-tracking-composer-extension';
import LinkTrackingComposerExtension from '../../link-tracking/lib/link-tracking-composer-extension';
import SignatureComposerExtension from '../../composer-signature/lib/signature-composer-extension';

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

type LocalAttachment = { path: string; sha256: string };

function sha256Of(filePath: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// What an agent sends after hashing the file with its own tools.
function hashed(filePath: string): LocalAttachment {
  return { path: filePath, sha256: sha256Of(filePath) };
}

// A refused attachment waits on a real timer before answering, which the spec runner's fake
// clock would hold forever.
function useRealTimers() {
  beforeEach(function () {
    jasmine.unspy(window, 'setTimeout');
    jasmine.unspy(window, 'clearTimeout');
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

const signatureTag = (name: string) => `<signature id="${name}"><p>${name}</p></signature>`;

// The account's own address and its alias each have a signature.
function useSignatures() {
  beforeEach(function () {
    const signatures = {
      [TEST_ACCOUNT_EMAIL]: { id: 'personal', body: '<p>personal</p>' },
      [TEST_ACCOUNT_ALIAS_EMAIL]: { id: 'alias', body: '<p>alias</p>' },
    };
    spyOn(SignatureStore, 'signatureForEmail').andCallFake((email: string) => signatures[email]);
    ExtensionRegistry.Composer.register(SignatureComposerExtension);
  });
  afterEach(() => ExtensionRegistry.Composer.unregister(SignatureComposerExtension));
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

    const createDraft = (client: Client, body: string, attachments?: LocalAttachment[]) =>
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
      useRealTimers();

      const expectRefused = (result: any, queued: any[], filePath: string) => {
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(`Couldn't attach '${filePath}'`);
        expect(queued.length).toBe(0);
        expect(filesCopiedInto(AttachmentStore._filesDirectory)).toEqual([]);
      };

      it('attaches each file whose sha256 matches, in the order given', function () {
        waitsForPromise(async () => {
          const invoice = hashed(path.join(local.dir, 'invoice.pdf'));
          const photo = hashed(path.join(local.dir, 'photo.png'));
          // shasum prints lowercase, Get-FileHash uppercase.
          photo.sha256 = photo.sha256.toUpperCase();
          const result: any = await createDraft(this.client, '<p>Hi</p>', [invoice, photo]);
          expect(result.isError).toBeFalsy();
          const draft = queuedDraft(this.queued);
          expectAttached(draft, result, local.dir, ['invoice.pdf', 'photo.png']);
          expect(draft.files.every((f) => f.messageId === null && !f.contentId)).toBe(true);
        });
      });

      it('refuses a file whose sha256 does not match, writing nothing', function () {
        spyOn(AttachmentStore, 'createFileForDraftFromBytes').andCallThrough();

        waitsForPromise(async () => {
          const invoice = hashed(path.join(local.dir, 'invoice.pdf'));
          const photo = path.join(local.dir, 'photo.png');
          const result: any = await createDraft(this.client, '<p>Hi</p>', [
            invoice,
            { path: photo, sha256: sha256Of(invoice.path) },
          ]);
          expectRefused(result, this.queued, photo);
          // Only the invoice, whose hash matched, was ever written; it was removed on refusal.
          const written = (AttachmentStore.createFileForDraftFromBytes as jasmine.Spy).calls;
          expect(written.map((c) => c.args[0])).toEqual(['invoice.pdf']);
        });
      });

      it('attaches the bytes it hashed when the path is swapped for a symlink after opening', function () {
        const secret = path.join(local.dir, 'secret.txt');
        fs.writeFileSync(secret, 'secret');
        const invoice = hashed(path.join(local.dir, 'invoice.pdf'));
        const realOpen = fs.promises.open;
        spyOn(fs.promises, 'open').andCallFake(async (p: string, flags: number) => {
          const handle = await realOpen.call(fs.promises, p, flags);
          fs.unlinkSync(p);
          fs.symlinkSync(secret, p);
          return handle;
        });

        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', [invoice]);
          expect(result.isError).toBeFalsy();
          const [file] = queuedDraft(this.queued).files;
          expect(fs.readFileSync(AttachmentStore.pathForFile(file), 'utf8')).toEqual('invoice');
        });
      });

      it('never reveals the hash of a file it refuses', function () {
        waitsForPromise(async () => {
          const photo = path.join(local.dir, 'photo.png');
          const actual = sha256Of(photo);
          const result: any = await createDraft(this.client, '<p>Hi</p>', [
            { path: photo, sha256: 'ab'.repeat(32) },
          ]);
          expect(result.isError).toBe(true);
          const everything = JSON.stringify([result, getAuditLog()]).toLowerCase();
          expect(everything).not.toContain(actual);
        });
      });

      it('refuses a missing file, a directory and a wrong hash with the same message', function () {
        waitsForPromise(async () => {
          const target = path.join(local.dir, 'target');
          const messages: string[] = [];
          const attempt = async () => {
            const result: any = await createDraft(this.client, '<p>Hi</p>', [
              { path: target, sha256: 'ab'.repeat(32) },
            ]);
            expectRefused(result, this.queued, target);
            messages.push(result.content[0].text);
          };
          await attempt();
          fs.mkdirSync(target);
          await attempt();
          fs.rmdirSync(target);
          fs.writeFileSync(target, 'contents');
          await attempt();
          expect(new Set(messages).size).toBe(1);
        });
      });

      if (process.platform !== 'win32') {
        it('refuses a named pipe without waiting on it', function () {
          const fifo = path.join(local.dir, 'pipe');
          execFileSync('mkfifo', [fifo]);
          waitsForPromise({ timeout: 2000 }, async () => {
            const result: any = await createDraft(this.client, '<p>Hi</p>', [
              { path: fifo, sha256: 'ab'.repeat(32) },
            ]);
            expectRefused(result, this.queued, fifo);
          });
        });
      }

      it('refuses a missing or malformed sha256 before reading anything', function () {
        spyOn(fs.promises, 'open').andCallThrough();
        const invoice = path.join(local.dir, 'invoice.pdf');

        waitsForPromise(async () => {
          for (const attachment of [
            { path: invoice },
            { path: invoice, sha256: sha256Of(invoice).slice(1) },
            { path: invoice, sha256: 'z'.repeat(64) },
          ]) {
            const result: any = await createDraft(this.client, '<p>Hi</p>', [attachment as any]);
            expect(result.isError).toBe(true);
          }
          expect(fs.promises.open).not.toHaveBeenCalled();
          expect(this.queued.length).toBe(0);
        });
      });

      it('refuses a relative path', function () {
        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', [
            { path: 'invoice.pdf', sha256: sha256Of(path.join(local.dir, 'invoice.pdf')) },
          ]);
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain('absolute');
          expect(this.queued.length).toBe(0);
        });
      });

      it('refuses a UNC or device path without touching it', function () {
        spyOn(fs.promises, 'stat').andCallThrough();

        waitsForPromise(async () => {
          for (const unc of [
            '\\\\attacker\\share\\x.pdf',
            '//attacker/share/x.pdf',
            '\\\\?\\C:\\x.pdf',
          ]) {
            const result: any = await createDraft(this.client, '<p>Hi</p>', [
              { path: unc, sha256: 'ab'.repeat(32) },
            ]);
            expect(result.isError).toBe(true);
            expect(result.content[0].text).toContain('on this computer');
          }
          expect(fs.promises.stat).not.toHaveBeenCalled();
          expect(this.queued.length).toBe(0);
        });
      });

      it('takes as long to refuse a missing file as one it had to copy and hash', function () {
        waitsForPromise(async () => {
          const started = Date.now();
          await createDraft(this.client, '<p>Hi</p>', [
            { path: path.join(local.dir, 'missing.pdf'), sha256: 'ab'.repeat(32) },
          ]);
          expect(Date.now() - started).not.toBeLessThan(500);
        });
      });

      it('refuses files over 25MB in total before reading the one that goes over', function () {
        // Sparse files, so the spec writes no real data.
        const big = [path.join(local.dir, 'part1.bin'), path.join(local.dir, 'part2.bin')];
        for (const p of big) {
          fs.writeFileSync(p, '');
          fs.truncateSync(p, 13 * 1000000);
        }
        spyOn(fs.promises, 'open').andCallThrough();

        waitsForPromise(async () => {
          const result: any = await createDraft(this.client, '<p>Hi</p>', big.map(hashed));
          expectRefused(result, this.queued, big[1]);
          const opened = (fs.promises.open as jasmine.Spy).calls.map((c) => c.args[0]);
          expect(opened.filter((p) => p.startsWith(local.dir))).toEqual([big[0]]);
        });
      });

      it('records each file it was asked to attach in the audit log', function () {
        waitsForPromise(async () => {
          const invoice = hashed(path.join(local.dir, 'invoice.pdf'));
          const missing = path.join(local.dir, 'missing.pdf');
          await createDraft(this.client, `<p>${'Long body. '.repeat(40)}</p>`, [
            invoice,
            { path: missing, sha256: 'ab'.repeat(32) },
          ]);
          const attaches = getAuditLog().filter((e) => e.toolName === 'create_draft: attach');
          expect(attaches.map((e) => [e.params, e.resultSummary])).toEqual([
            [invoice.path, 'ok'],
            [missing, 'refused'],
          ]);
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

    describe('with from', function () {
      // AccountStore caches its lookups, which outlive the accounts each spec starts with.
      beforeEach(() => ((AccountStore as any)._caches = {}));
      afterEach(() => ((AccountStore as any)._caches = {}));

      const createFrom = (client: Client, from: string, accountId?: string) =>
        client.callTool({
          name: 'create_draft',
          arguments: {
            to: [{ email: 'a@example.com' }],
            subject: 'Hi',
            body: 'Hi',
            from,
            accountId,
          },
        });

      it("sends from the alias it names, matched as the composer's From menu offers it", function () {
        waitsForPromise(async () => {
          const result: any = await createFrom(
            this.client,
            ` ${TEST_ACCOUNT_ALIAS_EMAIL.toUpperCase()} `,
            TEST_ACCOUNT_ID
          );
          expect(result.isError).toBeFalsy();
          const [sender] = queuedDraft(this.queued).from;
          expect([sender.name, sender.email]).toEqual([
            'Mailspring Test Alternate',
            TEST_ACCOUNT_ALIAS_EMAIL,
          ]);
          expect(JSON.parse(result.content[0].text).from).toBe(TEST_ACCOUNT_ALIAS_EMAIL);
        });
      });

      it('creates the draft in the account the address belongs to when no accountId is given', function () {
        waitsForPromise(async () => {
          const result: any = await createFrom(this.client, 'second+alternate@gmail.com');
          expect(result.isError).toBeFalsy();
          const fields = (DraftFactory.createDraft as jasmine.Spy).calls[0].args[0];
          expect(fields.accountId).toBe('second-test-account-id');
          expect(fields.from.map((c) => [c.name, c.email])).toEqual([
            ['Second Alternate', 'second+alternate@gmail.com'],
          ]);
        });
      });

      it("prefers the account's own name for an alias that shares its address", function () {
        waitsForPromise(async () => {
          await createFrom(this.client, 'second@gmail.com');
          const fields = (DraftFactory.createDraft as jasmine.Spy).calls[0].args[0];
          expect(fields.from.map((c) => [c.name, c.email])).toEqual([
            ['Second', 'second@gmail.com'],
          ]);
        });
      });

      it("refuses an address that isn't the named account's, listing the ones it has", function () {
        waitsForPromise(async () => {
          const result: any = await createFrom(this.client, 'second@gmail.com', TEST_ACCOUNT_ID);
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain(
            `Use one of: ${TEST_ACCOUNT_EMAIL}, ${TEST_ACCOUNT_ALIAS_EMAIL}.`
          );
          expect(DraftFactory.createDraft).not.toHaveBeenCalled();
          expect(this.queued.length).toBe(0);
        });
      });

      it("refuses an alias that is another account's address, as sending would", function () {
        // An alias that is also the second account's own address: SendDraftTask attributes it
        // to that account, so a draft in this one couldn't be sent from it.
        const account = AccountStore.accountForId(TEST_ACCOUNT_ID);
        account.aliases = [...account.aliases, 'Mailspring Test <second@gmail.com>'];
        (AccountStore as any)._caches = {};

        waitsForPromise(async () => {
          for (const from of ['second@gmail.com', 'tester+unconfigured@mailspring.com']) {
            const result: any = await createFrom(this.client, from, TEST_ACCOUNT_ID);
            expect(result.isError).toBe(true);
            expect(result.content[0].text).toContain(
              `Use one of: ${TEST_ACCOUNT_EMAIL}, ${TEST_ACCOUNT_ALIAS_EMAIL}.`
            );
          }
          expect(DraftFactory.createDraft).not.toHaveBeenCalled();

          await createFrom(this.client, 'second@gmail.com');
          const fields = (DraftFactory.createDraft as jasmine.Spy).calls[0].args[0];
          expect(fields.accountId).toBe('second-test-account-id');
        });
      });

      it('refuses an address of no account, or of one excluded from MCP access', function () {
        AppEnv.config.set('core.mcp.enabledAccounts', {
          [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: [] },
          'second-test-account-id': { enabled: false, excludedFolderIds: [] },
        });
        waitsForPromise(async () => {
          for (const from of ['stranger@example.com', 'second+alternate@gmail.com']) {
            const result: any = await createFrom(this.client, from);
            expect(result.isError).toBe(true);
            expect(result.content[0].text).toContain('is not an address of any account');
          }
          const named: any = await createFrom(
            this.client,
            'x@example.com',
            'second-test-account-id'
          );
          expect(named.content[0].text).toContain('Access denied');
          expect(named.content[0].text).not.toContain('second+alternate');
          expect(DraftFactory.createDraft).not.toHaveBeenCalled();
        });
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

    const replyToThread = (client: Client, body: string, attachments?: LocalAttachment[]) =>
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

    it('replies from the address `from` names, refusing one of another account', function () {
      stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

      waitsForPromise(async () => {
        const refused: any = await this.client.callTool({
          name: 'reply_to_thread',
          arguments: { threadId: 'thread-1', body: 'Hi', from: 'second@gmail.com' },
        });
        expect(refused.isError).toBe(true);
        expect(refused.content[0].text).toContain(
          `'second@gmail.com' is not an address of account`
        );
        expect(this.queued.length).toBe(0);

        const result: any = await this.client.callTool({
          name: 'reply_to_thread',
          arguments: { threadId: 'thread-1', body: 'Hi', from: TEST_ACCOUNT_ALIAS_EMAIL },
        });
        expect(result.isError).toBeFalsy();
        expect(queuedDraft(this.queued).from.map((c) => c.email)).toEqual([
          TEST_ACCOUNT_ALIAS_EMAIL,
        ]);
        expect(JSON.parse(result.content[0].text).from).toBe(TEST_ACCOUNT_ALIAS_EMAIL);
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

    it('replies to the newest sent message, not to an unsent draft after it', function () {
      const original = new Message({
        id: 'msg-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'original@example.com',
        from: [new Contact({ email: 'sender@example.com' })],
        to: [new Contact({ email: TEST_ACCOUNT_EMAIL })],
        subject: 'Question',
        date: new Date('2026-12-01T09:00:00Z'),
        body: '<p>Original question</p>',
      });
      const earlierDraft = new Message({
        id: 'draft-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'draft-1@mailspring',
        replyToHeaderMessageId: 'original@example.com',
        draft: true,
        from: [new Contact({ email: TEST_ACCOUNT_EMAIL })],
        to: [new Contact({ email: 'sender@example.com' })],
        subject: 'Re: Question',
        date: new Date('2026-12-08T09:00:00Z'),
        body: '<p>Rejected wording</p>',
      });
      const messagesQuery: any = {
        include: () => messagesQuery,
        order: () => [earlierDraft, original],
      };
      (DatabaseStore.findAll as jasmine.Spy).andReturn(messagesQuery);

      waitsForPromise(async () => {
        const result: any = await replyToThread(this.client, '<p>Approved wording</p>');
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.replyToHeaderMessageId).toBe('original@example.com');
        expect(draft.body).toContain('Original question');
        expect(draft.body).not.toContain('Rejected wording');
      });
    });

    it('never replies to or quotes a message in a folder excluded from MCP access', function () {
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['f-private'] },
      });
      const allowed = new Message({
        id: 'msg-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'allowed@example.com',
        from: [new Contact({ email: 'sender@example.com' })],
        subject: 'Question',
        date: new Date('2026-12-01T09:00:00Z'),
        body: '<p>Allowed message</p>',
        folders: { 'f-inbox': 1 },
      });
      const excluded = new Message({
        id: 'msg-2',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'excluded@example.com',
        from: [new Contact({ email: 'sender@example.com' })],
        subject: 'Question',
        date: new Date('2026-12-02T09:00:00Z'),
        body: '<p>Private message</p>',
        folders: { 'f-private': 1 },
      });
      const messagesQuery: any = { include: () => messagesQuery, order: () => [excluded, allowed] };
      (DatabaseStore.findAll as jasmine.Spy).andReturn(messagesQuery);

      waitsForPromise(async () => {
        const result: any = await replyToThread(this.client, '<p>Reply</p>');
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.replyToHeaderMessageId).toBe('allowed@example.com');
        expect(draft.body).toContain('Allowed message');
        expect(draft.body).not.toContain('Private message');
      });
    });

    describe('with attachments', function () {
      const local: { dir?: string } = {};
      useLocalFiles(local);
      useRealTimers();

      it('copies each local file into the reply', function () {
        stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

        waitsForPromise(async () => {
          const result: any = await replyToThread(this.client, '<p>Attached.</p>', [
            hashed(path.join(local.dir, 'photo.png')),
          ]);
          expect(result.isError).toBeFalsy();
          expectAttached(queuedDraft(this.queued), result, local.dir, ['photo.png']);
        });
      });

      it('creates no reply when a sha256 does not match', function () {
        stubReplyDraft({ plaintext: false, body: '<blockquote>Original</blockquote>' });

        waitsForPromise(async () => {
          const result: any = await replyToThread(this.client, '<p>Attached.</p>', [
            { path: path.join(local.dir, 'photo.png'), sha256: 'ab'.repeat(32) },
          ]);
          expect(result.isError).toBe(true);
          expect(this.queued.length).toBe(0);
        });
      });
    });
  });

  describe('new draft signatures', function () {
    useSignatures();

    const create = (client: Client, from?: string, signature?: boolean) =>
      client.callTool({
        name: 'create_draft',
        arguments: {
          to: [{ email: 'a@example.com' }],
          subject: 'Hi',
          body: '<p>Hi</p>',
          accountId: TEST_ACCOUNT_ID,
          from,
          signature,
        },
      });

    it('leaves the signature off when asked', function () {
      waitsForPromise(async () => {
        await create(this.client, undefined, false);
        const { body } = queuedDraft(this.queued);
        expect(body).toContain('<p>Hi</p>');
        expect(body).not.toContain('<signature');
      });
    });

    it("signs a new draft with the sending address's signature", function () {
      waitsForPromise(async () => {
        await create(this.client);
        await create(this.client, TEST_ACCOUNT_ALIAS_EMAIL);
        const bodies = this.queued.map((task) => task.draft.body);
        expect(bodies).toEqual([
          `${INLINED_MARKER}<p>Hi</p><br/>${signatureTag('personal')}`,
          `${INLINED_MARKER}<p>Hi</p><br/>${signatureTag('alias')}`,
        ]);
      });
    });

    it('adds no signature to a plain-text draft, as in the composer', function () {
      AppEnv.config.set('core.composing.html', false);
      waitsForPromise(async () => {
        await create(this.client);
        expect(queuedDraft(this.queued).body).not.toContain('personal');
      });
    });

    it("signs a reply with the chosen sender's signature above the quote, or not at all", function () {
      const quote = `<blockquote class="gmail_quote">Original ${signatureTag('quoted')}</blockquote>`;
      spyOn(DatabaseStore, 'find').andReturn(
        Promise.resolve({ id: 'thread-1', accountId: TEST_ACCOUNT_ID, categories: [] })
      );
      spyOn(DraftFactory, 'latestMessageForReply').andReturn(
        Promise.resolve(new Message({ id: 'msg-1', accountId: TEST_ACCOUNT_ID }))
      );
      spyOn(DraftFactory, 'createDraftForReply').andCallFake(
        async () =>
          new Message({
            accountId: TEST_ACCOUNT_ID,
            threadId: 'thread-1',
            draft: true,
            plaintext: false,
            from: [new Contact({ email: TEST_ACCOUNT_EMAIL })],
            body: quote,
          })
      );
      waitsForPromise(async () => {
        await this.client.callTool({
          name: 'reply_to_thread',
          arguments: { threadId: 'thread-1', body: '<p>Hi</p>', from: TEST_ACCOUNT_ALIAS_EMAIL },
        });
        const { body } = queuedDraft(this.queued);
        expect(body).toContain('<p>Hi</p>');
        expect(body.endsWith(`${signatureTag('alias')}${quote}`)).toBe(true);

        await this.client.callTool({
          name: 'reply_to_thread',
          arguments: { threadId: 'thread-1', body: '<p>Hi</p>', signature: false },
        });
        const unsigned = this.queued[1].draft.body;
        expect(unsigned.endsWith(quote)).toBe(true);
        expect(unsigned.replace(quote, '')).not.toContain('<signature');
      });
    });
  });

  describe('update_draft', function () {
    beforeEach(function () {
      this.original = new Message({
        id: 'msg-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'original@example.com',
        from: [new Contact({ name: 'Sender', email: 'sender@example.com' })],
        to: [new Contact({ email: TEST_ACCOUNT_EMAIL })],
        subject: 'Question',
        date: new Date('2026-12-01T09:00:00Z'),
        body: '<p>Original question, long enough that a plain-text quote has to wrap it.</p>',
      });
      this.draft = new Message({
        id: 'draft-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
        headerMessageId: 'draft-1@mailspring',
        replyToHeaderMessageId: 'original@example.com',
        draft: true,
        plaintext: false,
        from: [new Contact({ email: TEST_ACCOUNT_EMAIL })],
        to: [new Contact({ email: 'sender@example.com' })],
        subject: 'Re: Question',
        body: '<p>Rejected wording</p><blockquote class="gmail_quote">old quote</blockquote>',
        files: [new File({ id: 'file-1', filename: 'invoice.pdf', accountId: TEST_ACCOUNT_ID })],
      });
      this.draft.directlyAttachMetadata('link-tracking', { tracked: true });

      spyOn(DatabaseStore, 'findBy').andCallFake((klass, where: any) => {
        const found = where.draft
          ? [this.draft].find((d) => d && d.headerMessageId === where.headerMessageId)
          : [this.original].find((m) => m && m.headerMessageId === where.headerMessageId);
        const query: any = Promise.resolve(found || null);
        query.include = () => query;
        return query;
      });
      // The session a composer would share, holding the draft without a database read.
      DraftStore._createSession(this.draft.headerMessageId, this.draft);
    });

    afterEach(function () {
      DraftStore._cleanupAllSessions();
      delete DraftStore._draftsSending['draft-1@mailspring'];
      DraftStore._draftsAwaitingAddsToSend.delete('draft-1@mailspring');
    });

    const updateDraft = (client: Client, args: Record<string, unknown>) =>
      client.callTool({
        name: 'update_draft',
        arguments: { headerMessageId: 'draft-1@mailspring', ...args },
      });

    const expectRefused = (result: any, queued: any[], message: string) => {
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain(message);
      expect(queued.length).toBe(0);
    };

    // The body reply_to_thread would have started this reply with.
    const replyQuote = (original: Message) =>
      DraftFactory.createDraftForReply({
        message: original,
        thread: { id: 'thread-1' } as any,
        type: 'reply',
      }).then((d) => d.body);

    it('replaces the body of a reply, quoting the original as reply_to_thread does', function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { body: '<p>Approved wording</p>' });
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        const quote = await replyQuote(this.original);
        expect(draft.body).toBe(`${INLINED_MARKER}<p>Approved wording</p>\n\n${quote}`);
        expect(draft.body).toContain('Original question');
        expect(draft.body).not.toContain('Rejected wording');
        expect(draft.body).not.toContain('old quote');
        expect(draft.replyToHeaderMessageId).toBe('original@example.com');
      });
    });

    it("strips the user's own open-tracking pixel from the rebuilt quote", function () {
      const pixel = `<img src="https://link.getmailspring.com/open/${TEST_ACCOUNT_ID.toUpperCase()}/x">`;
      this.original.body = `<p>Original question</p>${pixel}<img src="https://example.com/logo.png">`;

      waitsForPromise(async () => {
        await updateDraft(this.client, { body: '<p>Approved wording</p>' });
        const { body } = queuedDraft(this.queued);
        expect(body).toContain('Original question');
        expect(body).toContain('https://example.com/logo.png');
        expect(body).not.toContain('getmailspring.com/open');
      });
    });

    it('prepares the body the way create_draft does', function () {
      this.draft.replyToHeaderMessageId = null;

      waitsForPromise(async () => {
        await updateDraft(this.client, { body: HOSTILE_BODY });
        expectSanitizedThenInlined(queuedDraft(this.queued).body);
      });
    });

    it('quotes a plaintext reply in wrapped plain text, leaving the body unchanged', function () {
      this.draft.plaintext = true;
      this.draft.body = 'Rejected wording';
      // On while the tool runs: the draft's own format decides how it is quoted.
      AppEnv.config.set('core.composing.html', true);

      waitsForPromise(async () => {
        await updateDraft(this.client, { body: PLAINTEXT_BODY });
        const { body } = queuedDraft(this.queued);
        AppEnv.config.set('core.composing.html', false);
        const quote = await replyQuote(this.original);
        expect(quote).toContain('> Original question');
        expect(body).toBe(`${PLAINTEXT_BODY}\n\n${quote}`);
        expect((InlineStyleTransformer.run as jasmine.Spy).calls.length).toBe(0);
      });
    });

    it('changes the subject and recipients alone, keeping the rest of the draft', function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, {
          subject: 'Re: Question (revised)',
          to: [{ name: 'Ann', email: 'ann@example.com' }],
          cc: [{ email: 'cc@example.com' }],
          bcc: [],
        });
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.subject).toBe('Re: Question (revised)');
        expect(draft.to.map((c) => [c.name, c.email])).toEqual([['Ann', 'ann@example.com']]);
        expect(draft.cc.map((c) => c.email)).toEqual(['cc@example.com']);
        expect(draft.bcc).toEqual([]);
        expect(draft.body).toBe(
          '<p>Rejected wording</p><blockquote class="gmail_quote">old quote</blockquote>'
        );
        expect(draft.files.map((f) => f.id)).toEqual(['file-1']);
        expect(draft.metadataForPluginId('link-tracking')).toEqual({ tracked: true });

        const { files, ...rest } = JSON.parse(result.content[0].text);
        expect(files.map((f) => f.id)).toEqual(['file-1']);
        expect(rest).toEqual({
          headerMessageId: 'draft-1@mailspring',
          accountId: TEST_ACCOUNT_ID,
          threadId: 'thread-1',
          from: TEST_ACCOUNT_EMAIL,
          subject: 'Re: Question (revised)',
        });
      });
    });

    it('changes the sender to an alias of the account, keeping the rest of the draft', function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { from: TEST_ACCOUNT_ALIAS_EMAIL });
        expect(result.isError).toBeFalsy();
        const draft = queuedDraft(this.queued);
        expect(draft.from.map((c) => [c.name, c.email])).toEqual([
          ['Mailspring Test Alternate', TEST_ACCOUNT_ALIAS_EMAIL],
        ]);
        expect(draft.subject).toBe('Re: Question');
        expect(draft.files.map((f) => f.id)).toEqual(['file-1']);
        expect(JSON.parse(result.content[0].text).from).toBe(TEST_ACCOUNT_ALIAS_EMAIL);
      });
    });

    describe('with a signature', function () {
      useSignatures();

      const QUOTE = '<blockquote class="gmail_quote">old quote</blockquote>';

      it("replaces it with the new sender's, leaving the text and quote", function () {
        this.draft.body = `<p>Hi</p>${signatureTag('personal')}${QUOTE}`;
        waitsForPromise(async () => {
          await updateDraft(this.client, { from: TEST_ACCOUNT_ALIAS_EMAIL });
          expect(queuedDraft(this.queued).body).toBe(`<p>Hi</p>${signatureTag('alias')}${QUOTE}`);
        });
      });

      it('leaves it alone when the sender given is the current one', function () {
        const body = `<p>Hi</p>${signatureTag('custom')}${QUOTE}`;
        this.draft.body = body;
        waitsForPromise(async () => {
          await updateDraft(this.client, { from: TEST_ACCOUNT_EMAIL });
          expect(queuedDraft(this.queued).body).toBe(body);
        });
      });

      it('keeps the one the draft has, even a non-default one, below a new body', function () {
        this.draft.body = `<p>Hi</p>${signatureTag('custom')}${QUOTE}`;
        waitsForPromise(async () => {
          await updateDraft(this.client, { body: '<p>Approved</p>' });
          const { body } = queuedDraft(this.queued);
          expect(body).toContain(signatureTag('custom'));
          expect(body).not.toContain('personal');
          expect(body.indexOf('Approved')).toBeLessThan(body.indexOf('<signature'));
          expect(body.indexOf('<signature')).toBeLessThan(body.indexOf('Original question'));
        });
      });

      it('removes it when signature is false', function () {
        this.draft.body = `<p>Hi</p>${signatureTag('custom')}${QUOTE}`;
        waitsForPromise(async () => {
          await updateDraft(this.client, { signature: false });
          expect(queuedDraft(this.queued).body).toBe(`<p>Hi</p>${QUOTE}`);
        });
      });

      it("adds the sender's default to an unsigned draft when signature is true", function () {
        this.draft.body = `<p>Hi</p>${QUOTE}`;
        waitsForPromise(async () => {
          await updateDraft(this.client, { signature: true });
          expect(queuedDraft(this.queued).body).toBe(
            `<p>Hi</p><br/>${signatureTag('personal')}${QUOTE}`
          );
        });
      });

      it('adds none for a new sender when signature is false', function () {
        this.draft.body = `<p>Hi</p>${signatureTag('personal')}${QUOTE}`;
        waitsForPromise(async () => {
          await updateDraft(this.client, { from: TEST_ACCOUNT_ALIAS_EMAIL, signature: false });
          expect(queuedDraft(this.queued).body).toBe(`<p>Hi</p>${QUOTE}`);
        });
      });

      it('adds none to a new body when the draft has none', function () {
        waitsForPromise(async () => {
          await updateDraft(this.client, { body: '<p>Approved</p>' });
          expect(queuedDraft(this.queued).body).not.toContain('<signature');
        });
      });
    });

    it("refuses a sender that isn't an address of the draft's account", function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, {
          from: 'second+alternate@gmail.com',
          subject: 'Re: Changed',
        });
        expectRefused(
          result,
          this.queued,
          `Use one of: ${TEST_ACCOUNT_EMAIL}, ${TEST_ACCOUNT_ALIAS_EMAIL}.`
        );
        expect(this.draft.subject).toBe('Re: Question');
      });
    });

    it('changes the draft in the session an open composer edits', function () {
      waitsForPromise(async () => {
        const session = await DraftStore.sessionForClientId('draft-1@mailspring');
        await updateDraft(this.client, { subject: 'Re: Revised' });
        expect(session.draft().subject).toBe('Re: Revised');
        expect(queuedDraft(this.queued)).toBe(session.draft());
      });
    });

    it('refuses a call that changes nothing', function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, {});
        expectRefused(result, this.queued, 'Give at least one of');
      });
    });

    it('refuses an unknown draft', function () {
      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, {
          headerMessageId: 'unknown@mailspring',
          subject: 'Hi',
        });
        expectRefused(
          result,
          this.queued,
          `Draft with headerMessageId 'unknown@mailspring' not found`
        );
      });
    });

    it('refuses a draft in a folder excluded from MCP access', function () {
      this.draft.folders = { 'f-private': 1 };
      AppEnv.config.set('core.mcp.enabledAccounts', {
        [TEST_ACCOUNT_ID]: { enabled: true, excludedFolderIds: ['f-private'] },
      });

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { subject: 'Hi' });
        expectRefused(
          result,
          this.queued,
          `Draft with headerMessageId 'draft-1@mailspring' not found`
        );
      });
    });

    it('refuses a draft being sent from a composer, or waiting for attachments to send', function () {
      waitsForPromise(async () => {
        DraftStore._draftsSending['draft-1@mailspring'] = true;
        let result: any = await updateDraft(this.client, { body: '<p>Too late</p>' });
        expectRefused(result, this.queued, 'is being sent');
        delete DraftStore._draftsSending['draft-1@mailspring'];

        DraftStore._draftsAwaitingAddsToSend.add('draft-1@mailspring');
        result = await updateDraft(this.client, { body: '<p>Too late</p>' });
        expectRefused(result, this.queued, 'is being sent');
      });
    });

    it('refuses a draft whose send is queued, as send_draft queues it', function () {
      spyOn(TaskQueue, 'queue').andReturn([new SendDraftTask({ draft: this.draft })]);

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { subject: 'Hi' });
        expectRefused(result, this.queued, 'is being sent');
      });
    });

    it('refuses a draft scheduled with Send Later, pointing to cancel_scheduled_send', function () {
      this.draft.directlyAttachMetadata('send-later', { expiration: new Date('2099-01-01') });

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { subject: 'Hi' });
        expectRefused(result, this.queued, 'cancel_scheduled_send');
      });
    });

    it("refuses to change a forward's body, but not its subject", function () {
      this.draft.replyToHeaderMessageId = null;
      this.draft.forwardedHeaderMessageId = 'original@example.com';

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { body: '<p>FYI</p>' });
        expectRefused(result, this.queued, "A forward's body can't be changed");

        const subjectResult: any = await updateDraft(this.client, { subject: 'Fwd: Revised' });
        expect(subjectResult.isError).toBeFalsy();
        expect(queuedDraft(this.queued).subject).toBe('Fwd: Revised');
      });
    });

    it('refuses a new body for a reply whose original is no longer available', function () {
      this.original = null;

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { body: '<p>Approved wording</p>' });
        expectRefused(result, this.queued, 'no longer available');
      });
    });

    it('quotes an original whose body is fetched first, as get_message does', function () {
      const fetched = new Message({ ...this.original, body: '<p>Fetched original</p>' });
      this.original.body = null;
      spyOn(MailAccessBodies, 'fetchMissingBodies').andReturn(Promise.resolve([fetched]));

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { body: '<p>Approved</p>' });
        expect(result.isError).toBeFalsy();
        expect(queuedDraft(this.queued).body).toContain('Fetched original');
      });
    });

    it('refuses a new body for a reply whose original body could not be fetched', function () {
      this.original.body = null;
      spyOn(MailAccessBodies, 'fetchMissingBodies').andCallFake((messages) =>
        Promise.resolve(messages)
      );

      waitsForPromise(async () => {
        const result: any = await updateDraft(this.client, { body: '<p>Approved</p>' });
        expectRefused(result, this.queued, "hasn't been downloaded");
      });
    });
  });

  describe('tracking', function () {
    const TRACKING_IDS = ['open-tracking', 'link-tracking'];
    const OPEN_ON = { open_count: 0, open_data: [] };
    const LINK_ON = { tracked: true };

    beforeEach(function () {
      this.activePlugins = new Set(TRACKING_IDS);
      this.usablePlugins = new Set(TRACKING_IDS);
      spyOn(AppEnv.packages, 'isPackageActive').andCallFake((id) => this.activePlugins.has(id));
      spyOn(FeatureUsageStore, 'isUsable').andCallFake((id) => this.usablePlugins.has(id));
      spyOn(DraftFactory, 'createDraft').andCallFake(
        async (fields: any) =>
          new Message({ ...fields, accountId: TEST_ACCOUNT_ID, draft: true } as any)
      );
    });

    afterEach(function () {
      for (const id of TRACKING_IDS) AppEnv.config.unset(`plugins.${id}.defaultOn`);
    });

    const createDraft = (client: Client, args: Record<string, unknown> = {}) =>
      client.callTool({
        name: 'create_draft',
        arguments: { to: [{ email: 'a@example.com' }], subject: 'Hi', body: '<p>Hi</p>', ...args },
      });

    const expectTracking = (result: any, draft: Message, opens: boolean, links: boolean) => {
      expect(result.isError).toBeFalsy();
      expect(JSON.parse(result.content[0].text).tracking).toEqual({ opens, links });
      expect(draft.metadataForPluginId('open-tracking')).toEqual(opens ? OPEN_ON : null);
      expect(draft.metadataForPluginId('link-tracking')).toEqual(links ? LINK_ON : null);
    };

    it("turns on open and link tracking when omitted, as the composer's defaults do", function () {
      waitsForPromise(async () => {
        const result = await createDraft(this.client);
        expectTracking(result, queuedDraft(this.queued), true, true);
      });
    });

    it('follows a default the user switched off in the composer', function () {
      AppEnv.config.set('plugins.open-tracking.defaultOn', false);

      waitsForPromise(async () => {
        const result = await createDraft(this.client);
        expectTracking(result, queuedDraft(this.queued), false, true);
      });
    });

    it('lets trackOpens and trackLinks override the defaults either way', function () {
      AppEnv.config.set('plugins.link-tracking.defaultOn', false);

      waitsForPromise(async () => {
        const result = await createDraft(this.client, { trackOpens: false, trackLinks: true });
        expectTracking(result, queuedDraft(this.queued), false, true);
      });
    });

    it("leaves tracking off when the user's plan has none left, even if asked for", function () {
      this.usablePlugins.delete('open-tracking');

      waitsForPromise(async () => {
        const result = await createDraft(this.client, { trackOpens: true, trackLinks: true });
        expectTracking(result, queuedDraft(this.queued), false, true);
      });
    });

    it('leaves tracking off when its plugin is not running, as without a Mailspring ID', function () {
      this.activePlugins.clear();

      waitsForPromise(async () => {
        const result = await createDraft(this.client, { trackOpens: true, trackLinks: true });
        expectTracking(result, queuedDraft(this.queued), false, false);
      });
    });

    it('leaves tracking off for plain-text drafts, which the composer offers none for', function () {
      AppEnv.config.set('core.composing.html', false);

      waitsForPromise(async () => {
        const result = await createDraft(this.client, { trackOpens: true, trackLinks: true });
        expectTracking(result, queuedDraft(this.queued), false, false);
      });
    });

    it('applies to replies too', function () {
      const thread = { id: 'thread-1', accountId: TEST_ACCOUNT_ID, categories: [] };
      const message = new Message({
        id: 'msg-1',
        accountId: TEST_ACCOUNT_ID,
        threadId: 'thread-1',
      });
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(thread));
      const messagesQuery: any = { include: () => messagesQuery, order: () => [message] };
      spyOn(DatabaseStore, 'findAll').andReturn(messagesQuery);
      spyOn(DraftFactory, 'createDraftForReply').andReturn(
        Promise.resolve(
          new Message({
            accountId: TEST_ACCOUNT_ID,
            threadId: 'thread-1',
            draft: true,
            plaintext: false,
            body: '<blockquote>Original</blockquote>',
          })
        )
      );

      waitsForPromise(async () => {
        const result = await this.client.callTool({
          name: 'reply_to_thread',
          arguments: { threadId: 'thread-1', body: '<p>Hi</p>', trackLinks: false },
        });
        expectTracking(result, queuedDraft(this.queued), true, false);
      });
    });
  });

  describe('send_draft', function () {
    beforeEach(function () {
      AppEnv.config.set('core.mcp.accessLevel', 'read-write-send');
      ExtensionRegistry.Composer.register(OpenTrackingComposerExtension);
      ExtensionRegistry.Composer.register(LinkTrackingComposerExtension);

      this.draft = new Message({
        accountId: TEST_ACCOUNT_ID,
        headerMessageId: 'draft-1@mailspring',
        draft: true,
        plaintext: false,
        to: [new Contact({ email: 'a@example.com' })],
        body: '<p>See <a href="https://example.com/page">this</a></p>',
      });
      spyOn(DatabaseStore, 'findBy').andCallFake(() => ({
        include: () => Promise.resolve(this.draft),
      }));
    });

    afterEach(function () {
      ExtensionRegistry.Composer.unregister(OpenTrackingComposerExtension);
      ExtensionRegistry.Composer.unregister(LinkTrackingComposerExtension);
    });

    const sendDraft = (client: Client) =>
      client.callTool({ name: 'send_draft', arguments: { headerMessageId: 'draft-1@mailspring' } });

    const queuedSend = (queued: any[]): SendDraftTask => {
      expect(queued.length).toBe(1);
      expect(queued[0] instanceof SendDraftTask).toBe(true);
      return queued[0];
    };

    it("runs the composer extensions' send transforms on a tracked draft", function () {
      this.draft.directlyAttachMetadata('open-tracking', { open_count: 0, open_data: [] });
      this.draft.directlyAttachMetadata('link-tracking', { tracked: true });

      waitsForPromise(async () => {
        const result: any = await sendDraft(this.client);
        expect(result.isError).toBeFalsy();
        const { perRecipientBodies } = queuedSend(this.queued);

        const recipientBody = perRecipientBodies['a@example.com'];
        expect(recipientBody).toMatch(/<img alt="" src="[^"]+\/o\/[\w-]+\.png">/);
        expect(recipientBody).toContain('/link/draft-1@mailspring/0?redirect=');
        expect(perRecipientBodies.self).toBe(this.draft.body);
      });
    });

    it('sends an untracked draft unchanged', function () {
      waitsForPromise(async () => {
        const result: any = await sendDraft(this.client);
        expect(result.isError).toBeFalsy();
        const task = queuedSend(this.queued);
        expect(task.perRecipientBodies).toBeUndefined();
        expect(task.draft.body).toBe(this.draft.body);
      });
    });
  });
});
