import MailRulesStore, { MailRule } from '../../src/flux/stores/mail-rules-store';
import MailRulesProcessor from '../../src/mail-rules-processor';
import { DatabaseChangeRecord } from '../../src/flux/stores/database-change-record';
import { Message } from '../../src/flux/models/message';
import { Contact } from '../../src/flux/models/contact';
import { AccountStore } from '../../src/flux/stores/account-store';
import { Account } from '../../src/flux/models/account';
import * as Actions from '../../src/flux/actions';

describe('MailRulesStore', function () {
  const now = Date.now();

  function persist(messages: Message[], rawJSON: Record<string, any>[]) {
    MailRulesStore._onDatabaseChanged(
      new DatabaseChangeRecord<Message>({
        type: 'persist',
        objectClass: Message.name,
        objects: messages,
        objectsRawJSON: rawJSON,
      })
    );
  }

  function message(id: string, attrs: Partial<Message> = {}) {
    return new Message({ id, accountId: 'a', date: new Date(now), draft: false, ...attrs });
  }

  beforeEach(function () {
    spyOn(MailRulesProcessor, 'processMessages');
    this.autoSince = MailRulesStore._autoSince;
    MailRulesStore._autoSince = now - 60 * 1000;
  });

  afterEach(function () {
    MailRulesStore._autoSince = this.autoSince;
  });

  it('runs rules on messages whose delta carries rulesReady', function () {
    const ready = message('ready');
    const other = message('other');
    persist([ready, other], [{ id: 'ready', rulesReady: true }, { id: 'other' }]);
    expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([ready]);
  });

  it('ignores fullSyncComplete, which the engine also sets when the body of sent mail is stored', function () {
    persist([message('sent')], [{ id: 'sent', fullSyncComplete: true }]);
    expect(MailRulesProcessor.processMessages).not.toHaveBeenCalled();
  });

  it('skips drafts and messages dated before rules were enabled', function () {
    const draft = message('draft', { draft: true });
    const old = message('old', { date: new Date(now - 120 * 1000) });
    persist(
      [draft, old],
      [
        { id: 'draft', rulesReady: true },
        { id: 'old', rulesReady: true },
      ]
    );
    expect(MailRulesProcessor.processMessages).not.toHaveBeenCalled();
  });

  describe('mail the account sent', function () {
    const work = new Contact({ email: 'me@work.test' });
    const home = new Contact({ email: 'me@home.test' });
    const bob = new Contact({ email: 'bob@example.test' });

    beforeEach(function () {
      const accounts = { 'me@work.test': { id: 'a' }, 'me@home.test': { id: 'b' } };
      spyOn(AccountStore, 'accountForEmail').andCallFake(
        (email: string) => accounts[email] || null
      );
    });

    it('skips mail this account sent to others, which the engine flags once it is filed out of Sent', function () {
      persist(
        [message('filed', { from: [work], to: [bob], cc: [], bcc: [] })],
        [{ id: 'filed', rulesReady: true, body: '' }]
      );
      expect(MailRulesProcessor.processMessages).not.toHaveBeenCalled();
    });

    it('runs rules on mail this account sent to itself', function () {
      const self = message('self', { from: [work], to: [bob], cc: [], bcc: [work] });
      persist([self], [{ id: 'self', rulesReady: true, body: '' }]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([self]);
    });

    it("runs rules on mail from another of the user's accounts", function () {
      const fromHome = message('fromHome', { from: [home], to: [work], cc: [], bcc: [] });
      persist([fromHome], [{ id: 'fromHome', rulesReady: true, body: '' }]);
      expect(MailRulesProcessor.processMessages).toHaveBeenCalledWith([fromHome]);
    });
  });

  it('ignores unpersist records', function () {
    MailRulesStore._onDatabaseChanged(
      new DatabaseChangeRecord<Message>({
        type: 'unpersist',
        objectClass: Message.name,
        objects: [message('gone')],
        objectsRawJSON: [{ id: 'gone', rulesReady: true }],
      })
    );
    expect(MailRulesProcessor.processMessages).not.toHaveBeenCalled();
  });

  describe('its rules', function () {
    beforeEach(function () {
      this.rules = MailRulesStore._rules;
      MailRulesStore._rules = [];
      spyOn(MailRulesStore, '_saveMailRules');
    });

    afterEach(function () {
      MailRulesStore._rules = this.rules;
    });

    // Preferences opens a new rule before saving it, then finds it again by its id.
    it('keeps the id and fields it is given, and starts the rest as a new rule', function () {
      Actions.addMailRule({
        id: 'receipts',
        accountId: 'a',
        name: 'Receipts',
        conditionMode: 'any',
      });
      const [added] = MailRulesStore.rules();
      expect([added.id, added.name, added.conditionMode]).toEqual(['receipts', 'Receipts', 'any']);
      expect(added.actions.map((a) => a.templateKey)).toEqual(['markAsRead']);
    });

    it('counts only rules the app turned off as having errors, not ones turned off by hand', function () {
      MailRulesStore._rules = [
        { ...MailRulesStore.defaultRule('a'), id: 'on' },
        { ...MailRulesStore.defaultRule('a'), id: 'off', disabled: true },
        {
          ...MailRulesStore.defaultRule('a'),
          id: 'failed',
          disabled: true,
          disabledReason: 'Error: The label could not be found.',
        },
      ];
      expect(MailRulesStore.rulesWithErrors().map((r) => r.id)).toEqual(['failed']);
    });

    it('counts a rule as invalid when a value is missing or one its comparator can’t use', function () {
      spyOn(AccountStore, 'accountForId').andReturn(new Account({ id: 'a', provider: 'imap' }));
      const rule = (comparatorKey: string, from: string, actionKey: string): MailRule => ({
        ...MailRulesStore.defaultRule('a'),
        conditions: [{ templateKey: 'from', comparatorKey, value: from }],
        actions: [{ templateKey: actionKey, value: undefined }],
      });
      expect(MailRulesStore.isInvalid(rule('contains', '', 'markAsRead'))).toBe(true);
      expect(MailRulesStore.isInvalid(rule('contains', 'news', 'markAsRead'))).toBe(false);
      expect(MailRulesStore.isInvalid(rule('contains', 'news', 'changeFolder'))).toBe(true);
      expect(MailRulesStore.isInvalid(rule('matchesExpression', 'news(', 'markAsRead'))).toBe(true);
      expect(MailRulesStore.isInvalid(rule('matchesExpression', 'news\\d', 'markAsRead'))).toBe(
        false
      );
    });

    // Rules saved before this check could keep a blank row, which "any" mode ran past.
    it('keeps a rule valid while one condition has a value in "any" mode, but not in "all"', function () {
      spyOn(AccountStore, 'accountForId').andReturn(new Account({ id: 'a', provider: 'imap' }));
      const rule = (conditionMode: MailRule['conditionMode'], ...froms: string[]): MailRule => ({
        ...MailRulesStore.defaultRule('a'),
        conditionMode,
        conditions: froms.map((value) => ({
          templateKey: 'from',
          comparatorKey: 'contains',
          value,
        })) as MailRule['conditions'],
      });
      expect(MailRulesStore.isInvalid(rule('any', 'news', ''))).toBe(false);
      expect(MailRulesStore.isInvalid(rule('any', '', ''))).toBe(true);
      expect(MailRulesStore.isInvalid(rule('all', 'news', ''))).toBe(true);
    });

    it('moves a rule among its own account’s rules, leaving other accounts’ rules in place', function () {
      MailRulesStore._rules = [
        { ...MailRulesStore.defaultRule('a'), id: 'a1' },
        { ...MailRulesStore.defaultRule('b'), id: 'b1' },
        { ...MailRulesStore.defaultRule('a'), id: 'a2' },
        { ...MailRulesStore.defaultRule('a'), id: 'a3' },
      ];
      Actions.reorderMailRule('a1', 2);
      expect(MailRulesStore.rules().map((r) => r.id)).toEqual(['a2', 'b1', 'a3', 'a1']);
    });
  });
});
