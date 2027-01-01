import React from 'react';
import ReactDOM from 'react-dom';
import {
  Rx,
  Actions,
  Thread,
  Folder,
  TaskFactory,
  ComponentRegistry,
  FocusedContentStore,
  FocusedPerspectiveStore,
  MailboxPerspective,
  WorkspaceStore,
} from 'mailspring-exports';
import ThreadListToolbar from '../lib/thread-list-toolbar';
import ThreadListStore from '../lib/thread-list-store';
import { MoveButtons, FlagButtons } from '../lib/thread-toolbar-buttons';

const makeThread = (id: string, extra: Partial<Thread> = {}) =>
  new Thread({
    id,
    accountId: TEST_ACCOUNT_ID,
    subject: `Subject ${id}`,
    starred: false,
    unread: true,
    ...extra,
  });

describe('ThreadListToolbar', function () {
  let container: HTMLDivElement;
  let selectionSubject: Rx.BehaviorSubject<Thread[]>;
  let thread1: Thread;
  let thread2: Thread;
  let threadsInList: Thread[];
  let cursorThread: Thread | null;
  let focusedThread: Thread | null;
  let topSheet: { root?: boolean };

  const mount = () => {
    ReactDOM.render(<ThreadListToolbar />, container);
  };

  beforeEach(function () {
    container = document.createElement('div');
    document.body.appendChild(container);

    thread1 = makeThread('thread-1');
    thread2 = makeThread('thread-2');
    threadsInList = [thread1, thread2];
    cursorThread = null;
    focusedThread = null;
    topSheet = { root: true };

    selectionSubject = new Rx.BehaviorSubject<Thread[]>([]);

    const mockDataSource = {
      selection: {
        clear: jasmine.createSpy('clear'),
        count: () => selectionSubject.getValue().length,
        items: () => selectionSubject.getValue(),
      },
      getById: (id: string) => threadsInList.find((t) => t.id === id),
    };

    spyOn(ThreadListStore, 'selectionObservable').andReturn(selectionSubject);
    spyOn(ThreadListStore, 'dataSource').andReturn(mockDataSource);
    spyOn(FocusedContentStore, 'keyboardCursor').andCallFake((col: string) =>
      col === 'thread' ? cursorThread : null
    );
    spyOn(FocusedContentStore, 'focused').andCallFake((col: string) =>
      col === 'thread' ? focusedThread : null
    );
    spyOn(WorkspaceStore, 'topSheet').andCallFake(() => topSheet as any);

    const inbox = new Folder({
      id: 'inbox-id',
      accountId: TEST_ACCOUNT_ID,
      role: 'inbox',
      path: 'INBOX',
    } as any);
    const perspective = MailboxPerspective.forCategories([inbox]);
    spyOn(FocusedPerspectiveStore, 'current').andReturn(perspective);
    spyOn(perspective, 'canArchiveThreads').andReturn(true);
    spyOn(perspective, 'canMoveThreadsTo').andReturn(true);

    spyOn(Actions, 'queueTask');
    spyOn(Actions, 'queueTasks');
    spyOn(Actions, 'popSheet');
    spyOn(TaskFactory, 'tasksForArchiving').andReturn([]);
    spyOn(TaskFactory, 'tasksForMovingToTrash').andReturn([]);
    spyOn(TaskFactory, 'taskForInvertingStarred').andCallThrough();
    spyOn(TaskFactory, 'taskForSettingUnread').andCallThrough();

    ComponentRegistry.register(MoveButtons, { role: 'ThreadActionsToolbarButton' });
    ComponentRegistry.register(FlagButtons, { role: 'ThreadActionsToolbarButton' });
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    ComponentRegistry.unregister(MoveButtons);
    ComponentRegistry.unregister(FlagButtons);
  });

  describe('when no threads are selected and a thread has keyboard focus', function () {
    beforeEach(function () {
      cursorThread = thread1;
      mount();
    });

    it('does not show the visible selection toolbar bar', function () {
      expect(container.querySelector('.absolute')).toBeNull();
      const hidden = container.querySelector('.invisible-keyboard-focus-toolbar');
      expect(hidden).not.toBeNull();
      expect(hidden.getAttribute('aria-hidden')).toBe('true');
    });

    it('applies archive shortcut to the focused thread', function () {
      AppEnv.commands.dispatch('core:archive-item');
      expect(TaskFactory.tasksForArchiving).toHaveBeenCalled();
      expect((TaskFactory.tasksForArchiving as any).mostRecentCall.args[0].threads).toEqual([
        thread1,
      ]);
      expect(Actions.queueTasks).toHaveBeenCalled();
    });

    it('applies delete shortcut to the focused thread', function () {
      AppEnv.commands.dispatch('core:delete-item');
      expect(TaskFactory.tasksForMovingToTrash).toHaveBeenCalled();
      expect((TaskFactory.tasksForMovingToTrash as any).mostRecentCall.args[0].threads).toEqual([
        thread1,
      ]);
      expect(Actions.queueTasks).toHaveBeenCalled();
    });

    it('applies star shortcut to the focused thread', function () {
      AppEnv.commands.dispatch('core:star-item');
      expect(TaskFactory.taskForInvertingStarred).toHaveBeenCalled();
      expect((TaskFactory.taskForInvertingStarred as any).mostRecentCall.args[0].threads).toEqual([
        thread1,
      ]);
      expect(Actions.queueTask).toHaveBeenCalled();
    });

    it('applies mark-as-read shortcut to an unread focused thread', function () {
      AppEnv.commands.dispatch('core:mark-as-read');
      expect(TaskFactory.taskForSettingUnread).toHaveBeenCalled();
      const args = (TaskFactory.taskForSettingUnread as any).mostRecentCall.args[0];
      expect(args.threads).toEqual([thread1]);
      expect(args.unread).toBe(false);
    });

    it('updates the shortcut target when keyboard focus moves to another thread', function () {
      cursorThread = thread2;
      FocusedContentStore.trigger();

      AppEnv.commands.dispatch('core:archive-item');
      expect((TaskFactory.tasksForArchiving as any).mostRecentCall.args[0].threads).toEqual([
        thread2,
      ]);
    });
  });

  describe('when threads are selected', function () {
    beforeEach(function () {
      cursorThread = thread2;
      selectionSubject.onNext([thread1]);
      mount();
    });

    it('shows the visible selection bar and hides the keyboard-focus fallback', function () {
      expect(container.querySelector('.absolute')).not.toBeNull();
      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).toBeNull();
    });

    it('applies shortcuts to the selected threads rather than the focused thread', function () {
      AppEnv.commands.dispatch('core:archive-item');
      expect((TaskFactory.tasksForArchiving as any).mostRecentCall.args[0].threads).toEqual([
        thread1,
      ]);
    });

    it('switches cleanly to the focused thread without duplicate handlers when selection is cleared', function () {
      selectionSubject.onNext([]);

      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).not.toBeNull();
      AppEnv.commands.dispatch('core:star-item');
      expect((TaskFactory.taskForInvertingStarred as any).callCount).toBe(1);
      expect((TaskFactory.taskForInvertingStarred as any).mostRecentCall.args[0].threads).toEqual([
        thread2,
      ]);
    });
  });

  describe('when no threads are selected and keyboard focus should not apply', function () {
    it('does not bind shortcuts when no thread is focused', function () {
      cursorThread = null;
      mount();

      expect(container.querySelector('.absolute')).toBeNull();
      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).toBeNull();
      AppEnv.commands.dispatch('core:archive-item');
      expect(TaskFactory.tasksForArchiving).not.toHaveBeenCalled();
    });

    it('does not bind shortcuts when the focused thread is not in the current list', function () {
      cursorThread = makeThread('other-folder-thread');
      mount();

      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).toBeNull();
      AppEnv.commands.dispatch('core:archive-item');
      expect(TaskFactory.tasksForArchiving).not.toHaveBeenCalled();
    });

    it('does not bind shortcuts when a non-root sheet is pushed on top', function () {
      cursorThread = thread1;
      topSheet = { root: false };
      mount();

      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).toBeNull();
      AppEnv.commands.dispatch('core:archive-item');
      expect(TaskFactory.tasksForArchiving).not.toHaveBeenCalled();
    });

    it('does not bind shortcuts when a thread is opened (focused)', function () {
      cursorThread = thread1;
      focusedThread = thread1;
      mount();

      expect(container.querySelector('.invisible-keyboard-focus-toolbar')).toBeNull();
      AppEnv.commands.dispatch('core:archive-item');
      expect(TaskFactory.tasksForArchiving).not.toHaveBeenCalled();
    });
  });
});
