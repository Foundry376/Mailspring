import SpamFollowUps, { MoveFollowUpsToSpamKey } from '../src/spam-follow-ups';
import MailRulesStore from '../src/flux/stores/mail-rules-store';
import MailRulesProcessor from '../src/mail-rules-processor';
import { DatabaseChangeRecord } from '../src/flux/stores/database-change-record';
import { Message } from '../src/flux/models/message';
import { Contact } from '../src/flux/models/contact';
import { Folder } from '../src/flux/models/folder';
import { ChangeFolderTask } from '../src/flux/tasks/change-folder-task';
import CategoryStore from '../src/flux/stores/category-store';
import DatabaseStore from '../src/flux/stores/database-store';
import { AccountStore } from '../src/flux/stores/account-store';
import * as Actions from '../src/flux/actions';

describe('SpamFollowUps', function () {
  const now = Date.now();
  const me = new Contact({ email: 'me@work.test' });
  const spammer = new Contact({ email: 'spammer@example.test' });
  const spam = new Folder({ id: 'f-spam', accountId: 'a', role: 'spam', path: 'Spam' } as any);
  let thread: Message[];

  function message(id: string, folderId: string, attrs: Partial<Message> = {}) {
    return new Message({
      id,
      accountId: 'a',
      threadId: 't',
      date: new Date(now),
      draft: false,
      from: [spammer],
      to: [me],
      cc: [],
      bcc: [],
      folders: { [folderId]: 0 },
      ...attrs,
    });
  }

  // Runs one arriving message through the store, as a `rulesReady` delta, with its
  // conversation's other messages in the database.
  function arrive(followUp: Message, others: Message[]) {
    thread = [...others, followUp];
    MailRulesStore._onDatabaseChanged(
      new DatabaseChangeRecord<Message>({
        type: 'persist',
        objectClass: Message.name,
        objects: [followUp],
        objectsRawJSON: [{ id: followUp.id, rulesReady: true }],
      })
    );
  }

  // The thread ids the engine is sent: it reads `threadIds` whenever the key is present.
  function movedThreadIds() {
    return (Actions.queueTask as any).calls
      .map((c) => c.args[0])
      .filter((t) => t instanceof ChangeFolderTask)
      .flatMap((t: ChangeFolderTask) => {
        const json = t.toJSON();
        expect(json.folder.id).toBe('f-spam');
        expect(json.aid).toBe('a');
        expect(t.canBeUndone).toBe(false);
        return json.threadIds;
      });
  }

  beforeEach(function () {
    this.autoSince = MailRulesStore._autoSince;
    MailRulesStore._autoSince = now - 60 * 1000;
    spyOn(AppEnv, 'isMainWindow').andReturn(true);
    AppEnv.config.set(MoveFollowUpsToSpamKey, true);
    spyOn(Actions, 'queueTask');
    spyOn(MailRulesProcessor, 'processMessages');
    spyOn(CategoryStore, 'getSpamCategory').andReturn(spam);
    spyOn(AccountStore, 'accountForEmail').andCallFake((email: string) =>
      email === 'me@work.test' ? { id: 'a' } : null
    );
    spyOn(DatabaseStore, 'findAll').andCallFake(() => ({
      where: () => Promise.resolve(thread),
    }));
  });

  afterEach(function () {
    MailRulesStore._autoSince = this.autoSince;
    AppEnv.config.unset(MoveFollowUpsToSpamKey);
  });

  // The store moves follow-ups before rules run, so rules being called means the check ended.
  const checked = () => (MailRulesProcessor.processMessages as any).callCount > 0;

  it('moves a follow-up to a conversation that is entirely in Spam, and keeps it from the rules', function () {
    const followUp = message('new', 'f-inbox');
    arrive(followUp, [message('old-1', 'f-spam'), message('old-2', 'f-spam')]);
    waitsFor(checked);
    runs(() => {
      expect(movedThreadIds()).toEqual(['t']);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([]);
    });
  });

  it("counts the user's own replies in Sent as neither in nor out of Spam", function () {
    const reply = message('reply', 'f-sent', { from: [me], to: [spammer] });
    arrive(message('new', 'f-inbox'), [message('old', 'f-spam'), reply]);
    waitsFor(checked);
    runs(() => expect(movedThreadIds()).toEqual(['t']));
  });

  it('leaves a follow-up alone when another incoming message is in the Inbox', function () {
    const followUp = message('new', 'f-inbox');
    arrive(followUp, [message('old', 'f-spam'), message('restored', 'f-inbox')]);
    waitsFor(checked);
    runs(() => {
      expect(movedThreadIds()).toEqual([]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([followUp]);
    });
  });

  it("does not move the user's own reply", function () {
    const ownReply = message('new', 'f-inbox', { from: [me], to: [spammer], bcc: [me] });
    arrive(ownReply, [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => expect(movedThreadIds()).toEqual([]));
  });

  it('does not move a message that starts a conversation', function () {
    arrive(message('new', 'f-inbox'), []);
    waitsFor(checked);
    runs(() => expect(movedThreadIds()).toEqual([]));
  });

  it('leaves messages to the rules when the preference is off', function () {
    AppEnv.config.set(MoveFollowUpsToSpamKey, false);
    const followUp = message('new', 'f-inbox');
    arrive(followUp, [message('old', 'f-spam')]);
    expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([followUp]);
    expect(DatabaseStore.findAll).not.toHaveBeenCalled();
    expect(Actions.queueTask).not.toHaveBeenCalled();
  });

  it('is off by default, and only acts in the main window', function () {
    AppEnv.config.unset(MoveFollowUpsToSpamKey);
    expect(SpamFollowUps.isEnabled()).toBe(false);
    AppEnv.config.set(MoveFollowUpsToSpamKey, true);
    expect(SpamFollowUps.isEnabled()).toBe(true);
    (AppEnv.isMainWindow as any).andReturn(false);
    expect(SpamFollowUps.isEnabled()).toBe(false);
  });
});
