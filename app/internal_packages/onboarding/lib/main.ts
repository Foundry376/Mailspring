import { SystemStartService, WorkspaceStore, ComponentRegistry } from 'mailspring-exports';
import OnboardingRoot from './onboarding-root';
import { WHATS_NEW_RELEASE, WHATS_NEW_SEEN_KEY } from '../../whats-new/lib/release';

export function activate() {
  WorkspaceStore.defineSheet('Main', { root: true }, { list: ['Center'] });

  AppEnv.themes.forceBaseTheme();

  ComponentRegistry.register(OnboardingRoot, {
    location: WorkspaceStore.Location.Center,
  });

  const accounts = AppEnv.config.get('accounts') || [];

  if (accounts.length === 0) {
    // A new install has nothing new to announce: only people who update see What's New.
    AppEnv.config.set(WHATS_NEW_SEEN_KEY, WHATS_NEW_RELEASE);

    const startService = new SystemStartService();
    startService.checkAvailability().then((available) => {
      if (!available) {
        return;
      }
      startService.doesLaunchOnSystemStart().then((launchesOnStart) => {
        if (!launchesOnStart) {
          startService.configureToLaunchOnSystemStart();
        }
      });
    });
  }
}

export function deactivate() {}

export function serialize() {}
