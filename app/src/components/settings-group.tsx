import React from 'react';
import * as Actions from '../flux/actions';
import { localized } from '../intl';
import * as SVGIcons from './svg-icons';

interface SettingsGroupProps {
  heading?: React.ReactNode;
  /** A control on the heading's line that acts on the whole box, such as Show Templates Folder. */
  headingAction?: React.ReactNode;
  description?: React.ReactNode;
  footnote?: React.ReactNode;
  children: React.ReactNode;
}

/** Settings boxed the way macOS System Settings groups them. */
export const SettingsGroup = ({
  heading,
  headingAction,
  description,
  footnote,
  children,
}: SettingsGroupProps) => {
  const title = heading && <h2 className="settings-group-heading">{heading}</h2>;
  return (
    <>
      {headingAction ? (
        <div className="settings-group-heading-row">
          {title}
          {headingAction}
        </div>
      ) : (
        title
      )}
      {description && <div className="settings-group-description">{description}</div>}
      <div className="settings-group">{children}</div>
      {footnote && <div className="settings-group-footnote">{footnote}</div>}
    </>
  );
};

interface SettingsRowHint {
  /** 'warning' shows the warning icon before the message. */
  type?: 'warning';
  message: React.ReactNode;
}

const isHintObject = (hint: React.ReactNode | SettingsRowHint): hint is SettingsRowHint =>
  !!hint && typeof hint === 'object' && 'message' in hint;

interface SettingsRowProps {
  label?: React.ReactNode;
  /** Text under the label, or a typed hint such as `{ type: 'warning', message }`. */
  hint?: React.ReactNode | SettingsRowHint;
  onFocus?: React.FocusEventHandler<HTMLDivElement>;
  onBlur?: React.FocusEventHandler<HTMLDivElement>;
  children?: React.ReactNode;
}

const ROW_FIELD = ".text-field, input[type='password']";
const ROW_CONTROLS = 'input, textarea, select, button, a, [role="button"], [role="switch"]';

// A row's text field is drawn as plain text, so pressing anywhere else on the row edits it too, and
// a double-click selects its text.
const focusRowField = (event: React.MouseEvent<HTMLDivElement>) => {
  const field = event.currentTarget.querySelector<HTMLInputElement>(ROW_FIELD);
  if (!field || event.button !== 0 || (event.target as Element).closest(ROW_CONTROLS)) return;
  // The press would otherwise take the focus back off the field.
  event.preventDefault();
  if (event.detail > 1) {
    field.select();
  } else if (document.activeElement !== field) {
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }
};

export const SettingsRow = ({ label, hint, onFocus, onBlur, children }: SettingsRowProps) => {
  const { type, message } = isHintObject(hint) ? hint : { type: undefined, message: hint };
  return (
    <div className="settings-row" onMouseDown={focusRowField} onFocus={onFocus} onBlur={onBlur}>
      <div className="settings-row-main">
        {label && <div className="settings-row-label">{label}</div>}
        {children}
      </div>
      {message && (
        <div className={type ? `settings-row-hint settings-row-hint-${type}` : 'settings-row-hint'}>
          {type === 'warning' ? (
            <>
              <SVGIcons.AlertTriangle size={14} />
              <span>{message}</span>
            </>
          ) : (
            message
          )}
        </div>
      )}
    </div>
  );
};

interface SettingsButtonProps {
  label: React.ReactNode;
  onClick: () => void;
}

type SettingsLinkRowProps = SettingsButtonProps & {
  tag?: React.ReactNode;
} & Pick<
    React.HTMLAttributes<HTMLButtonElement>,
    'draggable' | 'onDragStart' | 'onDragOver' | 'onDragLeave' | 'onDrop' | 'onDragEnd'
  >;

