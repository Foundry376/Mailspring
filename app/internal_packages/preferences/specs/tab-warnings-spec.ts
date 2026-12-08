import { MailRulesStore, PreferencesUIStore } from 'mailspring-exports';
import { reportMailRulesWarning } from '../lib/tab-warnings';

describe('reportMailRulesWarning', function () {
  afterEach(function () {
    PreferencesUIStore.setTabWarning('Mail Rules', null);
  });

  it('marks Mail Rules while a rule is off after an error, and clears once none is', function () {
    let rulesWithErrors: any[] = [{ id: 'r1', disabledReason: 'Error: the folder is gone' }];
    spyOn(MailRulesStore, 'rulesWithErrors').andCallFake(() => rulesWithErrors);
    reportMailRulesWarning();
    expect(PreferencesUIStore.tabWarnings()['Mail Rules']).toBe(
      'One or more of your mail rules have been disabled.'
    );
    rulesWithErrors = [];
    reportMailRulesWarning();
    expect(PreferencesUIStore.tabWarnings()['Mail Rules']).toBe(undefined);
  });
});
