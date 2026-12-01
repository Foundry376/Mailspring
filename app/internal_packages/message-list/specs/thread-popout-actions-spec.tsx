import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import {
  Thread,
  Actions,
  TaskFactory,
  MailboxPerspective,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import { ThreadPopoutActions } from '../lib/thread-popout-actions';

const thread = new Thread({}).fromJSON({
  id: 'thread_popout',
  account_id: TEST_ACCOUNT_ID,
  subject: 'Popped out',
});

describe('ThreadPopoutActions', function () {
  let perspective: MailboxPerspective;
  let containers: HTMLElement[] = [];

  beforeEach(function () {
    perspective = MailboxPerspective.forInbox([TEST_ACCOUNT_ID]);
    spyOn(FocusedPerspectiveStore, 'current').andReturn(perspective);
    spyOn(perspective, 'canArchiveThreads').andReturn(true);
    spyOn(perspective, 'canMoveThreadsTo').andReturn(true);
    spyOn(TaskFactory, 'tasksForArchiving').andReturn(['archive-task'] as any);
    spyOn(TaskFactory, 'tasksForMovingToTrash').andReturn(['trash-task'] as any);
    spyOn(Actions, 'queueTasks');
    spyOn(AppEnv, 'close');
  });

  // Unmounting releases the commands the actions bind on document.body.
  afterEach(function () {
    containers.forEach((container) => ReactDOM.unmountComponentAtNode(container));
    containers = [];
  });

  const render = () => {
    const container = document.createElement('div');
    ReactDOM.render(<ThreadPopoutActions thread={thread} />, container);
    containers.push(container);
    return container;
  };

  const button = (container: HTMLElement, label: string) =>
    container.querySelector(`[aria-label="${label}"]`) as HTMLElement;

  it('archives the thread from its perspective and closes the window', function () {
    ReactTestUtils.Simulate.click(button(render(), 'Archive'));

    const args = (TaskFactory.tasksForArchiving as any).mostRecentCall.args[0];
    expect(args.threads).toEqual([thread]);
    expect(args.perspective).toBe(perspective);
    expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);
    expect(AppEnv.close).toHaveBeenCalled();
  });

  it('moves the thread to the trash and closes the window', function () {
    ReactTestUtils.Simulate.click(button(render(), 'Move to Trash'));

    expect((TaskFactory.tasksForMovingToTrash as any).mostRecentCall.args[0].threads).toEqual([
      thread,
    ]);
    expect(Actions.queueTasks).toHaveBeenCalledWith(['trash-task']);
    expect(AppEnv.close).toHaveBeenCalled();
  });

  it('archives on the archive shortcut', function () {
    render();
    AppEnv.commands.dispatch('core:archive-item');
    expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);
  });

  it("hides the actions the thread's perspective doesn't allow", function () {
    (perspective.canArchiveThreads as any).andReturn(false);
    const container = render();
    expect(button(container, 'Archive')).toBe(null);
    expect(button(container, 'Move to Trash')).not.toBe(null);
  });
});
