import { Actions, AccountStore, CategoryStore, Utils } from 'mailspring-exports';
import { QueryExpression } from './search-query-ast';
import RemoteSearchQueryBackend, { RemoteSearchRequest } from './search-query-backend-remote';

type SyncProcess = ReturnType<typeof AppEnv.mailsyncBridge.clients>[string];

// Matched messages per server search whose bodies the sync engine downloads: repeat searches
// find most of them stored already, and many searches span recent mail.
const REMOTE_SEARCH_FETCH_LIMIT = 500;

// How long an account's server search may run before it ends as 'timedout', so one the engine
// never answers can't hold up the account's queue and the search bar's indicator for good. A
// search matches (10 s or more on Yahoo, live 2026-10-25) and then downloads up to 500 bodies in
// batches of up to 20 MB; two minutes leaves room for that on a slow connection. A detached
// search has none: it can't hold up the queue, as any newer search replaces it.
const SERVER_SEARCH_DEADLINE_MS = 2 * 60 * 1000;

export interface ServerSearchResult {
  accountId: string;
  // 'skipped': not sent, as the account's sync process isn't running or its server can't run
  // the query. 'exited': the sync process stopped before the server finished. 'timedout': the
  // server had not finished within SERVER_SEARCH_DEADLINE_MS. 'detached': the caller stopped
  // waiting while the search was still waiting or running, and it goes on without them.
  status: 'done' | 'skipped' | 'exited' | 'timedout' | 'detached';
  // Set when the server search failed, or ended early ('superseded').
  error?: string;
  // Folders the server could not search.
  errors?: { folderId: string; error: string }[];
}

export interface ServerSearch {
  // Resolves once every account's server is done, its sync process has exited, or the search
  // was cancelled or detached.
  // One result per account that ended or was detached; none for one that was cancelled.
  done: Promise<ServerSearchResult[]>;
  // Ends the searches still waiting or running.
  cancel: () => void;
  // Stops waiting for the searches still waiting or running without ending them, so their
  // servers go on downloading the bodies of what they match. Each runs until its server is
  // done, its sync process exits, or a newer search on the account replaces it.
  detach: () => void;
}

interface QueuedSearch {
  accountId: string;
  searchId: string;
  request: RemoteSearchRequest;
  // The sync process the search was sent to, once it has been.
  client?: SyncProcess;
  deadline?: ReturnType<typeof setTimeout>;
  // No one waits for it any more.
  detached?: boolean;
  end: (result: ServerSearchResult | null) => void;
}

// accountId -> its server searches in the order they were asked for. Only the first has been
// sent: the sync engine runs one search per account and ends the running one when another
// arrives, so each caller's search waits its turn instead. A detached search does not hold up
// a newer one (replaceDetached).
const queues = new Map<string, QueuedSearch[]>();
let unlisteners: (() => void)[] = [];

// A process resetting the account's cache does not search.
function runningSyncProcess(accountId: string): SyncProcess | null {
  const bridge = AppEnv.mailsyncBridge;
  const client = bridge && bridge.clients()[accountId];
  return client && client.spawned && !bridge.isResettingCache(accountId) ? client : null;
}

// Sends the account's first search, if it is waiting. One that can't be sent ends.
function runNext(accountId: string) {
  const queue = queues.get(accountId) || [];
  while (queue.length && !queue[0].client) {
    const search = queue[0];
    // sendMessageToAccount shows the "unable to sync" dialog for an account whose sync process
    // is not running; a search is silent about it and skips the account.
    search.client = runningSyncProcess(accountId);
    if (search.client) {
      // Set before sending: a process that has exited ends its searches while being sent one,
      // and removing the search then clears its deadline.
      if (!search.detached) {
        search.deadline = setTimeout(
          () => stop(search, { accountId, status: 'timedout' }),
          SERVER_SEARCH_DEADLINE_MS
        );
      }
      AppEnv.mailsyncBridge.sendMessageToAccount(accountId, {
        type: 'search-remote',
        searchId: search.searchId,
        fetchLimit: REMOTE_SEARCH_FETCH_LIMIT,
        ...search.request,
      });
    } else {
      remove(search);
      search.end({ accountId, status: 'skipped' });
    }
  }
}

function remove(search: QueuedSearch) {
  clearTimeout(search.deadline);
  const queue = queues.get(search.accountId) || [];
  const index = queue.indexOf(search);
  if (index !== -1) queue.splice(index, 1);
  if (queue.length === 0) queues.delete(search.accountId);
  if (queues.size === 0) {
    unlisteners.forEach((unlisten) => unlisten());
    unlisteners = [];
  }
}

