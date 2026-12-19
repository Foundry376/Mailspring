import { ipcRenderer } from 'electron';
import MailspringStore from 'mailspring-store';
import { DraftEditingSession } from './draft-editing-session';
import DraftFactory, { ReplyType, ReplyBehavior } from './draft-factory';
import DatabaseStore from './database-store';
import { SendActionsStore } from './send-actions-store';
import FocusedContentStore from './focused-content-store';
import { SyncbackDraftTask } from '../tasks/syncback-draft-task';
import { SyncbackMetadataTask } from '../tasks/syncback-metadata-task';
import { SendDraftTask } from '../tasks/send-draft-task';
import { DestroyDraftTask } from '../tasks/destroy-draft-task';
import { Thread } from '../models/thread';
import { Contact } from '../models/contact';
import { Message } from '../models/message';
import * as Actions from '../actions';
import TaskQueue from './task-queue';
import MessageBodyProcessor from './message-body-processor';
import SoundRegistry from '../../registries/sound-registry';
import * as ExtensionRegistry from '../../registries/extension-registry';
import { localized } from '../../intl';
import { DatabaseChangeRecord } from './database-change-record';
import AttachmentStore from './attachment-store';

interface IThreadMessageModelOrId {
  thread?: Thread;
  threadId?: string;
  message?: Message;
  messageId?: string;
}

const { DefaultSendActionKey } = SendActionsStore;
const SendWaitForAddsMSec = 20 * 1000;
/*
Public: DraftStore responds to Actions that interact with Drafts and exposes
public getter methods to return Draft objects and sessions.

It also creates and queues {Task} objects to persist changes to the Mailspring
API.

Remember that a "Draft" is actually just a "Message" with `draft: true`.

Section: Drafts
*/
class DraftStore extends MailspringStore {
  _draftSessions: { [headerMessageId: string]: DraftEditingSession } = {};
  _draftsSending: { [headerMessageId: string]: boolean } = {};
  // Drafts whose Send is waiting for attachment adds. Kept apart from _draftsSending because the
  // message list replaces an inline composer with the sending message once that is set.
  _draftsAwaitingAddsToSend = new Set<string>();
  _pendingReplies = new Map<string, Promise<{ headerMessageId: string; draft: Message } | void>>();
  // Drafts created in this window that the sync engine hasn't reported saving yet. Until it
  // does, they are in no query result, so replying must look for them here.
  _draftsAwaitingFirstSave = new Set<string>();

  constructor() {
    super();
    this.listenTo(DatabaseStore, this._onDataChanged);
    this.listenTo(Actions.composeReply, this._onComposeReply);
    this.listenTo(Actions.composeForward, this._onComposeForward);
    this.listenTo(Actions.composeAndSendForward, this._onComposeAndSendForward);
    this.listenTo(Actions.composePopoutDraft, this._onPopoutDraft);
    this.listenTo(Actions.composeNewBlankDraft, this._onPopoutBlankDraft);
    this.listenTo(Actions.composeNewDraftToRecipient, this._onPopoutNewDraftToRecipient);
    this.listenTo(Actions.draftDeliveryFailed, this._onSendDraftFailed);
    this.listenTo(Actions.draftDeliverySucceeded, this._onSendDraftSuccess);
    this.listenTo(Actions.sendQuickReply, this._onSendQuickReply);

    if (AppEnv.isMainWindow()) {
      ipcRenderer.on('new-message', () => {
        Actions.composeNewBlankDraft();
      });
    }

    // Remember that these two actions only fire in the current window and
    // are picked up by the instance of the DraftStore in the current
    // window.
    this.listenTo(Actions.sendDraft, this._onSendDraft);
    this.listenTo(Actions.destroyDraft, this._onDestroyDraft);

    AppEnv.onBeforeUnload(this._onBeforeUnload);

    ipcRenderer.on('mailto', this._onHandleMailtoLink);
    ipcRenderer.on('mailfiles', this._onHandleMailFiles);

    setInterval(
      () => {
        // Slate is unable to properly clear it's caches, so we help it out
        // by flushing them periodically. We care about this a lot because
        // the app is on the same "web page" forever.
        require('slate').resetMemoization();
      },
      5 * 60 * 1000
    ); // 5 min
  }

