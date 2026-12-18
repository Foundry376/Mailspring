import _ from 'underscore';
import { Message } from './flux/models/message';
import { Folder } from './flux/models/folder';
import { Contact } from './flux/models/contact';
import * as Actions from './flux/actions';
import { ChangeFolderTask } from './flux/tasks/change-folder-task';
import CategoryStore from './flux/stores/category-store';
import DatabaseStore from './flux/stores/database-store';
import { AccountStore } from './flux/stores/account-store';

export const MoveFollowUpsToSpamKey = 'core.reading.moveFollowUpsToSpam';

/**
Moves a new message to Spam when the conversation it belongs to is already there. Servers
judge each message on its own, so a reply in a conversation the user marked as spam can land
in the Inbox and bring the whole conversation back into view.

A conversation counts as in Spam when every other message in it that someone else sent is in
the account's Spam folder and nowhere else. The user's own messages (Sent, Drafts, anything
from the account) are not evidence either way, and neither are other messages arriving in the
same batch. One such message anywhere else, including one the user restored with Not Spam,
leaves the new message where the server put it. The conversation then moves to Spam the way
Mark as Spam moves it, which includes any reply of the user's in it.

Gmail is handled like any other account: its Spam is a folder, and a Gmail message in Spam has
no other copy, while one the user archived is in All Mail and so keeps the conversation out.
 */
class SpamFollowUps {
  /** Only the main window acts: every window receives each delta. */
  isEnabled() {
    return AppEnv.isMainWindow() && !!AppEnv.config.get(MoveFollowUpsToSpamKey);
  }

  /** Queues the moves and returns the messages left where they arrived. */
  async moveFollowUpsToSpam(messages: Message[]): Promise<Message[]> {
    const arriving = new Set(messages.map((m) => m.id));
    const moved = new Set<string>();

    const byAccount = _.groupBy(messages, (m) => m.accountId);
    for (const accountId of Object.keys(byAccount)) {
      const spam = CategoryStore.getSpamCategory(accountId);
      if (!(spam instanceof Folder)) continue;

      const followUps: Message[] = [];
      for (const message of byAccount[accountId]) {
        if (this._isFromAccount(message)) continue;
        try {
          if (await this._conversationIsInSpam(message, spam, arriving)) {
            followUps.push(message);
          }
        } catch (err) {
          console.warn(`Could not check whether ${message.id} follows up on spam`, err);
        }
      }
      if (followUps.length === 0) continue;

      // The thread moves, as Mark as Spam moves it: the engine reads a message-only task
      // as an empty thread list, since ChangeMailTask always sends `threadIds`. A move to
      // Spam takes every copy, and every other incoming message is already there.
      // Not undoable: the user did not take this action, so Undo should not reverse it.
      const task = new ChangeFolderTask({
        folder: spam,
        accountId,
        threadIds: _.uniq(followUps.map((m) => m.threadId)),
        source: 'Spam Follow-ups',
        canBeUndone: false,
      });
      Actions.queueTask(task);
      followUps.forEach((m) => moved.add(m.id));
    }

    return messages.filter((m) => !moved.has(m.id));
  }

  async _conversationIsInSpam(message: Message, spam: Folder, arriving: Set<string>) {
    const thread = await DatabaseStore.findAll<Message>(Message).where({
      threadId: message.threadId,
    });
    const othersIncoming = thread.filter(
      (m) => !arriving.has(m.id) && !m.draft && !this._isFromAccount(m)
    );
    return (
      othersIncoming.length > 0 &&
      othersIncoming.every((m) => {
        const folderIds = m.folderIds();
        return folderIds.length > 0 && folderIds.every((id) => id === spam.id);
      })
    );
  }

  _isFromAccount(message: Message) {
    return message.from.some(
      (c: Contact) => AccountStore.accountForEmail(c.email)?.id === message.accountId
    );
  }
}

export default new SpamFollowUps();
