import React from 'react';
import { localized, AccountStore, Actions } from 'mailspring-exports';
import {
  SettingsGroup,
  SettingsPageHeading,
  SettingsRow,
  TextField,
} from 'mailspring-component-kit';
import ConfigSchemaItem from './config-schema-item';
import SendingSection from './sending-section';
import { ResetRow } from './reset-row';
import { ConfigLike, ConfigSchemaLike } from '../types';

const onResetEmailsThatIgnoreWarnings = () => {
  localStorage.removeItem('recipientWarningBlacklist');
};

const PreferencesMail = ({
  config,
  configSchema,
}: {
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
}) => (
  <div className="container-mail">
    <SettingsPageHeading>{localized('Mail')}</SettingsPageHeading>
    <SettingsGroup>
      <ConfigSchemaItem
        configSchema={configSchema.properties.workspace.properties.showImportant}
        keyPath="core.workspace.showImportant"
        config={config}
      />
      <ConfigSchemaItem
        configSchema={configSchema.properties.workspace.properties.showUnreadForAllCategories}
        keyPath="core.workspace.showUnreadForAllCategories"
        config={config}
      />
      <ConfigSchemaItem
        configSchema={
          configSchema.properties.workspace.properties.showAccountFoldersInUnifiedSidebar
        }
        keyPath="core.workspace.showAccountFoldersInUnifiedSidebar"
        config={config}
      />
      <SettingsRow
        label={localized('Default Container Folder')}
        hint={localized(
          'Only used for some new accounts, such as ones on your own mail server. Not used for Gmail, Outlook or iCloud.'
        )}
      >
        <TextField
          aria-label={localized('Default Container Folder')}
          placeholder="Mailspring"
          value={AccountStore.containerFolderDefaultGetter()}
          onSave={(value) => Actions.updateContainerFolderDefault(value)}
          saveOnUnmount
        />
      </SettingsRow>
    </SettingsGroup>
    <ConfigSchemaItem
      configSchema={configSchema.properties.reading}
      keyName={localized('Reading')}
      keyPath="core.reading"
      config={config}
    />
    <ConfigSchemaItem
      configSchema={configSchema.properties.composing}
      keyName={localized('Composing')}
      keyPath="core.composing"
      config={config}
    />
    <SendingSection config={config} configSchema={configSchema}>
      <ResetRow
        label={localized('Emails that Ignore Warnings')}
        onReset={onResetEmailsThatIgnoreWarnings}
      />
    </SendingSection>
    <ConfigSchemaItem
      configSchema={configSchema.properties.attachments}
      keyName={localized('Attachments')}
      keyPath="core.attachments"
      config={config}
    />
  </div>
);
PreferencesMail.displayName = 'PreferencesMail';

export default PreferencesMail;
