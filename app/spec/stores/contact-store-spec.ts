import _ from 'underscore';
import { Contact } from '../../src/flux/models/contact';
import ContactStore from '../../src/flux/stores/contact-store';
import DatabaseStore from '../../src/flux/stores/database-store';
import { AccountStore } from '../../src/flux/stores/account-store';

describe('ContactStore.searchContacts', () => {
  it('asks the database for ten matches per account unless told otherwise', async () => {
    const query: any = {
      search: () => query,
      background: () => query,
      where: () => query,
      order: () => query,
      limit: jasmine.createSpy('limit').andCallFake(() => query),
      then: (callback) => Promise.resolve([]).then(callback),
    };
    spyOn(DatabaseStore, 'findAll').andReturn(query);
    spyOn(AccountStore, 'accounts').andReturn([{ id: 'a' }, { id: 'b' }]);
    spyOn(AppEnv.config, 'get').andReturn([]);

    await ContactStore.searchContacts('andrew');
    expect(query.limit).toHaveBeenCalledWith(20);

    await ContactStore.searchContacts('andrew', { limit: 1 });
    expect(query.limit).toHaveBeenCalledWith(2);
  });

  it('does not cap the full-text match before filtering and ranking contacts', async () => {
    const query: any = {
      search: jasmine.createSpy('search').andCallFake(() => query),
      background: jasmine.createSpy('background').andCallFake(() => query),
      where: () => query,
      order: () => query,
      limit: () => query,
      then: (callback) => Promise.resolve([]).then(callback),
    };
    spyOn(DatabaseStore, 'findAll').andReturn(query);
    spyOn(AccountStore, 'accounts').andReturn([{ id: 'a' }]);
    spyOn(AppEnv.config, 'get').andReturn([]);

    await ContactStore.searchContacts('info');
    expect(query.search).toHaveBeenCalledWith('info', { matchLimit: null });
    expect(query.background).toHaveBeenCalled();
  });
});

describe('ContactStore removed suggestions', () => {
  const KEY = 'core.contacts.removedSuggestions';
  let removed: string[];
  let query: any;
  let rows: Contact[];

  const emailClauses = () =>
    query.where.calls.map((call) => call.args[0]).filter((m) => m.attr.modelKey === 'email');

  beforeEach(() => {
    removed = [];
    rows = [];
    query = {
      search: () => query,
      background: () => query,
      limit: () => query,
      order: () => query,
      where: jasmine.createSpy('where').andCallFake(() => query),
      then: (callback) => Promise.resolve(rows).then(callback),
    };
    spyOn(DatabaseStore, 'findAll').andReturn(query);
    spyOn(AccountStore, 'accounts').andReturn([{ id: 'a' }]);
    spyOn(AppEnv.config, 'get').andCallFake((key) => (key === KEY ? removed : []));
    spyOn(AppEnv.config, 'set').andCallFake((key, value) => {
      if (key === KEY) removed = value;
    });
    spyOn(console, 'warn');
  });

  it('remembers each removed address once, in lower case', () => {
    ContactStore.removeSuggestions(['Jane@Old.com', 'sam@old.com']);
    ContactStore.removeSuggestions(['jane@old.com']);
    expect(removed).toEqual(['jane@old.com', 'sam@old.com']);
  });

  it('forgets restored addresses however they are capitalised', () => {
    removed = ['jane@old.com', 'sam@old.com', 'kim@old.com'];
    ContactStore.restoreSuggestions(['JANE@old.com', 'kim@old.com']);
    expect(removed).toEqual(['sam@old.com']);
  });

  const suggestionQueries: [string, () => PromiseLike<any>][] = [
    ['searchContacts', () => ContactStore.searchContacts('ja')],
    ['topContacts', () => ContactStore.topContacts()],
  ];

  for (const [name, run] of suggestionQueries) {
    describe(name, () => {
      it('keeps removed addresses out of the query, where they would use up its limit', async () => {
        removed = ['jane@old.com', 'sam@old.com'];
        await run();
        const [clause, ...others] = emailClauses();
        expect(others).toEqual([]);
        expect(clause.comparator).toBe('not in');
        expect(clause.val).toEqual(['jane@old.com', 'sam@old.com']);
      });

      it('asks nothing about addresses while none are removed', async () => {
        await run();
        expect(emailClauses()).toEqual([]);
        expect(console.warn).not.toHaveBeenCalled();
      });

      it('drops a removed address the address book holds in capitals', async () => {
        removed = ['jane@old.com'];
        rows = [
          new Contact({ id: '1', email: 'Jane@Old.com', name: 'Jane', source: 'carddav' }),
          new Contact({ id: '2', email: 'sam@new.com', name: 'Sam', source: 'mail' }),
        ];
        const results = await run();
        expect(results.map((c) => c.email)).toEqual(['sam@new.com']);
      });
    });
  }
});