  /**
  Fetch a {DraftEditingSession} for displaying and/or editing the
  draft with `headerMessageId`.

  @param {String} headerMessageId - The headerMessageId of the draft.
  @returns {Promise} - Resolves to an {DraftEditingSession} for the draft once it has been prepared
  */
  async sessionForClientId(headerMessageId: string) {
    if (!headerMessageId) {
      throw new Error('DraftStore::sessionForClientId requires a headerMessageId');
    }
    if (!this._draftSessions[headerMessageId]) {
      this._draftSessions[headerMessageId] = this._createSession(headerMessageId);
    }
    await this._draftSessions[headerMessageId].prepare();
    return this._draftSessions[headerMessageId];
  }

  // Public: Look up the sending state of the given draft headerMessageId.
  // In popout windows the existance of the window is the sending state.
  isSendingDraft(headerMessageId: string) {
    return this._draftsSending[headerMessageId] || false;
  }

  // Public: Whether Send was pressed for the draft and is waiting for its attachments to land.
  isAwaitingAddsToSend(headerMessageId: string) {
    return this._draftsAwaitingAddsToSend.has(headerMessageId);
  }

  _doneWithSession(session: DraftEditingSession) {
    session.teardown();
    delete this._draftSessions[session.headerMessageId];
    this._draftsAwaitingFirstSave.delete(session.headerMessageId);
  }

  _cleanupAllSessions() {
    Object.values(this._draftSessions).forEach((session) => {
      this._doneWithSession(session);
    });
  }

  _onBeforeUnload = (readyToUnload: () => void) => {
    const promises = [];

    // Normally we'd just append all promises, even the ones already
    // fulfilled (nothing to save), but in this case we only want to
    // block window closing if we have to do real work. Calling
    // window.close() within on onbeforeunload could do weird things.
    Object.values(this._draftSessions).forEach((session) => {
      const draft = session.draft();
      if (!draft || !draft.id) {
        return;
      }

      // Only delete pristine drafts if we're in popout composers. From the
      // main window we can't know if the draft session may also be open in
      // a popout and have content there.
      if (draft.pristine && !AppEnv.isMainWindow()) {
        Actions.queueTask(
          new DestroyDraftTask({
            messageIds: [draft.id],
            accountId: draft.accountId,
          })
        );
        AttachmentStore.deleteFilesOwnedByDraft(draft.files);
      } else if (session.changes.isDirty()) {
        promises.push(session.changes.commit());
      }
    });

    if (promises.length > 0) {
      let done = () => {
        done = null;
        this._draftSessions = {};
        // We have to wait for accumulateAndTrigger() in the DatabaseStore to
        // send events to ActionBridge before closing the window.
        setTimeout(readyToUnload, 15);
      };

      // Stop and wait before closing, but never wait for more than 700ms.
      // We may not be able to save the draft once the main window has closed
      // and the mailsync bridge is unavailable, don't want to hang forever.
      setTimeout(() => {
        if (done) done();
      }, 700);
      Promise.all(promises).then(() => {
        if (done) done();
      });
      return false;
    }

    // Continue closing
    return true;
  };

  _onDataChanged = (change: DatabaseChangeRecord<Message>) => {
    if (change.objectClass !== Message.name) {
      return;
    }
    for (const msg of change.objects) {
      this._draftsAwaitingFirstSave.delete(msg.headerMessageId);
    }
    const drafts = change.objects.filter((msg) => msg.draft);
    if (drafts.length === 0) {
      return;
    }

    // if the user has canceled an undo send, ensure we no longer show "sending..."
    // this is a fake status!
    for (const draft of drafts) {
      if (this._draftsSending[draft.headerMessageId]) {
        const m = draft.metadataForPluginId('send-later') as any;
        if (m && m.isUndoSend && !m.expiration) {
          delete this._draftsSending[draft.headerMessageId];
        }
      }
    }

    // allow draft editing sessions to update
    this.trigger(change);
  };

