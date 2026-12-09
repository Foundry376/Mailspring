import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsRow } from 'mailspring-component-kit';
import { confirm } from './confirm';

export function confirmReset(message: string, onReset: () => void) {
  if (confirm({ message, action: localized('Reset') })) {
    onReset();
  }
}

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
}) => (
  <SettingsRow label={label} hint={hint}>
    <button className="btn" onClick={() => confirmReset(message, onReset)}>
      {localized('Reset...')}
    </button>
  </SettingsRow>
);
