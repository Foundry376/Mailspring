import React from 'react';
import { localized } from '../intl';
import * as Actions from '../flux/actions';
import AIStore from '../flux/stores/ai-store';
import LocalModelStore, { LocalModelStatus } from '../flux/stores/local-model-store';
import { LocalModelSettings, formatModelBytes } from './local-model-settings';

/** What turning AI on will do: send mail to OpenRouter, use the system model, or download one. */
function plan(status: LocalModelStatus | null) {
  if (AIStore.willRunRemotely() && AIStore.backend().id === 'litellm') {
    return localized(
      'Mailspring will send the text it reads to your LiteLLM proxy, which routes it to %@, the model you chose in Settings.',
      AIStore.liteLLMModel()
    );
  }
  if (AIStore.willRunRemotely()) {
    return localized(
      'Mailspring will send the text it reads to OpenRouter and the provider of %@, the model you chose in Settings.',
      AIStore.openRouterModel()
    );
  }
  if (!status || status.system.reason === 'checking') {
    return localized("Mailspring runs AI on this computer, so your mail isn't sent anywhere.");
  }
  const { system, downloadable } = status;
  if (status.provider === 'auto' && system.available) {
    return localized(
      "Mailspring will use %@ on this Mac. There's nothing to download, and your mail stays on this computer.",
      system.name
    );
  }
  if (status.provider === 'auto' && system.reason === 'appleIntelligenceNotEnabled') {
    return localized(
      "Mailspring runs AI on this computer, so your mail isn't sent anywhere. It can use %@ once you turn it on in System Settings, or download a %@ model, %@.",
      system.name,
      formatModelBytes(downloadable.sizeBytes),
      downloadable.label
    );
  }
  return localized(
    "Mailspring will download a %@ model, %@, and run it on this computer. Your mail isn't sent anywhere.",
    formatModelBytes(downloadable.sizeBytes),
    downloadable.label
  );
}

function waitingNote(status: LocalModelStatus | null, returnHint: boolean) {
  if (!status || status.state.kind !== 'downloading') {
    return localized('Mailspring is getting AI ready on this computer.');
  }
  return returnHint
    ? localized(
        'Mailspring is downloading a small AI model to process mail locally on your computer. Feel free to use Mailspring in the meantime — when the download completes, click Views in the left nav to return to your View.'
      )
    : localized(
        'Mailspring is downloading a small AI model to process mail locally on your computer. Feel free to use Mailspring in the meantime.'
      );
}

function useStores() {
  const [, setVersion] = React.useState(0);
  React.useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const unlisteners = [AIStore.listen(bump), LocalModelStore.listen(bump)];
    return () => unlisteners.forEach((u) => u());
  }, []);
}

/** The pieces of the prompt, for a place that lays them out its own way (view-host.tsx). */
export interface EnableAIPromptParts {
  title: React.ReactNode;
  body: React.ReactNode;
  actions: React.ReactNode;
  footer: React.ReactNode;
}

interface EnableAIPromptProps {
  /** Why this place asks, e.g. "“Rides” uses AI and doesn’t work without it." */
  reason: React.ReactNode;
  /** The user declined: Not Now, or Keep AI Off when `required` and AI is off. */
  onNotNow: () => void;
  /** AI is ready. */
  onReady?: () => void;
  /** Lays out the parts; the default is a small card. */
  layout?: (parts: EnableAIPromptParts) => React.ReactElement;
  /** In a View's page: while the model downloads, says how to get back to the View. */
  returnHint?: boolean;
  /** The feature doesn't work without AI (a View that declares it): declining reads "Keep AI Off". */
  required?: boolean;
}

const cardLayout = ({ title, body, actions, footer }: EnableAIPromptParts) => (
  <div className="enable-ai-prompt">
    <div className="enable-ai-prompt-title">{title}</div>
    {body}
    <div className="enable-ai-prompt-actions">{actions}</div>
    {footer}
  </div>
);

/**
 * Asks the user to turn AI on where a feature needs it, so they needn't go to Preferences. It
 * turns AI on (AIStore.turnOn), then shows the model's progress, or the missing OpenRouter key,
 * until AI is ready. Backends are chosen in Preferences > AI, which "More options" opens.
 *
 * Shown over a View that declares `ai` while AI isn't ready for it (view-host.tsx), in the
 * Views badge, and as a modal from `AIStore.requestEnable`.
 */
