import LocalSearchQueryBackend from '../../services/search/search-query-backend-local';
import { QueryExpression } from '../../services/search/search-query-ast';
import { Attribute } from './attribute';
import { AttributeCollection } from './attribute-collection';
import { Model } from '../models/model';

// https://www.sqlite.org/faq.html#q14
// That's right. Two single quotes in a row…
const singleQuoteEscapeSequence = "''";

// https://www.sqlite.org/fts5.html#section_3
const doubleQuoteEscapeSequence = '""';

/*
Public: The Matcher class encapsulates a particular comparison clause on an {Attribute}.
Matchers can evaluate whether or not an object matches them, and also compose
SQL clauses for the DatabaseStore. Each matcher has a reference to a model
attribute, a comparator and a value.

```javascript

// Retrieving Matchers

isUnread = Thread.attributes.unread.equal(true)

hasLabel = Thread.attributes.categories.contains('label-id-123')

// Using Matchers in Database Queries

DatabaseStore.findAll<Thread>(Thread).where(isUnread)...

// Using Matchers to test Models

threadA = new Thread(unread: true)
threadB = new Thread(unread: false)

isUnread.evaluate(threadA)
// => true
isUnread.evaluate(threadB)
// => false

```

Section: Database
*/
export class Matcher {
  static get Or() {
    return OrCompositeMatcher;
  }
  static get And() {
    return AndCompositeMatcher;
  }
  static get Not() {
    return NotCompositeMatcher;
  }
  static get Search() {
    return SearchMatcher;
  }
  static get StructuredSearch() {
    return StructuredSearchMatcher;
  }

  static muid = 0;

  attr: Attribute;
  comparator: string;
  val: any;
  muid: number;

  constructor(attr?: Attribute, comparator?: string, val?: any) {
    this.attr = attr;
    this.comparator = comparator;
    this.val = val;

    this.muid = Matcher.muid;
    Matcher.muid = (Matcher.muid + 1) % 50;
  }

  attribute() {
    return this.attr;
  }

  value() {
    return this.val;
  }

  // False for a matcher whose evaluate() is a guess because only the database can tell, such
  // as full-text search.
  canEvaluate() {
    return true;
  }

  // Whether a listed model that changed from `previous` to `updated` may have stopped matching
  // even though evaluate() still says it matches, so a QuerySubscription must run its query
  // again to find out.
  mayHaveStoppedMatching(previous: Model, updated: Model) {
    return false;
  }

  evaluate(model: Model) {
    let modelValue = model[this.attr.modelKey];
    if (modelValue instanceof Function) {
      modelValue = modelValue();
    }
    let matcherValue = this.val;

    // Dates are compared as milliseconds so `=` is not object identity and so a
    // numeric bound is read as the unix seconds the column stores, matching whereSQL.
    if (modelValue instanceof Date) {
      modelValue = modelValue.getTime();
      if (matcherValue instanceof Date) {
        matcherValue = matcherValue.getTime();
      } else if (typeof matcherValue === 'number') {
        matcherValue = matcherValue * 1000;
      }
    }

    const asId = (v) => (v && v.id ? v.id : v);

    switch (this.comparator) {
      case '=':
        // triple-equals would break this, because we convert false to 0, true to 1
        return modelValue == matcherValue; // eslint-disable-line
      case '!=':
        return modelValue != matcherValue; // eslint-disable-line
      case '<':
        return modelValue < matcherValue;
      case '>':
        return modelValue > matcherValue;
      case '<=':
        return modelValue <= matcherValue;
      case '>=':
        return modelValue >= matcherValue;
      case 'in':
        return matcherValue.includes(modelValue);
      case 'not in':
        return !matcherValue.includes(modelValue);
      case 'contains': {
        const search = asId(matcherValue);
        for (const item of modelValue) {
          if (asId(item) === search) return true;
        }
        return false;
      }
      case 'containsAny': {
        const idSet = new Set(modelValue.map(asId));
        return matcherValue.some((submatcherValue) => idSet.has(asId(submatcherValue)));
      }
      case 'startsWith':
        return modelValue.startsWith(matcherValue);
      case 'like':
        return modelValue.search(new RegExp(`.*${matcherValue}.*`, 'gi')) >= 0;
      default:
        throw new Error(
          `Matcher.evaulate() not sure how to evaluate ${this.attr.modelKey} with comparator ${this.comparator}`
        );
    }
  }

