import React from 'react';
import { localized, MailRulesStore, Actions } from 'mailspring-exports';
import { Notification } from 'mailspring-component-kit';

export default class DisabledMailRulesNotification extends React.Component<
  Record<string, unknown>,
  { rulesWithErrors: any[] }
> {
  static displayName = 'DisabledMailRulesNotification';

  unlisten: () => void;

  constructor(props) {
    super(props);
    this.state = this.getStateFromStores();
  }

  componentDidMount() {
    this.unlisten = MailRulesStore.listen(() => this.setState(this.getStateFromStores()));
  }

  componentWillUnmount() {
    this.unlisten();
  }

  getStateFromStores() {
    return {
      rulesWithErrors: MailRulesStore.rulesWithErrors(),
    };
  }

  _onOpenMailRulesPreferences = () => {
    Actions.switchPreferencesTab('Mail Rules', {
      accountId: this.state.rulesWithErrors[0].accountId,
    });
    Actions.openPreferences();
  };

  render() {
    if (this.state.rulesWithErrors.length === 0) {
      return <span />;
    }
    return (
      <Notification
        priority="2"
        title={localized('One or more of your mail rules have been disabled.')}
        icon="volstead-defaultclient.png"
        isError
        actions={[
          {
            label: localized('View Mail Rules'),
            fn: this._onOpenMailRulesPreferences,
          },
        ]}
      />
    );
  }
}
