import DatabaseStore from './database-store';
import { AccountStore } from './account-store';
import ContactStore from './contact-store';
import { MessageStore } from './message-store';
import AttachmentStore from './attachment-store';
import FocusedPerspectiveStore from './focused-perspective-store';
import FocusedContentStore from './focused-content-store';
import { localized } from '../../intl';
import { Contact } from '../models/contact';
import { Message } from '../models/message';
import MessageUtils from '../models/message-utils';
import * as Utils from '../models/utils';
import InlineStyleTransformer from '../../services/inline-style-transformer';
import SanitizeTransformer from '../../services/sanitize-transformer';
import DOMUtils from '../../dom-utils';
import { Thread } from '../models/thread';
import { convertToPlainText, convertFromHTML } from '../../components/composer-editor/conversion';
import {
  wrapPlaintext,
  deepenPlaintextQuote,
  convertPlaintextToHTML,
} from '../../components/composer-editor/plaintext';

let DraftStore: typeof import('./draft-store').default = null;

export type ReplyType = 'reply' | 'reply-all';
export type ReplyBehavior = 'prefer-existing' | 'prefer-existing-if-pristine';

/**
 * Percent-decodes one part of a mailto: URL (RFC 6068 section 2), leaving it as is when it isn't
 * valid percent-encoding. Each part is decoded exactly once: a second pass would turn an encoded
 * "%2520" into a space, or fail on the "%" left by "%25" and keep escapes like "%3A".
 */
function decodeMailtoPart(part: string, decode: (part: string) => string = decodeURIComponent) {
  try {
    return decode(part);
  } catch (err) {
    return part;
  }
}

class DraftFactory {
  useHTML() {
    const forcePlaintext = AppEnv.keymaps.getIsAltKeyDown();
    return AppEnv.config.get('core.composing.html') && !forcePlaintext;
  }

  async prepareBodyForQuoting(message: Message, html = this.useHTML()) {
    if (!html) {
      const content = message.plaintext
        ? message.body
        : convertToPlainText(convertFromHTML(message.body)).trim();
      return deepenPlaintextQuote(content);
    }

    const content = message.plaintext ? convertPlaintextToHTML(message.body) : message.body;

    // TODO: Fix inline images
    const cidRE = MessageUtils.cidRegexString;
    const cidRegexp = new RegExp(`<img.*${cidRE}[\\s\\S]*?>`, 'igm');

    // Be sure to match over multiple lines with [\s\S]*
    // Regex explanation here: https://regex101.com/r/vO6eN2/1
    let transformed = (content || '').replace(cidRegexp, '');
    transformed = await SanitizeTransformer.run(transformed);
    transformed = await InlineStyleTransformer.run(transformed);
    return transformed;
  }

  async createDraft(fields: { accountId?: string; [key: string]: any } = {}) {
    // A named account is the sender: its identity and auto-CC/BCC apply, not the default's.
    // SendDraftTask refuses a draft whose `from` belongs to a different account (#3080).
    const requested = fields.accountId ? AccountStore.accountForId(fields.accountId) : null;
    const account = requested || this._accountForNewDraft();
    const rich = this.useHTML();
    const defaults = {
      body: rich ? '<br/>' : '',
      subject: '',
      version: 0,
      unread: false,
      starred: false,
      headerMessageId: `${crypto.randomUUID().toUpperCase()}@getmailspring.com`,
      from: [account.defaultMe()],
      date: new Date(),
      draft: true,
      pristine: true,
      plaintext: !rich,
      accountId: account.id,
      cc: [],
      bcc: [],
    };

    const merged = Object.assign(defaults, fields);

    const autoContacts = await ContactStore.parseContactsInString(account.autoaddress.value);
    if (account.autoaddress.type === 'cc') {
      merged.cc = (merged.cc || []).concat(autoContacts);
    }
    if (account.autoaddress.type === 'bcc') {
      merged.bcc = (merged.bcc || []).concat(autoContacts);
    }
    if (merged.plaintext) {
      merged.body = wrapPlaintext(merged.body);
    }

    return new Message(merged);
  }

