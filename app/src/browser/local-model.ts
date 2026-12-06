import fs from 'fs';
import path from 'path';
import {
  DOWNLOADABLE_MODEL,
  ModelSpec,
  downloadModel,
  downloadedModelPath,
  modelDir,
  partialModelPath,
} from './local-ai-model';

/**
 * Owns the on-device model behind local AI features: which one is in use and the downloadable
 * one's files. The model is only fetched once the user turns AI on with the local backend, and
 * its files are deleted when they turn AI off. Lives in the main process so a download
 * survives window reloads; renderers read it through the `local-ai:*` IPC channels
 * (local-ai-service.ts).
 */

/** `auto` uses the system model when there is one, else the downloadable model. */
export type LocalModelProvider = 'auto' | 'qwen';

export type LocalModelState =
  | { kind: 'system'; label: string }
  /** The system model's availability is still being checked. */
  | { kind: 'checking'; label: string }
  /** Apple Intelligence is on but its model is still downloading or preparing. */
  | { kind: 'system-preparing'; label: string }
  /** The Mac supports Apple Intelligence but it's turned off; the user can enable it or download. */
  | { kind: 'system-disabled'; label: string; totalBytes: number }
  | { kind: 'ready'; label: string; sizeBytes: number; source: 'downloaded' | 'dev' }
  | { kind: 'downloading'; label: string; receivedBytes: number; totalBytes: number }
  | { kind: 'error'; label: string; message: string; totalBytes: number }
  | {
      kind: 'insufficient-disk';
      label: string;
      freeBytes: number;
      requiredBytes: number;
      totalBytes: number;
    }
  | { kind: 'not-downloaded'; label: string; totalBytes: number }
  /** AI is off, or uses a backend other than this computer. */
  | { kind: 'disabled'; label: string; totalBytes: number };

/** A system-provided model (Apple's Foundation Models on supported Macs). */
export interface SystemModel {
  available: boolean;
  /** Why it's unavailable, e.g. 'appleIntelligenceNotEnabled'. */
  reason?: string;
  name: string;
  contextSize?: number;
}

// Required lazily so this module works on platforms and builds without the Apple helper.
function appleFm(): {
  getSystemModel: () => SystemModel;
  onSystemModelChange: (cb: () => void) => () => void;
} | null {
  try {
    return require('./apple-fm');
  } catch (err) {
    return null;
  }
}

/** Apple's on-device model (apple-fm.ts) when this Mac has it; otherwise unavailable. */
export function detectSystemModel(): SystemModel {
  const fm = appleFm();
  return fm
    ? fm.getSystemModel()
    : { available: false, reason: 'helperMissing', name: 'Apple Intelligence' };
}

export function onSystemModelChange(cb: () => void): () => void {
  const fm = appleFm();
  return fm ? fm.onSystemModelChange(cb) : () => {};
}

/** What renderers receive on `local-ai:model-status`. */
export interface LocalModelStatus {
  state: LocalModelState;
  provider: LocalModelProvider;
  system: SystemModel;
  /** Bytes of downloaded or partially downloaded model files. */
  bytesOnDisk: number;
  /** The model a download would fetch. */
  downloadable: { label: string; sizeBytes: number };
}

/** Free space required before a download starts without "Download Anyway"; the model plus headroom. */
export const MIN_FREE_BYTES_FOR_AUTO_DOWNLOAD = 2 * 1024 * 1024 * 1024;

const PROGRESS_INTERVAL_MS = 250;

export interface LocalModelDeps {
  configDirPath: string;
  spec?: ModelSpec;
  /** AI is on at all (`core.ai.enabled`). Off means the model's files shouldn't exist. */
  isEnabled: () => boolean;
  /** AI is on and runs on this computer, so the model should be available. */
  isActive: () => boolean;
  getProvider?: () => LocalModelProvider;
  /** `core.views.extractionModelPath`: a local copy used in development instead of downloading. */
  getOverridePath: () => string | undefined;
  freeBytes?: (dir: string) => number | null;
  download?: typeof downloadModel;
  detectSystem?: () => SystemModel;
  onChange: (status: LocalModelStatus) => void;
}

function fileSize(filePath: string | undefined) {
  if (!filePath) return null;
  try {
    return fs.statSync(filePath).size;
  } catch (err) {
    return null;
  }
}

function unlinkQuietly(filePath: string) {
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    // already gone
  }
}

/**
 * Deletes the downloadable model's files without starting the controller, for a launch with AI
 * off: a model left by an earlier version shouldn't linger, and checking for Apple's model
 * isn't needed to know that.
 */
