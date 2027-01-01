import { ipcRenderer } from 'electron';
import { Emitter, Disposable } from 'event-kit';
import path from 'path';
import fs from 'fs';
import { localized } from './intl';
import LessCompileCache from './compile-cache-less';
import Package from './package';
import PackageManager from './package-manager';

const CONFIG_THEME_KEY = 'core.theme';
const CONFIG_USE_SYSTEM_ACCENT_KEY = 'core.appearance.useSystemAccent';
const CONFIG_LIGHT_THEME_KEY = 'core.appearance.lightThemeName';
const CONFIG_DARK_THEME_KEY = 'core.appearance.darkThemeName';
const CONFIG_WINDOW_BACKGROUNDS_KEY = 'core.appearance.windowBackgrounds';
const SYSTEM_ACCENT_SOURCE_PATH = 'system-accent:dynamic';
export const AUTOMATIC_THEME_NAME = 'ui-automatic';
export const LIGHT_THEME_NAME = 'ui-light';
export const DARK_THEME_NAME = 'ui-dark';

/**
 * True when CSS `contrast-color()` picks white text for `color`, which accepts any CSS color
 * syntax (`oklch()`, `color-mix()`...). Used to classify themes, which only declare their
 * colors as LESS variables. Transparent counts as light, though `contrast-color()` calls it
 * dark: it's what a theme whose LESS failed to compile reports.
 */
export function isDarkColor(color: string) {
  if (color === 'transparent' || /^rgba\(.*, 0\)$/.test(color)) return false;
  const probe = document.createElement('div');
  probe.style.color = `contrast-color(${color})`;
  document.body.appendChild(probe);
  const dark = window.getComputedStyle(probe).color === 'rgb(255, 255, 255)';
  probe.remove();
  return dark;
}

// WCAG 2's minimum for UI components and large text. The macOS blue, purple, pink and red
// accents already meet it with white, and stay as the OS draws them.
const MIN_WHITE_ON_ACCENT_CONTRAST = 3;

