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
  InsertionPoint,
  indexAfterMove,
  insertionIndexAt,
  LoadingSpinner,
  ScenarioEditor,
  valueWarnings,
  SettingsAddRow,
  SettingsGroup,
  SettingsLinkRow,
  SettingsListPage,
  SettingsNotice,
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

const runs = (rule: MailRule) => !rule.disabled && !MailRulesStore.isInvalid(rule);

/** Error for a rule the app turned off because it failed, Invalid for one missing a value, Off
 * for one you turned off. */
const RuleTag = ({ rule }: { rule: MailRule }) =>
  hasError(rule) ? (
    <span className="settings-tag mail-rule-error">{localized('Error')}</span>
  ) : MailRulesStore.isInvalid(rule) ? (
    <span className="settings-tag mail-rule-invalid">{localized('Invalid')}</span>
  ) : rule.disabled ? (
    <span className="settings-tag mail-rule-off">{localized('Off')}</span>
  ) : null;

const AccountName = ({ account }: { account: Account }) => (
  <span className="mail-rules-account">
    <AccountIcon provider={account.provider} size={16} />
    {account.label}
  </span>
);

interface RuleRowsProps {
  rules: MailRule[];
  onOpen: (id: string) => void;
}

/** One account's rules, in the order they run. Drag a rule to move it. */
class RuleRows extends React.Component<RuleRowsProps, { dropIndex: number }> {
  state = { dropIndex: -1 };

  _draggedId: string | null = null;

  _onDragStart = (event: React.DragEvent, id: string) => {
    this._draggedId = id;
    event.dataTransfer.setData('mail-rule', id);
    event.dataTransfer.effectAllowed = 'move';
  };

  // Only this account's rules take the drop, so a rule can't move to another account.
  _onDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (this._draggedId === null) return;
    event.preventDefault();
    const rows = Array.from(
      event.currentTarget.parentElement.querySelectorAll(':scope > [draggable]')
    );
    this._setDropIndex(insertionIndexAt(rows, event.clientY));
  };

  _onDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (!event.currentTarget.parentElement.contains(event.relatedTarget as Node)) {
      this._setDropIndex(-1);
    }
  };

  _onDrop = () => {
    const startIdx = this.props.rules.findIndex((r) => r.id === this._draggedId);
    const endIdx = indexAfterMove(startIdx, this.state.dropIndex);
    if (startIdx !== -1 && endIdx !== startIdx) Actions.reorderMailRule(this._draggedId, endIdx);
  };

  // Also sent when the drag is cancelled.
  _onDragEnd = () => {
    this._draggedId = null;
    this._setDropIndex(-1);
  };

  _setDropIndex(dropIndex: number) {
    if (this.state.dropIndex !== dropIndex) this.setState({ dropIndex });
  }

  render() {
    const movable = this.props.rules.length > 1;
    const rows = this.props.rules.map((r) => (
      <SettingsLinkRow
        key={r.id}
        label={r.name}
        tag={<RuleTag rule={r} />}
        onClick={() => this.props.onOpen(r.id)}
        onDragStart={movable ? (e) => this._onDragStart(e, r.id) : undefined}
        onDragOver={this._onDragOver}
        onDragLeave={this._onDragLeave}
        onDrop={this._onDrop}
        onDragEnd={this._onDragEnd}
      />
    ));
    if (this.state.dropIndex !== -1) {
      rows.splice(this.state.dropIndex, 0, <InsertionPoint key="insertion-point" />);
    }
    return <>{rows}</>;
  }
}

interface MailRuleEditorProps {
  rule: MailRule;
  account: Account;
  /** Not saved yet, so none of its rows warn until focus first leaves them. */
  isNew: boolean;
  onChange: (changes: Partial<MailRule>) => void;
}

interface MailRuleEditorState {
  quietConditions: ReadonlySet<number>;
  quietActions: ReadonlySet<number>;
}

const allRows = (instances: unknown[], isNew: boolean) =>
  new Set(isNew ? instances.map((_, idx) => idx) : []);

class MailRuleEditor extends React.Component<MailRuleEditorProps, MailRuleEditorState> {
  // Built once: each label or folder menu queries its options again when given new templates.
  _conditionTemplates = ConditionTemplatesForAccount(this.props.account);
  _actionTemplates = ActionTemplatesForAccount(this.props.account);