  _onSendQuickReply = async (context: IThreadMessageModelOrId, body: string) => {
    if (AppEnv.config.get('core.sending.sounds')) {
      SoundRegistry.playSound('hit-send');
    }

    const resolved = await this._modelifyContext(context);
    if (!resolved.message || !resolved.thread) return;

    const draft = await DraftFactory.createDraftForReply({ ...resolved, type: 'reply' });
    draft.body = `${body}\n\n${draft.body}`;
    draft.pristine = false;

    const t = new SyncbackDraftTask({ draft });
    Actions.queueTask(t);
    await TaskQueue.waitForPerformLocal(t);
    Actions.sendDraft(draft.headerMessageId);
  };

  _onComposeReply = async ({
    thread,
    threadId,
    message,
    messageId,
    popout,
    type,
    behavior,
  }: IThreadMessageModelOrId & {
    popout?: boolean;
    type: ReplyType;
    behavior: ReplyBehavior;
  }) => {
    // A second identical request (a double-clicked Reply, a repeated shortcut) shares the first
    // until the new draft has a session; candidateDraftForUpdating finds it there from then on.
    // The entry is dropped at that point, not when the save completes, so a save that never
    // completes can't hold every later reply to the message.
    const key = JSON.stringify([
      thread?.id || threadId,
      message?.id || messageId,
      type,
      behavior,
      !!popout,
    ]);
    const pending = this._pendingReplies.get(key);
    if (pending) return pending;

    let operation: Promise<{ headerMessageId: string; draft: Message } | void> = null;
    const release = () => {
      if (operation && this._pendingReplies.get(key) === operation) {
        this._pendingReplies.delete(key);
      }
    };
    operation = (async () => {
      const resolved = await this._modelifyContext({ thread, threadId, message, messageId });
      if (!resolved.message || !resolved.thread) return;
      const draft = await DraftFactory.createOrUpdateDraftForReply({
        ...resolved,
        type,
        behavior,
      });
      // Creates the draft's session before its first await.
      const finalized = this._finalizeAndPersistNewMessage(draft, { popout });
      release();
      return finalized;
    })();
    this._pendingReplies.set(key, operation);
    // Also covers a failure before the first await, when `operation` wasn't assigned yet.
    operation.then(release, release);
    return operation;
  };

  _onComposeForward = async ({
    thread,
    threadId,
    message,
    messageId,
    popout,
  }: IThreadMessageModelOrId & { popout?: boolean }) => {
    return await this._composeForward({
      thread: thread,
      threadId: threadId,
      message: message,
      messageId: messageId,
      popout: popout,
    });
  };

  _onComposeAndSendForward = async ({
    thread,
    threadId,
    message,
    messageId,
    to,
  }: IThreadMessageModelOrId & { to?: Contact[] }) => {
    const { headerMessageId, draft } = await this._composeForward(
      {
        thread: thread,
        threadId: threadId,
        message: message,
        messageId: messageId,
      },
      to
    );
    Actions.sendDraft(headerMessageId);
  };

  _composeForward = async (
    {
      thread,
      threadId,
      message,
      messageId,
      popout,
    }: IThreadMessageModelOrId & { popout?: boolean },
    to?: Contact[]
  ) => {
    const resolved = await this._modelifyContext({ thread, threadId, message, messageId });
    if (!resolved.message || !resolved.thread) return;
    const draft = await DraftFactory.createDraftForForward(resolved);
    if (to) {
      draft.to = to;
    }
    return this._finalizeAndPersistNewMessage(draft, { popout });
  };

  _modelifyContext({
    thread,
    threadId,
    message,
    messageId,
  }: IThreadMessageModelOrId): Promise<{ thread: Thread; message: Message }> {
    const queries: {
      thread?: Thread | { then: (next: any) => Promise<Thread> };
      message?: Message | { then: (next: any) => Promise<Message> };
    } = {};

    if (thread) {
      if (!(thread instanceof Thread)) {
        throw new Error(
          'newMessageWithContext: `thread` present, expected a Model. Maybe you wanted to pass `threadId`?'
        );
      }
      queries.thread = thread;
    } else if (threadId && threadId.length) {
      queries.thread = DatabaseStore.find<Thread>(Thread, threadId);
    } else {
      throw new Error('newMessageWithContext: `thread` or `threadId` is required.');
    }

    if (message) {
      if (!(message instanceof Message)) {
        throw new Error(
          'newMessageWithContext: `message` present, expected a Model. Maybe you wanted to pass `messageId`?'
        );
      }
      queries.message = message;
    } else if (messageId && messageId.length) {
      queries.message = DatabaseStore.find<Message>(Message, messageId).include(
        Message.attributes.body
      );
    } else {
      queries.message = DraftFactory.latestMessageForReply(threadId || thread.id);
    }

    return Promise.props(queries);
  }

