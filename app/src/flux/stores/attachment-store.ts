import os from 'os';
import _fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { pipeline } from 'stream/promises';
import { shell } from 'electron';
import MailspringStore from 'mailspring-store';
import DraftStore from './draft-store';
import * as Actions from '../actions';
import { File } from '../models/file';
import { Message } from '../models/message';
import * as Utils from '../models/utils';
import { localized } from '../../intl';
import { markFileAsFromInternet } from '../../mark-of-the-web';
import {
  generatePreview,
  canPossiblyPreviewExtension,
  displayQuickPreviewWindow,
} from '../../quickpreview';
import {
  holdFileLeases,
  FileLease,
  leaseKeyForFileId,
  markUsed,
} from '../attachment-cache/lease-client';
import { AttachmentCacheAuthority } from '../attachment-cache/cache-authority';
import { retentionSettingsFromConfig } from '../attachment-cache/config';

Promise.promisifyAll(_fs);
const fs = _fs as any;

const fileAccessibleAtPath = async (filePath: string) => {
  try {
    await fs.accessAsync(filePath, fs.F_OK);
    return true;
  } catch (ex) {
    return false;
  }
};

// Progress of a download in flight for a file, shown on the attachment's progress bar.
export type AttachmentDownloadData = { state: 'downloading'; percent: number } | null;

export type AttachmentErrorKind =
  | 'connection'
  | 'server-missing'
  | 'not-found'
  | 'incomplete'
  | 'local-filesystem'
  | 'server-error';

// Why an attachment could not be produced. Retryable failures are transient (the network dropped,
// the sync process restarted); the rest would fail the same way again.
export class AttachmentAcquisitionError extends Error {
  errorKind: AttachmentErrorKind;
  retryable: boolean;

  constructor(errorKind: AttachmentErrorKind, retryable: boolean, message: string) {
    super(message);
    Object.setPrototypeOf(this, AttachmentAcquisitionError.prototype);
    this.name = 'AttachmentAcquisitionError';
    this.errorKind = errorKind;
    this.retryable = retryable;
  }
}

export interface AttachmentAcquisitionProgress {
  bytesReceived: number;
  totalBytes: number;
}

// The sync engine's answer to an attachmentSyncRequested action, keyed by requestId.
export interface AttachmentSyncResult {
  id: string;
  fileId?: string;
  status: 'progress' | 'complete' | 'failed';
  path?: string;
  bytesReceived?: number;
  totalBytes?: number;
  errorKind?: AttachmentErrorKind;
  retryable?: boolean;
  message?: string;
}

interface AttachmentAcquisition {
  promise: Promise<string>;
  progress: AttachmentAcquisitionProgress;
  downloading: boolean;
}

interface PendingSyncRequest {
  acquisition: AttachmentAcquisition;
  resolve: (filePath: string) => void;
  reject: (error: Error) => void;
  stallTimer: ReturnType<typeof setTimeout> | null;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Size on disk, or -1 when nothing is there.
const sizeOnDisk = async (filePath: string): Promise<number> => {
  try {
    const stats = await fs.statAsync(filePath);
    return stats.size;
  } catch (err) {
    return -1;
  }
};

// The attachment's only file in its directory, for when the engine saved it under another name.
// Partial downloads, .DS_Store and the thumbnail of the expected name are not the attachment.
// A missing directory holds no attachment.
const loneAttachmentIn = async (filePath: string | null): Promise<string | null> => {
  if (!filePath) {
    return null;
  }
  const dir = path.dirname(filePath);
  const expectedName = path.basename(filePath);
  let names: string[];
  try {
    names = await _fs.promises.readdir(dir);
  } catch (err) {
    return null;
  }
  const candidates = names.filter(
    (name) =>
      name !== '.DS_Store' && !name.startsWith('.partial-') && name !== `${expectedName}.png`
  );
  return candidates.length === 1 ? path.join(dir, candidates[0]) : null;
};

// A file the engine or a draft copy is still writing. Dot-prefixed so the lone-file fallback in
// loneAttachmentIn never mistakes it for the attachment.
const partialPathFor = (filePath: string) =>
  path.join(path.dirname(filePath), `.partial-${Utils.generateTempId()}`);

// The most a draft's attachments may add up to, whoever attaches them.
export const MAX_DRAFT_ATTACHMENT_BYTES = 25 * 1000000;

export function totalAttachmentBytes(files: File[]) {
  return files.reduce((total, f) => total + f.size, 0);
}

export class AttachmentStore extends MailspringStore {
  // Waits before the second and third attempt at a download that failed in a retryable way.
  static retryDelaysMs = [2000, 5000];
  // A download the sync engine reports no progress on for this long is treated as a lost connection.
  static stallTimeoutMs = 5 * 60 * 1000;

