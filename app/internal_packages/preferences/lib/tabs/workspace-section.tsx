import React from 'react';
import { localized, DefaultClientHelper, SystemStartService } from 'mailspring-exports';
import { shell } from 'electron';
import { SettingsGroup, SettingsRow, Switch } from 'mailspring-component-kit';

import ConfigSchemaItem from './config-schema-item';

interface DefaultMailClientItemState {
  defaultClient: boolean | 'unknown';
}

const DELAY_FOR_SHEET_ANIMATION = 25;

const helper = new DefaultClientHelper();
const service = new SystemStartService();

class DefaultMailClientItem extends React.Component<
  Record<string, unknown>,
  DefaultMailClientItemState
> {
  _mounted = false;

  state: DefaultMailClientItemState = { defaultClient: helper.available() ? false : 'unknown' };

  async componentDidMount() {
    this._mounted = true;

    if (helper.available()) {
      await Promise.delay(DELAY_FOR_SHEET_ANIMATION);
      if (!this._mounted) return;
      helper.isRegisteredForURLScheme('mailto', (registered) => {
        if (!this._mounted) return;
        this.setState({ defaultClient: registered instanceof Error ? 'unknown' : registered });
      });
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  toggleDefaultMailClient = () => {
    if (this.state.defaultClient) {
      this.setState({ defaultClient: false });
      helper.resetURLScheme('mailto');
    } else {
      this.setState({ defaultClient: true });
      helper.registerForURLScheme('mailto');
    }
  };

  render() {
    if (this.state.defaultClient === 'unknown') {
      return (
        <SettingsRow>
          <div
            className="btn btn-small"
            onClick={() => {
              if (process.platform === 'win32') {
                helper.registerForURLScheme('mailto');
              } else {
                shell.openExternal(
                  'https://getmailspring.com/docs/choose-mailspring-as-the-default-mail-client-on-linux'
                );
              }
            }}
          >
            {localized('Use Mailspring as default mail client')}
          </div>
        </SettingsRow>
      );
    }

    const label = localized('Use Mailspring as default mail client');
    return (
      <SettingsRow label={label}>
        <Switch
          checked={this.state.defaultClient}
          onChange={this.toggleDefaultMailClient}
          label={label}
        />
      </SettingsRow>
    );
  }
}

interface LaunchSystemStartItemState {
  launchOnStart: boolean | 'unavailable';
}

class LaunchSystemStartItem extends React.Component {
  _service = new SystemStartService();

  state: LaunchSystemStartItemState = { launchOnStart: 'unavailable' };

  _mounted: boolean;

  async componentDidMount() {
    this._mounted = true;

    const available = await service.checkAvailability();
    if (!this._mounted) return;

    if (available) {
      const launchOnStart = await service.doesLaunchOnSystemStart();
      if (!this._mounted) return;
      this.setState({ launchOnStart: launchOnStart });
    } else {
      this.setState({ launchOnStart: 'unavailable' });
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  _toggleLaunchOnStart = () => {
    if (this.state.launchOnStart) {
      this.setState({ launchOnStart: false });
      service.dontLaunchOnSystemStart();
    } else {
      this.setState({ launchOnStart: true });
      service.configureToLaunchOnSystemStart();
    }
  };

  render() {
    if (this.state.launchOnStart === 'unavailable') return false;

    const label = localized('Launch on system start');
    return (
      <SettingsRow label={label}>
        <Switch
          checked={this.state.launchOnStart}
          onChange={this._toggleLaunchOnStart}
          label={label}
        />
      </SettingsRow>
    );
  }
}

const WorkspaceSection = (props: { config: any; configSchema: any }) => {
  const footnote =
    process.platform === 'linux'
      ? [
          props.configSchema.properties.workspace.properties.systemTray.note,
          localized(
            `"Launch on system start" only works in XDG-compliant desktop environments. To enable the Mailspring icon in the system tray, you may need to install libappindicator or libayatana-appindicator.`
          ),
        ].join(' ')
      : undefined;

  return (
    <SettingsGroup footnote={footnote}>
      <DefaultMailClientItem />

      <LaunchSystemStartItem />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.systemTray}
        keyPath="core.workspace.systemTray"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.showImportant}
        keyPath="core.workspace.showImportant"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.showUnreadForAllCategories}
        keyPath="core.workspace.showUnreadForAllCategories"
        config={props.config}
      />

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.use24HourClock}
        keyPath="core.workspace.use24HourClock"
        config={props.config}
      />

      {!process.env.SNAP && (
        <ConfigSchemaItem
          configSchema={props.configSchema.properties.updates.properties.checkAutomatically}
          keyPath="core.updates.checkAutomatically"
          config={props.config}
        />
      )}

      <ConfigSchemaItem
        configSchema={props.configSchema.properties.workspace.properties.interfaceZoom}
        keyPath="core.workspace.interfaceZoom"
        config={props.config}
      />
    </SettingsGroup>
  );
};

export default WorkspaceSection;
