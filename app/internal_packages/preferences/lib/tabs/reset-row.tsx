import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsRow } from 'mailspring-component-kit';
import { confirm } from './confirm';

export const ResetRow = ({
  label,
  hint,
  message = localized('Reset %@?', label),
  onReset,
}: {
  label: string;
  hint?: string;
  message?: string;
  onReset: () => void;
}) => {
  const onClick = () => {
    if (confirm({ message, action: localized('Reset') })) {
      onReset();
    }
  };

  return (
    <SettingsRow label={label} hint={hint}>
      <button className="btn" onClick={onClick}>
        {localized('Reset...')}
      </button>
    </SettingsRow>
  );
};
