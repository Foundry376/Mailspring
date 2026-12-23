import {
  RetinaImg,
  RovingTabIndexToolbar,
  SettingsGroup,
  SettingsPageHeading,
  SettingsRow,
  TextSelect,
} from 'mailspring-component-kit';
import { AccountStore, localized, WorkspaceStore } from 'mailspring-exports';
import React from 'react';
import classnames from 'classnames';
import { pathToFileURL } from 'url';
import { isWaylandSession } from '../../../../src/browser/is-wayland';
import SystemTrayIconStore from '../../../system-tray/lib/system-tray-icon-store';
import { ConfigLike } from '../types';
import ThemePicker from './appearance/theme-picker';
import ConfigSchemaItem from './config-schema-item';
import { confirm } from './confirm';

// Restore Defaults leaves the accent color and Linux's window controls alone.
const RESTORED_KEY_PATHS = [
  'core.theme',
  'core.appearance.lightThemeName',
  'core.appearance.darkThemeName',
  'core.workspace.interfaceZoom',
  'core.workspace.trayIconStyle',
  'core.workspace.traySystemTheme',
];

const MIN_ZOOM = 0.8;
const MAX_ZOOM = 1.4;
const STANDARD_ZOOM = 1;

// `--at`, how far along the slider a scale sits, from 0 to 1. Zooming from the View menu can pass
// either end.
const trackPosition = (zoom: number) => {
  const at = (zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);
  return { ['--at' as string]: Math.min(1, Math.max(0, at)) } as React.CSSProperties;
};

export class AppearanceScaleSlider extends React.Component<
  { id: string; config: ConfigLike },
  { value: string }
> {
  static displayName = 'AppearanceScaleSlider';

  kp = `core.workspace.interfaceZoom`;

  constructor(props) {
    super(props);
    this.state = { value: props.config.get(this.kp) };
  }

  _input = React.createRef<HTMLInputElement>();
  // Moved but not yet applied.
  _dragging = false;

  // Rescaling moves the slider under the pointer, so a scale applies when it's let go: the
  // native change event, which React's onChange doesn't wait for. Chromium skips that event when
  // the knob ends where it started, so releasing the pointer or a key applies too.
  componentDidMount() {
    this._input.current.addEventListener('change', this._apply);
  }

  componentDidUpdate(prevProps: { id: string; config: ConfigLike }) {
    if (prevProps.config !== this.props.config && !this._dragging) {
      this.setState({ value: this.props.config.get(this.kp) });
    }
  }

  componentWillUnmount() {
    this._input.current.removeEventListener('change', this._apply);
    if (this._dragging) this._apply();
  }

  _apply = () => {
    this._dragging = false;
    this.props.config.set(this.kp, this._input.current.value);
  };

  _onRelease = () => {
    if (this._dragging) this._apply();
  };

  _onInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    this._dragging = true;
    this.setState({ value: e.target.value });
  };

  render() {
    return (
      <div id={this.props.id} className="appearance-scale-slider">
        <label htmlFor="interface-zoom-slider" className="settings-row-label">
          {localized('Interface Scale')}
        </label>
        <div className="settings-row-hint">
          {localized(
            'Scaling adjusts the entire UI, including icons, dividers, and text. Messages you send will still have the same font size. Decreasing scale significantly may make dividers and icons too small to click.'
          )}
        </div>
        <div className="ruler">
          <div style={{ flex: 1.02 }}>
            <RetinaImg name="appearance-scale-small.png" mode={RetinaImg.Mode.ContentDark} />
          </div>
          <div style={{ flex: 2, textAlign: 'right' }}>
            <RetinaImg name="appearance-scale-big.png" mode={RetinaImg.Mode.ContentDark} />
          </div>
        </div>
        <div className="appearance-scale-track">
          <span className="appearance-scale-default" style={trackPosition(STANDARD_ZOOM)} />
          <input
            id="interface-zoom-slider"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.05}
            value={this.state.value}
            style={trackPosition(Number(this.state.value))}
            ref={this._input}
            onChange={this._onInput}
            onPointerUp={this._onRelease}
            onKeyUp={this._onRelease}
          />
        </div>
      </div>
    );
  }
}

class MenubarStylePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.menubarStyle';

  onChangeMenubarStyle = (e: React.ChangeEvent<HTMLSelectElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    if (process.platform !== 'linux') return null;

    const val = this.props.config.get(this.kp);

    const waylandNote = isWaylandSession()
      ? localized(
          'Native menu bar may not appear on Wayland. A menu button will be shown as a fallback.'
        )
      : '';

    const options = [
      ['default', localized('Default Window Controls and Menubar'), waylandNote],
      [
        'autohide',
        localized('Default Window Controls and Auto-hiding Menubar'),
        localized('Requires supported window manager. Press `Alt` to show menu.'),
      ],
      ['hamburger', localized('Custom Window Frame and Right-hand Menu'), ''],
    ];
    const comment = options.find(([enumValue]) => enumValue === val)?.[2];

    const label = localized('Window Controls and Menus');
    return (
      <SettingsRow
        label={label}
        hint={[comment, localized('Relaunch to apply window changes.')].filter(Boolean).join(' ')}
      >
        <span className="settings-row-controls">
          <button
            className="btn"
            onClick={() => {
              console.log('laappearnceng section relaunch');
              require('@electron/remote').app.relaunch();
              require('@electron/remote').app.quit();
            }}
          >
            {localized('Relaunch')}
          </button>
          <TextSelect aria-label={label} value={val} onChange={this.onChangeMenubarStyle}>
            {options.map(([enumValue, description]) => (
              <option key={enumValue} value={enumValue}>
                {description}
              </option>
            ))}
          </TextSelect>
        </span>
      </SettingsRow>
    );
  }
}

const AppearanceModeSwitch = ({ config }: { config: ConfigLike }) => {
  const current = config.get('core.workspace.mode');
  return (
    <RovingTabIndexToolbar label={localized('Layout')} className="appearance-mode-switch">
      {['list', 'split', 'splitVertical'].map((mode) => (
        <AppearanceModeOption
          mode={mode}
          key={mode}
          active={current === mode}
          // The command contains `off` because it names the state the View menu shows it in.
          onClick={() => AppEnv.commands.dispatch(`navigation:${mode}-mode-off`)}
        />
      ))}
    </RovingTabIndexToolbar>
  );
};

/** `followsTheme` draws the icon's shape in the text color, for the one without a color of its own. */
const TrayIconPreview = ({ path, followsTheme }: { path: string; followsTheme: boolean }) => {
  const url = pathToFileURL(path).href;
  return followsTheme ? (
    <span
      className="appearance-tray-icon follows-theme"
      style={{ WebkitMaskImage: `url("${url}")` }}
    />
  ) : (
    <img className="appearance-tray-icon" src={url} alt="" />
  );
};

class TrayIconStylePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.trayIconStyle';

  onChangeTrayIconStyle = (e: React.ChangeEvent<HTMLInputElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    const trayIcons = new SystemTrayIconStore();
    const val = this.props.config.get(this.kp) || 'blue';

    const options = [
      [
        'blue',
        localized('Blue icon for new and unread messages'),
        localized('The same blue tray icon is used whether you have new or old unread messages.'),
        trayIcons.inboxFullUnreadIcon(),
      ],
      [
        'red',
        localized('Red icon for new and blue icon for unread messages'),
        localized(
          'A red tray icon is displayed for new messages and a blue icon for older unread messages.'
        ),
        trayIcons.inboxFullNewIcon(),
      ],
      [
        'none',
        localized('No unread status indication'),
        localized(
          'The tray icon always shows the default appearance regardless of unread messages.'
        ),
        trayIcons.inboxFullIcon(),
      ],
    ];

    return (
      <SettingsRow>
        <div className="settings-radio-set appearance-tray-style">
          <div role="radiogroup" aria-label={localized('Tray icon for new messages')}>
            {options.map(([enumValue, description, comment, icon], idx) => (
              <div key={enumValue}>
                <label htmlFor={`tray-sympol-radio${idx}`}>
                  <input
                    id={`tray-sympol-radio${idx}`}
                    type="radio"
                    value={enumValue}
                    name="trayIconStyle"
                    checked={val === enumValue}
                    onChange={this.onChangeTrayIconStyle}
                  />
                  <TrayIconPreview
                    path={trayIcons.highResolutionPath(icon)}
                    followsTheme={enumValue === 'none'}
                  />
                  {description}
                </label>
                <div className="settings-row-hint">{comment}</div>
              </div>
            ))}
          </div>
        </div>
      </SettingsRow>
    );
  }
}

class TrayIconThemePicker extends React.Component<{ config: ConfigLike }> {
  kp = 'core.workspace.traySystemTheme';

  onChangeTrayIconTheme = (e: React.ChangeEvent<HTMLSelectElement>) => {
    this.props.config.set(this.kp, e.target.value);
  };

