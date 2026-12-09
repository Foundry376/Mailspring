import _ from 'underscore';
import MailspringStore from 'mailspring-store';
import { Message, MessageStore } from 'mailspring-exports';

// Matches the "View it on GitHub" anchor in GitHub notification emails: https://regex101.com/r/aW8bI4/2
const VIEW_ON_GITHUB_LINK_RE = /<a.*?href=['"](.*?)['"].*?view.*?it.*?on.*?github.*?\/a>/im;

/**
 * Each GitHub notification links to the comment or event that triggered it, so the newest
 * message with a link opens the thread's latest activity. Earlier messages, including the
 * one that opened the issue or pull request, are the fallback.
 */
export function findGitHubLink(messages: Message[]): string | null {
  for (let idx = messages.length - 1; idx >= 0; idx--) {
    const match = VIEW_ON_GITHUB_LINK_RE.exec(messages[idx].body || '');
    if (match) {
      // The href comes from raw HTML, where GitHub writes its query string separators as &amp;
      return match[1].replace(/&amp;/g, '&');
    }
  }
  return null;
}

class GithubStore extends MailspringStore {
  _link: string = null;
  _lastItemKeys: string[];

  // It's very common practive for {MailspringStore}s to listen to other parts of N1.
  // Since Stores are singletons and constructed once on `require`, there is no
  // teardown step to turn off listeners.
  constructor() {
    super();
    this.listenTo(MessageStore, this._onMessageStoreChanged);
  }

  // This is the only public method on `GithubStore` and it's read only.
  // All {MailspringStore}s ONLY have reader methods. No setter methods. Use an
  // `Action` instead!
  //
  // This is the computed & cached value that our `ViewOnGithubButton` will
  // render.
  link() {
    return this._link;
  }

  // Private methods

  _onMessageStoreChanged() {
    if (!MessageStore.threadId()) {
      return;
    }

    // Bodies that weren't synced yet arrive after the message list settles, so a body
    // arriving has to recompute the link just like a new message does.
    const items = MessageStore.items();
    const itemKeys = items.map((i) => `${i.id}:${i.body ? 'body' : ''}`);
    if (itemKeys.length === 0 || _.isEqual(itemKeys, this._lastItemKeys)) {
      return;
    }

    this._lastItemKeys = itemKeys;
    this._link = this._isRelevantThread() ? findGitHubLink(items) : null;
    this.trigger();
  }

  _isRelevantThread() {
    const participants = MessageStore.thread().participants || [];
    const githubDomainRegex = /@github\.com/gi;
    return participants.some((contact) => githubDomainRegex.test(contact.email));
  }
}

/*
IMPORTANT NOTE:

All {MailspringStore}s are constructed upon their first `require` by another
module.  Since `require` is cached, they are only constructed once and
are therefore singletons.
*/
export default new GithubStore();
