import React from 'react';
import { Actions, ReactDOM, localized } from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';

import ActivityList from './activity-list';
import ActivityEventStore from '../activity-event-store';

class ActivityListButton extends React.Component<
  Record<string, unknown>,
  { unreadCount: number | string }
> {
  static displayName = 'ActivityListButton';

  _unsub: () => void;

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount() {
    this._unsub = ActivityEventStore.listen(this._onDataChanged);
  }

  componentWillUnmount() {
    this._unsub();
  }

  // The item runs to the toolbar's bottom edge, well below the bell, so the popover hangs from the
  // bell instead: 6px below it, where a 30px toolbar button beside it ends.
  onClick = () => {
    const el = ReactDOM.findDOMNode(this) as HTMLElement;
    const bell = (el.querySelector('.activity-toolbar-icon') || el).getBoundingClientRect();
    const originRect = {
      top: bell.top,
      left: bell.left,
      width: bell.width,
      height: bell.height + 6,
    };
    Actions.openPopover(<ActivityList />, { originRect, direction: 'down' });
  };

  _onDataChanged = () => {
    this.setState(this._getStateFromStores());
  };

  _getStateFromStores() {
    return {
      unreadCount: ActivityEventStore.unreadCount(),
    };
  }

  render() {
    let unreadCountClass = 'unread-count';
    let iconClass = 'activity-toolbar-icon';
    if (this.state.unreadCount) {
      unreadCountClass += ' active';
      iconClass += ' unread';
    }
    const ariaLabel = this.state.unreadCount
      ? localized('View activity (%@)', this.state.unreadCount)
      : localized('View activity');
    return (
      <div
        role="button"
        tabIndex={0}
        className="toolbar-activity"
        title={localized('View activity')}
        aria-label={ariaLabel}
        onClick={this.onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this.onClick();
          }
        }}
      >
        <div className={unreadCountClass}>{this.state.unreadCount}</div>
        <SVGIcons.Bell className={iconClass} size={18} />
      </div>
    );
  }
}

export default ActivityListButton;
