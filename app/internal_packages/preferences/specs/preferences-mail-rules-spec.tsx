import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import { Account, AccountStore, Actions, MailRulesStore } from 'mailspring-exports';

import PreferencesMailRules from '../lib/tabs/preferences-mail-rules';

type MailRule = ReturnType<typeof MailRulesStore.rules>[number];

const rule = (
  id: string,
  accountId: string,
  name: string,
  { templateKey = 'from', value = 'news' } = {}
): MailRule => ({
  ...MailRulesStore.defaultRule(accountId),
  id,
  name,
  conditions: [{ templateKey, comparatorKey: 'contains', value }] as MailRule['conditions'],
});

describe('PreferencesMailRules', function () {
  let host: HTMLDivElement;
  let rules: MailRule[];
  let answer: string;

  const open = (name: string) =>
    Simulate.click(
      [...host.querySelectorAll('.settings-link-row-label')].find((el) => el.textContent === name)
    );
  // One Add Rule per account, in the accounts' order.
  const addRuleIn = (accountIndex: number) =>
    Simulate.click(host.querySelectorAll('.settings-add-row')[accountIndex]);
  const back = () => Simulate.click(host.querySelector('.settings-back-link'));
  const addCondition = () =>
    Simulate.click(
      [...host.querySelectorAll('.settings-add-row')].find(
        (el) => el.textContent === 'Add Condition'
      )
    );
  // Only there once the rule has two conditions.
  const chooseConditionMode = (mode: string) => {
    const select = [...host.querySelectorAll('select')].find((el) =>
      el.querySelector('option[value="any"]')
    );
    select.value = mode;
    Simulate.change(select);
  };
  const typeName = (value: string) => {
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    Simulate.focus(field);
    field.value = value;
    Simulate.change(field);
    Simulate.blur(field);
  };
  const processInbox = (accountIndex: number) =>
    Simulate.click(
      [...host.querySelectorAll('button')].filter(
        (el) => el.textContent === 'Process Entire Inbox'
      )[accountIndex]
    );
  const toggleEnabled = () => Simulate.click(host.querySelector('[role="switch"]'));
  const deleteButton = () => host.querySelector('.settings-page-button');
  const added = (): MailRule[] => (Actions.addMailRule as any).calls.map(({ args }) => args[0]);
  const addToStore = (...more: MailRule[]) => {
    rules = [...rules, ...more];
    MailRulesStore.trigger();
  };

  beforeEach(function () {
    // The page scrolls its Preferences scroll region when a rule opens or closes.
    const scrollRegion = document.createElement('div');
    scrollRegion.className = 'scroll-region-content';
    host = document.createElement('div');
    scrollRegion.appendChild(host);

    rules = [
      rule('newsletters', 'personal', 'Newsletters'),
      rule('invoices', 'work', 'Invoices'),
      rule('untitled', 'personal', 'Untitled Rule'),
      {
        ...rule('receipts', 'personal', 'Receipts'),
        disabled: true,
        disabledReason: 'Error: The label could not be found.',
      },
    ];
    const accounts = [
      new Account({ id: 'personal', label: 'Personal', provider: 'imap' } as any),
      new Account({ id: 'work', label: 'Work', provider: 'imap' } as any),
    ];
    spyOn(AccountStore, 'accounts').andReturn(accounts);
    spyOn(AccountStore, 'accountForId').andCallFake((id: string) =>
      accounts.find((a) => a.id === id)
    );
    spyOn(MailRulesStore, 'rules').andCallFake(() => rules);
    spyOn(MailRulesStore, 'reprocessState').andReturn({});
    spyOn(Actions, 'addMailRule').andCallFake(addToStore);
    spyOn(Actions, 'updateMailRule');
    spyOn(Actions, 'deleteMailRule');
    spyOn(Actions, 'reorderMailRule');
    spyOn(Actions, 'startReprocessingMailRules');
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake((...args) =>
      args[args.length - 1].buttons.indexOf(answer)
    );
    ReactDOM.render(<PreferencesMailRules />, host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('warns at the top of the list while a rule is off after an error, not one you turned off', function () {
    const warned = () =>
      [...host.querySelectorAll('.settings-notice-warning')].some((notice) =>
        notice.textContent.includes('One or more of your mail rules have been disabled.')
      );
    expect(warned()).toBe(true);
    // Receipts stays off, but turned off by you rather than by an error.
    rules = rules.map((r) => ({ ...r, disabledReason: null }));
    ReactDOM.unmountComponentAtNode(host);
    ReactDOM.render(<PreferencesMailRules />, host);
    expect(warned()).toBe(false);
  });

  describe('a new rule', function () {
    it('adds nothing when you go back without a change', function () {
      addRuleIn(0);
      back();
      expect(Actions.addMailRule).not.toHaveBeenCalled();
    });

    it('saves it to the account it was added in, as Untitled Rule, at the first change', function () {
      addRuleIn(1);
      addCondition();
      expect(added().length).toBe(1);
      const [saved] = added();
      expect([saved.accountId, saved.name, saved.conditions.length]).toEqual([
        'work',
        'Untitled Rule',
        2,
      ]);
    });

    it('numbers Untitled Rule when its account already has one', function () {
      addRuleIn(0);
      addCondition();
      expect(added()[0].name).toBe('Untitled Rule 1');
    });

    it('saves later changes to the rule it added', function () {
      addRuleIn(1);
      addCondition();
      const { id } = added()[0];
      chooseConditionMode('any');
      expect(added().length).toBe(1);
      expect(Actions.updateMailRule).toHaveBeenCalledWith(id, { conditionMode: 'any' });
    });

    it('saves it under the name you give it first', function () {
      addRuleIn(1);
      typeName('Receipts');
      expect(added()[0].name).toBe('Receipts');
    });
  });

  it('opens on the rule Preferences was switched to', function () {
    ReactDOM.unmountComponentAtNode(host);
    ReactDOM.render(<PreferencesMailRules itemId="receipts" />, host);
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    expect(name.value).toBe('Receipts');
  });

  // The host isn't in the document, so every row measures 0 high and a drop lands last.
  it('moves a dragged rule to its place among its own account’s rules', function () {
    const rows = host.querySelectorAll('[draggable="true"]');
    Simulate.dragStart(rows[0], { dataTransfer: { setData: () => {} } } as any);
    Simulate.dragOver(rows[2], { clientY: 100 } as any);
    Simulate.drop(rows[2]);
    expect(Actions.reorderMailRule).toHaveBeenCalledWith('newsletters', 2);
  });

  describe('deleting a rule', function () {
    it('deletes the open rule once you confirm, and goes back to the list', function () {
      open('Untitled Rule');
      answer = 'Delete';
      Simulate.click(deleteButton());
      expect(Actions.deleteMailRule).toHaveBeenCalledWith('untitled');
      expect(deleteButton()).toBe(null);
    });

    it('keeps the rule when you cancel', function () {
      open('Untitled Rule');
      answer = 'Cancel';
      Simulate.click(deleteButton());
      expect(Actions.deleteMailRule).not.toHaveBeenCalled();
      expect(deleteButton()).not.toBe(null);
    });
  });

  describe('turning a rule off and on', function () {
    it('turns it off with no error, so it is not counted as failed', function () {
      open('Newsletters');
      toggleEnabled();
      expect(Actions.updateMailRule).toHaveBeenCalledWith('newsletters', { disabled: true });
    });

    it('clears the error of a rule the app turned off when it is turned back on', function () {
      open('Receipts');
      toggleEnabled();
      expect(Actions.updateMailRule).toHaveBeenCalledWith('receipts', {
        disabled: false,
        disabledReason: null,
      });
    });
  });

  describe('processing an inbox', function () {
    it("runs the account's rules over its inbox once you confirm", function () {
      answer = 'Process Inbox';
      processInbox(1);
      expect(Actions.startReprocessingMailRules).toHaveBeenCalledWith('work');
    });

    it('runs nothing if you cancel', function () {
      answer = 'Cancel';
      processInbox(1);
      expect(Actions.startReprocessingMailRules).not.toHaveBeenCalled();
    });

    it('refuses while a rule that runs needs message bodies', function () {
      spyOn(AppEnv, 'showErrorDialog');
      addToStore(rule('old-mail', 'work', 'Old Mail', { templateKey: 'body' }));
      answer = 'Process Inbox';
      processInbox(1);
      expect(AppEnv.showErrorDialog).toHaveBeenCalled();
      expect(Actions.startReprocessingMailRules).not.toHaveBeenCalled();
    });

    it('ignores rules needing message bodies that are turned off or invalid', function () {
      addToStore(
        { ...rule('old-mail', 'work', 'Old Mail', { templateKey: 'body' }), disabled: true },
        rule('drafts', 'work', 'Drafts', { templateKey: 'body', value: '' })
      );
      answer = 'Process Inbox';
      processInbox(1);
      expect(Actions.startReprocessingMailRules).toHaveBeenCalledWith('work');
    });
  });
});
