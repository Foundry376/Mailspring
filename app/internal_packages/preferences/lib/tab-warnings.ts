import {
  localized,
  AIStore,
  IdentityStore,
  IIdentity,
  LocalModelStore,
  MailRulesStore,
  PreferencesUIStore,
} from 'mailspring-exports';
import { canReadUserKeymap } from './tabs/keymaps/user-keymap';

export function reportShortcutsWarning() {
  PreferencesUIStore.setTabWarning(
    'Shortcuts',
    canReadUserKeymap(AppEnv.keymaps.getUserKeymapPath())
      ? null
      : localized(`Mailspring can't read your shortcuts file`)
  );
}

export function reportMailRulesWarning() {
  PreferencesUIStore.setTabWarning(
    'Mail Rules',
    MailRulesStore.rulesWithErrors().length > 0
      ? localized('One or more of your mail rules have been disabled.')
      : null
  );
}

// The same check as the billing notification (please-subscribe-notif.tsx).
export function reportSubscriptionWarning() {
  const { stripePlan, stripePlanEffective } = (IdentityStore.identity() || {}) as IIdentity;
  PreferencesUIStore.setTabWarning(
    'Subscription',
    stripePlan !== stripePlanEffective
      ? localized(`We're having trouble billing your Mailspring subscription.`)
      : null
  );
}

// What the AI page shows as an error, for the backend in use. Asked only while AI is on, since
// LocalModelStore starts listening to the main process the first time it's asked.
function aiWarning() {
  if (!AIStore.isEnabled()) return null;
  if (AIStore.backend().remote) {
    const remoteError = LocalModelStore.remoteError();
    return remoteError ? localized('The last request to OpenRouter failed: %@', remoteError) : null;
  }
  const kind = LocalModelStore.status()?.state.kind;
  if (kind === 'error') return localized(`The AI model couldn't be downloaded.`);
  if (kind === 'insufficient-disk') return localized('Not enough disk space for the AI model.');
  return null;
}

export function reportAIWarning() {
  PreferencesUIStore.setTabWarning('AI', aiWarning());
}

/** Keeps the sidebar's tab marks current until what it returns is disposed of. */
export function watchTabWarnings(): { dispose: () => void }[] {
  reportShortcutsWarning();
  reportMailRulesWarning();
  reportSubscriptionWarning();
  reportAIWarning();
  return [
    AppEnv.keymaps.onDidReloadKeymap(reportShortcutsWarning),
    { dispose: MailRulesStore.listen(reportMailRulesWarning) },
    { dispose: IdentityStore.listen(reportSubscriptionWarning) },
    { dispose: AIStore.listen(reportAIWarning) },
    { dispose: LocalModelStore.listen(reportAIWarning) },
  ];
}
