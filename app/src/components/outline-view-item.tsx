/* eslint global-require:0 */

import { Utils, localized } from 'mailspring-exports';
import classnames from 'classnames';
import React, { Component } from 'react';
import ReactDOM from 'react-dom';
import { DisclosureTriangle } from './disclosure-triangle';
import { DropZone } from './drop-zone';
import { RetinaImg } from './retina-img';
import { IOutlineViewItem } from './outline-view';

/*
 * Enum for counter styles
 * @readonly
 * @enum {string}
 */
const CounterStyles = {
  Default: 'def',
  Alt: 'alt',
};

type OutlineViewItemProps = {
  item: IOutlineViewItem;
  level?: number;
  isFirst?: boolean;
  sectionTitle?: string;
};
type OutlineViewItemState = {
  editing: boolean;
  isDropping: boolean;
  creatingChild: boolean;
};
/*
 * Renders an item that may contain more arbitrarily nested items
 * This component resembles OS X's default OutlineView or Sourcelist
 *
 * An OutlineViewItem behaves like a controlled React component; it controls no
 * state internally. All of the desired state must be passed in through props.
 *
 *
 * OutlineView handles:
 * - Collapsing and uncollapsing
 * - Editing value for item
 * - Deleting item
 * - Selecting the item
 * - Displaying an associated count
 * - Dropping elements
 *
 * @param {object} props - props for OutlineViewItem
 * @param {object} props.item - props for OutlineViewItem
 * @param {string} props.item.id - Unique id for the item.
 * @param {string} props.item.name - Name to display
 * @param {string} props.item.contextMenuLabel - Label to be displayed in context menu
 * @param {string} props.item.className - Extra classes to add to the item
 * @param {string} props.item.iconName - Icon name for icon. See {@link RetinaImg} for further reference.
 * @param {array} props.item.children - Array of children of the same type to be
 * displayed.
 * @param {number} props.item.count - Count to display. If falsy, wont display a
 * count.
 * @param {CounterStyles} props.item.counterStyle - One of the possible
 * CounterStyles
 * @param {object} props.item.status - Mark shown at the end of the item. Its label is the
 * mark's tooltip, and screen readers read it after the item's name.
 * @param {string} props.item.inputPlaceholder - Placehodler to use when editing
 * item
 * @param {boolean} props.item.collapsed - Whether the OutlineViewItem is collapsed or
 * not
 * @param {boolean} props.item.editing - Whether the OutlineViewItem is being
 * edited
 * @param {boolean} props.item.selected - Whether the OutlineViewItem is selected
 * @param {props.item.shouldAcceptDrop} props.item.shouldAcceptDrop
 * @param {props.item.onCollapseToggled} props.item.onCollapseToggled
 * @param {props.item.onInputCleared} props.item.onInputCleared
 * @param {props.item.onDrop} props.item.onDrop
 * @param {props.item.onSelect} props.item.onSelect
 * @param {props.item.onDelete} props.item.onDelete
 * @param {props.item.onEdited} props.item.onEdited
 * @class OutlineViewItem
 */
class OutlineViewItem extends Component<OutlineViewItemProps, OutlineViewItemState> {
  static displayName = 'OutlineView';

  /*
   * If provided, this function will be called when receiving a drop. It must
   * return true if it should accept it or false otherwise.
   * @callback props.item.shouldAcceptDrop
   * @param {object} item - The current item
   * @param {object} event - The drag event
   * @return {boolean}
   */
  /*
   * If provided, this function will be called when the action to collapse or
   * uncollapse the OutlineViewItem is executed.
   * @callback props.item.onCollapseToggled
   * @param {object} item - The current item
   */
  /*
   * If provided, this function will be called when the editing input is cleared
   * via Esc key, blurring, or submiting the edit.
   * @callback props.item.onInputCleared
   * @param {object} item - The current item
   * @param {object} event - The associated event
   */
  /*
   * If provided, this function will be called when an element is dropped in the
   * item
   * @callback props.item.onDrop
   * @param {object} item - The current item
   * @param {object} event - The associated event
   */
  /*
   * If provided, this function will be called when the item is selected
   * @callback props.item.onSelect
   * @param {object} item - The current item
   */
  /*
   * If provided, this function will be called when the the delete action is
   * executed
   * @callback props.item.onDelete
   * @param {object} item - The current item
   */
  /*
   * If provided, this function will be called when the item is edited
   * @callback props.item.onEdited
   * @param {object} item - The current item
   * @param {string} value - The new value
   */
  static CounterStyles = CounterStyles;

  _expandTimeout?: NodeJS.Timeout;

  constructor(props: OutlineViewItemProps) {
    super(props);
    this.state = {
      isDropping: false,
      editing: props.item.editing || false,
      creatingChild: false,
    };
  }

