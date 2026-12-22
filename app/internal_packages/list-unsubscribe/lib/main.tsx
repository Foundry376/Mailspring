import * as React from 'react';
import * as cheerio from 'cheerio';
import { LRUCache } from 'lru-cache';
import { Message, ComponentRegistry } from 'mailspring-exports';
import { UnsubscribeHeader } from './unsubscribe-header';
import {
  UnsubscribeOption,
  parseListUnsubscribeHeader,
  supportsOneClick,
  getBestUnsubscribeOption,
} from './unsubscribe-service';

const regexps = [
  // English
  /unsubscribe/i,
  /unfollow/i,
  /opt[ -]{0,2}out/i,
  /email preferences/i,
  /subscription/i,
  /notification settings/i,
  /Remove yourself from this mailing/i,
  // Danish
  /afmeld/i,
  /afmelden/i,
  /af te melden voor/i,
  // Spanish
  /darse de baja/i,
  // French
  /désabonnement/i,
  /désinscrire/i,
  /désinscription/i,
  /désabonner/i,
  /préférences d'email/i,
  /préférences d'abonnement/i,
  // Russian - this is probably wrong:
  /отказаться от подписки/i,
  // Serbian
  /одјавити/i,
  // Icelandic
  /afskrá/i,
  // Hebrew
  /לבטל את המנוי/i,
  // Creole (Haitian)
  /koupe abònman/i,
  // Chinese (Simplified)
  /退订/i,
  // Chinese (Traditional)
  /退訂/i,
  // Arabic
  /إلغاء الاشتراك/i,
  // Armenian
  /պետք է նախ միանալ/i,
  // German
  /abbestellen/i,
  /abbestellung/i,
  /abmelden/i,
  /abmeldung/i,
  /ausschreiben/i,
  /austragen/i,
  // Swedish
  /avprenumerera/i,
  /avregistrera/i,
  /prenumeration/i,
  /notisinställningar/i,
];

/** Cache for body-parsed unsubscribe links (limited to prevent memory growth) */
const bodyLinkCache = new LRUCache<string, string | null>({ max: 150 });

interface UnsubscribeAction {
  href: string;
  innerText: string;
}

/**
 * Parses the email body to find unsubscribe links.
 * Used as fallback when List-Unsubscribe header is not available.
 */
export function findBodyUnsubscribeLink(message: Message): string | null {
  if (bodyLinkCache.has(message.id)) {
    return bodyLinkCache.get(message.id);
  }

  let result: string | null = null;

  // Only check the body if it has been downloaded already
  if (message.body) {
    const dom = cheerio.load(message.body);
    const links = _getLinks(dom);

    for (const link of links) {
      for (const re of regexps) {
        if (re.test(link.href)) {
          // If the URL contains e.g. "unsubscribe" we assume that we have correctly
          // detected the unsubscribe link.
          bodyLinkCache.set(message.id, link.href);
          return link.href;
        }
        if (re.test(link.innerText)) {
          // If the URL does not contain "unsubscribe", but the text around the link contains
          // it, it is a possible candidate, we still check all other links for a better match
          result = link.href;
        }
      }
    }

    bodyLinkCache.set(message.id, result);
  }

  return result;
}

type UnsubscribeMethod = 'one-click' | 'mailto' | 'web' | 'body-link';

interface UnsubscribeInfo {
  option: UnsubscribeOption;
  method: UnsubscribeMethod;
}

/**
 * Determines the best unsubscribe method for a message.
 *
 * Priority order:
 * 1. Header-based one-click (RFC 8058) - HTTPS with List-Unsubscribe-Post
 * 2. Header-based mailto - opens composer
 * 3. Header-based web - opens browser
 * 4. Body-parsed link - fallback, opens browser
 */
function getUnsubscribeInfo(message: Message): UnsubscribeInfo | null {
  // 1. Try header-based unsubscribe (RFC 2369 / RFC 8058)
  if (message.listUnsubscribe) {
    const headerOptions = parseListUnsubscribeHeader(message.listUnsubscribe);
    const hasOneClickSupport = supportsOneClick(message.listUnsubscribePost);

    const best = getBestUnsubscribeOption(headerOptions, hasOneClickSupport);
    if (best) {
      return {
        option: best.option,
        method: best.method,
      };
    }
  }

  // 2. Fall back to body-parsed link
  const bodyLink = findBodyUnsubscribeLink(message);
  if (bodyLink) {
    return {
      option: { type: 'https', uri: bodyLink },
      method: 'body-link',
    };
  }

  return null;
}

/**
 * Container component that determines the best unsubscribe method
 * and renders the UnsubscribeHeader component.
 */
const UnsubscribeHeaderContainer: React.FunctionComponent<{ message: Message }> = ({ message }) => {
  const info = getUnsubscribeInfo(message);

  if (!info) {
    return null;
  }

  return <UnsubscribeHeader option={info.option} method={info.method} />;
};

UnsubscribeHeaderContainer.displayName = 'UnsubscribeContainer';

export function activate() {
  ComponentRegistry.register(UnsubscribeHeaderContainer, { role: 'message:BodyHeader' });
}

export function deactivate() {
  ComponentRegistry.unregister(UnsubscribeHeaderContainer);
}

// Takes a parsed DOM (through cheerio) and returns links paired with contextual text
// Good at catching cases such as:
//    "If you would like to unsubscrbe from our emails, please click here."
// Returns a list of links as {href, innerText} objects
function _getLinks($): UnsubscribeAction[] {
  const aParents = [];
  const seenParents = new Set();
  $('a:not(blockquote a)').each((_index, aTag) => {
    if (aTag && aTag.parent && !seenParents.has(aTag.parent)) {
      seenParents.add(aTag.parent);
      aParents.unshift(aTag.parent);
    }
  });

  const links = [];
  $(aParents).each((_parentIndex, parent) => {
    let link = false;
    let leftoverText = '';
    $(parent.children).each((_childIndex, child) => {
      if ($(child).is('a')) {
        if (link !== false && leftoverText.length > 0) {
          links.push({
            href: link,
            innerText: leftoverText,
          });
          leftoverText = '';
        }
        link = $(child).attr('href');
      }
      const text = $(child).text();
      // Without the ^ anchor, `.*` is retried from every character of a line that has no
      // sentence boundary, which is quadratic and freezes the window on very long lines.
      const re = /(^.*[.!?](?:\s|$))/gm;
      if (re.test(text)) {
        const splitup = text.split(re);
        for (let i = 0; i < splitup.length; i += 1) {
          if (splitup[i] !== '' && splitup[i] !== undefined) {
            if (link !== false) {
              const fullLine = leftoverText + splitup[i];
              links.push({
                href: link,
                innerText: fullLine,
              });
              link = false;
              leftoverText = '';
            } else {
              leftoverText += splitup[i];
            }
          }
        }
      } else {
        leftoverText += text;
      }
      leftoverText += ' ';
    });
    if (link !== false && leftoverText.length > 0) {
      links.push({
        href: link,
        innerText: leftoverText,
      });
    }
  });
  return links;
}
