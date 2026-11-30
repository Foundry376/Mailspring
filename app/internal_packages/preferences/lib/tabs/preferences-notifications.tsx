import React from 'react';
import ConfigSchemaItem from './config-schema-item';
import { ConfigLike, ConfigSchemaLike } from '../types';

const PreferencesNotifications = (props: {
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}) => (
  <div className="container-notifications">
    <ConfigSchemaItem
      configSchema={props.configSchema.properties.notifications}
      keyPath="core.notifications"
      config={props.config}
    />
  </div>
);
PreferencesNotifications.displayName = 'PreferencesNotifications';

export default PreferencesNotifications;