  componentDidMount() {
    if (this._shouldShowContextMenu()) {
      ReactDOM.findDOMNode(this).addEventListener('contextmenu', this._onShowContextMenu);
    }
  }

  componentDidUpdate(prevProps: OutlineViewItemProps) {
    if (this.props.item.editing && !prevProps.item.editing) {
      this.setState({ editing: this.props.item.editing });
    }
  }

  shouldComponentUpdate(nextProps: OutlineViewItemProps, nextState: OutlineViewItemState) {
    return !Utils.isEqualReact(nextProps, this.props) || !Utils.isEqualReact(nextState, this.state);
  }

  componentWillUnmount() {
    clearTimeout(this._expandTimeout);
    if (this._shouldShowContextMenu()) {
      ReactDOM.findDOMNode(this).removeEventListener('contextmenu', this._onShowContextMenu);
    }
  }

  // Helpers

  _runCallback = (method: keyof IOutlineViewItem, ...args: unknown[]) => {
    const item = this.props.item;
    const fn = item[method];
    if (typeof fn === 'function') {
      return fn(item, ...args);
    }
    return undefined;
  };

  _shouldShowContextMenu = () => {
    return (
      this.props.item.onDelete != null ||
      this.props.item.onEdited != null ||
      this.props.item.onExport != null ||
      this.props.item.onExportMbox != null ||
      this.props.item.onCreateChild != null ||
      this.props.item.onMarkAllAsRead != null
    );
  };

  _shouldAcceptDrop = (event: React.DragEvent) => {
    return this._runCallback('shouldAcceptDrop', event);
  };

  _clearEditingState = (event: React.SyntheticEvent) => {
    this.setState({ editing: false });
    this._runCallback('onInputCleared', event);
  };

  // Handlers

  _onDragStateChange = ({ isDropping }) => {
    this.setState({ isDropping });

    const { item } = this.props;
    if (isDropping === true && item.children.length > 0 && item.collapsed) {
      this._expandTimeout = setTimeout(this._onCollapseToggled, 650);
    } else if (isDropping === false && this._expandTimeout) {
      clearTimeout(this._expandTimeout);
      this._expandTimeout = null;
    }
  };

  _onDrop = (event: React.DragEvent) => {
    this._runCallback('onDrop', event);
  };

  _onCollapseToggled = () => {
    this._runCallback('onCollapseToggled');
  };

  _onClick = (event: React.MouseEvent) => {
    event.preventDefault();
    this._runCallback('onSelect');
  };

  _onDelete = () => {
    this._runCallback('onDelete');
  };

  _onEdited = (value: string) => {
    this._runCallback('onEdited', value);
  };

  _onEdit = () => {
    if (this.props.item.onEdited) {
      this.setState({ editing: true });
    }
  };

  _onCreateChildTriggered = () => {
    if (this.props.item.collapsed) {
      this._onCollapseToggled();
    }
    this.setState({ creatingChild: true });
  };

  _onChildCreated = (_item: IOutlineViewItem, value: string) => {
    this.setState({ creatingChild: false });
    if (value) {
      this._runCallback('onCreateChild', value);
    }
  };

  _onCreateChildInputCleared = () => {
    this.setState({ creatingChild: false });
  };

  _onInputFocus = (event: React.FocusEvent<HTMLInputElement>) => {
    const input = event.target;
    input.selectionStart = input.selectionEnd = input.value.length;
  };

