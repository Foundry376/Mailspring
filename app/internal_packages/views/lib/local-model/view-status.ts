import { AIStore, LocalModelStore } from 'mailspring-exports';
import type { LocalAIStatus, LocalModelStatus } from 'mailspring-exports';

/** What `ai.extract` / `ai.summarize` / `ai.generate` report to Views about the model. */
export type ModelStatusForViews = 'ready' | 'model_downloading' | 'model_off' | 'model_unavailable';

export function modelStatusForViews(status: LocalModelStatus | null): {
  modelStatus: ModelStatusForViews;
  modelProgress?: number;
} {
  if (AIStore.isEnabled() && AIStore.backend().remote) {
    return { modelStatus: AIStore.readiness() === 'ready' ? 'ready' : 'model_unavailable' };
  }
  if (!status) return { modelStatus: 'model_unavailable' };
  const { state } = status;
  switch (state.kind) {
    case 'system':
    case 'ready':
      return { modelStatus: 'ready' };
    case 'downloading':
      return {
        modelStatus: 'model_downloading',
        modelProgress: state.totalBytes ? state.receivedBytes / state.totalBytes : 0,
      };
    case 'disabled':
      return { modelStatus: 'model_off' };
    default:
      return { modelStatus: 'model_unavailable' };
  }
}

/** Whether a View's prompts can run now. Asking never starts a download. */
export function localAIForViews(): Promise<LocalAIStatus> {
  return LocalModelStore.availability();
}
