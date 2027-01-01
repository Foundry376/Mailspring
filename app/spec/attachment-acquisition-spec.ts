import fs from 'fs';
import os from 'os';
import path from 'path';
import { Actions, File } from 'mailspring-exports';
import { AttachmentCacheAuthority } from '../src/flux/attachment-cache/cache-authority';
import AttachmentStore, {
  AttachmentAcquisitionError,
  AttachmentStore as AttachmentStoreClass,
} from '../src/flux/stores/attachment-store';

const CONTENTS = 'hello world';

// Specs check the returned path, so the lease taken around it is released straight away.
const acquireFile = (file: File) => AttachmentStore.withFile(file, (filePath) => filePath);
const resolveLocalFile = (file: File) =>
  AttachmentStore.withLocalFile(file, (filePath) => filePath);

function makeFile(fields: Partial<ConstructorParameters<typeof File>[0]> = {}) {
  return new File({
    id: 'file-acquire',
    accountId: TEST_ACCOUNT_ID,
    messageId: 'msg-acquire',
    filename: 'report.txt',
    contentType: 'text/plain',
    size: CONTENTS.length,
    contentId: null,
    ...fields,
  } as any);
}

// Writes bytes where the sync engine writes a downloaded attachment.
function placeFile(file: File, contents: string) {
  const filePath = AttachmentStore.pathForFile(file);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
  return filePath;
}

// Specs run on a fake clock, and actions are delivered on it, so the engine's answers only arrive
// while the clock advances. `track` follows a promise; `waitForOutcome` advances the clock until it
// settles.
interface Outcome<T> {
  settled: boolean;
  value?: T;
  error?: any;
}

function track<T>(promise: Promise<T>): Outcome<T> {
  const outcome: Outcome<T> = { settled: false };
  promise.then(
    (value) => Object.assign(outcome, { settled: true, value }),
    (error) => Object.assign(outcome, { settled: true, error })
  );
  return outcome;
}

function waitForOutcome(outcome: Outcome<unknown>, description = 'the acquisition to finish') {
  waitsFor(
    () => {
      advanceClock(1);
      return outcome.settled;
    },
    description,
    5000
  );
}