  async createDraftForMailto(urlString: string) {
    const match = /mailto:\/*([^?&]*)((.|\n|\r)*)/i.exec(urlString);
    if (!match) {
      throw new Error(`${urlString} is not a valid mailto URL.`);
    }

    const to = decodeMailtoPart(match[1]);
    const queryString = match[2];

    // /many/ mailto links are malformed and do things like:
    //   &body=https://github.com/atom/electron/issues?utf8=&q=is%3Aissue+is%3Aopen+123&subject=...
    //   (note the unescaped ? and & in the URL).
    //
    // To account for these scenarios, we parse the query string manually and only
    // split on params we expect to be there. (Jumping from &body= to &subject=
    // in the above example.) We only decode values when they appear to be entirely
    // URL encoded. (In the above example, decoding the body would cause the URL
    // to fall apart.)
    //
    const query: any = {};
    query.to = to;

    const querySplit = /[&|?](subject|body|cc|to|from|bcc)+\s*=/gi;

    let openKey = null;
    let openValueStart = null;
    let matched = true;

    while (matched) {
      const queryMatch = querySplit.exec(queryString);
      matched = queryMatch !== null;

      if (openKey) {
        const openValueEnd = (queryMatch && queryMatch.index) || queryString.length;
        const value = queryString.substr(openValueStart, openValueEnd - openValueStart);
        // A raw "?" or "&" means the value isn't encoded as a whole (see above), so it gets
        // decodeURI, which keeps the escapes of reserved characters such as "%3A"
        const valueIsntEscaped = value.indexOf('?') !== -1 || value.indexOf('&') !== -1;
        query[openKey] = decodeMailtoPart(value, valueIsntEscaped ? decodeURI : decodeURIComponent);
      }
      if (queryMatch) {
        openKey = queryMatch[1].toLowerCase();
        openValueStart = querySplit.lastIndex;
      }
    }
    // The user's account is the sender, never an address chosen by the link. "from" is still split
    // on above so that it doesn't become part of the value before it.
    delete query.from;

    const contacts = {};
    for (const attr of ['to', 'cc', 'bcc']) {
      if (query[attr]) {
        contacts[attr] = ContactStore.parseContactsInString(query[attr]);
      }
    }

    if (query.body && this.useHTML()) {
      query.body = query.body.replace(/[\n\r]/g, '<br/>');
      query.body = await SanitizeTransformer.run(query.body);
    }

    return this.createDraft(Object.assign(query, await Promise.props(contacts)));
  }

  /**
   * The message to reply to or forward when given only a thread: its newest message that is
   * neither hidden nor an unsent draft. A draft would make the reply answer, and quote, the
   * user's own unsent text. `isAllowed` lets a caller rule out messages it may not quote.
   */
  async latestMessageForReply(
    threadId: string,
    isAllowed: (message: Message) => boolean = () => true
  ): Promise<Message | undefined> {
    const messages = await DatabaseStore.findAll<Message>(Message, { threadId })
      .include(Message.attributes.body)
      .order(Message.attributes.date.descending());
    return messages.find((m) => !m.draft && !m.isHidden() && isAllowed(m));
  }

  async createOrUpdateDraftForReply({
    message,
    thread,
    type,
    behavior,
  }: {
    message: Message;
    thread: Thread;
    type: ReplyType;
    behavior: ReplyBehavior;
  }) {
    if (!['reply', 'reply-all'].includes(type)) {
      throw new Error(`createOrUpdateDraftForReply called with ${type}, not reply or reply-all`);
    }

    const existingDraft = await this.candidateDraftForUpdating(message, behavior);
    if (existingDraft) {
      return this.updateDraftForReply(existingDraft, { message, type });
    }
    return this.createDraftForReply({ message, thread, type });
  }

  async createDraftForReply({
    message,
    thread,
    type,
  }: {
    message: Message;
    thread: Thread;
    type: ReplyType;
  }) {
    const html = this.useHTML();
    let participants = { to: [], cc: [] };
    if (type === 'reply') {
      participants = message.participantsForReply();
    } else if (type === 'reply-all') {
      participants = message.participantsForReplyAll();
    }

    return this.createDraft({
      subject: Utils.subjectWithPrefix(message.subject, 'Re:'),
      to: participants.to,
      cc: participants.cc,
      from: [this._fromContactForReply(message)],
      threadId: thread.id,
      accountId: message.accountId,
      replyToHeaderMessageId: message.headerMessageId,
      plaintext: !html,
      body: await this.quotedReplyBody(message, html),
    });
  }

  // Public: The attribution line and quoted message a reply's body ends with. Plain text is not
  // yet wrapped: createDraft wraps a plaintext draft's whole body.
  async quotedReplyBody(message: Message, html: boolean) {
    const prevBody = await this.prepareBodyForQuoting(message, html);
    return html
      ? `
        <br/>
        <br/>
        <div class="gmail_quote_attribution">${DOMUtils.escapeHTMLCharacters(
          message.replyAttributionLine()
        )}</div>
        <blockquote class="gmail_quote"
          style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex;">
          ${prevBody}
          <br/>
        </blockquote>
        `
      : `\n\n${message.replyAttributionLine()}\n${prevBody}`;
  }

  async createDraftForForward({ thread, message }: { thread: Thread; message: Message }) {
    const formatContact = (cs: Contact[]) => {
      const text = cs.map((c) => c.toString()).join(', ');
      return this.useHTML() ? DOMUtils.escapeHTMLCharacters(text) : text;
    };

    const fields = [];
    if (message.from.length > 0) fields.push(`From: ${formatContact(message.from)}`);
    fields.push(`${localized('Subject')}: ${message.subject}`);
    fields.push(`${localized('Date')}: ${message.formattedDate()}`);
    if (message.to.length > 0) fields.push(`${localized('To')}: ${formatContact(message.to)}`);
    if (message.cc.length > 0) fields.push(`${localized('Cc')}: ${formatContact(message.cc)}`);

    const body = await this.prepareBodyForQuoting(message);
    const files = await AttachmentStore.copyFilesForDraft(message.files, { localOnly: true });

    return this.createDraft({
      subject: Utils.subjectWithPrefix(message.subject, 'Fwd:'),
      from: [this._fromContactForReply(message)],
      files,
      threadId: thread.id,
      accountId: message.accountId,
      forwardedHeaderMessageId: message.headerMessageId,
      body: this.useHTML()
        ? `
        <br/>
        <div class="gmail_quote">
          <br>
          ---------- ${localized('Forwarded Message')} ---------
          <br><br>
          ${fields.join('<br>')}
          <br><br>
          ${body}
          <br/>
        </div>
        `
        : `\n\n---------- ${localized('Forwarded Message')} ---------\n\n${fields.join(
            '\n'
          )}\n\n${body}`,
    });
  }

  async createDraftForSendAgain(message: Message) {
    // Shares forwarding's attachment path, so the draft owns its copies of the files.
    const files = await AttachmentStore.copyFilesForDraft(message.files, { localOnly: true });

    const draft = await this.createDraft({
      to: [...message.to],
      cc: [...message.cc],
      bcc: [...message.bcc],
      from: [...message.from],
      subject: message.subject,
      files,
      accountId: message.accountId,
    });

    // Assign these after createDraft so its new-message formatting defaults do not alter
    // the original content. This is intentionally a new message with no reply / forward
    // metadata or thread association.
    draft.body = message.body || (message.plaintext ? '' : '<br/>');
    draft.plaintext = message.plaintext;
    return draft;
  }

  async createDraftForResurfacing(thread: Thread, threadMessageId: string, body: string) {
    const account = AccountStore.accountForId(thread.accountId);
    let replyToHeaderMessageId = threadMessageId;

    if (!replyToHeaderMessageId) {
      const msg = await DatabaseStore.findBy<Message>(Message, { threadId: thread.id })
        .order(Message.attributes.date.descending())
        .limit(1);
      replyToHeaderMessageId = (msg && msg.headerMessageId) || '';
    }

    return this.createDraft({
      from: [new Contact({ email: account.emailAddress, name: `${account.name} via Mailspring` })],
      to: [account.defaultMe()],
      cc: [],
      pristine: false,
      subject: thread.subject,
      threadId: thread.id,
      accountId: thread.accountId,
      replyToHeaderMessageId: replyToHeaderMessageId,
      body: body,
    });
  }

  async candidateDraftForUpdating(message: Message, behavior: ReplyBehavior) {
    if (!['prefer-existing-if-pristine', 'prefer-existing'].includes(behavior)) {
      return null;
    }

    // In Playwright E2E tests, mailsync is not running so drafts are never
    // persisted to the database. Synthetic drafts in MessageStore._items may
    // linger due to async race conditions with _fetchFromCache, so always
    // create a fresh draft to avoid reusing a stale/destroyed one.
    if (process.env.PLAYWRIGHT) {
      return null;
    }

    DraftStore = DraftStore || require('./draft-store').default;
    // A draft whose Send has started is not reusable: replacing its session would cancel the send.
    const isReusableReply = (other: Message) =>
      other &&
      other.draft === true &&
      other.replyToHeaderMessageId === message.headerMessageId &&
      !DraftStore.isSendingDraft(other.headerMessageId) &&
      !DraftStore.isAwaitingAddsToSend(other.headerMessageId);

    const messages =
      message.threadId === MessageStore.threadId()
        ? MessageStore.items()
        : await DatabaseStore.findAll<Message>(Message, { threadId: message.threadId });

    const candidateDrafts = messages.filter(isReusableReply);

    // A reply created moments ago is in no query result until the sync engine reports saving
    // it, so a second Reply in that window must find it through its session.
    for (const headerMessageId of DraftStore._draftsAwaitingFirstSave) {
      const draft = DraftStore._draftSessions[headerMessageId]?.draft();
      if (
        isReusableReply(draft) &&
        draft.accountId === message.accountId &&
        draft.threadId === message.threadId &&
        !candidateDrafts.some((d) => d.headerMessageId === headerMessageId)
      ) {
        candidateDrafts.push(draft);
      }
    }

    if (candidateDrafts.length === 0) {
      return null;
    }
    if (behavior === 'prefer-existing') {
      return candidateDrafts.pop();
    }
    if (behavior === 'prefer-existing-if-pristine') {
      const sessions = await Promise.all(
        candidateDrafts.map((candidateDraft) =>
          DraftStore.sessionForClientId(candidateDraft.headerMessageId)
        )
      );
      return sessions.map((s) => s.draft()).find((d) => d && d.pristine);
    }
  }

  updateDraftForReply(draft: Message, { type, message }: { type: ReplyType; message: Message }) {
    if (!(message && draft)) {
      throw new Error('updateDraftForReply: Expected message and existing draft.');
    }

    const updated: { to: Contact[]; cc: Contact[] } = { to: [...draft.to], cc: [...draft.cc] };
    const replySet = message.participantsForReply();
    const replyAllSet = message.participantsForReplyAll();
    let targetSet = null;

    if (type === 'reply') {
      targetSet = replySet;

      // Remove participants present in the reply-all set and not the reply set
      for (const key of ['to', 'cc']) {
        updated[key] = updated[key].filter((contact) => {
          const inReplySet = replySet[key]?.find((x) => x.email === contact.email);
          const inReplyAllSet = replyAllSet[key]?.find((x) => x.email === contact.email);
          return !(inReplyAllSet && !inReplySet);
        });
      }
    } else {
      // Add participants present in the reply-all set and not on the draft
      // Switching to reply-all shouldn't really ever remove anyone.
      targetSet = replyAllSet;
    }

    for (const key of ['to', 'cc']) {
      for (const contact of targetSet[key]) {
        if (!updated[key]?.find((x) => x.email === contact.email)) {
          updated[key].push(contact);
        }
      }
    }

    draft.to = updated.to;
    draft.cc = updated.cc;
    return draft;
  }

  _fromContactForReply(message: Message) {
    const account = AccountStore.accountForId(message.accountId);
    const defaultMe = account.defaultMe();
    const aliases = account.aliases.map((a) => account.meUsingAlias(a));
    const recipients = [...message.to, ...message.cc];

    // Addresses are compared without regard to case: mail to Ben@Example.com was delivered to
    // the alias ben@example.com. Unlike Utils.emailIsEquivalent (Contact.isMe), `+tags` are
    // significant, since an account can have aliases that differ only by tag.
    const norm = (email: string) => (email || '').trim().toLowerCase();

    let result = defaultMe;

    for (const alias of aliases) {
      for (const recipient of recipients) {
        const emailIsNotDefault = norm(alias.email) !== norm(defaultMe.email);
        const emailsMatch = norm(recipient.email) === norm(alias.email);
        const nameIsNotDefault = alias.name !== defaultMe.name;
        const namesMatch = recipient.name === alias.name;

        // No better match is possible
        if (emailsMatch && emailIsNotDefault && namesMatch && nameIsNotDefault) {
          return alias;
        }

        // A better match is possible. eg: the user may have two aliases with the same
        // email but different phrases, and we'll get an exact match on the other one.
        // Continue iterating and wait to see.
        if ((emailsMatch && emailIsNotDefault) || (namesMatch && nameIsNotDefault)) {
          result = alias;
        }
      }
    }
    if (result !== defaultMe) {
      return result;
    }

    // Mail to a subaddress of an alias (sales+leads@example.com for the alias
    // sales@example.com) was delivered to that alias, so reply from it. Reply from the
    // configured address rather than the tagged one: providers reject or rewrite a From
    // address that isn't set up for sending.
    for (const recipient of recipients) {
      if (!norm(recipient.email).includes('+')) {
        continue;
      }
      const untagged = Utils.toEquivalentEmailForm(recipient.email);
      const alias = aliases.find(
        (a) => norm(a.email) === untagged && norm(a.email) !== norm(defaultMe.email)
      );
      if (alias) {
        return alias;
      }
    }
    return defaultMe;
  }

  _accountForNewDraft() {
    const defAccountId = AppEnv.config.get('core.sending.defaultAccountIdForSend');
    const account = AccountStore.accountForId(defAccountId);
    if (account) return account;

    const perspectiveAccountIds = FocusedPerspectiveStore.current().accountIds;

    if (perspectiveAccountIds.length > 1) {
      const focusedThread = FocusedContentStore.focused('thread');
      if (focusedThread && perspectiveAccountIds.includes(focusedThread.accountId)) {
        const focusedAccount = AccountStore.accountForId(focusedThread.accountId);
        if (focusedAccount) return focusedAccount;
      }
    }

    const focusedAccountId = perspectiveAccountIds[0];
    if (focusedAccountId) return AccountStore.accountForId(focusedAccountId);
    return AccountStore.accounts()[0];
  }
}

export default new DraftFactory();