xdescribe('ContactStore', function () {
  beforeEach(function () {
    spyOn(AppEnv, 'isMainWindow').andReturn(true);
  });

  describe('when searching for a contact', function () {
    beforeEach(function () {
      this.c1 = new Contact({ name: '', email: '1test@mailspring.com', refs: 7 });
      this.c2 = new Contact({ name: 'First', email: '2test@mailspring.com', refs: 6 });
      this.c3 = new Contact({ name: 'First Last', email: '3test@mailspring.com', refs: 5 });
      this.c4 = new Contact({ name: 'Fit', email: 'fit@mailspring.com', refs: 4 });
      this.c5 = new Contact({ name: 'Fins', email: 'fins@mailspring.com', refs: 3 });
      this.c6 = new Contact({ name: 'Fill', email: 'fill@mailspring.com', refs: 2 });
      this.c7 = new Contact({ name: 'Fin', email: 'fin@mailspring.com', refs: 1 });
    });

    it('can find by first name', function () {
      waitsForPromise(() => {
        return ContactStore.searchContacts('First').then((results) => {
          expect(results.length).toBe(2);
          expect(results[0]).toBe(this.c2);
          expect(results[1]).toBe(this.c3);
        });
      });
    });

    it('can find by last name', function () {
      waitsForPromise(() => {
        return ContactStore.searchContacts('Last').then((results) => {
          expect(results.length).toBe(1);
          expect(results[0]).toBe(this.c3);
        });
      });
    });

    it('can find by email', function () {
      waitsForPromise(() => {
        return ContactStore.searchContacts('1test').then((results) => {
          expect(results.length).toBe(1);
          expect(results[0]).toBe(this.c1);
        });
      });
    });

    it('is case insensitive', function () {
      waitsForPromise(() => {
        return ContactStore.searchContacts('FIrsT').then((results) => {
          expect(results.length).toBe(2);
          expect(results[0]).toBe(this.c2);
          expect(results[1]).toBe(this.c3);
        });
      });
    });

    it('only returns the number requested', function () {
      waitsForPromise(() => {
        return ContactStore.searchContacts('FIrsT', { limit: 1 }).then((results) => {
          expect(results.length).toBe(1);
          expect(results[0]).toBe(this.c2);
        });
      });
    });

    it('returns no more than 10 by default', () =>
      waitsForPromise(() => {
        return ContactStore.searchContacts('fi').then((results) => {
          expect(results.length).toBe(10);
        });
      }));

    it('can return more than 10 if requested', () =>
      waitsForPromise(() => {
        return ContactStore.searchContacts('fi', { limit: 11 }).then((results) => {
          expect(results.length).toBe(11);
        });
      }));
  });

  describe('isValidContact', function () {
    it('should call contact.isValid', function () {
      const contact = new Contact({} as any);
      spyOn(contact, 'isValid').andReturn(true);
      expect(ContactStore.isValidContact(contact)).toBe(true);
    });

    it('should return false for non-Contact objects', () =>
      expect(
        ContactStore.isValidContact({
          name: 'Ben',
          email: 'ben@mailspring.com',
        } as unknown as Contact)
      ).toBe(false));

    it("returns false if we're not passed a contact", () =>
      expect(ContactStore.isValidContact(undefined as unknown as Contact)).toBe(false));
  });
});