  joinTableRef() {
    return `M${this.muid}`;
  }

  joinSQL(klass): string | false {
    switch (this.comparator) {
      case 'contains':
      case 'containsAny': {
        const joinTable = (this.attr as AttributeCollection).tableNameForJoinAgainst(klass);
        const joinTableRef = this.joinTableRef();
        return `INNER JOIN \`${joinTable}\` AS \`${joinTableRef}\` ON \`${joinTableRef}\`.\`id\` = \`${klass.name}\`.\`id\``;
      }
      default:
        return false;
    }
  }

  whereSQL(klass: typeof Model) {
    const val = this.comparator === 'like' ? `%${this.val}%` : this.val;
    let escaped = null;

    if (typeof val === 'string') {
      escaped = `'${val.replace(/'/g, singleQuoteEscapeSequence)}'`;
    } else if (val === true) {
      escaped = 1;
    } else if (val === false) {
      escaped = 0;
    } else if (val instanceof Date) {
      escaped = val.getTime() / 1000;
    } else if (val instanceof Array) {
      const escapedVals = [];
      for (const v of val) {
        if (typeof v !== 'string') {
          throw new Error(`${this.attr.tableColumn} value ${v} must be a string.`);
        }
        escapedVals.push(`'${v.replace(/'/g, singleQuoteEscapeSequence)}'`);
      }
      escaped = `(${escapedVals.join(',')})`;
    } else {
      escaped = val;
    }

    switch (this.comparator) {
      case '=': {
        if (escaped === null) {
          return `\`${klass.name}\`.\`${this.attr.tableColumn}\` IS NULL`;
        }
        return `\`${klass.name}\`.\`${this.attr.tableColumn}\` = ${escaped}`;
      }
      case '!=': {
        if (escaped === null) {
          return `\`${klass.name}\`.\`${this.attr.tableColumn}\` IS NOT NULL`;
        }
        return `\`${klass.name}\`.\`${this.attr.tableColumn}\` != ${escaped}`;
      }
      case 'startsWith': {
        const escapedVal =
          typeof val === 'string'
            ? val.replace(/'/g, singleQuoteEscapeSequence).replace(/[\\%_]/g, (c) => `\\${c}`)
            : val;
        return `\`${klass.name}\`.\`${this.attr.tableColumn}\` LIKE '${escapedVal}%' ESCAPE '\\'`;
      }
      case 'contains':
        return `\`${this.joinTableRef()}\`.\`value\` = ${escaped}`;
      case 'containsAny':
        return `\`${this.joinTableRef()}\`.\`value\` IN ${escaped}`;
      default:
        return `\`${klass.name}\`.\`${this.attr.tableColumn}\` ${this.comparator} ${escaped}`;
    }
  }
}

// Export the composite matchers for use as types
export class OrCompositeMatcher extends Matcher {
  children: Matcher[];

  constructor(children: Matcher[]) {
    super();
    this.children = children;
  }

  attribute() {
    return null;
  }

  value() {
    return null;
  }

  evaluate(model: Model) {
    return this.children.some((matcher) => matcher.evaluate(model));
  }

  joinSQL(klass: typeof Model) {
    const joins = [];
    for (const matcher of this.children) {
      const join = matcher.joinSQL(klass);
      if (join) {
        joins.push(join);
      }
    }
    return joins.length ? joins.join(' ') : false;
  }

  whereSQL(klass: typeof Model) {
    const wheres = this.children.map((matcher) => matcher.whereSQL(klass));
    return `(${wheres.join(' OR ')})`;
  }
}

export class AndCompositeMatcher extends Matcher {
  children: Matcher[];

  constructor(children: Matcher[]) {
    super();
    this.children = children;
  }

  attribute() {
    return null;
  }

  value() {
    return null;
  }