/** A row that opens a page of its own, such as one template. */
export const SettingsLinkRow = ({ label, tag, onClick, ...dragProps }: SettingsLinkRowProps) => (
  <button className="settings-row settings-link-row" onClick={onClick} {...dragProps}>
    <span className="settings-link-row-label" dir="auto">
      {label}
    </span>
    {tag}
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

/** The page's name, drawn like a box heading. For pages whose first box has no heading. */
export const SettingsPageHeading = ({
  description,
  children,
}: {
  description?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <>
    <h1 className="settings-group-heading">{children}</h1>
    {description && <div className="settings-group-description">{description}</div>}
  </>
);

/** Returns from an item's page to its list, above the page's first box. */
export const SettingsBackLink = ({ label, onClick }: SettingsButtonProps) => (
  <button className="settings-back-link" onClick={onClick}>
    <SVGIcons.ChevronLeft />
    {label}
  </button>
);

/** A note as wide as the boxes, above a page or as a box's description. */
export const SettingsNotice = ({
  type = 'info',
  children,
}: {
  type?: 'info' | 'warning';
  children: React.ReactNode;
}) => (
  <div className={`settings-notice settings-notice-${type}`}>
    {type === 'warning' ? <SVGIcons.AlertTriangle /> : <SVGIcons.InfoCircle />}
    <div>{children}</div>
  </div>
);

/**
 * A question hanging under what it asks about, with Cancel (Esc) and a confirm button (Enter). The
 * caller's class places it; a message sits above the buttons.
 */
export const SettingsCallout = ({
  className,
  message,
  confirmLabel,
  confirmDisabled,
  confirmRef,
  onConfirm,
  onCancel,
  onMouseDown,
}: {
  className: string;
  message?: React.ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  confirmRef?: React.Ref<HTMLButtonElement>;
  onConfirm: () => void;
  onCancel: () => void;
  onMouseDown?: (event: React.MouseEvent) => void;
}) => (
  <span
    className={['settings-callout', message && 'settings-callout-stacked', className]
      .filter(Boolean)
      .join(' ')}
    role="group"
    onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCancel();
      }
    }}
    onMouseDown={onMouseDown}
  >
    {message && <span>{message}</span>}
    <span className="settings-callout-actions">
      <button className="btn btn-small" onClick={onCancel}>
        {localized('Cancel')}
        <kbd>Esc</kbd>
      </button>
      <button
        className="btn btn-small"
        ref={confirmRef}
        disabled={confirmDisabled}
        onClick={onConfirm}
      >
        {confirmLabel}
        <kbd>Enter</kbd>
      </button>
    </span>
  </span>
);

interface SettingsListPageProps {
  /** The Preferences tab that goes back to the list when it's chosen again in the sidebar. */
  tabId: string;
  className?: string;
  /** Shows `page` in place of the list. */
  open: boolean;
  /** Opens the page on its first field rather than the back link. */
  isNew?: boolean;
  page: React.ReactNode;
  backLabel: string;
  onBack: () => void;
  deleteLabel: string;
  /** Leave out while the item isn't saved yet. */
  onDelete?: () => void;
  /** The list. */
  children: React.ReactNode;
}

/** A list whose items each open a page of their own in its place, such as Templates. */
export class SettingsListPage extends React.Component<SettingsListPageProps> {
  static displayName = 'SettingsListPage';

  _root = React.createRef<HTMLDivElement>();
  _unlisten: () => void;

  componentDidMount() {
    this._unlisten = Actions.switchPreferencesTab.listen((tabId: string) => {
      if (tabId === this.props.tabId) this.props.onBack();
    });
  }

  componentDidUpdate(prevProps: SettingsListPageProps) {
    if (prevProps.open !== this.props.open) {
      const root = this._root.current;
      root.closest('.scroll-region-content').scrollTop = 0;
      const { open, isNew } = this.props;
      // Back on the list, the first button can be a heading's, such as Process Entire Inbox.
      const focusTarget = open ? (isNew ? 'input' : 'button') : 'button.settings-row';
      root.querySelector<HTMLElement>(focusTarget)?.focus();
    }
  }

  componentWillUnmount() {
    this._unlisten();
  }

  render() {
    const { className, open, page, backLabel, onBack, deleteLabel, onDelete, children } =
      this.props;
    return (
      <div ref={this._root} className={className}>
        {open ? (
          <>
            <SettingsBackLink label={backLabel} onClick={onBack} />
            {page}
            {onDelete && (
              <button className="btn settings-page-button" onClick={onDelete}>
                {deleteLabel}
              </button>
            )}
          </>
        ) : (
          children
        )}
      </div>
    );
  }
}
