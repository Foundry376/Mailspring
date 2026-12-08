import { localized, MailRulesStore, PreferencesUIStore } from 'mailspring-exports';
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

/** Keeps the sidebar's tab marks current until what it returns is disposed of. */
export function watchTabWarnings(): { dispose: () => void }[] {
  reportShortcutsWarning();
  reportMailRulesWarning();
  return [
    AppEnv.keymaps.onDidReloadKeymap(reportShortcutsWarning),
    { dispose: MailRulesStore.listen(reportMailRulesWarning) },
  ];
}
