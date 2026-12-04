import {
  Actions,
  AccountStore,
  CategoryStore,
  RemoteSearchQueryBackend,
  SearchQueryAST,
  SearchQueryParser,
  Utils,
} from 'mailspring-exports';
import { QueryExpression } from '../../../src/services/search/search-query-ast';
import { isFolderAllowed } from './mcp-access-control';

// A server can take 10 s or more to answer (Yahoo, live 2026-10-25).
export const SERVER_SEARCH_TIMEOUT_MS = 15 * 1000;

// The threads search_mail asks each server for: mailsync's default, SEARCH_DEFAULT_LIMIT
// (SearchWorker.cpp). The server ranks its matches by the matching message's date, not by
// thread activity as search_mail does, so asking for fewer could drop a thread from every page.
// With fetchLimit 0 the server-side cost is the same.
export const SERVER_SEARCH_MAX_THREADS = 1000;

export interface ServerSearchOutcome {
  /** Threads the servers matched, all of them already stored locally. */
  threadIds: string[];
  /** Why the servers' answer may be incomplete, for the agent to read. */
  notes: string[];
}

interface SearchResult {
  id: string;
  done: boolean;
  threadIds?: string[];
  error?: string;
  errors?: { folderId: string; error: string }[];
}

type SyncProcess = ReturnType<typeof AppEnv.mailsyncBridge.clients>[string];

const labelFor = (accountId: string) =>
  AccountStore.accountForId(accountId)?.emailAddress || accountId;

const isRunning = (client: SyncProcess | undefined) => !!client && client.spawned;

// A bare word or phrase is the only term the server can answer better than the local index:
// headers are stored for all mail, bodies only for recent mail.
const hasTextTerm = (node: any): boolean =>
  node instanceof SearchQueryAST.GenericQueryExpression ||
  [node.e1, node.e2].some((child) => child && hasTextTerm(child));

/** The parsed `query` if searchMailServers would ask the servers about it, else null. */
export const serverSearchQuery = (query: string) => {
  let ast;
  try {
    ast = SearchQueryParser.parse(query);
  } catch {
    return null;
  }
  return hasTextTerm(ast) && AppEnv.mailsyncBridge ? ast : null;
};

/**
 * Runs `ast` (from serverSearchQuery) on each account's mail server, the way the search bar
 * does (thread-search/lib/search-query-subscription.ts), and resolves with the matched threads
 * once every server has listed them or SERVER_SEARCH_TIMEOUT_MS has passed.
 * Never rejects: an account whose server can't be asked is skipped with a note.
 *
 * A sync process runs one server search at a time and a new one ends the running one, so an
 * account already searching (in the app or for another call) is skipped, and a search the
 * app starts ends this one.
 */
