import { Utils, localized } from 'mailspring-exports';
import React, { Component, CSSProperties } from 'react';
import { DropZone } from './drop-zone';
import { DisclosureTriangle } from './disclosure-triangle';
import { InsertionPoint, indexAfterMove, insertionIndexAt } from './insertion-point';
import { RetinaImg } from './retina-img';
import OutlineViewItem from './outline-view-item';

export interface IOutlineViewItem {
  id?: string;
  title?: string;
  iconName?: string;
  /** Drawn instead when there's no `iconName`, e.g. an SVGIcons icon. */
  icon?: React.ReactNode;
  name?: string;
  children?: IOutlineViewItem[];
  contextMenuLabel?: string;
  collapsed?: boolean;
  className?: string;
  count?: number;
  counterStyle?: string;
  status?: { icon: React.ReactNode; label: string };
  inputPlaceholder?: string;
  editing?: boolean;
  selected?: boolean;
  onItemCreated?: (...args: any[]) => any;
  onCollapseToggled?: (...args: any[]) => any;
  shouldAcceptDrop?: (...args: any[]) => any;
  onInputCleared?: (...args: any[]) => any;
  onDrop?: (...args: any[]) => any;
  onSelect?: (...args: any[]) => any;
  onDelete?: (...args: any[]) => any;
  onMarkAllAsRead?: (...args: any[]) => any;
  onEdited?: (...args: any[]) => any;
  onExport?: (...args: any[]) => any;
  onExportMbox?: (...args: any[]) => any;
  onCreateChild?: (...args: any[]) => any;
}

interface OutlineViewProps {
  title: string;
  items: IOutlineViewItem[];
  iconName?: string;
  collapsed?: boolean;
  titleColor?: string;
  onCollapseToggled?: (props: OutlineViewProps) => void;
  onItemCreated?: (displayName) => void;
  onReorderItem?: (item: IOutlineViewItem, startIdx: number, endIdx: number) => void;
  children?: React.ReactNode;
}

interface OutlineViewState {
  showCreateInput: boolean;
  dropInsertionIndex: number;
}

/*
 * Renders a section that contains a list of {@link OutlineViewItem}s. These items can
 * be arbitrarily nested. See docs for {@link OutlineViewItem}.
 * An OutlineView behaves like a controlled React component, with callbacks for
 * collapsing and creating items, and respective props for their value. Is it up
 * to the parent component to determine the state of the OutlineView.
 *
 * This component resembles OS X's default OutlineView or Sourcelist
 *
 * OutlineView supports:
 * - Collapsing and uncollapsing
 * - Adding new items to the outline view
 *
 * @param {object} props - props for OutlineView
 * @param {string} props.title - Title to display
 * @param {string} props.iconName - Icon name to use when displaying input to
 * add a new item. See {@link RetinaImg} for further reference.
 * @param {array} props.items - Array of strings or numbers to display as {@link
 * OutlineViewItem}s
 * @param {node} props.children - Rows shown in place of `items`, for sections whose rows
 * aren't OutlineViewItems
 * @param {boolean} props.collapsed - Whether the OutlineView is collapsed or
 * not
 * @param {string} props.titleColor - Colored bar that is displayed to highlight the title
 * @param {props.onItemCreated} props.onItemCreated
 * @param {props.onCollapseToggled} props.onCollapseToggled
 * @param {props.onReorderItem} props.onReorderItem
 * @class OutlineView
 */
export class OutlineView extends Component<OutlineViewProps, OutlineViewState> {
  static displayName = 'OutlineView';

  /*
   * If provided, this function will be called when an item has been created.
   * @callback props.onItemCreated
   * @param {string} value - The value for the created item
   */
  /*
   * If provided, this function will be called when the user clicks the action
   * to collapse or uncollapse the OutlineView
   * @callback props.onCollapseToggled
   * @param {object} props - The entire props object for this OutlineView
   */
  /*
   * If provided, top-level items can be dragged into a new order.
   * @callback props.onReorderItem
   * @param {object} item - The item that was dragged
   * @param {number} startIdx - The index the item was dragged from
   * @param {number} endIdx - The item's index after the move
   */
  static defaultProps = {
    title: '',
    items: [],
  };

  state = {
    showCreateInput: false,
    dropInsertionIndex: -1,
  };

  _draggedId: string | null = null;
  _clickingCreateButton: boolean;
  _expandTimeout?: ReturnType<typeof setTimeout>;

  shouldComponentUpdate(nextProps: OutlineViewProps, nextState: OutlineViewState) {
    return (
      !Utils.isEqualReact(nextProps, this.props) ||
      !Utils.isEqualReact(nextState, this.state) ||
      // isEqualReact ignores ids, the only difference when rows that look alike trade places.
      nextProps.items.some((item, idx) => item.id !== this.props.items[idx].id)
    );
  }

