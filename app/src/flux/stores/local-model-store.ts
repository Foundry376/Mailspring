import { ipcRenderer } from 'electron';
import MailspringStore from 'mailspring-store';
import { AI_CONFIG } from '../../browser/ai-config';
import type { LocalAIAnswer, LocalAIRequest, LocalAIStatus } from '../../browser/local-ai-service';
import type {
  LocalModelProvider,
  LocalModelState,
  LocalModelStatus,
} from '../../browser/local-model';

export type {
  LocalAIAnswer,
  LocalAIRequest,
  LocalAIStatus,
  LocalModelProvider,
  LocalModelState,
  LocalModelStatus,
};

/**
 * The on-device model, for any feature that wants to run prompts locally. A renderer mirror of
 * the main process's local AI service (app/src/browser/local-ai-service.ts): which model is in
 * use (Apple's system model or the downloadable one), its download, and the prompt queue.
 *
 * The main process follows the AI settings on its own: turning AI on with the local backend
 * (AIStore) starts the download, and turning AI off deletes the model. `status()` starts
 * listening for changes. Build prompts with `chatPrompt` (local-model-prompt.ts), which both
 * backends understand.
 */
class LocalModelStore extends MailspringStore {
  private _status: LocalModelStatus | null = null;
  private _remoteError: string | null = null;
  private _listening = false;

  /** The last status received; null until the main process first answers. */
  status() {
    this._listen();
    return this._status;
  }

  /** Whether prompts can run now, and the model version to key any caller-side caches by. */
  availability(): Promise<LocalAIStatus> {
    return ipcRenderer.invoke('local-ai:status');
  }

  /**
   * Queues prompts and resolves with one answer per item, in order. Answers are cached in the
   * main process by (item id, prompt key, model); an item cancelled with `cancel` resolves null.
   */
  run(req: LocalAIRequest): Promise<(LocalAIAnswer | null)[]> {
    return ipcRenderer.invoke('local-ai:run', req);
  }

  /** Drops every queued prompt `ownerId` asked for, returning how many were dropped. */
  cancel(ownerId: string): Promise<number> {
    return ipcRenderer.invoke('local-ai:cancel', ownerId);
  }

  /** Why the last OpenRouter prompt failed, e.g. a revoked key; null once one succeeds. */
  remoteError() {
    this._listen();
    return this._remoteError;
  }

  /** Checks an OpenRouter key: its label and spending, or why OpenRouter refused it. */
  openRouterKeyInfo(
    apiKey: string
  ): Promise<{ info?: { label?: string; usage?: number; limit?: number | null }; error?: string }> {
    return ipcRenderer.invoke('local-ai:openrouter-key-info', apiKey);
  }

  /**
   * Checks a LiteLLM proxy and key: the key's alias and spending, or why the proxy refused it.
   * A null key checks the saved one.
   */
  liteLLMKeyInfo(
    url: string,
    apiKey: string | null
  ): Promise<{ info?: { label?: string; usage?: number; limit?: number | null }; error?: string }> {
    return ipcRenderer.invoke('local-ai:litellm-key-info', url, apiKey);
  }

  /** The model names a LiteLLM proxy serves for a key (null: the saved one). */
  liteLLMModels(
    url: string,
    apiKey: string | null
  ): Promise<{ models?: string[]; error?: string }> {
    return ipcRenderer.invoke('local-ai:litellm-models', url, apiKey);
  }

  /** `force` skips the free-space check. */
  startDownload(force: boolean) {
    return this._invoke('local-ai:download', force);
  }

  cancelDownload() {
    return this._invoke('local-ai:cancel-download');
  }

  /** `auto` uses Apple's model when this Mac has it; the main process downloads Qwen if needed. */
  setProvider(provider: LocalModelProvider) {
    AppEnv.config.set(AI_CONFIG.localModel, provider);
  }

  deleteDownloaded(): Promise<{ bytesFreed: number }> {
    return ipcRenderer.invoke('local-ai:delete-downloaded').finally(() => this.refresh());
  }

  async refresh() {
    try {
      this._set(await ipcRenderer.invoke('local-ai:model-status'));
    } catch (err) {
      // The main process isn't serving the model; callers treat it as unavailable.
    }
  }

  private async _invoke(channel: string, ...args: any[]) {
    try {
      await ipcRenderer.invoke(channel, ...args);
    } finally {
      await this.refresh();
    }
  }

  private _set(status: LocalModelStatus) {
    this._status = status;
    this.trigger();
  }

  private _listen() {
    if (this._listening) return;
    this._listening = true;
    ipcRenderer.on('local-ai:model-status', (_event, status: LocalModelStatus) =>
      this._set(status)
    );
    ipcRenderer.on('local-ai:remote-error', (_event, message: string | null) => {
      this._remoteError = message;
      this.trigger();
    });
    this.refresh();
    // A failure from before this window listened is only in the service's status.
    this.availability().then(
      (status) => {
        this._remoteError = status.remoteError;
        this.trigger();
      },
      () => {}
    );
  }
}

export default new LocalModelStore();
