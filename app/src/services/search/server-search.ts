import { Actions, AccountStore, CategoryStore, Utils } from 'mailspring-exports';
import { QueryExpression } from './search-query-ast';
import RemoteSearchQueryBackend, { RemoteSearchRequest } from './search-query-backend-remote';

type SyncProcess = ReturnType<typeof AppEnv.mailsyncBridge.clients>[string];

// Matched messages per server search whose bodies the sync engine downloads: repeat searches
// find most of them stored already, and many searches span recent mail.
const REMOTE_SEARCH_FETCH_LIMIT = 500;

export interface ServerSearchResult {
  accountId: string;
  // 'skipped': not sent, as the account's sync process isn't running or its server can't run
  // the query. 'exited': the sync process stopped before the server finished.
  status: 'done' | 'skipped' | 'exited';
  // Set when the server search failed, or ended early ('superseded').
  error?: string;
  // Folders the server could not search.
  errors?: { folderId: string; error: string }[];
}

export interface ServerSearch {
  // Resolves once every account's server is done, its sync process has exited, or the search
  // was cancelled.
  done: Promise<ServerSearchResult[]>;
  // One per account that has ended so far; none for one that was cancelled.
  results: ServerSearchResult[];
  // Ends the searches still waiting or running.
  cancel: () => void;
}

interface QueuedSearch {
  accountId: string;
  searchId: string;
  request: RemoteSearchRequest;
  // The sync process the search was sent to, once it has been.
  client?: SyncProcess;
  end: (result: ServerSearchResult | null) => void;
}

// accountId -> its server searches in the order they were asked for. Only the first has been
// sent: the sync engine runs one search per account and ends the running one when another
// arrives, so each caller's search waits its turn instead.
const queues = new Map<string, QueuedSearch[]>();
let unlisteners: (() => void)[] = [];

function runningSyncProcess(accountId: string): SyncProcess | null {
  const client = AppEnv.mailsyncBridge && AppEnv.mailsyncBridge.clients()[accountId];
  return client && client.spawned ? client : null;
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

function cancel(search: QueuedSearch) {
  const wasRunning = !!search.client;
  remove(search);
  search.end(null);
  if (!wasRunning) return;
  if (runningSyncProcess(search.accountId)) {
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
    runNext(search.accountId);
  }
  sending = false;
  if (mine.size === 0) resolve(results);

  return {
    done,
    results,
    cancel: () => [...mine].forEach(cancel),
  };
}
