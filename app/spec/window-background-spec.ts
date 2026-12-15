import { initialWindowBackground } from '../src/browser/window-background';

describe('initialWindowBackground', () => {
  const background = (settings: Record<string, unknown>) =>
    initialWindowBackground({ get: (keyPath: string) => settings[keyPath] } as any);

  it('uses the color saved for the selected theme', () => {
    const windowBackgrounds = { 'ui-dark': 'rgb(1, 1, 1)', 'my.theme': 'rgb(2, 2, 2)' };
    expect(
      background({
        'core.theme': 'my.theme',
        'core.appearance.windowBackgrounds': windowBackgrounds,
      })
    ).toBe('rgb(2, 2, 2)');
  });

  it('is dark for ui-dark and white for other themes before their first load', () => {
    expect(background({ 'core.theme': 'ui-dark' })).toBe('#161616');
    expect(background({ 'core.theme': 'ui-taiga' })).toBe('#fff');
  });
});

describe('ThemeManager.saveWindowBackground', () => {
  it("saves the theme's background under the theme's name", () => {
    spyOn(AppEnv.config, 'get').andReturn(undefined);
    spyOn(AppEnv.config, 'set');
    const name = AppEnv.themes.getActiveTheme().name;
    (AppEnv.config.set as any).reset();
    AppEnv.themes.saveWindowBackground();
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.appearance.windowBackgrounds', {
      [name]: 'rgb(255, 255, 255)',
    });
  });
});
