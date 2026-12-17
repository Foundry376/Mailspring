/* eslint global-require: 0*/
import {
  localized,
  Thread,
  Actions,
  Message,
  TaskFactory,
  DatabaseStore,
  MailboxPerspective,
  CategoryStore,
  GetMessageRFC2822Task,
  SyncbackDraftTask,
  DraftFactory,
  AccountStore,
  TaskQueue,
  EmlUtils,
} from 'mailspring-exports';

type TemplateItem =
  | {
      label: string;
      click: () => void;
    }
  | { type: 'separator' };

const isInbox = (thread: Thread) => thread.categories.some((c) => c.role === 'inbox');

/**
 * The standard menu for one or more threads. `perspective` is the mailbox the threads are
 * listed in. Without one (Views, which list threads from anywhere), Archive and Trash are
 * offered from the threads' own folders and their tasks move every placement rather than
 * scoping the move to a source folder.
 */
export default class ThreadListContextMenu {
  threadIds: string[];
  accountIds: string[];
  threads?: Thread[];
  perspective: MailboxPerspective | null;
  source: string;

  constructor({
    threadIds = [],
    accountIds = [],
    perspective = null,
    source = 'Context Menu: Thread List',
  }: {
    threadIds: string[];
    accountIds: string[];
    perspective?: MailboxPerspective | null;
    source?: string;
  }) {
    this.threadIds = threadIds;
    this.accountIds = accountIds;
    this.perspective = perspective;
    this.source = source;
  }

  menuItemTemplate() {
    return DatabaseStore.modelify<Thread>(Thread, this.threadIds)
      .then((threads) => {
        this.threads = threads;

        return Promise.all<TemplateItem>([
          this.findWithFrom(),
          this.findWithSubject(),
          { type: 'separator' },
          this.replyItem(),
          this.replyAllItem(),
          this.forwardItem(),
          this.forwardAsAttachmentItem(),
          { type: 'separator' },
          this.archiveItem(),
          this.markAsReadItem(),
          this.starItem(),
          { type: 'separator' },
          this.trashItem(),
          this.markAsSpamItem(),
          { type: 'separator' },
          this.createMailboxLinkItem(),
          { type: 'separator' },
          this.saveAsEmlItem(),
        ]);
      })
      .then((menuItems) => {
        const compacted = menuItems.filter(Boolean);
        return compacted.filter((item, index) => {
          if ((item as any).type !== 'separator') return true;
          // Remove leading, trailing, and consecutive separators
          if (index === 0 || index === compacted.length - 1) return false;
          if ((compacted[index - 1] as any).type === 'separator') return false;
          return true;
        });
      });
  }