  state: MailRuleEditorState = {
    quietConditions: allRows(this.props.rule.conditions, this.props.isNew),
    quietActions: allRows(this.props.rule.actions, this.props.isNew),
  };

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
    const { quietConditions, quietActions } = this.state;
    // Shows with the rows' own warnings, so the two read as one problem.
    const rowsWarn =
      MailRulesStore.isInvalid(rule) &&
      [
        ...valueWarnings(rule.conditions, this._conditionTemplates, quietConditions),
        ...valueWarnings(rule.actions, this._actionTemplates, quietActions),
      ].some(Boolean);
    // The error as the processor recorded it, without its "Error: ".
    const errorReason = hasError(rule) && `${rule.disabledReason.replace(/^\w*Error: /, '')} `;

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
              rowsWarn
                ? {
                    type: 'warning',
                    message: (
                      <>
                        {errorReason}
                        {localized('Fix the conditions and actions below to turn it on.')}
                      </>
                    ),
                  }
                : errorReason && (
                    <>
                      {errorReason}
                      {localized('Fix the actions below, then turn it on.')}
                    </>
                  )
            }
          >
            <Switch
              checked={runs(rule)}
              disabled={MailRulesStore.isInvalid(rule)}
              onChange={this._onToggleEnabled}
              label={localized('Enabled')}
            />
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup
          heading={localized('Conditions')}
          headingAction={
            // With one condition, any and all match the same mail.
            rule.conditions.length > 1 && (
              <TextSelect
                value={rule.conditionMode}
                onChange={(e) =>
                  onChange({ conditionMode: e.target.value as MailRule['conditionMode'] })
                }
              >
                <option value="all">{localized('Match all conditions')}</option>
                <option value="any">{localized('Match any condition')}</option>
              </TextSelect>
            )
          }
        >
          <ScenarioEditor
            instances={rule.conditions}
            templates={this._conditionTemplates}
            onChange={(conditions) => onChange({ conditions })}
            addLabel={localized('Add Condition')}
            removeLabel={localized('Remove Condition')}
            quietRows={quietConditions}
            onQuietRowsChange={(rows) => this.setState({ quietConditions: rows })}
          />
        </SettingsGroup>
        <SettingsGroup heading={localized('Actions')}>
          <ScenarioEditor
            instances={rule.actions}
            templates={this._actionTemplates}
            onChange={(actions) => onChange({ actions })}
            addLabel={localized('Add Action')}
            removeLabel={localized('Remove Action')}
            quietRows={quietActions}
            onQuietRowsChange={(rows) => this.setState({ quietActions: rows })}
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

class PreferencesMailRules extends React.Component<{ itemId?: string }, PreferencesMailRulesState> {
  static displayName = 'PreferencesMailRules';

  state: PreferencesMailRulesState = {
    ...this._getStateFromStores(),
    openId: this.props.itemId ?? null,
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

  // Only rules that run count, so a Body condition on a rule that's off doesn't stop it.
  _onProcessInbox = (account: Account) => {
    const needsMessageBodies = this._rulesFor(account.id).some(
      (rule) => runs(rule) && rule.conditions.some((condition) => condition.templateKey === 'body')
    );
    if (needsMessageBodies) {
      AppEnv.showErrorDialog(
        localized(
          "One or more of your mail rules requires the bodies of messages being processed. These rules can't be run on your entire mailbox."
        )
      );
      return;
    }

    const confirmed = confirm({
      message: localized("Apply your rules to everything in %@'s Inbox?", account.label),
      action: localized('Process Inbox'),
      type: 'warning',
    });
    if (confirmed) Actions.startReprocessingMailRules(account.id);
  };

  _canProcessInbox(account: Account) {
    return !!this.state.reprocessing[account.id] || this._rulesFor(account.id).some(runs);
  }

  _renderProcessInbox(account: Account) {
    const processing = this.state.reprocessing[account.id];
    if (processing) {
      return (
        <span className="mail-rules-progress">
          <LoadingSpinner size={12} />
          {`${Number(processing.count).toLocaleString()} ${localized('processed')}`}
          <button
            className="btn btn-small"
            onClick={() => Actions.stopReprocessingMailRules(account.id)}
          >
            {localized('Stop')}
          </button>
        </span>
      );
    }
    if (!this._canProcessInbox(account)) return null;
    return (
      <button className="btn" onClick={() => this._onProcessInbox(account)}>
        {localized('Process Entire Inbox')}
      </button>
    );
  }

  render() {
    const { accounts, newRule } = this.state;
    const rule = openRule(this.state);
    const account = rule && accounts.find((a) => a.id === rule.accountId);

    return (
      <SettingsListPage
        tabId="Mail Rules"
        className="container-mail-rules"
        open={!!account}
        isNew={!!newRule}
        page={
          account && (
            <MailRuleEditor
              rule={rule}
              account={account}
              isNew={this._isUnsaved()}
              onChange={this._onChange}
            />
          )
        }
        backLabel={localized('Mail Rules')}
        onBack={this._onBack}
        deleteLabel={localized('Delete Rule...')}
        onDelete={this._isUnsaved() ? undefined : this._onDelete}
      >
        {accounts.some((a) => this._canProcessInbox(a)) ? (
          <SettingsNotice type="warning">
            {localizedReactFragment(
              'Rules run on new mail as it arrives. %@ applies them to existing mail, which can take a long time and slow Mailspring down while it runs.',
              <strong>{localized('Process Entire Inbox')}</strong>
            )}
          </SettingsNotice>
        ) : (
          <SettingsNotice>{localized('Rules run on new mail as it arrives.')}</SettingsNotice>
        )}
        {accounts.map((a) => (
          <SettingsGroup
            key={a.id}
            heading={<AccountName account={a} />}
            headingAction={this._renderProcessInbox(a)}
          >
            <RuleRows rules={this._rulesFor(a.id)} onOpen={(openId) => this.setState({ openId })} />
            <SettingsAddRow label={localized('Add Rule')} onClick={() => this._onAdd(a)} />
          </SettingsGroup>
        ))}
      </SettingsListPage>
    );
  }
}

export default PreferencesMailRules;