export async function searchMailServers(
  ast: QueryExpression,
  accountIds: string[]
): Promise<ServerSearchOutcome> {
  const notes: string[] = [];
  const pending = new Map<string, { accountId: string; client: SyncProcess }>();
  const threadIds = new Map<string, string[]>();
  const limit = SERVER_SEARCH_MAX_THREADS;
  // Set once every request is out: a process whose stdin has closed exits while being sent one.
  let allAnswered = () => {};
  let timer: NodeJS.Timeout;

  const answered = (searchId: string) => {
    pending.delete(searchId);
    if (pending.size === 0) allAnswered();
  };
  // Best effort: a failed cancel must not stop the others or the cleanup.
  const cancel = (accountId: string, searchId: string) => {
    try {
      if (isRunning(AppEnv.mailsyncBridge.clients()[accountId])) {
        AppEnv.mailsyncBridge.sendMessageToAccount(accountId, {
          type: 'search-remote-cancel',
          searchId,
        });
      }
    } catch (err) {
      // Nothing more to do: the search then runs until it finishes or its process exits.
    }
  };
  const unlistenResults = Actions.remoteSearchResultReceived.listen((result: SearchResult) => {
    const sent = pending.get(result.id);
    if (!sent) return;
    const label = labelFor(sent.accountId);
    if (result.threadIds) threadIds.set(sent.accountId, result.threadIds);
    if (!result.done) return;

    if (result.error === 'superseded') {
      notes.push(
        `${label}: a search in Mailspring took over its server, so its results may be incomplete.`
      );
    } else if (result.error) {
      notes.push(`${label}: the server search failed (${result.error}).`);
    }
    // A folder MCP may not see goes unnamed, as its threads go unlisted.
    const folders = (result.errors || [])
      .filter(({ folderId }) => isFolderAllowed(sent.accountId, folderId))
      .map(
        ({ folderId, error }) =>
          `${CategoryStore.byId(sent.accountId, folderId)?.displayName || folderId} (${error})`
      );
    if (folders.length) {
      notes.push(
        `${label}: some folders could not be searched on the server: ${folders.join(', ')}.`
      );
    }
    answered(result.id);
  });
  const unlistenExits = Actions.mailsyncProcessExited.listen((client: SyncProcess) => {
    for (const [searchId, sent] of pending) {
      if (sent.client === client) {
        notes.push(`${labelFor(sent.accountId)}: the sync engine stopped during the search.`);
        answered(searchId);
      }
    }
  });

  // Sends the search to one account's server, or returns why it was not sent.
  const ask = (accountId: string, searchId: string): string | null => {
    const account = AccountStore.accountForId(accountId);
    const client = AppEnv.mailsyncBridge.clients()[accountId];
    if (!account) return null;
    if (AppEnv.mailsyncBridge.isResettingCache(accountId)) {
      return 'its cache is being reset, so its server was not searched.';
    }
    // sendMessageToAccount would show the "unable to sync" dialog for a stopped process.
    if (!isRunning(client)) {
      return 'not syncing, so its server was not searched.';
    }
    if (AppEnv.mailsyncBridge.isRemoteSearchRunning(accountId)) {
      return 'its server is busy with another search, in Mailspring or for another search_mail call, so only stored mail was searched.';
    }
    const request = RemoteSearchQueryBackend.compile(
      ast,
      account,
      CategoryStore.categories(accountId)
    );
    if (!request) {
      return 'the query has terms only stored mail can answer, so only stored mail was searched.';
    }
    pending.set(searchId, { accountId, client });
    AppEnv.mailsyncBridge.sendMessageToAccount(accountId, {
      type: 'search-remote',
      searchId,
      limit,
      // No bodies: get_message and get_thread download a missing body when read.
      fetchLimit: 0,
      ...request,
    });
    return null;
  };

  try {
    for (const accountId of accountIds) {
      const searchId = Utils.generateTempId();
      let skipped: string | null;
      try {
        skipped = ask(accountId, searchId);
      } catch (err) {
        if (pending.delete(searchId)) cancel(accountId, searchId);
        skipped = `its server could not be searched (${err.message}).`;
      }
      if (skipped) notes.push(`${labelFor(accountId)}: ${skipped}`);
    }

    if (pending.size > 0) {
      await new Promise<void>((resolve) => {
        allAnswered = resolve;
        timer = setTimeout(() => {
          for (const { accountId } of pending.values()) {
            notes.push(
              `${labelFor(accountId)}: the server did not answer within ${SERVER_SEARCH_TIMEOUT_MS / 1000} s, so its results may be incomplete.`
            );
          }
          resolve();
        }, SERVER_SEARCH_TIMEOUT_MS);
      });
    }
  } finally {
    clearTimeout(timer);
    unlistenResults();
    unlistenExits();
    // Searches still running: timed out, or abandoned by an exception.
    for (const [searchId, { accountId }] of pending) {
      cancel(accountId, searchId);
    }
  }

  return { threadIds: [...new Set([...threadIds.values()].flat())], notes };
}
