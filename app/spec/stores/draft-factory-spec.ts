import _ from 'underscore';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  File,
  Account,
  Actions,
  Thread,
  Contact,
  Message,
  DraftStore,
  AccountStore,
  DatabaseStore,
  AttachmentStore,
  MailboxPerspective,
  SanitizeTransformer,
  FocusedContentStore,
  InlineStyleTransformer,
  FocusedPerspectiveStore,
} from 'mailspring-exports';

import DraftFactory from '../../src/flux/stores/draft-factory';
import { installTestCacheAuthority } from '../attachment-cache/test-authority';

let msgFromMe = null;
let fakeThread = null;
let fakeMessage1 = null;
let msgWithReplyTo = null;
let fakeMessageWithFiles = null;
let msgWithReplyToDuplicates = null;
let msgWithReplyToFromMe = null;
let account = null;
const downloadData = {};

const expectContactsEqual = (a, b) => {
  expect(a.map((c) => c.email).sort()).toEqual(b.map((c) => c.email).sort());
};

// Points AttachmentStore at a temporary files directory holding the bytes of `files`.
const useTemporaryFilesDirectory = (files: () => File[]) => {
  let originalFilesDirectory: string = null;
  let tmpDir: string = null;
  let authority: { dispose: () => void } = null;
  beforeEach(() => {
    originalFilesDirectory = AttachmentStore._filesDirectory;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-draft-factory-spec-'));
    AttachmentStore._filesDirectory = tmpDir;
    authority = installTestCacheAuthority(tmpDir);
    spyOn(AttachmentStore, '_ensurePreviewOfFile');
    for (const file of files()) {
      const filePath = AttachmentStore.pathForFile(file);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, `bytes of ${file.id}`);
    }
  });
  afterEach(() => {
    authority.dispose();
    AttachmentStore._filesDirectory = originalFilesDirectory;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
};

const expectOwnCopiesOfFiles = (draftFiles: File[], originals: File[]) => {
  expect(draftFiles.length).toBe(originals.length);
  draftFiles.forEach((copy, idx) => {
    const original = originals[idx];
    expect(copy).not.toBe(original);
    expect(copy.id).not.toEqual(original.id);
    expect(copy.messageId).toBe(null);
    expect(copy.filename).toEqual(original.filename);
    expect(copy.size).toEqual(original.size);
    expect(copy.contentType).toEqual(original.contentType);
    expect(copy.contentId).toEqual(original.contentId);
    expect(fs.readFileSync(AttachmentStore.pathForFile(copy), 'utf8')).toEqual(
      `bytes of ${original.id}`
    );
    expect(fs.existsSync(AttachmentStore.pathForFile(original))).toBe(true);
  });
};

describe('DraftFactory', function draftFactory() {
  beforeEach(() => {
    // Out of the scope of these specs
    spyOn(InlineStyleTransformer, 'run').andCallFake((input) => Promise.resolve(input));
    spyOn(SanitizeTransformer, 'run').andCallFake((input) => Promise.resolve(input));
    spyOn(AttachmentStore, 'getDownloadDataForFile').andCallFake((fid) => {
      return downloadData[fid];
    });

    account = AccountStore.accounts()[0];
    const files = [
      new File({
        filename: 'test.jpg',
        accountId: account.id,
        id: 'a',
        messageId: 'fake-message-with-files',
        size: 10,
        contentType: 'image/jpeg',
        contentId: 'inline-image@mailspring',
      }),
      new File({
        filename: 'test.pdj',
        accountId: account.id,
        id: 'b',
        messageId: 'fake-message-with-files',
        size: 10,
        contentType: 'application/pdf',
      }),
    ];
    files.forEach((file) => {
      downloadData[file.id] = {
        fileId: file.id,
        filename: file.filename,
      };
    });

    fakeThread = new Thread({
      id: 'fake-thread-id',
      accountId: account.id,
      subject: 'Fake Subject',
    });

    fakeMessage1 = new Message({
      id: 'fake-message-1',
      headerMessageId: 'fake-message-1@localhost',
      accountId: account.id,
      to: [
        new Contact({ email: 'ben@mailspring.com' }),
        new Contact({ email: 'evan@mailspring.com' }),
      ],
      cc: [new Contact({ email: 'mg@mailspring.com' }), account.me()],
      bcc: [new Contact({ email: 'recruiting@mailspring.com' })],
      from: [new Contact({ email: 'customer@example.com', name: 'Customer' })],
      threadId: 'fake-thread-id',
      body: 'Fake Message 1',
      subject: 'Fake Subject',
      date: new Date(1415814587),
    });

    fakeMessageWithFiles = new Message({
      id: 'fake-message-with-files',
      headerMessageId: 'fake-message-with-files@localhost',
      accountId: account.id,
      to: [
        new Contact({ email: 'ben@mailspring.com' }),
        new Contact({ email: 'evan@mailspring.com' }),
      ],
      cc: [new Contact({ email: 'mg@mailspring.com' }), account.me()],
      bcc: [new Contact({ email: 'recruiting@mailspring.com' })],
      from: [new Contact({ email: 'customer@example.com', name: 'Customer' })],
      files: files,
      threadId: 'fake-thread-id',
      body: 'Fake Message 1',
      subject: 'Fake Subject',
      date: new Date(1415814587),
    });

    msgFromMe = new Message({
      id: 'fake-message-3',
      headerMessageId: 'fake-message-3@localhost',
      accountId: account.id,
      to: [new Contact({ email: '1@1.com' }), new Contact({ email: '2@2.com' })],
      cc: [new Contact({ email: '3@3.com' }), new Contact({ email: '4@4.com' })],
      bcc: [new Contact({ email: '5@5.com' }), new Contact({ email: '6@6.com' })],
      from: [account.me()],
      threadId: 'fake-thread-id',
      body: 'Fake Message 2',
      subject: 'Re: Fake Subject',
      date: new Date(1415814587),
    });

    msgWithReplyTo = new Message({
      id: 'fake-message-reply-to',
      headerMessageId: 'fake-message-reply-to@localhost',
      accountId: account.id,
      to: [new Contact({ email: '1@1.com' }), new Contact({ email: '2@2.com' })],
      cc: [new Contact({ email: '3@3.com' }), new Contact({ email: '4@4.com' })],
      bcc: [new Contact({ email: '5@5.com' }), new Contact({ email: '6@6.com' })],
      replyTo: [new Contact({ email: 'reply-to@5.com' }), new Contact({ email: 'reply-to@6.com' })],
      from: [new Contact({ email: 'from@5.com' })],
      threadId: 'fake-thread-id',
      body: 'Fake Message 2',
      subject: 'Re: Fake Subject',
      date: new Date(1415814587),
    });

    msgWithReplyToFromMe = new Message({
      accountId: account.id,
      threadId: 'fake-thread-id',
      from: [account.me()],
      to: [new Contact({ email: 'tiffany@popular.com', name: 'Tiffany' })],
      replyTo: [new Contact({ email: 'danco@gmail.com', name: 'danco@gmail.com' })],
    });

    msgWithReplyToDuplicates = new Message({
      id: 'fake-message-reply-to-duplicates',
      headerMessageId: 'fake-message-reply-to-duplicates@localhost',
      accountId: account.id,
      to: [new Contact({ email: '1@1.com' }), new Contact({ email: '2@2.com' })],
      cc: [new Contact({ email: '1@1.com' }), new Contact({ email: '4@4.com' })],
      from: [new Contact({ email: 'reply-to@5.com' })],
      replyTo: [new Contact({ email: 'reply-to@5.com' })],
      threadId: 'fake-thread-id',
      body: 'Fake Message Duplicates',
      subject: 'Re: Fake Subject',
      date: new Date(1415814587),
    });
  });

  describe('creating drafts', () => {
    describe('createDraftForSendAgain', () => {
      useTemporaryFilesDirectory(() => fakeMessageWithFiles.files);

      it('creates a new editable message with the original contents and recipients', () => {
        waitsForPromise(() =>
          DraftFactory.createDraftForSendAgain(fakeMessageWithFiles).then((draft) => {
            expect(draft.threadId).toBeFalsy();
            expect(draft.replyToHeaderMessageId).toBeFalsy();
            expect(draft.forwardedHeaderMessageId).toBeFalsy();
            expect(draft.subject).toBe(fakeMessageWithFiles.subject);
            expect(draft.body).toBe(fakeMessageWithFiles.body);
            expect(draft.to).toEqual(fakeMessageWithFiles.to);
            expect(draft.cc).toEqual(fakeMessageWithFiles.cc);
            expect(draft.bcc).toEqual(fakeMessageWithFiles.bcc);
            expect(draft.from).toEqual(fakeMessageWithFiles.from);
            expectOwnCopiesOfFiles(draft.files, fakeMessageWithFiles.files);
          })
        );
      });
    });

    describe('createDraftForReply', () => {
      it('should include a quoted text block', () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.body.includes(`div class="gmail_quote`)).toBe(true);
          });
        });
      });

      it('should build the same reply body as always, in HTML and in plain text', () => {
        const message = new Message({
          ...fakeMessage1,
          body: '<p>A sentence long enough that quoting it has to wrap it onto a second line.</p>',
        });
        // replyAttributionLine formats the date in the local timezone.
        const line = message.replyAttributionLine();
        const htmlLine = line.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        expect(line).toMatch(
          /^On \w{3} \d{1,2} 1970, at \d{1,2}:\d{2} [ap]m, Customer <customer@example\.com> wrote:$/
        );
        waitsForPromise(async () => {
          const reply = () =>
            DraftFactory.createDraftForReply({ thread: fakeThread, message, type: 'reply' });
          const html = await reply();
          AppEnv.config.set('core.composing.html', false);
          const plain = await reply();
          expect(html.plaintext).toBe(false);
          expect(html.body).toBe(
            '\n        <br/>\n        <br/>\n' +
              `        <div class="gmail_quote_attribution">${htmlLine}</div>\n` +
              '        <blockquote class="gmail_quote"\n' +
              '          style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex;">\n' +
              '          <p>A sentence long enough that quoting it has to wrap it onto a second line.</p>\n' +
              '          <br/>\n        </blockquote>\n        '
          );
          expect(plain.plaintext).toBe(true);
          expect(plain.body).toBe(
            `\n\n${line}\n\n` +
              '> A sentence long enough that quoting it has to wrap it onto a second\n\u200B> line.'
          );
        });
      });

      it("should address the message to the previous message's sender", () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.to).toEqual(fakeMessage1.from);
          });
        });
      });

      it("should set the replyToHeaderMessageId to the previous message's ids", () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.replyToHeaderMessageId).toEqual(fakeMessage1.headerMessageId);
          });
        });
      });

      it('should set the accountId and from address based on the message', () => {
        waitsForPromise(() => {
          const secondAccount = AccountStore.accounts()[1];
          fakeMessage1.to = [
            new Contact({ email: secondAccount.emailAddress }),
            new Contact({ email: 'evan@mailspring.com' }),
          ];
          fakeMessage1.accountId = secondAccount.id;
          fakeThread.accountId = secondAccount.id;

          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.accountId).toEqual(secondAccount.id);
            expect(draft.from[0].email).toEqual(secondAccount.defaultMe().email);
          });
        });
      });

      describe('when the email is TO an alias', () => {
        it('should use the alias as the from address', () => {
          waitsForPromise(() => {
            fakeMessage1.to = [
              new Contact({ email: TEST_ACCOUNT_ALIAS_EMAIL }),
              new Contact({ email: 'evan@mailspring.com' }),
            ];

            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: fakeMessage1,
              type: 'reply',
            }).then((draft) => {
              expect(draft.accountId).toEqual(TEST_ACCOUNT_ID);
              expect(draft.from[0].email).toEqual(TEST_ACCOUNT_ALIAS_EMAIL);
            });
          });
        });
      });

      describe("when the email is CC'd to an alias", () => {
        it('should use the alias as the from address', () => {
          waitsForPromise(() => {
            fakeMessage1.to = [new Contact({ email: 'juan@mailspring.com' })];
            fakeMessage1.cc = [
              new Contact({ email: TEST_ACCOUNT_ALIAS_EMAIL }),
              new Contact({ email: 'evan@mailspring.com' }),
            ];

            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: fakeMessage1,
              type: 'reply',
            }).then((draft) => {
              expect(draft.accountId).toEqual(TEST_ACCOUNT_ID);
              expect(draft.from[0].email).toEqual(TEST_ACCOUNT_ALIAS_EMAIL);
            });
          });
        });
      });

      it('should make the subject the subject of the message, not the thread', () => {
        fakeMessage1.subject = 'OLD SUBJECT';
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.subject).toEqual('Re: OLD SUBJECT');
          });
        });
      });

      it('should change the subject from Fwd: back to Re: if necessary', () => {
        fakeMessage1.subject = 'Fwd: This is my DRAFT';
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
          }).then((draft) => {
            expect(draft.subject).toEqual('Re: This is my DRAFT');
          });
        });
      });
    });

    describe('quotedReplyBody', () => {
      it('quotes in the format asked for, whatever new drafts currently use', () => {
        AppEnv.config.set('core.composing.html', false);
        waitsForPromise(async () => {
          const html = await DraftFactory.quotedReplyBody(fakeMessage1, true);
          expect(html).toContain('<blockquote class="gmail_quote"');
          expect(html).toContain(fakeMessage1.body);

          const plain = await DraftFactory.quotedReplyBody(fakeMessage1, false);
          expect(plain).not.toContain('<blockquote');
          expect(plain).toContain(`> ${fakeMessage1.body}`);
        });
      });
    });

    describe('type: reply', () => {
      describe("when the message provided as context has one or more 'ReplyTo' recipients", () => {
        it("addresses the draft to all of the message's 'ReplyTo' recipients", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyTo,
              type: 'reply',
            }).then((draft) => {
              expect(draft.to).toEqual(msgWithReplyTo.replyTo);
              expect(draft.cc.length).toBe(0);
              expect(draft.bcc.length).toBe(0);
            });
          });
        });

        it("addresses the draft to all of the message's 'ReplyTo' recipients, even if the message is 'From' you", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyToFromMe,
              type: 'reply',
            }).then((draft) => {
              expect(draft.to).toEqual(msgWithReplyToFromMe.replyTo);
              expect(draft.cc.length).toBe(0);
              expect(draft.bcc.length).toBe(0);
            });
          });
        });
      });

      describe('when the message provided as context was sent by the current user', () => {
        it("addresses the draft to all of the last messages's 'To' recipients", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgFromMe,
              type: 'reply',
            }).then((draft) => {
              expect(draft.to).toEqual(msgFromMe.to);
              expect(draft.cc.length).toBe(0);
              expect(draft.bcc.length).toBe(0);
            });
          });
        });
      });
    });

    describe('type: reply-all', () => {
      it('should include people in the cc field', () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply-all',
          }).then((draft) => {
            const ccEmails = draft.cc.map((cc) => cc.email);
            expect(ccEmails.sort()).toEqual([
              'ben@mailspring.com',
              'evan@mailspring.com',
              'mg@mailspring.com',
            ]);
          });
        });
      });

      it("should not include people who were bcc'd on the previous message", () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply-all',
          }).then((draft) => {
            expect(draft.bcc).toEqual([]);
            expect(draft.cc.indexOf(fakeMessage1.bcc[0])).toEqual(-1);
          });
        });
      });

      it("should not include you when you were cc'd on the previous message", () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply-all',
          }).then((draft) => {
            const ccEmails = draft.cc.map((cc) => cc.email);
            expect(ccEmails.indexOf(account.me().email)).toEqual(-1);
          });
        });
      });

      describe("when the message provided as context has one or more 'ReplyTo' recipients", () => {
        it("addresses the draft to all of the message's 'ReplyTo' recipients", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyTo,
              type: 'reply-all',
            }).then((draft) => {
              expect(draft.to).toEqual(msgWithReplyTo.replyTo);
            });
          });
        });

        it("addresses the draft to all of the message's 'ReplyTo' recipients, even if the message is 'From' you", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyToFromMe,
              type: 'reply-all',
            }).then((draft) => {
              expect(draft.to).toEqual(msgWithReplyToFromMe.replyTo);
            });
          });
        });

        it("should not include the message's 'From' recipient in any field", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyTo,
              type: 'reply-all',
            }).then((draft) => {
              const all = [...draft.to, ...draft.cc, ...draft.bcc];
              const match = _.find(all, (c) => c.email === msgWithReplyTo.from[0].email);
              expect(match).toEqual(undefined);
            });
          });
        });
      });

      describe("when the message provided has one or more 'ReplyTo' recipients and duplicates in the To/Cc fields", () => {
        it('should unique the to/cc fields', () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgWithReplyToDuplicates,
              type: 'reply-all',
            }).then((draft) => {
              const ccEmails = draft.cc.map((cc) => cc.email);
              expect(ccEmails.sort()).toEqual(['1@1.com', '2@2.com', '4@4.com']);
              const toEmails = draft.to.map((to) => to.email);
              expect(toEmails.sort()).toEqual(['reply-to@5.com']);
            });
          });
        });
      });

      describe('when the message provided as context was sent by the current user', () => {
        it("addresses the draft to all of the last messages's recipients", () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForReply({
              thread: fakeThread,
              message: msgFromMe,
              type: 'reply-all',
            }).then((draft) => {
              expect(draft.to).toEqual(msgFromMe.to);
              expect(draft.cc).toEqual(msgFromMe.cc);
              expect(draft.bcc.length).toBe(0);
            });
          });
        });
      });
    });

    describe('onComposeForward', () => {
      beforeEach(() => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForForward({
            thread: fakeThread,
            message: fakeMessage1,
          }).then((draft) => {
            this.model = draft;
          });
        });
      });

      it('should include forwarded message text, in a div rather than a blockquote', () => {
        expect(this.model.body.indexOf('gmail_quote') > 0).toBe(true);
        expect(this.model.body.indexOf('blockquote') > 0).toBe(false);
        expect(this.model.body.indexOf(fakeMessage1.body) > 0).toBe(true);
        expect(this.model.body.indexOf('---------- Forwarded Message ---------') > 0).toBe(true);
        expect(this.model.body.indexOf('From: Customer &lt;customer@example.com&gt;') > 0).toBe(
          true
        );
        expect(this.model.body.indexOf('Subject: Fake Subject') > 0).toBe(true);
        expect(this.model.body.indexOf('To: ben@mailspring.com, evan@mailspring.com') > 0).toBe(
          true
        );
        expect(
          this.model.body.indexOf(
            'Cc: mg@mailspring.com, Mailspring Test &lt;tester@mailspring.com&gt;'
          ) > 0
        ).toBe(true);
      });

      it("should not mention BCC'd recipients in the forwarded message header", () => {
        expect(this.model.body.indexOf('recruiting@mailspring.com') > 0).toBe(false);
      });
      it('should not address the message to anyone', () => {
        expect(this.model.to).toEqual([]);
        expect(this.model.cc).toEqual([]);
        expect(this.model.bcc).toEqual([]);
      });

      it('should not set the replyToHeaderMessageId', () => {
        expect(this.model.replyToHeaderMessageId).toEqual(undefined);
      });

      it('should sanitize the HTML', () => {
        expect(InlineStyleTransformer.run).toHaveBeenCalled();
        expect(SanitizeTransformer.run).toHaveBeenCalled();
      });

      describe('with attachments', () => {
        useTemporaryFilesDirectory(() => fakeMessageWithFiles.files);

        it('should attach its own copies of the files', () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForForward({
              thread: fakeThread,
              message: fakeMessageWithFiles,
            }).then((draft) => {
              expect(draft.files.map((f) => f.filename)).toEqual(['test.jpg', 'test.pdj']);
              expectOwnCopiesOfFiles(draft.files, fakeMessageWithFiles.files);
            });
          });
        });

        it('keeps a missing attachment linked without downloading it while forwarding', () => {
          fs.unlinkSync(AttachmentStore.pathForFile(fakeMessageWithFiles.files[1]));
          const requested = spyOn(Actions, 'attachmentSyncRequested');

          waitsForPromise(async () => {
            const draft = await DraftFactory.createDraftForForward({
              thread: fakeThread,
              message: fakeMessageWithFiles,
            });
            expect(draft.files[0].id).not.toEqual('a');
            expect(draft.files[1]).toBe(fakeMessageWithFiles.files[1]);
            expect(requested).not.toHaveBeenCalled();
          });
        });
      });

      it('should make the subject the subject of the message, not the thread', () => {
        fakeMessage1.subject = 'OLD SUBJECT';
        waitsForPromise(() => {
          return DraftFactory.createDraftForForward({
            thread: fakeThread,
            message: fakeMessage1,
          }).then((draft) => {
            expect(draft.subject).toEqual('Fwd: OLD SUBJECT');
          });
        });
      });

      it('should change the subject from Re: back to Fwd: if necessary', () => {
        fakeMessage1.subject = 'Re: This is my DRAFT';
        waitsForPromise(() => {
          return DraftFactory.createDraftForForward({
            thread: fakeThread,
            message: fakeMessage1,
          }).then((draft) => {
            expect(draft.subject).toEqual('Fwd: This is my DRAFT');
          });
        });
      });
    });
  });

  describe('latestMessageForReply', () => {
    const received = new Message({ id: 'received', threadId: 'thread-1', draft: false });
    const unsentReply = new Message({ id: 'unsent-reply', threadId: 'thread-1', draft: true });
    const beingDeleted = new Message({ id: 'deleted-1', threadId: 'thread-1', draft: false });

    it('skips unsent drafts and hidden messages newer than the message to answer', async () => {
      spyOn(DatabaseStore, 'run').andReturn(Promise.resolve([unsentReply, beingDeleted, received]));
      expect(await DraftFactory.latestMessageForReply('thread-1')).toBe(received);
    });

    it('skips messages the caller does not allow', async () => {
      const newer = new Message({ id: 'newer', threadId: 'thread-1', draft: false });
      spyOn(DatabaseStore, 'run').andReturn(Promise.resolve([newer, received]));
      const message = await DraftFactory.latestMessageForReply('thread-1', (m) => m !== newer);
      expect(message).toBe(received);
    });
  });

  describe('createOrUpdateDraftForReply', () => {
    it('should throw an exception unless you provide `reply` or `reply-all`', () => {
      waitsForPromise(() =>
        DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'wrong' as any,
          behavior: 'prefer-existing',
        })
          .then(() => {
            expect(false).toEqual(true);
          })
          .catch(() => {
            expect(true).toEqual(true);
          })
      );
    });

    describe('when there is already a draft in reply to the same message the thread', () => {
      beforeEach(() => {
        this.existingDraft = new Message({
          id: 'asd',
          headerMessageId: 'existing-reply@mailspring',
          accountId: TEST_ACCOUNT_ID,
          replyToHeaderMessageId: fakeMessage1.headerMessageId,
          threadId: fakeMessage1.threadId,
          draft: true,
        });
        this.sessionStub = {
          changes: {
            add: jasmine.createSpy('add'),
          },
        };
        spyOn(DatabaseStore, 'run').andReturn(Promise.resolve([fakeMessage1, this.existingDraft]));
        spyOn(DraftStore, 'sessionForClientId').andReturn(Promise.resolve(this.sessionStub));
      });

      afterEach(() => {
        DraftStore._draftsSending = {};
        DraftStore._draftsAwaitingAddsToSend.clear();
      });

      it('does not reuse it while its Send waits for attachments or is sending', async () => {
        spyOn(DraftFactory, 'createDraftForReply').andCallFake(async () => new Message({}));
        const reply = () =>
          DraftFactory.createOrUpdateDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
            behavior: 'prefer-existing',
          });

        DraftStore._draftsAwaitingAddsToSend.add(this.existingDraft.headerMessageId);
        await reply();
        expect((DraftFactory.createDraftForReply as jasmine.Spy).callCount).toBe(1);

        DraftStore._draftsAwaitingAddsToSend.clear();
        DraftStore._draftsSending = { [this.existingDraft.headerMessageId]: true };
        await reply();
        expect((DraftFactory.createDraftForReply as jasmine.Spy).callCount).toBe(2);
      });

      describe('when reply-all is passed', () => {
        it('should add missing participants', async () => {
          this.existingDraft.to = fakeMessage1.participantsForReply().to;
          this.existingDraft.cc = fakeMessage1.participantsForReply().cc;
          const { to, cc } = await DraftFactory.createOrUpdateDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply-all',
            behavior: 'prefer-existing',
          });
          expectContactsEqual(to, fakeMessage1.participantsForReplyAll().to);
          expectContactsEqual(cc, fakeMessage1.participantsForReplyAll().cc);
        });

        it('should not blow away other participants who have been added to the draft', async () => {
          const randomA = new Contact({ email: 'other-guy-a@gmail.com' });
          const randomB = new Contact({ email: 'other-guy-b@gmail.com' });
          this.existingDraft.to = fakeMessage1.participantsForReply().to.concat([randomA]);
          this.existingDraft.cc = fakeMessage1.participantsForReply().cc.concat([randomB]);
          const { to, cc } = await DraftFactory.createOrUpdateDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply-all',
            behavior: 'prefer-existing',
          });
          expectContactsEqual(to, fakeMessage1.participantsForReplyAll().to.concat([randomA]));
          expectContactsEqual(cc, fakeMessage1.participantsForReplyAll().cc.concat([randomB]));
        });
      });

      describe('when reply is passed', () => {
        it('should remove participants present in the reply-all participant set and not in the reply set', async () => {
          this.existingDraft.to = fakeMessage1.participantsForReplyAll().to;
          this.existingDraft.cc = fakeMessage1.participantsForReplyAll().cc;
          const { to, cc } = await DraftFactory.createOrUpdateDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
            behavior: 'prefer-existing',
          });
          expectContactsEqual(to, fakeMessage1.participantsForReply().to);
          expectContactsEqual(cc, fakeMessage1.participantsForReply().cc);
        });

        it('should not blow away other participants who have been added to the draft', async () => {
          const randomA = new Contact({ email: 'other-guy-a@gmail.com' });
          const randomB = new Contact({ email: 'other-guy-b@gmail.com' });
          this.existingDraft.to = fakeMessage1.participantsForReplyAll().to.concat([randomA]);
          this.existingDraft.cc = fakeMessage1.participantsForReplyAll().cc.concat([randomB]);
          const { to, cc } = await DraftFactory.createOrUpdateDraftForReply({
            thread: fakeThread,
            message: fakeMessage1,
            type: 'reply',
            behavior: 'prefer-existing',
          });
          expectContactsEqual(to, fakeMessage1.participantsForReply().to.concat([randomA]));
          expectContactsEqual(cc, fakeMessage1.participantsForReply().cc.concat([randomB]));
        });
      });
    });

    describe('when a reply draft has a session but has not reached the database yet', () => {
      let savedSessions;
      let pendingDraft;

      beforeEach(() => {
        pendingDraft = new Message({
          accountId: TEST_ACCOUNT_ID,
          headerMessageId: 'pending-reply@mailspring',
          replyToHeaderMessageId: fakeMessage1.headerMessageId,
          threadId: fakeMessage1.threadId,
          to: fakeMessage1.participantsForReply().to,
          cc: [],
          draft: true,
        });
        savedSessions = DraftStore._draftSessions;
        DraftStore._draftSessions = {
          [pendingDraft.headerMessageId]: { draft: () => pendingDraft } as any,
        };
        DraftStore._draftsAwaitingFirstSave.add(pendingDraft.headerMessageId);
        spyOn(DatabaseStore, 'run').andCallFake(async () => [fakeMessage1]);
        spyOn(DraftFactory, 'createDraftForReply').andCallFake(async () => new Message({}));
      });

      afterEach(() => {
        DraftStore._draftSessions = savedSessions;
        DraftStore._draftsSending = {};
        DraftStore._draftsAwaitingAddsToSend.clear();
        DraftStore._draftsAwaitingFirstSave.clear();
      });

      it('reuses that draft instead of creating a second reply', async () => {
        const draft = await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(draft).toBe(pendingDraft);
        expect(DraftFactory.createDraftForReply).not.toHaveBeenCalled();
      });

      it('does not reuse a session draft once the sync engine has reported it', async () => {
        // Saved drafts are found through the query; a session left behind by a draft that was
        // since discarded or sent elsewhere must not bring it back.
        DraftStore._draftsAwaitingFirstSave.clear();
        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalled();
      });

      it('does not reuse a draft in another account', async () => {
        pendingDraft.accountId = 'another-account';
        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalled();
      });

      it('does not reuse a draft whose Send is waiting for attachments', async () => {
        DraftStore._draftsAwaitingAddsToSend.add(pendingDraft.headerMessageId);
        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalled();
      });

      it('does not reuse a draft that is being sent', async () => {
        DraftStore._draftsSending = { [pendingDraft.headerMessageId]: true };
        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalled();
      });
    });

    describe('when there is not an existing draft at the bottom of the thread', () => {
      beforeEach(() => {
        spyOn(DatabaseStore, 'run').andCallFake(async () => [fakeMessage1]);
        spyOn(DraftFactory, 'createDraftForReply');
      });

      it('should call through to createDraftForReply', async () => {
        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply-all',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalledWith({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply-all',
        });

        await DraftFactory.createOrUpdateDraftForReply({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
          behavior: 'prefer-existing',
        });
        expect(DraftFactory.createDraftForReply).toHaveBeenCalledWith({
          thread: fakeThread,
          message: fakeMessage1,
          type: 'reply',
        });
      });
    });
  });

  describe('_fromContactForReply', () => {
    it('should work correctly in a range of test cases', () => {
      // Note: These specs are based on the second account hard-coded in SpecHelper
      account = AccountStore.accounts()[1];
      const cases = [
        {
          to: [new Contact({ name: 'Ben', email: 'ben@mailspring.com' })], // user is not present, must have been BCC'd
          cc: [],
          expected: account.defaultMe(),
        },
        {
          to: [new Contact({ name: 'Second Support', email: 'second@gmail.com' })], // only name identifies alias
          cc: [],
          expected: new Contact({ name: 'Second Support', email: 'second@gmail.com' }),
        },
        {
          to: [new Contact({ name: 'Second Wrong!', email: 'second+alternate@gmail.com' })], // only email identifies alias, name wrong
          cc: [],
          expected: new Contact({ name: 'Second Alternate', email: 'second+alternate@gmail.com' }),
        },
        {
          to: [new Contact({ name: 'Second Alternate', email: 'second+alternate@gmail.com' })], // exact alias match
          cc: [],
          expected: new Contact({ name: 'Second Alternate', email: 'second+alternate@gmail.com' }),
        },
        {
          to: [new Contact({ email: 'second+third@gmail.com' })], // exact alias match, name not present
          cc: [],
          expected: new Contact({ name: 'Second', email: 'second+third@gmail.com' }),
        },
        {
          to: [new Contact({ email: 'ben@mailspring.com' })],
          cc: [new Contact({ email: 'second+third@gmail.com' })], // exact alias match, but in CC
          expected: new Contact({ name: 'Second', email: 'second+third@gmail.com' }),
        },
        {
          to: [new Contact({ email: 'Second+Alternate@Gmail.com' })], // alias match, different case
          cc: [],
          expected: new Contact({ name: 'Second Alternate', email: 'second+alternate@gmail.com' }),
        },
        {
          to: [new Contact({ email: 'second+news@gmail.com' })], // tagged account address, no such alias
          cc: [],
          expected: account.defaultMe(),
        },
      ];
      cases.forEach(({ to, cc, expected }) => {
        const contact = DraftFactory._fromContactForReply(
          new Message({
            accountId: account.id,
            to: to,
            cc: cc,
          })
        );
        expect(contact.name).toEqual(expected.name);
        expect(contact.email).toEqual(expected.email);
      });
    });

    describe('when the message was sent to a subaddress of an alias', () => {
      const fromForReply = (to: Contact[], cc: Contact[] = []) =>
        DraftFactory._fromContactForReply(new Message({ accountId: account.id, to, cc }));

      beforeEach(() => {
        account = new Account({
          id: 'subaddress-test-account-id',
          name: 'Second',
          emailAddress: 'second@gmail.com',
          aliases: ['Second Sales <sales@second.com>', 'Second <second+third@gmail.com>'],
        });
        spyOn(AccountStore, 'accountForId').andReturn(account);
      });

      it('replies from the alias, not the tagged address', () => {
        const contact = fromForReply([new Contact({ email: 'Sales+Leads@second.com' })]);
        expect(contact.name).toEqual('Second Sales');
        expect(contact.email).toEqual('sales@second.com');
      });

      it('prefers an alias the message was sent to exactly', () => {
        const contact = fromForReply(
          [new Contact({ email: 'sales+leads@second.com' })],
          [new Contact({ email: 'second+third@gmail.com' })]
        );
        expect(contact.email).toEqual('second+third@gmail.com');
      });
    });
  });

  describe('createDraftForMailto', () => {
    describe('parameters in the URL', () => {
      let expected = null;
      beforeEach(() => {
        expected = 'EmailSubjectLOLOL';
      });

      it('works for lowercase', () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForMailto(`mailto:asdf@asdf.com?subject=${expected}`).then(
            (draft) => {
              expect(draft.subject).toBe(expected);
            }
          );
        });
      });

      it('works for title case', () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForMailto(`mailto:asdf@asdf.com?Subject=${expected}`).then(
            (draft) => {
              expect(draft.subject).toBe(expected);
            }
          );
        });
      });

      it('works for uppercase', () => {
        waitsForPromise(() => {
          return DraftFactory.createDraftForMailto(`mailto:asdf@asdf.com?SUBJECT=${expected}`).then(
            (draft) => {
              expect(draft.subject).toBe(expected);
            }
          );
        });
      });

      it('accepts the scheme in any case', () => {
        waitsForPromise(async () => {
          const draft = await DraftFactory.createDraftForMailto('MAILTO:a@example.com?subject=Hi');
          expect(draft.to.map((c) => c.email)).toEqual(['a@example.com']);
          expect(draft.subject).toEqual('Hi');
        });
      });

      it("keeps the user's own account as the sender when the link has a from", () => {
        waitsForPromise(async () => {
          const plain = await DraftFactory.createDraftForMailto('mailto:a@example.com');
          const draft = await DraftFactory.createDraftForMailto(
            'mailto:a@example.com?subject=Hi&from=b@example.com&body=Hello'
          );
          expect(draft.from).toEqual(plain.from);
          expect(draft.subject).toEqual('Hi');
          expect(draft.body).toEqual('Hello');
        });
      });

      ['mailto', 'mail', ''].forEach((url) => {
        it(`rejects gracefully on super mangled mailto link: ${url}`, () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForMailto(url)
              .then(() => {
                expect('resolved').toBe(false);
              })
              .catch(() => {});
          });
        });
      });
    });

    describe('should correctly instantiate drafts for a wide range of mailto URLs', () => {
      const links = [
        'mailto:',
        'mailto://bengotow@gmail.com',
        'mailto:bengotow@gmail.com',
        'mailto:mg%40mailspring.com',
        'mailto:?subject=%1z2a', // fails uriDecode
        'mailto:?subject=%52z2a', // passes uriDecode
        'mailto:?subject=Martha Stewart',
        'mailto:?subject=Martha Stewart&cc=cc@mailspring.com',
        'mailto:?subject=Martha Stewart&cc=cc@mailspring.com;bengotow@gmail.com',
        'mailto:bengotow@gmail.com&subject=Martha Stewart&cc=cc@mailspring.com',
        'mailto:bengotow@gmail.com?subject=Martha%20Stewart&cc=cc@mailspring.com&bcc=bcc@mailspring.com',
        'mailto:bengotow@gmail.com?subject=Martha%20Stewart&cc=cc@mailspring.com&bcc=Ben <bcc@mailspring.com>',
        'mailto:bengotow@gmail.com?subject=Martha%20Stewart&cc=cc@mailspring.com&bcc=Ben <bcc@mailspring.com>;Shawn <shawn@mailspring.com>',
        'mailto:Ben Gotow <bengotow@gmail.com>,Shawn <shawn@mailspring.com>?subject=Yes this is really valid',
        'mailto:Ben%20Gotow%20<bengotow@gmail.com>,Shawn%20<shawn@mailspring.com>?subject=Yes%20this%20is%20really%20valid',
        'mailto:Reply <d+AORGpRdj0KXKUPBE1LoI0a30F10Ahj3wu3olS-aDk5_7K5Wu6WqqqG8t1HxxhlZ4KEEw3WmrSdtobgUq57SkwsYAH6tG57IrNqcQR0K6XaqLM2nGNZ22D2k@docs.google.com>?subject=Nilas%20Message%20to%20Customers',
        'mailto:email@address.com?&subject=test&body=type%20your%0Amessage%20here',
        'mailto:?body=type%20your%0D%0Amessage%0D%0Ahere',
        'mailto:?subject=Issues%20%C2%B7%20atom/electron%20%C2%B7%20GitHub&body=https://github.com/atom/electron/issues?utf8=&q=is%253Aissue+is%253Aopen+123%0A%0A',
        'mailto:?subject=Sale%3A%2050%25%20off&body=See%20https%3A%2F%2Fexample.com%2Fmy%2520file.pdf',
        'mailto:first%2Blast@example.com',
        'mailto:a@example.com%2Cb@example.com',
      ];
      const expected = [
        new Message({} as any),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
        }),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
        }),
        new Message({
          to: [new Contact({ name: 'mg@mailspring.com', email: 'mg@mailspring.com' })],
        }),
        new Message({ subject: '%1z2a' }),
        new Message({ subject: 'Rz2a' }),
        new Message({ subject: 'Martha Stewart' }),
        new Message({
          cc: [new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' })],
          subject: 'Martha Stewart',
        }),
        new Message({
          cc: [
            new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' }),
            new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' }),
          ],
          subject: 'Martha Stewart',
        }),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
          cc: [new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' })],
          subject: 'Martha Stewart',
        }),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
          cc: [new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' })],
          bcc: [new Contact({ name: 'bcc@mailspring.com', email: 'bcc@mailspring.com' })],
          subject: 'Martha Stewart',
        }),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
          cc: [new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' })],
          bcc: [new Contact({ name: 'Ben', email: 'bcc@mailspring.com' })],
          subject: 'Martha Stewart',
        }),
        new Message({
          to: [new Contact({ name: 'bengotow@gmail.com', email: 'bengotow@gmail.com' })],
          cc: [new Contact({ name: 'cc@mailspring.com', email: 'cc@mailspring.com' })],
          bcc: [
            new Contact({ name: 'Ben', email: 'bcc@mailspring.com' }),
            new Contact({ name: 'Shawn', email: 'shawn@mailspring.com' }),
          ],
          subject: 'Martha Stewart',
        }),
        new Message({
          to: [
            new Contact({ name: 'Ben Gotow', email: 'bengotow@gmail.com' }),
            new Contact({ name: 'Shawn', email: 'shawn@mailspring.com' }),
          ],
          subject: 'Yes this is really valid',
        }),
        new Message({
          to: [
            new Contact({ name: 'Ben Gotow', email: 'bengotow@gmail.com' }),
            new Contact({ name: 'Shawn', email: 'shawn@mailspring.com' }),
          ],
          subject: 'Yes this is really valid',
        }),
        new Message({
          to: [
            new Contact({
              name: 'Reply',
              email:
                'd+AORGpRdj0KXKUPBE1LoI0a30F10Ahj3wu3olS-aDk5_7K5Wu6WqqqG8t1HxxhlZ4KEEw3WmrSdtobgUq57SkwsYAH6tG57IrNqcQR0K6XaqLM2nGNZ22D2k@docs.google.com',
            }),
          ],
          subject: 'Nilas Message to Customers',
        }),
        new Message({
          to: [new Contact({ name: 'email@address.com', email: 'email@address.com' })],
          subject: 'test',
          body: 'type your<br/>message here',
        }),
        new Message({
          to: [],
          body: 'type your<br/><br/>message<br/><br/>here',
        }),
        new Message({
          to: [],
          subject: 'Issues · atom/electron · GitHub',
          body: 'https://github.com/atom/electron/issues?utf8=&q=is%3Aissue+is%3Aopen+123<br/><br/>',
        }),
        new Message({
          to: [],
          subject: 'Sale: 50% off',
          body: 'See https://example.com/my%20file.pdf',
        }),
        new Message({
          to: [new Contact({ name: 'first+last@example.com', email: 'first+last@example.com' })],
        }),
        new Message({
          to: [
            new Contact({ name: 'a@example.com', email: 'a@example.com' }),
            new Contact({ name: 'b@example.com', email: 'b@example.com' }),
          ],
        }),
      ];

      links.forEach((link, idx) => {
        it(`works for ${link}`, () => {
          waitsForPromise(() => {
            return DraftFactory.createDraftForMailto(link).then((draft) => {
              const expectedDraft = expected[idx];
              expect(draft.subject).toEqual(expectedDraft.subject);
              if (expectedDraft.body) {
                expect(draft.body).toEqual(expectedDraft.body);
              }
              ['to', 'cc', 'bcc'].forEach((attr) => {
                expectedDraft[attr].forEach((expectedContact, jdx) => {
                  const actual = draft[attr][jdx];
                  expect(actual instanceof Contact).toBe(true);
                  expect(actual.email).toEqual(expectedContact.email);
                  expect(actual.name).toEqual(expectedContact.name);
                });
              });
            });
          });
        });
      });
    });
  });

  // `_current` is typed as EmptyMailboxPerspective from its initializer; `_setPerspective` is
  // the untyped production path, so cast rather than widen to `any`.
  function setFocusedPerspective(perspective: MailboxPerspective) {
    const store = FocusedPerspectiveStore as unknown as { _current: MailboxPerspective };
    store._current = perspective;
  }

  describe('_accountForNewDraft', () => {
    let secondAccount = null;

    beforeEach(() => {
      secondAccount = AccountStore.accounts()[1];
    });

    afterEach(() => {
      // master-before-each never resets FocusedContentStore; keep thread focus from leaking.
      FocusedContentStore._focused = {};
      FocusedContentStore._keyboardCursor = {};
    });

    it('uses the perspective account when the perspective is single-account, ignoring any focused thread from another account', async () => {
      const otherAccountThread = new Thread({
        id: 'other-account-thread-id',
        accountId: secondAccount.id,
        subject: 'Other Account Thread',
      });
      setFocusedPerspective(new MailboxPerspective([account.id]));
      Actions.setFocus({ collection: 'thread', item: otherAccountThread });

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(account.id);
      expect(draft.from[0].email).toEqual(account.defaultMe().email);
    });

    it("falls back to the perspective's first account when the perspective is multi-account and no thread is focused", async () => {
      setFocusedPerspective(new MailboxPerspective([account.id, secondAccount.id]));

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(account.id);
      expect(draft.from[0].email).toEqual(account.defaultMe().email);
    });

    it('prefers the focused thread account over the perspective order when the perspective is multi-account', async () => {
      const secondAccountThread = new Thread({
        id: 'second-account-thread-id',
        accountId: secondAccount.id,
        subject: 'Second Account Thread',
      });
      setFocusedPerspective(new MailboxPerspective([account.id, secondAccount.id]));
      Actions.setFocus({ collection: 'thread', item: secondAccountThread });

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(secondAccount.id);
      expect(draft.from[0].email).toEqual(secondAccount.defaultMe().email);
    });

    it('prefers the focused thread account regardless of account ordering in the perspective (mirror case)', async () => {
      setFocusedPerspective(new MailboxPerspective([secondAccount.id, account.id]));
      Actions.setFocus({ collection: 'thread', item: fakeThread });

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(account.id);
      expect(draft.from[0].email).toEqual(account.defaultMe().email);
    });

    it("falls back to the perspective's first account, without throwing, when the focused thread's account is not in the perspective", async () => {
      const staleThread = new Thread({
        id: 'stale-cross-account-thread-id',
        accountId: 'account-id-not-in-perspective',
        subject: 'Stale Cross-Account Thread',
      });
      setFocusedPerspective(new MailboxPerspective([account.id, secondAccount.id]));
      Actions.setFocus({ collection: 'thread', item: staleThread });

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(account.id);
      expect(draft.from[0].email).toEqual(account.defaultMe().email);
    });

    it('always uses the pinned core.sending.defaultAccountIdForSend account, regardless of perspective or focused thread', async () => {
      AppEnv.config.set('core.sending.defaultAccountIdForSend', secondAccount.id);
      setFocusedPerspective(new MailboxPerspective([account.id]));

      const draft = await DraftFactory.createDraft();
      expect(draft.accountId).toEqual(secondAccount.id);
      expect(draft.from[0].email).toEqual(secondAccount.defaultMe().email);
    });
  });

  describe('createDraft with an explicit accountId', () => {
    // Regression for https://github.com/Foundry376/Mailspring/issues/3080: the MCP create_draft
    // tool passes only `accountId`. The draft must take both `accountId` and its From identity from
    // that account, otherwise SendDraftTask refuses to send it ("the from address has changed").
    it('uses the requested account as the From identity', () => {
      const otherAccount = AccountStore.accounts()[1];

      waitsForPromise(async () => {
        const draft = await DraftFactory.createDraft({
          accountId: otherAccount.id,
          subject: 'Hello',
          body: 'Body',
        });
        expect(draft.accountId).toEqual(otherAccount.id);
        expect(draft.from[0].email).toEqual(otherAccount.defaultMe().email);
        expect(draft.from[0].email).not.toEqual(account.emailAddress);
      });
    });

    it("applies the requested account's auto-CC/BCC, not the default account's", () => {
      // accountForId caches its result across specs, so set the field on the instance it returns.
      const otherAccount = AccountStore.accountForId(AccountStore.accounts()[1].id);
      const originals = [account.autoaddress, otherAccount.autoaddress];
      spyOn(DraftFactory, '_accountForNewDraft').andReturn(account);
      account.autoaddress = { type: 'bcc', value: 'default-archive@example.com' };
      otherAccount.autoaddress = { type: 'cc', value: 'other-team@example.com' };

      waitsForPromise(async () => {
        const draft = await DraftFactory.createDraft({ accountId: otherAccount.id });
        expect(draft.cc.map((c) => c.email)).toEqual(['other-team@example.com']);
        expect(draft.bcc).toEqual([]);
      });
      runs(() => {
        [account.autoaddress, otherAccount.autoaddress] = originals;
      });
    });
  });
});