  evaluate(model: Model) {
    return this.children.every((m) => m.evaluate(model));
  }

  joinSQL(klass: typeof Model) {
    const joins = [];
    for (const matcher of this.children) {
      const join = matcher.joinSQL(klass);
      if (join) {
        joins.push(join);
      }
    }
    return joins.join(' ');
  }

  whereSQL(klass: typeof Model) {
    const wheres = this.children.map((m) => m.whereSQL(klass));
    return `(${wheres.join(' AND ')})`;
  }
}

class NotCompositeMatcher extends AndCompositeMatcher {
  whereSQL(klass: typeof Model) {
    return `NOT (${super.whereSQL(klass)})`;
  }
}

// Search also filters on these fields (`in:`, `is:unread`, `is:starred`, `has:attachment`,
// dates): a thread moved to the trash must leave results that exclude `in:trash`. A listed
// thread that only gained an indexed body still matches, and while a server search runs the
// sync engine saves the thread of every body it stores, so those saves don't run it again.
function searchFilteredFieldsChanged(previous: any, updated: any) {
  const categoryIds = (m: any) =>
    (m.categories || [])
      .map((c) => c.id)
      .sort()
      .join(',');
  const time = (d: any) => (d instanceof Date ? d.getTime() : d);
  return (
    categoryIds(previous) !== categoryIds(updated) ||
    previous.unread !== updated.unread ||
    previous.starred !== updated.starred ||
    previous.attachmentCount !== updated.attachmentCount ||
    time(previous.firstMessageTimestamp) !== time(updated.firstMessageTimestamp) ||
    time(previous.lastMessageReceivedTimestamp) !== time(updated.lastMessageReceivedTimestamp)
  );
}

class StructuredSearchMatcher extends Matcher {
  _searchQuery: QueryExpression;

  constructor(searchQuery: QueryExpression) {
    super(null, null, null);
    this._searchQuery = searchQuery;
  }

  attribute() {
    return null;
  }

  value() {
    return null;
  }

  // Only running the query again can tell whether a model matches, so every model counts as
  // matching. A saved thread a search does not list therefore makes its QuerySubscription run
  // the query again, which is how a thread whose body the sync engine just indexed joins the
  // results (SearchQuerySubscription).
  evaluate() {
    return true;
  }

  canEvaluate() {
    return false;
  }

  mayHaveStoppedMatching(previous: Model, updated: Model) {
    return searchFilteredFieldsChanged(previous, updated);
  }

  whereSQL(klass: typeof Model) {
    return new LocalSearchQueryBackend(klass.name).compile(this._searchQuery);
  }
}

class SearchMatcher extends Matcher {
  searchQuery: string;
  matchLimit: number | null;

  constructor(searchQuery: string, matchLimit: number | null = 1000) {
    if (typeof searchQuery !== 'string' || searchQuery.length === 0) {
      throw new Error('You must pass a string with non-zero length to search.');
    }
    super(null, null, null);
    this.matchLimit = matchLimit;
    this.searchQuery = searchQuery
      .trim()
      .replace(/^['"]/, '')
      .replace(/['"]$/, '')
      .replace(/'/g, singleQuoteEscapeSequence)
      .replace(/"/g, doubleQuoteEscapeSequence);
  }

  attribute() {
    return null;
  }

  value() {
    return null;
  }

  // The only way to truly check if a model matches this matcher is to run the query
  // again and check if the model is in the results. This is too expensive, so we
  // will always return true so models aren't excluded from the
  // SearchQuerySubscription result set
  evaluate() {
    return true;
  }

  canEvaluate() {
    return false;
  }

  mayHaveStoppedMatching(previous: Model, updated: Model) {
    return searchFilteredFieldsChanged(previous, updated);
  }

  whereSQL(klass: typeof Model) {
    const searchTable = `${klass.name}Search`;
    const limit = this.matchLimit === null ? '' : ` LIMIT ${this.matchLimit}`;
    return `\`${klass.name}\`.\`id\` IN (SELECT \`content_id\` FROM \`${searchTable}\` WHERE \`${searchTable}\` MATCH '"${this.searchQuery}"*'${limit})`;
  }
}
