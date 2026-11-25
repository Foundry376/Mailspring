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
  children: React.ReactNode;
}

export const SettingsRow = ({ label, children }: SettingsRowProps) => (
  <div className="settings-row">
    {label && <span>{label}</span>}
    {children}
  </div>
);
