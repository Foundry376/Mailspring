import React from 'react';
import { RetinaImg, BindGlobalCommands } from 'mailspring-component-kit';
import {
  localized,
  Actions,
  Thread,
  TaskFactory,
  AccountStore,
  CategoryStore,
} from 'mailspring-exports';

const SOURCE = 'Thread Popout';

/*
A thread popped out into its own window has no thread list, so none of the toolbar's Archive or
Trash, Spam, Mark as Unread or Star buttons and nothing that handles their keyboard shortcuts.
These put those actions next to the other subject line icons and bind their shortcuts, along
with remove from view.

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

    return (
      <BindGlobalCommands commands={commands}>
        {canArchive &&
          this._renderButton(localized('Archive'), 'toolbar-archive.png', this._onArchive)}
        {canTrash &&
          this._renderButton(localized('Move to Trash'), 'toolbar-trash.png', this._onTrash)}
        {canSpam && this._renderButton(localized('Mark as Spam'), 'toolbar-spam.png', this._onSpam)}
        {inSpam &&
          this._renderButton(localized('Not Spam'), 'toolbar-not-spam.png', this._onNotSpam)}
        {this._renderButton(
          localized('Mark as %@', localized('Unread')),
          'toolbar-markasunread.png',
          this._onMarkUnread
        )}
        {this._renderButton(
          starred ? localized('Unstar') : localized('Star'),
          starred ? 'toolbar-star-selected.png' : 'toolbar-star.png',
          this._onToggleStarred
        )}
      </BindGlobalCommands>
    );
  }
}
