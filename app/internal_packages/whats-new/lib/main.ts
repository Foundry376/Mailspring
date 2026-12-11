import React from 'react';
import { ModalStore } from 'mailspring-exports';
import { WhatsNewModal } from './whats-new-modal';
import { WHATS_NEW_RELEASE, WHATS_NEW_SEEN_KEY } from './release';

let commands: { dispose: () => void } | null = null;

// Calls the store rather than Actions.openModal: at `syncInit` time the stores haven't loaded,
// so nothing is listening for the action yet.
export function openWhatsNew() {
  AppEnv.config.set(WHATS_NEW_SEEN_KEY, WHATS_NEW_RELEASE);
  ModalStore.openModal({ component: React.createElement(WhatsNewModal), width: 680, height: 560 });
}

// `syncInit` in package.json activates this as the window starts, so the announcement is there
// when the window first appears.
export function activate() {
  if (!AppEnv.isMainWindow()) return;

  commands = AppEnv.commands.add(document.body, { 'whats-new:show': openWhatsNew });

  if (AppEnv.config.get(WHATS_NEW_SEEN_KEY) !== WHATS_NEW_RELEASE) {
    // The modal gives focus back to whatever had it, and nothing does this early. Mail's keyboard
    // shortcuts only work once focus is in the workspace.
    document.getElementById('sheet-container')?.focus();
    openWhatsNew();
  }
}

export function deactivate() {
  commands?.dispose();
  commands = null;
}