// The engine reports one `done` per search, also with error 'superseded' for one it ended early.
const onResult = (result: { id: string; done: boolean } & Partial<ServerSearchResult>) => {
  if (!result.done) return;
  for (const [accountId, [running]] of queues) {
    if (running.searchId !== result.id) continue;
    remove(running);
    running.end({ accountId, status: 'done', error: result.error, errors: result.errors });
    runNext(accountId);
    return;
  }
};

// A process that exited answers none of the searches it was sent. Matched by process: a
// replaced one may exit after its successor has been sent a search. The searches waiting
// behind it end too, rather than wait for the restarted process.
const onExit = (client: SyncProcess) => {
  for (const [accountId, queue] of [...queues]) {
    if (queue[0].client !== client) continue;
    for (const search of [...queue]) {
      remove(search);
      search.end({ accountId, status: 'exited' });
    }
  }
};

// A detached search gives way to any search asked for after it on the account. One still
// waiting is dropped. A running one leaves the queue, and the next is sent at once: the engine
// ends the running search then, reporting it 'superseded', a `done` that onResult no longer
// matches to a queued search.
function replaceDetached(accountId: string) {
  const queue = queues.get(accountId) || [];
  queue.slice(0, -1).forEach((search) => search.detached && remove(search));
  runNext(accountId);
}

// Ends a search before its server is done: `result` is null for one its caller cancelled.
function stop(search: QueuedSearch, result: ServerSearchResult | null) {
  const sentTo = search.client;
  remove(search);
  search.end(result);
  if (!sentTo) return;
  // Only the process the search was sent to is running it, not one that replaced it since.
  if (runningSyncProcess(search.accountId) === sentTo) {
    AppEnv.mailsyncBridge.sendMessageToAccount(search.accountId, {
      type: 'search-remote-cancel',
      searchId: search.searchId,
    });
  }
  runNext(search.accountId);
}

/**
 * Runs `query` on each account's mail server, the request the search bar sends, which downloads
 * the bodies of the newest matches into the local index. Results come from the local query
 * alone, run once `done` resolves or while the servers search.
 */
export function searchMailServers(query: QueryExpression, accountIds: string[]): ServerSearch {
  const results: ServerSearchResult[] = [];
  const mine = new Set<QueuedSearch>();
  let resolve: (results: ServerSearchResult[]) => void;
  const done = new Promise<ServerSearchResult[]>((r) => (resolve = r));
  let sending = true;
  const ended = (search: QueuedSearch, result: ServerSearchResult | null) => {
    mine.delete(search);
    if (result) results.push(result);
    if (!sending && mine.size === 0) resolve(results);
  };

  // Every request is compiled before any is sent.
  const searches: QueuedSearch[] = [];
  for (const accountId of accountIds) {
    const account = AccountStore.accountForId(accountId);
    const request =
      account && runningSyncProcess(accountId)
        ? RemoteSearchQueryBackend.compile(query, account, CategoryStore.categories(accountId))
        : null;
    if (!request) {
      results.push({ accountId, status: 'skipped' });
      continue;
    }
    const search: QueuedSearch = {
      accountId,
      searchId: Utils.generateTempId(),
      request,
      end: (result) => ended(search, result),
    };
    searches.push(search);
  }

  for (const search of searches) {
    if (queues.size === 0) {
      unlisteners = [
        Actions.remoteSearchResultReceived.listen(onResult),
        Actions.mailsyncProcessExited.listen(onExit),
      ];
    }
    if (!queues.has(search.accountId)) queues.set(search.accountId, []);
    queues.get(search.accountId).push(search);
    mine.add(search);
    replaceDetached(search.accountId);
  }
  sending = false;
  if (mine.size === 0) resolve(results);

  return {
    done,
    cancel: () => [...mine].forEach((search) => stop(search, null)),
    detach: () => {
      const detached = [...mine];
      mine.clear();
      for (const search of detached) {
        // One with a newer search behind it gives way at once, so it is not still searching.
        const queue = queues.get(search.accountId);
        const keepsRunning = queue[queue.length - 1] === search;
        search.detached = true;
        search.end = () => {};
        clearTimeout(search.deadline);
        results.push({
          accountId: search.accountId,
          status: keepsRunning ? 'detached' : 'timedout',
        });
      }
      if (detached.length) resolve(results);
      detached.forEach((search) => replaceDetached(search.accountId));
    },
  };
}
