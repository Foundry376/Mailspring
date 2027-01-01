import _ from 'underscore';
import { Message } from './flux/models/message';
import { Folder } from './flux/models/folder';
import { Contact } from './flux/models/contact';
import * as Actions from './flux/actions';
import { ChangeFolderTask } from './flux/tasks/change-folder-task';
import CategoryStore from './flux/stores/category-store';
import DatabaseStore from './flux/stores/database-store';

export const MoveFollowUpsToSpamKey = 'core.reading.moveFollowUpsToSpam';

/**
Moves a new message to Spam when the conversation it belongs to is already there. Servers
judge each message on its own, so a reply in a conversation the user marked as spam can land
in the Inbox and bring the whole conversation back into view.

A conversation counts as in Spam when every other message in it is in the account's Spam
folder and nowhere else, and someone other than the user sent at least one of them. Anything
elsewhere leaves the new message where the server put it: a message restored with Not Spam,
or a reply or draft of the user's, which says they chose to answer. Messages from others
arriving in the same batch are not evidence either way. Only new messages move, never the
user's own.

Gmail is handled like any other account: its Spam is a folder, and a Gmail message in Spam has
no other copy, while one the user archived is in All Mail and so keeps the conversation out.
 */
class SpamFollowUps {
  /** Only the main window acts: every window receives each delta. */
  isEnabled() {
    return AppEnv.isMainWindow() && !!AppEnv.config.get(MoveFollowUpsToSpamKey);
  }

  /**
   * Queues the moves and returns the messages left where they arrived. If a lookup fails it
   * rejects with nothing queued, so the caller can treat every message as left.
   */
  async moveFollowUpsToSpam(messages: Message[]): Promise<Message[]> {
    const arriving = new Set(messages.map((m) => m.id));
    const moved = new Set<string>();
    const tasks: ChangeFolderTask[] = [];

    const byAccount = _.groupBy(messages, (m) => m.accountId);
    for (const accountId of Object.keys(byAccount)) {
      const spam = CategoryStore.getSpamCategory(accountId);
      if (!(spam instanceof Folder)) continue;

      const followUps: Message[] = [];
      for (const message of byAccount[accountId]) {
        if (this._isFromUser(message)) continue;
        if (await this._conversationIsInSpam(message, spam, arriving)) {
          followUps.push(message);
        }
      }
      if (followUps.length === 0) continue;

      // By message, not thread: a move to Spam takes every copy, and the engine looks a
      // thread's messages up again when it runs, so a reply sent meanwhile would go too.
      // Not undoable: the user did not take this action, so Undo should not reverse it.
      tasks.push(
        new ChangeFolderTask({
          folder: spam,
          messages: followUps,
          source: 'Spam Follow-ups',
          canBeUndone: false,
        })
      );
      followUps.forEach((m) => moved.add(m.id));
    }

    tasks.forEach((task) => Actions.queueTask(task));
    return messages.filter((m) => !moved.has(m.id));
  }

  async _conversationIsInSpam(message: Message, spam: Folder, arriving: Set<string>) {
    const thread = await DatabaseStore.findAll<Message>(Message).where({
      threadId: message.threadId,
    });
    const others = thread.filter((m) => !arriving.has(m.id) || this._isFromUser(m));
    return (
      others.some((m) => !this._isFromUser(m)) &&
      others.every((m) => {
        const folderIds = m.folderIds();
        return folderIds.length > 0 && folderIds.every((id) => id === spam.id);
      })
    );
  }

  // From any of the user's accounts: they may answer one account's mail from another.
  _isFromUser(message: Message) {
    return message.from.some((c: Contact) => c.isMe());
  }
}

export default new SpamFollowUps();
