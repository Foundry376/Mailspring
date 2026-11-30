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
  /** `auto` (Apple Intelligence where available) or `qwen`. */
  localModel: 'core.ai.local.model',
  /** A mailbox feature's own switch; on unless set to false. */
  feature: (id: string) => `core.ai.features.${id}`,
};
