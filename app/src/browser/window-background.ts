import { nativeTheme } from 'electron';
import type Config from '../config';

// Mirrors the constants in theme-manager.ts, which is a renderer module and cannot be
// imported from the main process.
const AUTOMATIC_THEME_NAME = 'ui-automatic';
const LIGHT_THEME_NAME = 'ui-light';
const DARK_THEME_NAME = 'ui-dark';

// `@background-primary` in ui-dark, for the first launch. Other themes' colors are known once
// they have loaded.
const DEFAULT_BACKGROUNDS = { [DARK_THEME_NAME]: '#161616' };

/**
 * The color a new window shows until its page renders. Themes define their colors in LESS, which
 * only the renderer compiles, so this is the color ThemeManager saved the last time the theme
 * loaded.
 */
export function initialWindowBackground(config: Pick<Config, 'get'>): string {
  let theme = config.get('core.theme') || AUTOMATIC_THEME_NAME;
  if (theme === AUTOMATIC_THEME_NAME) {
    theme = nativeTheme.shouldUseDarkColors
      ? config.get('core.appearance.darkThemeName') || DARK_THEME_NAME
      : config.get('core.appearance.lightThemeName') || LIGHT_THEME_NAME;
  }
  const saved = config.get('core.appearance.windowBackgrounds') || {};
  return saved[theme] || DEFAULT_BACKGROUNDS[theme] || '#fff';
}
