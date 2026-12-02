import React from 'react';

interface SettingsGroupProps {
  heading?: React.ReactNode;
  description?: React.ReactNode;
  footnote?: React.ReactNode;
  children: React.ReactNode;
}

/** Settings boxed the way macOS System Settings groups them. */
export const SettingsGroup = ({ heading, description, footnote, children }: SettingsGroupProps) => (
  <>
    {heading && <h2 className="settings-group-heading">{heading}</h2>}
    {description && <div className="settings-group-description">{description}</div>}
    <div className="settings-group">{children}</div>
    {footnote && <div className="settings-group-footnote">{footnote}</div>}
  </>
);

interface SettingsRowProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  children?: React.ReactNode;
}

export const SettingsRow = ({ label, hint, children }: SettingsRowProps) => (
  <div className="settings-row">
    <div className="settings-row-main">
      {label && <div className="settings-row-label">{label}</div>}
      {children}
    </div>
    {hint && <div className="settings-row-hint">{hint}</div>}
  </div>
);
