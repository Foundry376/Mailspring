import React from 'react';

interface SettingsGroupProps {
  heading?: React.ReactNode;
  footnote?: React.ReactNode;
  children: React.ReactNode;
}

/** Settings boxed the way macOS System Settings groups them. */
export const SettingsGroup = ({ heading, footnote, children }: SettingsGroupProps) => (
  <>
    {heading && <h2 className="settings-group-heading">{heading}</h2>}
    <div className="settings-group">{children}</div>
    {footnote && <div className="settings-group-footnote">{footnote}</div>}
  </>
);

interface SettingsRowProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
}

export const SettingsRow = ({ label, hint, children }: SettingsRowProps) => (
  <div className="settings-row">
    {label && (
      <div className="settings-row-label">
        {label}
        {hint && <div className="settings-row-hint">{hint}</div>}
      </div>
    )}
    {children}
  </div>
);
