import React from 'react';
import { RetinaImg, BindGlobalCommands } from 'mailspring-component-kit';
import {
  localized,
  Actions,
  Thread,
  Label,
  TaskFactory,
  AccountStore,
  CategoryStore,
  MailboxPerspective,
  FocusedPerspectiveStore,
} from 'mailspring-exports';

const SOURCE = 'Thread Popout';

const inRole = (thread: Thread, roles: string[]) =>
  thread.categories.some((c) => roles.includes(c.role));

/*
A popped-out window's perspective is whatever mailbox the main window last showed. Threads
opened from the activity feed, a permalink or the calendar may not be in it, and then its
source folder would make Archive move nothing and could hide buttons the thread should have.
Use the perspective only when the thread is in one of its categories; otherwise archive without
a source folder and decide from the thread's own folders and labels.
*/
export function popoutThreadActions(thread: Thread) {
  const current: MailboxPerspective = FocusedPerspectiveStore.current();
  const threadCategoryIds = new Set(thread.categories.map((c) => c.id));
  if (current.categories().some((c) => threadCategoryIds.has(c.id))) {
    return {
      perspective: current,
      canArchive: current.canArchiveThreads([thread]),
      canTrash: current.canMoveThreadsTo([thread], 'trash'),
    };
  }

  const account = AccountStore.accountForId(thread.accountId);
  const inboxIsLabel = CategoryStore.getInboxCategory(thread.accountId) instanceof Label;
  const archivable = inboxIsLabel
    ? inRole(thread, ['inbox'])
    : !inRole(thread, ['archive', 'all', 'trash', 'spam']);
  return {
    perspective: null,
    canArchive: !!account && !!account.canArchiveThreads() && archivable,
    canTrash:
      !!CategoryStore.getCategoryByRole(thread.accountId, 'trash') && !inRole(thread, ['trash']),
  };
}

/*
A thread popped out into its own window has no thread list, so none of the toolbar's Archive or
Trash buttons and nothing that handles their keyboard shortcuts. These put both actions next to
the other subject line icons and bind core:archive-item and core:delete-item. Once the thread
has been archived or trashed it has left the mailbox the window was opened from, so the window
closes, as it does in the main window when the reading pane is off.
*/
export class ThreadPopoutActions extends React.Component<{ thread: Thread }> {
  static displayName = 'ThreadPopoutActions';

  _onArchive = () => {
    Actions.queueTasks(
      TaskFactory.tasksForArchiving({
        threads: [this.props.thread],
        source: SOURCE,
        perspective: popoutThreadActions(this.props.thread).perspective || undefined,
      })
    );
    AppEnv.close();
  };

  _onTrash = () => {
    Actions.queueTasks(
      TaskFactory.tasksForMovingToTrash({ threads: [this.props.thread], source: SOURCE })
    );
    AppEnv.close();
  };

  _renderButton(label: string, image: string, onActivate: () => void) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={label}
        title={label}
        onClick={onActivate}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onActivate();
          }
        }}
      >
        <RetinaImg name={image} mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
      </div>
    );
  }

  render() {
    const { thread } = this.props;
    if (!thread) {
      return null;
    }
    const { canArchive, canTrash } = popoutThreadActions(thread);

    const commands: { [command: string]: () => void } = {};
    if (canArchive) commands['core:archive-item'] = this._onArchive;
    if (canTrash) commands['core:delete-item'] = this._onTrash;

    return (
      <BindGlobalCommands commands={commands}>
        {canArchive &&
          this._renderButton(localized('Archive'), 'toolbar-archive.png', this._onArchive)}
        {canTrash &&
          this._renderButton(localized('Move to Trash'), 'toolbar-trash.png', this._onTrash)}
      </BindGlobalCommands>
    );
  }
}