  _filePreviewPaths = {};
  _filesDirectory: string = path.join(AppEnv.getConfigDirPath(), 'files');
  _lastDownloadDirectory: string;
  _pendingAddsByDraft: { [headerMessageId: string]: Promise<void> } = {};
  _failedAddCountByDraft: { [headerMessageId: string]: number } = {};

  _acquisitions = new Map<string, AttachmentAcquisition>();
  _syncRequests = new Map<string, PendingSyncRequest>();
  // Leases held for copies handed to other apps; they last for the session.
  _externalPins = new Map<string, FileLease>();
  _cacheAuthority: AttachmentCacheAuthority | null = null;

  constructor() {
    super();

    // viewing messages
    this.listenTo(Actions.fetchFile, this._fetch);
    this.listenTo(Actions.fetchAndOpenFile, this._fetchAndOpen);
    this.listenTo(Actions.fetchAndSaveFile, this._fetchAndSave);
    this.listenTo(Actions.fetchAndSaveAllFiles, this._fetchAndSaveAll);
    this.listenTo(Actions.quickPreviewFile, this._quickPreviewFile);
    this.listenTo(Actions.attachmentSyncResult, this._onAttachmentSyncResult);
    this.listenTo(Actions.attachmentCacheEvicted, ({ fileIds }: { fileIds: string[] }) =>
      this._onCacheEvicted(fileIds)
    );

    // sending
    this.listenTo(Actions.addAttachment, this._onAddAttachment);
    this.listenTo(Actions.selectAttachment, this._onSelectAttachment);
    this.listenTo(Actions.removeAttachment, this._onRemoveAttachment);
    this.listenTo(Actions.destroyDraft, (draft: Message) =>
      this.deleteFilesOwnedByDraft(draft.files || [])
    );
    this.listenTo(Actions.draftDeliverySucceeded, ({ files }: { files: File[] }) =>
      this.deleteFilesOwnedByDraft(files || [])
    );

    fs.mkdirSync(this._filesDirectory, { recursive: true });

    // The main window owns the sync bridge, so it also hosts the one cache authority. Specs build
    // their own authority over a temporary directory.
    if (AppEnv.isMainWindow() && !AppEnv.inSpecMode()) {
      this._cacheAuthority = new AttachmentCacheAuthority({
        root: this._filesDirectory,
        retentionSettings: retentionSettingsFromConfig,
        externalPinsPath: path.join(
          path.dirname(this._filesDirectory),
          'attachment-external-pins.json'
        ),
      });
      this._cacheAuthority.scheduleRetention();
      AppEnv.config.onDidChange('core.attachments.retentionEnabled', ({ newValue }) => {
        if (newValue === true) this._cacheAuthority?.scheduleRetention();
      });
    }
  }

  _onCacheEvicted(fileIds: string[]) {
    let changed = false;
    for (const fileId of fileIds) {
      if (this._filePreviewPaths[fileId]) {
        delete this._filePreviewPaths[fileId];
        changed = true;
      }
    }
    if (changed) {
      this.trigger();
    }
  }

  // Returns a path on disk for saving the file. Note that we must account
  // for files that don't have a name and avoid returning <downloads/dir/"">
  // which causes operations to happen on the directory (badness!)
  //
  pathForFile(file: File) {
    if (!file) {
      return null;
    }
    const id = file.id.toLowerCase();
    const filePath = path.join(
      this._filesDirectory,
      id.substr(0, 2),
      id.substr(2, 2),
      id,
      file.localFilename || file.safeDisplayName()
    );
    if (!filePath.startsWith(this._filesDirectory + path.sep)) {
      return null;
    }
    return filePath;
  }

  getDownloadDataForFile(fileId: string): AttachmentDownloadData {
    for (const [key, acquisition] of this._acquisitions) {
      if (key.endsWith(`/${fileId}`)) {
        const { bytesReceived, totalBytes } = acquisition.progress;
        return {
          state: 'downloading',
          percent: totalBytes > 0 ? (100 * bytesReceived) / totalBytes : 0,
        };
      }
    }
    return null;
  }

  // Returns a hash of download objects keyed by fileId
  getDownloadDataForFiles(fileIds: string[] = []) {
    const downloadData: { [fileId: string]: AttachmentDownloadData } = {};
    fileIds.forEach((fileId) => {
      downloadData[fileId] = this.getDownloadDataForFile(fileId);
    });
    return downloadData;
  }

