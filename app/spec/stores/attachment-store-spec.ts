import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Actions, AttachmentStore, DraftStore, File } from 'mailspring-exports';
import { installTestCacheAuthority } from '../attachment-cache/test-authority';

describe('AttachmentStore', function () {
  it('invalidates a mixed-case file preview when its cache directory is evicted', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-preview-'));
    const file = new File({ id: 'AbC123', filename: 'preview.pdf' });
    const filePath = path.join(dir, 'preview.pdf');
    spyOn(AttachmentStore, 'pathForFile').andReturn(filePath);
    try {
      fs.writeFileSync(`${filePath}.png`, 'preview');
      await AttachmentStore._writePreviewIfMissing(file);
      expect(AttachmentStore.previewPathForFile(file.id)).toBe(`${filePath}.png`);
      AttachmentStore._onCacheEvicted(['abc123']);
      expect(AttachmentStore.previewPathForFile(file.id)).toBeUndefined();
    } finally {
      AttachmentStore._onCacheEvicted(['abc123']);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('_onAddAttachment', () => {
    beforeEach(() => {
      this.files = [];
      this.session = {
        draft: () => ({ files: this.files }),
        changes: {
          add: ({ files }) => {
            this.files = files;
          },
        },
      };
      spyOn(DraftStore, 'sessionForClientId').andReturn(Promise.resolve(this.session));
      spyOn(AttachmentStore, '_getFileStats').andReturn(
        Promise.resolve({ isFile: () => true, size: 10 })
      );
      spyOn(require('fs').promises, 'mkdir').andReturn(Promise.resolve());
      spyOn(AppEnv, 'showErrorDialog');
    });

    it('adds files to the draft in dispatch order even when copies finish out of order', () => {
      // Each copy resolves only when the test releases it, so we can make the
      // first file's copy finish last.
      const copies: { [filePath: string]: () => void } = {};
      spyOn(AttachmentStore, '_copyToInternalPath').andCallFake(
        (originPath: string) =>
          new Promise<void>((resolve) => {
            copies[originPath] = resolve;
          })
      );

      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/a.png' });
      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/b.png' });
      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/c.png' });

      waitsFor(() => !!copies['/tmp/a.png']);
      runs(() => {
        // b and c have not started copying because a is still in flight.
        expect(copies['/tmp/b.png']).toBeUndefined();
        expect(copies['/tmp/c.png']).toBeUndefined();
        copies['/tmp/a.png']();
      });
      waitsFor(() => !!copies['/tmp/b.png']);
      runs(() => copies['/tmp/b.png']());
      waitsFor(() => !!copies['/tmp/c.png']);
      runs(() => copies['/tmp/c.png']());
      waitsFor(() => this.files.length === 3);
      runs(() => {
        expect(this.files.map((f: File) => f.filename)).toEqual(['a.png', 'b.png', 'c.png']);
        expect(AttachmentStore._pendingAddsByDraft['draft-1']).toBeUndefined();
      });
    });

    it('continues the chain after a file fails to attach', () => {
      spyOn(AttachmentStore, '_copyToInternalPath').andCallFake((originPath: string) =>
        originPath.includes('bad')
          ? Promise.reject(new Error('Could not read file'))
          : Promise.resolve()
      );

      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/bad.png' });
      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/good.png' });

      waitsFor(() => this.files.length === 1);
      runs(() => {
        expect(this.files[0].filename).toEqual('good.png');
        expect(AppEnv.showErrorDialog).toHaveBeenCalledWith('Could not read file');
      });
    });

    it('does not serialize adds across different drafts', () => {
      const copies: { [filePath: string]: () => void } = {};
      spyOn(AttachmentStore, '_copyToInternalPath').andCallFake(
        (originPath: string) =>
          new Promise<void>((resolve) => {
            copies[originPath] = resolve;
          })
      );

      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/a.png' });
      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-2', filePath: '/tmp/b.png' });

      waitsFor(() => !!copies['/tmp/a.png'] && !!copies['/tmp/b.png']);
      runs(() => {
        copies['/tmp/a.png']();
        copies['/tmp/b.png']();
      });
      waitsFor(() => this.files.length === 2);
    });

    describe('waitForPendingAdds', () => {
      const flushPromises = async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve();
      };

      beforeEach(() => {
        spyOn(AttachmentStore, '_copyToInternalPath').andReturn(Promise.resolve());
      });

      it('resolves at once when the draft has no adds in flight', async () => {
        expect(AttachmentStore.hasPendingAdds('draft-idle')).toBe(false);
        expect(await AttachmentStore.waitForPendingAdds('draft-idle', 20000)).toBe('attached');
      });

      it('waits for a file that is still being written', async () => {
        const { promise: tmpPath, resolve: finishWriting } = Promise.withResolvers<string>();
        AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: tmpPath });
        expect(AttachmentStore.hasPendingAdds('draft-1')).toBe(true);

        let result: string = null;
        AttachmentStore.waitForPendingAdds('draft-1', 20000).then((r) => (result = r));
        await flushPromises();
        expect(result).toBe(null);
        expect(this.files.length).toBe(0);

        finishWriting('/tmp/Pasted File.png');
        await AttachmentStore._pendingAddsByDraft['draft-1'];
        await flushPromises();
        expect(result).toBe('attached');
        expect(this.files.map((f: File) => f.filename)).toEqual(['Pasted File.png']);
      });

      it('reports a failed add in flight, after the user has seen why', async () => {
        const { promise: tmpPath, reject: failWriting } = Promise.withResolvers<string>();
        AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: tmpPath });
        AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/b.png' });

        const waiting = AttachmentStore.waitForPendingAdds('draft-1', 20000);
        failWriting(new Error('ENOSPC: no space left on device'));

        expect(await waiting).toBe('failed');
        expect(AppEnv.showErrorDialog).toHaveBeenCalledWith('ENOSPC: no space left on device');
        expect(this.files.map((f: File) => f.filename)).toEqual(['b.png']);
      });

      it('settles after the caller has placed the file, as the composer places an inline image', async () => {
        let result: string = null;
        const onCreated = jasmine
          .createSpy('onCreated')
          .andCallFake(() => expect(result).toBe(null));
        AttachmentStore._onAddAttachment({
          headerMessageId: 'draft-1',
          filePath: '/tmp/a.png',
          onCreated,
        });

        AttachmentStore.waitForPendingAdds('draft-1', 20000).then((r) => (result = r));
        await flushPromises();
        expect(onCreated).toHaveBeenCalled();
        expect(result).toBe('attached');
      });

      it('gives up on an add that is still running after the timeout', async () => {
        const { promise: tmpPath, resolve: finishWriting } = Promise.withResolvers<string>();
        AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: tmpPath });

        let result: string = null;
        AttachmentStore.waitForPendingAdds('draft-1', 20000).then((r) => (result = r));
        advanceClock(19999);
        await flushPromises();
        expect(result).toBe(null);
        advanceClock(1);
        await flushPromises();
        expect(result).toBe('timed-out');

        // The add itself carries on and lands on the draft.
        finishWriting('/tmp/Pasted File.png');
        await AttachmentStore._pendingAddsByDraft['draft-1'];
        expect(this.files.map((f: File) => f.filename)).toEqual(['Pasted File.png']);
      });

      it('ignores a failure that happened before the wait began', async () => {
        (AttachmentStore._getFileStats as jasmine.Spy).andReturn(
          Promise.resolve({ isFile: () => false, size: 10 })
        );
        await AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/a' });
        expect(AppEnv.showErrorDialog).toHaveBeenCalled();

        expect(await AttachmentStore.waitForPendingAdds('draft-1', 20000)).toBe('attached');
      });
    });

    describe('once Send has started for the draft', () => {
      afterEach(() => {
        DraftStore._draftsSending = {};
        DraftStore._draftsAwaitingAddsToSend.clear();
      });

      it('ignores new files, which the send would not wait for', async () => {
        spyOn(AttachmentStore, '_copyToInternalPath').andReturn(Promise.resolve());

        DraftStore._draftsAwaitingAddsToSend.add('draft-1');
        await AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/a.png' });
        DraftStore._draftsAwaitingAddsToSend.clear();
        DraftStore._draftsSending = { 'draft-1': true };
        await AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/b.png' });

        expect(AttachmentStore._copyToInternalPath).not.toHaveBeenCalled();
        expect(this.files.length).toBe(0);
      });
    });

    describe('the 25MB limit for a draft', () => {
      beforeEach(() => {
        spyOn(AttachmentStore, '_copyToInternalPath').andReturn(Promise.resolve());
        (AttachmentStore._getFileStats as jasmine.Spy).andReturn(
          Promise.resolve({ isFile: () => true, size: 10 * 1000000 })
        );
      });

      it('counts the file being added, refusing one that takes the draft over before copying it', async () => {
        this.files = [new File({ id: 'f-1', filename: 'a.pdf', size: 20 * 1000000 })];
        await AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/b.pdf' });

        expect(this.files.map((f: File) => f.filename)).toEqual(['a.pdf']);
        expect(AppEnv.showErrorDialog).toHaveBeenCalledWith(
          "Sorry, you can't attach more than 25MB of attachments"
        );
        expect(AttachmentStore._copyToInternalPath).not.toHaveBeenCalled();
      });

      it('allows a file that brings the draft to exactly 25MB', async () => {
        this.files = [new File({ id: 'f-1', filename: 'a.pdf', size: 15 * 1000000 })];
        await AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/b.pdf' });

        expect(this.files.map((f: File) => f.filename)).toEqual(['a.pdf', 'b.pdf']);
      });
    });

    it('records the name it writes the file under', () => {
      const targets: string[] = [];
      spyOn(AttachmentStore, '_copyToInternalPath').andCallFake((originPath, targetPath) => {
        targets.push(targetPath);
        return Promise.resolve();
      });

      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath: '/tmp/CON.txt' });

      waitsFor(() => this.files.length === 1);
      runs(() => {
        const [file] = this.files;
        expect(file.filename).toEqual('CON.txt');
        expect(file.localFilename).toEqual('_CON.txt');
        expect(path.basename(targets[0])).toEqual('_CON.txt');
        expect(file.toJSON().localFilename).toEqual('_CON.txt');
      });
    });
  });

  describe('_copyToInternalPath', () => {
    let tmpDir: string;
    let source: string;
    let target: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-copy-spec-'));
      source = path.join(tmpDir, 'source.png');
      target = path.join(tmpDir, 'target.png');
      fs.writeFileSync(source, 'image bytes');
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('copies the file', async () => {
      await AttachmentStore._copyToInternalPath(source, target);
      expect(fs.readFileSync(target, 'utf8')).toEqual('image bytes');
    });

    it('rejects when the file cannot be written', async () => {
      let error: Error = null;
      await AttachmentStore._copyToInternalPath(
        source,
        path.join(tmpDir, 'missing', 'target.png')
      ).catch((e) => (error = e));
      expect(error.message).toEqual('Could not write target.png to files directory.');
    });

    it('removes what it wrote when the copy fails partway', async () => {
      spyOn(fs.promises, 'copyFile').andCallFake(async (from: string, to: string) => {
        fs.writeFileSync(to, 'image');
        throw new Error('EIO');
      });
      let error: Error = null;
      await AttachmentStore._copyToInternalPath(source, target).catch((e) => (error = e));
      expect(error).not.toBe(null);
      expect(fs.existsSync(target)).toBe(false);
    });

    it('rejects when the file cannot be read', async () => {
      let error: Error = null;
      await AttachmentStore._copyToInternalPath(path.join(tmpDir, 'missing.png'), target).catch(
        (e) => (error = e)
      );
      expect(error.message).toContain('Could not read file at path');
    });
  });

  describe('_writeToExternalPath', () => {
    let tmpDir: string;
    let source: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-save-spec-'));
      source = path.join(tmpDir, 'source.txt');
      fs.writeFileSync(source, 'attachment bytes');
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('resolves once the whole file is written', async () => {
      const target = path.join(tmpDir, 'saved.txt');
      await AttachmentStore._writeToExternalPath(source, target);
      expect(fs.readFileSync(target, 'utf8')).toEqual('attachment bytes');
    });

    it('marks the saved file as downloaded from the internet on Windows', async () => {
      // Off Windows the stream path is an ordinary sibling file, so this also runs in CI.
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      try {
        spyOn(AppEnv.config, 'get').andReturn(true);
        const target = path.join(tmpDir, 'saved.txt');
        await AttachmentStore._writeToExternalPath(source, target);
        expect(fs.readFileSync(`${target}:Zone.Identifier`, 'utf8')).toContain('ZoneId=3');
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });

    it('rejects when the destination cannot be written', async () => {
      let error: Error = null;
      await AttachmentStore._writeToExternalPath(
        source,
        path.join(tmpDir, 'missing', 'saved.txt')
      ).catch((e) => (error = e));
      expect(error).not.toBe(null);
    });

    it('rejects when the source cannot be read', async () => {
      let error: Error = null;
      await AttachmentStore._writeToExternalPath(
        path.join(tmpDir, 'missing.txt'),
        path.join(tmpDir, 'saved.txt')
      ).catch((e) => (error = e));
      expect(error).not.toBe(null);
    });
  });

  describe('adding a file from disk', () => {
    let tmpDir: string;
    let originalFilesDirectory: string;
    let files: File[];

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-add-file-spec-'));
      originalFilesDirectory = AttachmentStore._filesDirectory;
      AttachmentStore._filesDirectory = path.join(tmpDir, 'files');
      files = [];
      spyOn(DraftStore, 'sessionForClientId').andReturn(
        Promise.resolve({
          draft: () => ({ files }),
          changes: { add: (changes) => (files = changes.files) },
        })
      );
      spyOn(AppEnv, 'showErrorDialog');
    });

    afterEach(() => {
      AttachmentStore._filesDirectory = originalFilesDirectory;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const add = (filePath: string) =>
      AttachmentStore._onAddAttachment({ headerMessageId: 'draft-1', filePath });

    it('copies a regular file into the files directory', async () => {
      const source = path.join(tmpDir, 'notes.txt');
      fs.writeFileSync(source, 'notes');
      await add(source);
      expect(files.map((f) => f.size)).toEqual([5]);
      expect(fs.readFileSync(AttachmentStore.pathForFile(files[0]), 'utf8')).toEqual('notes');
    });

    it('refuses a directory', async () => {
      await add(tmpDir);
      expect(files).toEqual([]);
      expect((AppEnv.showErrorDialog as jasmine.Spy).calls[0].args[0]).toContain("isn't a file");
    });

    if (process.platform !== 'win32') {
      it('refuses a named pipe without opening it', async () => {
        const fifo = path.join(tmpDir, 'pipe');
        execFileSync('mkfifo', [fifo]);
        await add(fifo);
        expect(files).toEqual([]);
        expect((AppEnv.showErrorDialog as jasmine.Spy).calls[0].args[0]).toContain("isn't a file");
      });
    }
  });

  describe('createFileForDraftFromBytes', () => {
    let tmpDir: string;
    let originalFilesDirectory: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-bytes-spec-'));
      originalFilesDirectory = AttachmentStore._filesDirectory;
      AttachmentStore._filesDirectory = path.join(tmpDir, 'files');
    });

    afterEach(() => {
      AttachmentStore._filesDirectory = originalFilesDirectory;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('writes the bytes as a new draft file', async () => {
      const file = await AttachmentStore.createFileForDraftFromBytes('CON.txt', Buffer.from('hi'));
      expect(file.filename).toEqual('CON.txt');
      expect(file.size).toBe(2);
      expect(file.messageId).toBe(null);
      expect(fs.readFileSync(AttachmentStore.pathForFile(file), 'utf8')).toEqual('hi');
    });
  });

  describe('copyFilesForDraft', () => {
    let originalFilesDirectory: string = null;
    let tmpDir: string = null;
    let inline: File = null;
    let pdf: File = null;
    let authority: { dispose: () => void } = null;

    const writeFile = (filePath: string, contents: string) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, contents);
    };

    beforeEach(() => {
      originalFilesDirectory = AttachmentStore._filesDirectory;
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-attachment-store-spec-'));
      AttachmentStore._filesDirectory = tmpDir;
      authority = installTestCacheAuthority(tmpDir);
      spyOn(AttachmentStore, '_ensurePreviewOfFile');

      inline = new File({
        id: 'inline-file-id',
        accountId: 'account-1',
        messageId: 'message-1',
        filename: 'photo.png',
        size: 5,
        contentType: 'image/png',
        contentId: 'photo@mailspring',
      });
      pdf = new File({
        id: 'pdf-file-id',
        accountId: 'account-1',
        messageId: 'message-1',
        filename: 'report.pdf',
        size: 6,
        contentType: 'application/pdf',
      });
      writeFile(AttachmentStore.pathForFile(inline), 'photo');
      writeFile(AttachmentStore.pathForFile(pdf), 'report');
    });

    afterEach(() => {
      authority.dispose();
      AttachmentStore._filesDirectory = originalFilesDirectory;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('copies each file to a new id, keeping its attributes and bytes', () => {
      waitsForPromise(async () => {
        const [inlineCopy, pdfCopy] = await AttachmentStore.copyFilesForDraft([inline, pdf]);

        expect(inlineCopy instanceof File).toBe(true);
        expect(inlineCopy.id).not.toEqual(inline.id);
        expect(inlineCopy.messageId).toBe(null);
        expect(inlineCopy.accountId).toEqual('account-1');
        expect(inlineCopy.filename).toEqual('photo.png');
        expect(inlineCopy.size).toEqual(5);
        expect(inlineCopy.contentType).toEqual('image/png');
        expect(inlineCopy.contentId).toEqual('photo@mailspring');
        expect(fs.readFileSync(AttachmentStore.pathForFile(inlineCopy), 'utf8')).toEqual('photo');

        expect(pdfCopy.id).not.toEqual(pdf.id);
        expect(pdfCopy.id).not.toEqual(inlineCopy.id);
        expect(pdfCopy.contentId).toBeUndefined();
        expect(fs.readFileSync(AttachmentStore.pathForFile(pdfCopy), 'utf8')).toEqual('report');

        expect(inline.id).toEqual('inline-file-id');
        expect(inline.messageId).toEqual('message-1');
      });
    });

    it('leaves the original in place when the copy is deleted from the draft', () => {
      waitsForPromise(async () => {
        const [copy] = await AttachmentStore.copyFilesForDraft([pdf]);
        await AttachmentStore._deleteFile(copy);
        expect(fs.existsSync(AttachmentStore.pathForFile(copy))).toBe(false);
        expect(fs.readFileSync(AttachmentStore.pathForFile(pdf), 'utf8')).toEqual('report');
      });
    });

    it('copies a file the sync engine saved under a different name', () => {
      const savedPath = AttachmentStore.pathForFile(pdf);
      fs.renameSync(savedPath, path.join(path.dirname(savedPath), 'report (engine).pdf'));

      waitsForPromise(async () => {
        const [copy] = await AttachmentStore.copyFilesForDraft([pdf]);
        expect(copy.id).not.toEqual(pdf.id);
        expect(fs.readFileSync(AttachmentStore.pathForFile(copy), 'utf8')).toEqual('report');
      });
    });

    it('records the name it writes the copy under', () => {
      const spaced = new File({
        id: 'spaced-file-id',
        accountId: 'account-1',
        messageId: 'message-1',
        filename: 'notes.txt ',
        size: 5,
      });
      writeFile(AttachmentStore.pathForFile(spaced), 'notes');

      waitsForPromise(async () => {
        const [copy] = await AttachmentStore.copyFilesForDraft([spaced]);
        expect(copy.filename).toEqual('notes.txt ');
        expect(copy.localFilename).toEqual('notes.txt');
        expect(path.basename(AttachmentStore.pathForFile(copy))).toEqual('notes.txt');
        expect(fs.readFileSync(AttachmentStore.pathForFile(copy), 'utf8')).toEqual('notes');
      });
    });

    it('returns the original file, and reports why, when its bytes cannot be downloaded', () => {
      fs.rmSync(path.dirname(AttachmentStore.pathForFile(pdf)), { recursive: true });
      const requested = spyOn(Actions, 'attachmentSyncRequested').andCallFake(
        ({ requestId, fileId }) =>
          Actions.attachmentSyncResult({
            id: requestId,
            fileId,
            status: 'failed',
            errorKind: 'server-missing',
            retryable: false,
            message: 'The mail server no longer has this attachment.',
          })
      );
      const presented = spyOn(AttachmentStore, '_presentError');

      // Actions are delivered on the spec runner's fake clock, so the copy only finishes while it advances.
      let copies = null;
      runs(() => {
        AttachmentStore.copyFilesForDraft([inline, pdf]).then((result) => (copies = result));
      });
      waitsFor(
        () => {
          advanceClock(1);
          return copies !== null;
        },
        'the draft copies',
        5000
      );
      runs(() => {
        const [inlineCopy, pdfResult] = copies;
        expect(inlineCopy.id).not.toEqual(inline.id);
        expect(pdfResult).toBe(pdf);
        expect(requested.calls.length).toBe(1);
        expect(presented.mostRecentCall.args[0].file).toBe(pdf);
      });
    });

    it('returns the original file when the copy fails', () => {
      spyOn(fs.promises, 'copyFile').andCallFake(() => Promise.reject(new Error('EACCES')));
      spyOn(AppEnv, 'showErrorDialog');

      waitsForPromise(async () => {
        const result = await AttachmentStore.copyFilesForDraft([inline, pdf]);
        expect(result[0]).toBe(inline);
        expect(result[1]).toBe(pdf);
        expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
      });
    });

    describe('deleteFilesOwnedByDraft', () => {
      it("deletes the draft's own copies and leaves files that belong to a message", () => {
        waitsForPromise(async () => {
          const [copy] = await AttachmentStore.copyFilesForDraft([pdf]);
          const copyDir = path.dirname(AttachmentStore.pathForFile(copy));
          fs.writeFileSync(`${AttachmentStore.pathForFile(copy)}.png`, 'preview');

          AttachmentStore.deleteFilesOwnedByDraft([copy, inline]);

          expect(fs.existsSync(copyDir)).toBe(false);
          expect(fs.readFileSync(AttachmentStore.pathForFile(inline), 'utf8')).toEqual('photo');
          expect(fs.readFileSync(AttachmentStore.pathForFile(pdf), 'utf8')).toEqual('report');
        });
      });

      it('ignores a file that is already gone', () => {
        const missing = new File({ id: 'local-0000-0000', filename: 'gone.txt' });
        expect(() => AttachmentStore.deleteFilesOwnedByDraft([missing])).not.toThrow();
      });

      it('runs when a draft is discarded and when it is sent', () => {
        spyOn(Actions, 'queueTask');
        spyOn(AttachmentStore, 'deleteFilesOwnedByDraft');

        Actions.destroyDraft({ id: 'draft-1', headerMessageId: 'h-1', files: [pdf] });
        expect(AttachmentStore.deleteFilesOwnedByDraft).toHaveBeenCalledWith([pdf]);

        Actions.draftDeliverySucceeded({ headerMessageId: 'h-2', files: [inline] });
        expect(AttachmentStore.deleteFilesOwnedByDraft).toHaveBeenCalledWith([inline]);
      });
    });

    describe('_onRemoveAttachment', () => {
      it('removes a deferred forwarded attachment from the draft without deleting the original file', () => {
        spyOn(AppEnv, 'showErrorDialog');
        const originalPath = AttachmentStore.pathForFile(pdf);
        let draftFiles: File[] = [pdf];
        spyOn(AttachmentStore, '_applySessionChanges').andCallFake((_id, transform) => {
          draftFiles = transform(draftFiles);
          return Promise.resolve();
        });

        waitsForPromise(async () => {
          await AttachmentStore._onRemoveAttachment('draft-1', pdf);
          expect(draftFiles).toEqual([]);
          expect(fs.existsSync(originalPath)).toBe(true);
          expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
        });
      });

      it('deletes a draft-owned temporary attachment file when removed', () => {
        spyOn(AppEnv, 'showErrorDialog');
        waitsForPromise(async () => {
          const [copy] = await AttachmentStore.copyFilesForDraft([pdf]);
          const copyPath = AttachmentStore.pathForFile(copy);
          expect(fs.existsSync(copyPath)).toBe(true);
          let draftFiles: File[] = [copy];
          spyOn(AttachmentStore, '_applySessionChanges').andCallFake((_id, transform) => {
            draftFiles = transform(draftFiles);
            return Promise.resolve();
          });

          await AttachmentStore._onRemoveAttachment('draft-1', copy);
          expect(draftFiles).toEqual([]);
          expect(fs.existsSync(copyPath)).toBe(false);
          expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
        });
      });
    });
  });
});
