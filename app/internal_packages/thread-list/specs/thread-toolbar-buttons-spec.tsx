import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import {
  Thread,
  Actions,
  CategoryStore,
  TaskFactory,
  MailboxPerspective,
  FocusedPerspectiveStore,
  Folder,
} from 'mailspring-exports';
import {
  ArchiveButton,
  ToggleStarredButton,
  ToggleUnreadButton,
  MarkAsSpamButton,
} from '../lib/thread-toolbar-buttons';

const test_thread = new Thread({}).fromJSON({
  id: 'thread_12345',
  account_id: TEST_ACCOUNT_ID,
  subject: 'Subject 12345',
  starred: false,
});

const test_thread_starred = new Thread({}).fromJSON({
  id: 'thread_starred_12345',
  account_id: TEST_ACCOUNT_ID,
  subject: 'Subject 12345',
  starred: true,
});

describe('ThreadToolbarButtons', function () {
  beforeEach(function () {
    spyOn(Actions, 'queueTask');
    spyOn(Actions, 'queueTasks');
    spyOn(TaskFactory, 'taskForInvertingStarred').andCallThrough();
    spyOn(TaskFactory, 'taskForSettingUnread').andCallThrough();
  });

  describe('Starring', function () {
    it('stars a thread if the star button is clicked and thread is unstarred', function () {
      const starButton = ReactTestUtils.renderIntoDocument(
        <ToggleStarredButton items={[test_thread]} />
      ) as any;

      ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(starButton) as HTMLElement);

      expect((TaskFactory.taskForInvertingStarred as any).mostRecentCall.args[0].threads).toEqual([
        test_thread,
      ]);
    });

    it('unstars a thread if the star button is clicked and thread is starred', function () {
      const starButton = ReactTestUtils.renderIntoDocument(
        <ToggleStarredButton items={[test_thread_starred]} />
      ) as any;

      ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(starButton) as HTMLElement);

      expect((TaskFactory.taskForInvertingStarred as any).mostRecentCall.args[0].threads).toEqual([
        test_thread_starred,
      ]);
    });
  });

  describe('Archiving', function () {
    it('scopes the archive to the folder being viewed', function () {
      const sent = new Folder({
        id: 'sent-id',
        accountId: TEST_ACCOUNT_ID,
        role: 'sent',
        path: 'Sent',
      } as any);
      const perspective = MailboxPerspective.forCategories([sent]);
      spyOn(FocusedPerspectiveStore, 'current').andReturn(perspective);
      spyOn(perspective, 'canArchiveThreads').andReturn(true);
      spyOn(TaskFactory, 'tasksForArchiving').andReturn([]);
      spyOn(Actions, 'popSheet');

      const thread = new Thread({ id: 'thread-archive', accountId: TEST_ACCOUNT_ID });
      const button = ReactTestUtils.renderIntoDocument(<ArchiveButton items={[thread]} />) as any;
      ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(button) as HTMLElement);

      const args = (TaskFactory.tasksForArchiving as any).mostRecentCall.args[0];
      expect(args.threads).toEqual([thread]);
      expect(args.perspective).toBe(perspective);
      expect(args.perspective.sourceFolderIdsForAccount(TEST_ACCOUNT_ID)).toEqual(['sent-id']);
    });
  });

  describe('Marking as unread', function () {
    let thread = null;
    let markUnreadBtn = null;

    beforeEach(function () {
      thread = new Thread({ id: 'thread-id-lol-123', accountId: TEST_ACCOUNT_ID, unread: false });
      markUnreadBtn = ReactTestUtils.renderIntoDocument(
        <ToggleUnreadButton items={[thread]} />
      ) as any;
    });

    it('queues a task to change unread status to true', function () {
      ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(markUnreadBtn) as HTMLElement);
      expect((TaskFactory.taskForSettingUnread as any).mostRecentCall.args[0].threads).toEqual([
        thread,
      ]);
      expect(Actions.queueTask).toHaveBeenCalled();
    });

    it('returns to the thread list', function () {
      spyOn(Actions, 'popSheet');
      ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(markUnreadBtn) as HTMLElement);
      expect(Actions.popSheet).toHaveBeenCalled();
    });
  });

  describe('Marking as spam', function () {
    let thread = null;
    let markSpamButton = null;

    describe('when the thread is already in spam', function () {
      beforeEach(function () {
        thread = new Thread({
          id: 'thread-id-lol-123',
          accountId: TEST_ACCOUNT_ID,
          folders: [{ role: 'spam' }],
        });
        markSpamButton = ReactTestUtils.renderIntoDocument(
          <MarkAsSpamButton items={[thread]} />
        ) as any;
      });

      it('queues a task to remove spam', function () {
        spyOn(TaskFactory, 'tasksForMarkingNotSpam');
        spyOn(CategoryStore, 'getSpamCategory').andReturn(thread.folders[0]);
        ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(markSpamButton) as HTMLElement);
        expect((TaskFactory.tasksForMarkingNotSpam as any).mostRecentCall.args[0].threads).toEqual([
          thread,
        ]);
        expect(Actions.queueTasks).toHaveBeenCalled();
      });
    });

    describe('for a conversation with messages in both the Inbox and Spam', function () {
      const folder = (role: string) =>
        new Folder({ id: `${role}-id`, accountId: TEST_ACCOUNT_ID, role, path: role } as any);
      const inbox = folder('inbox');
      const spam = folder('spam');
      const mixed = new Thread({
        id: 'thread-mixed',
        accountId: TEST_ACCOUNT_ID,
        folders: [inbox, spam],
        inAllMail: true,
      });
      const allSpam = new Thread({
        id: 'thread-all-spam',
        accountId: TEST_ACCOUNT_ID,
        folders: [spam],
      });

      const renderViewing = (category: Folder, thread: Thread) => {
        spyOn(FocusedPerspectiveStore, 'current').andReturn(
          MailboxPerspective.forCategories([category])
        );
        spyOn(CategoryStore, 'getCategoryByRole').andCallFake((acc, role) =>
          role === 'spam' ? spam : null
        );
        spyOn(Actions, 'popSheet');
        const button = ReactTestUtils.renderIntoDocument(
          <MarkAsSpamButton items={[thread]} />
        ) as any;
        return ReactDOM.findDOMNode(button) as HTMLElement;
      };

      it('offers Mark as Spam when viewed from the Inbox', function () {
        spyOn(TaskFactory, 'tasksForMarkingAsSpam').andReturn([]);
        const node = renderViewing(inbox, mixed);
        expect(node.getAttribute('title')).toBe('Mark as Spam');
        ReactTestUtils.Simulate.click(node);
        expect((TaskFactory.tasksForMarkingAsSpam as any).mostRecentCall.args[0].threads).toEqual([
          mixed,
        ]);
      });

      it('offers Not Spam when viewed from Spam', function () {
        spyOn(TaskFactory, 'tasksForMarkingNotSpam').andReturn([]);
        const node = renderViewing(spam, mixed);
        expect(node.getAttribute('title')).toBe('Not Spam');
        ReactTestUtils.Simulate.click(node);
        expect(TaskFactory.tasksForMarkingNotSpam).toHaveBeenCalled();
      });

      it('offers Not Spam for a conversation entirely in Spam, from any view', function () {
        const node = renderViewing(inbox, allSpam);
        expect(node.getAttribute('title')).toBe('Not Spam');
      });
    });

    describe('when the thread can be moved to spam', function () {
      beforeEach(function () {
        spyOn(MailboxPerspective.prototype, 'canMoveThreadsTo').andReturn(true);
        thread = new Thread({ id: 'thread-id-lol-123', accountId: TEST_ACCOUNT_ID, folders: [] });
        markSpamButton = ReactTestUtils.renderIntoDocument(
          <MarkAsSpamButton items={[thread]} />
        ) as any;
      });

      it('queues a task to mark as spam', function () {
        spyOn(TaskFactory, 'tasksForMarkingAsSpam');
        ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(markSpamButton) as HTMLElement);
        expect(TaskFactory.tasksForMarkingAsSpam).toHaveBeenCalledWith({
          threads: [thread],
          source: 'Toolbar Button: Thread List',
        });
      });

      it('returns to the thread list', function () {
        spyOn(Actions, 'popSheet');
        ReactTestUtils.Simulate.click(ReactDOM.findDOMNode(markSpamButton) as HTMLElement);
        expect(Actions.popSheet).toHaveBeenCalled();
      });
    });
  });
});
