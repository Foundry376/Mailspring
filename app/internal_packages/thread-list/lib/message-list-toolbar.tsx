import React from 'react';
import { CSSTransition } from 'react-transition-group';
import { Rx, FocusedContentStore, Thread } from 'mailspring-exports';
import ThreadListStore from './thread-list-store';
import InjectsToolbarButtons, { ToolbarRole } from './injects-toolbar-buttons';

function getObservable() {
  return Rx.Observable.combineLatest(
    Rx.Observable.fromStore(FocusedContentStore),
    ThreadListStore.selectionObservable(),
    (store, items) => ({
      focusedThread: store.focused('thread'),
      items,
    })
  ).map(({ focusedThread, items }) => {
    if (focusedThread) {
      return [focusedThread];
    }
    return items;
  });
}

const MessageListToolbar = ({
  items,
  injectedButtons,
}: {
  items: Thread[];
  injectedButtons?: React.ReactElement;
}) => {
  const shouldRender = items.length > 0;

  return (
    <div className="message-toolbar-items">
      <CSSTransition in={shouldRender} classNames="opacity-125ms" timeout={125} unmountOnExit>
        {injectedButtons}
      </CSSTransition>
    </div>
  );
};
MessageListToolbar.displayName = 'MessageListToolbar';

const toolbarProps = {
  getObservable,
  extraRoles: [`MessageList:${ToolbarRole}`],
};

export default InjectsToolbarButtons(MessageListToolbar, toolbarProps);
