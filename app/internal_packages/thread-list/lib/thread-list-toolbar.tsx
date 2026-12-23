import React, { Component } from 'react';
import { Rx, Thread, FocusedContentStore, WorkspaceStore } from 'mailspring-exports';
import { MultiselectToolbar } from 'mailspring-component-kit';
import ThreadListStore from './thread-list-store';
import InjectsToolbarButtons, { ToolbarRole } from './injects-toolbar-buttons';

function getObservable() {
  return Rx.Observable.combineLatest(
    ThreadListStore.selectionObservable(),
    Rx.Observable.fromStore(FocusedContentStore),
    Rx.Observable.fromStore(WorkspaceStore),
    (selectedItems, focusedStore, workspaceStore) => {
      if (selectedItems.length > 0) {
        return selectedItems;
      }

      // Fall back to the keyboard-focused thread for action shortcuts when nothing is selected,
      // but only on the root thread list sheet so we never conflict with MessageListToolbar or
      // other pushed sheets.
      const topSheet = workspaceStore.topSheet();
      const isOnRootThreadList =
        Boolean(topSheet && topSheet.root) && !focusedStore.focused('thread');
      if (isOnRootThreadList) {
        const cursor = focusedStore.keyboardCursor('thread') as Thread | null;
        if (cursor) {
          const dataSource = ThreadListStore.dataSource();
          if (dataSource && dataSource.getById(cursor.id)) {
            return [cursor];
          }
        }
      }

      return [];
    }
  );
}

interface ThreadListToolbarProps {
  items: Thread[];
  injectedButtons: any;
  selection: { clear: () => void; count: () => number };
}
class ThreadListToolbar extends Component<ThreadListToolbarProps> {
  static displayName = 'ThreadListToolbar';

  onClearSelection = () => {
    this.props.selection.clear();
  };

  render() {
    const { injectedButtons, items, selection } = this.props;
    const selectionCount = selection.count();

    return (
      <MultiselectToolbar
        collection="thread"
        selectionCount={selectionCount}
        toolbarElement={injectedButtons}
        alwaysMountToolbar={items.length > 0}
        onClearSelection={this.onClearSelection}
      />
    );
  }
}

const toolbarProps = {
  getObservable,
  extraRoles: [`ThreadList:${ToolbarRole}`],
};

export default InjectsToolbarButtons(ThreadListToolbar, toolbarProps);
