import { localized, WorkspaceStore, Actions } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';
import React from 'react';

export default class ModeToggle extends React.Component<
  Record<string, unknown>,
  { hidden: boolean; threadFocused: boolean; sidebarEnabled: boolean }
> {
  static displayName = 'ModeToggle';

  _mounted = false;
  _unsubscriber: () => void;
  column = WorkspaceStore.Location.MessageListSidebar;

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount() {
    this._unsubscriber = WorkspaceStore.listen(this._onStateChanged);
    this._mounted = true;
  }

  componentWillUnmount() {
    this._mounted = false;
    if (this._unsubscriber) {
      this._unsubscriber();
    }
  }

  _getStateFromStores() {
    return {
      hidden: WorkspaceStore.isLocationHidden(this.column),
      threadFocused: WorkspaceStore.isThreadFocused(),
      sidebarEnabled: WorkspaceStore.isThreadSidebarEnabled(),
    };
  }

  _onStateChanged = () => {
    // We need to keep track of this because our parent unmounts us in the same
    // event listener cycle that we receive the event in. ie:
    //
    //   for listener in listeners
    //      # 1. workspaceView remove left column
    //      # ---- Mode toggle unmounts, listeners array mutated in place
    //      # 2. ModeToggle update
    if (!this._mounted) {
      return;
    }
    this.setState(this._getStateFromStores());
  };

  _onToggleMode = () => {
    Actions.toggleWorkspaceLocationHidden(this.column);
  };

  render() {
    return (
      <button
        className={`btn-ghost mode-toggle mode-${this.state.hidden}`}
        style={{ order: 500 }}
        hidden={!this.state.threadFocused || !this.state.sidebarEnabled}
        title={this.state.hidden ? localized('Show Sidebar') : localized('Hide Sidebar')}
        aria-label={this.state.hidden ? localized('Show Sidebar') : localized('Hide Sidebar')}
        aria-pressed={!this.state.hidden}
        onClick={this._onToggleMode}
      >
        <RetinaImg
          name="toolbar-sidebar-right.png"
          mode={RetinaImg.Mode.ContentIsMask}
          aria-hidden="true"
        />
      </button>
    );
  }
}
