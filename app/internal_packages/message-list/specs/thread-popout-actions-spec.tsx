import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import {
  Thread,
  Folder,
  Label,
  Actions,
  TaskFactory,
  AccountStore,
  CategoryStore,
  MailboxPerspective,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import { ThreadPopoutActions, popoutThreadActions } from '../lib/thread-popout-actions';

const folder = (id: string, role: string) =>
  new Folder({ id, accountId: TEST_ACCOUNT_ID, role, path: id } as any);

const inbox = folder('inbox-id', 'inbox');
const archive = folder('archive-id', 'archive');
const trash = folder('trash-id', 'trash');

const threadIn = (...folders: Folder[]) =>
  new Thread({}).fromJSON({
    id: 'thread_popout',
    account_id: TEST_ACCOUNT_ID,
    subject: 'Popped out',
    folders: folders.map((f) => f.toJSON()),
  });

describe('ThreadPopoutActions', function () {
  let containers: HTMLElement[] = [];

  beforeEach(function () {
    spyOn(TaskFactory, 'tasksForArchiving').andReturn(['archive-task'] as any);
    spyOn(TaskFactory, 'tasksForMovingToTrash').andReturn(['trash-task'] as any);
    spyOn(Actions, 'queueTasks');
    spyOn(AppEnv, 'close');
    spyOn(AccountStore, 'accountForId').andReturn({ canArchiveThreads: () => archive } as any);
    spyOn(CategoryStore, 'getInboxCategory').andReturn(inbox);
    spyOn(CategoryStore, 'getCategoryByRole').andCallFake((acc, role) =>
      role === 'trash' ? trash : null
    );
  });

  // Unmounting releases the commands the actions bind on document.body.
  afterEach(function () {
    containers.forEach((container) => ReactDOM.unmountComponentAtNode(container));
    containers = [];
  });

  const viewing = (...folders: Folder[]) => {
    const perspective = MailboxPerspective.forCategories(folders);
    spyOn(FocusedPerspectiveStore, 'current').andReturn(perspective);
    return perspective;
  };

  const render = (thread: Thread) => {
    const container = document.createElement('div');
    ReactDOM.render(<ThreadPopoutActions thread={thread} />, container);
    containers.push(container);
    return container;
  };

  const button = (container: HTMLElement, label: string) =>
    container.querySelector(`[aria-label="${label}"]`) as HTMLElement;

  describe('opened from the mailbox the main window shows', function () {
    let perspective: MailboxPerspective;
    const thread = threadIn(inbox);

    beforeEach(function () {
      perspective = viewing(inbox);
      spyOn(perspective, 'canArchiveThreads').andReturn(true);
      spyOn(perspective, 'canMoveThreadsTo').andReturn(true);
    });

    it('archives the thread from that mailbox and closes the window', function () {
      ReactTestUtils.Simulate.click(button(render(thread), 'Archive'));

      const args = (TaskFactory.tasksForArchiving as any).mostRecentCall.args[0];
      expect(args.threads).toEqual([thread]);
      expect(args.perspective).toBe(perspective);
      expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('moves the thread to the trash and closes the window', function () {
      ReactTestUtils.Simulate.click(button(render(thread), 'Move to Trash'));

      expect((TaskFactory.tasksForMovingToTrash as any).mostRecentCall.args[0].threads).toEqual([
        thread,
      ]);
      expect(Actions.queueTasks).toHaveBeenCalledWith(['trash-task']);
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('archives on the archive shortcut', function () {
      render(thread);
      AppEnv.commands.dispatch('core:archive-item');
      expect(Actions.queueTasks).toHaveBeenCalledWith(['archive-task']);
    });

    it("hides the actions the mailbox doesn't allow", function () {
      (perspective.canArchiveThreads as any).andReturn(false);
      const container = render(thread);
      expect(button(container, 'Archive')).toBe(null);
      expect(button(container, 'Move to Trash')).not.toBe(null);
    });
  });

  describe('opened from elsewhere, with the main window on another mailbox', function () {
    it('archives without a source folder', function () {
      viewing(archive);
      ReactTestUtils.Simulate.click(button(render(threadIn(inbox)), 'Archive'));

      const args = (TaskFactory.tasksForArchiving as any).mostRecentCall.args[0];
      expect(args.perspective).toBeUndefined();
      expect(AppEnv.close).toHaveBeenCalled();
    });

    it('offers archive and trash for a thread in the inbox, though the main window shows Trash', function () {
      viewing(trash);
      expect(popoutThreadActions(threadIn(inbox))).toEqual({
        perspective: null,
        canArchive: true,
        canTrash: true,
      });
    });

    it('decides from the folders the thread is in', function () {
      viewing(inbox);
      expect(popoutThreadActions(threadIn(archive)).canArchive).toBe(false);
      expect(popoutThreadActions(threadIn(trash)).canTrash).toBe(false);
    });

    it('archives a Gmail thread only while it has the inbox label', function () {
      const inboxLabel = new Label({
        id: 'inbox-label',
        accountId: TEST_ACCOUNT_ID,
        role: 'inbox',
        path: 'INBOX',
      } as any);
      (CategoryStore.getInboxCategory as any).andReturn(inboxLabel);
      viewing(folder('sent-id', 'sent'));

      const inInbox = new Thread({}).fromJSON({
        id: 'gmail_thread',
        account_id: TEST_ACCOUNT_ID,
        labels: [inboxLabel.toJSON()],
      });
      const archived = new Thread({}).fromJSON({
        id: 'gmail_archived',
        account_id: TEST_ACCOUNT_ID,
      });
      expect(popoutThreadActions(inInbox).canArchive).toBe(true);
      expect(popoutThreadActions(archived).canArchive).toBe(false);
    });
  });
});