export function removeModelFiles(configDirPath: string, spec: ModelSpec = DOWNLOADABLE_MODEL) {
  unlinkQuietly(partialModelPath(configDirPath, spec));
  unlinkQuietly(downloadedModelPath(configDirPath, spec));
}

export function freeBytesOnVolume(dir: string): number | null {
  try {
    // The models directory may not exist yet; its parent (the config dir) always does.
    const target = fs.existsSync(dir) ? dir : path.dirname(dir);
    const stats = fs.statfsSync(target);
    return stats.bavail * stats.bsize;
  } catch (err) {
    return null;
  }
}

export class LocalModelController {
  private d: Required<LocalModelDeps>;
  private abort: AbortController | null = null;
  private progress = { received: 0, total: 0 };
  private lastError: string | null = null;
  private diskBlocked: { freeBytes: number } | null = null;
  private lastEmit = 0;
  private pendingEmit: NodeJS.Timeout | null = null;
  /** The system model's first check is pending; set to what reconcile asked for meanwhile. */
  private awaitingSystemCheck: { startDownload: boolean } | null = null;

  constructor(deps: LocalModelDeps) {
    this.d = {
      spec: DOWNLOADABLE_MODEL,
      freeBytes: freeBytesOnVolume,
      download: downloadModel,
      detectSystem: detectSystemModel,
      getProvider: () => 'auto',
      ...deps,
    };
    // A caller passing `spec: undefined` (no dev override) must not erase the default.
    if (!this.d.spec) this.d.spec = DOWNLOADABLE_MODEL;
  }

  get spec() {
    return this.d.spec;
  }

  private hasQwen() {
    return fileSize(downloadedModelPath(this.d.configDirPath, this.d.spec)) === this.d.spec.size;
  }

  provider() {
    return this.d.getProvider();
  }

  usesSystemModel() {
    return this.d.getProvider() === 'auto' && this.d.detectSystem().available;
  }

  status(): LocalModelStatus {
    return {
      state: this.state(),
      provider: this.d.getProvider(),
      system: this.d.detectSystem(),
      bytesOnDisk: this.bytesOnDisk(),
      downloadable: { label: this.d.spec.label, sizeBytes: this.d.spec.size },
    };
  }

  /** Deletes the downloadable model's files, returning the bytes freed. */
  deleteDownloaded(): { bytesFreed: number } {
    const bytesFreed = this.bytesOnDisk();
    this.removeFiles();
    this.emit(true);
    return { bytesFreed };
  }

  /** The downloadable model file the worker should load, or null. */
  modelPath(): string | null {
    if (!this.d.isActive()) return null;
    const override = this.d.getOverridePath();
    if (override && fileSize(override) === this.d.spec.size) return override;
    const downloaded = downloadedModelPath(this.d.configDirPath, this.d.spec);
    return fileSize(downloaded) === this.d.spec.size ? downloaded : null;
  }

  state(): LocalModelState {
    const { spec } = this.d;
    const label = spec.label;
    const totalBytes = spec.size;
    if (!this.d.isActive()) return { kind: 'disabled', label, totalBytes };
    const system = this.d.detectSystem();
    if (this.d.getProvider() === 'auto') {
      if (system.available) return { kind: 'system', label: system.name };
      if (system.reason === 'checking') return { kind: 'checking', label: system.name };
      if (system.reason === 'modelNotReady')
        return { kind: 'system-preparing', label: system.name };
      if (system.reason === 'appleIntelligenceNotEnabled' && !this.abort && !this.hasQwen()) {
        return { kind: 'system-disabled', label: system.name, totalBytes };
      }
    }
    const override = this.d.getOverridePath();
    if (override && fileSize(override) === spec.size) {
      return { kind: 'ready', label, sizeBytes: spec.size, source: 'dev' };
    }
    if (fileSize(downloadedModelPath(this.d.configDirPath, spec)) === spec.size) {
      return { kind: 'ready', label, sizeBytes: spec.size, source: 'downloaded' };
    }
    if (this.abort) {
      return {
        kind: 'downloading',
        label,
        receivedBytes: this.progress.received,
        totalBytes: this.progress.total || totalBytes,
      };
    }
    if (this.diskBlocked) {
      return {
        kind: 'insufficient-disk',
        label,
        freeBytes: this.diskBlocked.freeBytes,
        requiredBytes: MIN_FREE_BYTES_FOR_AUTO_DOWNLOAD,
        totalBytes,
      };
    }
    if (this.lastError) return { kind: 'error', label, message: this.lastError, totalBytes };
    return { kind: 'not-downloaded', label, totalBytes };
  }

