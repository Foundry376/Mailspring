import { AccountStore } from 'mailspring-exports';

import PreferencesAppearance from '../lib/tabs/preferences-appearance';

describe('PreferencesAppearance', function () {
  let answer: string;
  let page: PreferencesAppearance;

  const restored = () => (AppEnv.config.unset as any).calls.map(({ args }) => args[0]);

  beforeEach(function () {
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
      (_win, { buttons }) => buttons.indexOf(answer)
    );
    spyOn(AppEnv.config, 'unset');
    spyOn(AppEnv.commands, 'dispatch');
    page = new PreferencesAppearance({ config: AppEnv.config, configSchema: {} } as any);
  });

  describe('Restore Defaults', function () {
    it('restores layout, theme, interface scale and tray, and leaves the rest', function () {
      spyOn(AccountStore, 'accounts').andReturn([{ provider: 'imap' }]);
      answer = 'Restore';
      page._onRestoreDefaults();

      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('navigation:split-mode-off');
      expect(restored().sort()).toEqual([
        'core.appearance.darkThemeName',
        'core.appearance.lightThemeName',
        'core.theme',
        'core.workspace.interfaceZoom',
        'core.workspace.trayIconStyle',
        'core.workspace.traySystemTheme',
      ]);
    });

    it('gives a first Gmail account the single list setup gives it', function () {
      spyOn(AccountStore, 'accounts').andReturn([{ provider: 'gmail' }, { provider: 'imap' }]);
      answer = 'Restore';
      page._onRestoreDefaults();
      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('navigation:list-mode-off');
    });

    it('changes nothing if you cancel', function () {
      answer = 'Cancel';
      page._onRestoreDefaults();
      expect(AppEnv.config.unset).not.toHaveBeenCalled();
      expect(AppEnv.commands.dispatch).not.toHaveBeenCalled();
    });
  });
});
