import React from 'react';
import { RetinaImg, BindGlobalCommands } from 'mailspring-component-kit';
import {
  localized,
  Actions,
  Thread,
  TaskFactory,
  FocusedPerspectiveStore,
} from 'mailspring-exports';

const SOURCE = 'Thread Popout';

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
        perspective: FocusedPerspectiveStore.current(),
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
    const perspective = FocusedPerspectiveStore.current();
    const canArchive = perspective.canArchiveThreads([thread]);
    const canTrash = perspective.canMoveThreadsTo([thread], 'trash');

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
