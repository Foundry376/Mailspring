import React from 'react';
import { localized } from 'mailspring-exports';
import { NewItemButton, BindGlobalCommands, SVGIcons } from 'mailspring-component-kit';
import { openQuickEventPopover } from './quick-event-popover';

// The button only exists while the calendar is showing, so a request made from elsewhere
// waits for it to mount: the popover is anchored to it.
let openMountedPopover: (() => void) | null = null;
let openWhenMounted = false;

/** Opens the New Event popover now, or as soon as the calendar's toolbar appears. */
export function openQuickEventWhenShown() {
  if (openMountedPopover) {
    openMountedPopover();
  } else {
    openWhenMounted = true;
  }
}

/** Drops a request that is still waiting for the calendar to show. */
export function cancelQuickEventWhenShown() {
  openWhenMounted = false;
}

export class QuickEventButton extends React.Component<Record<string, unknown>> {
  static displayName = 'QuickEventButton';

  _button = React.createRef<HTMLButtonElement>();

  componentDidMount() {
    openMountedPopover = this._openPopover;
    if (openWhenMounted) {
      openWhenMounted = false;
      // The sheet finishes switching after we mount, and its layout pass dispatches a window
      // resize (SheetContainer._onColumnSizeChanged) that closes any open popover.
      window.requestAnimationFrame(this._openPopover);
    }
  }

  componentWillUnmount() {
    if (openMountedPopover === this._openPopover) openMountedPopover = null;
  }

  _openPopover = () => {
    const button = this._button.current;
    if (button) openQuickEventPopover(button);
  };

  onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    this._openPopover();
  };

  render() {
    return (
      <BindGlobalCommands commands={{ 'core:add-item': this._openPopover }}>
        <NewItemButton
          buttonRef={this._button}
          tabIndex={-1}
          label={localized('New Event')}
          matchWidthOf={[localized('Compose'), localized('New Contact')]}
          icon={<SVGIcons.CalendarPlus strokeWidth={1.5} />}
          onClick={this.onClick}
        />
      </BindGlobalCommands>
    );
  }
}
