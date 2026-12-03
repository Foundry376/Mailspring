import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import {
  Thread,
  Folder,
  Actions,
  TaskFactory,
  AccountStore,
  MailboxPerspective,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import { ThreadPopoutActions } from '../lib/thread-popout-actions';

const folder = (id: string, role: string) =>
  new Folder({ id, accountId: TEST_ACCOUNT_ID, role, path: id } as any);

const inbox = folder('inbox-id', 'inbox');
const archive = folder('archive-id', 'archive');
const trash = folder('trash-id', 'trash');

const thread = new Thread({}).fromJSON({
  id: 'thread_popout',
  account_id: TEST_ACCOUNT_ID,
  subject: 'Popped out',
  folders: [inbox.toJSON()],
});

describe('ThreadPopoutActions', function () {
  let account;
  let containers: HTMLElement[] = [];

  beforeEach(function () {
    account = {
      canArchiveThreads: () => archive,
      canTrashThreads: () => trash,
      preferredRemovalDestination: () => archive,
    };
    spyOn(AccountStore, 'accountForId').andReturn(account);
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

  const render = (props: { thread?: Thread } = { thread }) => {
    const container = document.createElement('div');
    ReactDOM.render(<ThreadPopoutActions {...props} />, container);
    containers.push(container);
    return container;
  };

  const button = (container: HTMLElement, label: string) =>
    container.querySelector(`[aria-label="${label}"]`) as HTMLElement;

  it('archives every copy of the thread and closes the window', function () {
    ReactTestUtils.Simulate.click(button(render(), 'Archive'));

    expect((TaskFactory.tasksForArchiving as any).mostRecentCall.args[0]).toEqual({
      threads: [thread],
      source: 'Thread Popout',
    });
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

  it('ignores the mailbox the main window was showing', function () {
    // Popped out from the activity feed while the main window showed Archive.
    const perspective = MailboxPerspective.forCategories([archive]);
    spyOn(FocusedPerspectiveStore, 'current').andReturn(perspective);
    spyOn(perspective, 'canArchiveThreads').andReturn(false);

    const container = render();
    expect(button(container, 'Archive')).not.toBe(null);
    ReactTestUtils.Simulate.click(button(container, 'Archive'));
    expect((TaskFactory.tasksForArchiving as any).mostRecentCall.args[0].perspective).toBe(
      undefined
    );
  });

  it("offers only the actions the thread's account supports", function () {
    account.canArchiveThreads = () => null;
    const container = render();
    expect(button(container, 'Archive')).toBe(null);
    expect(button(container, 'Move to Trash')).not.toBe(null);
  });

  it('renders nothing without a thread', function () {
    expect(render({}).innerHTML).toBe('');
  });

  describe('shortcuts', function () {
    it('archives on the archive shortcut and trashes on the delete shortcut', function () {
      render();
      AppEnv.commands.dispatch('core:archive-item');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);
      AppEnv.commands.dispatch('core:delete-item');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['trash-task']);
    });

    it("removes from view to the account's preferred destination", function () {
      render();
      AppEnv.commands.dispatch('core:remove-from-view');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);

      account.preferredRemovalDestination = () => trash;
      AppEnv.commands.dispatch('core:gmail-remove-from-view');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['trash-task']);
    });
  });
});
