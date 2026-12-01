import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsRow } from 'mailspring-component-kit';
import { confirm } from './confirm';

export const ResetRow = ({ label, onReset }: { label: string; onReset: () => void }) => {
  const onClick = () => {
    if (confirm({ message: localized('Reset %@?', label), action: localized('Reset') })) {
      onReset();
    }
  };

  return (
    <SettingsRow label={label}>
      <button className="btn" onClick={onClick}>
        {localized('Reset...')}
      </button>
    </SettingsRow>
  );
};
