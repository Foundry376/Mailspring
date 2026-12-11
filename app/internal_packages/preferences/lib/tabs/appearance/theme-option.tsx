import React from 'react';
import ReactDOM from 'react-dom';
import classnames from 'classnames';
import fs from 'fs';
import path from 'path';

import { EventedIFrame } from 'mailspring-component-kit';
import Package from '../../../../../src/package';
import LessCompileCache from '../../../../../src/compile-cache-less';

interface ThemeOptionProps {
  theme: Package;
  active: boolean;
  onSelect: () => void;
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

  render() {
    const { theme, active, onSelect } = this.props;
    return (
      <div className={classnames('theme-option', { active })} onMouseDown={onSelect}>
        <span className="theme-option-frame">
          <EventedIFrame
            ref={(cm) => {
              this._iframeComponent = cm;
            }}
            frameBorder="0"
          />
        </span>
        <div className="theme-option-name">{theme.displayName}</div>
      </div>
    );
  }
}

export default ThemeOption;
