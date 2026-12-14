import { ListTabular } from 'mailspring-component-kit';
import { Disposable } from 'event-kit';

/**
This class takes an observable which vends QueryResultSets and adapts it so that
you can make it the data source of a MultiselectList.

When the MultiselectList is refactored to take an Observable, this class should
go away!
*/
export class ObservableListDataSource extends ListTabular.DataSource {
  _countEstimate = -1;
  _resultSet = null;
  _resultDesiredLast = null;
  _$resultSetObservable: Rx.Observable<any>;
  _setRetainedRange: (args: { start: number; end: number }) => void;
  _subscription?: Rx.Disposable;

  constructor(
    resultSetObservable: Rx.Observable<any>,
    setRetainedRange: (args: { start: number; end: number }) => void
  ) {
    super();
    this._$resultSetObservable = resultSetObservable;
    this._setRetainedRange = setRetainedRange;

    // Wait until a retained range is set before subscribing to result sets
  }

  _attach = () => {
    this._subscription = this._$resultSetObservable.subscribe((nextResultSet) => {
      if (nextResultSet.range().end === this._resultDesiredLast) {
        this._countEstimate = Math.max(this._countEstimate, nextResultSet.range().end);
      } else {
        this._countEstimate = nextResultSet.range().end;
      }

      const previousResultSet = this._resultSet;
      this._resultSet = nextResultSet;

      // If the result set is derived from a query, remove any items in the selection
      // that do not match the query. This ensures that items "removed from the view"
      // are removed from the selection.
      const query = nextResultSet.query();
      if (query && query.matchersCanEvaluate()) {
        this.selection.removeItemsNotMatching(query.matchers());
      } else if (query) {
        // A search's matchers say every thread matches; its results list every thread that does.
        const selected = this.selection.items();
        this.selection.remove(selected.filter((item) => nextResultSet.offsetOfId(item.id) === -1));
      }

      this.trigger({ previous: previousResultSet, next: nextResultSet });
    });
  };

  setRetainedRange({ start, end }) {
    this._resultDesiredLast = end;
    this._setRetainedRange({ start, end });
    if (!this._subscription) {
      this._attach();
    }
  }

  // Retrieving Data

  count() {
    return this._countEstimate;
  }

  loaded() {
    return this._resultSet !== null;
  }

  empty = () => {
    return !this._resultSet || this._resultSet.empty();
  };

  get = (offset: number) => {
    if (!this._resultSet) {
      return null;
    }
    return this._resultSet.modelAtOffset(offset);
  };

  getById(id: string) {
    if (!this._resultSet) {
      return null;
    }
    return this._resultSet.modelWithId(id);
  }

  indexOfId(id: string) {
    if (!this._resultSet || !id) {
      return -1;
    }
    return this._resultSet.offsetOfId(id);
  }

  itemsCurrentlyInViewMatching(matchFn: (item: any) => boolean) {
    if (!this._resultSet) {
      return [];
    }
    return this._resultSet.models().filter(matchFn);
  }

  cleanup() {
    if (this._subscription) {
      this._subscription.dispose();
    }
    return super.cleanup();
  }
}
