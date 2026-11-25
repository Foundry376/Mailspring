import React from 'react';
import { localized, getAvailableLanguages } from 'mailspring-exports';
import { SettingsRow, TextSelect } from 'mailspring-component-kit';

const LanguageSection = ({ config }: { config?: any; configSchema?: any }) => {
  const { automatic, current, verified, experimental } = getAvailableLanguages();

  const configValue = config.get('core.intl.language');
  const relaunchRequiredToSet = configValue && current.key !== configValue;
  const relaunchRequiredToUnset = !configValue && current.key !== automatic.key;
  const relaunchRequired = relaunchRequiredToSet || relaunchRequiredToUnset;

  const onChangeValue = (event: React.ChangeEvent<HTMLSelectElement>) => {
    config.set('core.intl.language', event.target.value);
    event.target.blur();
  };

  const label = localized('Interface Language');
  return (
    <SettingsRow label={label}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        {relaunchRequired && (
          <div
            className="btn btn-small"
            onClick={() => {
              console.log('lang section relaunch');
              require('@electron/remote').app.relaunch();
              require('@electron/remote').app.quit();
            }}
          >
            {localized('Relaunch')}
          </div>
        )}
        <TextSelect aria-label={label} onChange={onChangeValue} value={configValue}>
          <option key="auto" value="">
            {localized('Automatic')} ({automatic.name})
          </option>
          <option key="sep1" disabled />
          <option key="subtitle1" disabled>
            {localized('Contributed:')}
          </option>
          {verified.map(({ key, name }) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
          <option key="sep2" disabled />
          <option key="subtitle2" disabled>
            {localized('Experimental:')}
          </option>
          {experimental.map(({ key, name }) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </TextSelect>
      </span>
    </SettingsRow>
  );
};

export default LanguageSection;