  componentWillUnmount() {
    clearTimeout(this._expandTimeout);
  }

  // Handlers

  _onCreateButtonMouseDown = () => {
    this._clickingCreateButton = true;
  };

  _onCreateButtonClicked = () => {
    this._clickingCreateButton = false;
    this.setState({ showCreateInput: !this.state.showCreateInput });
  };

  _onCollapseToggled = () => {
    if (this.props.onCollapseToggled) {
      this.props.onCollapseToggled(this.props);
    }
  };

  _onDragStateChange = ({ isDropping }) => {
    if (this.props.collapsed && !this._expandTimeout && isDropping) {
      this._expandTimeout = setTimeout(this._onCollapseToggled, 650);
    } else if (this._expandTimeout && !isDropping) {
      clearTimeout(this._expandTimeout);
      this._expandTimeout = null;
    }
  };

  _onItemCreated = (item: IOutlineViewItem, value: string) => {
    this.setState({ showCreateInput: false });
    this.props.onItemCreated(value);
  };

  _onCreateInputCleared = () => {
    if (!this._clickingCreateButton) {
      this.setState({ showCreateInput: false });
    }
  };

  _onRowDragStart = (event: React.DragEvent, item: IOutlineViewItem) => {
    this._draggedId = item.id;
    event.dataTransfer.setData('outline-view-item', item.id);
    event.dataTransfer.effectAllowed = 'move';
  };

  _onRowDragOver = (event: React.DragEvent) => {
    if (this._draggedId === null) return;
    event.preventDefault();
    const rows = Array.from(event.currentTarget.querySelectorAll(':scope > [draggable]'));
    this._setDropInsertionIndex(insertionIndexAt(rows, event.clientY));
  };