  // Public: Lets composer extensions set up a new draft (eg: add the sender's signature) before
  // it is first saved. Call it once the draft's sender and body are in place.
  prepareNewDraft(draft: Message) {
    for (const extension of ExtensionRegistry.Composer.extensions()) {
      extension.prepareNewDraft?.({ draft });
    }
  }

  async _finalizeAndPersistNewMessage(draft: Message, { popout }: { popout?: boolean } = {}) {
    this.prepareNewDraft(draft);

    // Optimistically create a draft session and hand it the draft so that it
    // doesn't need to do a query for it a second from now when the composer wants it.
    this._createSession(draft.headerMessageId, draft);
    if (!draft.id) {
      this._draftsAwaitingFirstSave.add(draft.headerMessageId);
    }

    const task = new SyncbackDraftTask({ draft });
    Actions.queueTask(task);

    await TaskQueue.waitForPerformLocal(task);
    if (popout) {
      this._onPopoutDraft(draft.headerMessageId);
    }

    // In Playwright E2E tests, mailsync is not running so the draft is never
    // persisted and no database delta is emitted. Emit a synthetic change record
    // so that MessageStore picks up the draft and renders the inline composer.
    if (process.env.PLAYWRIGHT && !popout) {
      // Assign a temporary id if mailsync hasn't provided one, so that
      // Message.isHidden() and other code that reads `id` doesn't throw.
      if (!draft.id) {
        draft.id = `draft-${draft.headerMessageId}`;
      }
      DatabaseStore.trigger(
        new DatabaseChangeRecord({
          type: 'persist',
          objectClass: Message.name,
          objects: [draft],
          objectsRawJSON: [draft.toJSON()],
        })
      );
    }

    return { headerMessageId: draft.headerMessageId, draft };
  }

  _createSession(headerMessageId: string, draft?: Message) {
    this._draftSessions[headerMessageId] = new DraftEditingSession(headerMessageId, draft);
    return this._draftSessions[headerMessageId];
  }

  _onPopoutNewDraftToRecipient = async (contact: Contact) => {
    const draft = await DraftFactory.createDraft({ to: [contact] });
    await this._finalizeAndPersistNewMessage(draft, { popout: true });
  };

  _onPopoutBlankDraft = async () => {
    const draft = await DraftFactory.createDraft();
    const { headerMessageId } = await this._finalizeAndPersistNewMessage(draft);
    await this._onPopoutDraft(headerMessageId, { newDraft: true });
  };

  _onPopoutDraft = async (headerMessageId: string, options: { newDraft?: boolean } = {}) => {
    if (headerMessageId == null) {
      throw new Error('DraftStore::onPopoutDraftId - You must provide a headerMessageId');
    }

    const session = await this.sessionForClientId(headerMessageId);
    if (!session.draft()) return;

    await session.changes.commit();
    const draftJSON = session.draft().toJSON();

    // Since we pass a windowKey, if the popout composer draft already
    // exists we'll simply show that one instead of spawning a whole new
    // window.
    AppEnv.newWindow({
      hidden: true, // We manually show in ComposerWithWindowProps::onDraftReady
      windowType: 'composer',
      windowKey: `composer-${headerMessageId}`,
      windowProps: Object.assign(options, { headerMessageId, draftJSON }),
      title: options.newDraft ? localized('New Message') : localized('Message'),
    });
  };

  _onHandleMailtoLink = async (event: Electron.IpcRendererEvent, urlString: string) => {
    // returned promise is just used for specs
    const draft = await DraftFactory.createDraftForMailto(urlString);
    try {
      await this._finalizeAndPersistNewMessage(draft, { popout: true });
    } catch (err) {
      AppEnv.showErrorDialog(err.toString());
    }
  };

