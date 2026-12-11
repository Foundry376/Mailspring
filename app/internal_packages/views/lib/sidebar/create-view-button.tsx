import React from 'react';
import { localized } from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';
import { openPanelForNewView } from '../authoring-panel';

/**
 * Ends the sidebar beside a conversation: starts a new View without leaving the mailbox. The
 * agent is told it was started here, so it builds a sidebar unless asked for something else.
 */
export class CreateViewButton extends React.Component<Record<string, unknown>> {
  static displayName = 'CreateViewButton';

  _onClick = () => {
    openPanelForNewView('thread-sidebar').catch((err) => {
      AppEnv.showErrorDialog({ title: localized('Views'), message: err.message });
    });
  };

  render() {
    return (
      <button className="sidebar-create-view" onClick={this._onClick}>
        <SVGIcons.PlusOutline size={14} />
        {localized('Create a View')}
      </button>
    );
  }
}
