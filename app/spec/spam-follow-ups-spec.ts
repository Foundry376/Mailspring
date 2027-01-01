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
  const meElsewhere = new Contact({ email: 'me@home.test' });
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

  // Runs arriving messages through the store, as a `rulesReady` delta, with their
  // conversation's other messages in the database.
  function arrive(arriving: Message | Message[], others: Message[]) {
    const messages = [].concat(arriving) as Message[];
    thread = [...others, ...messages];
    MailRulesStore._onDatabaseChanged(
      new DatabaseChangeRecord<Message>({
        type: 'persist',
        objectClass: Message.name,
        objects: messages,
        objectsRawJSON: messages.map(({ id }) => ({ id, rulesReady: true })),
      })
    );
  }

  // The message ids the engine is sent. It ignores them if there is a `threadIds` key at all.
  function movedIds() {
    return (Actions.queueTask as any).calls
      .map((c) => c.args[0])
      .filter((t) => t instanceof ChangeFolderTask)
      .flatMap((t: ChangeFolderTask) => {
        const json = t.toJSON();
        expect(json.folder.id).toBe('f-spam');
        expect(json.aid).toBe('a');
        expect(t.canBeUndone).toBe(false);
        expect('threadIds' in json).toBe(false);
        return json.messageIds;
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
    spyOn(AccountStore, 'accountForEmail').andCallFake(
      (email: string) => ({ 'me@work.test': { id: 'a' }, 'me@home.test': { id: 'b' } })[email]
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
      expect(movedIds()).toEqual(['new']);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([]);
    });
  });

  it('leaves a follow-up alone when the user replied in the conversation', function () {
    const followUp = message('new', 'f-inbox');
    const reply = message('reply', 'f-sent', { from: [me], to: [spammer] });
    arrive(followUp, [message('old', 'f-spam'), reply]);
    waitsFor(checked);
    runs(() => {
      expect(movedIds()).toEqual([]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([followUp]);
    });
  });

  it('leaves a follow-up alone when the user has a draft in the conversation', function () {
    const draft = message('draft', 'f-drafts', { from: [me], to: [spammer], draft: true });
    arrive(message('new', 'f-inbox'), [message('old', 'f-spam'), draft]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it('moves a follow-up when the reply the user sent is in Spam too', function () {
    const reply = message('reply', 'f-spam', { from: [me], to: [spammer] });
    arrive(message('new', 'f-inbox'), [message('old', 'f-spam'), reply]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual(['new']));
  });

  it("leaves an answer to the user's own message alone, though that message is in Spam", function () {
    const own = message('own', 'f-spam', { from: [me], to: [spammer] });
    arrive(message('new', 'f-inbox'), [own]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it('moves every follow-up that arrives together', function () {
    arrive([message('new-1', 'f-inbox'), message('new-2', 'f-inbox')], [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual(['new-1', 'new-2']));
  });

  it("moves nothing when the user's own message arrives with the follow-up", function () {
    const own = message('own', 'f-inbox', { from: [meElsewhere], cc: [me] });
    arrive([own, message('new', 'f-inbox')], [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it('leaves a follow-up alone when an earlier message is also elsewhere, or nowhere', function () {
    const alsoInTrash = message('old', 'f-spam', { folders: { 'f-spam': 0, 'f-trash': 0 } });
    arrive(message('new', 'f-inbox'), [alsoInTrash]);
    waitsFor(checked);
    runs(() => {
      expect(movedIds()).toEqual([]);
      (MailRulesProcessor.processMessages as any).reset();
      const nowhere = message('old-2', 'f-spam', { folders: {} });
      arrive(message('new', 'f-inbox'), [message('old', 'f-spam'), nowhere]);
    });
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it('leaves a follow-up alone when another incoming message is in the Inbox', function () {
    const followUp = message('new', 'f-inbox');
    arrive(followUp, [message('old', 'f-spam'), message('restored', 'f-inbox')]);
    waitsFor(checked);
    runs(() => {
      expect(movedIds()).toEqual([]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([followUp]);
    });
  });

  it("does not move the user's own reply", function () {
    const ownReply = message('new', 'f-inbox', { from: [me], to: [spammer], bcc: [me] });
    arrive(ownReply, [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it("does not move the user's own reply from another of their accounts", function () {
    const ownReply = message('new', 'f-inbox', { from: [meElsewhere], to: [spammer], cc: [me] });
    arrive(ownReply, [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
  });

  it('moves nothing and gives every message to the rules when a lookup fails', function () {
    const followUps = [message('new-1', 'f-inbox'), message('new-2', 'f-inbox')];
    let lookups = 0;
    (DatabaseStore.findAll as any).andCallFake(() => ({
      where: () =>
        ++lookups === 1 ? Promise.resolve(thread) : Promise.reject(new Error('expected')),
    }));
    arrive(followUps, [message('old', 'f-spam')]);
    waitsFor(checked);
    runs(() => {
      expect(lookups).toBe(2);
      expect(movedIds()).toEqual([]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith(followUps);
    });
  });

  it('does not move a message that starts a conversation', function () {
    arrive(message('new', 'f-inbox'), []);
    waitsFor(checked);
    runs(() => expect(movedIds()).toEqual([]));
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