  _onHandleMailFiles = async (event: Electron.IpcRendererEvent, paths: string[]) => {
    // returned promise is just used for specs
    const draft = await DraftFactory.createDraft();
    const { headerMessageId } = await this._finalizeAndPersistNewMessage(draft);

    paths.forEach((filePath) => Actions.addAttachment({ filePath, headerMessageId }));

    // A file that can't be attached (a folder, one over 25MB) has been explained in a dialog,
    // so open the draft with the files that did attach.
    await AttachmentStore.whenAddsSettle(headerMessageId);
    await this._onPopoutDraft(headerMessageId);
  };

  _onDestroyDraft = ({
    accountId,
    headerMessageId,
    id,
  }: {
    accountId: string;
    headerMessageId: string;
    id?: string;
  }) => {
    const session = this._draftSessions[headerMessageId];
    // A Send waiting for attachments checks this once they land, and gives up.
    this._draftsAwaitingAddsToSend.delete(headerMessageId);

    // Immediately reset any pending changes so no saves occur
    if (session) {
      this._doneWithSession(session);
    }

    // Stop any pending tasks related to the draft
    TaskQueue.queue().forEach((task) => {
      if (task instanceof SyncbackDraftTask && task.headerMessageId === headerMessageId) {
        Actions.cancelTask(task);
      }
      if (task instanceof SendDraftTask && task.headerMessageId === headerMessageId) {
        Actions.cancelTask(task);
      }
    });

    // Queue the task to destroy the draft
    if (id) {
      Actions.queueTask(new DestroyDraftTask({ accountId, messageIds: [id] }));
    } else {
      console.warn('Tried to delete a draft that had no ID assigned yet.');
    }

    // In Playwright E2E tests, emit a synthetic unpersist so MessageStore
    // removes the draft from its items and the inline composer disappears.
    // Only do this on the first destroy call (when the session existed) to
    // avoid a race where a duplicate destroy triggers _fetchFromCache and
    // overwrites items that include a newly created draft.
    if (process.env.PLAYWRIGHT && id && session) {
      const draft = new Message({ id, accountId, headerMessageId, draft: true } as any);
      DatabaseStore.trigger(
        new DatabaseChangeRecord({
          type: 'unpersist',
          objectClass: Message.name,
          objects: [draft],
          objectsRawJSON: [],
        })
      );
    }

    if (AppEnv.isComposerWindow()) {
      AppEnv.close();
    }
  };

