import React from 'react';

import {
  localized,
  localizedReactFragment,
  Actions,
  Account,
  AccountStore,
  MailRulesStore,
  MailRulesTemplates,
  Utils,
} from 'mailspring-exports';

import {
  Flexbox,
  LoadingSpinner,
  ScenarioEditor,
  SettingsAddRow,
  SettingsGroup,
  SettingsLinkRow,
  SettingsListPage,
  SettingsRow,
  Switch,
  TextField,
  TextSelect,
} from 'mailspring-component-kit';

import { AccountIcon } from '../account-icon';
import { confirm } from './confirm';

const { ActionTemplatesForAccount, ConditionTemplatesForAccount } = MailRulesTemplates;

type MailRule = ReturnType<typeof MailRulesStore.rules>[number];

const hasError = (rule: MailRule) => rule.disabled && !!rule.disabledReason;

/** Off for a rule you turned off, Error for one the app turned off because it failed. */
const RuleTag = ({ rule }: { rule: MailRule }) =>
  hasError(rule) ? (
    <span className="settings-tag mail-rule-error">{localized('Error')}</span>
  ) : rule.disabled ? (
    <span className="settings-tag mail-rule-off">{localized('Off')}</span>
  ) : null;

const AccountName = ({ account }: { account: Account }) => (
  <span className="mail-rules-account">
    <AccountIcon provider={account.provider} size={16} />
    {account.label}
  </span>
);

interface MailRuleEditorProps {
  rule: MailRule;
  account: Account;
  onChange: (changes: Partial<MailRule>) => void;
}

class MailRuleEditor extends React.Component<MailRuleEditorProps> {
  // A rule always has a name, so clearing it puts the old one back.
  _onNameSaved = (name: string) => {
    if (!name.trim()) return this.props.rule.name;
    this.props.onChange({ name });
  };

  _onToggleEnabled = () => {
    const { rule, onChange } = this.props;
    onChange(rule.disabled ? { disabled: false, disabledReason: null } : { disabled: true });
  };

  render() {
    const { rule, account, onChange } = this.props;

    return (
      <>
        <SettingsGroup>
          <SettingsRow label={localized('Name')}>
            <TextField
              aria-label={localized('Name')}
              value={rule.name}
              placeholder={localized('Name')}
              onSave={this._onNameSaved}
              saveOnUnmount
            />
          </SettingsRow>
          <SettingsRow label={localized('Account')}>
            <span className="settings-row-value">
              <AccountName account={account} />
            </span>
          </SettingsRow>
          <SettingsRow
            label={
              <>
                {localized('Enabled')}
                {hasError(rule) && <RuleTag rule={rule} />}
              </>
            }
            hint={
              hasError(rule) && (
                // The error as the processor recorded it, without its "Error: ".
                <>
                  {rule.disabledReason.replace(/^\w*Error: /, '')}{' '}
                  {localized('Fix the actions below, then turn it on.')}
                </>
              )
            }
          >
            <Switch
              checked={!rule.disabled}
              onChange={this._onToggleEnabled}
              label={localized('Enabled')}
            />
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup
          heading={localized('Conditions')}
          description={localizedReactFragment(
            'If %@ of the following conditions are met:',
            <TextSelect
              value={rule.conditionMode}
              onChange={(e) =>
                onChange({ conditionMode: e.target.value as MailRule['conditionMode'] })
              }
            >
              <option value="any">{localized('Any')}</option>
              <option value="all">{localized('All')}</option>
            </TextSelect>
          )}
        >
          <ScenarioEditor
            instances={rule.conditions}
            templates={ConditionTemplatesForAccount(account)}
            onChange={(conditions) => onChange({ conditions })}
            addLabel={localized('Add Condition')}
            removeLabel={localized('Remove Condition')}
          />
        </SettingsGroup>
        <SettingsGroup heading={localized('Actions')}>
          <ScenarioEditor
            instances={rule.actions}
            templates={ActionTemplatesForAccount(account)}
            onChange={(actions) => onChange({ actions })}
            addLabel={localized('Add Action')}
            removeLabel={localized('Remove Action')}
          />
        </SettingsGroup>
      </>
    );
  }
}

interface PreferencesMailRulesState {
  accounts: Account[];
  rules: MailRule[];
  reprocessing: ReturnType<typeof MailRulesStore.reprocessState>;
  /** The rule whose page is open; the list shows when there's none. */
  openId: string | null;
  /** A new rule, saved by the first change on its page. */
  newRule: MailRule | null;
}

const openRule = ({ rules, openId, newRule }: PreferencesMailRulesState) =>
  rules.find((r) => r.id === openId) || newRule;

class PreferencesMailRules extends React.Component<
  Record<string, unknown>,
  PreferencesMailRulesState
