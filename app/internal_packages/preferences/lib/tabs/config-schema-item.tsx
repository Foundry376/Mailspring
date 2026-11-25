import React from 'react';
import _ from 'underscore';
import _str from 'underscore.string';
import { SettingsGroup, SettingsRow, Switch, TextSelect } from 'mailspring-component-kit';
import { ConfigLike, ConfigSchemaLike } from '../types';

/*
This component renders input controls for a subtree of the Mailspring config-schema
and reads/writes current values using the `config` prop, which is expected to
be an instance of the config provided by `ConfigPropContainer`.

The config schema follows the JSON Schema standard: http://json-schema.org/
*/
interface ConfigSchemaItemProps {
  keyName?: string;
  keyPath: string;
  config: ConfigLike;
  configSchema: ConfigSchemaLike;
  children?: React.ReactNode;
}

// In the future, we may add an option to reveal "advanced settings"
const isShown = (schema: ConfigSchemaLike) =>
  !schema.advanced && (!schema.platforms || schema.platforms.includes(process.platform));

class ConfigSchemaItem extends React.Component<ConfigSchemaItemProps> {
  static displayName = 'ConfigSchemaItem';

  _onToggle = () => {
    this.props.config.toggle(this.props.keyPath);
  };

  _onChangeValue = (event: React.ChangeEvent<HTMLSelectElement>) => {
    this.props.config.set(this.props.keyPath, event.target.value);
    event.target.blur();
  };

  render() {
    const { configSchema, keyName, keyPath, config, children } = this.props;
    if (!isShown(configSchema)) return false;

    if (configSchema.type === 'object') {
      const shown = Object.entries(configSchema.properties).filter(([, value]) => isShown(value));
      // A setting's note reads under the box, with the group's own.
      const notes = [configSchema, ...shown.map(([, value]) => value)]
        .map((schema) => schema.note)
        .filter(Boolean);
      return (
        <SettingsGroup
          heading={keyName && _str.humanize(keyName)}
          footnote={notes.join(' ') || undefined}
        >
          {shown.map(([key, value]) => (
            <ConfigSchemaItem
              key={key}
              keyName={key}
              keyPath={`${keyPath}.${key}`}
              configSchema={value}
              config={config}
            />
          ))}
          {children}
        </SettingsGroup>
      );
    } else if (configSchema.enum) {
      return (
        <SettingsRow label={configSchema.title}>
          <TextSelect
            aria-label={configSchema.title}
            onChange={this._onChangeValue}
            value={config.get(keyPath)}
          >
            {_.zip(configSchema.enum, configSchema.enumLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </TextSelect>
        </SettingsRow>
      );
    } else if (configSchema.type === 'boolean') {
      return (
        <SettingsRow label={configSchema.title}>
          <Switch
            checked={!!config.get(keyPath)}
            onChange={this._onToggle}
            label={configSchema.title}
          />
        </SettingsRow>
      );
    }
    return <span />;
  }
}

export default ConfigSchemaItem;
