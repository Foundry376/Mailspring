import {
  localized,
  IdentityStore,
  IIdentity,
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

/** Keeps the sidebar's tab marks current until what it returns is disposed of. */
export function watchTabWarnings(): { dispose: () => void }[] {
  reportShortcutsWarning();
  reportMailRulesWarning();
  reportSubscriptionWarning();
  return [
    AppEnv.keymaps.onDidReloadKeymap(reportShortcutsWarning),
    { dispose: MailRulesStore.listen(reportMailRulesWarning) },
    { dispose: IdentityStore.listen(reportSubscriptionWarning) },
  ];
}