  _onSendDraft = async (
    headerMessageId: string,
    options: { delay?: number; actionKey?: string } = {}
  ) => {
    const { delay = AppEnv.config.get('core.sending.undoSend'), actionKey = DefaultSendActionKey } =
      options;

    const sendAction = SendActionsStore.sendActionForKey(actionKey);
    if (!sendAction) {
      throw new Error(`Cant find send action ${actionKey} `);
    }

    if (this._draftsAwaitingAddsToSend.has(headerMessageId)) {
      return;
    }
    if (
      AttachmentStore.hasPendingAdds(headerMessageId) &&
      !(await this._waitForAddsToSend(headerMessageId))
    ) {
      return;
    }

    this._draftsSending[headerMessageId] = true;

    const sendLaterMetadataValue = delay > 0 && {
      expiration: new Date(Date.now() + delay),
      isUndoSend: true,
      actionKey: actionKey,
    };

    // get the draft session, apply any last-minute edits and get the final draft.
    // We need to call `changes.commit` here to ensure the body of the draft is
    // completely saved and the user won't see old content briefly.
    const session = await this.sessionForClientId(headerMessageId);
    session.applyMountedEditorValue();

    // Collect diagnostic context as we proceed so we can attach it to any error
    // report if the draft is not found at the end. This helps us understand which
    // code path was taken without adding overhead to the happy path.
    const diagnostics: Record<string, unknown> = {
      sessionExisted: !!this._draftSessions[headerMessageId],
      draftIdBeforeEnsure: session.draft()?.id,
      draftAccountIdBeforeEnsure: session.draft()?.accountId,
    };

    // move the draft to another account if necessary to match the from: field
    const accountIdBeforeEnsure = session.draft()?.accountId;
    try {
      await session.ensureCorrectAccount();
    } catch (err) {
      // Clear the sending flag, or the composer treats the draft as mid-send and
      // ignores every later click of Send.
      this._draftsSending[headerMessageId] = false;
      this.trigger({ headerMessageId });
      if (!session.draft()) {
        return this._onUnexpectedNotFoundDuringSend(headerMessageId, {
          ...diagnostics,
          failedAt: 'session.draft() was null in ensureCorrectAccount',
        });
      }
      if (session.hasSendableFromAddress()) {
        AppEnv.showErrorDialog(localized('Sorry, this message could not be sent. %@', err.message));
        AppEnv.reportError(err, { headerMessageId });
      } else {
        AppEnv.showErrorDialog(DraftEditingSession.unsendableFromAddressMessage());
      }
      return;
    }
    diagnostics.ensureCorrectAccountChangedAccount =
      session.draft()?.accountId !== accountIdBeforeEnsure;
    diagnostics.draftIdAfterEnsure = session.draft()?.id;
    diagnostics.draftAccountIdAfterEnsure = session.draft()?.accountId;

    let draft: Message = session.draft();
    if (!draft) {
      this._draftsSending[headerMessageId] = false;
      this.trigger({ headerMessageId });
      return this._onUnexpectedNotFoundDuringSend(headerMessageId, {
        ...diagnostics,
        failedAt: 'session.draft() returned null after ensureCorrectAccount',
      });
    }

    // remove inline attachments that are no longer in the body
    const files = draft.files.filter((f) => {
      return !(f.contentId && !draft.body.includes(`cid:${f.contentId}`));
    });
    try {
      await Promise.all(
        files.filter((f) => f.messageId).map((f) => AttachmentStore.withFile(f, () => {}))
      );
    } catch (err) {
      this._draftsSending[headerMessageId] = false;
      this.trigger({ headerMessageId });
      AppEnv.showErrorDialog(localized('Sorry, this message could not be sent. %@', err.message));
      return;
    }
    if (files.length !== draft.files.length) {
      // draftDeliverySucceeded only carries the files that are sent, so delete these now.
      AttachmentStore.deleteFilesOwnedByDraft(draft.files.filter((f) => !files.includes(f)));
      session.changes.add({ files });
    }

    // attach send-later metadata if a send delay is enabled
    if (sendLaterMetadataValue) {
      session.changes.addPluginMetadata('send-later', sendLaterMetadataValue);
    }

    diagnostics.dirtyFieldsBeforeCommit = session.changes.dirtyFields();
    diagnostics.commitPromiseInFlight = !!(session.changes as any)._commitPromise;
    await session.changes.commit();
    diagnostics.dirtyFieldsAfterCommit = session.changes.dirtyFields();
    await session.teardown();

    // ensureCorrectAccount / commit may assign this draft a new ID. To move forward
    // we need to have the final object with it's final ID.
    draft = await DatabaseStore.findBy<Message>(Message, { headerMessageId, draft: true }).include(
      Message.attributes.body
    );
    if (!draft) {
      // waitForPerformLocal() above resolves as soon as the SyncbackDraftTask's status
      // leaves 'local' — including when the sync engine cancels it — which can happen
      // before the draft row's own SQLite transaction has actually committed. Retry once
      // after a short delay to absorb that race before reporting a real failure.
      await new Promise((resolve) => setTimeout(resolve, 150));
      draft = await DatabaseStore.findBy<Message>(Message, {
        headerMessageId,
        draft: true,
      }).include(Message.attributes.body);
      diagnostics.foundOnRetry = !!draft;
    }
    if (!draft) {
      this._draftsSending[headerMessageId] = false;
      this.trigger({ headerMessageId });
      return this._onUnexpectedNotFoundDuringSend(headerMessageId, {
        ...diagnostics,
        failedAt: 'DatabaseStore.findBy returned null after commit (and retry)',
      });
    }

    // Directly update the message body cache so the user immediately sees
    // the new message text (and never old draft text or blank text) sending.
    await MessageBodyProcessor.updateCacheForMessage(draft);

    // At this point the message UI enters the sending state and the composer is unmounted.
    this.trigger({ headerMessageId });
    this._doneWithSession(session);

    // To be able to undo the send, we need to pretend that we added the send-later
    // metadata as it's own task so that the undo action is clear. We don't actually
    // want a separate SyncbackMetadataTask to be queued because a stray SyncbackDraftTask
    // could overwrite the metadata value back to null.
    if (sendLaterMetadataValue) {
      Actions.queueUndoOnlyTask(
        SyncbackMetadataTask.forSaving({
          pluginId: 'send-later',
          model: draft,
          value: sendLaterMetadataValue,
          undoValue: { expiration: null, isUndoSend: true },
        })
      );
    } else {
      // Immediately send the draft
      await sendAction.performSendAction({ draft });
    }

    if (AppEnv.isComposerWindow()) {
      AppEnv.close();
    }
  };

