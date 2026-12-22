/* eslint global-require: 0*/
import React from 'react';
import fs from 'fs';
import { localized } from 'mailspring-exports';
import { SettingsGroup, SettingsPageHeading } from 'mailspring-component-kit';
import ConfigSchemaItem from './config-schema-item';
import { ResetRow } from './reset-row';
import WorkspaceSection from './workspace-section';
import LanguageSection from './language-section';
import { ConfigLike, ConfigSchemaLike } from '../types';

class PreferencesGeneral extends React.Component<{
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}> {
  static displayName = 'PreferencesGeneral';

  _onReboot = () => {
    console.log('general relaunch');
    const app = require('@electron/remote').app;
    app.relaunch();
    app.quit();
  };

  _onResetAccountsAndSettings = () => {
    fs.rm(AppEnv.getConfigDirPath(), { recursive: true, force: true }, (err) => {
      if (err) {
        return AppEnv.showErrorDialog(
          localized(
            `Could not reset accounts and settings. Please delete the folder %@ manually.\n\n%@`,
            AppEnv.getConfigDirPath(),
            err.toString()
          )
        );
      }
      this._onReboot();
    });
  };

  _onResetEmailCache = () => {
    const ipc = require('electron').ipcRenderer;
    ipc.send('command', 'application:reset-database', {});
  };

  render() {
    return (
      <div className="container-general">
        <SettingsPageHeading>{localized('General')}</SettingsPageHeading>
        <WorkspaceSection config={this.props.config} configSchema={this.props.configSchema}>
          <LanguageSection config={this.props.config} configSchema={this.props.configSchema} />
        </WorkspaceSection>
        <SettingsGroup heading={localized('Local Data')}>
          <ConfigSchemaItem
            configSchema={this.props.configSchema.properties.sync.properties.bodySyncDays}
            keyPath="core.sync.bodySyncDays"
            config={this.props.config}
          />
          <ResetRow label={localized('Cache')} onReset={this._onResetEmailCache} />
          <ResetRow
            label={localized('Accounts and Settings')}
            onReset={this._onResetAccountsAndSettings}
          />
        </SettingsGroup>
      </div>
    );
  }
}

export default PreferencesGeneral;
