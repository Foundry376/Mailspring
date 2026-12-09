import {
  AIStore,
  IdentityStore,
  LocalModelStore,
  MailRulesStore,
  PreferencesUIStore,
} from 'mailspring-exports';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  reportAIWarning,
  reportMailRulesWarning,
  reportSubscriptionWarning,
  watchTabWarnings,
} from '../lib/tab-warnings';

describe('watchTabWarnings', function () {
  afterEach(function () {
    PreferencesUIStore.setTabWarning('Shortcuts', null);
  });

  it('marks Shortcuts when keymap.json reloads unreadable, and clears once it reads', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-warnings-'));
    const keymapPath = path.join(dir, 'keymap.json');
    fs.writeFileSync(keymapPath, '{}');
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(keymapPath);
    let reload: () => void;
    spyOn(AppEnv.keymaps, 'onDidReloadKeymap').andCallFake((callback) => {
      reload = callback;
      return { dispose: () => {} };
    });
    spyOn(AIStore, 'isEnabled').andReturn(false);

    const disposables = watchTabWarnings();
    expect(PreferencesUIStore.tabWarnings()['Shortcuts']).toBe(undefined);
    fs.writeFileSync(keymapPath, '{ not json');
    reload();
    expect(PreferencesUIStore.tabWarnings()['Shortcuts']).toBe(
      "Mailspring can't read your shortcuts file"
    );
    fs.writeFileSync(keymapPath, '{}');
    reload();
    expect(PreferencesUIStore.tabWarnings()['Shortcuts']).toBe(undefined);

    disposables.forEach((d) => d.dispose());
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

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

describe('reportAIWarning', function () {
  let enabled: boolean;
  let remote: boolean;
  let status: any;
  let remoteError: string | null;
  const warning = () => {
    reportAIWarning();
    return PreferencesUIStore.tabWarnings()['AI'];
  };

  beforeEach(function () {
    enabled = true;
    remote = false;
    status = { state: { kind: 'error' } };
    remoteError = null;
    spyOn(AIStore, 'isEnabled').andCallFake(() => enabled);
    spyOn(AIStore, 'backend').andCallFake(() => ({ remote }) as any);
    spyOn(LocalModelStore, 'status').andCallFake(() => status);
    spyOn(LocalModelStore, 'remoteError').andCallFake(() => remoteError);
  });

  afterEach(function () {
    PreferencesUIStore.setTabWarning('AI', null);
  });

  it("marks AI when the local model couldn't be downloaded", function () {
    expect(warning()).toBe("The AI model couldn't be downloaded.");
    status = { state: { kind: 'insufficient-disk' } };
    expect(warning()).toBe('Not enough disk space for the AI model.');
    status = { state: { kind: 'ready' } };
    expect(warning()).toBe(undefined);
  });

  it('marks AI when the last OpenRouter request failed, ignoring the local model', function () {
    remote = true;
    expect(warning()).toBe(undefined);
    remoteError = '401 Unauthorized';
    expect(warning()).toBe('The last request to OpenRouter failed: 401 Unauthorized');
  });

  it("says nothing while AI is off, without asking the model's status", function () {
    remoteError = '401 Unauthorized';
    enabled = false;
    expect(warning()).toBe(undefined);
    expect(LocalModelStore.status).not.toHaveBeenCalled();
    expect(LocalModelStore.remoteError).not.toHaveBeenCalled();
  });
});
