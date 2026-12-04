import React from 'react';
import {
  RetinaImg,
  BindGlobalCommands,
  ListensToFluxStore,
  RovingTabIndexToolbar,
} from 'mailspring-component-kit';
import {
  localized,
  Actions,
  Thread,
  TaskFactory,
  AccountStore,
  CategoryStore,
  MessageStore,
} from 'mailspring-exports';

const SOURCE = 'Thread Popout';

/*
A thread popped out into its own window has no thread list, so none of the main window's toolbar
buttons and nothing that handles their keyboard shortcuts. These put Archive, Spam, Trash, Star
and Mark as Unread in the popout's own toolbar, grouped as the main window groups them, and bind
their shortcuts along with remove from view. The main window's buttons can't be reused: they
decide what to offer from the focused perspective and close the reading pane with popSheet.

A popout shows one thread, not a mailbox: its focused perspective is just whatever the main
window showed, and a thread opened from the activity feed, a permalink or a calendar invitation
may not be in it. So the actions treat the thread on its own, as notifications and send-and-
archive do: archive moves every copy outside Sent and Drafts, and what's offered depends on the
thread's account. Once the thread is archived, trashed, marked as spam or not spam, or marked
unread (which reading it would undo) the window closes; starring leaves it open.
*/
export class ThreadPopoutActions extends React.Component<{ thread?: Thread }> {
  static displayName = 'ThreadPopoutActions';

  _account() {
    return AccountStore.accountForId(this.props.thread.accountId);
  }

  _onArchive = () => {
    Actions.queueTasks(
      TaskFactory.tasksForArchiving({ threads: [this.props.thread], source: SOURCE })
    );
    AppEnv.close();
  };

  _onTrash = () => {
    Actions.queueTasks(
      TaskFactory.tasksForMovingToTrash({ threads: [this.props.thread], source: SOURCE })
    );
    AppEnv.close();
  };

  _onSpam = () => {
    Actions.queueTasks(
      TaskFactory.tasksForMarkingAsSpam({ threads: [this.props.thread], source: SOURCE })
    );
    AppEnv.close();
  };

  _onNotSpam = () => {
    Actions.queueTasks(
      TaskFactory.tasksForMarkingNotSpam({ threads: [this.props.thread], source: SOURCE })
    );
    AppEnv.close();
  };

  _onMarkUnread = () => {
    Actions.queueTask(
      TaskFactory.taskForSettingUnread({
        threads: [this.props.thread],
        unread: true,
        source: SOURCE,
      })
    );
    AppEnv.close();
  };

  _onToggleStarred = () => {
    Actions.queueTask(
      TaskFactory.taskForInvertingStarred({ threads: [this.props.thread], source: SOURCE })
    );
  };

  // Without a list to remove the thread from, "remove from view" goes where the main window
  // would send it: the account's preferred removal destination.
  _onRemoveFromView = () => {
    const destination = this._account().preferredRemovalDestination();
    if (!destination) return;
    if (destination.role === 'trash') {
      this._onTrash();
    } else {
      this._onArchive();
    }
  };

  _renderButton(label: string, image: string, onActivate: () => void) {
    return (
      <button
        tabIndex={-1}
        className="btn btn-toolbar"
        aria-label={label}
        title={label}
        onClick={onActivate}
      >
        <RetinaImg name={image} mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
      </button>
    );
  }

  render() {
    const account = this.props.thread && this._account();
    if (!account) {
      return null;
    }
    const { thread } = this.props;
    const canArchive = !!account.canArchiveThreads();
    const canTrash = !!account.canTrashThreads();
    const inSpam = (thread.folders || []).some((f) => f.role === 'spam');
    const canSpam = !inSpam && !!CategoryStore.getSpamCategory(account);
    const starred = thread.starred;

    const commands: { [command: string]: () => void } = {};
    if (canArchive) commands['core:archive-item'] = this._onArchive;
    if (canTrash) commands['core:delete-item'] = this._onTrash;
    if (canSpam) commands['core:report-as-spam'] = this._onSpam;
    if (inSpam) commands['core:report-not-spam'] = this._onNotSpam;
    commands['core:mark-as-unread'] = this._onMarkUnread;
    commands['core:star-item'] = this._onToggleStarred;
    if (canArchive || canTrash) {
      commands['core:remove-from-view'] = this._onRemoveFromView;
      commands['core:gmail-remove-from-view'] = this._onRemoveFromView;
    }

    // Ordered after the toolbar's trailing flex: 1 spacer (order 50), so the groups sit at the
    // window's right edge.
    return (
      <BindGlobalCommands commands={commands}>
        <RovingTabIndexToolbar
          label={localized('Move Actions')}
          className="button-group"
          style={{ order: 101 }}
        >
          {canArchive &&
            this._renderButton(localized('Archive'), 'toolbar-archive.png', this._onArchive)}
          {canSpam &&
            this._renderButton(localized('Mark as Spam'), 'toolbar-spam.png', this._onSpam)}
          {inSpam &&
            this._renderButton(localized('Not Spam'), 'toolbar-not-spam.png', this._onNotSpam)}
          {canTrash &&
            this._renderButton(localized('Move to Trash'), 'toolbar-trash.png', this._onTrash)}
        </RovingTabIndexToolbar>
        <RovingTabIndexToolbar
          label={localized('Flag Actions')}
          className="button-group"
          style={{ order: 102 }}
        >
          {this._renderButton(
            starred ? localized('Unstar') : localized('Star'),
            starred ? 'toolbar-star-selected.png' : 'toolbar-star.png',
            this._onToggleStarred
          )}
          {this._renderButton(
            localized('Mark as %@', localized('Unread')),
            'toolbar-markasunread.png',
            this._onMarkUnread
          )}
        </RovingTabIndexToolbar>
      </BindGlobalCommands>
    );
  }
}

const ThreadPopoutToolbarInner = ({ thread }: { thread: Thread | null }) => (
  <ThreadPopoutActions thread={thread} />
);
ThreadPopoutToolbarInner.displayName = 'ThreadPopoutToolbar';

// Registered in the popout's toolbar, outside the message list, so it reads the thread from
// MessageStore, which also re-renders it when the thread is starred or unstarred.
export const ThreadPopoutToolbar = ListensToFluxStore(ThreadPopoutToolbarInner, {
  stores: [MessageStore],
  getStateFromStores: () => ({ thread: MessageStore.thread() }),
});
