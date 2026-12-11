import React from 'react';
import ReactDOM from 'react-dom';
import classnames from 'classnames';
import fs from 'fs';
import path from 'path';

import { EventedIFrame, SVGIcons } from 'mailspring-component-kit';
import { localized } from 'mailspring-exports';
import Package from '../../../../../src/package';
import LessCompileCache from '../../../../../src/compile-cache-less';

interface ThemeOptionProps {
  theme: Package;
  active: boolean;
  followsSystem: boolean;
  isLightTheme: boolean;
  isDarkTheme: boolean;
  onSelect: () => void;
  onSetLightTheme: () => void;
  onSetDarkTheme: () => void;
}

class ThemeOption extends React.Component<ThemeOptionProps> {
  lessCache = null;
  _iframeComponent: EventedIFrame;

  componentDidMount() {
    this._writeContent();
  }

  _getImportPaths() {
    return [
      ...new Set([
        this.props.theme.getStylesheetsPath(),
        AppEnv.themes.getBaseTheme().getStylesheetsPath(),
      ]),
    ];
  }

  _loadStylesheet(stylesheetPath) {
    if (path.extname(stylesheetPath) === '.less') {
      return this._loadLessStylesheet(stylesheetPath);
    }
    return fs.readFileSync(stylesheetPath, 'utf8');
  }

  _loadLessStylesheet(lessStylesheetPath) {
    const { configDirPath, resourcePath } = AppEnv.getLoadSettings();
    if (this.lessCache) {
      this.lessCache.setImportPaths(this._getImportPaths());
    } else {
      const importPaths = this._getImportPaths();
      this.lessCache = new LessCompileCache({ configDirPath, resourcePath, importPaths });
    }
    const themeVarPath = path.relative(
      `${resourcePath}/internal_packages/preferences/preview-styles`,
      this.props.theme.getStylesheetsPath()
    );
    let varImports = `@import "base/ui-variables";`;
    if (fs.existsSync(`${this.props.theme.getStylesheetsPath()}/ui-variables.less`)) {
      varImports += `@import "${themeVarPath}/ui-variables";`;
    }
    if (fs.existsSync(`${this.props.theme.getStylesheetsPath()}/theme-colors.less`)) {
      varImports += `@import "${themeVarPath}/theme-colors";`;
    }
    const less = fs.readFileSync(lessStylesheetPath, 'utf8');
    return this.lessCache.cssForFile(lessStylesheetPath, [varImports, less].join('\n'));
  }

  // The app sets --system-accent on its own root, and most themes' accent falls back to it.
  _systemAccentCSS() {
    const rootStyle = getComputedStyle(document.documentElement);
    const declarations = ['--system-accent', '--system-accent-dark']
      .map((name) => [name, rootStyle.getPropertyValue(name).trim()])
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}: ${value};`);
    return `:root { ${declarations.join(' ')} }`;
  }

  _writeContent() {
    const doc = (ReactDOM.findDOMNode(this._iframeComponent) as HTMLIFrameElement).contentDocument;
    if (!doc) return;

    const { resourcePath } = AppEnv.getLoadSettings();
    const css = this._loadStylesheet(
      `${resourcePath}/internal_packages/preferences/preview-styles/theme-option.less`
    );
    const html = `<!DOCTYPE html>
                  <style>${this._systemAccentCSS()}</style>
                  <style>${css}</style>
                  <body>
                    <div class="window">
                      <div class="toolbar"></div>
                      <div class="sidebar"></div>
                      <div class="selection"></div>
                      <div class="line line-1"></div>
                      <div class="line line-2"></div>
                    </div>
                  </body>`;

    doc.open();
    doc.write(html);
    doc.close();
  }

  _onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.props.onSelect();
    }
  };

  _renderBadges() {
    const { isLightTheme, isDarkTheme } = this.props;
    if (!isLightTheme && !isDarkTheme) return null;
    return (
      <span className="theme-option-badges">
        {isLightTheme && (
          <span className="theme-option-badge">
            <SVGIcons.Sun size={12} strokeWidth={2} />
          </span>
        )}
        {isDarkTheme && (
          <span className="theme-option-badge">
            <SVGIcons.Moon size={12} strokeWidth={2} />
          </span>
        )}
      </span>
    );
  }

  _renderUseWhen() {
    const { theme, isLightTheme, isDarkTheme, onSetLightTheme, onSetDarkTheme } = this.props;
    return (
      <span className="theme-option-use-when">
        <button
          className={classnames({ active: isLightTheme })}
          title={localized('Use when light')}
          aria-label={localized('Use %@ when light', theme.displayName)}
          aria-pressed={isLightTheme}
          onClick={onSetLightTheme}
        >
          <SVGIcons.Sun size={12} strokeWidth={2} />
        </button>
        <button
          className={classnames({ active: isDarkTheme })}
          title={localized('Use when dark')}
          aria-label={localized('Use %@ when dark', theme.displayName)}
          aria-pressed={isDarkTheme}
          onClick={onSetDarkTheme}
        >
          <SVGIcons.Moon size={12} strokeWidth={2} />
        </button>
      </span>
    );
  }

  render() {
    const { theme, active, followsSystem, onSelect } = this.props;
    // While themes follow the system, the sun and moon buttons are the only controls.
    const tileProps = followsSystem
      ? {}
      : {
          role: 'button',
          tabIndex: -1,
          'aria-pressed': active,
          'aria-label': theme.displayName,
          onClick: onSelect,
          onKeyDown: this._onKeyDown,
        };
    return (
      <div className={classnames('theme-option', { active })} {...tileProps}>
        <span className="theme-option-preview">
          <span className="theme-option-frame">
            <EventedIFrame
              ref={(cm) => {
                this._iframeComponent = cm;
              }}
              frameBorder="0"
            />
          </span>
          {followsSystem && this._renderBadges()}
          {followsSystem && this._renderUseWhen()}
        </span>
        <div className="theme-option-name">{theme.displayName}</div>
      </div>
    );
  }
}

export default ThemeOption;
