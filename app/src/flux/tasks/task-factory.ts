import { ChangeFolderTask } from './change-folder-task';
import { ChangeLabelsTask } from './change-labels-task';
import { ChangeUnreadTask } from './change-unread-task';
import { ChangeStarredTask } from './change-starred-task';
import CategoryStore from '../stores/category-store';
import { Thread } from '../models/thread';
import { Label } from '../models/label';
import { Folder } from '../models/folder';
import { Task } from '../tasks/task';

export const TaskFactory = {
  tasksForThreadsByAccountId(
    threads: Thread[],
    callback: (accountThreads: Thread[], accountId: string) => Task | Task[]
  ) {
    const byAccount: { [accountId: string]: { accountThreads: Thread[]; accountId: string } } = {};
    threads.forEach((thread) => {
      if (!(thread instanceof Thread)) {
        throw new Error('tasksForThreadsByAccountId: `threads` must be instances of Thread');
      }
      const { accountId } = thread;
      if (!byAccount[accountId]) {
        byAccount[accountId] = { accountThreads: [], accountId: accountId };
      }
      byAccount[accountId].accountThreads.push(thread);
    });

    const tasks: Task[] = [];
    Object.values(byAccount).forEach(({ accountThreads, accountId }) => {
      const taskOrTasks = callback(accountThreads, accountId);
      if (taskOrTasks && taskOrTasks instanceof Array) {
        tasks.push(...taskOrTasks);
      } else if (taskOrTasks) {
        tasks.push(taskOrTasks as Task);
      }
    });
    return tasks;
  },

  // Whether the spam action for `threads` is Not Spam rather than Mark as Spam. A thread's
  // folders are the union of its messages', so a conversation marked as spam whose follow-up
  // the server let into the Inbox is in both: viewed from Spam it offers Not Spam, from
  // anywhere else Mark as Spam, which moves every copy. Without a view (a popout) a thread
  // is in Spam when Spam is its only folder apart from Sent and Drafts, which hold the
  // user's own replies rather than mail a filter could have let through.
  threadsAreInSpam({
    threads,
    perspective,
  }: {
    threads: Thread[];
    perspective?: { categoriesSharedRole(): string } | null;
  }) {
    if (perspective && perspective.categoriesSharedRole() === 'spam') {
      return true;
    }
    return threads.every((thread) => {
      const folders = thread.folders || [];
      return (
        folders.some((f) => f.role === 'spam') &&
        folders.every((f) => ['spam', 'sent', 'drafts'].includes(f.role))
      );
    });
  },

  tasksForMarkingAsSpam({ threads, source }: { threads: Thread[]; source: string }) {
    return this.tasksForThreadsByAccountId(threads, (accountThreads, accountId) => {
      const folder = CategoryStore.getSpamCategory(accountId);
      if (!folder) return null;
      return new ChangeFolderTask({ folder, source, threads: accountThreads });
    });
  },

  // Only the Spam copies move. Without the scope the engine would also pull a thread's
  // archived or filed copies into the Inbox, whichever view the action came from.
  tasksForMarkingNotSpam({ threads, source }: { threads: Thread[]; source: string }) {
    return this.tasksForThreadsByAccountId(threads, (accountThreads, accountId) => {
      const inbox = CategoryStore.getInboxCategory(accountId);
      const spam = CategoryStore.getSpamCategory(accountId);
      const sourceFolderIds = spam instanceof Folder ? [spam.id] : [];

      const folder = inbox instanceof Label ? CategoryStore.getAllMailCategory(accountId) : inbox;
      if (!(folder instanceof Folder)) return null;
      return new ChangeFolderTask({ folder, threads: accountThreads, source, sourceFolderIds });
    });
  },

  // Pass the perspective the user archived from so only the copies it shows move; a
  // self-sent message archived from Sent otherwise loses its Inbox copy instead. Callers
  // with no view (MCP, notifications, send-and-archive) omit it and get the engine's
  // default: every copy outside Sent and Drafts. Gmail archive removes the Inbox label,
  // which is not a placement, so it is never scoped.
  tasksForArchiving({
    threads,
    source,
    perspective,
  }: {
    threads: Thread[];
    source: string;
    perspective?: { sourceFolderIdsForAccount(accountId: string): string[] };
  }) {
    return this.tasksForThreadsByAccountId(threads, (accountThreads, accountId) => {
      const inbox = CategoryStore.getInboxCategory(accountId);
      if (inbox instanceof Label) {
        return new ChangeLabelsTask({
          labelsToRemove: [inbox],
          labelsToAdd: [],
          threads: accountThreads,
          source,
        });
      }

      const archive = CategoryStore.getArchiveCategory(accountId);
      if (!archive) return null;
      return new ChangeFolderTask({
        folder: archive,
        threads: accountThreads,
        source,
        sourceFolderIds: perspective ? perspective.sourceFolderIdsForAccount(accountId) : [],
      });
    });
  },

  tasksForMovingToTrash({ threads, source }: { threads: Thread[]; source: string }) {
    return this.tasksForThreadsByAccountId(threads, (accountThreads, accountId) => {
      const trash = CategoryStore.getTrashCategory(accountId) as any;
      if (!trash) return null;
      return new ChangeFolderTask({ folder: trash, threads: accountThreads, source });
    });
  },

  taskForInvertingUnread({
    threads,
    source,
    canBeUndone,
  }: {
    threads: Thread[];
    source: string;
    canBeUndone?: boolean;
  }) {
    const unread = threads.every((t) => t.unread === false);
    return new ChangeUnreadTask({ threads, unread, source, canBeUndone });
  },

  taskForSettingUnread({
    threads,
    unread,
    source,
    canBeUndone,
  }: {
    threads: Thread[];
    source: string;
    unread: boolean;
    canBeUndone?: boolean;
  }) {
    return new ChangeUnreadTask({ threads, unread, source, canBeUndone });
  },

  taskForInvertingStarred({ threads, source }: { threads: Thread[]; source: string }) {
    const starred = threads.every((t) => t.starred === false);
    return new ChangeStarredTask({ threads, starred, source });
  },
};
