import React from 'react';
import { Actions, ModalStore } from 'mailspring-exports';
import { WhatsNewModal } from './whats-new-modal';
import { WHATS_NEW_RELEASE, WHATS_NEW_SEEN_KEY } from './release';

// Long enough for the window to paint and settle before the announcement covers it.
const FIRST_ATTEMPT_DELAY_MS = 2000;
const RETRY_DELAY_MS = 10000;

let timer: ReturnType<typeof setTimeout> | null = null;
let commands: { dispose: () => void } | null = null;

export function openWhatsNew() {
  AppEnv.config.set(WHATS_NEW_SEEN_KEY, WHATS_NEW_RELEASE);
  Actions.openModal({ component: React.createElement(WhatsNewModal), width: 680, height: 560 });
}

// Opening a modal replaces any open one, so wait for the user to finish with theirs.
function showWhenNoModalIsOpen() {
  timer = null;
  if (AppEnv.config.get(WHATS_NEW_SEEN_KEY) === WHATS_NEW_RELEASE) return;
  if (ModalStore.isModalOpen()) {
    timer = setTimeout(showWhenNoModalIsOpen, RETRY_DELAY_MS);
    return;
  }
  openWhatsNew();
}

export function activate() {
  if (!AppEnv.isMainWindow()) return;

  commands = AppEnv.commands.add(document.body, { 'whats-new:show': openWhatsNew });

  if (AppEnv.config.get(WHATS_NEW_SEEN_KEY) !== WHATS_NEW_RELEASE) {
    timer = setTimeout(showWhenNoModalIsOpen, FIRST_ATTEMPT_DELAY_MS);
  }
}

export function deactivate() {
  if (timer) clearTimeout(timer);
  timer = null;
  commands?.dispose();
  commands = null;
}