  isActive() {
    return this.d.isActive();
  }

  /**
   * Brings the model in line with the AI settings. Called when they change, with
   * `startDownload`, and at launch without it, which only resumes a download a previous launch
   * left partway; after the user cancels one, it waits for them to ask again.
   *
   * - AI off: stops any download and deletes the model's files.
   * - Another backend: stops any download but keeps a finished model.
   * - This computer: downloads the model unless the system model is used instead. On a Mac
   *   that is still checking for Apple's model, systemChanged() decides once it knows.
   */
  reconcile({ startDownload }: { startDownload: boolean }) {
    this.awaitingSystemCheck = null;
    // Off, or on another model, clears a download that failed or lacked disk space too, so
    // turning AI back on tries again.
    if (!this.d.isEnabled()) {
      this.removeFiles();
    } else if (!this.d.isActive() || this.usesSystemModel()) {
      this.cancel();
    } else {
      this.ensureDownloaded(startDownload);
    }
    this.emit(true);
  }

  private ensureDownloaded(startDownload: boolean) {
    const kind = this.state().kind;
    this.awaitingSystemCheck = kind === 'checking' ? { startDownload } : null;
    if (kind !== 'not-downloaded' && kind !== 'error') return;
    const hasPartial = fileSize(partialModelPath(this.d.configDirPath, this.d.spec)) !== null;
    if (startDownload || hasPartial) this.start({ force: false });
  }

  /** The system model's availability changed (e.g. its first probe finished). */
  systemChanged() {
    if (this.awaitingSystemCheck && this.state().kind !== 'checking') {
      const { startDownload } = this.awaitingSystemCheck;
      this.awaitingSystemCheck = null;
      this.ensureDownloaded(startDownload);
    }
    this.emit(true);
  }

  /** `force` skips the free-space check (the "Download anyway" button). */
  start({ force }: { force: boolean }) {
    if (!this.d.isActive() || this.abort) return;
    if (this.modelPath() || this.usesSystemModel()) return;
    if (!force) {
      const free = this.d.freeBytes(modelDir(this.d.configDirPath));
      if (free !== null && free < MIN_FREE_BYTES_FOR_AUTO_DOWNLOAD) {
        this.diskBlocked = { freeBytes: free };
        this.emit(true);
        return;
      }
    }
    this.diskBlocked = null;
    this.lastError = null;
    const abort = new AbortController();
    this.abort = abort;
    this.progress = {
      received: fileSize(partialModelPath(this.d.configDirPath, this.d.spec)) || 0,
      total: this.d.spec.size,
    };
    this.emit(true);
    this.d
      .download(
        this.d.configDirPath,
        (p) => {
          this.progress = p;
          this.emit(false);
        },
        { spec: this.d.spec, signal: abort.signal }
      )
      .then(
        () => {
          if (this.abort === abort) this.abort = null;
          this.emit(true);
        },
        (err: Error) => {
          if (this.abort !== abort) return; // cancelled; cancel() already reported
          this.abort = null;
          this.lastError = err.message || 'The download failed.';
          this.emit(true);
        }
      );
  }

  /** Stops a download and deletes what it fetched so far. */
  cancel() {
    if (this.abort) {
      const abort = this.abort;
      this.abort = null;
      abort.abort();
    }
    unlinkQuietly(partialModelPath(this.d.configDirPath, this.d.spec));
    this.lastError = null;
    this.diskBlocked = null;
    this.emit(true);
  }

  /** Bytes the downloaded model and any partial download occupy; the dev override isn't ours. */
  bytesOnDisk() {
    return (
      (fileSize(downloadedModelPath(this.d.configDirPath, this.d.spec)) || 0) +
      (fileSize(partialModelPath(this.d.configDirPath, this.d.spec)) || 0)
    );
  }

  private removeFiles() {
    this.cancel();
    unlinkQuietly(downloadedModelPath(this.d.configDirPath, this.d.spec));
  }

  private emit(immediate: boolean) {
    const now = Date.now();
    if (immediate || now - this.lastEmit >= PROGRESS_INTERVAL_MS) {
      if (this.pendingEmit) clearTimeout(this.pendingEmit);
      this.pendingEmit = null;
      this.lastEmit = now;
      this.d.onChange(this.status());
      return;
    }
    if (!this.pendingEmit) {
      this.pendingEmit = setTimeout(() => this.emit(true), PROGRESS_INTERVAL_MS);
    }
  }
}
