import React from 'react';
import * as Actions from '../flux/actions';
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

type SettingsLinkRowProps = SettingsButtonProps & {
  tag?: React.ReactNode;
} & Pick<
    React.DOMAttributes<HTMLButtonElement>,
    'onDragStart' | 'onDragOver' | 'onDragLeave' | 'onDrop' | 'onDragEnd'
  >;

/** A row that opens a page of its own, such as one template. Given `onDragStart`, it can be
 * dragged. */
export const SettingsLinkRow = ({ label, tag, onClick, ...dragHandlers }: SettingsLinkRowProps) => (
  <button
    className="settings-row settings-link-row"
    draggable={!!dragHandlers.onDragStart || undefined}
    onClick={onClick}
    {...dragHandlers}
  >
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
      root.querySelector<HTMLElement>(this.props.isNew ? 'input' : 'button')?.focus();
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
