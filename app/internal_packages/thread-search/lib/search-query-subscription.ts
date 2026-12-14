import _ from 'underscore';
import {
  Actions,
  Thread,
  DatabaseStore,
  SearchQueryParser,
  ComponentRegistry,
  MutableQuerySubscription,
} from 'mailspring-exports';
import { searchMailServers, ServerSearch } from '../../../src/services/search/server-search';

class SearchQuerySubscription extends MutableQuerySubscription<Thread> {
  _searchQuery: string;
  _accountIds: string[];
  _connections = [];
  _extDisposables = [];
  _searching = false;
  _haveLocalResults = false;
  _parsedQuery = null;
  // The server searches not yet done
  _serverSearch: ServerSearch = null;
  // Set once the last view stops listening. A search that ends later must not start a server
  // search, update the results or turn off the indicator of the search that replaced it.
  _tornDown = false;

  constructor(searchQuery: string, accountIds: string[]) {
    super(null, { emitResultSet: true });
    this._searchQuery = searchQuery;
    this._accountIds = accountIds;

    _.defer(() => this.performSearch());
  }

  replaceRange = () => {
    // TODO
  };

  performSearch() {
    if (this._tornDown) return;
    this._searching = true;
    let parsedQuery = null;
    try {
      parsedQuery = SearchQueryParser.parse(this._searchQuery);
    } catch (e) {
      console.info('Failed to parse local search query, falling back to generic query', e);
    }
    this._parsedQuery = parsedQuery;
    this.performLocalSearch();
    this.performRemoteSearch();
    this.performExtensionSearch();
  }

  performLocalSearch() {
    let dbQuery = DatabaseStore.findAll<Thread>(Thread);
    if (this._accountIds.length === 1) {
      dbQuery = dbQuery.where({ accountId: this._accountIds[0] });
    }
    if (this._parsedQuery) {
      dbQuery = dbQuery.structuredSearch(this._parsedQuery);
    } else {
      dbQuery = dbQuery.search(this._searchQuery);
    }
    dbQuery = dbQuery
      .background()
      .order(Thread.attributes.lastMessageReceivedTimestamp.descending())
      .limit(1000);

    this.replaceQuery(dbQuery);
  }

  // The local index holds message bodies only for recent mail, so the query also runs on each
  // account's server, which downloads the bodies of its newest matches into the index. Results
  // come from the local query alone: the engine saves the thread of each body it stores, and a
  // saved thread the results lack runs the query again (StructuredSearchMatcher.evaluate).
  performRemoteSearch() {
    if (!this._parsedQuery || !AppEnv.mailsyncBridge) {
      return;
    }
    const search = searchMailServers(this._parsedQuery, this._accountIds);
    this._serverSearch = search;
    search.done.then(() => {
      if (this._serverSearch === search) {
        this._serverSearch = null;
        this._completeWhenAnswered();
      }
    });
  }

  _createResultAndTrigger() {
    if (this._tornDown) return;
    super._createResultAndTrigger();
    this._haveLocalResults = true;
    this._completeWhenAnswered();
  }

  // A failed local query counts as answered, or the searching indicator would stay on.
  _onQueryFailed(error: Error) {
    super._onQueryFailed(error);
    this._haveLocalResults = true;
    this._completeWhenAnswered();
  }

  // The searching indicator stays on until the local results are in, with no query running,
  // and every server asked has answered: a server can take 10 s or more (Yahoo, live
  // 2026-10-25), and the threads of the last bodies it stores run the query again just before
  // it reports done.
  _completeWhenAnswered() {
    if (this._tornDown) return;
    if (this._searching && this._haveLocalResults && !this._updateInFlight && !this._serverSearch) {
      this._searching = false;
      Actions.searchCompleted();
    }
  }

  _addThreadIdsToSearch(ids: string[] = []) {
    const currentResults = this._set && this._set.ids().length > 0;
    let searchIds = ids;
    if (currentResults) {
      const currentResultIds = this._set.ids();
      searchIds = [...new Set(currentResultIds.concat(ids))];
    }
    const dbQuery = DatabaseStore.findAll<Thread>(Thread)
      .where({ id: searchIds })
      .order(Thread.attributes.lastMessageReceivedTimestamp.descending());
    this.replaceQuery(dbQuery);
  }

  performExtensionSearch() {
    const searchExtensions = ComponentRegistry.findComponentsMatching({
      role: 'SearchBarResults',
    });

    this._extDisposables = searchExtensions.map((ext) => {
      return ext.observeThreadIdsForQuery(this._searchQuery).subscribe((ids = []) => {
        const allIds = ids.flat().filter(Boolean);
        if (allIds.length === 0) return;
        this._addThreadIdsToSearch(allIds);
      });
    });
  }

  onLastCallbackRemoved() {
    this._tornDown = true;
    this._connections.forEach((conn) => conn.end());
    this._extDisposables.forEach((disposable) => disposable.dispose());
    if (this._serverSearch) {
      this._serverSearch.cancel();
      this._serverSearch = null;
    }
  }
}

export default SearchQuerySubscription;