  _onInputBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    this._clearEditingState(event);
  };

  _onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      this._clearEditingState(event);
    }
    if (['Enter', 'Return'].includes(event.key)) {
      this._onEdited((event.target as HTMLInputElement).value);
      this._clearEditingState(event);
    }
  };

  _buildContextMenu = () => {
    const item = this.props.item;
    const contextMenuLabel = item.contextMenuLabel || item.name;
    const { Menu, MenuItem } = require('@electron/remote');
    const isLabel = contextMenuLabel.toLowerCase() === 'label';

    // Groups: act on contents, organize the folder itself (destructive last), export.
    const groups: { label: string; click: () => void }[][] = [
      [
        item.onMarkAllAsRead && {
          label: localized('Mark All as Read'),
          click: () => this._runCallback('onMarkAllAsRead'),
        },
      ],
      [
        item.onCreateChild && {
          label: isLabel ? localized(`New Sublabel...`) : localized(`New Subfolder...`),
          click: this._onCreateChildTriggered,
        },
        item.onEdited && {
          label: `${localized(`Rename`)} ${contextMenuLabel}`,
          click: this._onEdit,
        },
        item.onDelete && {
          label: `${localized(`Delete`)} ${contextMenuLabel}`,
          click: this._onDelete,
        },
      ],
      [
        item.onExport && {
          label: localized(`Export folder as .eml files...`),
          click: () => this._runCallback('onExport'),
        },
        item.onExportMbox && {
          label: localized(`Export folder as .mbox file...`),
          click: () => this._runCallback('onExportMbox'),
        },
      ],
    ];

    const menu = new Menu();
    for (const group of groups) {
      const entries = group.filter(Boolean);
      if (entries.length === 0) continue;
      if (menu.items.length > 0) menu.append(new MenuItem({ type: 'separator' }));
      entries.forEach((entry) => menu.append(new MenuItem(entry)));
    }
    return menu;
  };

  _onShowContextMenu = (event: MouseEvent) => {
    event.stopPropagation();
    this._buildContextMenu().popup({});
  };

  _onMenuButtonClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    this._buildContextMenu().popup({});
  };

  // Renderers

  _renderItem(item: IOutlineViewItem = this.props.item, state: OutlineViewItemState = this.state) {
    const containerClass = classnames({
      item: true,
      selected: item.selected,
      editing: state.editing,
      [item.className]: item.className,
    });

    return (
      <DropZone
        id={item.id}
        className={containerClass}
        onDrop={this._onDrop}
        onClick={this._onClick}
        onDoubleClick={this._onEdit}
        shouldAcceptDrop={this._shouldAcceptDrop}
        onDragStateChange={this._onDragStateChange}
      >
        {item.count > 0 && (
          <div
            className={`item-count-box ${item.counterStyle === CounterStyles.Alt && 'alt-count'}`}
          >
            {item.count}
          </div>
        )}
        {item.iconName ? (
          <div className="icon">
            <RetinaImg
              name={item.iconName}
              fallback={'folder.png'}
              mode={RetinaImg.Mode.ContentIsMask}
            />
          </div>
        ) : (
          item.icon && <div className="icon">{item.icon}</div>
        )}
        {state.editing ? (
          <input
            autoFocus
            type="text"
            tabIndex={0}
            className="item-input"
            placeholder={item.inputPlaceholder || ''}
            defaultValue={item.name}
            onBlur={this._onInputBlur}
            onFocus={this._onInputFocus}
            onKeyDown={this._onInputKeyDown}
          />
        ) : (
          <div className="name" title={item.name}>
            {item.name}
          </div>
        )}
        {item.status && (
          <div className="item-status" title={item.status.label}>
            {item.status.icon}
          </div>
        )}
        {this._shouldShowContextMenu() && !state.editing && this.props.item.onEdited && (
          <div
            className="item-action-button"
            role="button"
            tabIndex={-1}
            aria-label={localized('Actions')}
            onClick={this._onMenuButtonClick}
          >
            •••
          </div>
        )}
      </DropZone>
    );
  }

  _renderCreateChildInput() {
    const isLabel = (this.props.item.contextMenuLabel || '').toLowerCase() === 'label';
    const item = {
      id: `create-child-${this.props.item.id}`,
      name: '',
      children: [],
      editing: true,
      iconName: this.props.item.iconName || 'folder.png',
      onEdited: this._onChildCreated,
      inputPlaceholder: isLabel ? localized('Sublabel name') : localized('Subfolder name'),
      onInputCleared: this._onCreateChildInputCleared,
    };
    return <OutlineViewItem item={item} level={(this.props.level || 1) + 1} />;
  }

  _renderChildren(item: IOutlineViewItem = this.props.item) {
    const showRegularChildren = item.children.length > 0 && !item.collapsed;
    const showCreateChildInput = this.state.creatingChild;

    if (showRegularChildren || showCreateChildInput) {
      const childLevel = (this.props.level || 1) + 1;
      return (
        <div role="group" className="item-children" key={`${item.id}-children`}>
          {showCreateChildInput && this._renderCreateChildInput()}
          {showRegularChildren &&
            item.children.map((child) => (
              <OutlineViewItem key={child.id} item={child} level={childLevel} />
            ))}
        </div>
      );
    }
    return <span />;
  }

  render() {
    const item = this.props.item;
    const hasChildren = item.children.length > 0;
    const showAsExpanded = this.state.creatingChild;
    const containerClasses = classnames({
      'item-container': true,
      dropping: this.state.isDropping,
    });
    return (
      <div
        role="treeitem"
        aria-level={this.props.level || 1}
        aria-selected={item.selected || false}
        aria-expanded={
          hasChildren || showAsExpanded ? !(item.collapsed && !showAsExpanded) : undefined
        }
        aria-label={[this.props.sectionTitle, item.name, item.status?.label]
          .filter(Boolean)
          .join(', ')}
        tabIndex={item.selected || this.props.isFirst ? 0 : -1}
      >
        <span className={containerClasses}>
          <DisclosureTriangle
            collapsed={item.collapsed && !showAsExpanded}
            visible={hasChildren || showAsExpanded}
            onCollapseToggled={this._onCollapseToggled}
          />
          {this._renderItem()}
        </span>
        {this._renderChildren()}
      </div>
    );
  }
}

export default OutlineViewItem;
