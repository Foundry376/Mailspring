import { IdentityStore, MailRulesStore, PreferencesUIStore } from 'mailspring-exports';
import { reportMailRulesWarning, reportSubscriptionWarning } from '../lib/tab-warnings';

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

describe('reportSubscriptionWarning', function () {
  afterEach(function () {
    PreferencesUIStore.setTabWarning('Subscription', null);
  });

  it('marks Subscription while the plan is downgraded for a failed payment', function () {
    let identity: any = { stripePlan: 'Pro', stripePlanEffective: 'Basic' };
    spyOn(IdentityStore, 'identity').andCallFake(() => identity);
    reportSubscriptionWarning();
    expect(PreferencesUIStore.tabWarnings()['Subscription']).toBe(
      "We're having trouble billing your Mailspring subscription."
    );
    identity = { stripePlan: 'Pro', stripePlanEffective: 'Pro' };
    reportSubscriptionWarning();
    expect(PreferencesUIStore.tabWarnings()['Subscription']).toBe(undefined);
    identity = null;
    reportSubscriptionWarning();
    expect(PreferencesUIStore.tabWarnings()['Subscription']).toBe(undefined);
  });
});