  // A file pasted or dropped just before Send may still be copying into the draft. Waiting
  // before the undo-send deadline is set keeps that window full length. While it waits the
  // composer is read-only and stays mounted (the message list swaps an inline composer for the
  // sending message once isSendingDraft is true). Resolves false if the send should stop: an add
  // failed (the user has just been shown why, and may send without it), an add is still running
  // after SendWaitForAddsMSec (the file is never left out silently; a later Send waits again), or
  // the draft was discarded or its session closed meanwhile, which sessionForClientId would
  // otherwise reopen and send.
  async _waitForAddsToSend(headerMessageId: string) {
    const sessionBeforeWait = this._draftSessions[headerMessageId];
    this._draftsAwaitingAddsToSend.add(headerMessageId);
    this.trigger({ headerMessageId });

    const outcome = await AttachmentStore.waitForPendingAdds(headerMessageId, SendWaitForAddsMSec);
    const notDestroyed = this._draftsAwaitingAddsToSend.delete(headerMessageId);
    // With no session before, any session now was opened by the adds themselves.
    const sessionReplaced =
      sessionBeforeWait && this._draftSessions[headerMessageId] !== sessionBeforeWait;
    if (outcome === 'attached' && notDestroyed && !sessionReplaced) {
      // No trigger, so the composer stays read-only through the commit: an edit made then would
      // not be sent. The trigger that follows the commit shows the draft as sending.
      return true;
    }
    this.trigger({ headerMessageId });
    if (outcome === 'timed-out' && notDestroyed) {
      AppEnv.showErrorDialog(
        localized('Files are still being attached to this message. Try sending again.')
      );
    }
    return false;
  }

  _onUnexpectedNotFoundDuringSend = (
    headerMessageId?: string,
    diagnostics?: Record<string, unknown>
  ) => {
    const msg = localized(
      'Sorry, the draft you tried to send could not be found. Please try again.'
    );
    AppEnv.showErrorDialog(msg);
    const err = new Error('Could not find draft after finalizing session for sending.');
    // Pass diagnostics as `extra` — that's what buildEvent() in sentry-error-reporter.js
    // reads and puts into event.extra. Own properties on the error object are not forwarded.
    AppEnv.reportError(err, { headerMessageId, ...diagnostics });
  };

  _onSendDraftSuccess = ({ headerMessageId }) => {
    delete this._draftsSending[headerMessageId];
    this.trigger({ headerMessageId });
  };

  _onSendDraftFailed = ({ headerMessageId, threadId, errorMessage, errorDetail }) => {
    this._draftsSending[headerMessageId] = false;
    this.trigger({ headerMessageId });

    if (AppEnv.isMainWindow()) {
      // We delay so the view has time to update the restored draft. If we
      // don't delay the modal may come up in a state where the draft looks
      // like it hasn't been restored or has been lost.
      //
      // We also need to delay because the old draft window needs to fully
      // close. It takes windows currently (June 2016) 100ms to close by
      setTimeout(() => {
        const focusedThread = FocusedContentStore.focused('thread');
        if (threadId && focusedThread && focusedThread.id === threadId) {
          AppEnv.showErrorDialog(errorMessage, { detail: errorDetail });
        } else {
          Actions.composePopoutDraft(headerMessageId, { errorMessage, errorDetail });
        }
      }, 300);
    }
  };
}

export default new DraftStore();