  findWithFrom(): TemplateItem | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }
    const first = this.threads[0];
    const from = first.participants.find((p) => !p.isMe()) || first.participants[0];
    if (!from) {
      return null;
    }

    return {
      label: localized(`Search for`) + ' ' + from.email,
      click: () => {
        Actions.searchQuerySubmitted(`"${from.email.replace('"', '""')}"`);
      },
    };
  }

  findWithSubject(): TemplateItem | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }
    const subject = this.threads[0].subject;

    return {
      label:
        localized(`Search for`) +
        ' ' +
        (subject.length > 35 ? `${subject.substr(0, 35)}...` : subject),
      click: () => {
        Actions.searchQuerySubmitted(`subject:"${subject}"`);
      },
    };
  }

  replyItem(): TemplateItem | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }
    return {
      label: localized('Reply'),
      click: () => {
        Actions.composeReply({
          threadId: this.threadIds[0],
          popout: true,
          type: 'reply',
          behavior: 'prefer-existing-if-pristine',
        });
      },
    };
  }

  replyAllItem(): Promise<TemplateItem> | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }

    return DatabaseStore.findBy<Message>(Message, { threadId: this.threadIds[0] })
      .order(Message.attributes.date.descending())
      .limit(1)
      .then((message) => {
        if (message && message.canReplyAll()) {
          return {
            label: localized('Reply All'),
            click: () => {
              Actions.composeReply({
                threadId: this.threadIds[0],
                popout: true,
                type: 'reply-all',
                behavior: 'prefer-existing-if-pristine',
              });
            },
          };
        }
        return null;
      });
  }

  forwardItem(): TemplateItem | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }
    return {
      label: localized('Forward'),
      click: () => {
        Actions.composeForward({ threadId: this.threadIds[0], popout: true });
      },
    };
  }

  forwardAsAttachmentItem(): TemplateItem | null {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }
    return {
      label: localized('Forward as Attachment'),
      click: async () => {
        const thread = this.threads[0];
        const staged = await EmlUtils.stageThreadAsEml(thread.id, {
          filename: 'Forwarded Message.eml',
        });

        if (!staged) {
          AppEnv.showErrorDialog(
            localized('Could not download the original message. Please try again.')
          );
          return;
        }
        const { message, filePath } = staged;

        const account = AccountStore.accountForId(message.accountId);
        const draft = await DraftFactory.createDraft({
          subject: `Fwd: ${message.subject || ''}`,
          from: [account.defaultMe()],
          accountId: message.accountId,
        });

        const syncTask = new SyncbackDraftTask({ draft });
        Actions.queueTask(syncTask);
        await TaskQueue.waitForPerformLocal(syncTask);

        Actions.addAttachment({
          filePath,
          headerMessageId: draft.headerMessageId,
          onCreated: () => {
            EmlUtils.discardStagedEml(filePath);
            Actions.composePopoutDraft(draft.headerMessageId);
          },
        });
      },
    };
  }

  archiveItem(): TemplateItem | null {
    const { perspective } = this;
    const allowed = perspective
      ? perspective.canArchiveThreads(this.threads)
      : this.threads.some(isInbox) &&
        AccountStore.accountsForItems(this.threads).every((acc) => acc.canArchiveThreads());
    if (!allowed) {
      return null;
    }
    return {
      label: localized('Archive'),
      click: () => {
        const tasks = TaskFactory.tasksForArchiving({
          source: this.source,
          threads: this.threads,
          perspective,
        });
        Actions.queueTasks(tasks);
      },
    };
  }

  trashItem(): TemplateItem | null {
    const { perspective } = this;
    const allowed = perspective
      ? perspective.canMoveThreadsTo(this.threads, 'trash')
      : !this.threads.every((t) => t.categories.some((c) => c.role === 'trash')) &&
        AccountStore.accountsForItems(this.threads).every(
          (acc) => CategoryStore.getCategoryByRole(acc, 'trash') !== null
        );
    if (!allowed) {
      return null;
    }
    return {
      label: localized('Trash'),
      click: () => {
        const tasks = TaskFactory.tasksForMovingToTrash({
          source: this.source,
          threads: this.threads,
        });
        Actions.queueTasks(tasks);
      },
    };
  }

  markAsReadItem(): TemplateItem | null {
    const unread = this.threads.every((t) => t.unread === false);
    const dir = unread ? localized('Unread') : localized('Read');

    return {
      label: localized(`Mark as %@`, dir),
      click: () => {
        Actions.queueTask(
          TaskFactory.taskForInvertingUnread({
            source: this.source,
            threads: this.threads,
          })
        );
      },
    };
  }

  markAsSpamItem(): TemplateItem | null {
    const inSpam = TaskFactory.threadsAreInSpam({
      threads: this.threads,
      perspective: this.perspective,
    });
    const dir = inSpam ? localized('Not Spam') : localized('Spam');

    return {
      label: localized(`Mark as %@`, dir),
      click: () => {
        Actions.queueTasks(
          inSpam
            ? TaskFactory.tasksForMarkingNotSpam({
                source: this.source,
                threads: this.threads,
              })
            : TaskFactory.tasksForMarkingAsSpam({
                source: this.source,
                threads: this.threads,
              })
        );
      },
    };
  }

  starItem(): TemplateItem | null {
    const starred = this.threads.every((t) => t.starred === false);

    let label = localized('Star');
    if (!starred) {
      label = this.threadIds.length > 1 ? localized('Remove Stars') : localized('Remove Star');
    }

    return {
      label: label,
      click: () => {
        Actions.queueTask(
          TaskFactory.taskForInvertingStarred({
            source: this.source,
            threads: this.threads,
          })
        );
      },
    };
  }

  createMailboxLinkItem() {
    if (this.threadIds.length !== 1 || !this.threads[0]) {
      return null;
    }

    return {
      label: localized('Copy mailbox permalink'),
      click: async () => {
        const id = this.threadIds[0];
        const thread = await DatabaseStore.findBy<Thread>(Thread, { id }).limit(1);
        if (!thread) return;
        require('@electron/remote').clipboard.writeText(thread.getMailboxPermalink());
      },
    };
  }

  saveAsEmlItem(): TemplateItem {
    const label =
      this.threadIds.length > 1
        ? localized('Save %1$@ threads as .eml...', this.threadIds.length)
        : localized('Save as .eml...');

    return {
      label,
      click: async () => {
        if (this.threadIds.length === 1) {
          const thread = this.threads[0];
          const messages = await EmlUtils.newestExportableMessagesForThreadIds([thread.id]);
          if (!messages.length) return;

          const message = messages[0];
          const defaultFilename = EmlUtils.defaultEmlFilename(message.subject);

          AppEnv.showSaveDialog({ defaultPath: defaultFilename }, async (savePath: string) => {
            if (!savePath) return;
            const task = new GetMessageRFC2822Task({
              messageId: message.id,
              accountId: message.accountId,
              filepath: savePath,
            });
            Actions.queueTask(task);
          });
        } else {
          AppEnv.showOpenDialog(
            {
              title: localized('Save .eml files to...'),
              buttonLabel: localized('Save All'),
              properties: ['openDirectory', 'createDirectory'],
            },
            async (selected: string[]) => {
              if (!selected || selected.length === 0) return;
              const outputDir = selected[0];
              const path = require('path');

              const messages = await EmlUtils.newestExportableMessagesForThreadIds(
                this.threads.map((t) => t.id)
              );

              for (const message of messages) {
                const filename = EmlUtils.defaultEmlFilename(message.subject);

                const task = new GetMessageRFC2822Task({
                  messageId: message.id,
                  accountId: message.accountId,
                  filepath: path.join(outputDir, filename),
                });
                Actions.queueTask(task);
              }
            }
          );
        }
      },
    };
  }

  /** Pops the menu at `position` (window coordinates), or at the cursor. */
  displayMenu(position?: { x: number; y: number }) {
    this.menuItemTemplate().then((template) => {
      require('@electron/remote')
        .Menu.buildFromTemplate(template)
        .popup(position ? { x: Math.round(position.x), y: Math.round(position.y) } : {});
    });
  }
}
