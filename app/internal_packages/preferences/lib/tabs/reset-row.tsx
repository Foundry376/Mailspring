import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsRow } from 'mailspring-component-kit';

export const ResetRow = ({ label, onReset }: { label: string; onReset: () => void }) => {
  const onClick = () => {
    const chosen = require('@electron/remote').dialog.showMessageBoxSync(
      AppEnv.getCurrentWindow(),
      {
        type: 'info',
        message: localized('Reset %@?', label),
        buttons: [localized('Cancel'), localized('Reset')],
      }
    );
    if (chosen === 1) onReset();
  };

  return (
    <SettingsRow label={label}>
      <button className="btn" onClick={onClick}>
        {localized('Reset...')}
      </button>
    </SettingsRow>
  );
};
