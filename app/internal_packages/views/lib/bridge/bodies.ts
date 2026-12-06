import { DatabaseStore, Message } from 'mailspring-exports';
import { isMessageAllowed } from '../../../../src/services/mail-access/grant';
import { fetchMissingBodies } from '../../../../src/services/mail-access/bodies';
import type { ViewGrant } from './grant';
import { bodyText, structuredData } from './content';

/**
 * Messages with their bodies, in the grant. Bodies the sync engine hasn't downloaded yet are
 * requested and waited for briefly; any still missing come back with a null body.
 */
export async function messagesWithBodies(grant: ViewGrant, ids: string[]) {
  const messages = await DatabaseStore.findAll<Message>(Message)
    .where(Message.attributes.id.in(ids))
    .include(Message.attributes.body);
  return fetchMissingBodies(messages.filter((m) => isMessageAllowed(grant.scope, m)));
}

export interface ContentOpts {
  text?: boolean;
  html?: boolean;
  structured?: boolean;
  includeQuoted?: boolean;
}

export function contentFor(message: Message, opts: ContentOpts) {
  const out: { text?: string | null; html?: string | null; structured?: object[] } = {};
  const body = message.body;
  if (opts.text !== false) {
    out.text =
      body === null
        ? null
        : bodyText(body, { plaintext: message.plaintext, includeQuoted: !!opts.includeQuoted });
  }
  if (opts.html) out.html = body;
  if (opts.structured) out.structured = body === null ? [] : structuredData(body);
  return out;
}