  render() {
    if (process.platform !== 'linux') return null;

    const val = this.props.config.get(this.kp) || 'automatic';

    const options = [
      [
        'automatic',
        localized('Automatic'),
        localized('Detect from system theme. On GNOME/Unity, assumes a dark tray background.'),
      ],
      ['light', localized('Light tray background'), localized('Use dark icons for a light tray.')],
      ['dark', localized('Dark tray background'), localized('Use light icons for a dark tray.')],
    ];
    const comment = options.find(([enumValue]) => enumValue === val)?.[2];

    const label = localized('Tray icon theme');
    return (
      <SettingsRow label={label} hint={comment}>
        <TextSelect aria-label={label} value={val} onChange={this.onChangeTrayIconTheme}>
          {options.map(([enumValue, description]) => (
            <option key={enumValue} value={enumValue}>
              {description}
            </option>
          ))}
        </TextSelect>
      </SettingsRow>
    );
  }
}

const AppearanceModeOption = function AppearanceModeOption(props: {
  mode: string;
  active?: boolean;
  onClick?: (...args: any[]) => any;
}) {
  const label = {
    list: localized('Single Panel'),
    split: localized('Two Panel'),
    splitVertical: localized('Two Panel Vertical'),
  }[props.mode];

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      props.onClick();
    }
  };

  return (
    <div
      className={classnames('appearance-mode-option', { active: props.active })}
      role="button"
      tabIndex={-1}
      aria-pressed={props.active}
      aria-label={label}
      onClick={props.onClick}
      onKeyDown={onKeyDown}
    >
      <span className="appearance-mode-frame">
        {/* The pictures have a transparent margin around the drawn window. */}
        <span className="appearance-mode-picture">
          <RetinaImg
            name={`appearance-mode-${props.mode}.png`}
            mode={RetinaImg.Mode.ContentIsMask}
            style={{ marginTop: -6, marginLeft: -9 }}
          />
        </span>
      </span>
      <div>{label}</div>
    </div>
  );
};

class PreferencesAppearance extends React.Component<{ config: ConfigLike; configSchema: any }> {
  static displayName = 'PreferencesAppearance';

  _onRestoreDefaults = () => {
    const restore = confirm({
      message: localized('Restore Appearance defaults?'),
      detail: localized(
        'Layout, theme, interface scale and the tray icon go back to how they start out.'
      ),
      action: localized('Restore'),
    });
    if (!restore) return;
    // Layout is app-wide, so the first account stands in for the one setup started with. Through
    // its command, as the Layout pictures do, so mail's layout changes now too.
    const layout = WorkspaceStore.defaultLayoutModeFor(AccountStore.accounts()[0]?.provider);
    AppEnv.commands.dispatch(`navigation:${layout}-mode-off`);
    RESTORED_KEY_PATHS.forEach((keyPath) => AppEnv.config.unset(keyPath));
  };

  render() {
    return (
      <div className="container-appearance">
        <SettingsPageHeading>{localized('Appearance')}</SettingsPageHeading>
        <SettingsGroup>
          <SettingsRow label={localized('Layout')}>
            <AppearanceModeSwitch config={this.props.config} />
          </SettingsRow>
          <ConfigSchemaItem
            configSchema={
              this.props.configSchema.properties.workspace.properties.showMessageListSidebar
            }
            keyPath="core.workspace.showMessageListSidebar"
            config={this.props.config}
          />
          <ConfigSchemaItem
            configSchema={this.props.configSchema.properties.appearance.properties.useSystemAccent}
            keyPath="core.appearance.useSystemAccent"
            config={this.props.config}
          />
          <ConfigSchemaItem
            configSchema={
              this.props.configSchema.properties.appearance.properties.adaptEmailsInDarkThemes
            }
            keyPath="core.appearance.adaptEmailsInDarkThemes"
            config={this.props.config}
          />
          <SettingsRow>
            <AppearanceScaleSlider id="change-scale" config={this.props.config} />
          </SettingsRow>
          <MenubarStylePicker config={this.props.config} />
        </SettingsGroup>
        <ThemePicker />
        <SettingsGroup heading={localized('Tray icon for new messages')}>
          <TrayIconStylePicker config={this.props.config} />
          <TrayIconThemePicker config={this.props.config} />
        </SettingsGroup>
        <button className="btn settings-page-button" onClick={this._onRestoreDefaults}>
          {localized('Restore Defaults...')}
        </button>
      </div>
    );
  }
}

export default PreferencesAppearance;
