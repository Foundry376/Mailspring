import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsPageHeading } from 'mailspring-component-kit';
import ConfigSchemaItem from './config-schema-item';
import { ConfigLike, ConfigSchemaLike } from '../types';

const PreferencesNotifications = (props: {
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}) => (
  <div className="container-notifications">
    <SettingsPageHeading>{localized('Notifications')}</SettingsPageHeading>
    <ConfigSchemaItem
      configSchema={props.configSchema.properties.notifications}
      keyPath="core.notifications"
      config={props.config}
    />
  </div>
);
PreferencesNotifications.displayName = 'PreferencesNotifications';

export default PreferencesNotifications;