> {
  static displayName = 'PreferencesMailRules';

  state: PreferencesMailRulesState = {
    ...this._getStateFromStores(),
    openId: null,
    newRule: null,
  };

  _unlisten: () => void;

  componentDidMount() {
    this._unlisten = MailRulesStore.listen(() => this.setState(this._getStateFromStores()));
  }

  componentWillUnmount() {
    this._unlisten();
  }

  _getStateFromStores() {
    return {
      accounts: AccountStore.accounts(),
      rules: MailRulesStore.rules(),
      reprocessing: MailRulesStore.reprocessState(),
    };
  }

  _rulesFor(accountId: string) {
    return this.state.rules.filter((r) => r.accountId === accountId);
  }

  _isUnsaved() {
    return !this.state.rules.some((r) => r.id === this.state.openId);
  }

  _onBack = () => {
    this.setState({ openId: null, newRule: null });
  };

  _onAdd = (account: Account) => {
    const newRule = { ...MailRulesStore.defaultRule(account.id), name: '' };
    this.setState({ openId: newRule.id, newRule });
  };

  // A new rule is Untitled Rule until it's named, so a change made first isn't lost.
  _onChange = (changes: Partial<MailRule>) => {
    const rule = openRule(this.state);
    if (this._isUnsaved()) {
      const taken = this._rulesFor(rule.accountId).map((r) => r.name);
      const name = changes.name || Utils.uniqueName(localized('Untitled Rule'), taken);
      Actions.addMailRule({ ...rule, ...changes, name });
    } else {
      Actions.updateMailRule(rule.id, changes);
    }
  };

  _onDelete = () => {
    const rule = openRule(this.state);
    const confirmed = confirm({
      message: localized('Delete Rule?'),
      detail: localized('“%@” will be permanently deleted.', rule.name),
      action: localized('Delete'),
    });
    if (confirmed) {
      Actions.deleteMailRule(rule.id);
      this._onBack();
    }
  };

  _onReprocessRules = (account: Account) => {
    const rules = this._rulesFor(account.id);
    const needsMessageBodies = rules.some((rule) =>
      rule.conditions.some((condition) => condition.templateKey === 'body')
    );

    if (needsMessageBodies) {
      AppEnv.showErrorDialog(
        localized(
          "One or more of your mail rules requires the bodies of messages being processed. These rules can't be run on your entire mailbox."
        )
      );
      return;
    }

    if (rules.length === 0) {
      AppEnv.showErrorDialog(
        localized(
          "You haven't created any mail rules. To get started, define a new rule above and tell Mailspring how to process your inbox."
        )
      );
      return;
    }

    if (!rules.some((r) => !r.disabled)) {
      AppEnv.showErrorDialog(
        localized(
          'All of the mail rules for this account are disabled. Re-enable at least one rule before processing your inbox.'
        )
      );
      return;
    }
    Actions.startReprocessingMailRules(account.id);
  };

  _renderTasks() {
    return (
      <div style={{ flex: 1, paddingLeft: 20 }}>
        {Object.keys(this.state.reprocessing).map((accountId) => {
          const { count } = this.state.reprocessing[accountId];
          return (
            <Flexbox key={accountId} style={{ alignItems: 'baseline' }}>
              <div style={{ paddingRight: '12px' }}>
                <LoadingSpinner size={18} />
              </div>
              <div>
                <strong>{AccountStore.accountForId(accountId).emailAddress}</strong>
                {` — ${Number(count).toLocaleString()} ${localized(`processed`)}`}
              </div>
              <div style={{ flex: 1 }} />
              <button
                className="btn btn-sm"
                onClick={() => Actions.stopReprocessingMailRules(accountId)}
              >
                {localized('Stop')}
              </button>
            </Flexbox>
          );
        })}
      </div>
    );
  }

  render() {
    const { accounts, reprocessing, newRule } = this.state;
    const rule = openRule(this.state);
    const account = rule && accounts.find((a) => a.id === rule.accountId);

    return (
      <SettingsListPage
        tabId="Mail Rules"
        className="container-mail-rules"
        open={!!account}
        isNew={!!newRule}
        page={account && <MailRuleEditor rule={rule} account={account} onChange={this._onChange} />}
        backLabel={localized('Mail Rules')}
        onBack={this._onBack}
        deleteLabel={localized('Delete Rule...')}
        onDelete={this._isUnsaved() ? undefined : this._onDelete}
      >
        {accounts.map((a) => (
          <SettingsGroup
            key={a.id}
            heading={<AccountName account={a} />}
            headingAction={
              <button
                className="btn"
                disabled={!!reprocessing[a.id]}
                onClick={() => this._onReprocessRules(a)}
              >
                {localized('Process entire inbox')}
              </button>
            }
          >
            {this._rulesFor(a.id).map((r) => (
              <SettingsLinkRow
                key={r.id}
                label={r.name}
                tag={<RuleTag rule={r} />}
                onClick={() => this.setState({ openId: r.id })}
              />
            ))}
            <SettingsAddRow label={localized('Add Rule')} onClick={() => this._onAdd(a)} />
          </SettingsGroup>
        ))}
        {this._renderTasks()}
        <p>
          {localized(
            'By default, mail rules are only applied to new mail as it arrives. Applying rules to your entire inbox may take a long time and degrade performance.'
          )}
        </p>
      </SettingsListPage>
    );
  }
}

export default PreferencesMailRules;