  _onRowDragLeave = (event: React.DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
      this._setDropInsertionIndex(-1);
    }
  };

  _onRowDrop = () => {
    const { items, onReorderItem } = this.props;
    const { dropInsertionIndex } = this.state;
    const startIdx = items.findIndex((item) => item.id === this._draggedId);
    if (startIdx === -1 || dropInsertionIndex === -1) return;
    const endIdx = indexAfterMove(startIdx, dropInsertionIndex);
    if (endIdx !== startIdx) onReorderItem(items[startIdx], startIdx, endIdx);
  };

  // Also sent when the drag is cancelled.
  _onRowDragEnd = () => {
    this._draggedId = null;
    this._setDropInsertionIndex(-1);
  };

  _setDropInsertionIndex(dropInsertionIndex: number) {
    if (this.state.dropInsertionIndex !== dropInsertionIndex) {
      this.setState({ dropInsertionIndex });
    }
  }

  // Renderers

  _renderCreateInput(props: OutlineViewProps = this.props) {
    const item = {
      id: `add-item-${props.title}`,
      name: '',
      children: [],
      editing: true,
      iconName: props.iconName,
      onEdited: this._onItemCreated,
      inputPlaceholder: localized('Create new item'),
      onInputCleared: this._onCreateInputCleared,
    };
    return <OutlineViewItem item={item} />;
  }

  _renderCreateButton() {
    return (
      <span
        className="add-item-button"
        role="button"
        tabIndex={0}
        aria-label={localized('Add item to %@', this.props.title)}
        onMouseDown={this._onCreateButtonMouseDown}
        onMouseUp={this._onCreateButtonClicked}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this._onCreateButtonClicked();
          }
        }}
      >
        <RetinaImg
          url="mailspring://account-sidebar/assets/icon-sidebar-addcategory@2x.png"
          style={{ height: 15, width: 14 }}
          mode={RetinaImg.Mode.ContentIsMask}
          alt=""
        />
      </span>
    );
  }

  _renderHeading(
    allowCreate: boolean,
    collapsed: boolean,
    collapsible: ((props: OutlineViewProps) => void) | undefined
  ) {
    let style: CSSProperties = {};
    if (this.props.titleColor) {
      style = {
        height: '50%',
        paddingLeft: '4px',
        borderLeftWidth: '4px',
        borderLeftColor: this.props.titleColor,
        borderLeftStyle: 'solid',
      };
    }
    return (
      <DropZone
        className="heading"
        onDrop={() => true}
        onDragStateChange={this._onDragStateChange}
        shouldAcceptDrop={() => true}
      >
        <span style={style} className="text" title={this.props.title}>
          {this.props.title}
        </span>
        {collapsible ? (
          <span
            className="collapse-button"
            role="button"
            tabIndex={0}
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? localized('Expand %@', this.props.title)
                : localized('Collapse %@', this.props.title)
            }
            onClick={this._onCollapseToggled}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this._onCollapseToggled();
              }
            }}
          >
            <DisclosureTriangle collapsed={collapsed} visible />
          </span>
        ) : null}
        {allowCreate ? this._renderCreateButton() : null}
      </DropZone>
    );
  }

  _renderItems(sectionTitle?: string) {
    const noneSelected = !this.props.items.some((item) => item.selected);
    const rows = this.props.items.map((item, idx) => (
      <OutlineViewItem
        key={item.id}
        item={item}
        isFirst={noneSelected && idx === 0}
        sectionTitle={idx === 0 ? sectionTitle : undefined}
      />
    ));
    return this.props.onReorderItem ? this._renderDraggable(rows) : rows;
  }

  _renderDraggable(rows: React.ReactElement[]) {
    const draggable = rows.map((row, idx) => (
      <div
        key={row.key}
        draggable
        onDragStart={(event) => this._onRowDragStart(event, this.props.items[idx])}
      >
        {row}
      </div>
    ));
    if (this.state.dropInsertionIndex !== -1) {
      draggable.splice(this.state.dropInsertionIndex, 0, <InsertionPoint key="insertion-point" />);
    }
    return draggable;
  }

  _onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Don't intercept keyboard events when typing in an input (e.g. rename or new folder)
    if ((event.target as HTMLElement).tagName === 'INPUT') return;

    const tree = event.currentTarget;
    const items = Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]')).filter(
      (el) => !el.closest('[aria-expanded="false"] [role="treeitem"]')
    );

    const focused = document.activeElement as HTMLElement;
    const currentIndex = items.indexOf(focused);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      const next = items[currentIndex + 1];
      if (next) {
        next.setAttribute('tabIndex', '0');
        if (focused && focused !== next) focused.setAttribute('tabIndex', '-1');
        next.focus();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const prev = items[currentIndex - 1];
      if (prev) {
        prev.setAttribute('tabIndex', '0');
        if (focused && focused !== prev) focused.setAttribute('tabIndex', '-1');
        prev.focus();
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (focused) {
        const expanded = focused.getAttribute('aria-expanded');
        if (expanded === 'false') {
          // Click the disclosure triangle to expand
          const triangle = focused.querySelector<HTMLElement>('.disclosure-triangle');
          if (triangle) triangle.click();
        } else if (expanded === 'true') {
          // Move to first child
          const firstChild = items[currentIndex + 1];
          if (firstChild) {
            firstChild.setAttribute('tabIndex', '0');
            focused.setAttribute('tabIndex', '-1');
            firstChild.focus();
          }
        }
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (focused) {
        const expanded = focused.getAttribute('aria-expanded');
        if (expanded === 'true') {
          // Click the disclosure triangle to collapse
          const triangle = focused.querySelector<HTMLElement>('.disclosure-triangle');
          if (triangle) triangle.click();
        } else {
          // Move to parent treeitem
          let parent = focused.parentElement;
          while (parent && parent !== tree) {
            if (parent.getAttribute('role') === 'treeitem') {
              parent.setAttribute('tabIndex', '0');
              focused.setAttribute('tabIndex', '-1');
              parent.focus();
              break;
            }
            parent = parent.parentElement;
          }
        }
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      const first = items[0];
      if (first) {
        first.setAttribute('tabIndex', '0');
        if (focused && focused !== first) focused.setAttribute('tabIndex', '-1');
        first.focus();
      }
    } else if (event.key === 'End') {
      event.preventDefault();
      const last = items[items.length - 1];
      if (last) {
        last.setAttribute('tabIndex', '0');
        if (focused && focused !== last) focused.setAttribute('tabIndex', '-1');
        last.focus();
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (focused) {
        const clickTarget = focused.querySelector<HTMLElement>('.item');
        if (clickTarget) clickTarget.click();
      }
    }
  };

  _renderOutline(allowCreate: boolean, collapsed: boolean) {
    if (collapsed) {
      return <span />;
    }
    if (this.props.children) {
      return this.props.children;
    }

    const showInput = allowCreate && this.state.showCreateInput;
    const dragHandlers = this.props.onReorderItem && {
      onDragOver: this._onRowDragOver,
      onDragLeave: this._onRowDragLeave,
      onDrop: this._onRowDrop,
      onDragEnd: this._onRowDragEnd,
    };
    return (
      <div
        role="tree"
        aria-label={this.props.title}
        onKeyDown={this._onTreeKeyDown}
        {...dragHandlers}
      >
        {showInput ? this._renderCreateInput() : null}
        {this._renderItems(this.props.title || undefined)}
      </div>
    );
  }

  render() {
    const collapsible = this.props.onCollapseToggled;
    const collapsed = this.props.collapsed;
    const allowCreate = this.props.onItemCreated != null && !collapsed;
    const hasHeading = !!(this.props.title || collapsible || allowCreate);

    return (
      <div className="outline-view nylas-outline-view">
        {hasHeading && this._renderHeading(allowCreate, collapsed, collapsible)}
        {this._renderOutline(allowCreate, collapsed)}
      </div>
    );
  }
}
