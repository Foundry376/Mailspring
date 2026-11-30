import MailspringStore from 'mailspring-store';
import { localized } from '../../intl';
import * as Actions from '../actions';
import { AI_CONFIG } from '../../browser/ai-config';
import LocalModelStore from './local-model-store';
import { chatPrompt } from './local-model-prompt';
import type { LocalAIAnswer } from './local-model-store';

/**
 * The kinds of work an AI feature can ask for. A backend lists the ones it does well, and a
 * feature names the ones it needs, so a feature the selected backend can't do well is hidden
 * instead of run badly.
 */
export type AICapability =
  /** A short structured summary of one message. */
  | 'summarize'
  /** Sorting one message into labels the caller defines, e.g. for mail rules. */
  | 'classify'
  /** Pulling named fields (prices, dates, tracking numbers) out of one message. */
  | 'extract'
  /** Rewriting text the user wrote: shorter, more formal, fixed grammar. */
  | 'rewrite'
  /** Writing new mail from an instruction and the thread it replies to. */
  | 'draft'
  /** Reasoning over several messages at once, e.g. where a whole thread stands. */
  | 'multi-message'
  /** Several rounds of tool calls, e.g. an assistant that searches mail to answer. */
  | 'agent';

export interface AIRequest {
  /** Who asked. `cancel(ownerId)` drops everything an owner has queued. */
  ownerId: string;
  /** 0 when someone is waiting on the answer, 1 for background work. Lower runs first. */
  priority: number;
  /** Names the prompt and schema; part of the answer cache key, so bump it when either changes. */
  promptKey: string;
  /** Instructions shared by every item. */
  system: string;
  /** Null asks for free text, returned as `{ text }`. */
  jsonSchema: object | null;
  maxTokens?: number;
  /** Answer from the cache only; misses come back null instead of being queued. */
  cacheOnly?: boolean;
  /** `id` identifies what the prompt is about (a message id, …) and keys the cache. */
  items: { id: string; user: string }[];
}

export type AIAnswer = LocalAIAnswer;

export type AIBackendId = 'local';

/** Where prompts run: the main process's AI service (local-ai-service.ts). */
export interface AIBackend {
  id: AIBackendId;
  displayName: string;
  capabilities: ReadonlySet<AICapability>;
}

/**
 * Whether AI can answer now. `checking` means the main process hasn't reported the local
 * model's state yet, so callers wait rather than show a setup card that would vanish.
 */
export type AIReadiness = 'off' | 'checking' | 'preparing' | 'ready';

export interface AIFeature {
  id: string;
  displayName: string;
  description: string;
  requires: AICapability[];
}

/**
 * Apple's on-device model on supported Macs, else the downloadable Qwen model. Both are small:
 * on our eval sets they answered faithfully about one message at a time and mixed up details
 * across several, and their free writing isn't good enough to send as the user.
 */
export const LocalBackend: AIBackend = {
  id: 'local',
  get displayName() {
    return localized('On this computer');
  },
  capabilities: new Set<AICapability>(['summarize', 'classify', 'extract']),
};

/**
 * The one switch for AI in Mailspring, in the mailbox and inside Views. AI is off until the user
 * turns it on in
 * Preferences > AI or where a feature asks. Turning it on with the local backend downloads the
 * model where the system has none, and turning it off deletes it; the main process does both
 * when this config changes (local-ai-service.ts).
 *
 * Mailbox features ask `isFeatureOn` before showing any UI and send prompts through `run`.
 * Preferences lists them with their own switches.
 */
class AIStore extends MailspringStore {
  private _features = new Map<string, AIFeature>();

  constructor() {
    super();
    AppEnv.config.onDidChange(AI_CONFIG.root, () => this.trigger());
  }

  backend(): AIBackend {
    return LocalBackend;
  }

  isEnabled(): boolean {
    return AppEnv.config.get(AI_CONFIG.enabled) === true;
  }

  setEnabled(enabled: boolean) {
    AppEnv.config.set(AI_CONFIG.enabled, enabled);
  }

  /** Turns AI on where a feature asks for it. */
  turnOn() {
    this.setEnabled(true);
  }

  readiness(): AIReadiness {
    if (!this.isEnabled()) return 'off';
    const status = LocalModelStore.status();
    if (!status) return 'checking';
    return status.state.kind === 'system' || status.state.kind === 'ready' ? 'ready' : 'preparing';
  }

  can(...capabilities: AICapability[]) {
    const { capabilities: available } = this.backend();
    return capabilities.every((c) => available.has(c));
  }

  registerFeature(feature: AIFeature) {
    this._features.set(feature.id, feature);
    this.trigger();
  }

  unregisterFeature(id: string) {
    this._features.delete(id);
    this.trigger();
  }

  /** Registered features the selected backend can run; the ones Preferences lists. */
  features(): AIFeature[] {
    return [...this._features.values()].filter((f) => this.can(...f.requires));
  }

  /** The user's switch for one feature. Features are on once AI features are. */
  isFeatureEnabled(id: string): boolean {
    return AppEnv.config.get(AI_CONFIG.feature(id)) !== false;
  }

  setFeatureEnabled(id: string, enabled: boolean) {
    AppEnv.config.set(AI_CONFIG.feature(id), enabled);
  }

  /** Whether a feature should show and run right now. */
  isFeatureOn(id: string): boolean {
    const feature = this._features.get(id);
    return (
      !!feature && this.isEnabled() && this.isFeatureEnabled(id) && this.can(...feature.requires)
    );
  }

  /** Opens Preferences > AI. */
  openSettings() {
    Actions.openPreferences();
    Actions.switchPreferencesTab('AI');
  }

  /**
   * Asks the user to turn AI on, in a modal, for a feature that needs it. Resolves with
   * whether AI is ready afterwards. Prefer rendering EnableAIPrompt where there's room for it.
   */
  requestEnable(reason: string): Promise<boolean> {
    // Required lazily: the prompt is a component, and it reads this store.
    return require('../../components/enable-ai-prompt').requestAIEnabled(reason);
  }

  /** Sends prompts to the AI service; one answer per item, in order. */
  run({ system, items, ...rest }: AIRequest): Promise<(AIAnswer | null)[]> {
    return LocalModelStore.run({
      ...rest,
      items: items.map(({ id, user }) => ({ id, prompt: chatPrompt(system, user) })),
    });
  }

  cancel(ownerId: string) {
    return LocalModelStore.cancel(ownerId);
  }
}

export default new AIStore();