  previewPathsForFiles(fileIds: string[] = []) {
    const previewPaths: { [fileId: string]: string } = {};
    fileIds.forEach((fileId) => {
      previewPaths[fileId] = this.previewPathForFile(fileId);
    });
    return previewPaths;
  }

  previewPathForFile(fileId: string): string {
    return this._filePreviewPaths[leaseKeyForFileId(fileId)];
  }

  // Public: Runs fn with a path holding the attachment's complete bytes, downloading the copy from
  // the mail server when it is not on disk. The copy is held against eviction until fn settles.
  // Callers asking for the same file share one download; a failed download is forgotten so the
  // next call starts a new one.
  async withFile<T>(file: File, fn: (filePath: string) => Promise<T> | T): Promise<T> {
    const lease = await holdFileLeases([file.id]);
    try {
      const filePath = await this._acquireShared(file);
      markUsed(filePath);
      return await fn(filePath);
    } finally {
      lease.release();
    }
  }

  // Public: Like withFile for passive readers. Never downloads, so fn receives a path that may
  // not exist; the copy is held against eviction until fn settles.
  async withLocalFile<T>(file: File, fn: (filePath: string) => Promise<T> | T): Promise<T> {
    const lease = await holdFileLeases([file.id]);
    try {
      const filePath = await this._prepareAndResolveFilePath(file);
      markUsed(filePath);
      return await fn(filePath);
    } finally {
      lease.release();
    }
  }

  // Pins the copy across restarts for readers whose end cannot be observed:
  // an app opened with shell.openPath, a quick preview window, a path handed to an MCP client.
  async pinForSession(file: File) {
    const key = leaseKeyForFileId(file.id);
    if (!this._externalPins.has(key)) {
      this._externalPins.set(key, await holdFileLeases([file.id], 'external'));
    }
  }

  _acquireShared(file: File): Promise<string> {
    const key = this._acquisitionKey(file);
    const running = this._acquisitions.get(key);
    if (running) {
      return running.promise;
    }

    const acquisition: AttachmentAcquisition = {
      promise: null,
      progress: { bytesReceived: 0, totalBytes: file.size || 0 },
      downloading: false,
    };
    acquisition.promise = this._runAcquisition(file, acquisition).finally(() => {
      if (this._acquisitions.get(key) === acquisition) {
        this._acquisitions.delete(key);
      }
      if (acquisition.downloading) {
        this.trigger();
      }
    });
    this._acquisitions.set(key, acquisition);
    return acquisition.promise;
  }

  // Public: Download progress for a file being acquired, or null when none is running.
  acquisitionProgressForFile(file: File): AttachmentAcquisitionProgress | null {
    const acquisition = this._acquisitions.get(this._acquisitionKey(file));
    return acquisition && acquisition.downloading ? { ...acquisition.progress } : null;
  }

  _acquisitionKey(file: File) {
    return `${file.accountId}/${file.id}`;
  }

