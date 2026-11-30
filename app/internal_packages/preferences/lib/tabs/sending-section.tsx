import React from 'react';
import { localized, AccountStore, SendActionsStore } from 'mailspring-exports';
import { ListensToFluxStore } from 'mailspring-component-kit';
import ConfigSchemaItem from './config-schema-item';

function getExtendedSendingSchema(configSchema) {
  const accounts = AccountStore.accounts();
  // const sendActions = SendActionsStore.sendActions()
  const defaultAccountIdForSend = {
    type: 'string',
    title: localized('Send new messages from:').replace(':', ''),
    default: 'selected-mailbox',
    enum: ['selected-mailbox'].concat(accounts.map((acc) => acc.id)),
    enumLabels: [localized('Selected Account')].concat(accounts.map((acc) => acc.me().toString())),
  };
  // TODO re-enable sending actions at some point
  // const defaultSendType = {
  //   'type': 'string',
  //   'default': 'send',
  //   'enum': sendActions.map(({configKey}) => configKey),
  //   'enumLabels': sendActions.map(({title}) => title),
  //   'title': "Default send behavior",
  // }

  Object.assign(configSchema.properties.sending.properties, {
    defaultAccountIdForSend,
  });
  return configSchema.properties.sending;
}

function SendingSection(props: {
  config?: any;
  configSchema?: any;
  sendingConfigSchema?: any;
  children?: React.ReactNode;
}) {
  const { config, sendingConfigSchema, children } = props;

  return (
    <ConfigSchemaItem
      config={config}
      configSchema={sendingConfigSchema}
      keyName={localized('Sending')}
      keyPath="core.sending"
    >
      {children}
    </ConfigSchemaItem>
  );
}

SendingSection.displayName = 'SendingSection';

export default ListensToFluxStore(SendingSection, {
  stores: [AccountStore, SendActionsStore],
  getStateFromStores(props) {
    const { configSchema } = props;
    return {
      sendingConfigSchema: getExtendedSendingSchema(configSchema),
    };
  },
});