export function EnableAIPrompt({
  reason,
  onNotNow,
  onReady,
  layout = cardLayout,
  returnHint = false,
  required = false,
}: EnableAIPromptProps) {
  useStores();
  const status = LocalModelStore.status();
  const readiness = AIStore.readiness();

  React.useEffect(() => {
    if (readiness === 'ready' && onReady) onReady();
  }, [readiness]);

  if (readiness === 'no-key' && AIStore.backend().id === 'litellm') {
    return layout({
      title: localized('Pick a LiteLLM model'),
      body: (
        <div className="enable-ai-prompt-body">
          <p className="enable-ai-prompt-reason">
            {localized('AI is set to run on your LiteLLM proxy, but no model is picked yet.')}
          </p>
        </div>
      ),
      actions: (
        <>
          <button className="btn" onClick={onNotNow}>
            {localized('Not Now')}
          </button>
          <button className="btn btn-emphasis" onClick={() => AIStore.openSettings()}>
            {localized('Open AI Settings')}
          </button>
        </>
      ),
      footer: null,
    });
  }

  if (readiness === 'no-key') {
    return layout({
      title: localized('Add your OpenRouter key'),
      body: (
        <div className="enable-ai-prompt-body">
          <p className="enable-ai-prompt-reason">
            {localized('AI is set to run on OpenRouter, but no API key is saved yet.')}
          </p>
        </div>
      ),
      actions: (
        <>
          <button className="btn" onClick={onNotNow}>
            {localized('Not Now')}
          </button>
          <button className="btn btn-emphasis" onClick={() => AIStore.openSettings()}>
            {localized('Open AI Settings')}
          </button>
        </>
      ),
      footer: null,
    });
  }

  if (readiness !== 'off') {
    return layout({
      title: localized('Getting AI ready…'),
      body: (
        <div className="enable-ai-prompt-body">
          <p className="enable-ai-prompt-reason">{waitingNote(status, returnHint)}</p>
          {status && <LocalModelSettings status={status} intro={null} />}
        </div>
      ),
      // The model may be stuck (a cancelled download, a full disk), so the user can always
      // decline, and an authoring agent waiting on the answer hears it.
      actions: (
        <button className="btn" onClick={onNotNow}>
          {localized('Not Now')}
        </button>
      ),
      footer: null,
    });
  }

  return layout({
    title: localized('Turn on AI?'),
    body: (
      <div className="enable-ai-prompt-body">
        <p className="enable-ai-prompt-reason">{reason}</p>
        <p className="enable-ai-prompt-plan">{plan(status)}</p>
      </div>
    ),
    actions: (
      <>
        <button className="btn" onClick={onNotNow}>
          {required ? localized('Keep AI Off') : localized('Not Now')}
        </button>
        <button className="btn btn-emphasis" onClick={() => AIStore.turnOn()}>
          {localized('Turn On AI')}
        </button>
      </>
    ),
    footer: (
      <button
        className="local-model-link enable-ai-prompt-more"
        onClick={() => AIStore.openSettings()}
      >
        {localized('More options in Settings…')}
      </button>
    ),
  });
}

/**
 * Shows EnableAIPrompt in a modal and resolves with whether AI is ready when it closes. Resolves
 * true at once if AI is already ready.
 */
export function requestAIEnabled(reason: React.ReactNode): Promise<boolean> {
  if (AIStore.readiness() === 'ready') return Promise.resolve(true);
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ModalStore = require('../flux/stores/modal-store').default;
  return new Promise((resolve) => {
    let unlisten: () => void = null;
    // Escape or a click outside also closes the modal, so resolve whenever it closes.
    const onModalChange = () => {
      if (ModalStore.isModalOpen()) return;
      unlisten();
      resolve(AIStore.readiness() === 'ready');
    };
    const close = () => Actions.closeModal();
    Actions.openModal(
      {
        component: (
          <div className="enable-ai-prompt-modal">
            <EnableAIPrompt reason={reason} onNotNow={close} onReady={close} />
          </div>
        ),
        width: 420,
        height: 300,
      },
      () => (unlisten = ModalStore.listen(onModalChange))
    );
  });
}
