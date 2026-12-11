import React from 'react';
import { shell } from 'electron';

import { SettingsGroup, SettingsRow, SVGIcons, Switch } from 'mailspring-component-kit';
import { localized, localizedReactFragment } from 'mailspring-exports';
import {
  AUTOMATIC_THEME_NAME,
  LIGHT_THEME_NAME,
  DARK_THEME_NAME,
} from '../../../../../src/theme-manager';
import ThemeOption, { toSelector } from './theme-option';
import { Disposable } from 'event-kit';

const THEME_STARTER_URL = 'https://github.com/Foundry376/Mailspring-Theme-Starter';

// Sort order for built-in themes; community themes not in this list sort last.
const INTERNAL_THEME_ORDER = [
  'ui-less-is-more',
  'ui-ubuntu',
  'ui-taiga',
  'ui-darkside',
  DARK_THEME_NAME,
  LIGHT_THEME_NAME,
  AUTOMATIC_THEME_NAME,
];

function sortThemes<T extends { name: string }>(themes: T[]): T[] {
  return [...themes].sort(
    (a, b) => (INTERNAL_THEME_ORDER.indexOf(a.name) - INTERNAL_THEME_ORDER.indexOf(b.name)) * -1
  );
}

class ThemePicker extends React.Component<
  Record<string, unknown>,
  { themes: any[]; activeTheme: string; lightTheme: string; darkTheme: string }
> {
  static displayName = 'ThemePicker';

  themes = AppEnv.themes;
  disposable?: Disposable;

  constructor(props) {
    super(props);
    this.state = this._getState();
  }

  componentDidMount() {
    this.disposable = this.themes.onDidChangeActiveThemes(() => {
      this.setState(this._getState());
    });
  }

  componentWillUnmount() {
    this.disposable.dispose();
  }

  _getState() {
    return {
      themes: this.themes.getAvailableThemes(),
      activeTheme: this.themes.getActiveThemeSetting().name,
      lightTheme: this.themes.getConfiguredLightThemeName(),
      darkTheme: this.themes.getConfiguredDarkThemeName(),
    };
  }

  _setActiveTheme(theme: string) {
    const prevActiveTheme = this.state.activeTheme;
    this.themes.setActiveTheme(theme);
    this._rewriteIFrame(prevActiveTheme, theme);
  }

  _setLightTheme(themeName: string) {
    this.themes.setLightTheme(themeName);
    this.setState({ lightTheme: themeName });
  }

  _setDarkTheme(themeName: string) {
    this.themes.setDarkTheme(themeName);
    this.setState({ darkTheme: themeName });
  }

  _rewriteIFrame(prevActiveTheme: string, activeTheme: string) {
    const activeFrame = document.querySelector(`.${toSelector(activeTheme)}`) as HTMLIFrameElement;
    const prevActiveFrame = document.querySelector(
      `.${toSelector(prevActiveTheme)}`
    ) as HTMLIFrameElement;

    if (prevActiveFrame) {
      const prevActiveDoc = prevActiveFrame.contentDocument;
      const prevActiveElement = prevActiveDoc.querySelector('.theme-option.active-true');
      if (prevActiveElement) prevActiveElement.className = 'theme-option active-false';
    }

    if (activeFrame) {
      const activeDoc = activeFrame.contentDocument;
      const activeElement = activeDoc.querySelector('.theme-option.active-false');
      if (activeElement) activeElement.className = 'theme-option active-true';
    }
  }

  _followsSystem() {
    return this.state.activeTheme === AUTOMATIC_THEME_NAME;
  }

  // Turning it off keeps the theme on screen: whichever one the system's mode picked.
  _onToggleFollowSystem = () => {
    this._setActiveTheme(
      this._followsSystem() ? this.themes.getActiveTheme().name : AUTOMATIC_THEME_NAME
    );
  };

  _onSelectTheme(theme: string) {
    if (this._followsSystem()) return;
    this._setActiveTheme(theme);
  }

  _renderFollowSystem() {
    const label = localized('Switch themes with the system');
    const hint = (
      <span className="theme-follow-system-hint">
        {localizedReactFragment(
          "Uses your %@ theme when your system is in light mode and your %@ theme when it's dark.",
          <SVGIcons.Sun size={12} strokeWidth={2} />,
          <SVGIcons.Moon size={12} strokeWidth={2} />
        )}
      </span>
    );
    return (
      <SettingsRow label={label} hint={hint}>
        <Switch
          checked={this._followsSystem()}
          onChange={this._onToggleFollowSystem}
          label={label}
        />
      </SettingsRow>
    );
  }

  _renderThemeOptions() {
    const themes = this.state.themes.filter((t) => t.name !== AUTOMATIC_THEME_NAME);
    return sortThemes(themes).map((theme) => (
      <ThemeOption
        key={theme.name}
        theme={theme}
        active={this.state.activeTheme === theme.name}
        onSelect={() => this._onSelectTheme(theme.name)}
      />
    ));
  }

  render() {
    return (
      <SettingsGroup
        heading={localized('Theme')}
        headingAction={
          <button className="btn-bare" onClick={() => shell.openExternal(THEME_STARTER_URL)}>
            {localized('Create a Theme')}
          </button>
        }
      >
        {this._renderFollowSystem()}
        <SettingsRow>
          <div className="theme-options">{this._renderThemeOptions()}</div>
        </SettingsRow>
      </SettingsGroup>
    );
  }
}

export default ThemePicker;