describe('AttachmentStore acquisition', function () {
  beforeEach(function () {
    this.filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-acquisition-'));
    this.originalFilesDir = AttachmentStore._filesDirectory;
    this.originalDelays = AttachmentStoreClass.retryDelaysMs;
    AttachmentStore._filesDirectory = this.filesDir;
    AttachmentStoreClass.retryDelaysMs = [0, 0];
    // Reader leases are granted by the cache authority, which the main window normally hosts.
    this.authority = new AttachmentCacheAuthority({
      root: this.filesDir,
      retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
    });

    this.requests = [];
    // By default the engine has not answered yet; a test answers when it chooses.
    this.engineReply = (request) => this.requests.push(request);
    spyOn(Actions, 'attachmentSyncRequested').andCallFake((request) => this.engineReply(request));
    this.answer = (requestId: string, result: object) =>
      Actions.attachmentSyncResult({ id: requestId, ...result });
    this.waitForRequests = (count: number) =>
      waitsFor(
        () => {
          advanceClock(1);
          return this.requests.length >= count;
        },
        `${count} sync request(s)`,
        5000
      );
  });

  afterEach(function () {
    this.authority.dispose();
    AttachmentStore._filesDirectory = this.originalFilesDir;
    AttachmentStoreClass.retryDelaysMs = this.originalDelays;
    fs.rmSync(this.filesDir, { recursive: true, force: true });
  });

  it('returns a complete file already on disk without asking the sync engine', function () {
    const file = makeFile();
    const filePath = placeFile(file, CONTENTS);
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.value).toBe(filePath);
      expect(this.requests.length).toBe(0);
    });
  });

  it('shares one download between concurrent callers', function () {
    const file = makeFile();
    const first = acquireFile(file);
    const second = acquireFile(file);
    const outcome = track(first);

    this.waitForRequests(1);
    runs(() => {
      expect(this.requests.length).toBe(1);
      expect(this.requests[0].fileId).toBe(file.id);
      expect(this.requests[0].accountId).toBe(TEST_ACCOUNT_ID);
      const filePath = placeFile(file, CONTENTS);
      this.answer(this.requests[0].requestId, { status: 'complete', path: filePath });
    });
    waitForOutcome(outcome);
    runs(() => expect(outcome.value).toBe(AttachmentStore.pathForFile(file)));
  });

  it('reports progress while the download runs and clears it when the file is ready', function () {
    const file = makeFile();
    const outcome = track(acquireFile(file));

    this.waitForRequests(1);
    runs(() => {
      const { requestId } = this.requests[0];
      this.answer(requestId, { status: 'progress', bytesReceived: 4, totalBytes: CONTENTS.length });
      advanceClock(1);
      expect(AttachmentStore.acquisitionProgressForFile(file)).toEqual({
        bytesReceived: 4,
        totalBytes: CONTENTS.length,
      });
      const filePath = placeFile(file, CONTENTS);
      this.answer(requestId, { status: 'complete', path: filePath });
    });
    waitForOutcome(outcome);
    runs(() => expect(AttachmentStore.acquisitionProgressForFile(file)).toBeNull());
  });

  it('retries a dropped connection and succeeds', function () {
    const file = makeFile();
    this.engineReply = (request) => {
      this.requests.push(request);
      if (this.requests.length === 1) {
        this.answer(request.requestId, {
          status: 'failed',
          errorKind: 'connection',
          retryable: true,
          message: 'offline',
        });
      } else {
        const filePath = placeFile(file, CONTENTS);
        this.answer(request.requestId, { status: 'complete', path: filePath });
      }
    };
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.error).toBeUndefined();
      expect(outcome.value).toBe(AttachmentStore.pathForFile(file));
      expect(this.requests.length).toBe(2);
    });
  });

  it('gives up after the retry limit, then starts a fresh download on the next request', function () {
    const file = makeFile();
    this.engineReply = (request) => {
      this.requests.push(request);
      this.answer(request.requestId, {
        status: 'failed',
        errorKind: 'connection',
        retryable: true,
        message: 'offline',
      });
    };
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.error.errorKind).toBe('connection');
      expect(outcome.error.retryable).toBe(true);
      expect(this.requests.length).toBe(3);
      expect(AttachmentStore.acquisitionProgressForFile(file)).toBeNull();

      this.requests.length = 0;
      this.engineReply = (request) => {
        this.requests.push(request);
        this.answer(request.requestId, { status: 'complete', path: placeFile(file, CONTENTS) });
      };
      const again = track(acquireFile(file));
      waitForOutcome(again);
      runs(() => {
        expect(again.value).toBe(AttachmentStore.pathForFile(file));
        expect(this.requests.length).toBe(1);
      });
    });
  });

  it('does not retry an attachment the server no longer has', function () {
    const file = makeFile();
    this.engineReply = (request) => {
      this.requests.push(request);
      this.answer(request.requestId, {
        status: 'failed',
        errorKind: 'server-missing',
        retryable: false,
        message: 'The mail server no longer has this attachment.',
      });
    };
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.error.errorKind).toBe('server-missing');
      expect(outcome.error.message).toBe('The mail server no longer has this attachment.');
      expect(this.requests.length).toBe(1);
    });
  });

  it('downloads again over a truncated local copy instead of returning it', function () {
    const file = makeFile();
    placeFile(file, 'hel');
    this.engineReply = (request) => {
      this.requests.push(request);
      this.answer(request.requestId, { status: 'complete', path: placeFile(file, CONTENTS) });
    };
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(fs.readFileSync(outcome.value, 'utf8')).toBe(CONTENTS);
      expect(this.requests.length).toBe(1);
    });
  });

  it("trusts the engine's complete result when this File still holds an estimated size", function () {
    // A body fetched without its attachment payload records an estimated size; the engine corrects
    // its own record before it reports complete, so the client takes the path as it is.
    const file = makeFile({ size: 99 });
    this.engineReply = (request) => {
      this.requests.push(request);
      this.answer(request.requestId, { status: 'complete', path: placeFile(file, 'short') });
    };
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.value).toBe(AttachmentStore.pathForFile(file));
      expect(this.requests.length).toBe(1);
    });
  });

  it('gives every request a distinct id, so windows sharing one bridge cannot collide', function () {
    const first = makeFile({ id: 'file-one' });
    const second = makeFile({ id: 'file-two' });
    acquireFile(first).catch(() => {});
    acquireFile(second).catch(() => {});
    this.waitForRequests(2);
    runs(() => {
      const [a, b] = this.requests.map((r) => r.requestId);
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(b).not.toBe(a);
    });
  });

  it('reports download state for the attachment list while the download runs', function () {
    const file = makeFile();
    const outcome = track(acquireFile(file));
    this.waitForRequests(1);
    runs(() => {
      expect(AttachmentStore.getDownloadDataForFile(file.id)).toEqual({
        state: 'downloading',
        percent: 0,
      });
      this.answer(this.requests[0].requestId, {
        status: 'progress',
        bytesReceived: CONTENTS.length,
        totalBytes: CONTENTS.length * 2,
      });
      advanceClock(1);
      expect(AttachmentStore.getDownloadDataForFile(file.id)).toEqual({
        state: 'downloading',
        percent: 50,
      });
      this.answer(this.requests[0].requestId, {
        status: 'complete',
        path: placeFile(file, CONTENTS),
      });
    });
    waitForOutcome(outcome);
    runs(() => expect(AttachmentStore.getDownloadDataForFile(file.id)).toBeNull());
  });

  it('resolves a lone attachment saved under another name, ignoring partials and thumbnails', function () {
    const file = makeFile();
    const filePath = AttachmentStore.pathForFile(file);
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'renamed.pdf'), CONTENTS);
    fs.writeFileSync(path.join(dir, `.partial-1-${path.basename(filePath)}`), 'half');
    fs.writeFileSync(`${filePath}.png`, 'thumbnail');
    const outcome = track(resolveLocalFile(file));
    waitForOutcome(outcome);
    runs(() => expect(outcome.value).toBe(path.join(dir, 'renamed.pdf')));
  });

  it('resolves to the expected path, without throwing, when the attachment directory is missing', function () {
    const file = makeFile();
    const outcome = track(resolveLocalFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.error).toBeUndefined();
      expect(outcome.value).toBe(AttachmentStore.pathForFile(file));
    });
  });

  it('fails without contacting the engine when the message is not on the server', function () {
    const file = makeFile({ messageId: null });
    const outcome = track(acquireFile(file));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.error.errorKind).toBe('server-missing');
      expect(this.requests.length).toBe(0);
    });
  });

  it('copies a file for a draft after downloading it, with no partial file left behind', function () {
    const original = makeFile();
    this.engineReply = (request) => {
      this.requests.push(request);
      this.answer(request.requestId, { status: 'complete', path: placeFile(original, CONTENTS) });
    };
    const outcome = track(AttachmentStore.copyFilesForDraft([original]));
    waitForOutcome(outcome);
    runs(() => {
      const [copy] = outcome.value;
      expect(copy.id).not.toBe(original.id);
      expect(copy.messageId).toBeNull();
      const copyPath = AttachmentStore.pathForFile(copy);
      expect(fs.readFileSync(copyPath, 'utf8')).toBe(CONTENTS);
      const leftovers = fs
        .readdirSync(path.dirname(copyPath))
        .filter((name) => name.startsWith('.partial-'));
      expect(leftovers).toEqual([]);
    });
  });

  it('keeps the original file and reports the failure when a draft copy cannot be downloaded', function () {
    const original = makeFile({ messageId: null });
    const presented = spyOn(AttachmentStore, '_presentError');
    const outcome = track(AttachmentStore.copyFilesForDraft([original]));
    waitForOutcome(outcome);
    runs(() => {
      expect(outcome.value).toEqual([original]);
      expect(outcome.value[0]).toBe(original);
      expect(presented).toHaveBeenCalled();
      expect(presented.mostRecentCall.args[0].file).toBe(original);
    });
  });
});

describe('attachment save stream completion', function () {
  beforeEach(function () {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-save-'));
    this.source = path.join(this.root, 'source.csv');
    fs.writeFileSync(this.source, Buffer.alloc(256 * 1024, 'x'));
  });
  afterEach(function () {
    fs.rmSync(this.root, { recursive: true, force: true });
  });
  it('resolves after the complete destination is written', async function () {
    const destination = path.join(this.root, 'saved.csv');
    await AttachmentStore._writeToExternalPath(this.source, destination);
    expect(fs.readFileSync(destination).equals(fs.readFileSync(this.source))).toBe(true);
  });
  it('rejects a destination write error', async function () {
    let failed = false;
    try {
      await AttachmentStore._writeToExternalPath(
        this.source,
        path.join(this.root, 'absent', 'saved.csv')
      );
    } catch (error) {
      failed = error.code === 'ENOENT';
    }
    expect(failed).toBe(true);
  });
});
