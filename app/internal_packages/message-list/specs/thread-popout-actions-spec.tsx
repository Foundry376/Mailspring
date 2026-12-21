import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import {
  Thread,
  Folder,
  Actions,
  TaskFactory,
  AccountStore,
  CategoryStore,
  MailboxPerspective,
  FocusedPerspectiveStore,
  MessageStore,
} from 'mailspring-exports';
import { ThreadPopoutActions, ThreadPopoutToolbar } from '../lib/thread-popout-actions';

const folder = (id: string, role: string) =>
  new Folder({ id, accountId: TEST_ACCOUNT_ID, role, path: id } as any);

const inbox = folder('inbox-id', 'inbox');
const archive = folder('archive-id', 'archive');
const trash = folder('trash-id', 'trash');
const spam = folder('spam-id', 'spam');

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
    spyOn(CategoryStore, 'getSpamCategory').andReturn(spam);
    spyOn(TaskFactory, 'tasksForMarkingAsSpam').andReturn(['spam-task'] as any);
    spyOn(TaskFactory, 'tasksForMarkingNotSpam').andReturn(['not-spam-task'] as any);
    spyOn(TaskFactory, 'taskForSettingUnread').andReturn('unread-task' as any);
    spyOn(TaskFactory, 'taskForInvertingStarred').andReturn('star-task' as any);
    spyOn(Actions, 'queueTasks');
    spyOn(Actions, 'queueTask');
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

  it('groups the buttons as the main window toolbar does, after its trailing spacer', function () {
    const groups = Array.from(render().querySelectorAll('.button-group')) as HTMLElement[];
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Move Actions',
      'Flag Actions',
    ]);
    expect(groups.map((g) => g.style.order)).toEqual(['101', '102']);
    const labels = (g: HTMLElement) =>
      Array.from(g.querySelectorAll('button.btn-toolbar')).map((b) => b.getAttribute('title'));
    expect(labels(groups[0])).toEqual(['Archive', 'Mark as Spam', 'Move to Trash']);
    expect(labels(groups[1])).toEqual(['Star', 'Mark as Unread']);
  });

  it('reads the thread for the toolbar from MessageStore', function () {
    spyOn(MessageStore, 'thread').andReturn(thread);
    const container = document.createElement('div');
    ReactDOM.render(<ThreadPopoutToolbar />, container);
    containers.push(container);
    expect(button(container, 'Archive')).not.toBe(null);
  });

  describe('spam, unread and star', function () {
    it('marks the thread as spam and closes the window', function () {
      ReactTestUtils.Simulate.click(button(render(), 'Mark as Spam'));
      expect(Actions.queueTasks).toHaveBeenCalledWith(['spam-task']);
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('offers Not Spam instead for a thread in Spam', function () {
      const inSpam = new Thread({}).fromJSON({
        id: 'thread_spam',
        account_id: TEST_ACCOUNT_ID,
        folders: [spam.toJSON()],
      });
      const container = render({ thread: inSpam });
      expect(button(container, 'Mark as Spam')).toBe(null);
      ReactTestUtils.Simulate.click(button(container, 'Not Spam'));
      expect(Actions.queueTasks).toHaveBeenCalledWith(['not-spam-task']);
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('offers Mark as Spam for a conversation whose follow-up is in the Inbox', function () {
      const mixed = new Thread({}).fromJSON({
        id: 'thread_mixed',
        account_id: TEST_ACCOUNT_ID,
        folders: [inbox.toJSON(), spam.toJSON()],
        inAllMail: true,
      });
      const container = render({ thread: mixed });
      expect(button(container, 'Not Spam')).toBe(null);
      ReactTestUtils.Simulate.click(button(container, 'Mark as Spam'));
      expect(Actions.queueTasks).toHaveBeenCalledWith(['spam-task']);
    });

    it('marks the thread unread and closes the window, so reading it does not undo that', function () {
      ReactTestUtils.Simulate.click(button(render(), 'Mark as Unread'));
      const args = (TaskFactory.taskForSettingUnread as any).mostRecentCall.args[0];
      expect(args.threads).toEqual([thread]);
      expect(args.unread).toBe(true);
      expect(Actions.queueTask).toHaveBeenCalledWith('unread-task');
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('stars and unstars the thread without closing the window', function () {
      ReactTestUtils.Simulate.click(button(render(), 'Star'));
      expect(Actions.queueTask).toHaveBeenCalledWith('star-task');
      expect(AppEnv.close).not.toHaveBeenCalled();

      const starred = new Thread({}).fromJSON({
        id: 'thread_starred',
        account_id: TEST_ACCOUNT_ID,
        starred: true,
      });
      expect(button(render({ thread: starred }), 'Unstar')).not.toBe(null);
    });

    it('binds their shortcuts', function () {
      render();
      AppEnv.commands.dispatch('core:star-item');
      expect(Actions.queueTask).toHaveBeenCalledWith('star-task');
      AppEnv.commands.dispatch('core:mark-as-unread');
      expect(Actions.queueTask).toHaveBeenCalledWith('unread-task');
      AppEnv.commands.dispatch('core:report-as-spam');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['spam-task']);
    });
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
