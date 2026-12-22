/**
 * Names shared by the AI service in the main process (local-ai-service.ts) and the renderer
 * stores that write these settings (ai-store.ts). Kept free of imports so renderers can read
 * them without loading main-process modules.
 */

export const AI_CONFIG = {
  /** Everything below; watch it to follow any AI setting. */
  root: 'core.ai',
  /** The one switch for AI in Mailspring and in Views. */
  enabled: 'core.ai.enabled',
  /** `local` (default), `openrouter` or `litellm`. */
  backend: 'core.ai.backend',
  /** `auto` (Apple Intelligence where available) or `qwen`. */
  localModel: 'core.ai.local.model',
  /** An OpenRouter model id, e.g. `anthropic/claude-haiku-5.5`. */
  openRouterModel: 'core.ai.openrouter.model',
  /** The user saved an OpenRouter key. The key itself is in KeyManager, never in config. */
  openRouterHasKey: 'core.ai.openrouter.hasKey',
  /** The LiteLLM proxy's address, e.g. `http://localhost:4000`. */
  liteLLMUrl: 'core.ai.litellm.url',
  /** A model name the LiteLLM proxy serves (its config decides which exist). */
  liteLLMModel: 'core.ai.litellm.model',
  /**
   * The user saved a LiteLLM key. Optional: a proxy started without a master key takes none.
   * The key itself is in KeyManager, never in config.
   */
  liteLLMHasKey: 'core.ai.litellm.hasKey',
  /** A mailbox feature's own switch; on unless set to false. */
  feature: (id: string) => `core.ai.features.${id}`,
};

/** KeyManager's name for the OpenRouter key. */
export const OPENROUTER_KEY_NAME = 'openrouter-api-key';

export const DEFAULT_OPENROUTER_MODEL = 'anthropic/claude-haiku-5.5';

/** KeyManager's name for the LiteLLM proxy key. */
export const LITELLM_KEY_NAME = 'litellm-api-key';

/** Where `litellm --config config.yaml` listens by default. */
export const DEFAULT_LITELLM_URL = 'http://localhost:4000';
