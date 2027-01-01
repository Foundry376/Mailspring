import fs from 'fs';
import os from 'os';
import path from 'path';
import { ipcRenderer } from 'electron';
import { enginesIncludeMailspring } from '../src/package';
import PackageManager from '../src/package-manager';
import ThemeManager from '../src/theme-manager';

const { resourcePath } = AppEnv.getLoadSettings();

describe('package load failures', () => {
  let configDirPath: string;
  let packages: PackageManager;
  let themes: ThemeManager;
  let bodyClassName: string;
  let config: { [key: string]: any };

  const writePackage = (name: string, json: object, files: { [file: string]: string } = {}) => {
    const all = {
      'package.json': JSON.stringify({ name, main: './main', ...json }),
      'main.js': 'module.exports = { activate() {}, deactivate() {} };',
      ...files,
    };
    for (const [file, content] of Object.entries(all)) {
      const filePath = path.join(configDirPath, 'packages', name, file);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content);
    }
  };

  const load = () => {
    packages = new PackageManager({
      configDirPath,
      resourcePath,
      devMode: false,
      safeMode: false,
      specMode: false,
    });
    themes = new ThemeManager({
      packageManager: packages,
      configDirPath,
      resourcePath,
      safeMode: false,
    });
    (AppEnv as any).themes = themes;
  };

  const errorsSent = (channel: string) =>
    (ipcRenderer.send as jasmine.Spy).calls
      .filter((c) => c.args[0] === channel)
      .map((c) => c.args[1]);

  const originalThemes = AppEnv.themes;

  beforeEach(() => {
    configDirPath = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-packages-'));
    fs.mkdirSync(path.join(configDirPath, 'compile-cache'));
    bodyClassName = document.body.className;
    config = { 'core.theme': 'ui-light' };
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => config[key]);
    spyOn(AppEnv.config, 'onDidChange').andReturn({ dispose: () => {} });
    spyOn(ipcRenderer, 'on');
    spyOn(ipcRenderer, 'send');
    spyOn(console, 'error');
  });

  afterEach(() => {
    (themes as any)?.activeThemePackage?.disposeResources();
    (themes as any)?._themeStylesWatcher?.close();
    Object.values(packages?.active || {}).forEach((pkg) => pkg.disposeResources());
    (AppEnv as any).themes = originalThemes;
    document.body.className = bodyClassName;
    fs.rmSync(configDirPath, { recursive: true, force: true });
  });

  describe('packages that take the name of a built-in one', () => {
    it('skips them', () => {
      writePackage('ui-light', { theme: 'ui' });
      load();

      expect(packages.isBuiltIn(packages.getPackageNamed('ui-light'))).toBe(true);
    });

    it('does not install them', () => {
      load();
      const source = path.join(configDirPath, 'download');
      fs.mkdirSync(source);
      fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ name: 'ui-light' }));
      const callback = jasmine.createSpy('callback');
      packages.installPackageFromPath(source, callback);

      expect(callback.calls[0].args[0].message).toContain('already includes');
      expect(fs.existsSync(path.join(configDirPath, 'packages', 'ui-light'))).toBe(false);
    });
  });

  describe('themes', () => {
    const THROWS_ON_IMPORT = { 'main.js': `throw new Error('boom');` };

    it('falls back to the base theme and names the theme that threw', () => {
      writePackage('broken', { theme: 'ui', displayName: 'Broken Theme' }, THROWS_ON_IMPORT);
      config['core.theme'] = 'broken';
      load();
      themes.activateThemePackage();

      expect(themes.getActiveTheme().name).toEqual('ui-light');
      expect(document.body.classList.contains('theme-broken')).toBe(false);
      expect(themes.getImportPaths().some((p) => p.includes('broken'))).toBe(false);
      const [error] = errorsSent('encountered-theme-error');
      expect(error.name).toEqual('broken');
      expect(error.message).toContain('Broken Theme');
      expect(error.detail).toContain('boom');
    });

    it('tries a failed theme again when the theme settings change', () => {
      writePackage('broken', { theme: 'ui' }, THROWS_ON_IMPORT);
      config['core.theme'] = 'broken';
      load();
      themes.activateThemePackage();
      writePackage('broken', { theme: 'ui' });
      themes.updateThemePackageAndRecomputeLESS();

      expect(themes.getActiveTheme().name).toEqual('broken');
      expect(errorsSent('encountered-theme-error').length).toBe(1);
    });

    it('leaves a theme that cannot deactivate', () => {
      writePackage('stuck', { theme: 'ui' }, { 'main.js': 'exports.activate = () => {};' });
      config['core.theme'] = 'stuck';
      load();
      themes.activateThemePackage();
      config['core.theme'] = 'ui-light';
      themes.activateThemePackage();

      expect(document.body.classList.contains('theme-stuck')).toBe(false);
      expect(errorsSent('encountered-theme-error')).toEqual([]);
    });
  });

  describe('plugins', () => {
    it('activates a plugin that declares no engines', () => {
      writePackage('no-engines', {});
      load();

      expect(packages.activatePackage(packages.getPackageNamed('no-engines'))).toBe(undefined);
      expect(packages.isPackageActive('no-engines')).toBe(true);
    });

    it('only rejects engines that name something other than Mailspring', () => {
      expect(enginesIncludeMailspring(undefined)).toBe(true);
      expect(enginesIncludeMailspring({})).toBe(true);
      expect(enginesIncludeMailspring({ mailspring: '*', node: '*' })).toBe(true);
      expect(enginesIncludeMailspring({ nylas: '*' })).toBe(false);
    });

    it('names the plugin that threw and activates the ones after it', () => {
      writePackage('a-broken', { syncInit: true }, { 'main.js': 'throw null;' });
      writePackage('b-working', { syncInit: true });
      load();
      packages.available = {
        'a-broken': packages.getPackageNamed('a-broken'),
        'b-working': packages.getPackageNamed('b-working'),
      };
      packages.activatePackages('default');

      expect(packages.isPackageActive('a-broken')).toBe(false);
      expect(packages.isPackageActive('b-working')).toBe(true);
      expect(errorsSent('encountered-plugin-error').map((e) => e.name)).toEqual(['a-broken']);
    });

    it('says where a plugin is when it was installed but failed to load', () => {
      load();
      const source = path.join(configDirPath, 'download');
      fs.mkdirSync(source);
      fs.writeFileSync(
        path.join(source, 'package.json'),
        JSON.stringify({ name: 'new-broken', main: './main' })
      );
      fs.writeFileSync(path.join(source, 'main.js'), `throw new Error('boom');`);
      const callback = jasmine.createSpy('callback');
      packages.installPackageFromPath(source, callback);

      const [error, name] = callback.calls[0].args;
      const installedPath = path.join(configDirPath, 'packages', 'new-broken');
      expect(name).toEqual('new-broken');
      expect(error.message).toContain('boom');
      expect(error.message).toContain(installedPath);
      expect(fs.existsSync(installedPath)).toBe(true);
    });
  });

  describe('stylesheets', () => {
    const activatePluginWithLess = (less: string) => {
      writePackage('styled', {}, { 'styles/index.less': less });
      load();
      packages.activatePackage(packages.getPackageNamed('styled'));
    };

    it('blames the plugin when its stylesheet is broken', () => {
      activatePluginWithLess('@import "ui-variables"; .a { color: @not-a-variable; }');

      expect(errorsSent('encountered-plugin-error').map((e) => e.name)).toEqual(['styled']);
      expect(errorsSent('encountered-theme-error')).toEqual([]);
    });

    it('blames the theme when the stylesheet compiles with the base theme', () => {
      writePackage('sparse', { theme: 'ui' }, { 'styles/ui-variables.less': '@unrelated: red;' });
      config['core.theme'] = 'sparse';
      activatePluginWithLess('@import "ui-variables"; .a { color: @text-color; }');

      expect(errorsSent('encountered-plugin-error')).toEqual([]);
      expect(errorsSent('encountered-theme-error')[0].message).toContain('sparse');
    });
  });
});