describe('ContactStore.parseContactsInString', () => {
  const testCases = {
    // Single contact test cases
    'evan@mailspring.com': [
      new Contact({ name: 'evan@mailspring.com', email: 'evan@mailspring.com' }),
    ],
    'Evan Morikawa': [],
    "'evan@mailspring.com'": [
      new Contact({ name: 'evan@mailspring.com', email: 'evan@mailspring.com' }),
    ],
    '"evan@mailspring.com"': [
      new Contact({ name: 'evan@mailspring.com', email: 'evan@mailspring.com' }),
    ],
    "'evan@mailspring.com": [
      new Contact({ name: "'evan@mailspring.com", email: "'evan@mailspring.com" }),
    ],
    'Evan Morikawa <evan@mailspring.com>': [
      new Contact({ name: 'Evan Morikawa', email: 'evan@mailspring.com' }),
    ],
    'Evan Morikawa (evan@mailspring.com)': [
      new Contact({ name: 'Evan Morikawa', email: 'evan@mailspring.com' }),
    ],
    'spang (Christine Spang) <noreply+phabricator@nilas.com>': [
      new Contact({ name: 'spang (Christine Spang)', email: 'noreply+phabricator@nilas.com' }),
    ],
    "spang 'Christine Spang' <noreply+phabricator@nilas.com>": [
      new Contact({ name: "spang 'Christine Spang'", email: 'noreply+phabricator@nilas.com' }),
    ],
    'spang "Christine Spang" <noreply+phabricator@nilas.com>': [
      new Contact({ name: 'spang "Christine Spang"', email: 'noreply+phabricator@nilas.com' }),
    ],
    'Evan (evan@mailspring.com)': [new Contact({ name: 'Evan', email: 'evan@mailspring.com' })],
    '"Michael" (mg@mailspring.com)': [new Contact({ name: 'Michael', email: 'mg@mailspring.com' })],
    'announce-uc.1440659566.kankcagcmaacemjlnoma-security=mailspring.com@lists.openwall.com': [
      new Contact({
        name: 'announce-uc.1440659566.kankcagcmaacemjlnoma-security=mailspring.com@lists.openwall.com',
        email:
          'announce-uc.1440659566.kankcagcmaacemjlnoma-security=mailspring.com@lists.openwall.com',
      }),
    ],

    // Multiple contact test cases
    'Evan Morikawa <evan@mailspring.com>, Ben <ben@mailspring.com>': [
      new Contact({ name: 'Evan Morikawa', email: 'evan@mailspring.com' }),
      new Contact({ name: 'Ben', email: 'ben@mailspring.com' }),
    ],
    'Evan Morikawa <evan@mailspring.com>; Ben <ben@mailspring.com>': [
      new Contact({ name: 'Evan Morikawa', email: 'evan@mailspring.com' }),
      new Contact({ name: 'Ben', email: 'ben@mailspring.com' }),
    ],
    'mark@mailspring.com\nGleb (gleb@mailspring.com)\rEvan Morikawa <evan@mailspring.com>, spang (Christine Spang) <noreply+phabricator@nilas.com>':
      [
        new Contact({ name: '', email: 'mark@mailspring.com' }),
        new Contact({ name: 'Gleb', email: 'gleb@mailspring.com' }),
        new Contact({ name: 'Evan Morikawa', email: 'evan@mailspring.com' }),
        new Contact({ name: 'spang (Christine Spang)', email: 'noreply+phabricator@nilas.com' }),
      ],

    // Quoted names and addresses, the way mail clients write them
    '"Doe, John" <john@mailspring.com>,\n"Roe, Jane" <jane@mailspring.com>': [
      new Contact({ name: 'Doe, John', email: 'john@mailspring.com' }),
      new Contact({ name: 'Roe, Jane', email: 'jane@mailspring.com' }),
    ],
    "'Doe, John' <john@mailspring.com>; 'jane@mailspring.com' <jane@mailspring.com>": [
      new Contact({ name: 'Doe, John', email: 'john@mailspring.com' }),
      new Contact({ name: 'jane@mailspring.com', email: 'jane@mailspring.com' }),
    ],
    "'john@mailspring.com'; 'jane@mailspring.com'": [
      new Contact({ name: 'john@mailspring.com', email: 'john@mailspring.com' }),
      new Contact({ name: 'jane@mailspring.com', email: 'jane@mailspring.com' }),
    ],
    '"john@mailspring.com", "Roe; Jane (jane@nilas.com)" <jane@mailspring.com>': [
      new Contact({ name: 'john@mailspring.com', email: 'john@mailspring.com' }),
      new Contact({ name: 'Roe; Jane (jane@nilas.com)', email: 'jane@mailspring.com' }),
    ],

    // Names with a comma and no quotes: Outlook, and a recipient that is being edited
    'Doe, John <john@mailspring.com>; Roe, Jane <jane@mailspring.com>': [
      new Contact({ name: 'Doe, John', email: 'john@mailspring.com' }),
      new Contact({ name: 'Roe, Jane', email: 'jane@mailspring.com' }),
    ],
    'john@intranet, Roe, Jane <jane@mailspring.com>': [
      new Contact({ name: 'Roe, Jane', email: 'jane@mailspring.com' }),
    ],

    // Text between an address and the comma after it is not part of the next name
    'john@mailspring.com (John Doe), Jane <jane@mailspring.com>': [
      new Contact({ name: 'john@mailspring.com', email: 'john@mailspring.com' }),
      new Contact({ name: 'Jane', email: 'jane@mailspring.com' }),
    ],
    'john@mailspring.com (Doe, John), Roe, Jane <jane@mailspring.com>': [
      new Contact({ name: 'john@mailspring.com', email: 'john@mailspring.com' }),
      new Contact({ name: 'Roe, Jane', email: 'jane@mailspring.com' }),
    ],
    'John < john@mailspring.com >, Roe, Jane <jane@mailspring.com>': [
      new Contact({ name: 'john@mailspring.com', email: 'john@mailspring.com' }),
      new Contact({ name: 'Roe, Jane', email: 'jane@mailspring.com' }),
    ],
  };

  _.forEach(testCases, (value, key) =>
    it(`works for ${key}`, () =>
      waitsForPromise(() =>
        ContactStore.parseContactsInString(key, { skipNameLookup: true }).then(function (contacts) {
          const contactStrings = contacts.map((c) => c.toString());
          const expectedContacts = value.map((c) => c.toString());
          expect(contactStrings).toEqual(expectedContacts);
        })
      ))
  );
});
