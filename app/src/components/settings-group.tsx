import React from 'react';
import * as SVGIcons from './svg-icons';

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

interface SettingsButtonProps {
  label: React.ReactNode;
  onClick: () => void;
}

/** A row that opens a page of its own, such as one template. */
export const SettingsLinkRow = ({ label, onClick }: SettingsButtonProps) => (
  <button className="settings-row settings-link-row" onClick={onClick}>
    <span className="settings-link-row-label" dir="auto">
      {label}
    </span>
    <SVGIcons.ChevronRight />
  </button>
);

/** The last row of a list, adding an item to it. */
export const SettingsAddRow = ({ label, onClick }: SettingsButtonProps) => (
  <button className="settings-row settings-add-row" onClick={onClick}>
    <SVGIcons.PlusOutline />
    {label}
  </button>
);

/** Removes a row's item. Shows while the row is hovered or focused. */
export const SettingsRemoveButton = ({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) => (
  <button
    className="btn-ghost settings-row-remove"
    title={label}
    aria-label={label}
    onClick={onClick}
  >
    <SVGIcons.Remove />
  </button>
);

/** Returns from an item's page to its list, above the page's first box. */
export const SettingsBackLink = ({ label, onClick }: SettingsButtonProps) => (
  <button className="settings-back-link" onClick={onClick}>
    <SVGIcons.ChevronLeft />
    {label}
  </button>
);
