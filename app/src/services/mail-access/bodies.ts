import { Actions, DatabaseStore, Message } from 'mailspring-exports';

// The sync engine only keeps bodies for recent mail (Mailspring-Sync `maxAgeForBodySync`), so
// older messages are stored without one until something asks for it.
const BODY_FETCH_TIMEOUT_MS = 20 * 1000;
const BODY_POLL_INTERVAL_MS = 500;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadMessages(ids: string[]) {
  return DatabaseStore.findAll<Message>(Message)
    .where(Message.attributes.id.in(ids))
    .include(Message.attributes.body);
}

/**
 * `messages` in the same order, with bodies the sync engine hasn't downloaded yet requested and
 * waited for briefly. Any still missing at the deadline keep a null body.
 */
export async function fetchMissingBodies(messages: Message[]) {
  const missing = messages.filter((m) => m.body === null);
  if (!missing.length) return messages;

  Actions.fetchBodies(missing);
  const deadline = Date.now() + BODY_FETCH_TIMEOUT_MS;
  const arrived = new Map<string, Message>();
  let stillMissing = missing.map((m) => m.id);
  while (stillMissing.length && Date.now() < deadline) {
    await delay(BODY_POLL_INTERVAL_MS);
    const reloaded = new Map((await loadMessages(stillMissing)).map((m) => [m.id, m]));
    stillMissing = stillMissing.filter((id) => {
      const message = reloaded.get(id);
      // A message deleted while we waited will never get a body, so stop waiting for it.
      if (!message) return false;
      if (message.body === null) return true;
      arrived.set(id, message);
      return false;
    });
  }
  return messages.map((m) => arrived.get(m.id) || m);
}