function contrastWithWhite(rgb: number[]) {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/**
 * The system accent `color` (#rrggbb), darkened just enough for white text on it to reach
 * 3:1. Themes draw white text and icons on the accent, and the macOS yellow, orange, green and
 * light graphite accents are too light for it (white on yellow #ffc600 is 1.6:1).
 */
export function readableSystemAccent(color: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const rgb = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16));
  let shade = rgb;
  for (let scale = 1; scale > 0; scale -= 0.01) {
    shade = rgb.map((c) => Math.round(c * scale));
    if (contrastWithWhite(shade) >= MIN_WHITE_ON_ACCENT_CONTRAST) break;
  }
  return `#${shade.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function buildSystemAccentCSS(systemColor: string): string {
  const color = readableSystemAccent(systemColor);
  return `:root {
  --system-accent: ${color};
  --system-accent-dark: color-mix(in srgb, ${color}, black 10%);
}`;
}

/**
 * The ThemeManager observes the user's theme selection and ensures that
 * LESS stylesheets in packages are compiled to CSS with the theme's
 * variables in the @import path. When the theme changes, the ThemeManager
 * empties it's LESSCache and rebuilds all less stylesheets against the
 * new theme.
 *
 * This class is loosely based on Atom's Theme Manager but:
 *  - Only one theme is active at a time and always overrides ui-light
 *  - Theme packages are never "activated" by the package manager,
 *    they are only placed in the LESS import path.
 *  - ThemeManager directly updates <style> tags when recompiling LESS.
 */
export default class ThemeManager {
  private activeThemePackage: Package | null = null;
  private failedThemes = new Set<Package>();
  private reportedThemeError = false;
  private baseThemeOnly = false;
  private emitter = new Emitter();
  private styleSheetDisposablesBySourcePath = {};
  private lessCache: LessCompileCache;
  private packageManager: PackageManager;
  private configDirPath: string;
  private resourcePath: string;
  private safeMode: boolean;

  private themeValueCache: { emailTextColor?: string; isDark?: boolean } = {};

  private _systemAccentColor: string | null = null;
  private _systemAccentDisposable: Disposable | null = null;
  private _systemDarkMode = false;

  private _themeStylesWatcher: fs.FSWatcher | null = null;
  private _themeStylesReloadTimer: ReturnType<typeof setTimeout> | null = null;

  constructor({ packageManager, resourcePath, configDirPath, safeMode }) {
    this.packageManager = packageManager;
    this.resourcePath = resourcePath;
    this.configDirPath = configDirPath;
    this.safeMode = safeMode;

    // Prime the system dark-mode state synchronously so the initial theme
    // resolution in activateThemePackage() picks the right light/dark variant
    // without a flash of the wrong theme.
    this._systemDarkMode = !!ipcRenderer.sendSync('get-system-dark-mode-sync');

    this.lessCache = new LessCompileCache({
      configDirPath: this.configDirPath,
      resourcePath: this.resourcePath,
      importPaths: this.getImportPaths(),
    });

    AppEnv.config.onDidChange(CONFIG_THEME_KEY, () => this.updateThemePackageAndRecomputeLESS());
    AppEnv.config.onDidChange(CONFIG_USE_SYSTEM_ACCENT_KEY, () => this.applySystemAccent());
    AppEnv.config.onDidChange(CONFIG_LIGHT_THEME_KEY, () => {
      if (this.isAutomaticModeSelected()) this.updateThemePackageAndRecomputeLESS();
    });
    AppEnv.config.onDidChange(CONFIG_DARK_THEME_KEY, () => {
      if (this.isAutomaticModeSelected()) this.updateThemePackageAndRecomputeLESS();
    });

    ipcRenderer.on('system-accent-color-changed', (_event, color: string | null) => {
      this._systemAccentColor = color;
      this.applySystemAccent();
    });
    ipcRenderer.invoke('get-system-accent-color').then((color: string | null) => {
      this._systemAccentColor = color;
      this.applySystemAccent();
    });

    ipcRenderer.on('system-dark-mode-changed', (_event, darkMode: boolean) => {
      this._systemDarkMode = !!darkMode;
      if (this.isAutomaticModeSelected()) {
        this.updateThemePackageAndRecomputeLESS();
      }
    });
  }

  // New users (no `core.theme` saved in config) default to automatic mode so
  // the app follows their OS appearance. Existing users keep whatever they set.
  // In spec/safe mode we fall back to the concrete light theme so headless
  // test environments don't follow the auto-resolution path (which depends on
  // packages like ui-dark/ui-automatic not being present in the spec fixtures).
  private getConfiguredThemeName(): string {
    const configured = AppEnv.config.get(CONFIG_THEME_KEY);
    if (configured) return configured;
    if (this.safeMode || AppEnv.inSpecMode()) return LIGHT_THEME_NAME;
    return AUTOMATIC_THEME_NAME;
  }

  private isAutomaticModeSelected() {
    return !this.baseThemeOnly && this.getConfiguredThemeName() === AUTOMATIC_THEME_NAME;
  }

  // Called from the onboarding window to disable any custom theme
  forceBaseTheme() {
    this.baseThemeOnly = true;
    this.updateThemePackageAndRecomputeLESS();
  }

  updateThemePackageAndRecomputeLESS() {
    this.failedThemes.clear();
    this.reportedThemeError = false;
    this.activateThemePackage();

    // reload all stylesheets attached to the dom
    for (const styleEl of Array.from(document.head.querySelectorAll('[source-path]'))) {
      if ((styleEl as any).sourcePath.endsWith('.less')) {
        styleEl.textContent = this.cssContentsOfStylesheet((styleEl as any).sourcePath);
      }
    }
    this.themeValueCache = {};
    this.saveWindowBackground();
    this.emitter.emit('did-change-active-themes');
  }

  reloadCoreStyles() {
    console.log('Reloading /static and /internal_packages to incorporate LESS changes');
    const reloadStylesIn = (folder: string) => {
      (fs.readdirSync(folder, { recursive: true }) as string[])
        .map((f) => path.join(folder, f))
        .filter((stylePath) => stylePath.endsWith('.less'))
        .forEach((stylePath) => {
          const styleEl = document.head.querySelector(`[source-path="${stylePath}"]`);
          if (styleEl) styleEl.textContent = this.cssContentsOfStylesheet(stylePath);
        });
    };
    reloadStylesIn(`${this.resourcePath}/static`);
    reloadStylesIn(`${this.resourcePath}/internal_packages`);
  }

  // Essential: Invoke `callback` when style sheet changes associated with
  // updating the list of active themes have completed.
  //
  // * `callback` {Function}
  //
  onDidChangeActiveThemes(callback) {
    return this.emitter.on('did-change-active-themes', callback);
  }

  getBaseTheme() {
    return this.packageManager.getPackageNamed('ui-light');
  }

  getActiveTheme() {
    if (this.baseThemeOnly) {
      return this.getBaseTheme();
    }
    let name = this.getConfiguredThemeName();
    if (name === AUTOMATIC_THEME_NAME) {
      name = this._systemDarkMode
        ? this.getConfiguredDarkThemeName()
        : this.getConfiguredLightThemeName();
    }
    const theme = this.packageManager.getPackageNamed(name);
    return theme && !this.failedThemes.has(theme) ? theme : this.getBaseTheme();
  }

  getConfiguredLightThemeName(): string {
    return AppEnv.config.get(CONFIG_LIGHT_THEME_KEY) || LIGHT_THEME_NAME;
  }

  getConfiguredDarkThemeName(): string {
    return AppEnv.config.get(CONFIG_DARK_THEME_KEY) || DARK_THEME_NAME;
  }

  setLightTheme(packageName: string) {
    AppEnv.config.set(CONFIG_LIGHT_THEME_KEY, packageName);
  }

  setDarkTheme(packageName: string) {
    AppEnv.config.set(CONFIG_DARK_THEME_KEY, packageName);
  }

  // Returns the theme the user selected, which may be "ui-automatic" (unresolved).
  getActiveThemeSetting() {
    if (this.baseThemeOnly) {
      return this.getBaseTheme();
    }
    return (
      this.packageManager.getPackageNamed(this.getConfiguredThemeName()) || this.getBaseTheme()
    );
  }

  getAvailableThemes() {
    return this.packageManager.getAvailablePackages().filter((p) => p.isTheme());
  }

  // Set the active theme.
  //  * `packageName` {string} - the theme package to activate
  //
  setActiveTheme(packageName) {
    AppEnv.config.set(CONFIG_THEME_KEY, packageName);
    // because we're observing the config, changes will be applied
  }

  activateThemePackage() {
    if (this.activeThemePackage === this.getActiveTheme()) {
      return;
    }

    // Turn off the old active theme and enable the new theme. This
    // allows the theme to have code and random stylesheets of it's own.
    if (this.activeThemePackage) {
      try {
        this.activeThemePackage.deactivate();
      } catch (error) {
        console.error(`Theme ${this.activeThemePackage.name} failed to deactivate`, error);
      }
    }
    this.activeThemePackage = this.activateThemeOrFallBack();

    // Update the body classList to include the theme name so plugin
    // developers can alter their plugin's styles based on the theme.
    for (const cls of Array.from(document.body.classList)) {
      if (cls.startsWith('theme-')) {
        document.body.classList.remove(cls);
      }
    }
    document.body.classList.add(`theme-${this.getBaseTheme().name}`);
    document.body.classList.add(`theme-${this.getActiveTheme().name}`);

    this.themeValueCache = {};
    this.watchActiveThemeStyles();
  }

  /**
   * Themes can run code, and this runs while AppEnv is being constructed, where an exception
   * keeps the app from starting. A theme that throws is replaced by the built-in theme it
   * overrides or the base theme. Only the built-in base theme failing is fatal.
   */
  private activateThemeOrFallBack(): Package {
    const theme = this.getActiveTheme();
    this.lessCache.setImportPaths(this.getImportPaths());
    try {
      theme.activate();
      return theme;
    } catch (error) {
      theme.disposeResources();
      this.failedThemes.add(theme);
      this.packageManager.restoreBuiltIn(theme.name);
      if (this.getActiveTheme() === theme) throw error;

      console.error(`Theme ${theme.name} failed to activate`, error);
      this.reportThemeError(
        theme,
        `${error?.message || String(error)}\n\n${theme.directory}\n\n${localized(
          'Mailspring is using a built-in theme instead.'
        )}`
      );
      return this.activateThemeOrFallBack();
    }
  }

  private reportThemeError(theme: Package, detail: string) {
    // One broken theme can fail every stylesheet in the app, and the window kept ready for the
    // next popout loads the same theme as the main window.
    if (this.reportedThemeError || AppEnv.isEmptyWindow()) return;
    this.reportedThemeError = true;
    ipcRenderer.send('encountered-theme-error', {
      message: localized(`There was a problem loading the theme "%@".`, theme.displayName),
      detail,
    });
  }

  private reportStylesheetError(stylesheetPath: string, detail: string) {
    const pkg = this.packageManager.getPackageContaining(stylesheetPath);
    const isPlugin = pkg && !pkg.isTheme() && !this.packageManager.isBuiltIn(pkg);
    if (isPlugin && !this.compilesWithBaseTheme(stylesheetPath)) {
      this.packageManager.reportPluginError(pkg, detail);
    } else {
      this.reportThemeError(this.getActiveTheme(), detail);
    }
  }

  // A plugin's stylesheet can fail because the active theme lacks a variable it uses.
  private compilesWithBaseTheme(lessStylesheetPath: string) {
    try {
      new LessCompileCache({
        configDirPath: this.configDirPath,
        resourcePath: this.resourcePath,
        importPaths: [this.getBaseTheme().getStylesheetsPath()],
      }).cssForFile(lessStylesheetPath, fs.readFileSync(lessStylesheetPath, 'utf8'));
      return true;
    } catch (error) {
      return false;
    }
  }

  // Watch the active theme's stylesheets and recompile LESS when they change
  // on disk, so edits made outside the app - a theme developer iterating on a
  // theme, or an external tool regenerating one (e.g. syncing the OS color
  // palette) - appear in running windows without a restart. Packaged themes
  // live inside the app archive, which cannot change at runtime, so only
  // themes on the real filesystem are watched.
  private watchActiveThemeStyles() {
    if (this._themeStylesWatcher) {
      this._themeStylesWatcher.close();
      this._themeStylesWatcher = null;
    }
    const active = this.getActiveTheme();
    if (!active) return;

    const stylesPath = active.getStylesheetsPath();
    if (stylesPath.includes('.asar') || !fs.existsSync(stylesPath)) return;

    try {
      this._themeStylesWatcher = fs.watch(stylesPath, (_eventType, filename) => {
        if (filename && !/\.(less|css)$/.test(filename)) return;
        // Debounce: regenerating a theme rewrites several files in quick
        // succession, and one recompile covers all of them.
        if (this._themeStylesReloadTimer) clearTimeout(this._themeStylesReloadTimer);
        this._themeStylesReloadTimer = setTimeout(() => {
          this._themeStylesReloadTimer = null;
          this.updateThemePackageAndRecomputeLESS();
        }, 100);
      });
      // Deleting the watched directory emits EPERM on Windows; unhandled, it
      // would surface as an uncaught exception in every window.
      const watcher = this._themeStylesWatcher;
      watcher.on('error', (err) => {
        console.warn(`Stopped watching theme stylesheets at ${stylesPath}: ${err.message}`);
        watcher.close();
        if (this._themeStylesWatcher === watcher) this._themeStylesWatcher = null;
      });
    } catch (err) {
      console.warn(`Unable to watch theme stylesheets at ${stylesPath}: ${err.message}`);
    }
  }

  getImportPaths() {
    const paths = [this.getBaseTheme().getStylesheetsPath()];
    const active = this.getActiveTheme();
    if (active) {
      paths.unshift(active.getStylesheetsPath());
    }
    return paths;
  }

  // Writes a <style> tag setting the --system-accent CSS custom properties
  // when the user opted into system accent and the OS provided a color.
  // Otherwise removes the tag so per-theme fallbacks in LESS take over.
  applySystemAccent() {
    const enabled = AppEnv.config.get(CONFIG_USE_SYSTEM_ACCENT_KEY) !== false;
    const color = enabled ? this._systemAccentColor : null;

    if (this._systemAccentDisposable) {
      this._systemAccentDisposable.dispose();
      this._systemAccentDisposable = null;
    }
    if (color) {
      this._systemAccentDisposable = AppEnv.styles.addStyleSheet(buildSystemAccentCSS(color), {
        sourcePath: SYSTEM_ACCENT_SOURCE_PATH,
        priority: 2,
      });
    }
  }

  // Section: Private
  // ------

  requireStylesheet(stylesheetPath) {
    const sourcePath = this.resolveStylesheetPath(stylesheetPath);
    if (!sourcePath) {
      throw new Error(localized(`Could not find a file at path '%@'`, stylesheetPath));
    }
    const content = this.cssContentsOfStylesheet(sourcePath);
    this.styleSheetDisposablesBySourcePath[sourcePath] = AppEnv.styles.addStyleSheet(content, {
      priority: -1,
      sourcePath,
    });
  }

  loadStaticStylesheets() {
    this.requireStylesheet('../static/style/index');
    this.requireStylesheet('../static/style/email-frame');
    this.themeValueCache = {};
  }

  resolveStylesheetPath(stylesheetPath) {
    if (path.extname(stylesheetPath).length > 0) {
      const p = path.resolve(__dirname, stylesheetPath);
      return fs.existsSync(p) ? p : null;
    }
    for (const ext of ['css', 'less']) {
      const p = path.resolve(__dirname, `${stylesheetPath}.${ext}`);
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  cssContentsOfStylesheet(stylesheetPath) {
    const ext = path.extname(stylesheetPath);

    if (ext === '.less') {
      return this.cssContentsOfLessStylesheet(stylesheetPath);
    } else if (ext === '.css') {
      return fs.readFileSync(stylesheetPath, 'utf8');
    } else {
      throw new Error(
        localized(`Mailspring does not support stylesheets with the extension: %@`, ext)
      );
    }
  }

  cssContentsOfLessStylesheet(lessStylesheetPath) {
    try {
      const less = fs.readFileSync(lessStylesheetPath, 'utf8').toString();
      return this.lessCache.cssForFile(lessStylesheetPath, less);
    } catch (error) {
      let message = `Error loading Less stylesheet: ${lessStylesheetPath}`;
      let detail = error.message;

      if (error.line !== undefined) {
        message = `Error compiling Less stylesheet: ${lessStylesheetPath}`;
        detail = `Line number: ${error.line}\n${error.message}`;
      }
      console.error(message, { detail, dismissable: true });
      console.error(detail);

      this.reportStylesheetError(lessStylesheetPath, `${message}\n${detail}`);

      return '';
    }
  }

  // Helpers for theme values

  // `@background-primary` only exists in LESS, so read it back from an element styled with it.
  private getBackgroundColor() {
    const probe = document.createElement('mailspring-workspace');
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const color = window.getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }

  isActiveThemeDark() {
    if (this.themeValueCache.isDark === undefined) {
      this.themeValueCache.isDark = isDarkColor(this.getBackgroundColor());
    }
    return this.themeValueCache.isDark;
  }

  /**
   * Gives this window the theme's background, and saves it for windows created later to show
   * before they render (see browser/window-background.ts).
   */
  saveWindowBackground() {
    const color = this.getBackgroundColor();
    // Electron can't parse `oklch()` and the like, and a theme that failed to compile is
    // transparent `rgba()`.
    if (!color.startsWith('rgb(')) return;
    ipcRenderer.send('call-window-method', 'setBackgroundColor', color);

    const { name } = this.getActiveTheme();
    const saved = AppEnv.config.get(CONFIG_WINDOW_BACKGROUNDS_KEY) || {};
    if (saved[name] !== color) {
      AppEnv.config.set(CONFIG_WINDOW_BACKGROUNDS_KEY, { ...saved, [name]: color });
    }
  }

  getEmailTextColor() {
    if (!this.themeValueCache.emailTextColor) {
      // Quite surprising that Chrome is cool with this...
      const innerBodyEl = document.createElement('body');
      const wrapEl = document.createElement('span');
      wrapEl.className = 'ignore-in-parent-frame';
      wrapEl.appendChild(innerBodyEl);
      document.body.appendChild(wrapEl);

      const style = window.getComputedStyle(innerBodyEl);
      this.themeValueCache.emailTextColor = style.getPropertyValue('color');
      wrapEl.remove();
    }
    return this.themeValueCache.emailTextColor;
  }
}
