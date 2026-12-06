import React from 'react';
import { localized } from 'mailspring-exports';
import { NewItemButton, BindGlobalCommands, SVGIcons } from 'mailspring-component-kit';
import { openQuickEventPopover } from './quick-event-popover';

export class QuickEventButton extends React.Component<Record<string, unknown>> {
  static displayName = 'QuickEventButton';

  _button = React.createRef<HTMLButtonElement>();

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