  async _runAcquisition(file: File, acquisition: AttachmentAcquisition): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this._acquireOnce(file, acquisition);
      } catch (error) {
        const retryable = error instanceof AttachmentAcquisitionError && error.retryable;
        if (!retryable || attempt > AttachmentStore.retryDelaysMs.length) {
          throw error;
        }
        await delay(AttachmentStore.retryDelaysMs[attempt - 1]);
        acquisition.progress = { ...acquisition.progress, bytesReceived: 0 };
      }
    }
  }

  async _acquireOnce(file: File, acquisition: AttachmentAcquisition): Promise<string> {
    if (!this.pathForFile(file)) {
      throw new AttachmentAcquisitionError(
        'local-filesystem',
        false,
        localized('Mailspring cannot save %@ under its file name.', file.displayName())
      );
    }
    const localPath = await this._findLocalPath(file);
    if (localPath && (await this._isComplete(localPath, file))) {
      return localPath;
    }
    if (!file.messageId) {
      throw new AttachmentAcquisitionError(
        'server-missing',
        false,
        localized('%@ is not on the mail server.', file.displayName())
      );
    }

    // The engine checked the bytes against its own size for this file, which is authoritative: this
    // client's File may still carry the estimated size it had before the download.
    const filePath = await this._downloadThroughSyncEngine(file, acquisition);
    if ((await sizeOnDisk(filePath)) < 0) {
      throw new AttachmentAcquisitionError(
        'incomplete',
        true,
        localized('The download of %@ was incomplete.', file.displayName())
      );
    }
    return filePath;
  }

  // Where the file is on disk, or null. Like _prepareAndResolveFilePath, a lone file in its
  // directory counts when the sync engine saved it under a different name. Unlike that method,
  // nothing is previewed or created.
  async _findLocalPath(file: File): Promise<string | null> {
    const filePath = this.pathForFile(file);
    if (!filePath) {
      return null;
    }
    if (await fileAccessibleAtPath(filePath)) {
      return filePath;
    }
    return loneAttachmentIn(filePath);
  }

  // Only a file of the expected size counts as complete. A file cut short by an interrupted write
  // is downloaded again rather than handed to the caller.
  async _isComplete(filePath: string, file: File): Promise<boolean> {
    const size = await sizeOnDisk(filePath);
    if (size < 0) {
      return false;
    }
    return typeof file.size === 'number' ? size === file.size : true;
  }

  _downloadThroughSyncEngine(file: File, acquisition: AttachmentAcquisition): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      // Random rather than derived from this window's state: every window sends requests through the
      // one sync bridge, so an id must be unique across all of them.
      const requestId = randomUUID();
      if (!acquisition.downloading) {
        acquisition.downloading = true;
        this.trigger();
      }
      this._syncRequests.set(requestId, { acquisition, resolve, reject, stallTimer: null });
      this._armStallTimer(requestId);
      Actions.attachmentSyncRequested({
        requestId,
        accountId: file.accountId,
        fileId: file.id,
      });
    });
  }

  _armStallTimer(requestId: string) {
    const request = this._syncRequests.get(requestId);
    clearTimeout(request.stallTimer);
    request.stallTimer = setTimeout(() => {
      this._settleSyncRequest(
        requestId,
        null,
        new AttachmentAcquisitionError(
          'connection',
          true,
          localized(
            'Mailspring stopped hearing from the sync process while downloading this attachment.'
          )
        )
      );
    }, AttachmentStore.stallTimeoutMs);
  }

  _settleSyncRequest(requestId: string, filePath: string | null, error: Error | null) {
    const request = this._syncRequests.get(requestId);
    if (!request) {
      return;
    }
    this._syncRequests.delete(requestId);
    clearTimeout(request.stallTimer);
    if (error) {
      request.reject(error);
    } else {
      request.resolve(filePath);
    }
  }

  _onAttachmentSyncResult = (result: AttachmentSyncResult) => {
    const request = this._syncRequests.get(result.id);
    if (!request) {
      return;
    }
    if (result.status === 'progress') {
      request.acquisition.progress = {
        bytesReceived: result.bytesReceived || 0,
        totalBytes: result.totalBytes || request.acquisition.progress.totalBytes,
      };
      this._armStallTimer(result.id);
      this.trigger();
      return;
    }
    if (result.status === 'complete') {
      this._settleSyncRequest(result.id, result.path, null);
      return;
    }
    this._settleSyncRequest(
      result.id,
      null,
      new AttachmentAcquisitionError(
        result.errorKind || 'server-error',
        result.retryable === true,
        result.message || localized('Mailspring could not download this attachment.')
      )
    );
  };

  async _prepareAndResolveFilePath(file: File) {
    const filePath = this.pathForFile(file);
    if (await fileAccessibleAtPath(filePath)) {
      Promise.resolve(this._ensurePreviewOfFile(file)).catch(() => {});
      return filePath;
    }
    return (await loneAttachmentIn(filePath)) || filePath;
  }

  async _ensurePreviewOfFile(file: File) {
    if (!AppEnv.config.get('core.attachments.displayFilePreview')) {
      return;
    }
    if (!canPossiblyPreviewExtension(file)) {
      return;
    }

    // Writes next to the copy, so the copy is held while the preview is made.
    const lease = await holdFileLeases([file.id]);
    try {
      await this._writePreviewIfMissing(file);
    } finally {
      lease.release();
    }
  }

  async _writePreviewIfMissing(file: File) {
    const filePath = this.pathForFile(file);
    const previewPath = `${filePath}.png`;

    if (await fileAccessibleAtPath(previewPath)) {
      // If the preview file already exists, set our state and bail
      this._filePreviewPaths[leaseKeyForFileId(file.id)] = previewPath;
      this.trigger();
      return;
    }

    // If the preview file doesn't exist yet, generate it
    if (await generatePreview({ file, filePath, previewPath })) {
      this._filePreviewPaths[leaseKeyForFileId(file.id)] = previewPath;
      this.trigger();
    }
  }

  // Section: Retrieval of Files

  _quickPreviewFile = (file: File) => {
    return this.withFile(file, async (filePath) => {
      await this.pinForSession(file);
      await displayQuickPreviewWindow(filePath);
    }).catch((error) => this._presentError({ file, error }));
  };

  _fetch = (file: File) => {
    return (
      this._prepareAndResolveFilePath(file)
        .catch(this._catchFSErrors)
        // Passively ignore
        .catch(() => {})
    );
  };

  // shell.openPath resolving means the app was launched, not that it closed the file, so an
  // opened copy stays pinned for the session.
  _fetchAndOpen = (file: File) => {
    return this.withFile(file, async (filePath) => {
      await markFileAsFromInternet(filePath);
      const failure = await shell.openPath(filePath);
      if (failure) {
        throw new AttachmentAcquisitionError('local-filesystem', false, failure);
      }
      await this.pinForSession(file);
    })
      .catch(this._catchFSErrors)
      .catch((error) => {
        this._presentError({ file, error });
      });
  };

  // pipeline() rejects on a write error too (a full disk, a read-only folder) and resolves
  // only once the file is fully written, not when the source has been read.
  _writeToExternalPath = async (filePath, savePath) => {
    await pipeline(fs.createReadStream(filePath), fs.createWriteStream(savePath));
    await markFileAsFromInternet(savePath);
  };

  _fetchAndSave = (file: File) => {
    const defaultPath = this._defaultSavePath(file);
    const defaultExtension = path.extname(defaultPath);

    AppEnv.showSaveDialog({ defaultPath }, (savePath) => {
      if (!savePath) {
        return;
      }

      const saveExtension = path.extname(savePath);
      const newDownloadDirectory = path.dirname(savePath);
      const didLoseExtension = defaultExtension !== '' && saveExtension === '';
      let actualSavePath = savePath;
      if (didLoseExtension) {
        actualSavePath += defaultExtension;
      }

      this.withFile(file, (filePath) => this._writeToExternalPath(filePath, actualSavePath))
        .then(() => {
          if (AppEnv.savedState.lastDownloadDirectory !== newDownloadDirectory) {
            AppEnv.savedState.lastDownloadDirectory = newDownloadDirectory;

            if (
              this._lastDownloadDirectory !== newDownloadDirectory &&
              AppEnv.config.get('core.attachments.openFolderAfterDownload')
            ) {
              this._lastDownloadDirectory = newDownloadDirectory;
              require('@electron/remote').shell.showItemInFolder(actualSavePath);
            }
          }
        })
        .catch(this._catchFSErrors)
        .catch((error) => {
          this._presentError({ file, error });
        });
    });
  };

  _fetchAndSaveAll = (files: File[]) => {
    const defaultPath = this._defaultSaveDir();

    return new Promise((resolve) => {
      AppEnv.showOpenDialog(
        {
          defaultPath,
          title: localized('Save Into...'),
          buttonLabel: localized('Download All'),
          properties: ['openDirectory', 'createDirectory'],
        },
        (selected) => {
          if (!selected) {
            return;
          }
          const dirPath = selected[0];
          if (!dirPath) {
            return;
          }
          this._lastDownloadDirectory = dirPath;
          AppEnv.savedState.lastDownloadDirectory = dirPath;

          const seenPaths = new Set();
          const lastSavePaths = [];
          const savePromises = files.map((file) => {
            let externalPath = path.join(dirPath, file.safeDisplayName());
            while (seenPaths.has(externalPath) || fs.existsSync(externalPath)) {
              externalPath = this._incrementPathToAvoidCollision(externalPath);
            }
            seenPaths.add(externalPath);

            return this.withFile(file, (filePath) =>
              this._writeToExternalPath(filePath, externalPath)
            ).then(() => lastSavePaths.push(externalPath));
          });

          Promise.all(savePromises)
            .then(() => {
              if (
                lastSavePaths.length > 0 &&
                AppEnv.config.get('core.attachments.openFolderAfterDownload')
              ) {
                require('@electron/remote').shell.showItemInFolder(lastSavePaths[0]);
              }
              return resolve(lastSavePaths);
            })
            .catch(this._catchFSErrors)
            .catch((error) => {
              this._presentError({ error });
            });
        }
      );
    });
  };

  _incrementPathToAvoidCollision(attemptedPath: string) {
    const ext = path.extname(attemptedPath);
    const dir = path.dirname(attemptedPath);
    let name = path.basename(attemptedPath, ext);
    // Use " (N)" format for collision counters to avoid conflicts with filenames
    // that end with hyphen-number patterns (like dates: "report-2023.pdf")
    const match = / \((\d+)\)$/.exec(name);
    let counter = 0;
    if (match) {
      counter = Number(match[1]);
      name = name.substr(0, match.index);
    }
    return path.join(dir, `${name} (${counter + 1})${ext}`);
  }

  _defaultSaveDir() {
    let home = '';
    if (process.platform === 'win32') {
      home = process.env.USERPROFILE;
    } else {
      home = process.env.HOME;
    }

    let downloadDir = path.join(home, 'Downloads');
    if (!fs.existsSync(downloadDir)) {
      downloadDir = os.tmpdir();
    }

    if (AppEnv.savedState.lastDownloadDirectory) {
      if (fs.existsSync(AppEnv.savedState.lastDownloadDirectory)) {
        downloadDir = AppEnv.savedState.lastDownloadDirectory;
      }
    }

    return downloadDir;
  }

  _defaultSavePath(file: File) {
    const downloadDir = this._defaultSaveDir();
    return path.join(downloadDir, file.safeDisplayName());
  }

  _presentError({ file, error }: { file?: File; error?: Error } = {}) {
    const name = file ? file.displayName() : localized('one or more files');
    const errorString =
      error instanceof AttachmentAcquisitionError ? error.message : error ? error.toString() : '';

    require('@electron/remote').dialog.showMessageBoxSync({
      type: 'warning',
      message: localized('Download Failed'),
      detail: localized(
        `Unable to download %@. Check your network connection and try again. %@`,
        name,
        errorString
      ),
      buttons: ['OK'],
    });
  }

  _catchFSErrors(error) {
    let message = null;
    if (['EPERM', 'EROFS', 'EPIPE', 'EBUSY', 'EMFILE', 'EACCES', 'UNKNOWN'].includes(error.code)) {
      message = localized(
        'Mailspring could not save an attachment. Check that permissions are set correctly and try restarting Mailspring if the issue persists.'
      );
    }
    if (['ENOSPC'].includes(error.code)) {
      message = localized(
        'Mailspring could not save an attachment because you have run out of disk space.'
      );
    }

    if (message) {
      require('@electron/remote').dialog.showMessageBoxSync({
        type: 'warning',
        message: localized('Download Failed'),
        detail: `${message}\n\n${error.message}`,
        buttons: [localized('OK')],
      });
      return Promise.resolve();
    }
    return Promise.reject(error);
  }

  // Section: Adding Files

  _assertIdPresent(headerMessageId: string) {
    if (!headerMessageId) {
      throw new Error('You need to pass the headerID of the message (draft) this Action refers to');
    }
  }

  _getFileStats(filepath: string) {
    return fs
      .statAsync(filepath)
      .catch(() =>
        Promise.reject(
          new Error(`${filepath} could not be found, or has invalid file permissions.`)
        )
      );
  }

  async _copyToInternalPath(originPath: string, targetPath: string) {
    try {
      // Copy-on-write clone on APFS, btrfs and ReFS; a plain copy elsewhere.
      await _fs.promises.copyFile(originPath, targetPath, _fs.constants.COPYFILE_FICLONE);
    } catch (err) {
      const readable = await _fs.promises.access(originPath, _fs.constants.R_OK).then(
        () => true,
        () => false
      );
      // A copy that fails partway can leave a fragment behind.
      await _fs.promises.rm(targetPath, { force: true }).catch(() => {});
      throw new Error(
        readable
          ? `Could not write ${path.basename(targetPath)} to files directory.`
          : `Could not read file at path: ${originPath}`
      );
    }
  }

  // Synchronous so a closing composer window finishes it: a draft holds only a few files.
  _deleteFileSync(file: File) {
    // Delete the file, it's preview if present and it's containing folder. We don't
    // delete other arbitrary files in case for some reason other files are saved here.
    const filePath = this.pathForFile(file);
    fs.unlinkSync(filePath);
    if (fs.existsSync(`${filePath}.png`)) {
      fs.unlinkSync(`${filePath}.png`);
    }
    fs.rmdirSync(path.dirname(filePath));
  }

  async _deleteFile(file: File) {
    try {
      this._deleteFileSync(file);
    } catch (err) {
      throw new Error(`Error deleting file file ${file.filename}:\n\n${err.message}`);
    }
  }

  // Public: Deletes the files a draft created for itself, once the draft is discarded or sent.
  // Only those have temporary ids: a file with a synced id belongs to a message, which a draft
  // made before copyFilesForDraft may still share.
  deleteFilesOwnedByDraft(files: File[]) {
    for (const file of files) {
      if (!Utils.isTempId(file.id)) {
        continue;
      }
      try {
        this._deleteFileSync(file);
      } catch (err) {
        // Already gone, or never written because the attach failed.
      }
    }
  }

  async _applySessionChanges(headerMessageId: string, changeFunction: (files: File[]) => File[]) {
    const session = await DraftStore.sessionForClientId(headerMessageId);
    const files = changeFunction(session.draft().files);
    session.changes.add({ files });
  }

  // Handlers

  _onSelectAttachment = ({ headerMessageId }) => {
    this._assertIdPresent(headerMessageId);

    // When the dialog closes, it triggers `Actions.addAttachment`
    return AppEnv.showOpenDialog({ properties: ['openFile', 'multiSelections'] }, (paths) => {
      if (paths == null) {
        return;
      }
      let pathsToOpen = paths;
      if (typeof pathsToOpen === 'string') {
        pathsToOpen = [pathsToOpen];
      }

      pathsToOpen.forEach((filePath) => Actions.addAttachment({ headerMessageId, filePath }));
    });
  };

  // Adds are serialized per draft so files land on the draft in dispatch
  // order rather than the order their copies happen to finish. `filePath` may
  // be a promise for a file that is still being written, such as a pasted image.
  _onAddAttachment = ({
    headerMessageId,
    filePath,
    inline = false,
    onCreated = (file: File) => {},
  }: {
    headerMessageId: string;
    filePath: string | Promise<string>;
    inline?: boolean;
    onCreated?: (file: File) => void;
  }) => {
    this._assertIdPresent(headerMessageId);

    // A Send waits only for the adds queued before it, so a later one would land mid-send. The
    // composer refuses files from Send onward; this covers any other caller.
    if (
      DraftStore.isAwaitingAddsToSend(headerMessageId) ||
      DraftStore.isSendingDraft(headerMessageId)
    ) {
      return Promise.resolve();
    }

    // The path is awaited only when this add's turn comes; until then, keep a rejection
    // from being reported as unhandled.
    Promise.resolve(filePath).catch(() => {});

    // Chain links swallow rejections so a single failed add can't poison the
    // rest of the chain for this draft.
    const previous = this._pendingAddsByDraft[headerMessageId] || Promise.resolve();
    const current = previous
      .then(() => this._addAttachmentNow({ headerMessageId, filePath, inline, onCreated }))
      .catch((err) => {
        AppEnv.reportError(err);
        return false;
      })
      .then((attached) => {
        if (!attached) {
          this._failedAddCountByDraft[headerMessageId] =
            (this._failedAddCountByDraft[headerMessageId] || 0) + 1;
        }
      });
    this._pendingAddsByDraft[headerMessageId] = current;
    current.then(() => {
      if (this._pendingAddsByDraft[headerMessageId] === current) {
        delete this._pendingAddsByDraft[headerMessageId];
      }
    });
    return current;
  };

  // Public: Whether files are still being added to the draft.
  hasPendingAdds(headerMessageId: string) {
    return !!this._pendingAddsByDraft[headerMessageId];
  }

  // Public: Resolves once every add queued for the draft has settled, attached or not.
  whenAddsSettle(headerMessageId: string): Promise<void> {
    return Promise.resolve(this._pendingAddsByDraft[headerMessageId]);
  }

  // Public: Resolves once every add queued for the draft has settled, or after `timeoutMs` if one
  // is still running (say, a copy from an unresponsive network volume): 'failed' if any of them
  // failed while waiting (the user has been shown why).
  async waitForPendingAdds(
    headerMessageId: string,
    timeoutMs: number
  ): Promise<'attached' | 'failed' | 'timed-out'> {
    const failedBefore = this._failedAddCountByDraft[headerMessageId] || 0;
    let timer: ReturnType<typeof setTimeout>;
    const timedOut = await Promise.race([
      Promise.resolve(this._pendingAddsByDraft[headerMessageId]).then(() => false),
      new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), timeoutMs))),
    ]);
    clearTimeout(timer);
    if (timedOut) {
      return 'timed-out';
    }
    const failedAfter = this._failedAddCountByDraft[headerMessageId] || 0;
    return failedAfter === failedBefore ? 'attached' : 'failed';
  }

  // Public: Writes bytes into the files directory as a new attachment named `filename`, for a
  // caller that has already read and checked them. Adding the returned File to a draft is up to
  // the caller.
  async createFileForDraftFromBytes(filename: string, bytes: Buffer) {
    const file = this._newDraftFile(filename, bytes.length, false);
    const target = this.pathForFile(file);
    await _fs.promises.mkdir(path.dirname(target), { recursive: true });
    try {
      await _fs.promises.writeFile(target, bytes);
    } catch (err) {
      await _fs.promises.rm(target, { force: true }).catch(() => {});
      throw err;
    }
    return file;
  }

  _newDraftFile(filename: string, size: number, inline: boolean) {
    const file = new File({
      id: Utils.generateTempId(),
      filename: filename,
      size: size,
      contentType: null,
      messageId: null,
      contentId: inline ? Utils.generateContentId() : null,
    });
    file.localFilename = file.safeDisplayName();
    return file;
  }

  // Errors are surfaced in a dialog rather than rejected so one failed file
  // never blocks the rest of the chain for the same draft.
  async _addAttachmentNow({
    headerMessageId,
    filePath: filePathOrPromise,
    inline,
    onCreated,
  }: {
    headerMessageId: string;
    filePath: string | Promise<string>;
    inline: boolean;
    onCreated: (file: File) => void;
  }): Promise<boolean> {
    try {
      const filePath = await filePathOrPromise;
      const filename = path.basename(filePath);
      const stats = await this._getFileStats(filePath);
      // A FIFO or device would block or never end the copy.
      if (!stats.isFile()) {
        throw new Error(
          localized(
            `%@ can't be attached because it isn't a file. To attach a folder, compress it first.`,
            filename
          )
        );
      } else if (stats.size > MAX_DRAFT_ATTACHMENT_BYTES) {
        throw new Error(
          localized(`%@ cannot be attached because it is larger than 25MB.`, filename)
        );
      }
      // Adds to one draft run one at a time, so no other add lands between this check and this
      // file's, and a file over the limit is never copied.
      const session = await DraftStore.sessionForClientId(headerMessageId);
      if (totalAttachmentBytes(session.draft().files) + stats.size > MAX_DRAFT_ATTACHMENT_BYTES) {
        throw new Error(localized(`Sorry, you can't attach more than 25MB of attachments`));
      }

      const file = this._newDraftFile(filename, stats.size, inline);
      const target = this.pathForFile(file);
      await _fs.promises.mkdir(path.dirname(target), { recursive: true });
      await this._copyToInternalPath(filePath, target);
      await this._applySessionChanges(headerMessageId, (files) => files.concat([file]));
      // The add (and a Send waiting for it) settles after this, so the composer's inline image
      // is in the editor when the Send goes on.
      onCreated(file);
      return true;
    } catch (err) {
      AppEnv.showErrorDialog(err.message);
      return false;
    }
  }

  // Public: Gives a new draft (forward, send again) its own copy of each file, under a new id,
  // so removing an attachment from the draft or purging the original message's files leaves
  // the other intact. A file that cannot be obtained is reported and returned unchanged.
  async copyFilesForDraft(files: File[], { localOnly = false } = {}): Promise<File[]> {
    return Promise.all(
      files.map(async (original) => {
        const copy = original.clone();
        copy.id = Utils.generateTempId();
        copy.messageId = null;
        copy.localFilename = copy.safeDisplayName();
        try {
          const copyFrom = async (sourcePath: string) => {
            if (localOnly && !(await this._isComplete(sourcePath, original))) {
              return original;
            }
            const targetPath = this.pathForFile(copy);
            await _fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
            // Copy-on-write clone on APFS, btrfs and ReFS; a plain copy elsewhere. Written under a
            // partial name and renamed, so an interrupted copy never sits under the draft's name.
            const partialPath = partialPathFor(targetPath);
            try {
              await _fs.promises.copyFile(sourcePath, partialPath, _fs.constants.COPYFILE_FICLONE);
              await _fs.promises.rename(partialPath, targetPath);
            } catch (copyErr) {
              await _fs.promises.unlink(partialPath).catch(() => {});
              throw copyErr;
            }
            copy.size = await sizeOnDisk(targetPath);
            return copy;
          };
          // A missing local copy stays linked to the original message so Send can fetch it.
          return await (localOnly
            ? this.withLocalFile(original, copyFrom)
            : this.withFile(original, copyFrom));
        } catch (err) {
          // A file that could not be downloaded is reported; the draft keeps the original, as before.
          if (err instanceof AttachmentAcquisitionError) {
            this._presentError({ file: original, error: err });
          }
          return original;
        }
      })
    );
  }

  _onRemoveAttachment = async (headerMessageId: string, fileToRemove: File) => {
    if (!fileToRemove) {
      return;
    }

    await this._applySessionChanges(headerMessageId, (files) =>
      files.filter(({ id }) => id !== fileToRemove.id)
    );

    if (!Utils.isTempId(fileToRemove.id)) {
      return;
    }

    try {
      await this._deleteFile(fileToRemove);
    } catch (err) {
      AppEnv.showErrorDialog(err.message);
    }
  };
}

export default new AttachmentStore();
